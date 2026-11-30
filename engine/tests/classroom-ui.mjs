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
  await page.getByLabel("Username").fill(role + tag); await page.getByLabel("Password").fill("class-" + tag);
  await page.getByRole("button", {name:"Create account"}).click();
  await page.getByRole("heading", {name: role === "teacher" ? "Your classroom" : "My assessments"}).waitFor();
  return page;
}
try {
  const teacher = await create("teacher");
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
  const student = await create("student", code);
  const status = student.getByRole("status");
  const input = student.getByLabel("Type an answer or command");
  async function type(text, expected) {
    await input.fill(text); await input.press("Enter");
    await status.filter({hasText:expected}).waitFor();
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
  await student.reload();
  await student.getByRole("heading", {name:"My assessments"}).waitFor();
  await type("Open Practice", q2);
  assert.equal(await student.locator("#answer math").count(), 1);
  await type("previous question", q1);
  assert.match(await student.locator("#answer").innerText(), /checked each row/);
  await voice("Submit assessment.", "Submitted to your teacher");
  await teacher.getByRole("button", {name:"Refresh submissions"}).click();
  await teacher.getByRole("button", {name:/Student Writer · Practice/}).click();
  await teacher.getByRole("status").filter({hasText:"Opened submitted work"}).waitFor();
  assert.equal(await teacher.locator("#submitted-work canvas").count(), 2);
  assert.match(await teacher.locator("#submitted-work").innerText(), /checked each row/);
  assert.equal(await teacher.locator("#submitted-work .transcript math").count(), 1);
  const download = teacher.waitForEvent("download");
  await teacher.getByRole("button", {name:"Download submitted work"}).click();
  const html = await readFile(await (await download).path(), "utf8");
  assert.ok(html.includes("data:image/png;base64,") && html.includes(answer) && html.includes("<msup>"));
  await teacher.getByLabel("Grade out of 100").fill("86");
  await teacher.getByLabel("Feedback (optional)").fill("Clear working.");
  await teacher.getByRole("button", {name:"Return grade to student"}).click();
  await teacher.getByRole("status").filter({hasText:"Grade returned"}).waitFor();
  await type("Read my grades", "Grade 86 out of 100. Clear working.");
  await type("Open assessment one", "Grade 86");
  await type("An attempted edit", "This assessment is submitted");
  assert.deepEqual(errors, []);
  console.log("Passed teacher upload, student voice navigation and dictation, ink, reload, hand-in, teacher export, grade return and submitted-work lock.");
} finally { await browser.close(); }
