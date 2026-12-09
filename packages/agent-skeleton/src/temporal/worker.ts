/**
 * Start a Temporal worker for one agent:
 *
 *   npm run agent:worker -- agents/import-receiving
 *
 * The task queue is the agent's name. Start a run with any Temporal client:
 *   client.workflow.start("<workflowExportName>", { taskQueue: agent.name, args: [input], workflowId })
 */
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { NativeConnection, Worker } from "@temporalio/worker";
import type { AnyAgent } from "../agent";
import { toolsFromEnv } from "../tools/from-env";
import { toActivities } from "./activities";

export async function loadAgent(agentDir: string): Promise<AnyAgent> {
  const mod = (await import(pathToFileURL(resolve(agentDir, "src/index.ts")).href)) as { agent?: AnyAgent };
  if (!mod.agent) throw new Error(`${agentDir}/src/index.ts must export \`agent\``);
  return mod.agent;
}

export async function createAgentWorker(agentDir: string, connection: NativeConnection, tools = toolsFromEnv()) {
  const agent = await loadAgent(agentDir);
  return Worker.create({
    connection,
    namespace: process.env.TEMPORAL_NAMESPACE ?? "default",
    taskQueue: agent.name,
    workflowsPath: resolve(agentDir, "src/workflow.ts"),
    activities: toActivities(agent.steps, tools),
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const agentDir = process.argv[2];
  if (!agentDir) throw new Error("Usage: npm run agent:worker -- agents/<name>");
  const apiKey = process.env.TEMPORAL_API_KEY;
  const connection = await NativeConnection.connect({
    address: process.env.TEMPORAL_ADDRESS ?? "localhost:7233",
    ...(apiKey ? { tls: true, apiKey } : {}),
  });
  const worker = await createAgentWorker(agentDir, connection);
  console.log(`Worker for ${agentDir} polling task queue "${worker.options.taskQueue}"`);
  await worker.run();
}
