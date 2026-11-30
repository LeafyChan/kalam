import type { Line, Notebook } from "./notebook.js";
import type { MNode } from "./types.js";
import { say } from "./say.js";

const words = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
export const indexNumber = (s: string) => /^\d+$/.test(s) ? Number(s) : words.indexOf(s.toLowerCase());
const spoken = (n: number) => words[n] ?? String(n);

export function matrixOf(line?: Line) {
  return line?.content.kind === "math" && line.content.root.type === "matrix" ? line.content.root : undefined;
}
export function position(row: number, column: number) {
  return `Row ${spoken(row)}, column ${spoken(column)}`;
}
export function cellValue(cell: MNode, signed = false): string {
  if (cell.type === "negate" && cell.children[0].type === "number")
    return "negative " + cellValue(cell.children[0]);
  if (cell.type !== "number") return say(cell);
  const value = String(cell.value);
  const magnitude = value.replace(/^-/, "");
  const digits = /^\d+$/.test(magnitude) && Number(magnitude) < words.length ? spoken(Number(magnitude)) : magnitude;
  return (value.startsWith("-") ? "negative " : signed && Number(value) > 0 ? "positive " : "") + digits;
}
export function rowSpeech(matrix: MNode, row: number) {
  const selected = matrix.children[row - 1];
  if (!selected) throw Error("That row is outside this matrix.");
  return `Row ${spoken(row)}: ${selected.children.map(c => cellValue(c)).join(", ")}.`;
}
export function selectedCell(matrix: MNode, selection: string | null) {
  for (const [r, row] of matrix.children.entries()) {
    const c = row.children.findIndex(cell => cell.id === selection);
    if (c >= 0) return { row: r + 1, column: c + 1, cell: row.children[c] };
  }
}

function sameEntry(a: MNode, b: MNode): boolean {
  // Compare decimal values exactly, including literals larger than JS's
  // safe integer range. Keep their authored spelling in the notebook.
  const left = numericKey(a);
  if (left !== undefined) return left === numericKey(b);
  return a.type === b.type && a.value === b.value && a.children.length === b.children.length &&
    a.children.every((child, i) => sameEntry(child, b.children[i]));
}
function numericKey(node: MNode): string | undefined {
  const scalar = node.type === "negate" ? node.children[0] : node;
  if (scalar.type !== "number") return undefined;
  const raw = String(scalar.value);
  const [integer, fraction = ""] = raw.replace(/^-/, "").split(".");
  const digits = (integer.replace(/^0+/, "") || "0") + "." + fraction.replace(/0+$/, "");
  const negative = (node.type === "negate") !== raw.startsWith("-");
  return digits !== "0." && negative ? "-" + digits : digits;
}
export function previousMatrix(n: Notebook) {
  const source = n.line?.sourceLineId;
  const earlier = n.lines.slice(0, n.index);
  return matrixOf(source ? earlier.find(line => line.id === source) : earlier.reverse().find(line => matrixOf(line)));
}
export function compareMatrices(before: MNode, after: MNode) {
  const size = (m: MNode) => `${spoken(m.children.length)} by ${spoken(m.children[0].children.length)}`;
  if (size(before) !== size(after)) return {
    message: `The previous matrix is ${size(before)}. This matrix is ${size(after)}. Cell-by-cell comparison requires matching dimensions.`,
    lastCell: undefined,
  };
  const changes: string[] = [];
  let lastCell: MNode | undefined;
  for (const [r, row] of after.children.entries()) {
    for (const [c, cell] of row.children.entries()) {
      const old = before.children[r].children[c];
      if (sameEntry(old, cell)) continue;
      changes.push(`${position(r + 1, c + 1)} changed from ${cellValue(old)} to ${cellValue(cell, true)}.`);
      lastCell = cell;
    }
  }
  return { message: changes.join(" ") || "No cells changed.", lastCell };
}

// Present a dictated elementary row operation as notation. Other labels stay verbatim.
export function operationNotation(label: string) {
  const match = /^row (\w+) (minus|plus) (\w+) times row (\w+)$/i.exec(label);
  if (!match) return label;
  const [, dest, op, scale, source] = match;
  const r = indexNumber(dest), s = indexNumber(source), k = indexNumber(scale);
  if (r < 1 || s < 1 || k < 0) return label;
  const sub = (n: number) => String(n).replace(/\d/g, d => "₀₁₂₃₄₅₆₇₈₉"[Number(d)]);
  return `R${sub(r)} ← R${sub(r)} ${op.toLowerCase() === "minus" ? "−" : "+"} ${k}R${sub(s)}`;
}

export function stepHeading(line: Line, lines: Line[]) {
  if (!matrixOf(line)) return "";
  const step = "Step " + (lines.indexOf(line) + 1);
  if (!line.sourceLineId) return step;
  const index = lines.findIndex(l => l.id === line.sourceLineId);
  return step + (index >= 0 ? " · Copied from step " + (index + 1) : " · Source step removed");
}
