import { ComposioGmail } from "./email-composio";
import { LlmDocuments } from "./documents";
import type { Tools } from "./types";

/** Production tool wiring. Evals build their own Tools from fixtures instead. */
export function toolsFromEnv(): Tools {
  const apiKey = process.env.COMPOSIO_API_KEY;
  if (!apiKey) throw new Error("COMPOSIO_API_KEY is not set. See .env.example.");
  return {
    email: new ComposioGmail({ apiKey, userId: process.env.COMPOSIO_USER_ID ?? "default", sendMode: process.env.AGENT_SEND_MODE === "send" ? "send" : "draft" }),
    documents: new LlmDocuments(),
  };
}
