import { FatalToolError } from "../errors";
import type { Email, EmailTool, OutgoingEmail } from "./types";

/**
 * An in-memory inbox for evals and local runs. Outgoing mail is captured in
 * `outbox` instead of being sent, so a test can assert on what the agent tried to do.
 */
export class FixtureEmail implements EmailTool {
  readonly outbox: OutgoingEmail[] = [];

  constructor(private inbox: Email[]) {}

  async list(_query?: string, limit = 50) {
    return [...this.inbox]
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
      .slice(0, limit)
      .map(({ id, threadId, from, subject, receivedAt }) => ({ id, threadId, from, subject, receivedAt }));
  }

  async get(id: string) {
    const found = this.inbox.find((e) => e.id === id);
    if (!found) throw new FatalToolError(`No email with id ${id}`);
    return found;
  }

  async thread(threadId: string) {
    return this.inbox.filter((e) => e.threadId === threadId).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  }

  async send(message: OutgoingEmail) {
    this.outbox.push(message);
    return { id: `out_${this.outbox.length}`, mode: "draft" as const };
  }

  /** Simulate a later message arriving (used by eval cases that script a reply). */
  deliver(email: Email) {
    this.inbox.push(email);
  }
}
