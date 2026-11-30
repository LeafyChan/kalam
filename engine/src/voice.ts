import { Notebook, page, question, readWorking } from "./notebook.js";
import { describePath, find, fromLegacy, IdGen } from "./tree.js";
import { slotName } from "./schema.js";
import { say } from "./say.js";
import type { Legacy, MNode } from "./types.js";
import { cellValue, compareMatrices, indexNumber, matrixOf, position, previousMatrix, rowSpeech, selectedCell } from "./matrix.js";

interface Candidate { tree: Legacy; say: string }
type Parse = (text: string) => Promise<Candidate[]>;
type Explain = (question: string, request: string) => Promise<string>;
interface Choice { label: string; run: () => string | Promise<string> }
const numbers = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const ordinals: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
const number = (s: string) => /^\d+$/.test(s) ? Number(s) : (ordinals[s.toLowerCase()] ?? numbers.indexOf(s.toLowerCase()));
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
function sameShape(a: MNode, b: MNode): boolean {
  return a.type === b.type && String(a.value ?? "") === String(b.value ?? "") &&
    a.children.length === b.children.length &&
    a.children.every((c, i) => sameShape(c, b.children[i]));
}
function findMatchingNodes(root: MNode, probe: MNode): MNode[] {
  const hits: MNode[] = [];
  const walk = (node: MNode) => {
    if (sameShape(node, probe)) hits.push(node);
    else node.children.forEach(walk);
  };
  walk(root);
  return hits;
}
function isMathCandidate(tree: Legacy, source: string): boolean {
  return Array.isArray(tree) || /^[\d+\-*/^=().,\s]+$/.test(source.trim());
}
function locate(items: { title: string }[], name: string) {
  if (/^\d+$/.test(name) && items[number(name) - 1]) return number(name) - 1;
  const exact = items.findIndex(item => same(item.title, name));
  const index = exact >= 0 ? exact : number(name) - 1;
  if (!items[index]) throw Error("I could not find " + name + ".");
  return index;
}
function unique(items: { title: string }[], title: string) {
  if (items.some(item => same(item.title, title))) throw Error("That name is already in use.");
}
function parts(root: MNode, name: string): { node: MNode; owner: MNode }[] {
  return root.children.flatMap((node, index) => [
    ...(slotName(root, index) === name ? [{ node, owner: root }] : []), ...parts(node, name),
  ]);
}
function vertexNames(text: string) {
  const words = text.replace(/\band\b/gi, " ").split(/[\s,]+/).filter(Boolean);
  const vertices = words.length === 1 && /^[a-z]{3}$/i.test(words[0]) ? [...words[0]] : words;
  if (vertices.length !== 3 || vertices.some(v => !/^[\p{L}\d]+$/u.test(v)) ||
      new Set(vertices.map(v => v.toUpperCase())).size !== 3) throw Error("Give three distinct vertex names.");
  return vertices.map(v => v.toUpperCase());
}

