import re, urllib.request
from pathlib import Path

VERSION = "0.16.11"
BASE = f"https://cdn.jsdelivr.net/npm/katex@{VERSION}/dist/"
DEST = Path(__file__).resolve().parent.parent / "web/vendor/katex"


def get(path):
    target = DEST / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(urllib.request.urlopen(BASE + path, timeout=60).read())
    print("got", path)


for f in ("katex.min.js", "katex.min.css"):
    get(f)
css = (DEST / "katex.min.css").read_text()
for f in sorted(set(re.findall(r"url\((fonts/[^)]+\.woff2)\)", css))):
    get(f)