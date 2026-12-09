/**
 * Runs eval cases through a real Temporal server instead of the in-process host,
 * to prove the generated process is a valid, deterministic workflow:
 *
 *   npm run agent:temporal -- agents/<name> [case-id …]
 *
 * Uses Temporal's time-skipping test server, so a 48-hour "wait for reply"
 * timer elapses instantly. Only cases whose waits all time out are supported
 * here (replies would need a signal at the right moment); the in-process evals
 * cover reply paths.
 */
import { join, resolve } from "node:path";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import { DefaultLogger, Runtime, Worker } from "@temporalio/worker";
import { LlmDocuments } from "@meridian/agent-skeleton/tools/documents";
import { FixtureEmail } from "@meridian/agent-skeleton/tools/email-fixture";
import { toActivities } from "@meridian/agent-skeleton/temporal/activities";
import { loadAgent } from "@meridian/agent-skeleton/temporal/worker";
import type { AgentResult } from "@meridian/agent-skeleton";
import { loadCases } from "./eval";

export async function temporalCheck(agentDirArg: string, only: string[]): Promise<boolean> {
  const agentDir = resolve(agentDirArg);
  const agent = await loadAgent(agentDir);
  const workflows = (await import(join(agentDir, "src/workflow.ts"))) as Record<string, unknown>;
  const workflowType = Object.keys(workflows)[0]!;
  const cases = loadCases(agentDir).filter((c) => (only.length ? only.includes(c.id) : c.world.waits.every((w) => w === "timeout")));

  Runtime.install({ logger: new DefaultLogger("WARN") });
  const env = await TestWorkflowEnvironment.createTimeSkipping();
  let allOk = true;
  try {
    for (const c of cases) {
      const email = new FixtureEmail(c.world.inbox.map((e) => ({ ...e, threadId: e.threadId ?? e.id })));
      const tools = { email, documents: new LlmDocuments({ cacheFile: join(agentDir, "evals/llm-cache.json") }) };
      const worker = await Worker.create({
        connection: env.nativeConnection,
        taskQueue: `check-${c.id}`,
        workflowsPath: join(agentDir, "src/workflow.ts"),
        activities: toActivities(agent.steps, tools),
      });
      const result = await worker.runUntil(
        env.client.workflow.execute(workflowType, { taskQueue: `check-${c.id}`, workflowId: `check-${c.id}-${Date.now()}`, args: [c.input] }),
      ) as AgentResult;
      const ok = result.outcome === c.expect.outcome;
      allOk &&= ok;
      console.log(`${ok ? "PASS" : "FAIL"}  ${c.id.padEnd(40)} ${result.outcome}  (${email.outbox.length} email(s))`);
    }
  } finally {
    await env.teardown();
  }
  return allOk;
}
