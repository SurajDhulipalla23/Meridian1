import type { z } from "zod";

/** Everything an agent can do to the outside world. Steps receive this; nothing else does. */
export interface Tools {
  email: EmailTool;
  documents: DocumentTool;
}

export interface Attachment {
  filename: string;
  mimeType: string;
  /** Extracted text. Populated by the email tool (PDFs are parsed on fetch). */
  text: string;
}

export interface Email {
  id: string;
  threadId: string;
  from: string;
  to: string[];
  cc: string[];
  subject: string;
  body: string;
  receivedAt: string;
  attachments: Attachment[];
}

export interface OutgoingEmail {
  to: string[];
  cc?: string[];
  subject: string;
  body: string;
  /** Reply in an existing thread when set. */
  threadId?: string;
}

export interface EmailTool {
  /** Newest first. `query` uses Gmail search syntax. */
  list(query?: string, limit?: number): Promise<Pick<Email, "id" | "threadId" | "from" | "subject" | "receivedAt">[]>;
  get(id: string): Promise<Email>;
  /** Every message in a thread, oldest first. */
  thread(threadId: string): Promise<Email[]>;
  /** Sends, or creates a draft, depending on how the tool was configured. */
  send(message: OutgoingEmail): Promise<{ id: string; mode: "sent" | "draft" }>;
}

export interface DocumentTool {
  /** Read `text` and return the fields described by `schema`. Missing values come back null, never invented. */
  extract<T>(request: { text: string; instructions: string; schema: z.ZodType<T> }): Promise<T>;
}
