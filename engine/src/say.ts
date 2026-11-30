import type { MNode } from "./types";

const hasLog = (n: MNode): boolean => n.type === "log" || n.children.some(hasLog);

// Say where a compound part ends, so two readings do not sound alike.
const grouped = (n: MNode): string => (n.children.length ? `quantity ${say(n)}, end quantity,` : say(n));

export function say(n: MNode): string {
  const s = n.children.map(say);
  if (n.type === "log") return `log of ${grouped(n.children[0])}`;
  switch (n.type) {
    case "number":
    case "symbol":
      return String(n.value);
    case "add":
      return s.join(" plus ");
    case "subtract":
      return `${s[0]} minus ${s[1]}`;
    case "multiply":
      return s.join(" ");
    case "fraction": {
      const g = (c: MNode) => (["add", "subtract"].includes(c.type) ? grouped(c) : say(c));
      return `fraction ${g(n.children[0])} over ${g(n.children[1])}`;
    }
    case "power": {
      const e = n.children[1];
      if (["log", "add", "subtract"].includes(n.children[0].type)) s[0] = grouped(n.children[0]);
      if (hasLog(e)) s[1] = grouped(e);
      if (e.type === "number" && e.value === 2) return `${s[0]} squared`;
      if (e.type === "number" && e.value === 3) return `${s[0]} cubed`;
      return `${s[0]} to the power ${s[1]}`;
    }
    case "root":
      return `square root of ${s[0]}`;
    case "equals":
      return `${s[0]} equals ${s[1]}`;
    case "or":
      return s.join(" or ");
    case "negate":
      return "minus " + s[0];
    case "group":
      return `open bracket ${s[0]} close bracket`;
    case "blank":
      return "blank";
    case "sum":
      return `sum from ${s[1]} equals ${s[2]} to ${s[3]} of ${grouped(n.children[0])}`;
    case "derivative":
      return `derivative of ${grouped(n.children[0])} with respect to ${s[1]}`;
    case "subscript":
      return `${s[0]} subscript ${grouped(n.children[1])}`;
    case "abs":
      return `absolute value of ${grouped(n.children[0])}`;
    case "sin":
      return `sine of ${grouped(n.children[0])}`;
    case "cos":
      return `cosine of ${grouped(n.children[0])}`;
    case "tan":
      return `tangent of ${grouped(n.children[0])}`;
    case "ln":
      return `natural log of ${grouped(n.children[0])}`;
    case "greater":
      return `${s[0]} greater than ${s[1]}`;
    case "less":
      return `${s[0]} less than ${s[1]}`;
    case "greaterEqual":
      return `${s[0]} greater than or equal to ${s[1]}`;
    case "lessEqual":
      return `${s[0]} less than or equal to ${s[1]}`;
    case "notEqual":
      return `${s[0]} not equal to ${s[1]}`;
    case "integral":
      return `integral from ${s[2]} to ${s[3]} of ${s[0]}, with respect to ${s[1]}`;
    case "evaluation":
      return `${s[0]} evaluated from ${s[1]} to ${s[2]}`;
    case "matrix":
      return `${s.length} by ${n.children[0].children.length} matrix. ` +
        s.map((row, index) => `Row ${index + 1}: ${row}`).join(". ");
    case "row":
      return s.join(", ");
  }
  return n.type;
}
