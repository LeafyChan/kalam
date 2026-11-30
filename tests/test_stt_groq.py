import io, json, wave
import numpy as np
from speech_service import stt_groq


def test_wav_is_16k_mono_and_clipped():
    with wave.open(io.BytesIO(stt_groq.to_wav(np.array([0, 2.0, -2.0], np.float32)))) as w:
        assert (w.getframerate(), w.getnchannels(), w.getnframes()) == (16000, 1, 3)
        assert np.frombuffer(w.readframes(3), "<i2").tolist() == [0, 32767, -32767]


def test_request_and_reply(monkeypatch):
    seen = {}

    def fake(req, timeout):
        seen["req"] = req
        return io.BytesIO(json.dumps({"text": " x squared "}).encode())

    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    monkeypatch.setattr(stt_groq.urllib.request, "urlopen", fake)
    assert stt_groq.transcribe(np.zeros(8000, np.float32)) == ("x squared", "groq/whisper-large-v3")
    req = seen["req"]
    assert req.full_url == stt_groq.URL
    assert req.get_header("Authorization") == "Bearer test-key"
    for part in (b'name="model"', b'name="language"', b'filename="speech.wav"', b"RIFF"):
        assert part in req.data
