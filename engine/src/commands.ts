import type { Legacy, MNode, NodeId } from "./types";
import { IdGen, describePath, find, findLoose, fromLegacy, replaceNode, resolvePath } from "./tree.js";
import { say } from "./say.js";

export interface Snapshot {
  root: MNode | null;
  selection: NodeId | null;
}
export interface State extends Snapshot {
  undo: Snapshot[];
  redo: Snapshot[];
  nextId: number;
}
export const emptyState = (): State => ({ root: null, selection: null, undo: [], redo: [], nextId: 1 });

export interface Target {
  id?: NodeId;
  path?: string[];
  loose?: string[]; // spoken parts, outermost first
}

export type Command =
  | { action: "dictate_expression"; tree: Legacy }
  | { action: "select"; target: Target }
  | { action: "move"; direction: "next" | "previous" | "into" | "up" }
  | { action: "replace"; target?: Target; value: Legacy }
  | { action: "write_row"; row: number; values: Legacy[] }
  | { action: "insert"; value: Legacy }
  | { action: "delete"; target?: Target; confirmed?: boolean }
  | { action: "wrap"; kind: "fraction" | "power" | "root" | "multiply"; operand?: Legacy; target?: Target; whole?: boolean }
  | { action: "undo" }
  | { action: "redo" }
  | { action: "where_am_i" }
  | { action: "read"; detail?: "overview" | "detail" };

export interface Result {
  state: State;
  say: string;
  ok: boolean;
  needsConfirm?: boolean;
}

const fail = (state: State, msg: string, extra: Partial<Result> = {}): Result => ({
  state,
  say: msg,
  ok: false,
  ...extra,
});

function commit(s: State, root: MNode | null, selection: NodeId | null, nextId: number): State {
  return {
    root,
    selection,
    nextId,
    undo: [...s.undo, { root: s.root, selection: s.selection }],
    redo: [],
  };
}

function resolve(s: State, t?: Target): MNode | null {
  if (!s.root) return null;
  if (!t) return s.selection ? find(s.root, s.selection)?.node ?? null : null;
  if (t.id) return find(s.root, t.id)?.node ?? null;
  if (t.loose) {
    const m = findLoose(s.root, t.loose);
    return m.length === 1 ? m[0] : null;
  }
  if (t.path) return resolvePath(s.root, t.path);
  return null;
}

function announce(root: MNode, node: MNode): string {
  return `${describePath(root, node.id)}: ${say(node)}`;
}

export function apply(state: State, cmd: Command): Result {
  try {
    return execute(state, cmd);
  } catch (error) {
    return fail(state, error instanceof Error ? error.message : "Invalid expression.");
  }
}

