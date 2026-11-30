from speech_service.commands import interpret_any


def cmd(text, i=0):
    return interpret_any(text)["candidates"][i]["command"]


def test_change_exponent_in_numerator():
    assert cmd("Change the exponent in the numerator to three.") == {
        "action": "replace", "target": {"loose": ["numerator", "exponent"]}, "value": 3}


def test_go_to_denominator():
    assert cmd("go to the denominator") == {"action": "select", "target": {"loose": ["denominator"]}}


def test_ordinal_term():
    assert cmd("delete the second term")["target"] == {"loose": ["term 2"]}


def test_change_selection():
    assert "target" not in cmd("change it to y")


def test_undo_and_where():
    assert cmd("Undo.") == {"action": "undo"}
    assert cmd("where am I") == {"action": "where_am_i"}


def test_ambiguous_value_gives_two_candidates():
    assert len(interpret_any("change the denominator to x plus one over two")["candidates"]) == 2


def test_dictation_falls_through():
    assert cmd("x squared over five")["action"] == "dictate_expression"


def test_refuses_to_solve():
    assert "refuse" in interpret_any("solve this equation")
    assert "refuse" in interpret_any("is this correct")