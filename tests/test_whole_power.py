from speech_service.commands import interpret_any

SUM = ["Add", ["Power", "x", 2], ["Power", "y", 2]]


def trees(text):
    return [c["command"].get("tree") for c in interpret_any(text).get("candidates", [])]


def test_exact_heard_sentence():
    r = interpret_any("x squared plus y squared whole to the power of log n.")
    assert [c["command"]["tree"] for c in r["candidates"]] == [["Power", SUM, ["Log", "n"]]]
    assert r["candidates"][0]["label"].startswith("quantity x squared plus y squared, end quantity,")


def test_whole_squared():
    assert trees("x squared plus y squared whole square") == [["Power", SUM, 2]]


def test_terms_after_exponent_are_asked_about():
    assert len(trees("x plus 1 whole to the power n plus 2")) == 2


def test_whole_over_still_works():
    assert trees("x plus 1 whole over 2") == [["Divide", ["Add", "x", 1], 2]]


def test_exact_sentence_with_two_wholes():
    heard = "x squared plus y squared whole to the power log n, whole divided by 2x squared."
    assert trees(heard) == [["Divide", ["Power", SUM, ["Log", "n"]], ["Multiply", 2, ["Power", "x", 2]]]]


def test_whole_squared_then_whole_over():
    assert trees("x squared plus y squared whole squared whole over 2") == [["Divide", ["Power", SUM, 2], 2]]


def test_without_second_whole_both_readings_are_offered():
    assert trees("x plus 1 whole to the power n over 2") == [
        ["Divide", ["Power", ["Add", "x", 1], "n"], 2],
        ["Power", ["Add", "x", 1], ["Divide", "n", 2]]]
