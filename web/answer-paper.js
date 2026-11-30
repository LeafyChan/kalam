import { readContent } from "./build/notebook.js";
import { renderContent, renderOperation } from "./build/output.js";
import { stepHeading, operationNotation } from "./build/matrix.js";

const greek = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", theta: "θ", lambda: "λ",
  mu: "μ", nu: "ν", pi: "π", sigma: "σ", phi: "φ", omega: "ω", chi: "χ", infinity: "∞",
};
const superscripts = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "-": "⁻", "−": "⁻", n: "ⁿ" };
function toSuperscript(text) {
  return /^[0-9n−-]+$/.test(text) ? [...text].map(c => superscripts[c] ?? c).join("") : null;
}
function notation(node) {
  const parts = node.children.map(notation);
  const types = node.children.map(c => c.type);
  const wrap = (i, kinds) => kinds.includes(types[i]) ? "(" + parts[i] + ")" : parts[i];
  switch (node.type) {
    case "number": return String(node.value);
    case "symbol": return Object.hasOwn(greek, node.value) ? greek[node.value] : String(node.value);
    case "blank": return "□";
    case "matrix": return parts.map(row => "[  " + row + "  ]").join("\n");
    case "row": return parts.join("     ");
    case "group": return "(" + parts[0] + ")";
    case "root": return "√(" + parts[0] + ")";
    case "log": return "log(" + parts[0] + ")";
    case "ln": return "ln(" + parts[0] + ")";
    case "sin": case "cos": case "tan": return node.type + "(" + parts[0] + ")";
    case "abs": return "|" + parts[0] + "|";
    case "negate": return "−" + wrap(0, ["add", "subtract", "equals", "or"]);
    case "fraction": return wrap(0, ["add", "subtract", "equals", "or"]) + " / " + wrap(1, ["add", "subtract", "multiply", "fraction", "equals", "or"]);
    case "power": {
      const base = wrap(0, ["add", "subtract", "multiply", "fraction", "power", "negate", "equals", "log"]);
      const sup = (types[1] === "number" || types[1] === "symbol" || types[1] === "negate") ? toSuperscript(parts[1]) : null;
      if (sup) return base + sup;
      const exp = ["number", "symbol"].includes(types[1]) ? parts[1] : "(" + parts[1] + ")";
      return base + "^" + exp;
    }
    case "subscript": return parts[0] + "_" + parts[1];
    case "subtract": return parts[0] + " − " + wrap(1, ["add", "subtract", "equals"]);
    case "add": return parts.join(" + ");
    case "multiply": {
      let out = "";
      for (let i = 0; i < parts.length; i++) {
        const piece = wrap(i, ["add", "subtract", "equals"]);
        if (i === 0) { out = piece; continue; }
        const implicit = types[i - 1] === "number" && ["symbol", "power", "group", "log", "ln", "sin", "cos", "tan", "root", "abs"].includes(types[i]);
        out += (implicit ? "" : " · ") + piece;
      }
      return out;
    }
    case "equals": return parts.join(" = ");
    case "greater": return parts.join(" > ");
    case "less": return parts.join(" < ");
    case "greaterEqual": return parts.join(" ≥ ");
    case "lessEqual": return parts.join(" ≤ ");
    case "notEqual": return parts.join(" ≠ ");
    case "or": return parts.join(" or ");
    case "derivative": return `d/d${parts[1]}(${parts[0]})`;
    case "sum": return `Σ [${parts[1]}=${parts[2]}..${parts[3]}] ${parts[0]}`;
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

export function roughBook(questions, state, callbacks = {}) {
  const { activeQuestion = 0, activeLineId = null, pendingNewLine = false, submitted = false } = state;
  const book = document.createElement("div");
  book.className = "rough-book";
  questions.forEach((question, qi) => {
    const isActiveQ = qi === activeQuestion;
    const section = document.createElement("section");
    section.className = "rough-question";
    section.dataset.questionIndex = String(qi);
    section.dataset.active = String(isActiveQ);

    const header = document.createElement("button");
    header.type = "button";
    header.className = "rough-q-header";
    header.setAttribute("aria-current", isActiveQ ? "step" : "false");
    const qNum = document.createElement("span");
    qNum.className = "rough-q-num";
    qNum.textContent = `Q${qi + 1}`;
    const qTitle = document.createElement("span");
    qTitle.className = "rough-q-title";
    qTitle.textContent = question.title;
    header.append(qNum, qTitle);
    if (isActiveQ) {
      const badge = document.createElement("span");
      badge.className = "rough-q-badge";
      badge.textContent = submitted ? "Viewing" : "Active";
      header.append(badge);
    }
    header.onclick = () => callbacks.onSelectQuestion?.(qi);

    const paper = document.createElement("div");
    paper.className = "paper rough-space";
    paper.setAttribute("aria-hidden", "true");

    const transcript = document.createElement("details");
    transcript.className = "transcript rough-transcript";
    transcript.open = question.lines.length > 0 || isActiveQ;
    const summary = document.createElement("summary");
    summary.textContent = `Question ${qi + 1} transcript` + (question.lines.length ? ` (${question.lines.length} ${question.lines.length === 1 ? "line" : "lines"})` : "");
    const list = document.createElement("ol");

    for (let liIndex = 0; liIndex < question.lines.length; liIndex++) {
      const line = question.lines[liIndex];
      const content = line.content;
      const heading = stepHeading(line, question.lines);
      const row = document.createElement("div");
      row.className = "rough-line";
      const isLineActive = isActiveQ && !pendingNewLine && line.id === activeLineId;
      row.dataset.lineActive = String(isLineActive);
      const canvas = document.createElement("canvas");
      canvas.ink = [heading, line.label, content.kind === "math" ? notation(content.root) : readContent(content),
        line.operation && operationNotation(line.operation)].filter(Boolean).join("\n");
      row.append(canvas);
      row.onclick = () => callbacks.onSelectLine?.(qi, line.id);
      paper.append(row);

      const li = document.createElement("li");
      li.append(document.createTextNode([heading, line.label].filter(Boolean).join(" · ") + " "));
      li.insertAdjacentHTML("beforeend", renderContent(content) + renderOperation(line));
      list.append(li);
    }

    const gap = document.createElement("div");
    gap.className = "rough-gap";
    if (isActiveQ && !submitted) {
      if (!question.lines.length || pendingNewLine) {
        const cursor = document.createElement("div");
        cursor.className = "rough-cursor";
        cursor.textContent = `Line ${question.lines.length + 1} · Speak or type to write on this line…`;
        gap.append(cursor);
      } else {
        const nextHint = document.createElement("div");
        nextHint.className = "rough-next-hint";
        nextHint.textContent = `Writing on line ${question.lines.findIndex(l => l.id === activeLineId) + 1 || question.lines.length} — say “next line” or click here to move to line ${question.lines.length + 1}`;
        nextHint.onclick = () => callbacks.onNextLine?.(qi);
        gap.append(nextHint);
      }
    } else if (!question.lines.length && !submitted) {
      const emptyHint = document.createElement("div");
      emptyHint.className = "rough-empty-hint";
      emptyHint.textContent = "Click this question or say “question " + (qi + 1) + "” to write here";
      emptyHint.onclick = () => callbacks.onSelectQuestion?.(qi);
      gap.append(emptyHint);
    }
    paper.append(gap);

    transcript.append(summary, list);
    if (!list.children.length) {
      const none = document.createElement("p");
      none.className = "hint";
      none.textContent = "No answer recorded yet.";
      transcript.append(none);
    }

    section.append(header, paper, transcript);
    book.append(section);
    observer.observe(paper);
    loadedFont.then(() => { if (paper.isConnected && paper.dataset.width) redraw(paper, Number(paper.dataset.width)); });
  });
  return book;
}

function wrapText(ctx, text, maxWidth) {
  const rows = [];
  for (const paragraph of String(text || "").split("\n")) {
    let row = "";
    for (const word of paragraph.split(/(?<=\s)/)) {
      if (row && ctx.measureText(row + word).width > maxWidth) { rows.push(row.trimEnd()); row = ""; }
      for (const char of word) {
        if (row && ctx.measureText(row + char).width > maxWidth) { rows.push(row); row = ""; }
        row += char;
      }
    }
    rows.push(row);
  }
  return rows;
}

function encodeJpegPagesToPdf(jpegs, pixelW, pixelH) {
  const PW = 595, PH = 842;
  const encoder = new TextEncoder();
  const chunks = [];
  let offset = 0;
  const pushBytes = bytes => { chunks.push(bytes); offset += bytes.length; };
  const pushStr = str => pushBytes(encoder.encode(str));

  // PDF 1.4 binary header
  pushBytes(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 226, 227, 207, 211, 10]));
  const totalObjs = 2 + jpegs.length * 3;
  const offsets = new Array(totalObjs + 1).fill(0);
  const pageIds = jpegs.map((_, p) => 5 + p * 3);

  offsets[1] = offset;
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  offsets[2] = offset;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${jpegs.length} >>\nendobj\n`);

  const contentStream = `q ${PW} 0 0 ${PH} 0 0 cm /Im1 Do Q\n`;
  for (let p = 0; p < jpegs.length; p++) {
    const imgId = 3 + p * 3;
    const contentId = 4 + p * 3;
    const pageId = 5 + p * 3;
    const jpeg = jpegs[p];

    offsets[imgId] = offset;
    pushStr(
      `${imgId} 0 obj\n` +
      `<< /Type /XObject /Subtype /Image /Width ${pixelW} /Height ${pixelH} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`
    );
    pushBytes(jpeg);
    pushStr("\nendstream\nendobj\n");

    offsets[contentId] = offset;
    pushStr(`${contentId} 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`);

    offsets[pageId] = offset;
    pushStr(
      `${pageId} 0 obj\n` +
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] ` +
      `/Resources << /XObject << /Im1 ${imgId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );
  }

  const xrefOffset = offset;
  pushStr(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
  for (let id = 1; id <= totalObjs; id++) {
    pushStr(String(offsets[id]).padStart(10, "0") + " 00000 n \n");
  }
  pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const out = new Uint8Array(offset);
  let pos = 0;
  for (const chunk of chunks) { out.set(chunk, pos); pos += chunk.length; }
  return out;
}

export async function notebookPdf(book, authorName = "") {
  await document.fonts.ready;
  await loadedFont;

  const W = 1240, H = 1754;
  const MARGIN_X = 128, TEXT_X = 154, RIGHT_PAD = 72;
  const MAX_W = W - TEXT_X - RIGHT_PAD;
  const LINE_H = 48;
  const FIRST_RULE_Y = 208;
  const BOTTOM_Y = H - 108;

  const pages = [];
  let canvas, ctx, y;

  function startPage(isFirst) {
    canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    ctx = canvas.getContext("2d");

    // White rough-book sheet
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);

    // Horizontal light-blue notebook rules
    ctx.strokeStyle = "#dce8f5";
    ctx.lineWidth = 1.5;
    for (let ry = FIRST_RULE_Y; ry <= BOTTOM_Y; ry += LINE_H) {
      ctx.beginPath();
      ctx.moveTo(0, ry);
      ctx.lineTo(W, ry);
      ctx.stroke();
    }

    // Vertical red left margin rule
    ctx.strokeStyle = "#f0b3b0";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(MARGIN_X, 0);
    ctx.lineTo(MARGIN_X, H);
    ctx.stroke();

    // Header
    ctx.fillStyle = "#182b28";
    if (isFirst) {
      ctx.font = '600 34px Georgia, serif';
      ctx.fillText((book.title || "Assessment").slice(0, 64), TEXT_X, 82);
      ctx.fillStyle = "#465d58";
      ctx.font = '500 20px system-ui, sans-serif';
      const subtitle = [authorName ? "Student: " + authorName : "", new Date().toLocaleDateString()].filter(Boolean).join("  ·  ");
      if (subtitle) ctx.fillText(subtitle, TEXT_X, 122);
    } else {
      ctx.fillStyle = "#465d58";
      ctx.font = '600 22px Georgia, serif';
      ctx.fillText((book.title || "Assessment").slice(0, 72) + " (continued)", TEXT_X, 108);
    }
    ctx.strokeStyle = "#c8d5cf";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(TEXT_X, 152);
    ctx.lineTo(W - RIGHT_PAD, 152);
    ctx.stroke();

    y = FIRST_RULE_Y;
    pages.push(canvas);
  }

  function ensureSpace(rowsNeeded) {
    if (y + rowsNeeded * LINE_H > BOTTOM_Y + 4) startPage(false);
  }

  startPage(true);
  const questions = book.pages?.[0]?.questions ?? [];
  const handFont = '30px "Kalam Hand", "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
  const qFont = '600 24px Georgia, serif';

  questions.forEach((q, qi) => {
    ctx.font = qFont;
    const qRows = wrapText(ctx, q.title, MAX_W);
    ensureSpace(qRows.length + 1);

    // Margin question number
    ctx.fillStyle = "#a03d3a";
    ctx.font = '700 24px Georgia, serif';
    ctx.textAlign = "right";
    ctx.fillText(`Q${qi + 1}`, MARGIN_X - 18, y - 10);
    ctx.textAlign = "left";

    // Question prompt
    ctx.fillStyle = "#182b28";
    ctx.font = qFont;
    for (const row of qRows) {
      ensureSpace(1);
      ctx.fillText(row, TEXT_X, y - 10);
      y += LINE_H;
    }

    // Answer lines
    if (!q.lines.length) {
      ensureSpace(1);
      ctx.fillStyle = "#7b8f8a";
      ctx.font = 'italic 22px system-ui, sans-serif';
      ctx.fillText("(No answer written)", TEXT_X, y - 10);
      y += LINE_H;
    } else {
      ctx.fillStyle = "#183c62";
      ctx.font = handFont;
      for (const line of q.lines) {
        const content = line.content;
        const heading = stepHeading(line, q.lines);
        const ink = [heading, line.label, content.kind === "math" ? notation(content.root) : readContent(content),
          line.operation && operationNotation(line.operation)].filter(Boolean).join("\n");
        const rows = wrapText(ctx, ink, MAX_W);
        for (const row of rows) {
          ensureSpace(1);
          ctx.fillStyle = "#183c62";
          ctx.font = handFont;
          ctx.fillText(row, TEXT_X, y - 10);
          y += LINE_H;
        }
      }
    }

    // Gap between questions
    y += LINE_H;
    if (qi < questions.length - 1 && y <= BOTTOM_Y) {
      ctx.save();
      ctx.strokeStyle = "#d5e0da";
      ctx.setLineDash([8, 8]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(TEXT_X, y - LINE_H / 2);
      ctx.lineTo(W - RIGHT_PAD, y - LINE_H / 2);
      ctx.stroke();
      ctx.restore();
    }
  });

  // Page numbers
  pages.forEach((pCanvas, idx) => {
    const pCtx = pCanvas.getContext("2d");
    pCtx.fillStyle = "#627873";
    pCtx.font = '500 18px system-ui, sans-serif';
    pCtx.textAlign = "right";
    pCtx.fillText(`Page ${idx + 1} of ${pages.length}`, W - RIGHT_PAD, H - 46);
  });

  const jpegs = [];
  for (const pCanvas of pages) {
    const blob = await new Promise((resolve, reject) =>
      pCanvas.toBlob(b => (b ? resolve(b) : reject(Error("Could not render notebook PDF."))), "image/jpeg", 0.88)
    );
    jpegs.push(new Uint8Array(await blob.arrayBuffer()));
  }

  const pdfBytes = encodeJpegPagesToPdf(jpegs, W, H);
  const slug = (book.title || "assessment").trim().replace(/[^\p{L}\d._-]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "assessment";
  return new File([pdfBytes], `${slug}-notebook.pdf`, { type: "application/pdf" });
}
