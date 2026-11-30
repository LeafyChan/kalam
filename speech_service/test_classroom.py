from io import BytesIO
from zipfile import ZipFile

from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from speech_service.question_documents import extract_questions
from speech_service.server import app


def test_docx_pdf_and_numbered_import():
    doc = BytesIO()
    with ZipFile(doc, "w") as archive:
        archive.writestr("word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                         '<w:body><w:p><w:r><w:t>1. First?</w:t></w:r></w:p><w:p><w:r><w:t>2. Second?</w:t></w:r></w:p></w:body></w:document>')
    assert extract_questions("quiz.docx", doc.getvalue()) == ["First?", "Second?"]
    pdf = PdfWriter()
    page = pdf.add_blank_page(300, 300)
    font = DictionaryObject({NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type1"),
                             NameObject("/BaseFont"): NameObject("/Helvetica")})
    page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})})
    stream = DecodedStreamObject()
    stream.set_data(b"BT /F1 12 Tf 12 270 Td (1. First?) Tj 0 -17 Td (2. Second?) Tj ET")
    page[NameObject("/Contents")] = stream
    out = BytesIO(); pdf.write(out)
    assert extract_questions("quiz.pdf", out.getvalue()) == ["First?", "Second?"]


def test_class_isolation_submission_and_concurrent_edits(tmp_path, monkeypatch):
    monkeypatch.setenv("KALAM_CLASSROOM_DB", str(tmp_path / "class.sqlite"))
    base = "/api/classroom"

    def account(name, role, code=""):
        client = TestClient(app)
        assert client.post(base + "/register", json=dict(name=name, username=name, role=role,
                           code=code, password="test-password")).status_code == 201
        return client, client.get(base + "/me").json()

    teacher, owner = account("teacher", "teacher")
    learner, who = account("learner", "student", owner["code"])
    other, second = account("second", "teacher")
    outsider, _ = account("outsider", "student", second["code"])
    data = {"title": "Exercise", "filename": "test.txt", "questions": ["Explain."]}
    assert learner.post(base + "/assessments", json=data).status_code == 403
    aid = teacher.post(base + "/assessments", json=data).json()["id"]
    url = f"{base}/assessments/{aid}"
    assert outsider.get(url).status_code == 404
    assert outsider.get(base + "/dashboard").json()["assessments"] == []
    assert learner.get(url).json()["revision"] == 0
    q = {"title": "Explain.", "lines": [], "history": [], "undo": [], "redo": []}
    work = {"version": 1, "book": 0, "page": 0, "question": 0, "lineId": None, "selection": None, "nextLine": 1,
            "books": [{"title": "Exercise", "pages": [{"title": "Exercise", "questions": [q]}]}]}
    body = {"work": work, "revision": 0}
    assert learner.put(url, json=body).json()["revision"] == 1
    assert learner.put(url, json=body).status_code == 409
    assert teacher.get(base + "/dashboard").json()["submissions"] == []
    body.update(revision=1, complete=True)
    assert learner.put(url, json=body).json()["revision"] == 2
    assert learner.put(url, json=body).json()["revision"] == 2
    review = f"{url}/submissions/{who['id']}"
    assert other.get(review).status_code == 404
    assert learner.get(review).status_code == 403
    assert other.put(review + "/grade", json={"grade": 100}).status_code == 404
    assert teacher.put(review + "/grade", json={"grade": 101}).status_code == 422
    assert teacher.put(review + "/grade", json={"grade": 0}).status_code == 200
    assert learner.get(url).json()["grade"] == 0
    assert learner.put(url, json={"work": work, "revision": 2}).status_code == 409
    learner.post(base + "/logout")
    assert learner.get(url).status_code == 401
    assert learner.post(base + "/login", json={"username": "learner", "password": "test-password"}).status_code == 200
    assert learner.get(url).json()["work"] == work
