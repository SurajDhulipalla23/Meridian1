/**
 * The self-healing loop:
 *
 *   run evals → all pass? stop
 *             → write FAILURES.md → hand it to a coding agent → check guardrails → repeat
 *
 * The coding agent is any headless CLI (CODING_AGENT_CMD: `claude -p …`,
 * `codex exec …`). It is told to follow .claude/skills/heal-agent. A human can
 * run the same skill interactively instead; the loop is just the automation.
 *
 * Guardrails — the fixer may not grade its own homework:
 *   - evals/cases, spec.json and src/generated are fingerprinted before each
 *     attempt and restored if touched.
 *   - a change that lowers the pass count is reverted.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

/** Edits are auto-accepted; shell access is limited to running this repo's checks. */
const DEFAULT_AGENT_COMMAND = ["claude", "-p", "--permission-mode", "acceptEdits", "--allowedTools", "Bash(npm run agent:eval:*) Bash(npm run typecheck:*) Bash(npx tsc:*)"];

const PROTECTED = ["evals/cases", "spec.json", "BRIEF.md", "src/generated"];

function fingerprint(path: string): string {
  if (!existsSync(path)) return "absent";
  const hash = createHash("sha256");
  const walk = (p: string) => {
    if (statSync(p).isDirectory()) for (const f of readdirSync(p).sort()) walk(join(p, f));
    else hash.update(relative(path, p)).update(readFileSync(p));
  };
  walk(path);
  return hash.digest("hex");
}

interface Report {
  passed: number;
  total: number;
  results: { id: string; passed: boolean }[];
}

/**
 * Each eval run happens in a child process: the agent's source changes between
 * iterations and Node caches imported modules, so an in-process re-run would
 * silently test the old code.
 */
function evalInChild(agentDir: string): Report {
  const res = spawnSync("npx", ["tsx", join(import.meta.dirname, "cli.ts"), "eval", agentDir], { encoding: "utf8" });
  if (res.status !== 0 && res.status !== 1) throw new Error(`eval run crashed:\n${res.stdout}\n${res.stderr}`);
  process.stdout.write(res.stdout);
  return JSON.parse(readFileSync(join(agentDir, "evals/report.json"), "utf8")) as Report;
}

export interface HealOptions {
  maxIterations?: number;
  agentCommand?: string;
}

export async function heal(agentDirArg: string, options: HealOptions = {}): Promise<boolean> {
  const agentDir = resolve(agentDirArg);
  const repoRoot = resolve(import.meta.dirname, "../../..");
  const rel = relative(repoRoot, agentDir);
  const command = options.agentCommand ?? process.env.CODING_AGENT_CMD ?? DEFAULT_AGENT_COMMAND;
  const log = (line: string) => {
    console.log(line);
    appendFileSync(join(agentDir, "HEAL_LOG.md"), line + "\n");
  };

  log(`\n## Heal run ${new Date().toISOString()}`);
  let current = evalInChild(agentDir);
  log(`- start: ${current.passed}/${current.total} passing`);

  for (let i = 1; i <= (options.maxIterations ?? 5) && current.passed < current.total; i++) {
    const failing = current.results.filter((r) => !r.passed).map((r) => r.id);
    const before = Object.fromEntries(PROTECTED.map((p) => [p, fingerprint(join(agentDir, p))]));
    const backup = mkdtempSync(join(tmpdir(), "heal-"));
    cpSync(agentDir, backup, { recursive: true });

    const prompt = `Use the heal-agent skill on ${rel}. ${failing.length} eval case(s) are failing (${failing.join(", ")}). Read ${rel}/evals/FAILURES.md, fix the agent, and stop when \`npm run agent:eval -- ${rel}\` passes or you have made your best attempt. Finish with a 2-4 line summary of the root cause and what you changed.`;
    console.log(`\n--- iteration ${i}: handing ${failing.length} failure(s) to the coding agent ---`);
    const [bin, ...args] = typeof command === "string" ? command.split(" ") : command;
    const run = spawnSync(bin!, [...args, prompt], { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], timeout: 20 * 60_000 });
    const summary = (run.stdout ?? "").trim().split("\n").slice(-6).join("\n  ");

    const tampered = PROTECTED.filter((p) => fingerprint(join(agentDir, p)) !== before[p]);
    for (const p of tampered) {
      rmSync(join(agentDir, p), { recursive: true, force: true });
      if (existsSync(join(backup, p))) cpSync(join(backup, p), join(agentDir, p), { recursive: true });
    }

    const after = evalInChild(agentDir);

    if (after.passed < current.passed) {
      log(`- iteration ${i}: REVERTED — pass count fell ${current.passed} → ${after.passed}`);
      rmSync(join(agentDir, "src"), { recursive: true, force: true });
      cpSync(join(backup, "src"), join(agentDir, "src"), { recursive: true });
    } else {
      log(`- iteration ${i}: ${current.passed} → ${after.passed}/${after.total} passing${tampered.length ? ` (restored protected files the agent edited: ${tampered.join(", ")})` : ""}\n  ${summary}`);
    }
    rmSync(backup, { recursive: true, force: true });
    const progressed = after.passed > current.passed;
    current = evalInChild(agentDir);
    if (!progressed) {
      // The fixer made no headway: what is left is a disagreement between spec and evals, or beyond it. Stop and ask a person.
      log(`- stopped after iteration ${i}: no progress. Remaining failures need a decision (see the summary above and SPEC_FEEDBACK.md).`);
      break;
    }
  }

  const ok = current.passed === current.total;
  log(`- end: ${current.passed}/${current.total} passing${ok ? " ✅" : " — needs a human"}`);
  return ok;
}
