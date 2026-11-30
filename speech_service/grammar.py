import re
from itertools import product as combinations

NUMS = {w: i for i, w in enumerate(("zero one two three four five six seven eight nine ten eleven twelve "
                                   "thirteen fourteen fifteen sixteen seventeen eighteen nineteen").split())}
TENS = dict(zip("twenty thirty forty fifty sixty seventy eighty ninety".split(), range(20, 100, 10)))
GREEK = {g: "\\" + g for g in "alpha beta gamma delta theta lambda mu nu pi sigma phi omega chi".split()}
FIX = {"why": "y", "tee": "t", "ex": "x", "new": "nu", "mew": "mu", "kai": "chi",
       "long": "log", "logarithm": "log", "en": "n"}  # recogniser homophones
OPS = ("plus", "minus")
UNARY_BEFORE = ("power", "times", "log", "of")


def is_binary_op(tk, i):
    return i > 0 and tk[i] in OPS and not (tk[i] == "minus" and tk[i - 1] in UNARY_BEFORE)


def tokens(text):
    t = text.strip().rstrip(".?!").replace("²", " squared ").replace("³", " cubed ")
    for char, word in {"+": "plus", "-": "minus", "−": "minus", "×": "times",
                       "*": "times", "/": "over", "=": "equals", "^": "power",
                       "(": "open bracket", ")": "close bracket", ",": " "}.items():
        t = t.replace(char, f" {word} ")
    t = re.sub(r"\bcapital ([a-z])\b", lambda m: m[1].upper(), t, flags=re.I)
    t = re.sub(r"\b[A-Z]{2}\b", lambda m: " times ".join(m[0]), t)
    t = re.sub(r"\b(\d+)([a-zA-Z])\b", r"\1 \2", t)
    # Keep explicitly capitalized variables, including capital I in a derivation.
    t = " ".join(word if len(word) == 1 else word.lower() for word in t.split())
    t = re.sub(r"\b(" + "|".join(TENS) + r")(?: (one|two|three|four|five|six|seven|eight|nine))?\b",
               lambda m: str(TENS[m[1]] + NUMS.get(m[2], 0)), t)
    t = re.sub(r"\bnegative\b", "minus", t)
    t = re.sub(r"^(?:positive|plus)\s+", "", t)
    t = re.sub(r"\b(open|close) parenthes(?:is|es)\b", r"\1 bracket", t)
    t = re.sub(r"\b(?:is )?equals? to\b|\bis equal to\b|\bequal to\b", " equals ", t)
    t = re.sub(r"\b(?:raised )?to(?: the)? power(?: of)?\b|\braised to(?: the)?\b|\bto the\b", " power ", t)
    t = re.sub(r"\bdivided by\b|\bupon\b", " over ", t)
    t = re.sub(r"\b(?:the )?(?:long|logarithm)\b|\bthe log\b", " log ", t)
    t = re.sub(r"\b(?:log|long)\s*(?:in|and)\b|\b(?:log|long)n\b", " log n ", t)
    t = re.sub(r"\b(?:log|long)([a-z])\b", r" log \1 ", t)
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
    if tk[:1] == ["minus"]:
        return ["Negate", atom(tk[1:])]
    if len(tk) >= 2 and is_num(tk[0]) and tk[1] not in ("to", "over", "power", "squared", "cubed"):
        try:  # "five x squared" means 5 times (x squared)
            return ["Multiply", atom(tk[:1]), atom(tk[1:])]
        except ValueError:
            pass
    if tk[-1] == "squared":
        return ["Power", atom(tk[:-1]), 2]
    if tk[-1] == "cubed":
        return ["Power", atom(tk[:-1]), 3]
    if "power" in tk:
        i = tk.index("power")
        exponent = tk[i + 1:]
        if "log" in exponent[1:]:
            j = exponent.index("log")
            if j > 1 or exponent[0] != "minus":
                return ["Multiply", ["Power", atom(tk[:i]), atom(exponent[:j])], atom(exponent[j:])]
        return ["Power", atom(tk[:i]), atom(exponent)]
    if "log" in tk:
        i = tk.index("log")
        if i:
            return ["Multiply", atom(tk[:i]), atom(tk[i:])]
        return ["Log", atom(tk[2:] if tk[1:2] == ["of"] else tk[1:])]
    if len(tk) == 1:
        w = tk[0]
        if isinstance(w, list):
            return w
        if w == "blank":
            return ["Blank"]
        if w in NUMS:
            return NUMS[w]
        if w.isdigit():
            return int(w) if int(w) <= 2**53 - 1 else ["Literal", w]
        if re.fullmatch(r"\d*\.\d+", w):
            return ["Literal", w]
        if w in GREEK or (len(w) == 1 and w.isalpha()):
            return w
    raise ValueError("Expected a number, symbol or grouped expression")


