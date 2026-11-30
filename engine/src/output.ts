import { type Book, type Line, type Content } from "./notebook.js";
import type { MNode } from "./types.js";
import { matrixOf, operationNotation, stepHeading } from "./matrix.js";

export function escapeText(value: string | number) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
const greek: Record<string, string> = { alpha: "α", beta: "β", gamma: "γ", delta: "δ",
  theta: "θ", lambda: "λ", mu: "μ", nu: "ν", pi: "π", sigma: "σ", phi: "φ", omega: "ω", chi: "χ", infinity: "∞",
  epsilon: "ε", zeta: "ζ", eta: "η",
  iota: "ι", kappa: "κ", xi: "ξ", omicron: "ο",
  rho: "ρ", tau: "τ", upsilon: "υ", psi: "ψ" };
const parens = (inner: string) => "<mrow><mo>(</mo>" + inner + "<mo>)</mo></mrow>";

export function mathML(root: MNode, selected?: string | null): string {
  function emit(n: MNode): string {
    const c = n.children.map(emit);
    const grouped = (i: number, kinds: string[]) => kinds.includes(n.children[i].type) ? parens(c[i]) : c[i];
    let inner: string;
    switch (n.type) {
      case "number": inner = "<mn>" + escapeText(n.value!) + "</mn>"; break;
      case "symbol": inner = "<mi>" + escapeText(Object.hasOwn(greek, n.value!) ? greek[n.value!] : n.value!) + "</mi>"; break;
      case "blank": inner = "<mtext>□</mtext>"; break;
      case "group": inner = parens(c[0]); break;
      case "root": inner = "<msqrt>" + c[0] + "</msqrt>"; break;
      case "log": inner = "<mi>log</mi>" + parens(c[0]); break;
      case "fraction": inner = "<mfrac>" + c.join("") + "</mfrac>"; break;
      case "power": inner = "<msup>" + grouped(0, ["add", "subtract", "multiply", "power", "equals", "log"]) + c[1] + "</msup>"; break;
      case "add": inner = c.map((_, i) => grouped(i, ["equals"])).join("<mo>+</mo>"); break;
      case "subtract": inner = grouped(0, ["equals"]) + "<mo>−</mo>" + grouped(1, ["add", "subtract", "equals"]); break;
      case "equals": inner = c.join("<mo>=</mo>"); break;
      case "or": inner = c.join("<mtext> or </mtext>"); break;
      case "negate": inner = "<mo>−</mo>" + grouped(0, ["add", "subtract", "equals", "or"]); break;
      case "multiply": inner = c.map((_, i) => grouped(i, ["add", "subtract", "equals"])).join("<mo>·</mo>"); break;
      case "sum":
        inner = "<munderover><mo>∑</mo><mrow>" +
          c[1] + "<mo>=</mo>" + c[2] +
          "</mrow>" + c[3] + "</munderover>" +
          grouped(0, ["add", "subtract"]);
        break;
      case "derivative":
        inner = "<mfrac><mi>d</mi><mrow><mi>d</mi>" +
          c[1] + "</mrow></mfrac>" + parens(c[0]);
        break;
      case "subscript":
        inner = "<msub>" + c[0] + c[1] + "</msub>";
        break;
      case "abs":
        inner = "<mo>|</mo>" + c[0] + "<mo>|</mo>";
        break;
      case "sin":
      case "cos":
      case "tan":
      case "ln":
        inner = "<mi>" + n.type + "</mi>" + parens(c[0]);
        break;
      case "greater":
        inner = c.join("<mo>&gt;</mo>");
        break;
      case "less":
        inner = c.join("<mo>&lt;</mo>");
        break;
      case "greaterEqual":
        inner = c.join("<mo>≥</mo>");
        break;
      case "lessEqual":
        inner = c.join("<mo>≤</mo>");
        break;
      case "notEqual":
        inner = c.join("<mo>≠</mo>");
        break;
      case "integral": inner = "<msubsup><mo>∫</mo>" + c[2] + c[3] + "</msubsup>" + c[0] + "<mo>d</mo>" + c[1]; break;
      case "evaluation": inner = "<msubsup><mrow><mo>[</mo>" + c[0] + "<mo>]</mo></mrow>" + c[1] + c[2] + "</msubsup>"; break;
      case "row": return "<mtr" + mark(n) + ">" + c.map(x => "<mtd>" + x + "</mtd>").join("") + "</mtr>";
      case "matrix": inner = "<mo>[</mo><mtable>" + c.join("") + "</mtable><mo>]</mo>"; break;
      default: throw Error("Unsupported notation: " + n.type);
    }
    return "<mrow" + mark(n) + ">" + inner + "</mrow>";
  }
  function mark(n: MNode) { return n.id === selected ? ' class="selected-part"' : ""; }
  return '<math xmlns="http://www.w3.org/1998/Math/MathML">' + emit(root) + "</math>";
}
export function renderContent(content: Content, selected?: string | null) {
  if (content.kind === "math") return mathML(content.root, selected);
  if (content.kind === "text") return "<span>" + escapeText(content.text) + "</span>";
  const v = content.vertices.map(escapeText);
  const points = [[80, 16], [17, 98], [143, 98]];
  const labels = points.map(([x, y], i) => `<text x="${x}" y="${y + (i ? 17 : -5)}" text-anchor="middle">${v[i]}</text>`);
  return `<svg viewBox="0 0 160 120" width="160" role="img" aria-label="Triangle with vertices ${v.join(", ")}">
    <polygon points="${points.map(p => p.join(",")).join(" ")}" fill="none" stroke="currentColor"/>
    <g fill="currentColor">${labels.join("")}</g></svg>`;
}
export function renderOperation(line: Line) {
  if (!line.operation) return "";
  const notation = operationNotation(line.operation);
  const label = escapeText(line.operation);
  return '<span class="operation">Row operation · ' + (notation === line.operation ? label :
    '<span aria-hidden="true">' + escapeText(notation) + '</span><span class="sr-only">' + label + "</span>") + "</span>";
}
function renderLine(line: Line) {
  return (line.label ? "<strong>" + escapeText(line.label) + "</strong> " : "") + renderContent(line.content) + renderOperation(line);
}
export function submission(book: Book) {
  const title = escapeText(book.title);
  const pages = book.pages.map((p, i) => "<section><h2>Page " + (i + 1) + " · " + escapeText(p.title) + "</h2>" +
    p.questions.map((q, j) => {
      const lines = q.lines.map(l => '<li id="' + escapeText(l.id) + '">' +
        (matrixOf(l) ? "<strong>" + stepHeading(l, q.lines) + "</strong><div>" + renderLine(l) + "</div>" : renderLine(l)) + "</li>");
      const history = q.history.map(e => "<li>" + escapeText(e.description) + " · " + escapeText((e.after ?? e.before)!.id) +
        (e.after ? "<div>" + renderLine(e.after) + "</div>" : "") + "</li>");
      return "<h3>Question " + (j + 1) + "</h3><p>" + escapeText(q.title) + "</p>" +
        (lines.length ? "<ol>" + lines.join("") + "</ol>" : "<p>No answer recorded.</p>") +
        (history.length ? "<details><summary>Working history</summary><ol>" + history.join("") + "</ol></details>" : "");
    }).join("") + "</section>");
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    "<title>" + title + " · Homework</title><style>body{max-width:52rem;margin:2rem auto;padding:0 1rem;font:1.1rem/1.6 system-ui}li{margin:.7rem 0}math{font-size:1.25em}.operation{display:block}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}</style>" +
    "<main><h1>" + title + "</h1><p>Independent homework</p>" + pages.join("") + "</main></html>";
}
