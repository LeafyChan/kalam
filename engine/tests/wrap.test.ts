import { describe, expect, it } from "vitest";
import { apply, emptyState } from "../src/commands.js";

describe("wrap", () => {
  it("puts the whole line over 2 and leaves its nodes untouched", () => {
    const a = apply(emptyState(), { action: "dictate_expression", tree: ["Add", ["Power", "x", 2], 1] });
    const before = a.state.root!;
    const r = apply(a.state, { action: "wrap", kind: "fraction", operand: 2 });
    expect(r.ok).toBe(true);
    expect(r.state.root!.type).toBe("fraction");
    expect(r.state.root!.children[0]).toEqual(before); // same IDs, same structure
    const u = apply(r.state, { action: "undo" });
    expect(u.state.root).toEqual(before);
  });
});