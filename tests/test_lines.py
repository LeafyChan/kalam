from speech_service.commands import interpret_any


def cmd(text, i=0):
    return interpret_any(text)["candidates"][i]["command"]


def test_new_and_move_lines():
    assert cmd("New line.") == {"action": "new_line"}
    assert cmd("next line") == {"action": "next_line"}
    assert cmd("go to the previous line") == {"action": "previous_line"}


def test_go_to_line():
    assert cmd("go to line three") == {"action": "go_to_line", "index": 3}


def test_erase_line():
    assert cmd("erase line") == {"action": "erase_line"}
    assert cmd("delete line two") == {"action": "erase_line", "index": 2}


def test_read():
    assert cmd("read everything") == {"action": "read_all"}
    assert cmd("read line two") == {"action": "read_line", "index": 2}


def test_dictation_still_works():
    assert cmd("x squared over five")["action"] == "dictate_expression"