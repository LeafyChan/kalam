import { Notebook, newWorkspace, question } from "./build/notebook.js";
import { VoiceEditor } from "./build/voice.js";
import { indexNumber } from "./build/matrix.js";
import { submission } from "./build/output.js";
import { microphone } from "./microphone.js";
import { answerPaper, clearPaper } from "./answer-paper.js";

const $ = id => document.getElementById(id);
const panels = ["auth", "teacher", "student", "assessment", "review"];
let panel, user, dashboard, attempt, notebook, editor, reviewing;
let busy = false, registering = false, sourceName = "";

function show(name) {
  panel = name;
  for (const id of panels) $(id).hidden = id !== name;
  $("voice-controls").hidden = name !== "student" && name !== "assessment";
  $("logout").hidden = !user;
  $("account").textContent = user ? user.name : "";
  $("options").replaceChildren();
  $("voice-tip").textContent = name === "assessment" ?
    "Dictate your answer, or say “write maths” followed by an expression. Say “repeat the question”, “undo”, or “submit assessment”." :
    "Say “help” to hear the dashboard commands.";
}
function announce(message, aloud = user?.role === "student") {
  $("status").textContent = message;
  if (aloud && message && window.speechSynthesis) {
    speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(message));
  }
}
async function api(path, method = "GET", body) {
  const upload = body instanceof File;
  const response = await fetch("/api/classroom" + path, {
    method, cache: "no-store", headers: body === undefined ? {} : { "Content-Type": upload ? "application/octet-stream" : "application/json" },
    body: upload ? body : body === undefined ? undefined : JSON.stringify(body),
  });
  const isJson = response.headers.get("content-type")?.includes("application/json");
  if (["/me", "/login", "/register"].includes(path) &&
      ([404, 405].includes(response.status) || (response.ok && !isJson))) {
    const error = Error("This address serves the page without the classroom account service. Open the classroom server to sign in or create an account.");
    error.missingClassroom = true; throw error;
  }
  const data = isJson ? await response.json() : {};
  if (!response.ok) {
    const message = typeof data.detail === "string" ? data.detail : data.detail?.[0]?.msg || "Request failed.";
    const error = Error(message); error.status = response.status; throw error;
  }
  return data;
}
async function act(task) {
  if (busy) return;
  busy = true;
  try { const message = await task(); if (message) announce(message); }
  catch (error) {
    if (error.status === 401 && panel !== "auth") reset();
    if (error.missingClassroom) {
      show("auth"); $("auth-title").textContent = "Open the classroom server";
      $("auth-form").hidden = true;
      $("classroom-address").hidden = !["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) || location.port === "8143";
    }
    announce(error.message);
  } finally { busy = false; }
}
function reset() {
  mic.close(); window.speechSynthesis?.cancel();
  user = dashboard = attempt = notebook = editor = reviewing = null;
  clearPaper($("answer")); clearPaper($("submitted-work"));
  for (const id of ["preview","inbox","published","assignments"]) $(id).replaceChildren();
  for (const id of ["join-code","author","review-title","work-title","question-text","counter","result","heard"]) $(id).textContent = "";
  $("auth-form").hidden = false; $("classroom-address").hidden = true;
  $("auth-form").reset(); $("publish-form").reset(); $("command-form").reset(); $("grade-form").reset();
  $("heard").hidden = true; sourceName = ""; registering = false; authFields(); show("auth");
}
const mic = microphone({
  onTranscript: text => {
    $("heard").textContent = "Heard “" + text + "”"; $("heard").hidden = false;
    return act(() => command(text));
  },
  onState: (active, label) => {
    $("voice").textContent = active ? "Stop voice session" : "Start voice session";
    $("voice").setAttribute("aria-pressed", String(active)); $("mic-state").textContent = label;
  },
  onError: message => announce(message),
  isSpeaking: () => busy || window.speechSynthesis?.speaking || window.speechSynthesis?.pending,
});
function authFields() {
  $("registration").hidden = !registering;
  const join = registering && $("role").value === "student";
  $("name").required = registering; $("code").required = join; $("code-field").hidden = !join;
  $("password").minLength = registering ? 8 : 1;
  $("password").autocomplete = registering ? "new-password" : "current-password";
  $("auth-title").textContent = $("auth-submit").textContent = registering ? "Create account" : "Sign in";
  $("auth-switch").textContent = registering ? "Use existing account" : "Create account";
}
$("auth-switch").onclick = () => { registering = !registering; authFields(); announce("", false); };
$("role").onchange = authFields;
$("auth-form").onsubmit = e => {
  e.preventDefault();
  act(async () => {
    const credentials = { username: $("username").value, password: $("password").value };
    if (registering) Object.assign(credentials, { name: $("name").value, role: $("role").value, code: $("code").value });
    await api(registering ? "/register" : "/login", "POST", credentials);
    $("password").value = "";
    user = await api("/me"); return home();
  });
};
$("logout").onclick = () => act(async () => { await api("/logout", "POST"); reset(); return "Signed out."; });

function button(text, task) {
  const b = document.createElement("button"); b.type = "button"; b.textContent = text;
  b.onclick = () => act(task); return b;
}
function gradeText(item) {
  return item.grade != null ? `Grade ${item.grade} out of 100.${item.feedback ? " " + item.feedback : ""}` :
    item.submitted ? "Submitted. Awaiting grade." : item.revision ? "In progress." : "Ready to start.";
}
function paintDashboard() {
  if (user.role === "teacher") {
    $("join-code").textContent = user.code;
    $("published").replaceChildren(...dashboard.assessments.map(a => {
      const li = document.createElement("li"); li.textContent = a.title; return li;
    }));
    const rows = dashboard.submissions.map(s => {
      const div = document.createElement("div"); div.className = "inbox-item";
      div.append(button(`${s.name} · ${s.title} · ${s.grade == null ? "Awaiting grade" : s.grade + "/100"}`, () => openReview(s)));
      return div;
    });
    $("inbox").replaceChildren(...(rows.length ? rows : ["No submissions yet."]));
  } else {
    $("assignments").replaceChildren(...dashboard.assessments.map((a, i) => {
      const li = document.createElement("li");
      li.append(button(a.title, () => openAssessment(a)), document.createTextNode(" · " + gradeText(a)));
      li.firstChild.setAttribute("aria-label", `Open assessment ${i + 1}, ${a.title}`); return li;
    }));
  }
}
async function refreshDashboard() {
  const data = await api("/dashboard");
  if (JSON.stringify(data) !== JSON.stringify(dashboard)) { dashboard = data; paintDashboard(); }
}
async function home() {
  const data = await api("/dashboard");
  attempt = notebook = editor = reviewing = null;
  dashboard = data; show(user.role); paintDashboard();
  clearPaper($("answer")); clearPaper($("submitted-work"));
  if (user.role === "student") {
    $("student").querySelector("h1").focus();
    return `Student dashboard. ${dashboard.assessments.length} assessments. Say list assessments or open assessment one.`;
  }
  return "Teacher dashboard.";
}
$("refresh-inbox").onclick = () => act(async () => { await refreshDashboard(); return "Submissions refreshed."; });
// Keep both dashboards current while preserving keyboard focus on unchanged lists.
setInterval(() => {
  if (!document.hidden && (panel === "teacher" || panel === "student") && !busy) {
    const current = panel, uid = user.id;
    api("/dashboard").then(data => {
      if (!busy && panel === current && user?.id === uid && JSON.stringify(data) !== JSON.stringify(dashboard)) { dashboard = data; paintDashboard(); }
    }).catch(() => {});
  }
}, 12000);

function questionField(value = "") {
  const label = document.createElement("label"); label.textContent = "Question " + ($("preview").children.length + 1);
  const input = document.createElement("textarea"); input.value = value; input.maxLength = 16000;
  label.append(input); $("preview").append(label); return input;
}
$("add-question").onclick = () => questionField().focus();
$("document").onchange = () => act(async () => {
  const file = $("document").files[0]; if (!file) return;
  const imported = await api("/import?filename=" + encodeURIComponent(file.name), "POST", file);
  sourceName = file.name;
  $("preview").replaceChildren(); imported.questions.forEach(q => questionField(q));
  if (!$("assessment-title").value) $("assessment-title").value = file.name.replace(/\.[^.]+$/, "");
  return `Imported ${imported.questions.length} questions. Review the text before publishing.`;
});
$("publish-form").onsubmit = e => {
  e.preventDefault();
  act(async () => {
    const questions = [...$("preview").querySelectorAll("textarea")].map(t => t.value.trim()).filter(Boolean);
    if (!questions.length) throw Error("Upload a question document or add a question.");
    await api("/assessments", "POST", { title: $("assessment-title").value, filename: sourceName, questions });
    $("publish-form").reset(); $("preview").replaceChildren(); sourceName = "";
    await refreshDashboard(); return "Assessment published to your class.";
  });
};
async function openReview(s) {
  const data = await api(`/assessments/${s.assessment}/submissions/${s.student}`);
  const book = data.work.books[0];
  reviewing = { ...s, book }; show("review");
  $("review-title").textContent = book.title; $("author").textContent = "Submitted by " + data.name;
  clearPaper($("submitted-work"));
  book.pages[0].questions.forEach((q, i) => {
    const heading = document.createElement("h2"); heading.textContent = `Question ${i + 1}. ${q.title}`;
    $("submitted-work").append(heading, answerPaper(q, true));
  });
  $("grade").value = data.grade ?? ""; $("feedback").value = data.feedback;
  $("review-title").focus(); return "Opened submitted work.";
}
$("back-teacher").onclick = () => act(home);
$("export-work").onclick = () => act(async () => {
  await document.fonts.ready;
  await new Promise(requestAnimationFrame);
  const doc = new DOMParser().parseFromString(submission(reviewing.book), "text/html");
  const author = doc.createElement("p"); author.textContent = "Submitted by " + reviewing.name;
  doc.querySelector("h1").after(author);
  const papers = $("submitted-work").querySelectorAll(".paper");
  doc.querySelectorAll("h3").forEach((heading, i) => {
    const ink = doc.createElement("div");
    for (const canvas of papers[i].querySelectorAll("canvas")) {
      const img = doc.createElement("img"); img.alt = ""; img.src = canvas.toDataURL();
      img.style.cssText = "display:block;width:100%;height:auto"; ink.append(img);
    }
    heading.nextElementSibling.after(ink);
  });
  const url = URL.createObjectURL(new Blob(["<!doctype html>" + doc.documentElement.outerHTML], { type: "text/html;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = "submitted-assessment.html"; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000); return "Downloaded the handwritten work and its transcript.";
});
$("grade-form").onsubmit = e => {
  e.preventDefault(); act(async () => {
    const { assessment, student } = reviewing;
    await api(`/assessments/${assessment}/submissions/${student}/grade`, "PUT", {
      grade: Number($("grade").value), feedback: $("feedback").value,
    });
    await home(); return "Grade returned to the student.";
  });
};

async function parse(text) {
  const response = await fetch("/api/expression", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ text }) });
  if (!response.ok) throw Error("Could not parse the expression. Please try again.");
  return (await response.json()).candidates;
}
function readQuestion() {
  return `Question ${notebook.data.question + 1} of ${attempt.questions.length}. ${notebook.question.title}`;
}
function paintAnswer() {
  $("work-title").textContent = attempt.title;
  $("counter").textContent = `Question ${notebook.data.question + 1} of ${attempt.questions.length}`;
  $("question-text").textContent = notebook.question.title;
  $("previous").disabled = notebook.data.question === 0;
  $("next-question").disabled = notebook.data.question + 1 === attempt.questions.length;
  $("edit-actions").hidden = !!attempt.submitted;
  $("result").textContent = attempt.submitted ? gradeText(attempt) : "";
  clearPaper($("answer")); $("answer").append(answerPaper(notebook.question));
  $("options").replaceChildren(...editor.choices.map((c, i) => button(c.label, () => command("option " + (i + 1)))));
  if (editor.choices.length) $("options").append(button("Cancel", () => command("cancel")));
}
async function openAssessment(item) {
  attempt = await api("/assessments/" + item.id);
  const data = attempt.work ?? newWorkspace();
  if (!attempt.work) data.books = [{ title: attempt.title, pages: [{ title: attempt.title, questions: attempt.questions.map(question) }] }];
  notebook = new Notebook(data); editor = new VoiceEditor(notebook, parse, () => {}, true);
  show("assessment"); paintAnswer(); $("work-title").focus();
  return attempt.title + ". " + readQuestion() + (attempt.submitted ? " " + gradeText(attempt) : "");
}
async function save(complete = false) {
  const receipt = await api("/assessments/" + attempt.id, "PUT", { revision: attempt.revision, work: notebook.data, complete });
  attempt.revision = receipt.revision;
}
function findItem(target) {
  const name = target.trim().toLowerCase();
  const index = indexNumber(name);
  if (index > 0 && dashboard.assessments[index - 1]) return dashboard.assessments[index - 1];
  const matches = dashboard.assessments.filter(a => a.title.toLowerCase() === name);
  if (matches.length === 1) return matches[0];
  throw Error("Which assessment? Say list assessments, then open assessment and its number.");
}
async function command(raw) {
  const text = raw.trim(), cmd = text.toLowerCase().replace(/[.?!]+$/, "").trim();
  if (!cmd) return;
  if (cmd === "stop voice session") { mic.close(); return "Voice session stopped."; }
  if (panel === "student") {
    await refreshDashboard();
    if (/^(?:list|read|show) (?:my |the )?(?:assessments|assignments|dashboard)$/.test(cmd))
      return dashboard.assessments.map((a, i) => `Assessment ${i + 1}. ${a.title}. ${gradeText(a)}`).join(" ") || "No assessments have been published yet.";
    if (/^(?:read|show|check) (?:my )?grades?$/.test(cmd))
      return dashboard.assessments.filter(a => a.grade != null).map(a => a.title + ". " + gradeText(a)).join(" ") || "No grades have been returned yet.";
    if (cmd === "refresh dashboard") return "Dashboard refreshed.";
    const open = /^(?:open|start|resume|review) (?:assessment |assignment )?(.+)$/.exec(cmd);
    if (open) return openAssessment(findItem(open[1]));
    return "Say list assessments, open assessment followed by its number or title, or read my grades.";
  }
  if (panel !== "assessment") return;
  if (/^(?:back to|go to|open|return to) (?:my |the )?dashboard$/.test(cmd)) return home();
  const request = cmd.replace(/^(?:(?:can|could) you |please )+/, "").replace(/[, ]+please$/, "");
  if (/^(?:(?:repeat|reread|read|say)(?: (?:(?:the |this |current )?question|it|that))?(?: again)?|what(?: is|'s) the question)$/.test(request))
    return readQuestion();
  if (/^(?:help|commands)$/.test(cmd)) return "Dictate an answer, or say write maths and an expression. Say repeat the question, read my answer, next question, undo, back to dashboard, or submit assessment.";
  if (/^(?:read my answer|review answer)$/.test(cmd)) return notebook.review();
  if (/^(?:submit|finish and submit|finish|complete|turn in|hand in)(?: (?:the |my |this )?(?:assessment|assignment|notebook))?$/.test(cmd)) {
    if (attempt.submitted) return "Already submitted. " + gradeText(attempt);
    if (editor.choices.length) return "Choose a reading or cancel before submitting.";
    await save(true);
    attempt.submitted = true; paintAnswer();
    await home(); return "Submitted to your teacher. You can read your grade here when it is returned.";
  }
  const jump = /^(?:(?:open|go to|read) )?question (\w+)$/.exec(cmd);
  const forward = /^(?:next question|go to (?:the )?next question)$/.test(cmd);
  const back = /^(?:previous question|go back one question)$/.test(cmd);
  const before = JSON.stringify(notebook.data);
  try {
    let message;
    if (jump || forward || back) {
      const i = jump ? indexNumber(jump[1]) - 1 : notebook.data.question + (forward ? 1 : -1);
      if (i < 0 || i >= attempt.questions.length) return "You are at the edge of this assessment. " + readQuestion();
      notebook.open(0, 0, i); editor.choices = []; message = readQuestion();
    } else {
      if (attempt.submitted) return "This assessment is submitted. Say read my answer, next question, or back to dashboard.";
      if (/^save(?: (?:assessment|assignment|notebook))?$/.test(cmd)) { await save(); return "Draft saved."; }
      message = await editor.command(text);
    }
    if (!attempt.submitted && JSON.stringify(notebook.data) !== before) await save();
    paintAnswer(); return message;
  } catch (error) {
    notebook = editor.notebook = new Notebook(JSON.parse(before)); editor.choices = [];
    paintAnswer(); throw error;
  }
}

document.addEventListener("click", e => {
  const b = e.target.closest?.("[data-cmd]"); if (b) act(() => command(b.dataset.cmd));
});
$("command-form").onsubmit = e => {
  e.preventDefault(); const input = $("command"); const value = input.value;
  act(async () => { const message = await command(value); if (input.value === value) input.value = ""; return message; });
};
$("voice").onclick = () => mic.toggle();
window.addEventListener("keydown", e => {
  if (!$("voice-controls").hidden && e.code === "Space" && !e.target.closest("input,textarea,select,button,a,summary")) {
    e.preventDefault(); if (!e.repeat) { window.speechSynthesis?.cancel(); mic.press(); }
  }
});
window.addEventListener("keyup", e => { if (e.code === "Space") mic.release(); });
window.addEventListener("pagehide", mic.close);
await act(async () => {
  try { user = await api("/me"); }
  catch (error) { reset(); if (error.status === 401) return "Sign in or create a classroom account."; throw error; }
  return home();
});
