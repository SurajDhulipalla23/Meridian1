import { describe, expect, it } from "vitest";
import { Board } from "@meridian/spec";
import { lintBoard, reviewBoard, type ReviewModel } from "../src";

const now = "2026-01-01T00:00:00.000Z";
const draft = () =>
  Board.parse({
    id: "b1", name: "Demo", updatedAt: now,
    cards: [
      { id: "t", type: "trigger", title: "Email arrives", fields: { source: "inbox" } },
      { id: "r", type: "rule", title: "Docs complete?", fields: { condition: "" } },
      { id: "o", type: "outcome", title: "Done" },
    ],
    connections: [{ id: "e1", from: "t", to: "r" }, { id: "e2", from: "r", to: "o" }],
  });
const silent: ReviewModel = async () => ({ verdicts: [], newComments: [] });

describe("lint", () => {
  it("flags a rule with one way out and an empty condition", () => {
    const prints = lintBoard(draft()).map((f) => f.fingerprint);
    expect(prints).toContain("rule-branches:r");
    expect(prints).toContain("empty:r:condition");
  });
  it("allows loops", () => {
    const b = draft();
    b.cards[1]!.fields.condition = "all there";
    b.cards.push({ id: "s", type: "step", title: "Ask again", details: "", fields: { who: "clerk" }, position: { x: 0, y: 0 } });
    b.connections = [
      { id: "e1", from: "t", to: "r", label: "" },
      { id: "e2", from: "r", to: "o", label: "yes" },
      { id: "e3", from: "r", to: "s", label: "no" },
      { id: "e4", from: "s", to: "r", label: "" },
    ];
    expect(lintBoard(b)).toEqual([]);
  });
});

describe("review rounds", () => {
  it("raises lint findings once, and resolves them when the canvas is fixed", async () => {
    const first = await reviewBoard(draft(), [], silent);
    expect(first.comments.every((c) => c.status === "open")).toBe(true);
    const again = await reviewBoard({ ...draft(), reviewRound: 1 }, first.comments, silent);
    expect(again.comments).toHaveLength(first.comments.length);

    const fixed = draft();
    fixed.cards[1]!.fields.condition = "invoice and COA attached";
    fixed.cards.push({ id: "o2", type: "outcome", title: "On hold", details: "", fields: {}, position: { x: 0, y: 0 } });
    fixed.connections[1]!.label = "yes";
    fixed.connections.push({ id: "e3", from: "r", to: "o2", label: "no" });
    const after = await reviewBoard({ ...fixed, reviewRound: 2 }, again.comments, silent);
    expect(after.comments.every((c) => c.status === "resolved" && c.resolution?.kind === "canvas_updated")).toBe(true);
  });

  it("verifies answered comments and re-pins comments on unknown anchors to the board", async () => {
    const model: ReviewModel = async (_b, comments) => ({
      verdicts: comments.filter((c) => c.status === "answered").map((c) => ({ commentId: c.id, resolved: true, note: "Agreed." })),
      newComments: [{ anchorKind: "card", anchorId: "nope", category: "edge_case", severity: "important", question: "What about duplicates?", why: "", suggestion: "" }],
    });
    const first = await reviewBoard(draft(), [], silent);
    const answered = first.comments.map((c, i) => (i === 0 ? { ...c, status: "answered" as const } : c));
    const second = await reviewBoard({ ...draft(), reviewRound: 1 }, answered, model);
    expect(second.comments[0]?.status).toBe("resolved");
    expect(second.comments.at(-1)?.anchor).toEqual({ kind: "board", id: "b1" });
    expect(second.summary).toMatchObject({ resolved: 1, raised: 1 });
  });
});
