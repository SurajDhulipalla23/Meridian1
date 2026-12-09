/**
 * Application logic for the whiteboard: everything the HTTP routes do, with no
 * HTTP in it. The example walkthrough script drives this same class directly.
 */
import { randomUUID } from "node:crypto";
import { reviewBoard, type ReviewModel } from "@meridian/reviewer";
import { Board, buildSpecBody, canonicalJson, submitBlockers, transition, type Card, type Comment, type CommentEvent, type Connection, type FrozenSpec } from "@meridian/spec";
import { freezeSpec, verifySpec } from "@meridian/spec/freeze";
import type { Store } from "./store/store";

/** The part of a spec that describes the process itself (what the owner drew). */
const specContent = (s: Pick<FrozenSpec, "process" | "cards" | "connections">) => ({ process: s.process, cards: s.cards, connections: s.connections });

export class NotFound extends Error {}
export class Conflict extends Error {}

export interface BoardView {
  board: Board;
  comments: Comment[];
  specs: Pick<FrozenSpec, "specId" | "version" | "frozenAt" | "contentHash">[];
  submitBlockers: string[];
  /** True when the canvas has been edited since the latest frozen spec. */
  changedSinceLastSpec: boolean;
}

export class BoardService {
  constructor(
    private store: Store,
    private reviewModel?: ReviewModel,
  ) {}

  private now = () => new Date().toISOString();

  private async mustGet(id: string): Promise<Board> {
    const board = await this.store.getBoard(id);
    if (!board) throw new NotFound(`Board ${id} not found`);
    return board;
  }

  listBoards() {
    return this.store.listBoards();
  }

  async createBoard(input: { id?: string; name: string; description?: string; cards?: Card[]; connections?: Connection[] }): Promise<BoardView> {
    const board = Board.parse({
      id: input.id ?? `b_${randomUUID().slice(0, 8)}`,
      name: input.name,
      description: input.description ?? "",
      cards: input.cards ?? [],
      connections: input.connections ?? [],
      updatedAt: this.now(),
    });
    await this.store.saveBoard(board);
    return this.view(board.id);
  }

  async view(id: string): Promise<BoardView> {
    const board = await this.mustGet(id);
    const [comments, specs] = await Promise.all([this.store.listComments(id), this.store.listSpecs(id)]);
    const latest = specs.at(-1);
    return {
      board,
      comments,
      specs: specs.map(({ specId, version, frozenAt, contentHash }) => ({ specId, version, frozenAt, contentHash })),
      submitBlockers: submitBlockers(board, comments),
      // Compares content, not revision: dragging a card around is not a change to the process.
      changedSinceLastSpec: !!latest && canonicalJson(specContent(latest)) !== canonicalJson(specContent(buildSpecBody(board, comments, 0, ""))),
    };
  }

  /** Save canvas edits. `baseRevision` gives optimistic concurrency between tabs. */
  async updateCanvas(id: string, patch: { name?: string; description?: string; cards: Card[]; connections: Connection[]; baseRevision?: number }): Promise<BoardView> {
    const board = await this.mustGet(id);
    if (patch.baseRevision !== undefined && patch.baseRevision !== board.revision) {
      throw new Conflict(`Board changed (revision ${board.revision}); reload before saving.`);
    }
    const cardIds = new Set(patch.cards.map((c) => c.id));
    const next = Board.parse({
      ...board,
      name: patch.name ?? board.name,
      description: patch.description ?? board.description,
      cards: patch.cards,
      // Drop connections whose endpoints were deleted.
      connections: patch.connections.filter((c) => cardIds.has(c.from) && cardIds.has(c.to)),
      revision: board.revision + 1,
      updatedAt: this.now(),
    });
    await this.store.saveBoard(next);
    return this.view(id);
  }

  /** Run one AI review round. */
  async review(id: string): Promise<BoardView & { reviewSummary: { raised: number; resolved: number; reopened: number } }> {
    const board = await this.mustGet(id);
    const existing = await this.store.listComments(id);
    const { comments: reviewed, summary } = await reviewBoard(board, existing, this.reviewModel);

    // The model call takes a while. Re-read before writing so a canvas save or a
    // comment reply that landed meanwhile is kept rather than overwritten.
    const [latestBoard, latestComments] = await Promise.all([this.mustGet(id), this.store.listComments(id)]);
    const before = new Map(existing.map((c) => [c.id, c.updatedAt]));
    const touchedMeanwhile = new Map(latestComments.filter((c) => before.get(c.id) !== c.updatedAt).map((c) => [c.id, c]));
    const comments = reviewed.map((c) => touchedMeanwhile.get(c.id) ?? c);
    await this.store.saveComments(id, comments);
    await this.store.saveBoard({ ...latestBoard, reviewRound: board.reviewRound + 1, updatedAt: this.now() });
    return { ...(await this.view(id)), reviewSummary: summary };
  }

  /**
   * Pin a question to the board by hand. Used by the implementation team, and to
   * bring a generated agent's spec gaps back to the process owner.
   */
  async addComment(boardId: string, input: Pick<Comment, "anchor" | "question"> & Partial<Pick<Comment, "category" | "severity" | "why" | "suggestion">>): Promise<BoardView> {
    const board = await this.mustGet(boardId);
    const comments = await this.store.listComments(boardId);
    const now = this.now();
    comments.push({
      id: `c_${randomUUID().slice(0, 8)}`, boardId, author: "implementer", status: "open", thread: [], resolution: null,
      category: "missing_info", severity: "blocking", why: "", suggestion: "", fingerprint: null,
      round: board.reviewRound + 1, boardRevision: board.revision, createdAt: now, updatedAt: now,
      ...input,
    });
    await this.store.saveComments(boardId, comments);
    return this.view(boardId);
  }

  /** Apply a lifecycle event (reply / reject / resolve / reopen) to one comment. */
  async commentEvent(boardId: string, commentId: string, event: CommentEvent): Promise<BoardView> {
    const comments = await this.store.listComments(boardId);
    const target = comments.find((c) => c.id === commentId);
    if (!target) throw new NotFound(`Comment ${commentId} not found`);
    const updated = transition(target, event, this.now(), () => `r_${randomUUID().slice(0, 8)}`);
    await this.store.saveComments(boardId, comments.map((c) => (c.id === commentId ? updated : c)));
    return this.view(boardId);
  }

  /** Freeze the current canvas into a new immutable spec version. */
  async submit(id: string): Promise<FrozenSpec> {
    const board = await this.mustGet(id);
    const [comments, specs] = await Promise.all([this.store.listComments(id), this.store.listSpecs(id)]);
    const spec = freezeSpec(board, comments, (specs.at(-1)?.version ?? 0) + 1);
    await this.store.insertSpec(spec);
    return spec;
  }

  async getSpec(specId: string): Promise<FrozenSpec & { intact: boolean }> {
    const spec = await this.store.getSpec(specId);
    if (!spec) throw new NotFound(`Spec ${specId} not found`);
    return { ...spec, intact: verifySpec(spec) };
  }
}
