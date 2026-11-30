"""Optional cloud speech-to-text through Groq. On only when KALAM_STT=groq.

Sends the recorded audio off this computer. Standard library only.
"""
import io, json, os, urllib.request, uuid, wave
import numpy as np

URL = "https://api.groq.com/openai/v1/audio/transcriptions"
# Spelling hint. Deliberately not a copy of any phrase being tested.
PROMPT = (
    "Mathematical dictation and notebook editing commands. "
    "Variables: x, y, z, n, m, i, j, a, b, c, e, t. "
    "Greek symbols: alpha, beta, gamma, delta, theta, "
    "lambda, mu, nu, pi, rho, sigma, tau, phi, chi, psi, omega. "
    "Greek letters pi and phi are distinct mathematical symbols. "
    "Mathematical vocabulary: numerator, denominator, fraction, "
    "squared, cubed, exponent, power, integral, derivative, "
    "summation, infinity, logarithm, sine, cosine, tangent, "
    "matrix, subscript, brackets, equals, divided by, multiplied by. "
    "Editing vocabulary: whole, whole expression, whole line, "
    "select, replace, undo, redo, read, next line, previous line."
)


def to_wav(audio, rate=16000):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
    return buf.getvalue()


def build_request(audio, key):
    model = os.environ.get("KALAM_STT_MODEL", "whisper-large-v3")
    fields = {"model": model, "language": "en", "prompt": PROMPT,
              "temperature": "0", "response_format": "json"}
    mark = uuid.uuid4().hex
    body = b""
    for name, value in fields.items():
        body += (f'--{mark}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n').encode()
    body += (f'--{mark}\r\nContent-Disposition: form-data; name="file"; filename="speech.wav"\r\n'
             "Content-Type: audio/wav\r\n\r\n").encode()
    body += to_wav(audio) + f"\r\n--{mark}--\r\n".encode()
    headers = {"Authorization": "Bearer " + key, "User-Agent": "kalam/0.1",
               "Content-Type": "multipart/form-data; boundary=" + mark}
    return urllib.request.Request(URL, body, headers), model


def transcribe(audio):
    """Returns (text, engine name). Raises on any failure so the caller can use local speech."""
    req, model = build_request(audio, os.environ["GROQ_API_KEY"])
    with urllib.request.urlopen(req, timeout=float(os.environ.get("KALAM_STT_TIMEOUT", "8"))) as r:
        return json.load(r)["text"].strip(), "groq/" + model
