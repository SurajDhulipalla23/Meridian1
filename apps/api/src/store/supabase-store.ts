import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Board, Comment, FrozenSpec } from "@meridian/spec";
import { SpecAlreadyExists, type Store } from "./store";

/**
 * Supabase-backed store. Schema: supabase/migrations/0001_init.sql.
 * Each row keeps the validated document in a jsonb `doc` column next to the
 * few columns we filter on; immutability of `specs` is enforced in the
 * database by a trigger, not just here.
 *
 * NOTE: written against the schema but not yet exercised against a live
 * project in this first pass — FileStore is the tested path.
 */
export class SupabaseStore implements Store {
  private db: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this.db = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
  }

  async listBoards() {
    const { data, error } = await this.db.from("boards").select("id, name, updated_at").order("updated_at", { ascending: false });
    if (error) throw error;
    return (data ?? []).map((r) => ({ id: r.id as string, name: r.name as string, updatedAt: r.updated_at as string }));
  }

  async getBoard(id: string) {
    const { data, error } = await this.db.from("boards").select("doc").eq("id", id).maybeSingle();
    if (error) throw error;
    return data ? Board.parse(data.doc) : null;
  }

  async saveBoard(board: Board) {
    const { error } = await this.db.from("boards").upsert({ id: board.id, name: board.name, updated_at: board.updatedAt, doc: board });
    if (error) throw error;
  }

  async listComments(boardId: string) {
    const { data, error } = await this.db.from("comments").select("doc").eq("board_id", boardId).order("created_at");
    if (error) throw error;
    return (data ?? []).map((r) => Comment.parse(r.doc));
  }

  async saveComments(boardId: string, comments: Comment[]) {
    const rows = comments.map((c) => ({ id: c.id, board_id: boardId, status: c.status, created_at: c.createdAt, doc: c }));
    if (rows.length) {
      const { error } = await this.db.from("comments").upsert(rows);
      if (error) throw error;
    }
  }

  async listSpecs(boardId: string) {
    const { data, error } = await this.db.from("specs").select("doc").eq("board_id", boardId).order("version");
    if (error) throw error;
    return (data ?? []).map((r) => FrozenSpec.parse(r.doc));
  }

  async getSpec(specId: string) {
    const { data, error } = await this.db.from("specs").select("doc").eq("id", specId).maybeSingle();
    if (error) throw error;
    return data ? FrozenSpec.parse(data.doc) : null;
  }

  async insertSpec(spec: FrozenSpec) {
    const { error } = await this.db.from("specs").insert({ id: spec.specId, board_id: spec.boardId, version: spec.version, content_hash: spec.contentHash, frozen_at: spec.frozenAt, doc: spec });
    if (error?.code === "23505") throw new SpecAlreadyExists(spec.specId);
    if (error) throw error;
  }
}
