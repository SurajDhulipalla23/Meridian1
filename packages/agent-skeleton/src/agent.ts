/**
 * The shape every generated agent shares.
 *
 * An agent is three things, kept in separate files so each has one job:
 *
 *   steps    — the only place side effects happen (tool calls: email, LLM extraction…).
 *              Each step is retried and traced by the host, and becomes a Temporal activity.
 *   rules    — pure business logic: data in, decision out. No I/O. This is what the
 *              eval suite exercises hardest and what the self-healing loop edits most.
 *   process  — the orchestration: which step, then which rule, then which branch.
 *              Deterministic; it may only touch the outside world through `ctx`.
 *
 * Because `process` only talks to `ctx`, the same code runs in-process for
 * evals (fast, no infrastructure) and as a Temporal workflow in production
 * (durable timers, retries, crash recovery) without modification.
 */
import type { Tools } from "./tools/types";

/** A side-effecting unit of work. Arguments and results must be JSON-serialisable. */
export type Step<A = never, R = unknown> = (tools: Tools, arg: A) => Promise<R>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type StepMap = Record<string, Step<any, any>>;

export interface ProcessContext<S extends StepMap> {
  /** Run a step by name. Retries, timeouts and tracing are the host's job. */
  step<K extends keyof S & string>(name: K, arg: Parameters<S[K]>[1]): Promise<Awaited<ReturnType<S[K]>>>;
  /**
   * Pause until an external event arrives (e.g. the exporter replies), or the
   * timeout passes. Returns null on timeout. This is what makes loops like
   * "ask → wait → re-check" expressible; on Temporal it costs nothing while waiting.
   */
  waitFor<T = unknown>(event: string, timeoutMs: number): Promise<T | null>;
  /** Milliseconds since epoch, from the host. Never call Date.now() in a process. */
  now(): number;
  /** Add a line to the run's trace. */
  note(message: string): void;
}

/**
 * Standard event: a new message arrived in the email thread a run is waiting on.
 * Payload: { emailId: string }. In production an inbox watcher signals the
 * workflow; in evals the harness delivers scripted replies.
 */
export const THREAD_REPLY_EVENT = "thread_reply";
export interface ThreadReply {
  emailId: string;
}

/** What every run returns: which spec-defined Outcome it ended in, and why. */
export interface AgentResult<Outcome extends string = string, Data = unknown> {
  outcome: Outcome;
  /** One or two sentences a human can read in a queue. */
  summary: string;
  /** Structured facts behind the decision (missing documents, discrepancies…). */
  data: Data;
}

export interface AgentDefinition<I, S extends StepMap, R extends AgentResult> {
  name: string;
  /** The frozen spec this agent was generated from. */
  spec: { specId: string; contentHash: string };
  /** Every outcome the spec allows. A run ending anywhere else is a bug. */
  outcomes: readonly R["outcome"][];
  steps: S;
  process: (ctx: ProcessContext<S>, input: I) => Promise<R>;
}

export function defineAgent<I, S extends StepMap, R extends AgentResult>(def: AgentDefinition<I, S, R>): AgentDefinition<I, S, R> {
  return def;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyAgent = AgentDefinition<any, StepMap, AgentResult>;