export class VoiceEditor {
  choices: Choice[] = [];
  pendingNewLine = false;
  private choicePrompt?: string;
  private comparison?: { before: MNode; after: MNode; lastCell?: MNode };
  constructor(public notebook: Notebook, private parse: Parse, private submit: () => void,
    private assessment = false, private explain?: Explain) {}
  private offer(choices: Choice[], prompt?: string) {
    this.choices = choices;
    this.choicePrompt = prompt;
    return prompt ?? choices.map((c, i) => `Option ${i + 1}. ${c.label}`).join(". ") + ". Say an option number or cancel.";
  }
  private async expression(text: string, run: (tree: Legacy) => string) {
    const items = await this.parse(text);
    if (!items.length) throw Error("I could not parse that expression. Say help for examples.");
    if (items.length === 1) return run(items[0].tree);
    return this.offer(items.map(item => ({ label: item.say, run: () => run(item.tree) })));
  }
  private target(name: string, run: (node: MNode) => string | Promise<string>) {
    const n = this.notebook;
    if (n.line?.content.kind !== "math") throw Error("Select a mathematics line first.");
    const root = n.line.content.root;
    const selected = find(root, n.data.selection ?? "")?.node ?? root;
    const [part, section] = name.toLowerCase().replace(/\bthe /g, "").split(/ (?:in|of) /);
    if (part === "whole line") return run(root);
    const cell = /^row (\w+)[, ]+column (\w+)$/.exec(part);
    const numbered = /^(row|column|term|factor) (\w+)$/.exec(part);
    const ordinalPart = /^(\w+) (row|column|term|factor)$/.exec(part);
    const slot = numbered ? numbered[1] + " " + number(numbered[2]) :
      ordinalPart && number(ordinalPart[1]) > 0 ? ordinalPart[2] + " " + number(ordinalPart[1]) :
      part === "power" ? "exponent" : part;
    const matches = (scope: MNode) => {
      if (cell) return parts(scope, "row " + number(cell[1])).flatMap(({ node }) =>
        parts(node, "column " + number(cell[2])));
      if (!section) return parts(scope, slot);
      const ownerType = section === "evaluation bracket" ? "evaluation" : section;
      const byOwner = parts(scope, slot).filter(m => m.owner.type === ownerType);
      return byOwner.length ? byOwner : parts(scope, section).flatMap(m => parts(m.node, slot));
    };
    let found = matches(selected);
    if (!found.length) {
      found = matches(root);
      const current = found.find(match => match.node.id === selected.id);
      if (current) return run(current.node);
    }
    if (!found.length) throw Error("I could not find " + name + " in this line.");
    if (found.length === 1) return run(found[0].node);
    return this.offer(found.map(({ node, owner }) => ({
      label: (owner.type === "evaluation" ? "evaluation bracket" : owner.type) + ", " + describePath(root, node.id),
      run: () => run(node),
    })));
  }

  private matrixCommand(text: string, root: MNode): string | Promise<string> | undefined {
    const cmd = text.toLowerCase();
    const n = this.notebook;
    const selected = selectedCell(root, n.data.selection);
    const select = (row: number, column: number) => {
      const cell = root.children[row - 1]?.children[column - 1];
      if (!cell) throw Error("That cell is outside this matrix.");
      n.math({ action: "select", target: { id: cell.id } });
      return position(row, column) + ": " + cellValue(cell) + ".";
    };
    let m: RegExpExecArray | null;
    if (/^copy (?:this |the )?matrix to (?:the )?next step$/.test(cmd)) {
      this.pendingNewLine = false;
      const from = n.index + 1;
      n.copyLine();
      return `Copied step ${from} to step ${n.index + 1}. Dictate the new entries.`;
    }
    if ((m = /^(?:label (?:the |this )?(?:row )?operation|operation label)\s*[:,]?\s+(.+)$/i.exec(text))) {
      n.update({ operation: m[1] }, "Labelled row operation", n.data.selection ?? undefined);
      return "Operation recorded. " + m[1] + ".";
    }
    if (/^compare(?: this matrix)? with (?:the )?previous step$/.test(cmd)) {
      const before = previousMatrix(n);
      this.comparison = undefined;
      if (!before) return "The earlier matrix for this comparison is unavailable in this question.";
      const { message, lastCell } = compareMatrices(before, root);
      this.comparison = { before, after: root, lastCell };
      return message;
    }
    if (cmd === "select the last change" || cmd === "select last change") {
      const comparison = this.comparison;
      if (comparison?.after !== root || previousMatrix(n) !== comparison.before)
        throw Error("Compare this matrix with the previous step first.");
      const last = selectedCell(root, comparison.lastCell?.id ?? null);
      if (!last) throw Error("There is no changed cell to select.");
      return select(last.row, last.column);
    }
    if ((m = /^(go to|select|read) (?:cell )?row (\w+)[, ]+column (\w+)$/.exec(cmd))) {
      const row = indexNumber(m[2]), column = indexNumber(m[3]);
      const cell = root.children[row - 1]?.children[column - 1];
      if (!cell) throw Error("That cell is outside this matrix.");
      return m[1] === "read" ? position(row, column) + ": " + cellValue(cell) + "." : select(row, column);
    }
    if ((m = /^read row(?: (\w+))?$/.exec(cmd))) {
      const row = m[1] ? indexNumber(m[1]) : selected?.row ?? root.children.findIndex(r => r.id === n.data.selection) + 1;
      if (!row) throw Error("Which row? Say read row followed by its number.");
      return rowSpeech(root, row);
    }
    if ((cmd === "where am i" || cmd === "read selection") && selected) {
      const context = cmd === "where am i" ? `${n.location()}, step ${n.index + 1}. ` : "";
      return context + position(selected.row, selected.column) + ": " + cellValue(selected.cell) + ".";
    }
    if ((m = /^(?:(?:enter|set|dictate|write) )?row (\w+)(?:\s+(?:(?:to|is|as)\s+)?|[:,]\s*)(.+)$/i.exec(text))) {
      const row = indexNumber(m[1]);
      if (!root.children[row - 1]) throw Error("That row is outside this matrix.");
      return this.expression("row entries " + m[2], tree => {
        if (!Array.isArray(tree) || tree[0] !== "Row") throw Error("Dictate the entries separated by commas.");
        n.math({ action: "write_row", row, values: tree.slice(1) });
        return rowSpeech(matrixOf(n.line)!, row);
      });
    }
    if ((m = /^make it (.+)$/i.exec(text))) {
      const valueText = m[1];
      const change = (r: number, c: number) => this.expression(valueText, value => {
        select(r, c);
        n.math({ action: "replace", value });
        return position(r, c) + ": " + cellValue(matrixOf(n.line)!.children[r - 1].children[c - 1]) + ".";
      });
      if (selected) return change(selected.row, selected.column);
      return this.offer(root.children.flatMap((row, r) => row.children.map((_, c) => ({
        label: position(r + 1, c + 1), run: () => change(r + 1, c + 1),
      }))), "Which cell? Say the row and column, or cancel.");
    }
  }

