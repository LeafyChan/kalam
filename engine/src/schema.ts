import type { MNode } from "./types";

export interface TypeDef {
  slots?: string[]; // fixed, named children
  variadic?: string; // numbered children: "term 1", "term 2", ...
}

// One entry per node type. New constructs are added here.
export const TYPES: Record<string, TypeDef> = {
  number: {},
  symbol: {},
  add: { variadic: "term" },
  multiply: { variadic: "factor" },
  subtract: { slots: ["left", "right"] },
  fraction: { slots: ["numerator", "denominator"] },
  power: { slots: ["base", "exponent"] },
  root: { slots: ["radicand"] },
  equals: { slots: ["left", "right"] },
  or: { slots: ["left", "right"] },
  negate: { slots: ["operand"] },
  group: { slots: ["inner"] },
  integral: { slots: ["body", "variable", "lower bound", "upper bound"] },
  evaluation: { slots: ["body", "lower bound", "upper bound"] },
  matrix: { variadic: "row" },
  row: { variadic: "column" },
  blank: { slots: [] },
  log: { slots: ["argument"] },
  sum: { slots: ["body", "index", "lower bound", "upper bound"] },
  derivative: { slots: ["body", "variable"] },
  subscript: { slots: ["base", "subscript"] },
  abs: { slots: ["argument"] },
  sin: { slots: ["argument"] },
  cos: { slots: ["argument"] },
  tan: { slots: ["argument"] },
  ln: { slots: ["argument"] },
  greater: { slots: ["left", "right"] },
  less: { slots: ["left", "right"] },
  greaterEqual: { slots: ["left", "right"] },
  lessEqual: { slots: ["left", "right"] },
  notEqual: { slots: ["left", "right"] },
};

export function slotName(parent: MNode, index: number): string {
  const d = TYPES[parent.type];
  if (!d) return String(index + 1);
  if (d.variadic) return `${d.variadic} ${index + 1}`;
  return d.slots?.[index] ?? String(index + 1);
}
