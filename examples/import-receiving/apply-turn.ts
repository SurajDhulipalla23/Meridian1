/** Applies one mock-owner turn (comment replies + canvas edits) through the same service the UI uses. */
import { connectionKind, isFlowCard, type Board, type Card } from "@meridian/spec";
import type { BoardService, BoardView } from "../../apps/api/src/service";
import type { OwnerTurn } from "./mock-owner";

/** Simple left-to-right layout so boards edited by the script stay readable in the UI. */
function layout(board: Pick<Board, "cards" | "connections">): Card[] {
  const depth = new Map<string, number>();
  const flow = board.connections.filter((c) => connectionKind(board, c) === "flow");
  const queue = board.cards.filter((c) => c.type === "trigger").map((c) => c.id);
  queue.forEach((id) => depth.set(id, 0));
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of flow.filter((c) => c.from === id)) {
      if (!depth.has(e.to)) {
        depth.set(e.to, depth.get(id)! + 1);
        queue.push(e.to);
      }
    }
  }
  const rows = new Map<number, number>();
  const placed = new Map<string, { x: number; y: number }>();
  for (const card of board.cards.filter((c) => isFlowCard(c.type))) {
    const d = depth.get(card.id) ?? 0;
    const row = rows.get(d) ?? 0;
    rows.set(d, row + 1);
    placed.set(card.id, { x: d * 330, y: 220 + row * 190 });
  }
  let spare = 0;
  for (const card of board.cards.filter((c) => !isFlowCard(c.type))) {
    const link = board.connections.find((c) => c.from === card.id || c.to === card.id);
    const neighbour = link && placed.get(link.from === card.id ? link.to : link.from);
    placed.set(card.id, neighbour ? { x: neighbour.x + (spare++ % 2) * 150 - 60, y: 20 + (spare % 2) * 60 } : { x: spare++ * 300, y: -120 });
  }
  return board.cards.map((c) => ({ ...c, position: placed.get(c.id) ?? c.position }));
}

export async function applyOwnerTurn(service: BoardService, view: BoardView, turn: OwnerTurn): Promise<{ view: BoardView; lines: string[] }> {
  const boardId = view.board.id;
  const lines: string[] = [];
  for (const r of turn.replies) {
    const c = view.comments.find((x) => x.id === r.commentId);
    if (!c || c.status !== "open") continue;
    await service.commentEvent(boardId, c.id, r.action === "reply" ? { type: "reply", by: "owner", text: r.text } : { type: "reject", by: "owner", reason: r.text });
    lines.push(`- ${r.action === "reject" ? "🚫 rejected" : "💬"} _${c.question}_ → “${r.text}”`);
  }

  const { upsertCards, removeCardIds, upsertConnections, removeConnectionIds } = turn.canvas;
  const cards = new Map(view.board.cards.map((c) => [c.id, c]));
  for (const id of removeCardIds) cards.delete(id);
  for (const c of upsertCards) cards.set(c.id, { ...c, position: cards.get(c.id)?.position ?? { x: 0, y: 0 } });
  const connections = new Map(view.board.connections.map((c) => [c.id, c]));
  for (const id of removeConnectionIds) connections.delete(id);
  for (const c of upsertConnections) connections.set(c.id, c);
  const draft = { cards: [...cards.values()], connections: [...connections.values()].filter((c) => cards.has(c.from) && cards.has(c.to)) };
  const next = await service.updateCanvas(boardId, { cards: layout(draft), connections: draft.connections });
  lines.push("", `Canvas edits: ${upsertCards.length} card(s) added/changed, ${upsertConnections.length} connection(s) added/changed, ${removeCardIds.length + removeConnectionIds.length} removed. Board now has ${next.board.cards.length} cards.`);
  return { view: next, lines };
}
