import type { Legacy, MNode, NodeId } from "./types";
import { slotName, TYPES } from "./schema.js";

export class IdGen {
  constructor(public next = 1) {}
  make(): NodeId {
    return `n${this.next++}`;
  }
}

const OPS: Record<string, string> = {
  Add: "add",
  Subtract: "subtract",
  Multiply: "multiply",
  Divide: "fraction",
  Power: "power",
  Sqrt: "root",
  Equals: "equals",
  Or: "or",
  Negate: "negate",
  Group: "group",
  Integral: "integral",
  Evaluate: "evaluation",
  Matrix: "matrix",
  Row: "row",
  Blank: "blank",
  Log: "log",
  Sum: "sum",
  Derivative: "derivative",
  Subscript: "subscript",
  Abs: "abs",
  Sin: "sin",
  Cos: "cos",
  Tan: "tan",
  Ln: "ln",
  Greater: "greater",
  Less: "less",
  GreaterEqual: "greaterEqual",
  LessEqual: "lessEqual",
  NotEqual: "notEqual",
};

export function fromLegacy(t: Legacy, gen: IdGen): MNode {
  if (typeof t === "number") return { id: gen.make(), type: "number", value: t, children: [] };
  if (typeof t === "string") return { id: gen.make(), type: "symbol", value: t, children: [] };
  const [op, ...args] = t;
  if (op === "Literal" && args.length === 1 && typeof args[0] === "string" && /^\d*\.?\d+$/.test(args[0]))
    return { id: gen.make(), type: "number", value: args[0], children: [] };
  if (!Object.hasOwn(OPS, op)) throw new Error(`Unknown operator ${op}.`);
  const type = OPS[op];
  const slots = TYPES[type].slots;
  if ((slots && args.length !== slots.length) ||
      ((type === "add" || type === "multiply") && args.length < 2)) {
    throw new Error(`Incorrect number of parts for ${type}.`);
  }
  const id = gen.make();
  let children = args.map((a) => fromLegacy(a, gen));
  if (type === "matrix" && (!children.length || children.some(row =>
    row.type !== "row" || row.children.length !== children[0].children.length))) {
    throw new Error("A matrix needs equally sized rows.");
  }
  if (type === "row" && !children.length) throw new Error("A row needs a cell.");
  if (type !== "matrix" && children.some(child => child.type === "row")) {
    throw new Error("Rows belong inside a matrix.");
  }
  if (type === "add" || type === "multiply") {
    children = children.flatMap((c) => (c.type === type ? c.children : [c]));
  }
  return { id, type, children };
}

export interface Found {
  node: MNode;
  parent: MNode | null;
  index: number;
  ancestors: MNode[]; // root ... parent
}

export function find(root: MNode, id: NodeId): Found | null {
  if (root.id === id) return { node: root, parent: null, index: -1, ancestors: [] };
  const walk = (n: MNode, anc: MNode[]): Found | null => {
    for (let i = 0; i < n.children.length; i++) {
      const c = n.children[i];
      if (c.id === id) return { node: c, parent: n, index: i, ancestors: [...anc, n] };
      const r = walk(c, [...anc, n]);
      if (r) return r;
    }
    return null;
  };
  return walk(root, []);
}

export function resolvePath(root: MNode, path: string[]): MNode | null {
  let cur = root;
  for (const seg of path) {
    const parent = cur;
    const i = parent.children.findIndex((_, k) => slotName(parent, k) === seg);
    if (i < 0) return null;
    cur = parent.children[i];
  }
  return cur;
}

// e.g. "exponent of numerator"
export function describePath(root: MNode, id: NodeId): string {
  const f = find(root, id);
  if (!f || !f.parent) return "whole line";
  const chain = [...f.ancestors, f.node];
  const names: string[] = [];
  for (let i = 1; i < chain.length; i++) {
    names.push(slotName(chain[i - 1], chain[i - 1].children.indexOf(chain[i])));
  }
  return names.reverse().join(" of ");
}

// Immutable: only the target and its ancestors are new objects.
// Every other node keeps the same reference.
export function replaceNode(root: MNode, id: NodeId, next: MNode): MNode {
  const f = find(root, id);
  if (!f) throw new Error("no such node");
  let child = next;
  for (let k = f.ancestors.length - 1; k >= 0; k--) {
    const parent = f.ancestors[k];
    const idx = k === f.ancestors.length - 1 ? f.index : parent.children.indexOf(f.ancestors[k + 1]);
    const replacement = child;
    child = { ...parent, children: parent.children.map((c, i) => (i === idx ? replacement : c)) };
  }
  return child;
}
// Spoken parts, outermost first. Matches every node whose slot chain ends with
// the last name and contains the earlier names in order.
export function findLoose(root: MNode, segs: string[]): MNode[] {
  const out: MNode[] = [];
  const want = segs.slice(0, -1);
  const last = segs[segs.length - 1];
  const walk = (n: MNode, names: string[]) => {
    n.children.forEach((c, i) => {
      const nm = [...names, slotName(n, i)];
      if (nm[nm.length - 1] === last) {
        let k = 0;
        for (const x of nm.slice(0, -1)) if (k < want.length && x === want[k]) k++;
        if (k === want.length) out.push(c);
      }
      walk(c, nm);
    });
  };
  walk(root, []);
  return out;
}
