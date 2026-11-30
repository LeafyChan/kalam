import { readContent } from "./build/notebook.js";
import { renderContent, renderOperation } from "./build/output.js";
import { stepHeading, operationNotation } from "./build/matrix.js";

function notation(node) {
  const parts = node.children.map(notation);
  switch (node.type) {
    case "number": case "symbol": return String(node.value);
    case "blank": return "□";
    case "matrix": return parts.map(row => "[  " + row + "  ]").join("\n");
    case "row": return parts.join("     ");
    case "group": return "(" + parts[0] + ")";
    case "root": return "√(" + parts[0] + ")";
    case "negate": return "−(" + parts[0] + ")";
    case "fraction": return "(" + parts[0] + ") / (" + parts[1] + ")";
    case "power": return "(" + parts[0] + ")^(" + parts[1] + ")";
    case "subtract": return "(" + parts.join(" − ") + ")";
    case "add": return "(" + parts.join(" + ") + ")";
    case "multiply": return parts.join(" · ");
    case "equals": return parts.join(" = ");
    case "or": return parts.join(" or ");
    case "integral": return `∫ [${parts[2]}, ${parts[3]}] ${parts[0]} d${parts[1]}`;
    case "evaluation": return `[${parts[0]}] from ${parts[1]} to ${parts[2]}`;
    default: return readContent({ kind: "math", root: node });
  }
}

const font = '23px "Kalam Hand", "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
function draw(canvas, text, width) {
  const ctx = canvas.getContext("2d");
  ctx.font = font;
  const rows = [];
  for (const paragraph of text.split("\n")) {
    let row = "";
    for (const word of paragraph.split(/(?<=\s)/)) {
      if (row && ctx.measureText(row + word).width > width - 12) { rows.push(row.trimEnd()); row = ""; }
      for (const char of word) {
        if (row && ctx.measureText(row + char).width > width - 12) { rows.push(row); row = ""; }
        row += char;
      }
    }
    rows.push(row);
  }
  const height = rows.length * 36;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.ceil(width * ratio);
  canvas.height = Math.ceil(height * ratio);
  canvas.style.height = height + "px";
  ctx.scale(ratio, ratio);
  ctx.font = font;
  ctx.fillStyle = "#183c62";
  rows.forEach((line, i) => ctx.fillText(line, 4, i * 36 + 28));
}

// The canvas and its accessible transcript are independent views of the same
// saved lines. Resize only the ink layer when the paper changes width.
function redraw(paper, width) {
  if (width <= 0) return;
  paper.dataset.width = width;
  for (const canvas of paper.querySelectorAll("canvas")) draw(canvas, canvas.ink, width);
}
const loadedFont = document.fonts.load(font).catch(() => []);
const observer = new ResizeObserver(entries => {
  for (const { target, contentRect } of entries) {
    const width = Math.floor(contentRect.width);
    if (width > 0 && target.dataset.width !== String(width)) {
      redraw(target, width);
    }
  }
});
export function clearPaper(container) {
  for (const paper of container.querySelectorAll(".paper")) observer.unobserve(paper);
  container.replaceChildren();
}
export function answerPaper(question, showHistory = false) {
  const wrap = document.createElement("div");
  const paper = document.createElement("div");
  paper.className = "paper";
  paper.setAttribute("aria-hidden", "true");
  if (!question.lines.length) {
    const empty = document.createElement("p");
    empty.className = "empty"; empty.textContent = "No answer recorded yet."; paper.append(empty);
  }
  const transcript = document.createElement("details");
  transcript.className = "transcript"; transcript.open = true;
  const summary = document.createElement("summary");
  summary.textContent = "Answer transcript";
  const list = document.createElement("ol");
  for (const line of question.lines) {
    const canvas = document.createElement("canvas");
    const content = line.content;
    const heading = stepHeading(line, question.lines);
    canvas.ink = [heading, line.label, content.kind === "math" ? notation(content.root) : readContent(content),
      line.operation && operationNotation(line.operation)].filter(Boolean).join("\n");
    paper.append(canvas);
    const li = document.createElement("li");
    li.append(document.createTextNode([heading, line.label].filter(Boolean).join(" · ") + " "));
    li.insertAdjacentHTML("beforeend", renderContent(content) + renderOperation(line));
    list.append(li);
  }
  transcript.append(summary, list);
  if (!list.children.length) transcript.append(document.createTextNode("No answer recorded yet."));
  wrap.append(paper, transcript);
  observer.observe(paper);
  loadedFont.then(() => { if (paper.isConnected && paper.dataset.width) redraw(paper, Number(paper.dataset.width)); });
  if (showHistory && question.history.length) {
    const details = document.createElement("details");
    const title = document.createElement("summary"); title.textContent = "Working history";
    const history = document.createElement("ol");
    for (const edit of question.history) {
      const li = document.createElement("li"); li.textContent = edit.description;
      if (edit.after) li.insertAdjacentHTML("beforeend", " · " + renderContent(edit.after.content));
      history.append(li);
    }
    details.append(title, history); wrap.append(details);
  }
  return wrap;
}
