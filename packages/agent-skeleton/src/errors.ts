/**
 * Error vocabulary shared by all agents. The host decides what to do from the
 * class, so steps and rules never implement their own retry or escalation.
 */

/** A tool failed in a way that may succeed if tried again (network, rate limit). Retried by the host. */
export class RetryableToolError extends Error {
  readonly kind = "retryable";
}

/** A tool failed for good (bad credentials, message not found). Not retried. */
export class FatalToolError extends Error {
  readonly kind = "fatal";
}

/**
 * The process reached a situation the spec does not cover. The agent must not
 * guess: the run ends in the agent's escalation outcome, and the message is
 * exactly the question to take back to the process owner on the whiteboard.
 */
export class SpecGapError extends Error {
  readonly kind = "spec_gap";
}

export function isRetryable(e: unknown): boolean {
  return e instanceof RetryableToolError || (e as { kind?: string } | null)?.kind === "retryable";
}
