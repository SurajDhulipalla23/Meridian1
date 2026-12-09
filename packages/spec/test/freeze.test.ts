import { describe, expect, it } from "vitest";
import { Board, transition, type Comment } from "../src";
import { NotReadyToSubmit, freezeSpec, verifySpec } from "../src/freeze";

const now = "2026-01-01T00:00:00.000Z";
const board = (): Board =>
  Board.parse({
    id: "b1",
    name: "Demo",
    reviewRound: 1,
    updatedAt: now,
    cards: [
      { id: "t", type: "trigger", title: "Email arrives", fields: { source: "inbox" } },
      { id: "o", type: "outcome", title: "Done" },
    ],
    connections: [{ id: "e", from: "t", to: "o" }],
  });
const comment = (over: Partial<Comment> = {}): Comment => ({
  id: "c1", boardId: "b1", anchor: { kind: "card", id: "t" }, author: "ai", category: "ambiguity", severity: "blocking",
  question: "Which inbox?", why: "", suggestion: "", status: "open", thread: [], resolution: null, round: 1, boardRevision: 0,
  fingerprint: null, createdAt: now, updatedAt: now, ...over,
});
const id = () => "r1";

describe("comment lifecycle", () => {
  it("open → answered → resolved", () => {
    const answered = transition(comment(), { type: "reply", by: "owner", text: "receiving@" }, now, id);
    expect(answered.status).toBe("answered");
    const resolved = transition(answered, { type: "verify", ok: true, summary: "Use receiving@" }, now, id);
    expect(resolved.status).toBe("resolved");
    expect(resolved.resolution?.kind).toBe("answer_accepted");
  });
  it("an insufficient answer goes back to open with the follow-up in the thread", () => {
    const answered = transition(comment(), { type: "reply", by: "owner", text: "the usual one" }, now, id);
    const reopened = transition(answered, { type: "verify", ok: false, followUp: "Which address exactly?" }, now, id);
    expect(reopened.status).toBe("open");
    expect(reopened.thread.at(-1)).toMatchObject({ author: "ai", text: "Which address exactly?" });
  });
  it("rejects illegal transitions", () => {
    expect(() => transition(comment(), { type: "verify", ok: true, summary: "x" }, now, id)).toThrow();
    expect(() => transition(comment({ status: "resolved" }), { type: "reply", by: "owner", text: "x" }, now, id)).toThrow();
  });
});

describe("freezing a spec", () => {
  it("refuses while a blocking comment is open or merely answered", () => {
    expect(() => freezeSpec(board(), [comment()], 1)).toThrow(NotReadyToSubmit);
    expect(() => freezeSpec(board(), [comment({ status: "answered" })], 1)).toThrow(NotReadyToSubmit);
  });
  it("refuses before any review round", () => {
    expect(() => freezeSpec({ ...board(), reviewRound: 0 }, [], 1)).toThrow(NotReadyToSubmit);
  });
  it("carries resolved comments as assumptions, rejected as out of scope, minor open ones as open questions", () => {
    const resolved = transition(transition(comment(), { type: "reply", by: "owner", text: "receiving@" }, now, id), { type: "verify", ok: true, summary: "Use receiving@" }, now, id);
    const rejected = transition(comment({ id: "c2" }), { type: "reject", by: "owner", reason: "Customs is not us" }, now, id);
    const spec = freezeSpec(board(), [resolved, rejected, comment({ id: "c3", severity: "minor" })], 1, now);
    expect(spec.assumptions).toEqual([expect.objectContaining({ answer: "receiving@", about: expect.objectContaining({ title: "Email arrives" }) })]);
    expect(spec.outOfScope).toHaveLength(1);
    expect(spec.openQuestions).toHaveLength(1);
    expect(spec.connections[0]?.kind).toBe("flow");
  });
  it("does not change when the board changes afterwards, and detects tampering", () => {
    const live = board();
    const spec = freezeSpec(live, [], 1, now);
    const snapshot = JSON.stringify(spec);
    live.cards[0]!.title = "Something else";
    live.cards.push({ id: "x", type: "note", title: "late", details: "", fields: {}, position: { x: 0, y: 0 } });
    expect(JSON.stringify(spec)).toBe(snapshot);
    expect(verifySpec(spec)).toBe(true);
    expect(Object.isFrozen(spec)).toBe(true);
    expect(verifySpec({ ...spec, cards: [{ ...spec.cards[0]!, title: "edited" }, spec.cards[1]!] })).toBe(false);
  });
  it("hash depends on content, not key order", () => {
    const a = freezeSpec(board(), [], 1, now);
    const reordered = Board.parse(JSON.parse(JSON.stringify({ ...board(), cards: board().cards.map(({ title, id, ...rest }) => ({ ...rest, id, title })) })));
    expect(freezeSpec(reordered, [], 1, now).contentHash).toBe(a.contentHash);
  });
});
