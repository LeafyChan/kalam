import asyncio, os, time
from functools import lru_cache
from threading import Lock
from pathlib import Path
import numpy as np
from fastapi import FastAPI, WebSocket, Body
from fastapi.staticfiles import StaticFiles
from speech_service.grammar import interpret
from speech_service.classroom import router as classroom
from speech_service.commands import interpret_any
from speech_service import stt_groq

ROOT = Path(__file__).resolve().parent.parent
small_model = ROOT / "models/whisper-small"
default_model = small_model if (small_model / "model.bin").is_file() else ROOT / "models/whisper-base.en"
MODEL = os.environ.get("KALAM_MODEL", str(default_model))
DEVICE = os.environ.get("DEVICE", "cuda")
COMPUTE = os.environ.get("COMPUTE", "float16")


@lru_cache(maxsize=1)
def load():
    from faster_whisper import WhisperModel
    def ready(device, compute):
        model = WhisperModel(MODEL, device=device, compute_type=compute, cpu_threads=8)
        # CUDA's runtime libraries may load only at the first encoder call.
        list(model.transcribe(np.zeros(16000, dtype=np.float32), language="en")[0])
        return model, f"{device}/{compute}"

    try:
        return ready(DEVICE, COMPUTE)
    except Exception as e:
        if DEVICE == "cpu" and COMPUTE == "int8":
            raise
        print("Speech device initialization failed, falling back to CPU int8:", e)
        return ready("cpu", "int8")


app = FastAPI()
app.include_router(classroom)
model_lock = Lock()


@app.post("/api/expression")
def expression(text: str = Body(embed=True, min_length=1, max_length=1200)):
    return interpret(text)


def asr(audio):
    if os.environ.get("KALAM_STT") == "groq":
        try:
            return stt_groq.transcribe(audio)
        except Exception as error:
            print("Groq speech failed, using local:", type(error).__name__, getattr(error, "code", ""))
    with model_lock:
        model, used = load()
    segs, _ = model.transcribe(audio, language="en", beam_size=1)
    return " ".join(s.text.strip() for s in segs), used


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
            try:
                heard, engine = await asyncio.to_thread(asr, audio)
            except Exception:
                await sock.send_json({"error": "Speech recognition is unavailable. Type a command or check the speech model."})
                continue
            t1 = time.perf_counter()
            interpret_audio = interpret_any if sock.query_params.get("editor") == "legacy" else interpret
            out = interpret_audio(heard)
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
