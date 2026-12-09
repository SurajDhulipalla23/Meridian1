import type { Board, Comment, FrozenSpec } from "@meridian/spec";

/**
 * Persistence boundary. Two implementations:
 *   - FileStore      local JSON under .data/ (zero-setup default)
 *   - SupabaseStore  production (see supabase/migrations)
 *
 * Specs are insert-only by contract: there is deliberately no updateSpec.
 */
export interface Store {
  listBoards(): Promise<Pick<Board, "id" | "name" | "updatedAt">[]>;
  getBoard(id: string): Promise<Board | null>;
  saveBoard(board: Board): Promise<void>;

  listComments(boardId: string): Promise<Comment[]>;
  /** Replaces the board's full comment set. */
  saveComments(boardId: string, comments: Comment[]): Promise<void>;

  listSpecs(boardId: string): Promise<FrozenSpec[]>;
  getSpec(specId: string): Promise<FrozenSpec | null>;
  /** Must fail if a spec with this id already exists. */
  insertSpec(spec: FrozenSpec): Promise<void>;
}

export class SpecAlreadyExists extends Error {}
