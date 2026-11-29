import asyncio, os, time
from pathlib import Path
import numpy as np
from fastapi import FastAPI, WebSocket
from fastapi.staticfiles import StaticFiles
from faster_whisper import WhisperModel
from speech_service.commands import interpret_any
from speech_service import stt_groq

ROOT = Path(__file__).resolve().parent.parent
MODEL = os.environ.get("KALAM_MODEL", str(ROOT / "models/whisper-small"))
DEVICE = os.environ.get("DEVICE", "cuda")
COMPUTE = os.environ.get("COMPUTE", "float16")


def load():
    def start(device, compute, **kw):
        m = WhisperModel(MODEL, device=device, compute_type=compute, **kw)
        list(m.transcribe(np.zeros(16000, dtype=np.float32), language="en")[0])  # warm-up
        return m, f"{device}/{compute}"

    try:
        return start(DEVICE, COMPUTE)
    except Exception as e:
        print("Model start failed, falling back to CPU int8:", e)
    return start("cpu", "int8", cpu_threads=8)


model, used = load()
print("Model ready on", used)
app = FastAPI()


def asr(audio):
    """Returns (text, engine used)."""
    engine = used
    if os.environ.get("KALAM_STT") == "groq":
        try:
            return stt_groq.transcribe(audio)
        except Exception as e:  # offline, rate limit, missing or bad key
            print("Groq speech failed, using local:", type(e).__name__, getattr(e, "code", ""))
            engine = used + ", Groq failed"
    segs, _ = model.transcribe(audio, language="en", beam_size=1)
    return " ".join(s.text.strip() for s in segs), engine


@app.websocket("/ws")
async def ws(sock: WebSocket):
    await sock.accept()
    buf = []
    while True:
        msg = await sock.receive()
        if msg["type"] == "websocket.disconnect":
            break
        text = msg.get("text") or ""
        if msg.get("bytes"):
            buf.append(np.frombuffer(msg["bytes"], dtype=np.float32))
        elif text == "end":
            audio = np.concatenate(buf) if buf else np.zeros(0, np.float32)
            buf = []
            if len(audio) < 4800:  # under 0.3 s
                await sock.send_json({"error": "too short"})
                continue
            t0 = time.perf_counter()
            heard, engine = await asyncio.to_thread(asr, audio)
            t1 = time.perf_counter()
            out = interpret_any(heard)
            t2 = time.perf_counter()
            out.update(transcript=heard, device=engine,
                       ms={"asr": round((t1 - t0) * 1000), "parse": round((t2 - t1) * 1000)})
            await sock.send_json(out)
        elif text.startswith("say:"):  # typed input, for testing without the microphone
            heard = text[4:]
            out = interpret_any(heard)
            out.update(transcript=heard, device="typed", ms={"asr": 0, "parse": 0})
            await sock.send_json(out)


app.mount("/", StaticFiles(directory=ROOT / "web", html=True), name="web")