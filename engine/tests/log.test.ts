import { describe, expect, it } from "vitest";
import { apply, emptyState, resolvePath, say, toLatex, type Legacy } from "../src";

const WHOLE: Legacy = ["Power", "x", ["Multiply", 2, ["Log", "n"]]];
const PRODUCT: Legacy = ["Multiply", ["Power", "x", 2], ["Log", "n"]];
const enter = (tree: Legacy) => apply(emptyState(), { action: "dictate_expression", tree }).state;

describe("log", () => {
  it("draws and reads the two readings differently", () => {
    const [a, b] = [enter(WHOLE).root!, enter(PRODUCT).root!];
    expect(toLatex(a)).toBe("{x}^{2\\,\\log\\left(n\\right)}");
    expect(toLatex(b)).toBe("{x}^{2}\\,\\log\\left(n\\right)");
    expect(say(a)).not.toBe(say(b));
  });
  it("edits the argument without touching other parts, and undoes", () => {
    const s0 = enter(WHOLE);
    const r = apply(s0, { action: "replace", target: { path: ["exponent", "factor 2", "argument"] }, value: "m" });
    expect(r.ok).toBe(true);
    expect(resolvePath(r.state.root!, ["exponent", "factor 2", "argument"])!.value).toBe("m");
    expect(r.state.root!.children[0]).toBe(s0.root!.children[0]);
    expect(apply(r.state, { action: "undo" }).state.root).toBe(s0.root);
  });
  it("survives saving and loading as JSON", () => {
    const root = enter(PRODUCT).root!;
    expect(say(JSON.parse(JSON.stringify(root)))).toBe(say(root));
  });
});