def product(tk):
    if "evaluated" in tk:
        i = tk.index("evaluated")
        if tk[i + 1:i + 2] != ["from"]:
            raise ValueError("Expected evaluation bounds")
        j = tk.index("to", i + 2)
        return ["Evaluate", product(tk[:i]), atom(tk[i + 2:j]), atom(tk[j + 1:])]
    if "times" in tk:
        i = tk.index("times")
        return ["Multiply", atom(tk[:i]), product(tk[i + 1:])]
    return atom(tk)


def sum_(tk):
    for i in range(len(tk) - 1, 0, -1):
        if is_binary_op(tk, i):
            return ["Add" if tk[i] == "plus" else "Subtract", sum_(tk[:i]), product(tk[i + 1:])]
    if tk[:1] == ["minus"]:
        return ["Negate", product(tk[1:])]
    return product(tk)


def first_op(tk):
    return next((k for k in range(1, len(tk)) if is_binary_op(tk, k)), None)


def tail_terms(tk):
    """['plus','3','minus','y'] -> [('plus',['3']), ('minus',['y'])]"""
    out, i = [], 0
    while i < len(tk):
        if tk[i] not in OPS:
            raise ValueError("tail")
        j = i + 1
        while j < len(tk) and not is_binary_op(tk, j):
            j += 1
        out.append((tk[i], tk[i + 1:j]))
        i = j
    return out


def chain(base, tail):
    for op, t in tail:
        base = ["Add" if op == "plus" else "Subtract", base, product(t)]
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
        if k >= 2 and tk[k - 2] == "power" and tk[k - 1] != "minus" and after not in (["squared"], ["cubed"]):
            exponent = ["Multiply", atom(tk[k - 1:k]), ["Log", atom(tk[a:a + 1])]]
            out.append(tk[:k - 1] + [exponent] + tk[a + 1:])
        elif k >= 3 and tk[k - 3] == "power" and tk[k - 2] == "minus" and after not in (["squared"], ["cubed"]):
            exponent = ["Negate", ["Multiply", atom(tk[k - 1:k]), ["Log", atom(tk[a:a + 1])]]]
            out.append(tk[:k - 2] + [exponent] + tk[a + 1:])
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
        if after[:1] == ["power"]:
            base, ex = sum_(tk[:k]), after[1:]
            out = [["Power", base, sum_(ex)]]
            op = first_op(ex)
            if op is not None:  # does "plus ..." belong to the exponent?
                out.append(chain(["Power", base, atom(ex[:op])], tail_terms(ex[op:])))
            elif "log" in ex[1:]:  # "2 log n": all exponent, or times log n
                j = ex.index("log")
                if j > 1 or ex[0] != "minus":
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
            dens.append((product(right[:k]), tail_terms(right[k:])))  # a/b + rest
            dens.append((sum_(right), []))                        # a/(b + rest)
    powered = whole_power(left)  # the numerator may itself be "... whole to the power E"
    numerators = powered or [sum_(left)]
    j = 0 if powered else max((k for k in range(1, len(left)) if is_binary_op(left, k)), default=0)
    out = []
    for den, tail in dens:
        for num in numerators:
            out.append(chain(["Divide", num, den], tail))
            # without a second "whole", the division may belong to the exponent
            if powered and not whole and num[0] == "Power":
                out.append(chain(["Power", num[1], ["Divide", num[2], den]], tail))
        if not whole and j:  # only the last term of the left sits over the denominator
            op = "Add" if left[j] == "plus" else "Subtract"
            out.append(chain([op, sum_(left[:j]), ["Divide", product(left[j + 1:]), den]], tail))
    return out


