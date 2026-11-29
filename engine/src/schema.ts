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
  group: { slots: ["inner"] },
  log: { slots: ["argument"] },
};

export function slotName(parent: MNode, index: number): string {
  const d = TYPES[parent.type];
  if (!d) return String(index + 1);
  if (d.variadic) return `${d.variadic} ${index + 1}`;
  return d.slots?.[index] ?? String(index + 1);
}