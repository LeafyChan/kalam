import { Notebook, newWorkspace, question } from "./build/notebook.js";
import { VoiceEditor } from "./build/voice.js";
import { cellValue, indexNumber, matrixOf, position, selectedCell } from "./build/matrix.js";
import { submission } from "./build/output.js";
import { microphone } from "./microphone.js";
import { answerPaper, clearPaper, notebookPdf, roughBook } from "./answer-paper.js";

const $ = id => document.getElementById(id);
const panels = ["auth", "teacher", "teacher-class", "student", "assessment", "review"];
const classSections = [...document.querySelectorAll("[data-class-section]")];
const submissionFilters = [...document.querySelectorAll("[data-submission-filter]")];
const classThemes = ["fern", "navy", "plum", "ochre", "teal", "terracotta"];
let panel, user, dashboard, attempt, notebook, editor, reviewing;
let busy = false, registering = false, sourceName = "";
let roomId = 0, submissionFilter = "all";

function show(name) {
  panel = name;
  document.body.dataset.panel = name;
  for (const id of panels) $(id).hidden = id !== name && !(name === "assessment" && id === "student");
  $("student").inert = name === "assessment";
  $("voice-controls").hidden = name !== "student" && name !== "assessment";
  if (name !== "assessment") {
    $("cell-selection").textContent = "";
    $("command").removeAttribute("aria-describedby");
  }
  $("logout").hidden = !user;
  $("account").textContent = user ? user.name : "";
  $("options").replaceChildren();
  $("voice-tip").textContent = name === "assessment" ?
    "Dictate your answer or say “write maths” for equations. Say “next line” to move down, “repeat the question”, “explain the question”, or “submit assessment”." :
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
  roomId = 0; submissionFilter = "all";
  clearPaper($("answer")); clearPaper($("submitted-work"));
  for (const id of ["preview","inbox","published","assignments","roster","class-cards","student-room","people-teacher"]) $(id).replaceChildren();
  $("new-room-dialog").close();
  $("review-pdf").hidden = true; $("review-pdf-link").removeAttribute("href");
  $("review-pdf-view").removeAttribute("href"); $("review-pdf-name").textContent = "";
  for (const id of ["join-form","new-room-form","add-member-form"]) $(id).reset();
  for (const id of ["join-code","roster-join-code","class-teacher","author","review-title","work-title","question-text","counter","result","heard"]) $(id).textContent = "";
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
  $("name").required = registering; $("code-field").hidden = !join;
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
function inRoom(items) {
  return roomId ? items.filter(item => item.classroom_id === roomId) : items;
}
function textElement(tag, content, className) {
  const element = document.createElement(tag);
  element.textContent = content;
  if (className) element.className = className;
  return element;
}
function countLabel(count, unit) {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}
function initials(name = "") {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "K";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}
function openNewRoomDialog() {
  $("new-room-form").reset(); $("new-room-error").textContent = "";
  $("new-room-dialog").showModal();
}
function setSubmissionFilter(filter) {
  submissionFilter = filter;
  for (const control of submissionFilters) {
    control.setAttribute("aria-pressed", String(control.dataset.submissionFilter === filter));
  }
  if (panel === "teacher-class") paintClassWorkspace();
}
for (const control of submissionFilters) {
  control.onclick = () => setSubmissionFilter(control.dataset.submissionFilter);
}
function paintClassCards() {
  const focused = document.activeElement?.dataset?.roomId;
  const teacherBadge = initials(user?.name);
  const cards = dashboard.rooms.map(room => {
    const card = button("", () => openTeacherClass(room));
    card.className = "class-card";
    card.dataset.roomId = room.id;
    card.dataset.theme = classThemes[room.id % classThemes.length];
    card.setAttribute("aria-label", "Open class " + room.name);
    const cover = document.createElement("span");
    cover.className = "class-card-cover";
    const title = textElement("span", room.name, "class-card-title");
    const code = textElement("span", "Code · " + room.join_code, "class-card-code");
    cover.append(title, code);
    const avatar = textElement("span", teacherBadge, "class-card-avatar");
    avatar.setAttribute("aria-hidden", "true");
    const students = dashboard.roster.filter(s => s.classroom_id === room.id).length;
    const assessments = dashboard.assessments.filter(a => a.classroom_id === room.id).length;
    const submissions = dashboard.submissions.filter(s => s.classroom_id === room.id);
    const pdfs = submissions.filter(s => s.pdf_name).length;
    const ungraded = submissions.filter(s => s.grade == null).length;
    const body = document.createElement("span");
    body.className = "class-card-body";
    const info = textElement("span", countLabel(students, "student") + " · " +
      countLabel(assessments, "assessment"), "class-card-info");
    info.id = `class-info-${room.id}`;
    card.setAttribute("aria-describedby", info.id);
    const activityText = submissions.length ?
      countLabel(submissions.length, "submission") + (pdfs ? " · " + countLabel(pdfs, "PDF") : "") :
      "No submissions yet";
    body.append(info, textElement("span", activityText, "class-card-activity"));
    const footer = document.createElement("span");
    footer.className = "class-card-footer";
    const badges = document.createElement("span");
    badges.className = "class-card-badges";
    if (ungraded) badges.append(textElement("span", `${ungraded} to grade`, "class-card-pill"));
    if (pdfs) badges.append(textElement("span", countLabel(pdfs, "PDF"), "class-card-pill"));
    const cue = textElement("span", "Manage class →");
    footer.append(badges, cue);
    card.append(cover, avatar, body, footer);
    const item = document.createElement("li"); item.append(card); return item;
  });
  const addBtn = document.createElement("button");
  addBtn.type = "button";
  addBtn.className = "add-class-card";
  addBtn.setAttribute("aria-label", "Add another class");
  addBtn.onclick = openNewRoomDialog;
  const plus = textElement("span", "+", "add-class-plus");
  plus.setAttribute("aria-hidden", "true");
  addBtn.append(plus, textElement("span", "Add another class", "add-class-label"),
    textElement("span", "Set up another course", "add-class-hint"));
  const addItem = document.createElement("li");
  addItem.className = "add-class-item";
  addItem.append(addBtn);
  $("class-cards").replaceChildren(...cards, addItem);
  $("no-classes").hidden = dashboard.rooms.length > 0;
  if (focused) $("class-cards").querySelector(`[data-room-id="${focused}"]`)?.focus();
}
function paintClassWorkspace() {
  const roster = inRoom(dashboard.roster);
  const assessments = inRoom(dashboard.assessments);
  const submissions = inRoom(dashboard.submissions);
  const pdfCount = submissions.filter(s => s.pdf_name).length;
  $("metric-students").textContent = String(roster.length);
  $("metric-assessments").textContent = String(assessments.length);
  $("metric-submissions").textContent = String(submissions.length);
  $("metric-pdfs").textContent = String(pdfCount);
  if (user) {
    const tAvatar = textElement("span", initials(user.name), "person-avatar teacher-avatar");
    tAvatar.setAttribute("aria-hidden", "true");
    const tMeta = document.createElement("div");
    tMeta.append(textElement("div", user.name, "person-name"), textElement("div", "@" + user.username, "person-handle"));
    $("people-teacher").replaceChildren(tAvatar, tMeta);
  }
  $("roster").replaceChildren(...roster.map(s => {
    const li = document.createElement("li");
    const row = document.createElement("div");
    row.className = "person-row";
    const avatar = textElement("span", initials(s.name), "person-avatar");
    avatar.setAttribute("aria-hidden", "true");
    const meta = document.createElement("div");
    meta.append(textElement("div", s.name, "person-name"), textElement("div", "@" + s.username, "person-handle"));
    row.append(avatar, meta);
    li.append(row);
    return li;
  }));
  $("no-students").hidden = roster.length > 0;
  $("published").replaceChildren(...assessments.map(a => {
    const li = document.createElement("li");
    li.className = "assessment-item";
    const related = submissions.filter(s => s.assessment === a.id);
    const relatedPdfs = related.filter(s => s.pdf_name).length;
    li.append(textElement("span", a.title, "assessment-title"));
    const meta = document.createElement("div");
    meta.className = "assessment-meta";
    if (a.filename) meta.append(textElement("span", a.filename, "meta-chip"));
    meta.append(textElement("span", countLabel(related.length, "submission")));
    if (relatedPdfs) meta.append(textElement("span", countLabel(relatedPdfs, "PDF"), "meta-chip"));
    li.append(meta);
    const controls = document.createElement("div");
    controls.className = "actions";
    const edit = button("Edit", () => {
      $("edit-assessment-title").value = a.title;
      $("edit-assessment-questions").value = a.questions.join("\n\n");
      $("edit-assessment-form").dataset.id = a.id;
      $("edit-assessment-dialog").showModal();
    });
    const del = button("Delete", async () => {
      if (!confirm(`Permanently delete ${a.title}?`)) return;
      await api(`/assessments/${a.id}`, "DELETE");
      await refreshDashboard(); return "Assessment deleted.";
    });
    edit.disabled = del.disabled = a.attempt_count > 0;
    controls.append(edit, del);
    if (a.attempt_count > 0) controls.append(textElement("span", "Saved student work protected", "hint"));
    li.append(controls);
    return li;
  }));
  $("no-assessments").hidden = assessments.length > 0;
  const activeSubmission = document.activeElement?.id || "";
  const filtered = submissionFilter === "pdf" ? submissions.filter(s => s.pdf_name) :
    submissionFilter === "ungraded" ? submissions.filter(s => s.grade == null) : submissions;
  $("inbox").replaceChildren(...filtered.map(s => {
    const item = document.createElement("li");
    item.className = "submission-row";
    const main = document.createElement("div");
    main.className = "submission-main";
    const review = button(`${s.name} · ${s.title}`, () => openReview(s));
    review.className = "submission-open";
    review.id = `submission-${s.assessment}-${s.student}`;
    const grade = s.grade == null ? "Awaiting grade" : s.grade + "/100";
    main.append(review, textElement("p", grade + (s.pdf_name ? " · PDF attached" : ""), "hint"));
    item.append(main);
    if (s.pdf_name) {
      const pdfBox = document.createElement("div");
      pdfBox.className = "submission-pdf-box";
      const badge = textElement("span", "PDF", "pdf-pill");
      badge.setAttribute("aria-hidden", "true");
      const name = textElement("span", s.pdf_name, "submission-pdf-name");
      name.title = s.pdf_name;
      const pdfUrl = `/api/classroom/assessments/${s.assessment}/submissions/${s.student}/pdf`;
      const view = textElement("a", "View PDF", "pdf-action-link");
      view.href = pdfUrl + "?inline=1";
      view.target = "_blank";
      view.rel = "noopener";
      view.setAttribute("aria-label", `View PDF ${s.pdf_name} from ${s.name}`);
      const dl = textElement("a", "Download", "pdf-action-link primary-link");
      dl.href = pdfUrl;
      dl.setAttribute("aria-label", `Download PDF ${s.pdf_name} from ${s.name}`);
      pdfBox.append(badge, name, view, dl);
      item.append(pdfBox);
    }
    return item;
  }));
  if (activeSubmission.startsWith("submission-")) $(activeSubmission)?.focus();
  $("no-submissions").hidden = submissions.length > 0;
  $("no-filtered-submissions").hidden = submissions.length === 0 || filtered.length > 0;
}
$("edit-assessment-form").onsubmit = e => {
  e.preventDefault();
  act(async () => {
    const id = e.target.dataset.id;
    const questions = $("edit-assessment-questions").value.split(/\n[ \t]*\n/).map(q => q.trim()).filter(Boolean);
    await api(`/assessments/${id}`, "PATCH", {title: $("edit-assessment-title").value, questions});
    $("edit-assessment-dialog").close(); await refreshDashboard(); return "Assessment updated.";
  });
};
$("edit-assessment-cancel").onclick = () => $("edit-assessment-dialog").close();
function paintDashboard() {
  if (panel === "teacher") return paintClassCards();
  if (panel === "teacher-class") return paintClassWorkspace();
  if (!dashboard.rooms.some(room => room.id === roomId)) roomId = 0;
  const select = $("student-room");
  select.replaceChildren(new Option("All my classrooms", 0),
    ...dashboard.rooms.map(r => new Option(r.name + " · " + r.teacher, r.id)));
  select.value = String(roomId);
  $("assignments").replaceChildren(...inRoom(dashboard.assessments).map((a, i) => {
    const li = document.createElement("li");
    li.append(button(a.title, () => openAssessment(a)), document.createTextNode(" · " + a.classroom + " · " + gradeText(a)));
    li.firstChild.setAttribute("aria-label", `Open assessment ${i + 1}, ${a.title}`);
    if (a.submitted && a.pdf_name) {
      const links = document.createElement("span");
      links.className = "student-pdf-links";
      const pdfUrl = `/api/classroom/assessments/${a.id}/pdf`;
      const view = textElement("a", "View PDF", "pdf-action-link");
      view.href = pdfUrl + "?inline=1";
      view.target = "_blank";
      view.rel = "noopener";
      view.setAttribute("aria-label", `View submitted PDF for ${a.title}`);
      const dl = textElement("a", "Download PDF", "pdf-action-link primary-link");
      dl.href = pdfUrl;
      dl.setAttribute("aria-label", `Download submitted PDF for ${a.title}`);
      links.append(view, dl);
      li.append(links);
    }
    return li;
  }));
}
$("student-room").onchange = e => {
  roomId = Number(e.target.value); paintDashboard(); announce("Showing " + e.target.selectedOptions[0].textContent + ".");
};
function selectClassSection(id) {
  for (const control of classSections) {
    const selected = control.dataset.classSection === id;
    control.setAttribute("aria-pressed", String(selected));
    $(control.dataset.classSection).hidden = !selected;
  }
}
for (const control of classSections) control.onclick = () => selectClassSection(control.dataset.classSection);
for (const metric of document.querySelectorAll("[data-jump-section]")) {
  metric.onclick = () => {
    if (metric.dataset.jumpFilter) setSubmissionFilter(metric.dataset.jumpFilter);
    selectClassSection(metric.dataset.jumpSection);
  };
}
$("copy-code").onclick = async () => {
  const code = $("join-code").textContent;
  if (!code) return;
  try {
    await navigator.clipboard?.writeText(code);
    announce(`Copied class code ${code}.`, false);
  } catch {
    announce(`Class code is ${code}.`, false);
  }
};
function clearAssessmentForm() {
  $("publish-form").reset(); $("preview").replaceChildren(); sourceName = "";
}
function openTeacherClass(room) {
  roomId = room.id;
  setSubmissionFilter("all");
  clearAssessmentForm(); $("add-member-form").reset();
  $("class-banner").dataset.theme = classThemes[room.id % classThemes.length];
  $("class-teacher").textContent = user ? "Taught by " + user.name : "";
  $("class-title").textContent = room.name;
  $("join-code").textContent = room.join_code;
  $("roster-join-code").textContent = room.join_code;
  selectClassSection("classwork");
  announce("", false);
  show("teacher-class"); paintClassWorkspace(); $("class-title").focus();
}
$("back-classes").onclick = () => act(async () => {
  const previous = roomId;
  await home();
  $("class-cards").querySelector(`[data-room-id="${previous}"]`)?.focus();
  return "Showing your classes.";
});
$("new-room").onclick = openNewRoomDialog;
$("cancel-room").onclick = () => $("new-room-dialog").close();
$("new-room-form").onsubmit = e => {
  e.preventDefault(); act(async () => {
    $("new-room-error").textContent = "";
    let room;
    try { room = await api("/rooms", "POST", { name: $("room-name").value }); }
    catch (error) {
      if (error.status === 401) throw error;
      $("new-room-error").textContent = error.message; return;
    }
    $("new-room-dialog").close();
    dashboard.rooms.push(room);
    paintClassCards();
    return "Created " + room.name + ".";
  });
};
$("add-member-form").onsubmit = e => {
  e.preventDefault(); act(async () => {
    const member = await api("/rooms/" + roomId + "/students", "POST", { username: $("member-login").value });
    $("add-member-form").reset(); await refreshDashboard();
    return member.name + (member.added ? " added to the classroom." : " is already enrolled.");
  });
};
async function joinClassroom(code) {
  const room = await api("/rooms/join", "POST", {code});
  roomId = room.id; $("join-form").reset(); await refreshDashboard(); paintDashboard();
  return (room.added ? "Joined " : "Already enrolled in ") + room.name + ".";
}
$("join-form").onsubmit = e => { e.preventDefault(); act(() => joinClassroom($("student-code").value)); };
async function refreshDashboard() {
  const data = await api("/dashboard");
  if (JSON.stringify(data) !== JSON.stringify(dashboard)) { dashboard = data; paintDashboard(); }
}
async function home() {
  const data = await api("/dashboard");
  attempt = notebook = editor = reviewing = null;
  dashboard = data;
  if (user.role === "teacher") roomId = 0;
  show(user.role); paintDashboard();
  clearPaper($("answer")); clearPaper($("submitted-work"));
  if (user.role === "student") {
    $("student").querySelector("h1").focus();
    return `Student dashboard. ${inRoom(dashboard.assessments).length} assessments. Say list classrooms or list assessments.`;
  }
  $("classes-title").focus();
  announce("", false);
}
$("refresh-inbox").onclick = () => act(async () => { await refreshDashboard(); return "Submissions refreshed."; });
// Keep both dashboards current while preserving keyboard focus on unchanged lists.
setInterval(() => {
  if (!document.hidden && ["teacher","teacher-class","student"].includes(panel) && !busy) {
    const current = panel, uid = user.id;
    api("/dashboard").then(data => {
      if (!busy && panel === current && user?.id === uid && JSON.stringify(data) !== JSON.stringify(dashboard)) { dashboard = data; paintDashboard(); }
    }).catch(() => {});
  }
}, 12000);

function renumberQuestions() {
  [...$("preview").children].forEach((item, index) => {
    const label = item.querySelector("label");
    if (label?.firstChild?.nodeType === Node.TEXT_NODE) label.firstChild.textContent = "Question " + (index + 1);
  });
}
function questionField(value = "") {
  const item = document.createElement("div");
  item.className = "question-item";
  const label = document.createElement("label");
  label.textContent = "Question " + ($("preview").children.length + 1);
  const input = document.createElement("textarea");
  input.value = value; input.maxLength = 16000;
  label.append(input);
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "question-remove";
  remove.textContent = "Remove";
  remove.onclick = () => { item.remove(); renumberQuestions(); };
  item.append(label, remove);
  $("preview").append(item);
  return input;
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
    await api("/assessments", "POST", { classroom_id: roomId, title: $("assessment-title").value, filename: sourceName, questions });
    clearAssessmentForm();
    await refreshDashboard(); return "Assessment published to your class.";
  });
};
async function openReview(s) {
  const data = await api(`/assessments/${s.assessment}/submissions/${s.student}`);
  const book = data.work.books[0];
  reviewing = { ...s, book }; show("review");
  $("review-title").textContent = book.title; $("author").textContent = "Submitted by " + data.name;
  $("review-pdf").hidden = !data.pdf_name;
  const link = $("review-pdf-link");
  const view = $("review-pdf-view");
  if (data.pdf_name) {
    const pdfUrl = `/api/classroom/assessments/${s.assessment}/submissions/${s.student}/pdf`;
    $("review-pdf-name").textContent = data.pdf_name;
    view.href = pdfUrl + "?inline=1";
    link.href = pdfUrl;
    link.textContent = "Download student PDF · " + data.pdf_name;
  } else {
    $("review-pdf-name").textContent = "";
    view.removeAttribute("href");
    link.removeAttribute("href");
  }
  clearPaper($("submitted-work"));
  book.pages[0].questions.forEach((q, i) => {
    const heading = document.createElement("h2"); heading.textContent = `Question ${i + 1}. ${q.title}`;
    $("submitted-work").append(heading, answerPaper(q, true));
  });
  $("grade").value = data.grade ?? ""; $("feedback").value = data.feedback;
  $("review-title").focus(); return "Opened submitted work.";
}
async function returnToSubmissions() {
  dashboard = await api("/dashboard");
  const { assessment, student } = reviewing;
  clearPaper($("submitted-work")); reviewing = null;
  show("teacher-class"); paintClassWorkspace();
  $(`submission-${assessment}-${student}`)?.focus();
}
$("back-teacher").onclick = () => act(returnToSubmissions);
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
    await returnToSubmissions(); return "Grade returned to the student.";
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
async function explainQuestion(request = "") {
  announce("Explaining the question…", false);
  const response = await fetch("/api/explain", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question: notebook.question.title, request, mode: "assessment" }),
  });
  const data = response.headers.get("content-type")?.includes("application/json") ? await response.json() : {};
  if (!response.ok) throw Error(typeof data.detail === "string" ? data.detail : "Could not explain the question right now.");
  return data.explanation;
}
function paintAttachment() {
  $("student-pdf").hidden = !!attempt.submitted && !attempt.pdf_name;
  $("upload-pdf-form").hidden = !!attempt.submitted;
  $("remove-pdf").hidden = !attempt.pdf_name;
  $("pdf-state").textContent = attempt.pdf_name ?
    (attempt.submitted ? "Submitted PDF: " : "Attached PDF: ") + attempt.pdf_name :
    "No custom PDF attached — your rough-book notebook will be converted to PDF automatically on submit.";
  $("student-pdf-links").hidden = !attempt.pdf_name;
  if (attempt.pdf_name) {
    const pdfUrl = `/api/classroom/assessments/${attempt.id}/pdf`;
    $("student-pdf-view").href = pdfUrl + "?inline=1";
    $("student-pdf-download").href = pdfUrl;
    $("student-pdf-download").textContent = "Download PDF · " + attempt.pdf_name;
  } else {
    $("student-pdf-view").removeAttribute("href");
    $("student-pdf-download").removeAttribute("href");
  }
}
$("upload-pdf-form").onsubmit = e => {
  e.preventDefault();
  act(async () => {
    const file = $("student-pdf-file").files[0];
    if (!file) return "Choose a PDF to attach.";
    const result = await api(`/assessments/${attempt.id}/pdf?filename=${encodeURIComponent(file.name)}`, "PUT", file);
    attempt.pdf_name = result.pdf_name;
    $("upload-pdf-form").reset(); paintAttachment();
    return "Attached " + result.pdf_name + ".";
  });
};
$("remove-pdf").onclick = () => act(async () => {
  const result = await api(`/assessments/${attempt.id}/pdf`, "DELETE");
  attempt.pdf_name = result.pdf_name; paintAttachment(); $("student-pdf-file").focus();
  return "PDF removed.";
});
function paintAnswer() {
  $("work-title").textContent = attempt.title;
  const lineNum = editor.pendingNewLine ? notebook.lines.length + 1 : Math.max(1, notebook.index + 1);
  $("counter").textContent = `Question ${notebook.data.question + 1} of ${attempt.questions.length} · Line ${lineNum}`;
  $("question-text").textContent = notebook.question.title;
  const matrix = matrixOf(notebook.line);
  const cell = matrix && selectedCell(matrix, notebook.data.selection);
  $("cell-selection").textContent = cell ? `Selected in step ${notebook.index + 1}. ${position(cell.row, cell.column)}: ${cellValue(cell.cell)}.` : "";
  if (cell) $("command").setAttribute("aria-describedby", "cell-selection");
  else $("command").removeAttribute("aria-describedby");
  $("previous").disabled = notebook.data.question === 0;
  $("next-question").disabled = notebook.data.question + 1 === attempt.questions.length;
  $("edit-actions").hidden = !!attempt.submitted;
  $("result").textContent = attempt.submitted ? gradeText(attempt) : "";
  paintAttachment();
  clearPaper($("answer"));
  $("answer").append(roughBook(notebook.page.questions, {
    activeQuestion: notebook.data.question,
    activeLineId: notebook.data.lineId,
    pendingNewLine: editor.pendingNewLine,
    submitted: !!attempt.submitted,
  }, {
    onSelectQuestion: qi => act(async () => {
      notebook.open(0, 0, qi); editor.choices = []; editor.pendingNewLine = false;
      paintAnswer(); return readQuestion();
    }),
    onSelectLine: (qi, lineId) => act(async () => {
      if (notebook.data.question !== qi) notebook.open(0, 0, qi);
      const target = notebook.lines.find(l => l.id === lineId);
      if (target) notebook.focus(target);
      editor.choices = []; editor.pendingNewLine = false;
      paintAnswer(); return notebook.readLine();
    }),
    onNextLine: qi => act(async () => {
      if (attempt.submitted) return "This assessment is submitted.";
      if (notebook.data.question !== qi) notebook.open(0, 0, qi);
      notebook.focus(notebook.lines.at(-1));
      editor.choices = []; editor.pendingNewLine = true;
      paintAnswer(); return `Moved to line ${notebook.lines.length + 1}.`;
    }),
  }));
  $("answer").querySelector('.rough-question[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  $("options").replaceChildren(...editor.choices.map((c, i) => button(c.label, () => command("option " + (i + 1)))));
  if (editor.choices.length) $("options").append(button("Cancel", () => command("cancel")));
}
async function openAssessment(item) {
  attempt = await api("/assessments/" + item.id);
  $("upload-pdf-form").reset();
  const data = attempt.work ?? newWorkspace();
  if (!attempt.work) data.books = [{ title: attempt.title, pages: [{ title: attempt.title, questions: attempt.questions.map(question) }] }];
  notebook = new Notebook(data); editor = new VoiceEditor(notebook, parse, () => {}, true, explainQuestion);
  show("assessment"); paintAnswer(); $("work-title").focus();
  return attempt.title + ". " + readQuestion() + (attempt.submitted ? " " + gradeText(attempt) : "");
}
async function save(complete = false) {
  const receipt = await api("/assessments/" + attempt.id, "PUT", { revision: attempt.revision, work: notebook.data, complete });
  attempt.revision = receipt.revision;
}
function findItem(target) {
  const items = inRoom(dashboard.assessments);
  const name = target.trim().toLowerCase();
  const index = indexNumber(name);
  if (index > 0 && items[index - 1]) return items[index - 1];
  const matches = items.filter(a => a.title.toLowerCase() === name);
  if (matches.length === 1) return matches[0];
  throw Error("Which assessment? Say list assessments, then open assessment and its number.");
}
async function command(raw) {
  const text = raw.trim(), cmd = text.toLowerCase().replace(/[.?!]+$/, "").trim();
  if (!cmd) return;
  if (cmd === "stop voice session") { mic.close(); return "Voice session stopped."; }
  if (panel === "student") {
    await refreshDashboard();
    if (/^(?:list|read|show) (?:my )?classrooms$/.test(cmd))
      return dashboard.rooms.map((r,i) => `Classroom ${i+1}. ${r.name}, taught by ${r.teacher}.`).join(" ") || "No classrooms yet. Say join classroom followed by the class code.";
    const join = /^join (?:classroom|class)(?: with code)? (.+)$/.exec(cmd);
    if (join) return joinClassroom(join[1].replace(/\s+/g, ""));
    if (cmd === "show all classrooms") { roomId = 0; paintDashboard(); return "Showing all my classrooms."; }
    const openRoom = /^open classroom (.+)$/.exec(cmd);
    if (openRoom) {
      const rooms = dashboard.rooms;
      const named = rooms.filter(r => r.name.toLowerCase() === openRoom[1]);
      const room = rooms[indexNumber(openRoom[1]) - 1] ?? (named.length === 1 ? named[0] : null);
      if (!room) return "Say list classrooms, then open classroom followed by its number.";
      roomId = room.id; paintDashboard(); return "Showing " + room.name + ".";
    }
    if (/^(?:list|read|show) (?:my |the )?(?:assessments|assignments|dashboard)$/.test(cmd))
      return inRoom(dashboard.assessments).map((a, i) => `Assessment ${i + 1}. ${a.title}. ${a.classroom}. ${gradeText(a)}`).join(" ") || "No assessments have been published yet.";
    if (/^(?:read|show|check) (?:my )?grades?$/.test(cmd))
      return inRoom(dashboard.assessments).filter(a => a.grade != null).map(a => a.title + ". " + gradeText(a)).join(" ") || "No grades have been returned yet.";
    if (cmd === "refresh dashboard") return "Dashboard refreshed.";
    const open = /^(?:open|start|resume|review) (?:assessment |assignment )?(.+)$/.exec(cmd);
    if (open) return openAssessment(findItem(open[1]));
    return "Say list classrooms, open classroom followed by its number, show all classrooms, or join classroom followed by the class code. Say list assessments, open assessment followed by its number or title, or read my grades.";
  }
  if (panel !== "assessment") return;
  if (/^(?:back to|go to|open|return to) (?:my |the )?dashboard$/.test(cmd)) return home();
  const request = cmd.replace(/^(?:(?:can|could|would) you |please )+/, "").replace(/[, ]+please$/, "");
  if (/^(?:(?:repeat|reread|read|say)(?: (?:(?:the |this |current )?question|it|that))?(?: again)?|what(?: is|'s) the question)$/.test(request))
    return readQuestion();
  if (/^(?:(?:explain|clarify|rephrase|break down|describe)(?: (?:(?:the |this |current )?question|it|that))?(?: to me| for me)?|help me understand(?: (?:the |this |current )?question)?|what (?:does (?:the |this |current )?question mean|is (?:(?:the |this |current )?question|it) asking))$/.test(request))
    return explainQuestion(text);
  if (/^(?:help|commands)$/.test(cmd)) return "Dictate an answer, or say write maths and an expression. Say repeat the question, explain the question, read my answer, next question, undo, back to dashboard, or submit assessment.";
  if (/^(?:read my answer|review answer)$/.test(cmd)) return notebook.review();
  if (/^(?:submit|finish and submit|finish|complete|turn in|hand in)(?: (?:the |my |this )?(?:assessment|assignment|notebook))?$/.test(cmd)) {
    if (attempt.submitted) return "Already submitted. " + gradeText(attempt);
    if (editor.choices.length) return "Choose a reading or cancel before submitting.";
    if (!attempt.pdf_name) {
      announce("Converting your rough book to PDF…", false);
      const pdfFile = await notebookPdf(notebook.data.books[0], user?.name || "");
      const uploaded = await api(`/assessments/${attempt.id}/pdf?filename=${encodeURIComponent(pdfFile.name)}`, "PUT", pdfFile);
      attempt.pdf_name = uploaded.pdf_name;
    }
    await save(true);
    attempt.submitted = true; paintAnswer();
    await home(); return "Submitted to your teacher with your notebook PDF. You can view your PDF or read your grade here.";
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
      notebook.open(0, 0, i); editor.choices = []; editor.pendingNewLine = false; message = readQuestion();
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
