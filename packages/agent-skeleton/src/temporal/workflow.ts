/**
 * Temporal host for an agent's `process`.
 *
 * This file is bundled into Temporal's deterministic workflow sandbox, so it
 * (and anything it imports) must not touch Node APIs. It maps the skeleton's
 * ProcessContext onto Temporal primitives:
 *
 *   ctx.step(name, arg)   → an activity (retried, timed out, recorded in history)
 *   ctx.waitFor(evt, ms)  → a signal + durable timer (survives restarts; free while waiting)
 *   ctx.now()             → workflow time (replay-safe)
 *
 * Each agent's own workflow.ts is three lines: `export const x = makeWorkflow(...)`.
 */
import { condition, defineSignal, log, proxyActivities, setHandler } from "@temporalio/workflow";
import type { AgentResult, ProcessContext, StepMap } from "../agent";
import { SpecGapError } from "../errors";

/** Deliver an external event to a waiting run: handle.signal(externalEvent, "exporter_reply", payload). */
export const externalEvent = defineSignal<[event: string, payload: unknown]>("externalEvent");

export interface WorkflowOptions<I, S extends StepMap, R extends AgentResult> {
  process: (ctx: ProcessContext<S>, input: I) => Promise<R>;
  outcomes: readonly string[];
  escalationOutcome: R["outcome"];
  stepTimeout?: string;
}

export function makeWorkflow<I, S extends StepMap, R extends AgentResult>(options: WorkflowOptions<I, S, R>) {
  return async function agentWorkflow(input: I): Promise<R> {
    const activities = proxyActivities<Record<string, (arg: unknown) => Promise<unknown>>>({
      startToCloseTimeout: (options.stepTimeout ?? "2 minutes") as `${number} minutes`,
      retry: { maximumAttempts: 4, nonRetryableErrorTypes: ["FatalToolError"] },
    });

    const inbox = new Map<string, unknown[]>();
    setHandler(externalEvent, (event, payload) => {
      inbox.set(event, [...(inbox.get(event) ?? []), payload]);
    });

    const ctx: ProcessContext<S> = {
      step: (name, arg) => activities[name]!(arg) as never,
      async waitFor<T>(event: string, timeoutMs: number) {
        const arrived = await condition(() => (inbox.get(event)?.length ?? 0) > 0, timeoutMs);
        return arrived ? (inbox.get(event)!.shift() as T) : null;
      },
      now: () => Date.now(),
      note: (message) => log.info(message),
    };

    try {
      const result = await options.process(ctx, input);
      if (!options.outcomes.includes(result.outcome)) {
        throw new Error(`Process ended in "${result.outcome}", which is not an outcome in the spec.`);
      }
      return result;
    } catch (e) {
      if (e instanceof SpecGapError) {
        return { outcome: options.escalationOutcome, summary: `Not covered by the spec: ${e.message}`, data: { specGap: e.message } } as R;
      }
      throw e;
    }
  };
}
