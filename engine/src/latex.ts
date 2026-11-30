import type { MNode } from "./types";

const GREEK = new Set("alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega infinity".split(" "));
const paren = (s: string) => `\\left(${s}\\right)`;

// The selected node is drawn in a box so a low-vision user can see where they are.
export function toLatex(n: MNode, selected?: string | null): string {
  const s = inner(n, selected);
  return n.id === selected ? `\\boxed{${s}}` : s;
}

function inner(n: MNode, sel?: string | null): string {
  const k = n.children.map((c) => toLatex(c, sel));
  const t = n.children.map((c) => c.type);
  switch (n.type) {
    case "number":
      return String(n.value);
    case "symbol": {
      const v = String(n.value);
      if (v === "omicron") return "o";
      return GREEK.has(v) ? `\\${v}` : v;
    }
    case "add":
      return k.join(" + ");
    case "subtract":
      return `${k[0]} - ${t[1] === "add" || t[1] === "subtract" ? paren(k[1]) : k[1]}`;
    case "multiply":
      return k.map((x, i) => (t[i] === "add" || t[i] === "subtract" ? paren(x) : x)).join("\\,");
    case "fraction":
      return `\\frac{${k[0]}}{${k[1]}}`;
    case "power": {
      const wrap = ["add", "subtract", "multiply", "fraction", "power", "equals", "log"].includes(t[0]);
      return `{${wrap ? paren(k[0]) : k[0]}}^{${k[1]}}`;
    }
    case "log":
      return `\\log${paren(k[0])}`;
    case "sum":
      return `\\sum_{${k[1]}=${k[2]}}^{${k[3]}} ${t[0] === "add" || t[0] === "subtract" ? paren(k[0]) : k[0]}`;
    case "derivative":
      return `\\frac{d}{d${k[1]}}${paren(k[0])}`;
    case "subscript":
      return `{${k[0]}}_{${k[1]}}`;
    case "abs":
      return `\\left|${k[0]}\\right|`;
    case "sin":
    case "cos":
    case "tan":
    case "ln":
      return `\\${n.type}${paren(k[0])}`;
    case "greater":
      return `${k[0]} > ${k[1]}`;
    case "less":
      return `${k[0]} < ${k[1]}`;
    case "greaterEqual":
      return `${k[0]} \\geq ${k[1]}`;
    case "lessEqual":
      return `${k[0]} \\leq ${k[1]}`;
    case "notEqual":
      return `${k[0]} \\neq ${k[1]}`;
    case "root":
      return `\\sqrt{${k[0]}}`;
    case "equals":
      return `${k[0]} = ${k[1]}`;
    case "group":
      return paren(k[0]);
  }
  return n.type;
}