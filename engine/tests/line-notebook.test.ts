import { describe, expect, it } from "vitest";
import { applyNb, emptyNotebook, say, type Legacy, type LineNotebook as Notebook, type NbCommand } from "../src";

function run(nb: Notebook, cmd: NbCommand) {
  const r = applyNb(nb, cmd);
  expect(r.ok).toBe(true);
  return r.nb;
}
function twoLines(): Notebook {
  let nb = run(emptyNotebook(), { action: "dictate_expression", tree: ["Divide", "x", 2] as Legacy });
  nb = run(nb, { action: "new_line" });
  return run(nb, { action: "dictate_expression", tree: ["Power", "y", 2] as Legacy });
}

describe("notebook", () => {
  it("editing one line leaves the other line untouched", () => {
    const nb = twoLines();
    expect(nb.lines.length).toBe(2);
    expect(nb.current).toBe(1);
    const line0 = nb.lines[0];
    const r = applyNb(nb, { action: "replace", target: { loose: ["exponent"] }, value: 3 });
    expect(r.ok).toBe(true);
    expect(r.nb.lines[0]).toBe(line0);
    expect(say(r.nb.lines[1].root!)).toBe("y cubed");
  });
  it("moves between lines and reads them", () => {
    let nb = twoLines();
    const r = applyNb(nb, { action: "previous_line" });
    expect(r.say).toBe("Line 1: fraction x over 2");
    nb = r.nb;
    expect(applyNb(nb, { action: "previous_line" }).ok).toBe(false);
    nb = run(nb, { action: "next_line" });
    expect(applyNb(nb, { action: "next_line" }).ok).toBe(false);
    const all = applyNb(nb, { action: "read_all" }).say;
    expect(all).toContain("Line 1");
    expect(all).toContain("Line 2");
  });
  it("will not overwrite a filled line by dictation", () => {
    const nb = twoLines();
    const r = applyNb(nb, { action: "dictate_expression", tree: "z" });
    expect(r.ok).toBe(false);
    expect(r.nb).toBe(nb);
  });
  it("erase needs confirmation and can be undone", () => {
    const nb = twoLines();
    const ask = applyNb(nb, { action: "erase_line" });
    expect(ask.ok).toBe(false);
    expect(ask.needsConfirm).toBe(true);
    expect(ask.nb).toBe(nb);
    const gone = run(nb, { action: "erase_line", confirmed: true });
    expect(gone.lines.length).toBe(1);
    expect(gone.current).toBe(0);
    const back = run(gone, { action: "undo" });
    expect(back.lines.length).toBe(2);
  });
  it("undo also removes a new line", () => {
    let nb = run(emptyNotebook(), { action: "dictate_expression", tree: "x" });
    nb = run(nb, { action: "new_line" });
    expect(nb.lines.length).toBe(2);
    expect(run(nb, { action: "undo" }).lines.length).toBe(1);
  });
  it("where am I includes the line number", () => {
    expect(applyNb(twoLines(), { action: "where_am_i" }).say).toContain("Line 2 of 2.");
  });
});