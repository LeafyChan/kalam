import re
from io import BytesIO
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

from pypdf import PdfReader


def extract_questions(filename: str, data: bytes) -> list[str]:
    extension = Path(filename).suffix.lower()
    if extension == ".txt":
        text = data.decode("utf-8-sig")
    elif extension == ".docx":
        with ZipFile(BytesIO(data)) as archive:
            entry = archive.getinfo("word/document.xml")
            if entry.file_size > 8_000_000:
                raise ValueError("The Word document is too large.")
            root = ElementTree.fromstring(archive.read(entry))
        ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
        text = "\n".join("".join(node.text or "" for node in p.findall(".//w:t", ns))
                         for p in root.findall(".//w:p", ns))
    elif extension == ".pdf":
        pdf = PdfReader(BytesIO(data))
        if pdf.is_encrypted or len(pdf.pages) > 80:
            raise ValueError("Use an unlocked PDF of up to 80 pages.")
        text = "\n".join(page.extract_text() or "" for page in pdf.pages)
    else:
        raise ValueError("Choose a TXT, DOCX, or PDF document.")
    if not text.strip():
        raise ValueError("No readable text was found. Use a text-based document or enter the questions in the preview.")
    text = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    marker = re.compile(r"(?im)^\s*(?:(?:question\s+|q\.?\s*)\d+\s*[.):\-]?|\d+[.)])\s+")
    starts = list(marker.finditer(text))
    if starts:
        questions = [text[m.end():starts[i + 1].start() if i + 1 < len(starts) else None].strip()
                     for i, m in enumerate(starts)]
        # Preserve any instructions above Q1 for teacher review.
        if preamble := text[:starts[0].start()].strip():
            questions[0] = preamble + "\n" + questions[0]
    else:
        questions = re.split(r"\n[ \t]*\n+", text)
    return [q.strip() for q in questions if q.strip()]
