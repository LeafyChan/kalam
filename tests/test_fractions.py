from speech_service.grammar import interpret


def ltx(s):
    return [c["latex"] for c in interpret(s)["candidates"]]


def test_whole_scope_word():
    assert ltx("x squared plus 1 whole divided by 2") == ["\\frac{{x}^{2} + 1}{2}"]


def test_tail_after_denominator_is_ambiguous():
    assert ltx("x squared plus 1 whole divided by 2 plus 3 plus 7 y") == [
        "\\frac{{x}^{2} + 1}{2} + 3 + 7\\,y",
        "\\frac{{x}^{2} + 1}{2 + 3 + 7\\,y}",
    ]


def test_end_fraction_removes_the_ambiguity():
    assert ltx("x squared plus 1 whole over 2 end fraction plus 3") == ["\\frac{{x}^{2} + 1}{2} + 3"]


def test_original_ambiguity_still_works():
    assert ltx("x plus one over two") == ["\\frac{x + 1}{2}", "x + \\frac{1}{2}"]