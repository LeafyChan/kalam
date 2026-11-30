import re
from speech_service.grammar import candidates, interpret, say, tokens
from speech_service.llm import with_fallback
interpret = with_fallback(interpret, tokens)

NUM = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6}
ORD = {"first": 1, "second": 2, "third": 3, "fourth": 4, "fifth": 5, "sixth": 6}
PARTS = {
    "numerator": "numerator", "top": "numerator",
    "denominator": "denominator", "bottom": "denominator",
    "base": "base", "exponent": "exponent", "power": "exponent",
    "radicand": "radicand", "argument": "argument", "left": "left", "right": "right",
}
SKIP = {"the", "of", "in", "side", "hand", "part", "my", "a"}
SELF = {"it", "this", "that", "selection", "selected"}
REFUSAL = ("I cannot solve, simplify or check in independent mode. "
           "You write the working. I only edit and read it back.")
REFUSE = re.compile(
    r"(?:please )?(?:solve|simplify|factori[sz]e|integrate|differentiate|evaluate|expand|hint|check|"
    r"is this|what is the (?:answer|solution)|give me|help me)\b.*")


def one(cmd, label=""):
    return {"candidates": [{"command": cmd, "label": label}]}


def parse_target(words):
    """'exponent in the numerator' -> ['numerator', 'exponent'] (outermost first)."""
    segs, i = [], 0
    while i < len(words):
        w = words[i]
        nxt = words[i + 1] if i + 1 < len(words) else ""
        if w in SKIP:
            i += 1
        elif w in PARTS:
            segs.append(PARTS[w]); i += 1
        elif w in ("term", "factor") and (nxt in NUM or nxt.isdigit()):
            segs.append(f"{w} {NUM.get(nxt) or int(nxt)}"); i += 2
        elif w in ORD and nxt in ("term", "factor"):
            segs.append(f"{nxt} {ORD[w]}"); i += 2
        else:
            return None
    return segs[::-1] or None


def parse_value(text):
    try:
        return candidates(tokens(text))
    except (ValueError, IndexError):
        return None

LINE_NUM = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten".split())}


def line_no(w):
    n = LINE_NUM.get(w) or (int(w) if w.isdigit() else None)
    return n if n and n > 0 else None

