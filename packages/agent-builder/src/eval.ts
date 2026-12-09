/**
 * Eval runner. A case is a small world (an inbox, optional scripted replies),
 * an input, and what the agent is expected to conclude and do.
 *
 * Checks are on decisions and actions, never on prose: the outcome, structured
 * facts in `data`, and who the agent tried to email.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { runInProcess, type TraceEntry } from "@meridian/agent-skeleton/hosts/in-process";
import { LlmDocuments } from "@meridian/agent-skeleton/tools/documents";
import { FixtureEmail } from "@meridian/agent-skeleton/tools/email-fixture";
import { loadAgent } from "@meridian/agent-skeleton/temporal/worker";
import type { Email, OutgoingEmail } from "@meridian/agent-skeleton";

const EmailFixture = z.object({
  id: z.string(),
  threadId: z.string().optional(),
  from: z.string(),
  to: z.array(z.string()).default([]),
  cc: z.array(z.string()).default([]),
  subject: z.string(),
  body: z.string().default(""),
  receivedAt: z.string(),
  attachments: z.array(z.object({ filename: z.string(), mimeType: z.string().default("application/pdf"), text: z.string() })).default([]),
});

export const EvalCase = z.object({
  id: z.string(),
  description: z.string(),
  /** Which sentence(s) of the spec this case pins down (card or assumption ids). */
  covers: z.array(z.string()).default([]),
  input: z.unknown(),
  world: z.object({
    inbox: z.array(EmailFixture),
    /**
     * What happens each time the agent waits for the exporter, in order:
     * an email = that reply arrives; "timeout" = nobody answers. After the list runs out, every wait times out.
     */
    waits: z.array(z.union([z.literal("timeout"), EmailFixture])).default([]),
  }),
  expect: z.object({
    outcome: z.string(),
    /** Optional subset match against result.data. Arrays compare as sets; strings case-insensitively. */
    data: z.record(z.string(), z.unknown()).default({}),
    /** Each entry must match at least one sent email (exactly `times` when given). */
    emails: z
      .array(z.object({ toIncludes: z.string().optional(), ccIncludes: z.string().optional(), bodyIncludes: z.array(z.string()).default([]), times: z.number().int().optional() }))
      .default([]),
    /** Addresses (substring) the agent must NOT have emailed. */
    notEmailed: z.array(z.string()).default([]),
    /** When true the agent must not have emailed anyone. */
    noEmails: z.boolean().default(false),
  }),
});
export type EvalCase = z.infer<typeof EvalCase>;

export interface CaseResult {
  id: string;
  description: string;
  covers: string[];
  passed: boolean;
  failures: string[];
  actual: { outcome: string | null; summary: string | null; data: unknown; emails: OutgoingEmail[]; error: string | null };
  expected: EvalCase["expect"];
  trace: TraceEntry[];
}

const norm = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : v);

/** Returns a list of human-readable mismatches; empty means `actual` satisfies `expected`. */
export function subsetDiff(expected: unknown, actual: unknown, path = "data"): string[] {
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return [`${path}: expected a list, got ${JSON.stringify(actual)}`];
    const out: string[] = [];
    if (actual.length !== expected.length) out.push(`${path}: expected ${expected.length} item(s), got ${actual.length} → ${JSON.stringify(actual)}`);
    for (const want of expected) {
      if (!actual.some((got) => subsetDiff(want, got).length === 0)) out.push(`${path}: missing ${JSON.stringify(want)} in ${JSON.stringify(actual)}`);
    }
    return out;
  }
  if (expected && typeof expected === "object") {
    if (!actual || typeof actual !== "object") return [`${path}: expected an object, got ${JSON.stringify(actual)}`];
    return Object.entries(expected).flatMap(([k, v]) => subsetDiff(v, (actual as Record<string, unknown>)[k], `${path}.${k}`));
  }
  return norm(expected) === norm(actual) ? [] : [`${path}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`];
}

const toEmail = (f: z.infer<typeof EmailFixture>): Email => ({ ...f, threadId: f.threadId ?? f.id });

export function loadCases(agentDir: string): EvalCase[] {
  const dir = join(agentDir, "evals/cases");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => EvalCase.parse(JSON.parse(readFileSync(join(dir, f), "utf8"))));
}

