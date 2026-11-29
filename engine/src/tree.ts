import type { Legacy, MNode, NodeId } from "./types";
import { slotName } from "./schema";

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
};

export function fromLegacy(t: Legacy, gen: IdGen): MNode {
  if (typeof t === "number") return { id: gen.make(), type: "number", value: t, children: [] };
  if (typeof t === "string") return { id: gen.make(), type: "symbol", value: t, children: [] };
  const [op, ...args] = t;
  const type = OPS[op];
  if (!type) throw new Error(`unknown operator ${op}`);
  const id = gen.make();
  let children = args.map((a) => fromLegacy(a, gen));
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