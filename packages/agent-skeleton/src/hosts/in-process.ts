/**
 * Runs an agent in the current process: no Temporal, no network beyond the
 * tools you pass in. This is the host the eval suite and the self-healing loop use.
 *
 * It applies the same contract the Temporal host does (retry retryable tool
 * errors, turn spec gaps into the escalation outcome, reject undeclared
 * outcomes) so behaviour verified here carries over.
 */
import type { AgentDefinition, AgentResult, ProcessContext, StepMap } from "../agent";
import { SpecGapError, isRetryable } from "../errors";
import type { Tools } from "../tools/types";

export interface TraceEntry {
  kind: "step" | "wait" | "note" | "error";
  name: string;
  detail?: unknown;
  ms?: number;
}

export interface RunOptions {
  tools: Tools;
  /**
   * Called each time the process waits for an external event. Return the event
   * payload to deliver it, or null to let the wait time out. Omitted = every wait times out.
   */
  onWait?: (event: string) => unknown | null | Promise<unknown | null>;
  /** Outcome to use when the process hits a SpecGapError. */
  escalationOutcome?: string;
  maxAttempts?: number;
  startTime?: number;
}

export interface RunReport<R extends AgentResult> {
  result: R | null;
  error: string | null;
  trace: TraceEntry[];
}

export async function runInProcess<I, S extends StepMap, R extends AgentResult>(agent: AgentDefinition<I, S, R>, input: I, options: RunOptions): Promise<RunReport<R>> {
  const trace: TraceEntry[] = [];
  let clock = options.startTime ?? Date.parse("2026-01-05T09:00:00Z");

  const ctx: ProcessContext<S> = {
    async step(name, arg) {
      const fn = agent.steps[name];
      if (!fn) throw new Error(`Process called unknown step "${name}"`);
      const started = Date.now();
      for (let attempt = 1; ; attempt++) {
        try {
          const value = await fn(options.tools, arg);
          trace.push({ kind: "step", name, detail: { arg, result: value }, ms: Date.now() - started });
          return value;
        } catch (e) {
          if (isRetryable(e) && attempt < (options.maxAttempts ?? 3)) continue;
          trace.push({ kind: "error", name, detail: String(e) });
          throw e;
        }
      }
    },
    async waitFor<T>(event: string, timeoutMs: number) {
      const next = (await options.onWait?.(event)) ?? null;
      // Time only moves when the process waits, so runs are reproducible.
      clock += next === null ? timeoutMs : Math.min(timeoutMs, 60 * 60_000);
      trace.push({ kind: "wait", name: event, detail: next === null ? `timed out after ${Math.round(timeoutMs / 3_600_000)}h` : next });
      return (next ?? null) as T | null;
    },
    now: () => clock,
    note: (message) => void trace.push({ kind: "note", name: message }),
  };

  try {
    const result = await agent.process(ctx, input);
    if (!agent.outcomes.includes(result.outcome)) {
      return { result: null, error: `Process ended in "${result.outcome}", which is not an outcome in the spec.`, trace };
    }
    return { result, error: null, trace };
  } catch (e) {
    if (e instanceof SpecGapError && options.escalationOutcome) {
      const result = { outcome: options.escalationOutcome, summary: `Not covered by the spec: ${e.message}`, data: { specGap: e.message } } as unknown as R;
      return { result, error: null, trace };
    }
    return { result: null, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e), trace };
  }
}