def candidates(tk):
    if tk[:1] == ["matrix"]:
        if len(tk) < 4 or tk[2] != "by":
            raise ValueError("Expected matrix dimensions")
        rows, cols = atom(tk[1:2]), atom(tk[3:4])
        if not all(type(n) is int and 1 <= n <= 6 for n in (rows, cols)):
            raise ValueError("Use one to six rows and columns")
        entries = tk[4:]
        if entries[:2] == ["with", "entries"]:
            entries = entries[2:]
            if len(entries) != rows * cols:
                raise ValueError("Expected one entry per cell")
            cells = [atom([w]) for w in entries]
        elif not entries:
            cells = [["Blank"] for _ in range(rows * cols)]
        else:
            raise ValueError("Expected with entries")
        return [["Matrix", *[["Row", *cells[i:i+cols]] for i in range(0, len(cells), cols)]]]

    # Collapse named constructs before splitting outer operators. Branch on
    # ambiguous inner readings too, so a group never silently resolves a fraction.
    for i, w in enumerate(tk):
        if w == "close" and tk[i + 1:i + 2] == ["bracket"]:
            j = max((k for k in range(i) if tk[k:k+2] == ["open", "bracket"]), default=-1)
            if j < 0:
                raise ValueError("Missing opening bracket")
            return [tree for inner in candidates(tk[j+2:i])
                    for tree in candidates(tk[:j] + [["Group", inner]] + tk[i+2:])]
    # The short "bracket x minus two" form names a single binomial.
    # Longer groups use explicit open/close delimiters.
    if "bracket" in tk:
        j = tk.index("bracket")
        if (j and tk[j-1] == "open") or len(tk) < j+4 or tk[j+2] not in ("plus", "minus"):
            raise ValueError("Use open bracket and close bracket")
        return candidates(tk[:j] + [["Group", sum_(tk[j+1:j+4])]] + tk[j+4:])
    if "integral" in tk:
        i = len(tk) - 1 - tk[::-1].index("integral")
        start = i - 1 if i and tk[i - 1] == "the" else i
        body = tk.index("of", i)
        bounds = tk[i+1:body]
        low = high = ["Blank"]
        if bounds:
            if bounds[0] != "from":
                raise ValueError("Expected integral bounds")
            j = bounds.index("to")
            low, high = atom(bounds[1:j]), atom(bounds[j+1:])
        end = next((k for k in range(body+1, len(tk)) if tk[k:k+3] == ["with", "respect", "to"]), -1)
        if end < 0:
            raise ValueError("Expected with respect to and a variable")
        variable = atom(tk[end+3:end+4])
        return [tree for integrand in candidates(tk[body+1:end])
                for tree in candidates(tk[:start] + [["Integral", integrand, variable, low, high]] + tk[end+4:])]
    if "or" in tk:
        i = tk.index("or")
        return [["Or", left, right] for left in candidates(tk[:i]) for right in candidates(tk[i+1:])]
    if "equals" in tk:
        i = len(tk) - 1 - tk[::-1].index("equals")
        return [["Equals", l, r] for l in candidates(tk[:i]) for r in side(tk[i + 1:])]
    return side(tk)


def latex(n):
    if isinstance(n, list):
        op, *a = n
        if op == "Blank":
            return r"\square"
        if op == "Literal":
            return a[0]
        if op == "Negate":
            return "-" + latex(a[0])
        if op == "Group":
            return r"\left(%s\right)" % latex(a[0])
        if op == "Integral":
            return r"\int_{%s}^{%s} %s\,d%s" % tuple(latex(a[i]) for i in (2, 3, 0, 1))
        if op == "Evaluate":
            return r"\left[%s\right]_{%s}^{%s}" % tuple(map(latex, a))
        if op == "Row":
            return " & ".join(map(latex, a))
        if op == "Matrix":
            return r"\begin{bmatrix}" + r" \\ ".join(map(latex, a)) + r"\end{bmatrix}"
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
        if op == "Or":
            return r"%s\;\text{or}\;%s" % tuple(map(latex, a))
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
        if op == "Blank":
            return "blank"
        if op == "Literal":
            return a[0]
        if op == "Negate":
            return "minus " + s[0]
        if op == "Group":
            return f"open bracket {s[0]} close bracket"
        if op == "Integral":
            return f"integral from {s[2]} to {s[3]} of {s[0]}, with respect to {s[1]}"
        if op == "Evaluate":
            return f"{s[0]} evaluated from {s[1]} to {s[2]}"
        if op == "Row":
            return ", ".join(s)
        if op == "Matrix":
            return "Matrix. " + ". ".join(f"Row {i}: {row}" for i, row in enumerate(s, 1))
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
        if op == "Or":
            return f"{s[0]} or {s[1]}"
        if op == "Multiply":
            return f"{s[0]} {s[1]}"
    return str(n)


def row_candidates(entries):
    # Commas delimit full expressions. Without commas accept one atom per
    # entry, keeping a dictated sign with its value.
    if re.search(r",|\bcomma\b", entries, re.I):
        fields = re.split(r",|\bcomma\b", entries, flags=re.I)
    else:
        fields = re.findall(r"(?:(?:minus|negative|positive|plus)\s+)?\S+", entries, re.I)
    if not 1 <= len(fields) <= 6:
        raise ValueError("Use one to six entries")
    alternatives = [candidates(tokens(field)) for field in fields]
    return [["Row", *cells] for cells in combinations(*alternatives)]


def interpret(text):
    try:
        words = tokens(text)
        if len(words) > 160 or words.count("over") > 4:
            raise ValueError("Dictate a smaller expression")
        row = re.fullmatch(r"row entries\s+(.+)", text.strip(), re.I)
        cs = row_candidates(row[1]) if row else candidates(words)
    except (ValueError, IndexError):
        return {"error": "could not parse", "candidates": []}
    return {"candidates": [{"tree": c, "latex": latex(c), "say": say(c)} for c in cs]}