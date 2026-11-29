import re

NUMS = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten".split())}
GREEK = {g: "\\" + g for g in "alpha beta gamma delta theta lambda mu nu pi sigma phi omega chi".split()}
FIX = {"why": "y", "tee": "t", "ex": "x", "new": "nu", "mew": "mu", "kai": "chi"}  # recogniser homophones


def tokens(text):
    t = text.lower().replace("²", " squared ").replace("³", " cubed ")
    t = re.sub(r"[^a-z0-9 ]", " ", t)
    t = re.sub(r"\b(?:is )?equals? to\b|\bis equal to\b|\bequal to\b", " equals ", t)
    tk = [FIX.get(w, w) for w in t.split()]
    out = []
    for i, w in enumerate(tk):
        nxt = tk[i + 1] if i + 1 < len(tk) else ""
        if i > 0 and nxt != "root":
            w = {"square": "squared", "cube": "cubed"}.get(w, w)
        out.append(w)
    return out


def is_num(w):
    return w in NUMS or w.isdigit()


def atom(tk):
    if not tk:
        raise ValueError("empty")
    if tk[:3] == ["square", "root", "of"]:
        return ["Sqrt", sum_(tk[3:])]
    if len(tk) >= 2 and is_num(tk[0]) and tk[1] not in ("to", "over"):
        try:  # "five x squared" means 5 times (x squared)
            return ["Multiply", atom(tk[:1]), atom(tk[1:])]
        except ValueError:
            pass
    if tk[-1] == "squared":
        return ["Power", atom(tk[:-1]), 2]
    if tk[-1] == "cubed":
        return ["Power", atom(tk[:-1]), 3]
    if len(tk) >= 5 and tk[-4:-1] == ["to", "the", "power"]:
        return ["Power", atom(tk[:-4]), atom(tk[-1:])]
    if len(tk) == 1:
        w = tk[0]
        if w in NUMS:
            return NUMS[w]
        if w.isdigit():
            return int(w)
        if w in GREEK or (len(w) == 1 and w.isalpha()):
            return w
    raise ValueError(" ".join(tk))


def sum_(tk):
    for i in range(len(tk) - 1, 0, -1):
        if tk[i] in ("plus", "minus"):
            return ["Add" if tk[i] == "plus" else "Subtract", sum_(tk[:i]), atom(tk[i + 1:])]
    return atom(tk)


def side(tk):
    if "over" not in tk:
        return [sum_(tk)]
    i = tk.index("over")
    left, right = tk[:i], tk[i + 1:]
    out = [["Divide", sum_(left), sum_(right)]]
    j = max((k for k, w in enumerate(left) if w in ("plus", "minus")), default=0)
    if j:  # second valid parse: only the last term sits over the denominator
        op = "Add" if left[j] == "plus" else "Subtract"
        out.append([op, sum_(left[:j]), ["Divide", atom(left[j + 1:]), sum_(right)]])
    return out


def candidates(tk):
    if "equals" in tk:
        i = tk.index("equals")
        return [["Equals", l, r] for l in side(tk[:i]) for r in side(tk[i + 1:])]
    return side(tk)


def latex(n):
    if isinstance(n, list):
        op, *a = n
        if op == "Divide":
            return "\\frac{%s}{%s}" % (latex(a[0]), latex(a[1]))
        if op == "Power":
            return "{%s}^{%s}" % (latex(a[0]), latex(a[1]))
        if op == "Sqrt":
            return "\\sqrt{%s}" % latex(a[0])
        if op == "Add":
            return "%s + %s" % (latex(a[0]), latex(a[1]))
        if op == "Subtract":
            return "%s - %s" % (latex(a[0]), latex(a[1]))
        if op == "Equals":
            return "%s = %s" % (latex(a[0]), latex(a[1]))
        if op == "Multiply":
            return "%s\\,%s" % (latex(a[0]), latex(a[1]))
    return GREEK.get(n, str(n))


def say(n):
    if isinstance(n, list):
        op, *a = n
        s = [say(x) for x in a]
        if op == "Divide":
            return f"fraction {s[0]} over {s[1]}"
        if op == "Power":
            return {2: f"{s[0]} squared", 3: f"{s[0]} cubed"}.get(a[1], f"{s[0]} to the power {s[1]}")
        if op == "Sqrt":
            return f"square root of {s[0]}"
        if op == "Add":
            return f"{s[0]} plus {s[1]}"
        if op == "Subtract":
            return f"{s[0]} minus {s[1]}"
        if op == "Equals":
            return f"{s[0]} equals {s[1]}"
        if op == "Multiply":
            return f"{s[0]} {s[1]}"
    return str(n)


def interpret(text):
    try:
        cs = candidates(tokens(text))
    except (ValueError, IndexError):
        return {"error": "could not parse", "candidates": []}
    return {"candidates": [{"tree": c, "latex": latex(c), "say": say(c)} for c in cs]}
