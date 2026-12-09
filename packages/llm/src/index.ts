/**
 * One small seam for every LLM call in the repo (AI reviewer, document
 * extraction, the mock process owner in the example).
 *
 * Backends, picked at call time:
 *   1. Anthropic SDK   — when ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN is set (production path)
 *   2. `claude` CLI    — otherwise; lets a dev machine with Claude Code run everything keyless
 *
 * `completeJson` always returns schema-validated JSON, and can record/replay
 * through a cache file so evals are deterministic and run offline.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";

export interface JsonRequest<T> {
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  /** Record/replay file. A hit never touches the network. */
  cacheFile?: string;
  /** "fast" is for high-volume, low-judgment calls such as field extraction. */
  tier?: "smart" | "fast";
}

export class LlmError extends Error {}

const SDK_MODELS = { smart: process.env.MERIDIAN_LLM_MODEL ?? "claude-opus-5-5", fast: process.env.MERIDIAN_LLM_FAST_MODEL ?? "claude-haiku-5-5" };
const CLI_MODELS = { smart: process.env.MERIDIAN_CLI_MODEL ?? "sonnet", fast: process.env.MERIDIAN_CLI_FAST_MODEL ?? "haiku" };

const JSON_RULE = "\n\nRespond with a single JSON value and nothing else: no prose, no markdown fences.";

export function llmBackend(): "sdk" | "cli" {
  return process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN ? "sdk" : "cli";
}

async function viaSdk(system: string, prompt: string, tier: "smart" | "fast"): Promise<string> {
  const client = new Anthropic();
  const stream = client.messages.stream({
    model: SDK_MODELS[tier],
    max_tokens: 32000,
    system,
    messages: [{ role: "user", content: prompt }],
  });
  const message = await stream.finalMessage();
  if (message.stop_reason === "refusal") throw new LlmError("The model declined this request.");
  if (message.stop_reason === "max_tokens") throw new LlmError("Model output was cut off at max_tokens.");
  return message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
}

function viaCli(system: string, prompt: string, tier: "smart" | "fast"): Promise<string> {
  return new Promise((resolve, reject) => {
    // Run from a neutral directory so the CLI does not load this repo's CLAUDE.md / skills.
    const child = spawn("claude", ["-p", "--model", CLI_MODELS[tier], "--output-format", "text"], { cwd: tmpdir() });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => reject(new LlmError(`Could not start the claude CLI (set ANTHROPIC_API_KEY to use the SDK instead): ${e.message}`)));
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new LlmError(`claude CLI exited ${code}: ${err || out}`))));
    child.stdin.end(`<instructions>\n${system}\n</instructions>\n\n${prompt}`);
  });
}

/** Pull the first balanced JSON value out of a model reply. */
export function extractJson(text: string): unknown {
  const start = text.search(/[[{]/);
  if (start < 0) throw new LlmError("No JSON found in model output.");
  const open = text[start]!;
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === open) depth++;
    else if (ch === close && --depth === 0) return JSON.parse(text.slice(start, i + 1));
  }
  throw new LlmError("Unterminated JSON in model output.");
}

function readCache(file: string): Record<string, unknown> {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>) : {};
}

export async function completeJson<T>(req: JsonRequest<T>): Promise<T> {
  const tier = req.tier ?? "smart";
  const system = req.system + JSON_RULE;
  const key = createHash("sha256").update(system).update("\0").update(req.prompt).digest("hex").slice(0, 32);

  if (req.cacheFile) {
    const hit = readCache(req.cacheFile)[key];
    if (hit !== undefined) return req.schema.parse(hit);
    if (process.env.MERIDIAN_LLM_OFFLINE) throw new LlmError(`LLM cache miss while offline (${req.cacheFile}).`);
  }

  const call = llmBackend() === "sdk" ? viaSdk : viaCli;
  let lastError: unknown;
  let prompt = req.prompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await call(system, prompt, tier);
    try {
      const value = req.schema.parse(extractJson(raw));
      if (req.cacheFile) {
        // Re-read before writing: parallel calls share the file.
        const cache = readCache(req.cacheFile);
        cache[key] = value;
        mkdirSync(dirname(req.cacheFile), { recursive: true });
        writeFileSync(req.cacheFile, JSON.stringify(cache, null, 2) + "\n");
      }
      return value;
    } catch (e) {
      lastError = e;
      prompt = `${req.prompt}\n\nYour previous reply was rejected: ${String(e).slice(0, 800)}\nReply again with valid JSON only.`;
    }
  }
  throw new LlmError(`Model did not return valid JSON: ${String(lastError)}`);
}
