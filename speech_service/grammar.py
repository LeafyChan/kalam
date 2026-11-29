import re

NUMS = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten".split())}
GREEK = {g: "\\" + g for g in "alpha beta gamma delta theta lambda mu nu pi sigma phi omega chi".split()}
FIX = {"why": "y", "tee": "t", "ex": "x", "new": "nu", "mew": "mu", "kai": "chi"}  # recogniser homophones
OPS = ("plus", "minus")


def tokens(text):
    t = text.lower().replace("²", " squared ").replace("³", " cubed ")
    t = re.sub(r"(?<!\))\^", " to the power ", t)  # not after ")": brackets are not supported yet
    t = re.sub(r"\blog ?in\b|\blogn\b", "log n", t)  # heard for "log n"
    t = re.sub(r"[^a-z0-9 ]", " ", t)
    t = re.sub(r"(?<=[0-9])(?=[a-z])|(?<=[a-z])(?=[0-9])", " ", t)
    t = re.sub(r"\b(?:is )?equals? to\b|\bis equal to\b|\bequal to\b", " equals ", t)
    t = re.sub(r"\bdivided by\b|\bupon\b", " over ", t)
    t = re.sub(r"\bto the power of\b", "to the power", t)
    tk = [FIX.get(w, w) for w in t.split()]
    out = []
    for i, w in enumerate(tk):
        nxt = tk[i + 1] if i + 1 < len(tk) else ""
        if i > 0 and nxt != "root":
            w = {"square": "squared", "cube": "cubed"}.get(w, w)
        out.append(w)
    return out


def is_num(w):
    return isinstance(w, str) and (w in NUMS or w.isdigit())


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
    if "log" in tk:
        k = tk.index("log")
        if k:  # "2 log n", "x squared log n": a product
            return ["Multiply", atom(tk[:k]), atom(tk[k:])]
        return ["Log", atom(tk[2:] if tk[1:2] == ["of"] else tk[1:])]
    if len(tk) == 1:
        w = tk[0]
        if isinstance(w, list):  # a part already built by log_readings()
            return w
        if w in NUMS:
            return NUMS[w]
        if w.isdigit():
            return int(w)
        if w in GREEK or (len(w) == 1 and w.isalpha()):
            return w
    raise ValueError(" ".join(tk))


def sum_(tk):
    for i in range(len(tk) - 1, 0, -1):
        if tk[i] in OPS:
            return ["Add" if tk[i] == "plus" else "Subtract", sum_(tk[:i]), atom(tk[i + 1:])]
    return atom(tk)


def first_op(tk):
    return next((k for k, w in enumerate(tk) if k > 0 and w in OPS), None)


def tail_terms(tk):
    """['plus','3','minus','y'] -> [('plus',['3']), ('minus',['y'])]"""
    out, i = [], 0
    while i < len(tk):
        if tk[i] not in OPS:
            raise ValueError("tail")
        j = i + 1
        while j < len(tk) and tk[j] not in OPS:
            j += 1
        out.append((tk[i], tk[i + 1:j]))
        i = j
    return out


def chain(base, tail):
    for op, t in tail:
        base = ["Add" if op == "plus" else "Subtract", base, atom(t)]
    return base


def log_readings(tk):
    """Other ways to group the words around "log". Each is tk with one part pre-built."""
    out = []
    for k, w in enumerate(tk):
        if w != "log":
            continue
        a = k + 2 if tk[k + 1:k + 2] == ["of"] else k + 1  # position of the argument
        if a >= len(tk):
            continue
        after = tk[a + 1:a + 2]
        # "to the power 2 log n": the whole of "2 log n" may be the exponent
        if k >= 4 and tk[k - 4:k - 1] == ["to", "the", "power"] and after not in (["squared"], ["cubed"]):
            exponent = ["Multiply", atom(tk[k - 1:k]), ["Log", atom(tk[a:a + 1])]]
            out.append(tk[:k - 1] + [exponent] + tk[a + 1:])
        # "log n squared": log(n squared) as well as (log n) squared
        if after in (["squared"], ["cubed"]):
            out.append(tk[:k] + [["Log", atom(tk[a:a + 2])]] + tk[a + 2:])
        # "log n plus 1": log(n + 1) as well as log(n) + 1
        if after and after[0] in OPS:
            out.append(tk[:k] + [["Log", sum_(tk[a:])]])
    return out


