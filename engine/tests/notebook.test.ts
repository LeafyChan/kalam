import { describe, it, expect, vi } from "vitest";
import { Notebook, VoiceEditor, submission, type Legacy } from "../src";

const exp: Legacy = ["Subtract", ["Evaluate", "x", 0, 1], ["Integral", "x", "x", 0, 1]];
const fixtures: Record<string, Legacy[]> = {
  calculus: [exp], matrix: [["Matrix", ["Row", 1, 2], ["Row", 3, 4]]], two: [2], nine: [9],
  fraction: [["Divide", ["Add", "x", 1], 2], ["Add", "x", ["Divide", 1, 2]]],
};
function session(n = new Notebook()) {
  return new VoiceEditor(n, async text => (fixtures[text] ?? []).map(tree => ({ tree, say: JSON.stringify(tree) })), vi.fn());
}

describe("independent notebook workflow", () => {
  it("compares authored entries in row order, ignoring allocation IDs and operation labels", async () => {
    const e = session();
    await e.command("write matrix");
    await e.command("write matrix");
    expect(await e.command("compare with the previous step")).toBe("No cells changed.");
    e.notebook.math({ action: "write_row", row: 2, values: [0, 2] });
    expect(await e.command("compare with the previous step")).toBe(
      "Row two, column one changed from three to zero. Row two, column two changed from four to positive two.");
    expect(await e.command("Select the last change. Make it nine. Read row two.")).toContain("Row two: zero, nine.");
    await expect(e.command("select the last change")).rejects.toThrow("Compare this matrix");
  });
  it("remembers the copy source when a line is inserted and reports incompatible sizes", async () => {
    const e = session();
    await e.command("write matrix");
    const source = e.notebook.line!.id;
    await e.command("copy this matrix to the next step");
    const copy = e.notebook.line!;
    expect(copy.sourceLineId).toBe(source);
    await e.command("go to line one");
    e.notebook.math({ action: "dictate_expression", tree: ["Matrix", ["Row", 1, 2, 3]] });
    expect(await e.command("compare with the previous step")).toBe(
      "The previous matrix is two by two. This matrix is one by three. Cell-by-cell comparison requires matching dimensions.");
    e.notebook.focus(copy);
    expect(await e.command("compare with the previous step")).toBe("No cells changed.");
  });
  it("clarifies a missing target before editing and rejects partial rows atomically", async () => {
    const e = session();
    await e.command("write matrix");
    const before = JSON.stringify(e.notebook.data);
    expect(await e.command("make it nine")).toBe("Which cell? Say the row and column, or cancel.");
    expect(JSON.stringify(e.notebook.data)).toBe(before);
    await e.command("cancel");
    expect(() => e.notebook.math({ action: "write_row", row: 1, values: [9] })).toThrow("needs 2 entries");
    expect(JSON.stringify(e.notebook.data)).toBe(before);
    await e.command("make it nine");
    await e.command("row 1, column 2");
    expect(await e.command("read row one")).toBe("Row one: one, nine.");
    expect(await e.command("read row two")).toBe("Row two: three, four.");
    expect(await e.command("where am i")).toContain("Row one, column two");
  });
  it("clarifies a bound, reads it again, changes it in context and undoes", async () => {
    const e = session();
    await e.command("Write calculus");
    const before = e.notebook.line;
    expect(await e.command("Change the upper bound")).toContain("evaluation bracket");
    expect(e.notebook.line).toBe(before);
    expect(await e.command("the integral")).toContain("upper bound");
    expect(await e.command("read the upper bound")).toContain(": 1");
    expect(e.choices).toHaveLength(0);
    await e.command("replace with two");
    expect(e.notebook.readLine()).toContain("evaluated from 0 to 1 minus integral from 0 to 2");
    await e.command("undo");
    expect(e.notebook.line).toBe(before);
    expect(await e.command("read selection")).toContain("upper bound");
  });
  it("keeps a labelled matrix and its edited copy independently across reopening", async () => {
    const e = session();
    for (const cmd of ["open page two", "write matrix", "label line original", "copy line",
      "go to row two, column one", "replace with nine"]) await e.command(cmd);
    expect(await e.command("read row")).toBe("Row two: nine, four.");
    const handoff = vi.fn();
    const restored = new VoiceEditor(new Notebook(JSON.parse(JSON.stringify(e.notebook.data))), async () => [], handoff);
    expect(await restored.command("read row")).toBe("Row two: nine, four.");
    await restored.command("go to line original");
    expect(restored.notebook.readLine()).toContain("3, 4");
    await restored.command("add justification I swapped entries.");
    await restored.command("go to line original");
    expect(restored.notebook.line?.id).toBe(e.notebook.lines[0].id);
    const html = submission(restored.notebook.book);
    expect(html).toContain("<mtable>");
    expect(html).toContain("I swapped entries.");
    expect(html).toContain("Working history");
    expect(html).toContain("Copied line-1");
    await restored.command("submit notebook");
    expect(handoff).toHaveBeenCalledOnce();
  });
  it("does not write ambiguous, invalid, cancelled or assistance requests", async () => {
    const e = session();
    const original = JSON.stringify(e.notebook.data);
    for (const cmd of ["write fraction", "cancel", "check my answer", "give me a hint"]) await e.command(cmd);
    await expect(e.command("write nonsense")).rejects.toThrow("parse");
    expect(JSON.stringify(e.notebook.data)).toBe(original);
    await e.command("write fraction");
    await e.command("option two");
    expect(e.notebook.readLine()).toContain("x plus fraction 1 over 2");
  });
  it("reviews text and diagram edits, maintains separate question histories, and escapes exports", async () => {
    const e = session();
    for (const cmd of ["create notebook Science", "create page Homework", "add question Describe the shape",
      "add text My <triangle> has four sides.", "replace four with three", "draw triangle ABC",
      "inspect vertex A", "rename vertex B to D"]) await e.command(cmd);
    expect(await e.command("inspect vertex A")).toContain("D and C");
    expect(await e.command("review page")).toContain("three sides.");
    await e.command("undo");
    expect(await e.command("inspect vertex A")).toContain("B and C");
    await e.command("redo");
    await e.command("open question one");
    await expect(e.command("undo")).rejects.toThrow("Nothing to undo");
    expect(submission(e.notebook.book)).toContain("&lt;triangle&gt;");
  });
  it("repeats and explains questions when asked naturally", async () => {
    const explain = vi.fn(async (q: string) => "Explanation for: " + q);
    const e = new VoiceEditor(new Notebook(), async () => [], vi.fn(), false, explain);
    const question = e.notebook.question.title;
    expect(await e.command("Repeat the question please.")).toBe(question);
    expect(await e.command("Can you explain the question please?")).toBe("Explanation for: " + question);
    expect(explain).toHaveBeenCalledWith(question, "Can you explain the question please");
    expect(e.notebook.lines).toHaveLength(0);
  });
  it("stays on the current assessment line until the student says next line", async () => {
    const e = new VoiceEditor(
      new Notebook(),
      async text => (fixtures[text] ?? []).map(tree => ({ tree, say: JSON.stringify(tree) })),
      vi.fn(),
      true,
    );
    await e.command("First part of the answer.");
    await e.command("Second part on the same line.");
    expect(e.notebook.lines).toHaveLength(1);
    expect(e.notebook.lines[0].content).toEqual({ kind: "text", text: "First part of the answer. Second part on the same line." });
    expect(await e.command("next line")).toBe("Moved to line 2.");
    expect(e.pendingNewLine).toBe(true);
    await e.command("Now on line two.");
    expect(e.pendingNewLine).toBe(false);
    expect(e.notebook.lines).toHaveLength(2);
    expect(e.notebook.lines[1].content).toEqual({ kind: "text", text: "Now on line two." });
    await e.command("next line");
    await e.command("write maths two");
    expect(e.notebook.lines).toHaveLength(3);
    await e.command("write maths nine");
    expect(e.notebook.lines).toHaveLength(3);
    expect(e.notebook.lines[2].content.kind === "math" && e.notebook.lines[2].content.root.value).toBe(9);
    await e.command("next line");
    await e.command("write maths two");
    expect(e.notebook.lines).toHaveLength(4);
  });
  it("auto-parses math without prefix and handles erase commands without writing them", async () => {
    const mathMap: Record<string, Legacy[]> = {
      "x squared + x + x + 1": [["Add", ["Add", ["Add", ["Power", "x", 2], "x"], "x"], 1]],
      "1": [1],
    };
    const e = new VoiceEditor(
      new Notebook(),
      async text => (mathMap[text] ?? []).map(tree => ({ tree, say: JSON.stringify(tree) })),
      vi.fn(),
      true,
    );
    await e.command("x squared + x + x + 1");
    expect(e.notebook.lines).toHaveLength(1);
    expect(e.notebook.lines[0].content.kind).toBe("math");
    await e.command("erase the second term");
    expect(e.notebook.lines[0].content.kind === "math" && e.notebook.lines[0].content.root.children).toHaveLength(3);
    await e.command("erase 1");
    expect(e.notebook.lines[0].content.kind === "math" && e.notebook.lines[0].content.root.children).toHaveLength(2);
    await expect(e.command("erase nonexistent thing")).rejects.toThrow("could not find");
    expect(e.notebook.lines).toHaveLength(1);
    await e.command("erase everything in one");
    expect(e.notebook.lines).toHaveLength(0);
    await e.command("A quick note.");
    await e.command("it is that");
    expect(e.notebook.lines).toHaveLength(0);
    await e.command("Line one.");
    await e.command("next line");
    await e.command("Line two.");
    expect(e.notebook.lines).toHaveLength(2);
    await e.command("erase everything");
    expect(e.notebook.lines).toHaveLength(0);
  });
});
