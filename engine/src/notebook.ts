import { apply, emptyState, type Command } from "./commands.js";
import { say } from "./say.js";
import type { MNode } from "./types.js";
import { stepHeading } from "./matrix.js";

export type Content =
  | { kind: "text"; text: string }
  | { kind: "math"; root: MNode; nextId: number }
  | { kind: "triangle"; vertices: string[] };
export type Line = { id: string; label: string; content: Content; sourceLineId?: string; operation?: string };
export interface Edit {
  index: number;
  before: Line | null;
  after: Line | null;
  description: string;
  focusBefore?: { lineId: string | null; selection: string | null };
  focusAfter?: { lineId: string | null; selection: string | null };
}
export interface Question {
  title: string;
  lines: Line[];
  history: Edit[];
  undo: number[];
  redo: number[];
}
export interface Page { title: string; questions: Question[] }
export interface Book { title: string; pages: Page[] }
export interface Workspace {
  version: 1;
  books: Book[];
  book: number;
  page: number;
  question: number;
  lineId: string | null;
  selection: string | null;
  nextLine: number;
  nextNode?: number;
}

export function question(title: string): Question {
  return { title, lines: [], history: [], undo: [], redo: [] };
}
export function page(title: string, prompt = "Free response"): Page {
  return { title, questions: [question(prompt)] };
}
export function newWorkspace(): Workspace {
  const pages = [
    page("Calculus", "Evaluate the integral of x times e to the x from zero to one. Show your working."),
    page("Linear algebra", "Enter a matrix, label a row operation, and record your next step. Compare the two matrices."),
    page("Algebra", "Solve x squared minus five x plus six equals zero. Show each step."),
    page("Geometry", "Draw a triangle, name its vertices and describe it."),
  ];
  return { version: 1, books: [{ title: "Mathematics", pages }], book: 0, page: 0,
    question: 0, lineId: null, selection: null, nextLine: 1 };
}
export function readContent(content: Content): string {
  if (content.kind === "math") return say(content.root);
  if (content.kind === "text") return content.text;
  return "Triangle with vertices " + content.vertices.join(", ") + ".";
}

export function readWorking(line: Line, lines: Line[]): string {
  const heading = stepHeading(line, lines) || "Line " + (lines.indexOf(line) + 1);
  return [heading, line.label, readContent(line.content), line.operation && "Row operation: " + line.operation]
    .filter(Boolean).join(". ");
}

// A question owns its undo stack. The chronological history also keeps edits
// that were later undone, so a submission can include the student's working.
export class Notebook {
  constructor(public data: Workspace = newWorkspace()) {}
  get book() { return this.data.books[this.data.book]; }
  get page() { return this.book.pages[this.data.page]; }
  get question() { return this.page.questions[this.data.question]; }
  get lines() { return this.question.lines; }
  get index() { return this.lines.findIndex(line => line.id === this.data.lineId); }
  get line() { return this.lines[this.index] as Line | undefined; }

  focus(line?: Line) {
    this.data.lineId = line?.id ?? null;
    this.data.selection = line?.content.kind === "math" ? line.content.root.id : null;
  }
  open(book: number, page: number, question: number) {
    if (!this.data.books[book]?.pages[page]?.questions[question]) throw Error("That location does not exist.");
    Object.assign(this.data, { book, page, question });
    this.focus(this.lines.at(-1));
    return this.location() + ". " + this.question.title;
  }
  location() {
    return `${this.book.title}, page ${this.data.page + 1}, ${this.page.title}, question ${this.data.question + 1}`;
  }
  lineName(line: Line) {
    return `Line ${this.lines.indexOf(line) + 1}` + (line.label ? `, ${line.label}` : "");
  }
  readLine() {
    if (!this.line) return "This question has no answer lines yet.";
    return this.lineName(this.line) + ". " + readContent(this.line.content);
  }
  review() {
    return [this.question.title, ...this.lines.map(line => readWorking(line, this.lines))].join(". ");
  }
  private focusSnapshot() {
    const { lineId, selection } = this.data;
    return { lineId, selection };
  }
  private record(edit: Edit, selection?: string) {
    const q = this.question;
    edit.focusBefore = this.focusSnapshot();
    this.replay(edit.index, edit.before, edit.after);
    if (selection) this.data.selection = selection;
    edit.focusAfter = this.focusSnapshot();
    q.undo.push(q.history.length);
    q.history.push(edit);
    q.redo = [];
  }
  private replay(index: number, before: Line | null, after: Line | null) {
    this.lines.splice(index, before ? 1 : 0, ...(after ? [after] : []));
    this.focus(after ?? this.lines[index] ?? this.lines.at(-1));
  }
  append(content: Content, description = "Added line", sourceLineId?: string) {
    const after = { id: "line-" + this.data.nextLine++, label: "", content, sourceLineId };
    this.record({ index: this.index < 0 ? this.lines.length : this.index + 1, before: null, after, description });
    return this.readLine();
  }
  copyLine() {
    if (!this.line) throw Error("Select a line to copy.");
    return this.append(structuredClone(this.line.content), "Copied " + this.line.id, this.line.id);
  }
  update(changes: Partial<Pick<Line, "content" | "label" | "operation">>, description: string, selection?: string) {
    if (!this.line) throw Error("Select a line first.");
    this.record({ index: this.index, before: this.line, after: { ...this.line, ...changes }, description }, selection);
    return this.readLine();
  }
  remove() {
    if (!this.line) throw Error("Select a line first.");
    this.record({ index: this.index, before: this.line, after: null, description: "Deleted line" });
    return "Deleted line. " + this.readLine();
  }
  travel(direction: "undo" | "redo") {
    const q = this.question;
    const entry = q[direction].pop();
    if (entry === undefined) throw Error("Nothing to " + direction + " in this question.");
    const { index, before, after, description, focusBefore, focusAfter } = q.history[entry];
    const undoing = direction === "undo";
    const edit = { index, before: undoing ? after : before, after: undoing ? before : after,
      description: (undoing ? "Undid" : "Redid") + " — " + description };
    this.replay(index, edit.before, edit.after);
    Object.assign(this.data, undoing ? focusBefore : focusAfter);
    q.history.push(edit);
    q[undoing ? "redo" : "undo"].push(entry);
    return edit.description.replace(/[.!?]+$/, "") + ". " + this.readLine();
  }
  math(cmd: Command) {
    const content = this.line?.content;
    const state = emptyState();
    if (cmd.action !== "dictate_expression") {
      if (content?.kind !== "math") throw Error("Select a mathematics line first.");
      Object.assign(state, { root: content.root, nextId: content.nextId, selection: this.data.selection });
    }
    state.nextId = Math.max(state.nextId, this.data.nextNode ?? 1);
    const result = apply(state, cmd);
    if (!result.ok) throw Error(result.say);
    const { root, nextId, selection } = result.state;
    if (root && root !== state.root) {
      const next: Content = { kind: "math", root, nextId };
      if (cmd.action === "dictate_expression") this.append(next);
      else this.update({ content: next }, result.say, selection ?? undefined);
      this.data.nextNode = nextId;
    }
    this.data.selection = selection;
    return result.say;
  }
}