def whole_power(tk):
    """"... whole squared" or "... whole to the power E": everything before is the base.
    Returns None if the phrase has no such part."""
    for k, w in enumerate(tk):
        if w not in ("whole", "all"):
            continue
        after = tk[k + 1:]
        if after[:1] in (["squared"], ["cubed"]):
            power = ["Power", sum_(tk[:k]), 2 if after[0] == "squared" else 3]
            rest = after[1:]
            if not rest:
                return [power]
            if rest[0] in OPS:
                return [chain(power, tail_terms(rest))]
            return [["Multiply", power, atom(rest)]]
        if after[:3] == ["to", "the", "power"]:
            base, ex = sum_(tk[:k]), after[3:]
            out = [["Power", base, sum_(ex)]]
            op = first_op(ex)
            if op is not None:  # does "plus ..." belong to the exponent?
                out.append(chain(["Power", base, atom(ex[:op])], tail_terms(ex[op:])))
            elif "log" in ex[1:]:  # "2 log n": all exponent, or times log n
                j = ex.index("log")
                out.append(["Multiply", ["Power", base, atom(ex[:j])], atom(ex[j:])])
            return out
    return None


def side(tk):
    """All valid readings of one side of an equation."""
    if "over" not in tk:
        grouped_power = whole_power(tk)
        if grouped_power:
            return grouped_power
        out = [sum_(tk)]
        for other in log_readings(tk):
            tree = sum_(other)
            if tree not in out:
                out.append(tree)
        return out
    i = tk.index("over")
    left, right = tk[:i], tk[i + 1:]
    whole = False
    if left and left[-1] in ("whole", "all"):  # "... whole over ..." = everything before is the numerator
        left, whole = left[:-1], True
    if not left or not right:
        raise ValueError("over")
    dens = []  # (denominator tree, terms added after the fraction)
    end = next((k for k in range(len(right) - 1) if right[k:k + 2] == ["end", "fraction"]), None)
    if end is not None:  # explicit scope word: no ambiguity on the right
        dens.append((sum_(right[:end]), tail_terms(right[end + 2:])))
    else:
        k = first_op(right)
        if k is None:
            dens.append((sum_(right), []))
        else:
            dens.append((atom(right[:k]), tail_terms(right[k:])))  # a/b + rest
            dens.append((sum_(right), []))                        # a/(b + rest)
    powered = whole_power(left)  # the numerator may itself be "... whole to the power E"
    numerators = powered or [sum_(left)]
    j = 0 if powered else max((k for k, w in enumerate(left) if k > 0 and w in OPS), default=0)
    out = []
    for den, tail in dens:
        for num in numerators:
            out.append(chain(["Divide", num, den], tail))
            # without a second "whole", the division may belong to the exponent
            if powered and not whole and num[0] == "Power":
                out.append(chain(["Power", num[1], ["Divide", num[2], den]], tail))
        if not whole and j:  # only the last term of the left sits over the denominator
            op = "Add" if left[j] == "plus" else "Subtract"
            out.append(chain([op, sum_(left[:j]), ["Divide", atom(left[j + 1:]), den]], tail))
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
        if op == "Log":
            return "\\log\\left(%s\\right)" % latex(a[0])
        if op == "Power":
            base = latex(a[0])
            if isinstance(a[0], list) and a[0][0] == "Log":
                base = "\\left(%s\\right)" % base
            return "{%s}^{%s}" % (base, latex(a[1]))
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


def has_log(n):
    return isinstance(n, list) and (n[0] == "Log" or any(has_log(c) for c in n[1:]))


def grouped(n):
    """Say where a compound part ends, so two readings do not sound alike."""
    return f"quantity {say(n)}, end quantity," if isinstance(n, list) else say(n)


def say(n):
    if isinstance(n, list):
        op, *a = n
        s = [say(x) for x in a]
        if op == "Log":
            return f"log of {grouped(a[0])}"
        if op == "Power":
            if isinstance(a[0], list) and a[0][0] in ("Log", "Add", "Subtract"):
                s[0] = grouped(a[0])
            if has_log(a[1]):
                s[1] = grouped(a[1])
        if op == "Divide":
            return f"fraction {s[0]} over {s[1]}"
        if op == "Power":
            if a[1] in (2, 3):
                return f"{s[0]} {'squared' if a[1] == 2 else 'cubed'}"
            return f"{s[0]} to the power {s[1]}"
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