function execute(state: State, cmd: Command): Result {
  switch (cmd.action) {
    case "dictate_expression": {
      const gen = new IdGen(state.nextId);
      const root = fromLegacy(cmd.tree, gen);
      if (root.type === "row") return fail(state, "Rows belong inside a matrix.");
      return { state: commit(state, root, root.id, gen.next), say: `Entered: ${say(root)}`, ok: true };
    }

    case "wrap": {
      // Puts the current line (or the selection, or a named target) inside a new node.
      // The wrapped node is reused as-is, so every node inside it keeps its ID and shape.
      if (!state.root) return fail(state, "There is no line to wrap.");
      const t = cmd.whole ? state.root : cmd.target ? resolve(state, cmd.target) : (resolve(state, undefined) ?? state.root);
      if (!t) return fail(state, missing(state, cmd.target));
      if (t.type === "row") return fail(state, "Select a matrix cell or the whole matrix.");
      const gen = new IdGen(state.nextId);
      const shapes = {
        fraction: ["Divide", 0, cmd.operand ?? 1],
        power: ["Power", 0, cmd.operand ?? 2],
        root: ["Sqrt", 0],
        multiply: ["Multiply", 0, cmd.operand ?? 1],
      } as const;
      const shell = fromLegacy(shapes[cmd.kind] as unknown as Legacy, gen); // child 0 is a placeholder
      const wrapped: MNode = { ...shell, children: [t, ...shell.children.slice(1)] };
      const root = t.id === state.root.id ? wrapped : replaceNode(state.root, t.id, wrapped);
      return { state: commit(state, root, wrapped.id, gen.next), say: `Now: ${say(wrapped)}`, ok: true };
    }

    case "select": {
      const t = resolve(state, cmd.target);
      if (!t || !state.root) return fail(state, missing(state, cmd.target));
      return { state: { ...state, selection: t.id }, say: announce(state.root, t), ok: true };
    }

    case "move": {
      if (!state.root || !state.selection) return fail(state, "Nothing is selected.");
      const f = find(state.root, state.selection);
      if (!f) return fail(state, "Nothing is selected.");
      let target: MNode | undefined;
      if (cmd.direction === "into") target = f.node.children[0];
      else if (cmd.direction === "up") target = f.parent ?? undefined;
      else if (f.parent) target = f.parent.children[f.index + (cmd.direction === "next" ? 1 : -1)];
      if (!target) {
        const msg = { into: "There is nothing inside.", up: "Already at the top.", next: "There is no next part.", previous: "There is no previous part." }[cmd.direction];
        return fail(state, msg);
      }
      return { state: { ...state, selection: target.id }, say: announce(state.root, target), ok: true };
    }

    case "write_row": {
      const root = state.root;
      const row = root?.type === "matrix" && Number.isInteger(cmd.row) ? root.children[cmd.row - 1] : undefined;
      if (!root || !row) return fail(state, "That row is outside this matrix.");
      if (cmd.values.length !== row.children.length) return fail(state, `Row ${cmd.row} needs ${row.children.length} entries.`);
      const gen = new IdGen(state.nextId);
      const children = cmd.values.map((value, i) => ({ ...fromLegacy(value, gen), id: row.children[i].id }));
      if (children.some(cell => cell.type === "row")) return fail(state, "A matrix row needs individual entries.");
      const updated = replaceNode(root, row.id, { ...row, children });
      return { state: commit(state, updated, row.id, gen.next), say: `Entered row ${cmd.row}.`, ok: true };
    }
    case "replace": {
      const t = resolve(state, cmd.target);
      if (!t || !state.root) return fail(state, missing(state, cmd.target));
      const gen = new IdGen(state.nextId);
      const next: MNode = { ...fromLegacy(cmd.value, gen), id: t.id }; // keeps the target's ID
      if (t.type === "row" || next.type === "row") return fail(state, "Select a matrix cell to replace.");
      const root = replaceNode(state.root, t.id, next);
      return {
        state: commit(state, root, t.id, gen.next),
        say: `Changed ${describePath(root, t.id)} to ${say(next)}.`,
        ok: true,
      };
    }

    case "insert": {
      if (!state.root || !state.selection) return fail(state, "Select a term first.");
      const f = find(state.root, state.selection);
      if (!f?.parent || !["add", "multiply"].includes(f.parent.type)) {
        return fail(state, "Select a term of a sum or product first.");
      }
      const gen = new IdGen(state.nextId);
      const fresh = fromLegacy(cmd.value, gen);
      if (fresh.type === "row") return fail(state, "Rows belong inside a matrix.");
      const kids = [...f.parent.children];
      kids.splice(f.index + 1, 0, fresh);
      const root = replaceNode(state.root, f.parent.id, { ...f.parent, children: kids });
      return { state: commit(state, root, fresh.id, gen.next), say: `Inserted ${say(fresh)}.`, ok: true };
    }

    case "delete": {
      const t = resolve(state, cmd.target);
      if (!t || !state.root) return fail(state, missing(state, cmd.target));
      const f = find(state.root, t.id)!;
      if (!f.parent) return fail(state, "I cannot delete the whole line. Replace it instead.");
      if (!["add", "multiply"].includes(f.parent.type)) {
        return fail(state, `A ${f.parent.type} needs its ${describePath(state.root, t.id).split(" of ")[0]}. Replace it instead.`);
      }
      if (!cmd.confirmed) {
        return fail(state, `Delete ${say(t)}? Please confirm.`, { needsConfirm: true });
      }
      const kids = f.parent.children.filter((c) => c.id !== t.id);
      let root: MNode;
      let selection: NodeId;
      if (kids.length === 1) {
        root = replaceNode(state.root, f.parent.id, kids[0]); // parent collapses to the remaining child
        selection = kids[0].id;
      } else {
        root = replaceNode(state.root, f.parent.id, { ...f.parent, children: kids });
        selection = f.parent.id;
      }
      return { state: commit(state, root, selection, state.nextId), say: `Deleted ${say(t)}.`, ok: true };
    }

    case "undo": {
      const prev = state.undo[state.undo.length - 1];
      if (!prev) return fail(state, "Nothing to undo.");
      const s: State = {
        ...prev,
        nextId: state.nextId,
        undo: state.undo.slice(0, -1),
        redo: [...state.redo, { root: state.root, selection: state.selection }],
      };
      return { state: s, say: "Undone.", ok: true };
    }

    case "redo": {
      const nxt = state.redo[state.redo.length - 1];
      if (!nxt) return fail(state, "Nothing to redo.");
      const s: State = {
        ...nxt,
        nextId: state.nextId,
        redo: state.redo.slice(0, -1),
        undo: [...state.undo, { root: state.root, selection: state.selection }],
      };
      return { state: s, say: "Redone.", ok: true };
    }

    case "where_am_i":
    case "read": {
      if (!state.root) return fail(state, "The line is empty.");
      const sel = resolve(state) ?? state.root;
      if (cmd.action === "read" && cmd.detail !== "detail") {
        return { state, say: say(state.root), ok: true };
      }
      return { state, say: announce(state.root, sel), ok: true };
    }
  }
}
function missing(s: State, t?: Target): string {
  if (s.root && t?.loose) {
    const n = findLoose(s.root, t.loose).length;
    if (n > 1) return `That matches ${n} parts. Please say which one, for example by naming the term or side.`;
  }
  return "I could not find that part.";
}
