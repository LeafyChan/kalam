import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

// Run against the real local app with an isolated, disposable browser profile.
const browser = await chromium.launch({
  channel: "chrome", headless: true,
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
});
try {
  const context = await browser.newContext({ permissions: ["microphone"] });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    window.utterances = [];
    speechSynthesis.speak = utterance => window.utterances.push(utterance.text);
  });
  let transcript;
  await page.routeWebSocket("**/ws", socket => {
    let bytes = 0;
    socket.onMessage(data => {
      if (typeof data !== "string") bytes += data.length;
      else if (data === "end" && bytes > 0) socket.send(JSON.stringify({ transcript }));
    });
  });
  await page.goto(new URL("/notebook.html", process.env.KALAM_URL ?? "http://127.0.0.1:8143").href);
  const input = page.getByRole("textbox", { name: "Type a command" });
  const status = page.getByRole("status");
  async function feedback(expected) {
    await status.filter({ hasText: expected }).waitFor();
    return status.innerText();
  }
  async function type(command, expected) {
    await input.fill(command);
    await input.press("Enter");
    return feedback(expected);
  }
  async function dictate(command, expected) {
    transcript = command;
    await page.getByRole("heading", { name: "Your working" }).click();
    await page.keyboard.down("Space");
    await page.getByText("Listening…", { exact: true }).waitFor();
    // Collect a short utterance from Chromium's synthetic audio source.
    await page.waitForTimeout(600);
    await page.keyboard.up("Space");
    await feedback(expected);
    await page.getByText("Or hold Space to talk.", { exact: true }).waitFor();
    assert.equal(await page.locator("#heard").textContent(), "Heard “" + command + "”");
  }
  await feedback("Ready for a command");
  await type("Create page Row operations", "Row operations, question 1");
  await type("Create a two by two matrix", "Entered:");
  await type("Enter row one: one, two", "Row one: one, two.");
  await type("Enter row two: three, four", "Row two: three, four.");
  await type("Label operation row two minus three times row one", "Operation recorded");
  await type("Copy this matrix to the next step", "Copied step 1 to step 2");
  await type("Compare with the previous step", "No cells changed.");
  await type("Set row two to zero, two", "Row two: zero, two.");
  const comparison = "Row two, column one changed from three to zero. Row two, column two changed from four to positive two.";
  assert.equal(await type("Compare this matrix with the previous step", comparison), comparison);
  await dictate("Select the last change.", "Row two, column two: two.");
  await type("Where am I?", "step 2. Row two, column two: two.");
  await dictate("Make it negative two.", "Row two, column two: negative two.");
  assert.equal(await type("Read row two", "Row two: zero, negative two."), "Row two: zero, negative two.");
  await type("Undo", "Undid");
  await type("Read row two", "Row two: zero, two.");
  await type("Make it negative two", "Row two, column two: negative two.");
  await type("Save notebook", "Notebook saved");
  const utterances = await page.evaluate(() => window.utterances);
  assert.ok(utterances.includes(comparison) && utterances.includes("Row two: zero, negative two."));

  await page.reload();
  await feedback("Row operations, question 1. Ready");
  assert.match(await input.getAttribute("aria-describedby"), /selection/);
  assert.match(await page.locator("#selection").innerText(), /step 2 · Row two, column two: negative two/);
  await type("Go to line one", "Line 1");
  await type("Read row two", "Row two: three, four.");
  await type("Go to line two", "Line 2");
  await type("Go to row two, column two", "Row two, column two: negative two.");
  await type("Read row two", "Row two: zero, negative two.");
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download submission" }).click();
  const file = await downloaded;
  const teacher = await context.newPage();
  await teacher.setContent(await readFile(await file.path(), "utf8"));
  const exercise = teacher.locator("section").filter({ has: teacher.getByRole("heading", { name: /Row operations/ }) });
  const steps = exercise.locator("li[id]");
  assert.equal(await steps.count(), 2);
  assert.match(await steps.first().innerText(), /R₂ ← R₂ − 3R₁/);
  assert.match(await steps.nth(1).innerText(), /Copied from step 1/);
  for (const [index, expected] of [["1", ["3", "4"]], ["2", ["0", "−2"]]]) {
    assert.deepEqual(await steps.nth(Number(index) - 1).locator("mtr").nth(1).locator("mtd").allTextContents(), expected);
  }
  assert.deepEqual(errors, []);
  console.log("Passed matrix acceptance in Chrome: keyboard entry, simulated microphone transcripts, speech output, reload, and downloaded teacher view.");
} finally {
  await browser.close();
}
