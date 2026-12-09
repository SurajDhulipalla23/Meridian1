// Node-only (uses node:crypto). The browser imports types from ./frozen instead.
import { createHash } from "node:crypto";
import type { Board } from "./board";
import type { Comment } from "./comments";
import { buildSpecBody, canonicalJson, submitBlockers, type FrozenSpec, type SpecBody } from "./frozen";

export class NotReadyToSubmit extends Error {
  constructor(public blockers: string[]) {
    super(`Board is not ready to submit: ${blockers.join(" ")}`);
  }
}

export function hashSpecBody(body: SpecBody): string {
  return createHash("sha256").update(canonicalJson(body)).digest("hex");
}

export function freezeSpec(board: Board, comments: Comment[], version: number, now = new Date().toISOString()): FrozenSpec {
  const blockers = submitBlockers(board, comments);
  if (blockers.length) throw new NotReadyToSubmit(blockers);
  // structuredClone severs every reference to live board state.
  const body = structuredClone(buildSpecBody(board, comments, version, now));
  return Object.freeze({ ...body, contentHash: hashSpecBody(body) });
}

/** True when the spec has not been altered since it was frozen. */
export function verifySpec(spec: FrozenSpec): boolean {
  const { contentHash, ...body } = spec;
  return hashSpecBody(body) === contentHash;
}
