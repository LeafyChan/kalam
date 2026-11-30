import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

// Run against a disposable classroom database; this creates a real class.
const url = process.env.KALAM_URL ?? "http://127.0.0.1:8143";
const browser = await chromium.launch({ channel: "chrome", headless: true,
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const tag = randomUUID().slice(0, 8);
const errors = [];
async function create(role, code) {
  const context = await browser.newContext({ permissions: ["microphone"] });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", err => errors.push(err.message));
  await page.addInitScript(() => {
    window.spoken = [];
    speechSynthesis.speak = u => window.spoken.push(u.text);
  });
  await page.goto(url);
  await page.getByRole("button", {name:"Create account"}).click();
  await page.getByLabel("I am a").selectOption(role);
  await page.getByLabel("Your name").fill(role === "teacher" ? "Course Teacher" : "Student Writer");
  if (code) await page.getByLabel("Class code").fill(code);
  await page.getByLabel("Username", {exact:true}).fill(role + tag); await page.getByLabel("Password").fill("class-" + tag);
  await page.getByRole("button", {name:"Create account"}).click();
  await page.getByRole("heading", {name: role === "teacher" ? "Your classes" : "My assessments"}).waitFor();
  return page;
}
function pdfDocument() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] >>",
  ];
  const offsets = [];
  let text = "%PDF-1.7\n";
  for (const [i, object] of objects.entries()) {
    offsets.push(text.length);
    text += `${i + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = text.length;
  text += "xref\n0 4\n0000000000 65535 f \n";
  for (const offset of offsets) text += String(offset).padStart(10, "0") + " 00000 n \n";
  return Buffer.from(text + `trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}
