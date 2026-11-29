import asyncio, os, time
from pathlib import Path
import numpy as np
from fastapi import FastAPI, WebSocket
from fastapi.staticfiles import StaticFiles
from faster_whisper import WhisperModel
from speech_service.grammar import interpret

ROOT = Path(__file__).resolve().parent.parent
MODEL = os.environ.get("KALAM_MODEL", str(ROOT / "models/whisper-small"))
DEVICE = os.environ.get("DEVICE", "cuda")
COMPUTE = os.environ.get("COMPUTE", "float16")


def load():
    try:
        m, used = WhisperModel(MODEL, device=DEVICE, compute_type=COMPUTE), f"{DEVICE}/{COMPUTE}"
    except Exception as e:
        print("GPU load failed, falling back to CPU int8:", e)
        m, used = WhisperModel(MODEL, device="cpu", compute_type="int8", cpu_threads=8), "cpu/int8"
    list(m.transcribe(np.zeros(16000, dtype=np.float32), language="en")[0])  # warm-up
    return m, used


model, used = load()
print("Model ready on", used)
app = FastAPI()


def asr(audio):
    segs, _ = model.transcribe(audio, language="en", beam_size=1)
    return " ".join(s.text.strip() for s in segs)


@app.websocket("/ws")
async def ws(sock: WebSocket):
    await sock.accept()
    buf = []
    while True:
        msg = await sock.receive()
        if msg["type"] == "websocket.disconnect":
            break
        if msg.get("bytes"):
            buf.append(np.frombuffer(msg["bytes"], dtype=np.float32))
        elif msg.get("text") == "end":
            audio = np.concatenate(buf) if buf else np.zeros(0, np.float32)
            buf = []
            if len(audio) < 4800:
                await sock.send_json({"error": "too short"})
                continue
            t0 = time.perf_counter()
            text = await asyncio.to_thread(asr, audio)
            t1 = time.perf_counter()
            out = interpret(text)
            t2 = time.perf_counter()
            out.update(transcript=text, device=used,
                       ms={"asr": round((t1 - t0) * 1000), "parse": round((t2 - t1) * 1000)})
            await sock.send_json(out)


app.mount("/", StaticFiles(directory=ROOT / "web", html=True), name="web")