export async function runEvals(agentDir: string, only?: string): Promise<{ results: CaseResult[]; passed: number; total: number }> {
  agentDir = resolve(agentDir);
  const agent = await loadAgent(agentDir);
  const { ESCALATION_OUTCOME } = (await import(join(agentDir, "src/index.ts"))) as { ESCALATION_OUTCOME?: string };
  const cases = loadCases(agentDir).filter((c) => !only || c.id === only);
  const documents = new LlmDocuments({ cacheFile: join(agentDir, "evals/llm-cache.json") });

  const results: CaseResult[] = [];
  for (const c of cases) {
    const email = new FixtureEmail(c.world.inbox.map(toEmail));
    const waits = [...c.world.waits];
    const report = await runInProcess(agent, c.input, {
      tools: { email, documents },
      escalationOutcome: ESCALATION_OUTCOME,
      startTime: Date.parse(c.world.inbox[0]?.receivedAt ?? "2026-01-05T09:00:00Z"),
      onWait: () => {
        const next = waits.shift();
        if (!next || next === "timeout") return null;
        email.deliver(toEmail(next));
        return { emailId: next.id };
      },
    });

    const failures: string[] = [];
    if (report.error) failures.push(`run failed: ${report.error}`);
    if (report.result?.outcome !== c.expect.outcome) failures.push(`outcome: expected "${c.expect.outcome}", got "${report.result?.outcome ?? "none"}"`);
    if (report.result) failures.push(...subsetDiff(c.expect.data, report.result.data));
    if (c.expect.noEmails && email.outbox.length) failures.push(`expected no emails, but ${email.outbox.length} were sent to ${email.outbox.flatMap((m) => m.to).join(", ")}`);
    const includes = (list: string[] | undefined, needle?: string) => !needle || (list ?? []).some((a) => a.toLowerCase().includes(needle.toLowerCase()));
    const sentTo = (m: OutgoingEmail) => ({ to: m.to, cc: m.cc ?? [], subject: m.subject });
    for (const want of c.expect.emails) {
      const hits = email.outbox.filter((m) => includes(m.to, want.toIncludes) && includes(m.cc, want.ccIncludes) && want.bodyIncludes.every((s) => `${m.subject}\n${m.body}`.toLowerCase().includes(s.toLowerCase())));
      if (hits.length === 0 || (want.times !== undefined && hits.length !== want.times)) {
        failures.push(`expected ${want.times ?? "at least 1"} email(s) matching ${JSON.stringify(want)}, found ${hits.length}; sent: ${JSON.stringify(email.outbox.map(sentTo))}`);
      }
    }
    for (const banned of c.expect.notEmailed) {
      const bad = email.outbox.filter((m) => includes([...m.to, ...(m.cc ?? [])], banned));
      if (bad.length) failures.push(`must not email ${banned}, but did: ${JSON.stringify(bad.map(sentTo))}`);
    }

    results.push({
      id: c.id,
      description: c.description,
      covers: c.covers,
      passed: failures.length === 0,
      failures,
      actual: { outcome: report.result?.outcome ?? null, summary: report.result?.summary ?? null, data: report.result?.data ?? null, emails: email.outbox, error: report.error },
      expected: c.expect,
      trace: report.trace,
    });
  }
  return { results, passed: results.filter((r) => r.passed).length, total: results.length };
}

/** Write evals/report.json (machine) and evals/FAILURES.md (what the healing agent reads). */
export function writeReports(agentDir: string, run: Awaited<ReturnType<typeof runEvals>>): void {
  const dir = join(resolve(agentDir), "evals");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "report.json"), JSON.stringify({ passed: run.passed, total: run.total, results: run.results.map(({ trace: _t, ...r }) => r) }, null, 2) + "\n");

  const failed = run.results.filter((r) => !r.passed);
  const md = [
    `# Eval failures — ${run.passed}/${run.total} passing`,
    "",
    ...(failed.length === 0 ? ["All cases pass."] : []),
    ...failed.flatMap((r) => [
      `## ${r.id}`,
      r.description,
      r.covers.length ? `Spec references: ${r.covers.join(", ")}` : "",
      "",
      "**Mismatches**",
      ...r.failures.map((f) => `- ${f}`),
      "",
      "**Agent said**",
      "```json",
      JSON.stringify({ outcome: r.actual.outcome, summary: r.actual.summary, data: r.actual.data, emails: r.actual.emails }, null, 2),
      "```",
      "**Trace**",
      "```",
      ...r.trace.map((t) => `${t.kind.padEnd(5)} ${t.name}${t.kind === "step" ? ` → ${JSON.stringify((t.detail as { result?: unknown })?.result)?.slice(0, 1500)}` : t.detail ? ` ${JSON.stringify(t.detail).slice(0, 400)}` : ""}`),
      "```",
      "",
    ]),
  ].join("\n");
  writeFileSync(join(dir, "FAILURES.md"), md);
}

export function printSummary(run: Awaited<ReturnType<typeof runEvals>>): void {
  for (const r of run.results) {
    console.log(`${r.passed ? "PASS" : "FAIL"}  ${r.id.padEnd(34)} ${r.actual.outcome ?? "(error)"}`);
    for (const f of r.failures) console.log(`        - ${f.slice(0, 220)}`);
  }
  console.log(`\n${run.passed}/${run.total} passing`);
}
