import { describe, expect, it } from "vitest";
import { applyNb, emptyNotebook, type NbCommand, type Notebook } from "../src/line-notebook";

const run = (nb: Notebook, ...cmds: NbCommand[]) => cmds.reduce((n, c) => applyNb(n, c).nb, nb);
const two = () =>
  run(emptyNotebook(), { action: "dictate_expression", tree: "x" }, { action: "new_line" },
    { action: "dictate_expression", tree: ["Add", "a", "b"] });

describe("erase", () => {
  it("delete on a whole line asks first, then erases that line", () => {
    const nb = two();
    const ask = applyNb(nb, { action: "delete" });
    expect(ask.needsConfirm).toBe(true);
    expect(ask.nb).toBe(nb);
    const done = applyNb(nb, { action: "delete", confirmed: true });
    expect(done.nb.lines.length).toBe(1);
    expect(done.nb.lines[0]).toBe(nb.lines[0]);
  });
  it("delete on a selected part removes only that part", () => {
    const nb = run(two(), { action: "select", target: { path: ["term 2"] } }, { action: "delete", confirmed: true });
    expect(nb.lines.length).toBe(2);
    expect(nb.lines[1].root!.value).toBe("a");
  });
  it("erase all asks first, and undo restores every line", () => {
    const nb = two();
    expect(applyNb(nb, { action: "erase_all" }).needsConfirm).toBe(true);
    const gone = run(nb, { action: "erase_all", confirmed: true });
    expect(gone.lines.length).toBe(1);
    expect(gone.lines[0].root).toBeNull();
    expect(run(gone, { action: "undo" }).lines).toBe(nb.lines);
  });
});
