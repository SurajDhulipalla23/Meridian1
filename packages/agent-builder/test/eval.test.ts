import { describe, expect, it } from "vitest";
import { subsetDiff } from "../src/eval";

describe("subsetDiff", () => {
  it("matches subsets, sets and case-insensitive strings", () => {
    expect(subsetDiff({ missing: ["COA lot A"] }, { missing: ["coa lot a"], extra: 1 })).toEqual([]);
    expect(subsetDiff({ lots: [{ lot: "A" }, { lot: "B" }] }, { lots: [{ lot: "B", ok: true }, { lot: "A" }] })).toEqual([]);
  });
  it("reports what differs", () => {
    expect(subsetDiff({ missing: ["x"] }, { missing: [] })).toHaveLength(2);
    expect(subsetDiff({ n: 1 }, { n: 2 })[0]).toContain("data.n");
  });
});
