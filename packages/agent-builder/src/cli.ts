/**
 * Agent builder CLI.
 *
 *   npm run agent:scaffold -- <spec.json> <agent-name>   spec → agents/<name>/ (derived files + TODO stubs)
 *   npm run agent:eval     -- agents/<name> [case-id]    run the eval suite, write evals/report.json + FAILURES.md
 *   npm run agent:heal     -- agents/<name> [max-iters]  eval → coding agent → re-eval, until green
 *   npm run agent:temporal -- agents/<name> [case-id …]  run eval cases as real Temporal workflows (time-skipping test server)
 *   npm run agent:inbox    -- agents/<name> [gmail-query] run the agent over a real inbox via Composio (drafts only by default)
 */
import { resolve } from "node:path";
import { runInProcess } from "@meridian/agent-skeleton/hosts/in-process";
import { loadAgent } from "@meridian/agent-skeleton/temporal/worker";
import { toolsFromEnv } from "@meridian/agent-skeleton/tools/from-env";
import { printSummary, runEvals, writeReports } from "./eval";
import { heal } from "./heal";
import { scaffoldAgent } from "./scaffold";

const [command, ...args] = process.argv.slice(2);
const repoRoot = resolve(import.meta.dirname, "../../..");

switch (command) {
  case "scaffold": {
    const [specPath, name] = args;
    if (!specPath || !name) throw new Error("Usage: agent:scaffold -- <spec.json> <agent-name>");
    const out = scaffoldAgent(resolve(specPath), resolve(repoRoot, "agents"), name);
    console.log(`Scaffolded ${out.dir}\n  wrote:   ${out.created.join(", ")}\n  kept:    ${out.skipped.join(", ") || "(none)"}`);
    console.log(`Next: have a coding agent run the generate-agent skill on agents/${name} (see README).`);
    break;
  }
  case "eval": {
    const [dir, only] = args;
    if (!dir) throw new Error("Usage: agent:eval -- agents/<name> [case-id]");
    const run = await runEvals(dir, only);
    if (!only) writeReports(dir, run);
    printSummary(run);
    process.exit(run.passed === run.total ? 0 : 1);
    break;
  }
  case "heal": {
    const [dir, max] = args;
    if (!dir) throw new Error("Usage: agent:heal -- agents/<name> [max-iterations]");
    process.exit((await heal(dir, { maxIterations: max ? Number(max) : undefined })) ? 0 : 1);
    break;
  }
  case "inbox": {
    const [dir, query] = args;
    if (!dir) throw new Error("Usage: agent:inbox -- agents/<name> [gmail-query]");
    const agent = await loadAgent(dir);
    const { ESCALATION_OUTCOME } = (await import(resolve(dir, "src/index.ts"))) as { ESCALATION_OUTCOME?: string };
    const tools = toolsFromEnv();
    for (const mail of await tools.email.list(query ?? "in:inbox", 25)) {
      const report = await runInProcess(agent, { emailId: mail.id }, { tools, escalationOutcome: ESCALATION_OUTCOME, startTime: Date.now() });
      console.log(`${(report.result?.outcome ?? "ERROR").padEnd(28)} ${mail.subject}\n    ${report.result?.summary ?? report.error}`);
    }
    break;
  }
  case "temporal": {
    const [dir, ...ids] = args;
    if (!dir) throw new Error("Usage: agent:temporal -- agents/<name> [case-id …]");
    const { temporalCheck } = await import("./temporal-check");
    process.exit((await temporalCheck(dir, ids)) ? 0 : 1);
    break;
  }
  default:
    console.log("Commands: scaffold | eval | heal | temporal | inbox  (see the header of packages/agent-builder/src/cli.ts)");
    process.exit(command ? 1 : 0);
}
