import { z } from "zod";
import { completeJson } from "@meridian/llm";
import type { DocumentTool } from "./types";

const SYSTEM = `You extract structured data from business documents (invoices, certificates, emails).
Rules:
- Copy values exactly as written in the document. Do not normalise, correct, or infer.
- If a value is not present in the document, use null. Never invent a value.
- Dates: copy as written.`;

/**
 * LLM-backed extraction. With `cacheFile` set, results are recorded once and
 * replayed afterwards, which makes eval runs deterministic and free.
 */
export class LlmDocuments implements DocumentTool {
  constructor(private options: { cacheFile?: string } = {}) {}

  extract<T>(request: Parameters<DocumentTool["extract"]>[0] & { schema: import("zod").ZodType<T> }): Promise<T> {
    return completeJson({
      system: SYSTEM,
      // The model sees the schema itself, so steps do not have to restate the shape in prose.
      prompt: `${request.instructions}\n\nReturn JSON matching this JSON Schema:\n${JSON.stringify(z.toJSONSchema(request.schema))}\n\n<document>\n${request.text}\n</document>`,
      schema: request.schema,
      cacheFile: this.options.cacheFile,
      tier: "fast",
    });
  }
}
