import type { MNode } from "./types";

export function say(n: MNode): string {
  const s = n.children.map(say);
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
    case "fraction":
      return `fraction ${s[0]} over ${s[1]}`;
    case "power": {
      const e = n.children[1];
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
