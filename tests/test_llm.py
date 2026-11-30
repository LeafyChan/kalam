import json
import pytest
from speech_service.grammar import tokens
from speech_service.llm import with_fallback, say, latex

FAIL = {"error": "could not parse", "candidates": []}


@pytest.fixture(autouse=True)
def enabled(monkeypatch):
    monkeypatch.setenv("KALAM_LLM", "groq")


def run(text, *trees):
    f = with_fallback(lambda _: dict(FAIL), tokens, ask=lambda _: json.dumps({"readings": list(trees)}))
    return [c["tree"] for c in f(text)["candidates"]]


def test_accepts_faithful_grouping():
    t = ["Power", ["Add", "x", 1], 2]
    assert run("the quantity x plus one all squared", t) == [t]


def test_rejects_solving():
    assert run("two plus two", 4) == []
    assert run("x plus x", ["Multiply", 2, "x"]) == []


def test_rejects_correcting_the_student():
    assert run("two plus two equals five", ["Equals", ["Add", 2, 2], 4]) == []


def test_rejects_reordering_and_changed_operator():
    assert run("a over b", ["Divide", "b", "a"]) == []
    assert run("a minus b", ["Add", "a", "b"]) == []


def test_rejects_malformed():
    assert run("x", ["Solve", "x"], ["Add", "x"], None, {"a": 1}, [["x"]]) == []


def test_symbols_and_compound_numbers():
    t = ["Equals", ["Add", "x", 25], 30]
    assert run("x + twenty five = 30", t) == [t]


def test_keeps_all_valid_readings():
    a = ["Divide", ["Add", "x", 1], 2]
    b = ["Add", "x", ["Divide", 1, 2]]
    assert run("x plus 1 by 2 over", a) == []  # extra 'over' position does not match
    assert run("x plus 1 over 2", a, b) == [a, b]


def test_disabled_or_grammar_success_never_calls_model(monkeypatch):
    def boom(_):
        raise AssertionError("model called")
    ok = {"candidates": [{"tree": "x"}]}
    assert with_fallback(lambda _: ok, tokens, ask=boom)("x") == ok
    monkeypatch.delenv("KALAM_LLM")
    assert with_fallback(lambda _: FAIL, tokens, ask=boom)("x") == FAIL


def test_network_error_falls_back():
    def down(_):
        raise OSError("offline")
    assert with_fallback(lambda _: FAIL, tokens, ask=down)("x plus y") == FAIL


def test_grouping_is_audible_and_visible():
    a, b = ["Power", ["Add", "x", 1], 2], ["Add", "x", ["Power", 1, 2]]
    assert say(a) != say(b)
    assert "\\left(" in latex(a)


def test_unsupported_word_is_never_dropped():
    for text, tree in [("sin x", "x"), ("integral of x", "x"), ("solve x equals two", ["Equals", "x", 2])]:
        f = with_fallback(lambda _: dict(FAIL), tokens, ask=lambda _: json.dumps({"readings": [tree]}))
        assert f(text) == FAIL


def test_power_must_be_spoken():
    assert run("x two", ["Power", "x", 2]) == []
    assert run("x squared", ["Multiply", "x", 2]) == []
    assert run("x to the power two", ["Power", "x", 2]) == [["Power", "x", 2]]


def test_by_and_times():
    assert run("a by b", ["Divide", "a", "b"]) == [["Divide", "a", "b"]]
    assert run("a multiplied by b", ["Multiply", "a", "b"]) == [["Multiply", "a", "b"]]
    assert run("a times b", ["Add", "a", "b"]) == []


def test_explain_question_uses_gemini_and_cleans_output(monkeypatch):
    import io
    from fastapi import HTTPException
    from speech_service import llm
    from speech_service.server import ExplainRequest, explain

    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    with pytest.raises(HTTPException) as exc:
        explain(ExplainRequest(question="Solve x^2 - 5x + 6 = 0"))
    assert exc.value.status_code == 503

    seen = {}
    def fake_urlopen(req, timeout):
        seen["url"] = req.full_url
        seen["auth"] = req.get_header("Authorization")
        seen["body"] = json.loads(req.data.decode("utf-8"))
        reply = {"choices": [{"message": {"content": "<think>internal</think>This question asks you to find **values of x** that make the expression equal zero."}}]}
        return io.BytesIO(json.dumps(reply).encode("utf-8"))

    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")
    monkeypatch.setattr(llm.urllib.request, "urlopen", fake_urlopen)

    res = explain(ExplainRequest(question="Solve x^2 - 5x + 6 = 0", request="explain the question", mode="assessment"))
    assert res["explanation"] == "This question asks you to find values of x that make the expression equal zero."
    assert seen["url"] == llm.PROVIDERS["gemini"][0]
    assert seen["auth"] == "Bearer test-gemini-key"
    assert seen["body"]["model"] == "gemini-2.5-flash"
    assert seen["body"]["reasoning_effort"] == "none"


def test_load_env_does_not_override_existing(monkeypatch, tmp_path):
    from speech_service.llm import load_env
    env_file = tmp_path / ".env"
    env_file.write_text("# comment\nGEMINI_API_KEY='from-file'\nGEMINI_MODEL=gemini-2.5-flash-lite\n", encoding="utf-8")
    monkeypatch.setenv("GEMINI_API_KEY", "from-env")
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    load_env(env_file)
    assert llm_env("GEMINI_API_KEY") == "from-env"
    assert llm_env("GEMINI_MODEL") == "gemini-2.5-flash-lite"


def llm_env(name):
    import os
    return os.environ.get(name)