try {
  const teacher = await create("teacher");
  const firstRoom = teacher.getByRole("button", {name:"Open class Course Teacher's classroom"});
  await firstRoom.focus();
  await teacher.keyboard.press("Enter");
  await teacher.getByRole("heading", {name:"Course Teacher's classroom", exact:true}).waitFor();
  const code = await teacher.locator("#join-code").textContent();
  const q1 = "Explain how you checked your answer.";
  const q2 = "Write a mathematical expression.";
  await teacher.getByLabel("Question document").setInputFiles({
    name: "Practice.txt", mimeType: "text/plain", buffer: Buffer.from("1. " + q1 + "\n2. " + q2),
  });
  await teacher.getByLabel("Question 2", {exact:true}).waitFor();
  assert.equal(await teacher.getByLabel("Question 1", {exact:true}).inputValue(), q1);
  await teacher.getByRole("button", {name:"Publish to class"}).click();
  await teacher.getByRole("status").filter({hasText:"Assessment published"}).waitFor();
  const student = await create("student");
  await teacher.getByRole("button", {name:"All classes"}).click();
  await firstRoom.waitFor();
  assert.equal(await firstRoom.evaluate(el => el === document.activeElement), true);
  await teacher.getByRole("button", {name:/Add another class/}).waitFor();
  await teacher.getByRole("button", {name:"New class"}).click();
  await teacher.keyboard.press("Escape");
  assert.equal(await teacher.getByRole("dialog").count(), 0);
  await teacher.getByRole("button", {name:"New class"}).click();
  await teacher.getByLabel("Class name").fill("Workshop");
  await teacher.getByRole("button", {name:"Create class", exact:true}).click();
  await teacher.getByRole("status").filter({hasText:"Created Workshop"}).waitFor();
  const workshop = teacher.getByRole("button", {name:"Open class Workshop"});
  await workshop.click();
  assert.notEqual(await teacher.locator("#join-code").textContent(), code);
  assert.equal(await teacher.locator("#published li").count(), 0);
  await teacher.getByRole("button", {name:"Students", exact:true}).click();
  await teacher.getByLabel("Student username").fill("student" + tag);
  await teacher.getByRole("button", {name:"Add student to classroom"}).click();
  await teacher.getByRole("status").filter({hasText:"added to the classroom"}).waitFor();
  assert.match(await teacher.locator("#roster").innerText(), /Student Writer/);
  await teacher.getByRole("button", {name:"All classes"}).click();
  await firstRoom.click();
  await teacher.getByRole("button", {name:"Students", exact:true}).click();
  assert.equal(await teacher.locator("#roster li").count(), 0);
  const status = student.getByRole("status");
  const input = student.getByLabel("Type an answer or command");
  async function type(text, expected) {
    await input.fill(text); await input.press("Enter");
    try {
      await status.filter({hasText:expected}).waitFor();
      await student.waitForFunction(() => document.getElementById("command").value === "");
    } catch (error) {
      throw new Error(`Command "${text}" received "${await status.innerText()}".`, {cause: error});
    }
  }
  let transcript;
  await student.routeWebSocket("**/ws", ws => {
    let bytes = 0;
    ws.onMessage(data => {
      if (typeof data !== "string") bytes += data.length;
      else if (data === "end" && bytes) ws.send(JSON.stringify({ transcript }));
    });
  });
  async function voice(text, expected) {
    transcript = text;
    await student.locator("#class-main").focus();
    await student.keyboard.down("Space");
    await student.getByText("Listening…", {exact:true}).waitFor();
    await student.waitForTimeout(600);
    await student.keyboard.up("Space");
    await status.filter({hasText:expected}).waitFor();
    await student.getByText("Or hold Space to talk.", {exact:true}).waitFor();
  }
  await voice("List classrooms.", "Workshop");
  await voice("Join classroom " + code + ".", "Joined Course Teacher");
  await voice("Open classroom Workshop.", "Showing Workshop");
  await type("List assessments", "No assessments");
  await voice("Open classroom one.", "Showing Course Teacher");
  await voice("List assessments.", "Assessment 1. Practice");
  await voice("Open assessment one.", q1);
  await voice("Repeat the question.", "Question 1 of 2");
  const answer = "I checked each row against the original matrix.";
  await voice(answer, answer);
  assert.equal(await student.locator("#answer .transcript li").count(), 1);
  await student.waitForFunction(() => {
    const c = document.querySelector("#answer canvas");
    return c && c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some(x => x);
  });
  assert.ok((await student.evaluate(() => window.spoken)).filter(s => s.includes(q1)).length >= 2);
  await type("Next question", q2);
  await type("write maths x squared plus one", "Entered");
  await type("Create a two by two matrix", "Entered");
  await type("Enter row one: one, two", "Row one: one, two.");
  await type("Enter row two: three, four", "Row two: three, four.");
  await type("Label operation row two minus three times row one", "Operation recorded");
  await type("Copy this matrix to the next step", "Copied step");
  await type("Set row two to zero, two", "Row two: zero, two.");
  await voice("Compare with the previous step.", "Row two, column one changed from three to zero. Row two, column two changed from four to positive two.");
  await voice("Select the last change.", "Row two, column two: two.");
  await voice("Make it negative two.", "Row two, column two: negative two.");
  await type("Read row two", "Row two: zero, negative two.");
  await type("Undo", "Undid");
  await type("Read row two", "Row two: zero, two.");
  await type("Make it negative two", "Row two, column two: negative two.");
  await type("Save assessment", "Draft saved");
  const pdf = pdfDocument();
  const attachment = student.getByLabel("Attach a PDF (optional)");
  await attachment.setInputFiles({name:"my working.pdf", mimeType:"application/pdf", buffer:pdf});
  await student.getByRole("button", {name:"Attach PDF", exact:true}).click();
  await status.filter({hasText:"Attached my working.pdf"}).waitFor();
  await student.reload();
  await student.getByRole("heading", {name:"My assessments"}).waitFor();
  await type("Open Practice", q2);
  assert.match(await student.locator("#pdf-state").innerText(), /my working.pdf/);
  assert.match(await student.locator("#cell-selection").innerText(), /Row two, column two: negative two/);
  assert.equal(await input.getAttribute("aria-describedby"), "cell-selection");
  async function checkMatrices(paper) {
    const matrices = paper.locator(".transcript mtable");
    assert.equal(await matrices.count(), 2);
    for (const [i, values] of [["3", "4"], ["0", "−2"]].entries()) {
      assert.deepEqual(await matrices.nth(i).locator("mtr").nth(1).locator("mtd").allTextContents(), values);
    }
    assert.match(await paper.locator(".transcript").allInnerTexts().then(parts => parts.join(" ")), /R₂ ← R₂ − 3R₁/);
  }
  await checkMatrices(student.locator("#answer"));
  await type("previous question", q1);
  assert.match(await student.locator("#answer").innerText(), /checked each row/);
  await voice("Submit assessment.", "Submitted to your teacher");
  await teacher.getByRole("button", {name:"Submissions", exact:true}).click();
  await teacher.getByRole("button", {name:"Refresh submissions"}).click();
  await teacher.getByText("Awaiting grade · PDF attached", {exact:true}).waitFor();
  assert.equal(await teacher.locator("#metric-pdfs").textContent(), "1");
  await teacher.getByRole("link", {name:"View PDF my working.pdf from Student Writer"}).waitFor();
  await teacher.getByRole("link", {name:"Download PDF my working.pdf from Student Writer"}).waitFor();
  await teacher.getByRole("button", {name:"With student PDF", exact:true}).click();
  await teacher.getByRole("button", {name:/Student Writer · Practice/}).click();
  await teacher.getByRole("status").filter({hasText:"Opened submitted work"}).waitFor();
  assert.equal(await teacher.locator("#submitted-work canvas").count(), 4);
  assert.match(await teacher.locator("#submitted-work").innerText(), /checked each row/);
  await checkMatrices(teacher.locator("#submitted-work"));
  const pdfDownload = teacher.waitForEvent("download");
  await teacher.getByRole("link", {name:"Download student PDF · my working.pdf"}).click();
  const submittedPdf = await pdfDownload;
  assert.equal(submittedPdf.suggestedFilename(), "my working.pdf");
  assert.deepEqual(await readFile(await submittedPdf.path()), pdf);
  const download = teacher.waitForEvent("download");
  await teacher.getByRole("button", {name:"Download submitted work"}).click();
  const html = await readFile(await (await download).path(), "utf8");
  assert.ok(html.includes("data:image/png;base64,") && html.includes(answer) && html.includes("<msup>"));
  await teacher.getByLabel("Grade out of 100").fill("86");
  await teacher.getByLabel("Feedback (optional)").fill("Clear working.");
  await teacher.getByRole("button", {name:"Return grade to student"}).click();
  await teacher.getByRole("status").filter({hasText:"Grade returned"}).waitFor();
  await teacher.getByText("86/100 · PDF attached", {exact:true}).waitFor();
  await type("Read my grades", "Grade 86 out of 100. Clear working.");
  await type("Open assessment one", "Grade 86");
  assert.equal(await student.getByRole("button", {name:"Attach PDF", exact:true}).count(), 0);
  await type("An attempted edit", "This assessment is submitted");
  await type("Back to dashboard", "Student dashboard");
  // Verify automatic rough-book canvas-to-PDF conversion on submit without manual PDF upload.
  await teacher.getByRole("button", {name:"All classes"}).click();
  await workshop.click();
  await teacher.getByLabel("Assessment title").fill("Auto PDF Quiz");
  await teacher.getByRole("button", {name:"Add question"}).click();
  await teacher.getByLabel("Question 1", {exact:true}).fill("Compute x to the power long n.");
  await teacher.getByRole("button", {name:"Publish to class"}).click();
  await teacher.getByRole("status").filter({hasText:"Assessment published"}).waitFor();
  await type("Open classroom Workshop", "Showing Workshop");
  await type("Open Auto PDF Quiz", "Compute x to the power long n");
  await type("First sentence.", "First sentence");
  await type("Same line continuation.", "Same line continuation");
  assert.equal(await student.locator("#answer .transcript li").count(), 1);
  await type("next line", "Moved to line 2");
  await type("write maths x to the power long n", "Entered");
  assert.equal(await student.locator("#answer .transcript li").count(), 2);
  await voice("Submit assessment.", "Submitted to your teacher");
  const studentPdfDownload = student.waitForEvent("download");
  await student.getByRole("link", {name:"Download submitted PDF for Auto PDF Quiz"}).click();
  const studentAutoPdf = await readFile(await (await studentPdfDownload).path());
  assert.ok(studentAutoPdf.subarray(0, 5).equals(Buffer.from("%PDF-")));
  await teacher.getByRole("button", {name:"Submissions", exact:true}).click();
  await teacher.getByRole("button", {name:"Refresh submissions"}).click();
  const teacherPdfDownload = teacher.waitForEvent("download");
  await teacher.getByRole("link", {name:"Download PDF Auto-PDF-Quiz-notebook.pdf from Student Writer"}).click();
  const teacherAutoPdf = await readFile(await (await teacherPdfDownload).path());
  assert.ok(teacherAutoPdf.subarray(0, 5).equals(Buffer.from("%PDF-")));
  assert.deepEqual(errors, []);
  await teacher.setViewportSize({width:390,height:844});
  await teacher.getByRole("button", {name:"All classes"}).click();
  await workshop.waitFor();
  const [first, second] = await Promise.all([firstRoom.boundingBox(), workshop.boundingBox()]);
  assert.ok(second.y >= first.y + first.height);
  assert.ok(await teacher.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log("Passed class cards and mobile layout, class management, matrix submission, auto canvas-to-PDF and grade return.");
} finally { await browser.close(); }
