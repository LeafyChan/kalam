from speech_service.commands import interpret_any

WHOLE_EXPONENT = ["Power", "x", ["Multiply", 2, ["Log", "n"]]]
PRODUCT = ["Multiply", ["Power", "x", 2], ["Log", "n"]]


def trees(text):
    return [c["command"].get("tree") for c in interpret_any(text).get("candidates", [])]


def test_exact_heard_sentence_offers_both_readings():
    assert trees("X to the power 2 login") == [PRODUCT, WHOLE_EXPONENT]


def test_other_spellings_of_the_same_phrase():
    for text in ("x to the power 2 log n", "x to the power two log of n", "x^2(logn)", "x^2 log n"):
        assert trees(text) == [PRODUCT, WHOLE_EXPONENT], text


def test_two_readings_sound_different():
    labels = [c["label"] for c in interpret_any("x to the power 2 log n")["candidates"]]
    assert labels[0] != labels[1]
    assert "to the power quantity 2 log of n, end quantity" in labels[1]


def test_unambiguous_forms():
    assert trees("x squared log n") == [PRODUCT]
    assert trees("log n") == [["Log", "n"]]


def test_long_homophone_and_power_phrasings():
    expected = [["Power", "x", ["Log", "n"]]]
    for text in (
        "x to the power log n",
        "x to the power long n",
        "x to the power long in",
        "x to the power longn",
        "x to the power of long n",
        "x to the power long of n",
        "x to the power of the log of n",
        "x raised to the power long n",
        "x raised to log n",
        "x to power long n",
        "x to the power logarithm of n",
        "x to the power long and",
    ):
        assert trees(text) == expected, text
    assert trees("x to the power two long n") == [PRODUCT, WHOLE_EXPONENT]
    assert trees("x to the power minus long n") == [["Power", "x", ["Negate", ["Log", "n"]]]]
    assert trees("x to the power minus 2 long n") == [
        ["Multiply", ["Power", "x", ["Negate", 2]], ["Log", "n"]],
        ["Power", "x", ["Negate", ["Multiply", 2, ["Log", "n"]]]],
    ]


def test_log_scope_is_never_picked_silently():
    assert trees("log n plus 1") == [["Add", ["Log", "n"], 1], ["Log", ["Add", "n", 1]]]
    assert trees("log n squared") == [["Power", ["Log", "n"], 2], ["Log", ["Power", "n", 2]]]


def test_view_line_means_new_line():
    assert interpret_any("View line.")["candidates"][0]["command"] == {"action": "new_line"}
