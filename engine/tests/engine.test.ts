import { describe, expect, it } from "vitest";
import { apply, emptyState, resolvePath, say, type Legacy, type MNode, type State } from "../src";

const FRAC: Legacy = ["Divide", ["Power", "x", 2], 5]; // x squared over 5
const QUAD: Legacy = ["Equals", ["Add", ["Subtract", ["Power", "x", 2], ["Multiply", 5, "x"]], 6], 0];

function start(tree: Legacy): State {
  const r = apply(emptyState(), { action: "dictate_expression", tree });
  expect(r.ok).toBe(true);
  return r.state;
}
const at = (s: State, path: string[]) => resolvePath(s.root!, path)!;
function collect(n: MNode, m = new Map<string, MNode>()) {
  m.set(n.id, n);
  n.children.forEach((c) => collect(c, m));
  return m;
}

describe("addressing", () => {
  it("resolves structural paths", () => {
    const s = start(FRAC);
    expect(at(s, ["numerator", "exponent"]).value).toBe(2);
    expect(at(s, ["denominator"]).value).toBe(5);
  });
  it("resolves ordinal terms through nested structure", () => {
    const s = start(QUAD);
    expect(at(s, ["left", "term 1", "left", "exponent"]).value).toBe(2);
    expect(at(s, ["left", "term 2"]).value).toBe(6);
  });
  it("returns null for a bad path", () => {
    expect(resolvePath(start(FRAC).root!, ["nope"])).toBeNull();
  });
});

describe("replace and the untouched-nodes invariant", () => {
  it("changes only the exponent", () => {
    const s0 = start(FRAC);
    const before = collect(s0.root!);
    const target = at(s0, ["numerator", "exponent"]);
    const r = apply(s0, { action: "replace", target: { path: ["numerator", "exponent"] }, value: 3 });
    expect(r.ok).toBe(true);
    expect(at(r.state, ["numerator", "exponent"]).value).toBe(3);
    expect(at(r.state, ["numerator", "exponent"]).id).toBe(target.id); // ID is stable

    const after = collect(r.state.root!);
    const changed = new Set([target.id, s0.root!.id, at(s0, ["numerator"]).id]); // target + ancestors
    for (const [id, node] of before) {
      expect(after.has(id)).toBe(true); // nothing vanished
      if (!changed.has(id)) expect(after.get(id)).toBe(node); // same object, so structurally identical
    }
    expect(r.state.root!.children[1]).toBe(s0.root!.children[1]); // denominator untouched
  });
  it("replaces a leaf with a subtree", () => {
    const s = start(FRAC);
    const r = apply(s, { action: "replace", target: { path: ["denominator"] }, value: ["Add", "a", "b"] });
    expect(say(r.state.root!)).toBe("fraction x squared over quantity a plus b, end quantity,");
  });
  it("fails clearly on a missing target and leaves state alone", () => {
    const s = start(FRAC);
    const r = apply(s, { action: "replace", target: { path: ["bogus"] }, value: 1 });
    expect(r.ok).toBe(false);
    expect(r.state).toBe(s);
  });
});

describe("selection and movement", () => {
  it("selects, moves into, next, up", () => {
    let s = start(FRAC);
    s = apply(s, { action: "select", target: { path: ["numerator"] } }).state;
    s = apply(s, { action: "move", direction: "into" }).state;
    expect(at(s, ["numerator", "base"]).id).toBe(s.selection);
    s = apply(s, { action: "move", direction: "next" }).state;
    expect(at(s, ["numerator", "exponent"]).id).toBe(s.selection);
    expect(apply(s, { action: "move", direction: "next" }).ok).toBe(false);
    s = apply(s, { action: "move", direction: "up" }).state;
    expect(at(s, ["numerator"]).id).toBe(s.selection);
  });
  it("where_am_i names the position", () => {
    let s = start(FRAC);
    s = apply(s, { action: "select", target: { path: ["numerator", "exponent"] } }).state;
    expect(apply(s, { action: "where_am_i" }).say).toBe("exponent of numerator: 2");
  });
});

describe("insert and delete", () => {
  it("insert adds a term after the selection", () => {
    let s = start(["Add", "a", "b"]);
    s = apply(s, { action: "select", target: { path: ["term 1"] } }).state;
    s = apply(s, { action: "insert", value: "c" }).state;
    expect(say(s.root!)).toBe("a plus c plus b");
  });
  it("delete asks for confirmation first", () => {
    const s = start(["Add", "a", "b", "c"]);
    const r = apply(s, { action: "delete", target: { path: ["term 2"] } });
    expect(r.ok).toBe(false);
    expect(r.needsConfirm).toBe(true);
    expect(r.state).toBe(s);
  });
  it("confirmed delete removes the term; two-term sum collapses", () => {
    let s = start(["Add", "a", "b", "c"]);
    s = apply(s, { action: "delete", target: { path: ["term 2"] }, confirmed: true }).state;
    expect(say(s.root!)).toBe("a plus c");
    s = apply(s, { action: "delete", target: { path: ["term 1"] }, confirmed: true }).state;
    expect(say(s.root!)).toBe("c");
  });
  it("refuses to delete a required part", () => {
    const s = start(FRAC);
    expect(apply(s, { action: "delete", target: { path: ["denominator"] }, confirmed: true }).ok).toBe(false);
  });
});

describe("undo and redo", () => {
  it("restores the exact earlier tree object", () => {
    const s0 = start(FRAC);
    const s1 = apply(s0, { action: "replace", target: { path: ["numerator", "exponent"] }, value: 3 }).state;
    const s2 = apply(s1, { action: "undo" }).state;
    expect(s2.root).toBe(s0.root);
    const s3 = apply(s2, { action: "redo" }).state;
    expect(s3.root).toBe(s1.root);
  });
  it("a new edit clears redo; empty stacks fail politely", () => {
    const s0 = start(FRAC);
    expect(apply(s0, { action: "redo" }).ok).toBe(false);
    const s1 = apply(s0, { action: "undo" }).state; // undoes the dictation
    expect(s1.root).toBeNull();
    const s2 = apply(s1, { action: "dictate_expression", tree: "y" }).state;
    expect(s2.redo.length).toBe(0);
  });
  it("never reuses node IDs after undo", () => {
    const s0 = start(FRAC);
    const s1 = apply(s0, { action: "replace", target: { path: ["denominator"] }, value: ["Add", "a", "b"] }).state;
    const newIds = [...collect(s1.root!).keys()].filter((id) => !collect(s0.root!).has(id));
    const s2 = apply(apply(s1, { action: "undo" }).state, { action: "replace", target: { path: ["denominator"] }, value: 9 }).state;
    for (const id of newIds) expect(collect(s2.root!).has(id)).toBe(false);
  });
});

describe("conversion from the grammar output", () => {
  it("flattens nested sums into one add node", () => {
    const s = start(["Add", ["Add", "a", "b"], "c"]);
    expect(s.root!.children.length).toBe(3);
  });
});