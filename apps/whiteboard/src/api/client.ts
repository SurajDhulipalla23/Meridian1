/**
 * Typed wrapper around the whiteboard HTTP API (see apps/api/src/server.ts).
 * Every failure surfaces as an `ApiError` carrying the HTTP status and the
 * server's `{ error, blockers? }` body.
 */
import type { Board, Card, Comment, Connection, FrozenSpec } from "@meridian/spec";

export type SpecSummary = Pick<FrozenSpec, "specId" | "version" | "frozenAt" | "contentHash">;

/** Mirrors `BoardView` in apps/api/src/service.ts. */
export interface BoardView {
  board: Board;
  comments: Comment[];
  specs: SpecSummary[];
  submitBlockers: string[];
  changedSinceLastSpec: boolean;
}

export interface ReviewSummary {
  raised: number;
  resolved: number;
  reopened: number;
}

export interface BoardListItem {
  id: string;
  name: string;
  updatedAt: string;
}

export interface CanvasUpdate {
  name: string;
  description: string;
  cards: Card[];
  connections: Connection[];
  baseRevision: number;
}

export type OwnerCommentEvent =
  | { type: "reply"; text: string }
  | { type: "reject"; reason: string }
  | { type: "reopen"; text?: string };

export type StoredSpec = FrozenSpec & { intact: boolean };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly blockers: string[] = [],
  ) {
    super(message);
  }
}

interface ErrorBody {
  error?: string;
  blockers?: string[];
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach the server. Check your connection and try again.");
  }
  if (!response.ok) {
    const failure = (await response.json().catch(() => ({}))) as ErrorBody;
    throw new ApiError(response.status, failure.error ?? `Request failed (${response.status})`, failure.blockers);
  }
  return (await response.json()) as T;
}

const segment = encodeURIComponent;

export const api = {
  listBoards: () => request<BoardListItem[]>("GET", "/boards"),
  createBoard: (input: { name: string; description?: string }) => request<BoardView>("POST", "/boards", input),
  getBoard: (id: string) => request<BoardView>("GET", `/boards/${segment(id)}`),
  saveCanvas: (id: string, update: CanvasUpdate) => request<BoardView>("PUT", `/boards/${segment(id)}`, update),
  review: (id: string) => request<BoardView & { reviewSummary: ReviewSummary }>("POST", `/boards/${segment(id)}/review`),
  commentEvent: (id: string, commentId: string, event: OwnerCommentEvent) =>
    request<BoardView>("POST", `/boards/${segment(id)}/comments/${segment(commentId)}/events`, event),
  submit: (id: string) => request<FrozenSpec>("POST", `/boards/${segment(id)}/submit`),
  getSpec: (specId: string) => request<StoredSpec>("GET", `/specs/${segment(specId)}`),
};