def parse_command(t):
    """Return None if t is not a command, else a result dict."""
    if re.fullmatch(r"(?:erase|delete|remove|clear) (?:all(?: (?:the )?lines| of it)?|everything|"
                    r"(?:the )?(?:whole )?(?:notebook|page))", t):
        return one({"action": "erase_all"})
    if t in ("backspace", "back space", "clear", "clear it", "clear this"):
        return one({"action": "delete"})
    m = re.fullmatch(r"(?:erase|delete|remove|clear) (?:the )?(?:this |current )?line(?: (\w+))?", t)
    if m:
        cmd = {"action": "erase_line"}
        if m.group(1):
            n = line_no(m.group(1))
            if n is None:
                return {"error": "I did not understand which line."}
            cmd["index"] = n
        return one(cmd)
    if t in ("new line", "add line", "add a line", "add a new line", "start a new line"):
        return one({"action": "new_line"})
    if re.fullmatch(r"(?:go |move )?(?:to )?(?:the )?next line", t):
        return one({"action": "next_line"})
    if re.fullmatch(r"(?:go |move )?(?:to |back to )?(?:the )?previous line|go back a line", t):
        return one({"action": "previous_line"})
    m = re.fullmatch(r"(?:go to|jump to|select|open) line (\w+)", t)
    if m:
        n = line_no(m.group(1))
        if n is None:
            return {"error": "I did not understand which line."}
        return one({"action": "go_to_line", "index": n})
    if re.fullmatch(r"read (?:everything|all|all lines|all of it|the page|my notes|the notebook)(?: back)?", t):
        return one({"action": "read_all"})
    m = re.fullmatch(r"read (?:out )?line (\w+)", t)
    if m:
        n = line_no(m.group(1))
        if n is None:
            return {"error": "I did not understand which line."}
        return one({"action": "read_line", "index": n})
    simple = {"undo": "undo", "undo that": "undo", "undo it": "undo",
              "redo": "redo", "redo that": "redo",
              "where am i": "where_am_i", "where am i now": "where_am_i"}
    if t in simple:
        return one({"action": simple[t]})
    if re.fullmatch(r"read(?: it| this| the line| line| everything)?(?: back)?", t):
        return one({"action": "read", "detail": "overview"})
    if re.fullmatch(r"read(?: it| this)? in detail|read detail|read selection|read the selection", t):
        return one({"action": "read", "detail": "detail"})
    if t in ("yes", "confirm", "yes confirm", "yes delete it", "do it"):
        return one({"action": "confirm"})
    if t in ("no", "cancel", "never mind"):
        return one({"action": "cancel"})
    m = re.fullmatch(r"(?:option|choice) (one|two|three|four)|(?:the )?(first|second|third|fourth) (?:option|one)", t)
    if m:
        w = m.group(1) or m.group(2)
        idx = {"one": 0, "first": 0, "two": 1, "second": 1, "three": 2, "third": 2, "four": 3, "fourth": 3}[w]
        return one({"action": "choose", "index": idx})

    if re.fullmatch(r"(?:go |move )?(?:to )?(?:the )?next(?: term| part| one)?", t):
        return one({"action": "move", "direction": "next"})
    if re.fullmatch(r"(?:go |move )?(?:to )?(?:the )?previous(?: term| part| one)?", t) or t == "go back":
        return one({"action": "move", "direction": "previous"})
    if re.fullmatch(r"(?:go |move )?(?:into|inside)(?: it| this)?", t):
        return one({"action": "move", "direction": "into"})
    if re.fullmatch(r"(?:go |move )?(?:up|out)(?: one level)?", t):
        return one({"action": "move", "direction": "up"})

    m = re.fullmatch(r"(?:go to|select|jump to) (.+)", t)
    if m:
        segs = parse_target(m.group(1).split())
        if not segs:
            return {"error": "I did not understand which part."}
        return one({"action": "select", "target": {"loose": segs}})

    m = re.fullmatch(r"(?:change|replace|set) (.+?) (?:to|with|into) (.+)", t)
    if m:
        words = m.group(1).split()
        target = None
        if not set(words) <= SELF | {"the"}:
            segs = parse_target(words)
            if not segs:
                return {"error": "I did not understand which part."}
            target = {"loose": segs}
        cs = parse_value(m.group(2))
        if not cs:
            return {"error": "I did not understand the new value."}
        out = []
        for c in cs:
            cmd = {"action": "replace", "value": c}
            if target:
                cmd["target"] = target
            out.append({"command": cmd, "label": say(c)})
        return {"candidates": out}

    m = re.fullmatch(r"(?:delete|remove|erase)(?: (.+))?", t)
    if m:
        phrase = m.group(1)
        if not phrase or set(phrase.split()) <= SELF | {"the"}:
            return one({"action": "delete"})
        segs = parse_target(phrase.split())
        if not segs:
            return {"error": "I did not understand which part."}
        return one({"action": "delete", "target": {"loose": segs}})

    m = re.fullmatch(r"(?:insert|add) (.+)", t)
    if m:
        cs = parse_value(m.group(1))
        if not cs:
            return {"error": "I did not understand what to insert."}
        return {"candidates": [{"command": {"action": "insert", "value": c}, "label": say(c)} for c in cs]}
    return None


def interpret_any(text):
    t = " ".join(re.sub(r"[^a-z0-9 ]", " ", text.lower()).split())
    if not t:
        return {"error": "empty"}
    if re.fullmatch(r"(?:view|knew|nu) line", t):  # heard for "new line"
        t = "new line"
    if REFUSE.match(t):
        return {"refuse": REFUSAL}
    r = parse_command(t)
    if r is not None:
        return r
    spoken = text.lower()
    # The line editor treats a short parenthesized log after a numeral as
    # dictation, offering the same readings as the equivalent spoken phrase.
    spoken = re.sub(r"(?<=\d)\(\s*(log\s*(?:of\s+)?[a-z])\s*\)", r" \1 ", spoken)
    d = interpret(spoken)
    if not d["candidates"]:
        return {"error": "could not parse"}
    return {"candidates": [
        {"command": {"action": "dictate_expression", "tree": c["tree"]}, "label": c["say"]}
        for c in d["candidates"]]}
