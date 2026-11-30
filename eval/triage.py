import sys
from speech_service.commands import interpret_any


def load(paths):
    for path in paths:
        for line in open(path, encoding="utf-8"):
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            phrase, _, expected = line.partition(" => ")
            yield phrase.strip(), expected.strip()


def run(phrase):
    r = interpret_any(phrase)
    if r.get("refuse"):
        return "refused"
    if r.get("error") or not r.get("candidates"):
        return None
    outs = [c.get("label") or str(c["command"]) for c in r["candidates"]]
    return " || ".join(outs)


def main():
    args = sys.argv[1:]
    show = "--show" in args
    paths = [a for a in args if not a.startswith("--")] or ["eval/phrases.txt"]
    ok = wrong = failed = checked = 0
    for phrase, expected in load(paths):
        got = run(phrase)
        if show:
            print(f"{phrase} => {got if got is not None else 'FAIL'}")
            continue
        if got is None:
            failed += 1
            print(f"FAIL   {phrase}")
        elif expected and got != expected:
            wrong += 1
            print(f"WRONG  {phrase}\n         expected: {expected}\n         got:      {got}")
        else:
            ok += 1
            checked += bool(expected)
    if not show:
        print(f"\n{ok} ok ({checked} checked against expected), {wrong} wrong, {failed} failed")


main()