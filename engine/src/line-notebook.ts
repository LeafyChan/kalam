import { apply, emptyState, type Command, type State } from "./commands";
import { say } from "./say";

export type NbCommand =
  | Command
  | { action: "new_line" }
  | { action: "next_line" }
  | { action: "previous_line" }
  | { action: "go_to_line"; index: number } // 1-based
  | { action: "erase_line"; index?: number; confirmed?: boolean }
  | { action: "read_line"; index?: number }
  | { action: "erase_all"; confirmed?: boolean }
  | { action: "read_all" };

interface Snap {
  lines: State[];
  current: number;
}
export interface Notebook extends Snap {
  undo: Snap[];
  redo: Snap[];
}
export interface NbResult {
  nb: Notebook;
  say: string;
  ok: boolean;
  needsConfirm?: boolean;
}

export const emptyNotebook = (): Notebook => ({ lines: [emptyState()], current: 0, undo: [], redo: [] });

const fail = (nb: Notebook, msg: string, extra: Partial<NbResult> = {}): NbResult => ({ nb, say: msg, ok: false, ...extra });
const lineSay = (i: number, st: State) => (st.root ? `Line ${i + 1}: ${say(st.root)}` : `Line ${i + 1} is empty.`);

function pushHistory(nb: Notebook, lines: State[], current: number): Notebook {
  return { lines, current, undo: [...nb.undo, { lines: nb.lines, current: nb.current }], redo: [] };
}

function pick(nb: Notebook, index?: number): number | null {
  const i = index === undefined ? nb.current : index - 1;
  return Number.isInteger(i) && i >= 0 && i < nb.lines.length ? i : null;
}

export function applyNb(nb: Notebook, cmd: NbCommand): NbResult {
  const total = nb.lines.length;
  switch (cmd.action) {
    case "new_line": {
      if (!nb.lines[nb.current].root) return fail(nb, "This line is already empty.");
      const lines = [...nb.lines.slice(0, nb.current + 1), emptyState(), ...nb.lines.slice(nb.current + 1)];
      return { nb: pushHistory(nb, lines, nb.current + 1), say: `New line. Line ${nb.current + 2} of ${total + 1}.`, ok: true };
    }
    case "next_line":
    case "previous_line": {
      const c = nb.current + (cmd.action === "next_line" ? 1 : -1);
      if (c < 0) return fail(nb, "This is the first line.");
      if (c >= total) return fail(nb, "This is the last line. Say new line to add one.");
      return { nb: { ...nb, current: c }, say: lineSay(c, nb.lines[c]), ok: true };
    }
    case "go_to_line": {
      const c = pick(nb, cmd.index);
      if (c === null) return fail(nb, `There is no line ${cmd.index}. There are ${total}.`);
      return { nb: { ...nb, current: c }, say: lineSay(c, nb.lines[c]), ok: true };
    }
    case "erase_line": {
      const i = pick(nb, cmd.index);
      if (i === null) return fail(nb, `There is no line ${cmd.index}. There are ${total}.`);
      if (!cmd.confirmed) return fail(nb, `Erase line ${i + 1}? Please confirm.`, { needsConfirm: true });
      const lines = total === 1 ? [emptyState()] : nb.lines.filter((_, k) => k !== i);
      let current = nb.current;
      if (i < current) current -= 1;
      current = Math.min(current, lines.length - 1);
      return { nb: pushHistory(nb, lines, current), say: `Erased line ${i + 1}. Now on line ${current + 1}.`, ok: true };
    }
    case "erase_all": {
      if (total === 1 && !nb.lines[0].root) return fail(nb, "The notebook is already empty.");
      if (!cmd.confirmed) return fail(nb, `Erase everything, ${total} ${total === 1 ? "line" : "lines"}? Please confirm.`, { needsConfirm: true });
      return { nb: pushHistory(nb, [emptyState()], 0), say: "Erased everything. Say undo to bring it back.", ok: true };
    }
    case "read_line": {
      const i = pick(nb, cmd.index);
      if (i === null) return fail(nb, `There is no line ${cmd.index}. There are ${total}.`);
      return { nb, say: lineSay(i, nb.lines[i]), ok: true };
    }
    case "read_all": {
      if (nb.lines.every((l) => !l.root)) return fail(nb, "The notebook is empty.");
      return { nb, say: nb.lines.map((l, i) => lineSay(i, l)).join(". "), ok: true };
    }
    case "read": {
      const cur = nb.lines[nb.current];
      if (cmd.detail !== "detail" || !cur.root) return { nb, say: lineSay(nb.current, cur), ok: true };
      const r = apply(cur, { action: "where_am_i" });
      return { nb, say: `Line ${nb.current + 1}. ${r.say}`, ok: true };
    }
    case "where_am_i": {
      const r = apply(nb.lines[nb.current], cmd);
      return { nb, say: `Line ${nb.current + 1} of ${total}. ${r.say}`, ok: true };
    }
    case "undo": {
      const prev = nb.undo[nb.undo.length - 1];
      if (!prev) return fail(nb, "Nothing to undo.");
      const next: Notebook = {
        ...prev,
        undo: nb.undo.slice(0, -1),
        redo: [...nb.redo, { lines: nb.lines, current: nb.current }],
      };
      return { nb: next, say: "Undone.", ok: true };
    }
    case "redo": {
      const nxt = nb.redo[nb.redo.length - 1];
      if (!nxt) return fail(nb, "Nothing to redo.");
      const next: Notebook = {
        ...nxt,
        redo: nb.redo.slice(0, -1),
        undo: [...nb.undo, { lines: nb.lines, current: nb.current }],
      };
      return { nb: next, say: "Redone.", ok: true };
    }
    default: {
      const cur = nb.lines[nb.current];
      // "erase" with the whole line selected (or an empty line) means erase the line
      if (cmd.action === "delete" && !cmd.target && (!cur.root || cur.selection === cur.root.id)) {
        return applyNb(nb, { action: "erase_line", confirmed: cmd.confirmed });
      }
      if (cmd.action === "dictate_expression" && cur.root) {
        return fail(nb, `Line ${nb.current + 1} already has working. Say new line to add another, or erase line first.`);
      }
      const r = apply(cur, cmd as Command);
      const lines = nb.lines.map((l, i) => (i === nb.current ? r.state : l));
      const edited = r.state.root !== cur.root;
      const next = edited ? pushHistory(nb, lines, nb.current) : { ...nb, lines };
      return { nb: next, say: r.say, ok: r.ok, needsConfirm: r.needsConfirm };
    }
  }
}