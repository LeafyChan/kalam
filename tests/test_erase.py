import pytest
from speech_service.commands import interpret_any


def command(text):
    return interpret_any(text)["candidates"][0]["command"]


@pytest.mark.parametrize("text", ["Delete all.", "erase all", "clear everything", "delete all lines",
                                  "erase the whole notebook"])
def test_erase_all(text):
    assert command(text) == {"action": "erase_all"}


@pytest.mark.parametrize("text", ["Erase.", "erase it", "delete", "backspace", "Back space.", "clear"])
def test_erase_selection(text):
    assert command(text) == {"action": "delete"}


def test_erase_line_still_works():
    assert command("erase line two") == {"action": "erase_line", "index": 2}
