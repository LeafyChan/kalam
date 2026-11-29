import os, sys, time, csv, unicodedata
from pathlib import Path
from faster_whisper import WhisperModel

model_dir, lang, n = sys.argv[1], sys.argv[2], int(sys.argv[3])
root = Path.home() / "kalam/eval/fleurs/data" / ("hi_in" if lang == "hi" else "en_us")
FILE_COL, TEXT_COL = 1, 3  # id, filename, raw text, normalized text, ...

device = os.environ.get("DEVICE", "cuda")
compute = os.environ.get("COMPUTE", "float16")
threads = int(os.environ.get("THREADS", "4"))

def norm(s):
    s = s.lower()
    s = "".join(c if unicodedata.category(c)[0] in "LMN" else " " for c in s)
    return s.split()

def wer(ref, hyp):
    d = list(range(len(hyp) + 1))
    for i, r in enumerate(ref, 1):
        prev, d[0] = d[0], i
        for j, h in enumerate(hyp, 1):
            cur = min(d[j] + 1, d[j - 1] + 1, prev + (r != h))
            prev, d[j] = d[j], cur
    return d[len(hyp)], len(ref)

t0 = time.time()
model = WhisperModel(model_dir, device=device, compute_type=compute, cpu_threads=threads)
print(f"[{lang}] loaded on {device}/{compute} in {time.time() - t0:.1f}s", flush=True)

rows = list(csv.reader(open(root / "test.tsv", encoding="utf-8"), delimiter="\t"))[:n]
# warm-up so the first clip's time isn't skewed by GPU start-up
model.transcribe(str(root / "audio" / "test" / rows[0][FILE_COL]), language=lang)

errs = words = 0
t_total = 0.0
for k, row in enumerate(rows, 1):
    wav = root / "audio" / "test" / row[FILE_COL]
    t0 = time.time()
    segs, _ = model.transcribe(str(wav), language=lang)
    hyp = " ".join(s.text for s in segs)
    t_total += time.time() - t0
    e, w = wer(norm(row[TEXT_COL]), norm(hyp))
    errs += e
    words += w
    if k % 5 == 0:
        print(f"[{lang}] {k}/{len(rows)} done", flush=True)

print(f"{lang}: {len(rows)} clips, WER {errs / max(words, 1):.3f}, "
      f"{t_total / len(rows):.2f}s per clip ({device}/{compute})", flush=True)