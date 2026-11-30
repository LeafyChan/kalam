import { microphone } from "./microphone.js";
import { notebookPdf } from "./answer-paper.js";

const $ = id => document.getElementById(id);
let storageKey;
function announce(message, aloud = true) {
  $("status").textContent = message;
  if (aloud && window.speechSynthesis) {
    speechSynthesis.cancel();
    speechSynthesis.speak(new SpeechSynthesisUtterance(message));
  }
}

async function start() {
  const response = await fetch("/api/classroom/me", {cache:"no-store"});
  if (!response.ok) { location.replace("/"); return; }
  const user = await response.json();
  if (user.role !== "student") { location.replace("/"); return; }
  storageKey = "kalam.personal.v1." + user.id;
  const [{ Notebook }, { VoiceEditor }, { submission, renderContent, renderOperation },
    { matrixOf, selectedCell, cellValue, position, stepHeading }] = await Promise.all([
    import("./build/notebook.js"), import("./build/voice.js"), import("./build/output.js"), import("./build/matrix.js"),
  ]);
  let saved = localStorage.getItem(storageKey);
  function restore(value) {
    if (!value) return new Notebook({version:1, books:[{title:"My notebook",pages:[{title:"Page 1",questions:[{title:"Notes",lines:[],history:[],undo:[],redo:[]}]}]}],book:0,page:0,question:0,lineId:null,selection:null,nextLine:1});
    const data = JSON.parse(value);
    if (data.version !== 1 || !data.books?.[data.book]?.pages?.[data.page]?.questions?.[data.question])
      throw Error("Could not open the saved notebook.");
    return new Notebook(data);
  }
  let notebook = restore(saved);
  async function parse(text) {
    const result = await fetch("/api/expression", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    if (!result.ok) throw Error("The expression service could not process this command.");
    return (await result.json()).candidates;
  }
  async function explain(question, request) {
    announce("Explaining the question…", false);
    const result = await fetch("/api/explain", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, request, mode: "notebook" }),
    });
    const data = result.headers.get("content-type")?.includes("application/json") ? await result.json() : {};
    if (!result.ok) throw Error(typeof data.detail === "string" ? data.detail : "Could not explain the question right now.");
    return data.explanation;
  }
  function download() {
    const url = URL.createObjectURL(new Blob([submission(notebook.book)], { type: "text/html;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = notebook.book.title.replace(/[^\p{L}\d-]+/gu, "-") + "-homework.html";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const editor = new VoiceEditor(notebook, parse, download, false, explain);
  $("export-pdf").onclick = async () => {
    if (busy) return;
    busy = true;
    try {
      const book = notebook.book;
      const flattened = {...book, pages:[{title:book.title, questions:book.pages.flatMap(p => p.questions.map(q => ({...q,title:p.title + (p.questions.length > 1 ? " — " + q.title : "")})))}]};
      const file = await notebookPdf(flattened, user.name);
      const url = URL.createObjectURL(file), a = document.createElement("a");
      a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 30000);
      announce("PDF exported.");
    } catch (e) { announce(e.message); } finally { busy = false; }
  };
  $("new-page").onclick = () => {
    let i = notebook.book.pages.length + 1;
    while (notebook.book.pages.some(p => p.title === "Page " + i)) i++;
    run("create page Page " + i);
  };
  const mic = microphone({
    onTranscript: text => {
      $("heard").hidden = false;
      $("heard").textContent = "Heard “" + text + "”";
      if (/^stop voice session[.!]?$/i.test(text.trim())) { mic.close(); announce("Voice session stopped."); return; }
      return run(text);
    },
    onError: announce,
    onState: (active, state) => {
      $("voice").setAttribute("aria-pressed", String(active));
      $("voice").textContent = active ? "Stop voice session" : "Start voice session";
      $("mic-state").textContent = state;
    },
    isSpeaking: () => window.speechSynthesis?.speaking || window.speechSynthesis?.pending || busy,
  });
  function button(label, command) {
    const b = document.createElement("button");
    b.textContent = label;
    b.dataset.command = command;
    return b;
  }
  function render() {
    const n = notebook;
    $("books").replaceChildren(...n.data.books.map((b, i) => new Option(b.title, i)));
    $("books").value = n.data.book;
    $("pages").replaceChildren(...n.book.pages.map((p, i) => {
      const b = button((i + 1) + ". " + p.title, "open page " + (i + 1));
      if (i === n.data.page) b.setAttribute("aria-current", "page");
      return b;
    }));
    $("questions").replaceChildren(...n.page.questions.map((_, i) => new Option("Question " + (i + 1), i)));
    $("questions").value = n.data.question;
    $("page-title").textContent = n.page.title;
    $("page-picker").replaceChildren(...n.book.pages.map((p,i)=>new Option(p.title,i)));
    $("page-picker").value = n.data.page;
    $("prev-page").disabled = n.data.page === 0;
    $("next-page").disabled = n.data.page === n.book.pages.length - 1;
    $("page-number").textContent = n.book.title + " / Page " + (n.data.page + 1);
    $("prompt").textContent = n.question.title;
    $("empty").hidden = !!n.lines.length;
    const matrix = matrixOf(n.line);
    $("matrix-tools").hidden = !matrix;
    if (matrix) {
      const cell = selectedCell(matrix, n.data.selection);
      const row = matrix.children.findIndex(r => r.id === n.data.selection);
      const selection = cell ? position(cell.row, cell.column) + ": " + cellValue(cell.cell) :
        row >= 0 ? "Row " + (row + 1) : matrix.id === n.data.selection ? "Whole matrix" : n.math({ action: "where_am_i" });
      $("selection").textContent = "Selected in step " + (n.index + 1) + " · " + selection;
      $("command").setAttribute("aria-describedby", "selection");
    } else $("command").removeAttribute("aria-describedby");
    $("lines").replaceChildren(...n.lines.map((line, i) => {
      const li = document.createElement("li");
      const b = button("", "go to line " + (i + 1));
      const current = line.id === n.data.lineId;
      if (current) b.setAttribute("aria-current", "true");
      if (matrixOf(line)) {
        const heading = document.createElement("strong");
        heading.className = "step-heading";
        heading.textContent = stepHeading(line, n.lines);
        b.append(heading);
        if (current) b.setAttribute("aria-describedby", "selection");
      }
      if (line.label) b.append(document.createTextNode(line.label + " · "));
      b.insertAdjacentHTML("beforeend", renderContent(line.content, current ? n.data.selection : null));
      b.insertAdjacentHTML("beforeend", renderOperation(line));
      li.append(b);
      return li;
    }));
    const choices = editor.choices.map((c, i) => button((i + 1) + ". " + c.label, "option " + (i + 1)));
    if (choices.length) choices.push(button("Cancel", "cancel"));
    $("choices").replaceChildren(...choices);
  }
  let busy = false;
  async function run(input) {
    if (busy || !input.trim()) return;
    busy = true;
    const before = JSON.stringify(notebook.data);
    try {
      const result = await editor.command(input);
      const updated = JSON.stringify(notebook.data);
      const save = () => {
        if (localStorage.getItem(storageKey) !== saved) throw Error("This notebook changed in another tab. Please repeat the command.");
        if (updated !== before) {
          localStorage.setItem(storageKey, updated);
          saved = updated;
        }
      };
      if (navigator.locks) await navigator.locks.request(storageKey, save);
      else save();
      announce(result);
    } catch (error) {
      const current = localStorage.getItem(storageKey);
      notebook = editor.notebook = restore(current !== saved ? current : before);
      saved = current;
      editor.choices = [];
      announce(error.name === "QuotaExceededError" ? "Storage is full. This edit could not be saved." : error.message);
    } finally { busy = false; render(); }
  }
  document.addEventListener("click", e => {
    const b = e.target.closest?.("[data-command]");
    if (b) {
      const group = b.parentElement;
      const command = b.dataset.command;
      run(command).then(() => {
        if (!b.isConnected && document.activeElement === document.body) {
          const next = Array.from(group.querySelectorAll("button")).find(item => item.dataset.command === command);
          (next ?? $("command")).focus();
        }
      });
    }
  });
  $("page-picker").onchange = e => run("open page " + (Number(e.target.value)+1));
  $("prev-page").onclick = () => run("open page " + notebook.data.page);
  $("next-page").onclick = () => run("open page " + (notebook.data.page+2));
  $("books").onchange = e => run("open notebook " + (Number(e.target.value) + 1));
  $("questions").onchange = e => run("open question " + (Number(e.target.value) + 1));
  $("voice").onclick = () => mic.toggle();
  $("form").onsubmit = e => { e.preventDefault(); if (!busy) { const value = $("command").value; $("command").value = ""; run(value); } };
  window.addEventListener("keydown", e => {
    if (editor.choices.length && /^[1-9]$/.test(e.key) && !e.target.closest("input,select,textarea,[contenteditable]")) {
      e.preventDefault();
      if (!e.repeat) run("option " + e.key);
    }
    if (e.code === "Space" && !e.target.closest("input,select,textarea,button,summary,a,[contenteditable]")) {
      e.preventDefault();
      if (!e.repeat) { window.speechSynthesis?.cancel(); mic.press(); }
    }
  });
  window.addEventListener("keyup", e => { if (e.code === "Space") mic.release(); });
  window.addEventListener("pagehide", mic.close);
  window.addEventListener("storage", e => {
    if (busy || (e.key !== storageKey && e.key !== null)) return;
    saved = localStorage.getItem(storageKey); notebook = editor.notebook = restore(saved); editor.choices = [];
    render(); announce("Opened the latest saved notebook.", false);
  });
  render();
  announce(notebook.location() + ". Ready for a command.", false);
}
start().catch(error => announce("Could not open the notebook. " + error.message +
  " Check browser storage and run npm run build in the engine directory.", false));
