import { describe, expect, it } from "vitest";
import { apply, emptyState, findLoose, toLatex, type Legacy } from "../src";

const EQ: Legacy = ["Equals", ["Divide", ["Power", "x", 2], 5], ["Power", "y", 2]];
const s = apply(emptyState(), { action: "dictate_expression", tree: EQ }).state;

describe("loose targets", () => {
  it("finds a unique nested part", () => {
    expect(findLoose(s.root!, ["numerator", "exponent"]).length).toBe(1);
  });
  it("reports ambiguity instead of picking", () => {
    expect(findLoose(s.root!, ["exponent"]).length).toBe(2);
  });
  it("replace works via a loose target and refuses when ambiguous", () => {
    const r = apply(s, { action: "replace", target: { loose: ["numerator", "exponent"] }, value: 3 });
    expect(r.ok).toBe(true);
    expect(r.state.root!.children[1]).toBe(s.root!.children[1]); // right side untouched
    const bad = apply(s, { action: "replace", target: { loose: ["exponent"] }, value: 3 });
    expect(bad.ok).toBe(false);
    expect(bad.say).toContain("2 parts");
    expect(bad.state).toBe(s);
  });
});

describe("latex", () => {
  it("renders and boxes the selection", () => {
    expect(toLatex(s.root!, null)).toBe("\\frac{{x}^{2}}{5} = {y}^{2}");
    expect(toLatex(s.root!, s.root!.children[1].id)).toContain("\\boxed{");
  });
});