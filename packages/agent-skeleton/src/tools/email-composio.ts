/**
 * Gmail through Composio.
 *
 * STATUS: written against @composio/core's `tools.execute` signature and the
 * documented Gmail tool slugs, but NOT yet run against a live inbox (no
 * credentials were available in the first pass). Response-shape handling is
 * deliberately defensive; expect to adjust `toEmail` once a real payload is seen.
 *
 * Safety: defaults to creating drafts. Set AGENT_SEND_MODE=send to really send.
 */
import { Composio } from "@composio/core";
import pdf from "pdf-parse";
import { FatalToolError, RetryableToolError } from "../errors";
import type { Attachment, Email, EmailTool, OutgoingEmail } from "./types";

type Json = Record<string, unknown>;

const header = (msg: Json, name: string): string => {
  const headers = ((msg.payload as Json | undefined)?.headers as { name: string; value: string }[] | undefined) ?? [];
  return headers.find((h) => h.name.toLowerCase() === name)?.value ?? "";
};
const addresses = (v: string) => v.split(",").map((s) => s.trim()).filter(Boolean);

export class ComposioGmail implements EmailTool {
  private composio: Composio;

  constructor(
    private options: { apiKey: string; userId: string; sendMode?: "draft" | "send" },
  ) {
    this.composio = new Composio({ apiKey: options.apiKey });
  }

  private async call(slug: string, args: Json): Promise<Json> {
    let res;
    try {
      res = await this.composio.tools.execute(slug, { userId: this.options.userId, arguments: args, dangerouslySkipVersionCheck: true });
    } catch (e) {
      throw new RetryableToolError(`${slug} failed: ${(e as Error).message}`);
    }
    if (!res.successful) throw new FatalToolError(`${slug}: ${res.error ?? "unknown error"}`);
    return (res.data ?? {}) as Json;
  }

  private async attachmentText(messageId: string, part: Json): Promise<Attachment> {
    const filename = String(part.filename ?? "attachment");
    const mimeType = String(part.mimeType ?? "application/octet-stream");
    const attachmentId = String((part.body as Json | undefined)?.attachmentId ?? part.attachmentId ?? "");
    const data = await this.call("GMAIL_GET_ATTACHMENT", { message_id: messageId, attachment_id: attachmentId, file_name: filename, user_id: "me" });
    // Composio returns either inline base64 or a downloadable file reference.
    const file = (data.file ?? data) as Json;
    let bytes: Buffer;
    if (typeof file.data === "string") bytes = Buffer.from(file.data, "base64url");
    else if (typeof file.s3url === "string" || typeof file.uri === "string") {
      bytes = Buffer.from(await (await fetch(String(file.s3url ?? file.uri))).arrayBuffer());
    } else throw new FatalToolError(`Could not read attachment ${filename}`);
    const text = mimeType.includes("pdf") || filename.toLowerCase().endsWith(".pdf") ? (await pdf(bytes)).text : bytes.toString("utf8");
    return { filename, mimeType, text };
  }

  private async toEmail(msg: Json): Promise<Email> {
    const id = String(msg.messageId ?? msg.id);
    const parts = (msg.attachmentList ?? ((msg.payload as Json | undefined)?.parts as Json[] | undefined)?.filter((p) => p.filename) ?? []) as Json[];
    return {
      id,
      threadId: String(msg.threadId ?? id),
      from: String(msg.sender ?? header(msg, "from")),
      to: addresses(String(msg.to ?? header(msg, "to"))),
      cc: addresses(header(msg, "cc")),
      subject: String(msg.subject ?? header(msg, "subject")),
      body: String(msg.messageText ?? msg.snippet ?? ""),
      receivedAt: String(msg.messageTimestamp ?? msg.internalDate ?? ""),
      attachments: await Promise.all(parts.map((p) => this.attachmentText(id, p))),
    };
  }

  async list(query = "in:inbox", limit = 25) {
    const data = await this.call("GMAIL_FETCH_EMAILS", { query, max_results: limit, include_payload: false, user_id: "me" });
    return ((data.messages ?? []) as Json[]).map((m) => ({
      id: String(m.messageId ?? m.id),
      threadId: String(m.threadId ?? ""),
      from: String(m.sender ?? ""),
      subject: String(m.subject ?? ""),
      receivedAt: String(m.messageTimestamp ?? ""),
    }));
  }

  async get(id: string) {
    return this.toEmail(await this.call("GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID", { message_id: id, format: "full", user_id: "me" }));
  }

  async thread(threadId: string) {
    const data = await this.call("GMAIL_FETCH_MESSAGE_BY_THREAD_ID", { thread_id: threadId, user_id: "me" });
    return Promise.all(((data.messages ?? []) as Json[]).map((m) => this.toEmail(m)));
  }

  async send(message: OutgoingEmail) {
    const mode = this.options.sendMode ?? "draft";
    const [first, ...rest] = message.to;
    const args = { recipient_email: first, extra_recipients: rest, cc: message.cc ?? [], subject: message.subject, body: message.body, thread_id: message.threadId, user_id: "me" };
    const data = await this.call(mode === "send" ? "GMAIL_SEND_EMAIL" : "GMAIL_CREATE_EMAIL_DRAFT", args);
    return { id: String(data.id ?? (data.response_data as Json | undefined)?.id ?? ""), mode: mode === "send" ? ("sent" as const) : ("draft" as const) };
  }
}