  async command(input: string): Promise<string> {
    const raw = input.trim();
    const text = raw.replace(/[.?!]+$/, "").trim();
    const cmd = text.toLowerCase();
    const n = this.notebook;
    let m: RegExpExecArray | null;
    if (this.choices.length) {
      if (cmd === "cancel") { this.choices = []; return "Cancelled."; }
      const index = number(cmd.replace(/^(?:choose |confirm |option )+/, "")) - 1;
      const reply = cmd.replace(/^(?:the |go to |select )/, "").replace(/,\s*/g, " ");
      const coordinate = /^row (\w+) column (\w+)$/.exec(reply);
      const answer = coordinate ? position(indexNumber(coordinate[1]), indexNumber(coordinate[2])).replace(",", "") : reply;
      const labels = this.choices.filter(c => same(c.label.replace(/,\s*/g, " "), answer) || same(c.label.split(",")[0], answer));
      const choice = this.choices[index] ?? (labels.length === 1 ? labels[0] : undefined);
      if (!choice) return this.offer(this.choices, this.choicePrompt);
      this.choices = [];
      return choice.run();
    }
    // Ambiguous recognition of a short undo command.
    // Never execute undo without confirmation.
    if (/^(?:1[\s,]+2|one[\s,]+two|one[\s,]+2|1[\s,]+two|un do|unto|undo please)$/.test(cmd)) {
      return this.offer([
        { label: "Undo", run: () => n.travel("undo") },
        { label: "Cancel", run: () => "Cancelled." }
      ], "Did you mean undo? Say option one to undo, or cancel.");
    }

    if (/^(?:re do|redo please)$/.test(cmd))
      return n.travel("redo");

    if (cmd === "help" || cmd === "commands")
      return "Say list notebooks, open page two, read question, write followed by maths, add text followed by your words, draw triangle A B C, copy line, read selection, undo, review page, or submit notebook. See Command guide for more.";
    if (/^(?:give (?:me )?(?:a |the )?hint|hint|solve|check|simplify|divide both sides|calculate|generate (?:a |the )?solution)\b/.test(cmd))
      return "Independent homework mode. Dictate your own next step.";
    if (this.assessment && /^(?:(?:open|create|go to|list) (?:notebook|page)|open .* notebook|add question|submit notebook)/.test(cmd))
      return "Say next question, back to dashboard, or submit assessment.";
    if (cmd === "list notebooks") return n.data.books.map(b => b.title).join(". ");
    if (cmd === "list pages") return n.book.pages.map((p, i) => `Page ${i + 1}. ${p.title}`).join(". ");
    if (cmd === "list questions") return n.page.questions.map((q, i) => `Question ${i + 1}. ${q.title}`).join(". ");
    if ((m = /^create notebook (.+)$/i.exec(text))) {
      unique(n.data.books, m[1]);
      n.data.books.push({ title: m[1], pages: [page("Notes")] });
      return n.open(n.data.books.length - 1, 0, 0);
    }
    if ((m = /^create page (.+)$/i.exec(text))) {
      unique(n.book.pages, m[1]);
      n.book.pages.push(page(m[1]));
      return n.open(n.data.book, n.book.pages.length - 1, 0);
    }
    if ((m = /^add question (.+)$/i.exec(text))) {
      n.page.questions.push(question(m[1]));
      return n.open(n.data.book, n.data.page, n.page.questions.length - 1);
    }
    if ((m = /^open (?:my )?(.+) notebook$/i.exec(text)))
      return n.open(locate(n.data.books, m[1]), 0, 0);
    if ((m = /^read question (.+)$/i.exec(text)))
      return n.open(n.data.book, n.data.page, locate(n.page.questions, m[1]));
    if ((m = /^(?:open|go to) (notebook|page|question) (.+)$/i.exec(text))) {
      const kind = m[1].toLowerCase(), name = m[2];
      if (kind === "notebook") return n.open(locate(n.data.books, name), 0, 0);
      if (kind === "page") return n.open(n.data.book, locate(n.book.pages, name), 0);
      return n.open(n.data.book, n.data.page, locate(n.page.questions, name));
    }
    const request = cmd.replace(/^(?:(?:can|could|would) you |please )+/, "").replace(/[, ]+please$/, "");
    if (/^(?:(?:repeat|reread|read|say)(?: (?:(?:the |this |current )?question|it|that))?(?: again)?|what(?: is|'s) the question)$/.test(request))
      return n.question.title;
    if (/^(?:(?:explain|clarify|rephrase|break down|describe)(?: (?:(?:the |this |current )?question|it|that))?(?: to me| for me)?|help me understand(?: (?:the |this |current )?question)?|what (?:does (?:the |this |current )?question mean|is (?:(?:the |this |current )?question|it) asking))$/.test(request)) {
      if (!this.explain) throw Error("Question explanations are not enabled in this view.");
      return this.explain(n.question.title, text);
    }
    if (/^save(?: (?:page|notebook|assignment))?$/.test(cmd)) return "Notebook saved in this browser.";
    if ((m = /^create (?:a )?matrix (.+)$/i.exec(text)))
      return this.expression("matrix " + m[1], tree => { this.pendingNewLine = false; return n.math({ action: "dictate_expression", tree }); });
    if ((m = /^create (?:a )?(\w+?)(?:\s+by\s+|\s*[×x]\s*)(\w+) matrix$/i.exec(text)))
      return this.expression(`matrix ${m[1]} by ${m[2]}`, tree => { this.pendingNewLine = false; return n.math({ action: "dictate_expression", tree }); });
    const matrix = matrixOf(n.line);
    if (matrix) {
      // A recognizer can deliver several short matrix commands in one turn.
      // Split only this vocabulary, leaving dictated labels and prose intact.
      const sequence = text.split(/[.!?]\s+(?=(?:select|make|read|go to)\b)/i);
      if (sequence.length > 1 && sequence.every(part => /^(?:select (?:the )?last change|make it .+|read row(?: \w+)?|go to row \w+[, ]+column \w+)$/i.test(part))) {
        const replies = [];
        for (const part of sequence) {
          replies.push(await this.command(part));
          if (this.choices.length) break;
        }
        return replies.join(" ");
      }
      const result = this.matrixCommand(text, matrix);
      if (result !== undefined) return result;
    }
    if (cmd === "review answer") return n.review();
    if (cmd === "review page" || cmd === "read page") return n.page.questions.map((q, i) =>
      [`Question ${i + 1}. ${q.title}`, ...q.lines.map(line => readWorking(line, q.lines))].join(". ")).join(". ");
    if (cmd === "submit notebook") {
      this.submit();
      return "Downloaded " + n.book.title + " with all pages and working history. The file is ready to hand in.";
    }
    if (cmd === "undo" || cmd === "redo") { this.pendingNewLine = false; return n.travel(cmd); }
    if (/^(?:(?:go to|move to|start|add) (?:the |a )?)?(?:next|new) line$/i.test(cmd)) {
      this.pendingNewLine = true;
      const nextNum = n.index < 0 ? 1 : n.index + 2;
      return `Moved to line ${nextNum}.`;
    }
    if (cmd === "go to end" || cmd === "go to last line") {
      this.pendingNewLine = false;
      n.focus(n.lines.at(-1));
      return n.readLine();
    }
    if (cmd === "read overview" || cmd === "overview") {
      if (n.line?.content.kind !== "math") return n.readLine();
      const root = n.line.content.root;
      return n.lineName(n.line) + ". " + root.type + ". " +
        (root.children.length ? root.children.map((_, i) => slotName(root, i)).join(", ") : say(root));
    }
    if ((m = /^(?:go to|open) line (.+)$/i.exec(text))) {
      const line = n.lines[number(m[1]) - 1] ?? n.lines.find(l => same(l.label, m![1]));
      if (!line) throw Error("That line does not exist.");
      this.pendingNewLine = false;
      n.focus(line);
      return n.readLine();
    }
    if ((m = /^(?:label (?:this )?line|label equation) (.+)$/i.exec(text))) {
      const label = m[1];
      if (n.lines.some(l => l !== n.line && same(l.label, label))) throw Error("That label is already in use.");
      return n.update({ label }, "Labelled line " + label);
    }
    if (/^copy (?:this )?line(?: to (?:the )?next line)?$/.test(cmd)) {
      this.pendingNewLine = false;
      return n.copyLine();
    }
    if (cmd === "delete line" && n.line) return this.offer([{ label: "Confirm", run: () => { this.pendingNewLine = false; return n.remove(); } }]);
    const politeCmd = cmd.replace(/^(?:(?:can|could|would) you |please )+/, "").replace(/[, ]+please$/, "")
      .replace(/^it is (?=(?:that|this|it|all|everything|line \w+|the (?:last |current )?line)\b)/, "erase ");
    if (/^(?:erase|clear|delete|remove|wipe) (?:all(?: (?:the )?lines| of it)?|everything|the (?:whole )?(?:answer|page|question|canvas))$|^(?:start over|reset answer)$/.test(politeCmd)) {
      if (!n.lines.length) return "There is nothing to erase.";
      this.pendingNewLine = false;
      while (n.lines.length) {
        n.focus(n.lines.at(-1));
        n.remove();
      }
      return "Erased all lines. Say undo to restore.";
    }
    if ((m = /^(?:erase|clear|delete|remove) (?:(?:all|everything) (?:in|on|of) )?(?:the )?(?:line )?(\w+)$/.exec(politeCmd)) &&
        !["this", "that", "it", "line", "selection", "all", "everything"].includes(m[1])) {
      const idx = number(m[1]) - 1;
      const byNum = idx >= 0 ? n.lines[idx] : undefined;
      const byLabel = n.lines.find(l => same(l.label, m![1]));
      const lineTarget = byNum ?? byLabel;
      if (lineTarget && (/line |everything |all /.test(politeCmd) || idx >= 0 && n.line?.content.kind !== "math")) {
        this.pendingNewLine = false;
        n.focus(lineTarget);
        const label = n.lineName(lineTarget);
        n.remove();
        return `Erased ${label}. Say undo to restore.`;
      }
    }
    if (/^(?:erase|clear|delete|remove)(?: (?:this|that|it|(?:the |this |current |last )?line))?$|^backspace$/.test(politeCmd)) {
      if (!n.lines.length) return "There is nothing to erase.";
      this.pendingNewLine = false;
      if (!n.line) n.focus(n.lines.at(-1));
      const label = n.lineName(n.line!);
      n.remove();
      return `Erased ${label}. Say undo to restore.`;
    }
    if ((m = /^(?:erase|clear|delete|remove)\s+(.+)$/i.exec(politeCmd))) {
      const what = m[1].trim();
      if (what === "selection") {
        if (n.line?.content.kind !== "math") throw Error("Select a mathematics line first.");
        return n.math({ action: "delete", confirmed: true });
      }
      if (n.line?.content.kind === "math") {
        const root = n.line.content.root;
        try {
          return await this.target(what, node => {
            if (node.id === root.id) { this.pendingNewLine = false; return n.remove(); }
            return n.math({ action: "delete", target: { id: node.id }, confirmed: true });
          });
        } catch {
          const parsed = await this.parse(what.replace(/^(?:the )/, ""));
          if (parsed.length) {
            const probe = fromLegacy(parsed[0].tree, new IdGen());
            const hits = findMatchingNodes(root, probe);
            if (hits.length === 1) {
              if (hits[0].id === root.id) { this.pendingNewLine = false; return n.remove(); }
              return n.math({ action: "delete", target: { id: hits[0].id }, confirmed: true });
            }
            if (hits.length > 1) {
              return this.offer(hits.map(node => ({
                label: describePath(root, node.id) + ", " + say(node),
                run: () => n.math({ action: "delete", target: { id: node.id }, confirmed: true }),
              })));
            }
          }
        }
      }
      if (n.line?.content.kind === "text") {
        const original = n.line.content.text;
        const phrase = what.replace(/^passage\s+/i, "");
        const start = original.toLowerCase().indexOf(phrase.toLowerCase());
        if (start >= 0) {
          const changed = (original.slice(0, start) + original.slice(start + phrase.length)).replace(/\s{2,}/g, " ").trim();
          if (!changed) { this.pendingNewLine = false; return n.remove(); }
          return n.update({ content: { kind: "text", text: changed } }, "Erased passage");
        }
      }
      throw Error(`I could not find "${what}" to erase. Say erase line, erase everything, or name the part to erase.`);
    }
    if (cmd === "read line") return n.readLine();
    if ((m = /^(?:add text|write text|add justification|dictate text)\s+(.+)$/is.exec(raw))) {
      this.pendingNewLine = false;
      return n.append({ kind: "text", text: m[1] });
    }
    if (n.line?.content.kind === "text" && (m = /^replace (.+?) with (.+)$/is.exec(raw) ?? /^delete passage (.+)$/is.exec(raw))) {
      const original = n.line.content.text;
      const start = original.toLowerCase().indexOf(m[1].toLowerCase());
      if (start < 0 || original.toLowerCase().indexOf(m[1].toLowerCase(), start + 1) >= 0)
        throw Error("Name a passage that occurs once in this line.");
      const changed = original.slice(0, start) + (m[2] ?? "") + original.slice(start + m[1].length);
      return n.update({ content: { kind: "text", text: changed } }, m[2] ? "Replaced passage" : "Deleted passage");
    }
    if ((m = /^(?:draw|create) (?:a )?triangle(?: (?:with vertices )?(.+))?$/i.exec(text))) {
      this.pendingNewLine = false;
      return n.append({ kind: "triangle", vertices: vertexNames(m[1] ?? "A B C") });
    }
    if (n.line?.content.kind === "triangle") {
      const vs = n.line.content.vertices;
      if ((m = /^(?:read|inspect|go to) vertex (.+)$/i.exec(text))) {
        const i = vs.findIndex(v => same(v, m![1]));
        if (i < 0) throw Error("That vertex does not exist.");
        n.data.selection = vs[i];
        return `Vertex ${vs[i]} connects to ${vs[(i + 1) % 3]} and ${vs[(i + 2) % 3]}.`;
      }
      if ((m = /^rename vertex (\w+) to (\w+)$/i.exec(text))) {
        if (!vs.some(v => same(v, m![1]))) throw Error("That vertex does not exist.");
        const vertices = vertexNames(vs.map(v => same(v, m![1]) ? m![2] : v).join(" "));
        return n.update({ content: { kind: "triangle", vertices } }, "Renamed vertex");
      }
    }
    if (cmd === "where am i" || cmd === "read selection") {
      const prefix = cmd === "where am i" ? n.location() + ". " : "";
      if (n.line?.content.kind === "math") return prefix + n.lineName(n.line) + ". " + n.math({ action: "where_am_i" });
      if (n.line?.content.kind === "triangle" && n.data.selection) return prefix + "Vertex " + n.data.selection;
      return prefix + n.readLine();
    }
    const directions = { enter: "into", next: "next", previous: "previous", "go up": "up" } as const;
    if (Object.hasOwn(directions, cmd)) return n.math({ action: "move", direction: directions[cmd as keyof typeof directions] });
    if ((m = /^replace(?: selection)? with (.+)$/i.exec(text)))
      return this.expression(m[1], value => n.math({ action: "replace", value }));
    if ((m = /^insert (.+)$/i.exec(text)))
      return this.expression(m[1], value => n.math({ action: "insert", value }));
    if (cmd === "delete selection") return this.offer([{ label: "Confirm", run: () => n.math({ action: "delete", confirmed: true }) }]);
    if ((m = /^change (.+?) to (.+)$/i.exec(text))) {
      const valueText = m[2];
      return this.target(m[1], node => this.expression(valueText, value =>
        n.math({ action: "replace", target: { id: node.id }, value })));
    }
    if (cmd === "read row" && n.line?.content.kind === "math") {
      const f = find(n.line.content.root, n.data.selection ?? "");
      const row = f && [...f.ancestors, f.node].reverse().find(node => node.type === "row");
      if (!row) throw Error("Select a row or cell first.");
      return describePath(n.line.content.root, row.id) + ". " + say(row);
    }
    {
      // Edits that act on the whole current line: "whole divided by 2", "whole squared", ...
      const w = text
        .replace(/[.!?,\s]+$/, "")
        .replace(
          /^(?:(?:the )?hold)(?=\s+(?:(?:thing|line|expression)\s+)?(?:divided by|over|by|upon|squared|cubed|times|multiplied by|to the power|raised to)\b)/i,
          "whole"
        );
      const WHOLE = "(?:the )?(?:whole(?: thing| line| expression)?|all of (?:that|it)|everything)";
      let k: RegExpExecArray | null;
      if ((k = new RegExp(`^(?:(?:divide|put) )?${WHOLE} (?:divided by|over|by|upon) (.+)$`, "i").exec(w)))
        return this.expression(k[1], operand => n.math({ action: "wrap", kind: "fraction", operand, whole: true }));
      if ((k = new RegExp(`^${WHOLE} (squared|cubed)$`, "i").exec(w)))
        return n.math({ action: "wrap", kind: "power", operand: k[1].toLowerCase() === "squared" ? 2 : 3, whole: true });
      if ((k = new RegExp(`^${WHOLE} (?:to the power(?: of)?|raised to(?: the power)?) (.+)$`, "i").exec(w)))
        return this.expression(k[1], operand => n.math({ action: "wrap", kind: "power", operand, whole: true }));
      if (new RegExp(`^(?:square )?root of ${WHOLE}$`, "i").test(w))
        return n.math({ action: "wrap", kind: "root", whole: true });
      if ((k = new RegExp(`^${WHOLE} (?:times|multiplied by) (.+)$`, "i").exec(w)))
        return this.expression(k[1], operand => n.math({ action: "wrap", kind: "multiply", operand, whole: true }));
    }
    if ((m = /^(?:read|go to|select|change) (.+)$/i.exec(text)))
      return this.target(m[1], node => n.math({ action: "select", target: { id: node.id } }));
    if (this.assessment) {
      const explicitNext = /^(?:on (?:the )?)?(?:next|new) line[,.]?\s+(.+)$/is.exec(raw);
      const body = explicitNext ? explicitNext[1].trim() : raw;
      const bodyText = body.replace(/[.?!]+$/, "").trim();
      const forceNewLine = this.pendingNewLine || !!explicitNext;
      const writeMath = (tree: Legacy) => {
        if (!forceNewLine && n.line?.content.kind === "math" && !matrixOf(n.line)) {
          return n.math({ action: "replace", target: { id: n.line.content.root.id }, value: tree });
        }
        this.pendingNewLine = false;
        return n.math({ action: "dictate_expression", tree });
      };
      if (/^(?:write\s|therefore\b)/i.test(bodyText)) {
        const expression = bodyText.replace(/^(?:write\s+(?:maths?\s+)?|therefore[, ]+)?/i, "");
        return this.expression(expression, writeMath);
      }
      const items = await this.parse(bodyText);
      if (items.length && isMathCandidate(items[0].tree, bodyText)) {
        if (items.length === 1) return writeMath(items[0].tree);
        return this.offer(items.map(item => ({ label: item.say, run: () => writeMath(item.tree) })));
      }
      if (!forceNewLine && n.line?.content.kind === "text") {
        const combined = n.line.content.text ? n.line.content.text + " " + body : body;
        return n.update({ content: { kind: "text", text: combined } }, "Continued line");
      }
      this.pendingNewLine = false;
      return n.append({ kind: "text", text: body });
    }
    const expression = text.replace(/^(?:(?:on (?:the )?)?next line[,.]?\s*)?(?:write\s+(?:maths?\s+)?|therefore[, ]+)?/i, "");
    return this.expression(expression, tree => n.math({ action: "dictate_expression", tree }));
  }
}
