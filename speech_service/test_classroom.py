from io import BytesIO
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import subprocess
import threading
import time
from uuid import uuid4
from zipfile import ZipFile

import psycopg
from psycopg import sql
from psycopg.conninfo import make_conninfo
import pytest
import uvicorn
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from speech_service.question_documents import extract_questions
from speech_service.database import connect, database_url, initialize
from speech_service.server import app
from scripts.manage_classroom import import_sqlite, seed


@pytest.fixture
def classroom_db(monkeypatch):
    url = database_url()
    schema = sql.Identifier("kalam_test_" + uuid4().hex)
    with psycopg.connect(url, autocommit=True) as admin:
        admin.execute(sql.SQL("CREATE SCHEMA {}").format(schema))
        try:
            monkeypatch.setenv("KALAM_DATABASE_URL", make_conninfo(url, options="-c search_path=" + schema.as_string()))
            with connect() as db:
                initialize(db)
            yield
        finally:
            admin.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(schema))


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


def test_class_isolation_submission_and_concurrent_edits(classroom_db):
    base = "/api/classroom"

    def account(name, role, code=""):
        client = TestClient(app)
        assert client.post(base + "/register", json=dict(name=name, username=name, role=role,
                           code=code, password="test-password")).status_code == 201
        return client, client.get(base + "/me").json()

    teacher, _ = account("teacher", "teacher")
    room, = teacher.get(base + "/dashboard").json()["rooms"]
    extra = teacher.post(base + "/rooms", json={"name": "Workshop"}).json()
    other, _ = account("second", "teacher")
    second, = other.get(base + "/dashboard").json()["rooms"]
    assert len({r["join_code"] for r in (room, extra, second)}) == 3
    learner, who = account("learner", "student")
    assert learner.get(base + "/dashboard").json()["rooms"] == []
    join = base + "/rooms/join"
    assert learner.post(join, json={"code": "invalid"}).status_code == 422
    assert learner.post(join, json={"code": room["join_code"].lower()}).json()["added"]
    assert not learner.post(join, json={"code": room["join_code"]}).json()["added"]
    outsider, _ = account("outsider", "student", second["join_code"])
    members = f"{base}/rooms/{extra['id']}/students"
    assert other.post(members, json={"username": "learner"}).status_code == 404
    assert learner.post(members, json={"username": "outsider"}).status_code == 403
    for username in ("second", "missing"):
        assert teacher.post(members, json={"username": username}).status_code == 404
    assert teacher.post(members, json={"username": "LEARNER"}).json()["added"]
    assert not teacher.post(members, json={"username": "learner"}).json()["added"]
    assert other.post(f"{base}/rooms/{second['id']}/students", json={"username": "learner"}).json()["added"]
    assert [r["id"] for r in learner.get(base + "/dashboard").json()["rooms"]] == [room["id"], extra["id"], second["id"]]
    assert len(teacher.get(base + "/dashboard").json()["roster"]) == 2
    data = {"classroom_id": room["id"], "title": "Exercise", "filename": "test.txt", "questions": ["Explain."]}
    assert other.post(base + "/assessments", json=data).status_code == 404
    assert learner.post(base + "/assessments", json=data).status_code == 403
    aid = teacher.post(base + "/assessments", json=data).json()["id"]
    url = f"{base}/assessments/{aid}"
    assert outsider.get(url).status_code == 404
    assert outsider.get(base + "/dashboard").json()["assessments"] == []
    assert learner.get(url).json()["revision"] == 0
    pdf = BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(300, 300)
    writer.write(pdf)
    attachment = url + "/pdf"
    assert learner.put(attachment, params={"filename": "fake.pdf"}, content=b"not a PDF").status_code == 422
    assert outsider.put(attachment, params={"filename": "work.pdf"}, content=pdf.getvalue()).status_code == 404
    assert learner.put(attachment, params={"filename": "draft.pdf"}, content=pdf.getvalue()).status_code == 200
    assert learner.delete(attachment).json()["pdf_name"] is None
    assert learner.put(attachment, params={"filename": "final.pdf"}, content=pdf.getvalue()).status_code == 200
    review = f"{url}/submissions/{who['id']}"
    assert teacher.get(review + "/pdf").status_code == 404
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
    assert learner.delete(attachment).status_code == 409
    assert learner.put(attachment, params={"filename": "changed.pdf"}, content=pdf.getvalue()).status_code == 409
    download = teacher.get(review + "/pdf")
    assert download.content == pdf.getvalue()
    assert download.headers["content-type"] == "application/pdf"
    assert download.headers["content-disposition"].startswith("attachment;")
    assert "final.pdf" in download.headers["content-disposition"]
    inline_view = teacher.get(review + "/pdf", params={"inline": "1"})
    assert inline_view.content == pdf.getvalue()
    assert inline_view.headers["content-disposition"].startswith("inline;")
    own_pdf = learner.get(attachment)
    assert own_pdf.content == pdf.getvalue()
    assert own_pdf.headers["content-disposition"].startswith("attachment;")
    assert learner.get(attachment, params={"inline": "1"}).headers["content-disposition"].startswith("inline;")
    assert outsider.get(attachment).status_code == 404
    assert learner.get(base + "/dashboard").json()["assessments"][0]["pdf_name"] == "final.pdf"
    assert other.get(review + "/pdf").status_code == 404
    assert outsider.get(review + "/pdf").status_code == 403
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


def test_legacy_migration_and_seed_are_repeatable(classroom_db, tmp_path):
    source = tmp_path / "legacy.sqlite"
    old = sqlite3.connect(source)
    try:
        old.executescript("""
            CREATE TABLE users(id, name, username, password, role, code, teacher);
            INSERT INTO users VALUES(7,'Legacy Teacher','puru','saved hash','teacher','ABC123',NULL),
                                    (8,'Legacy Student','legacy.student','saved hash','student',NULL,7);
            CREATE TABLE sessions(token,user,expires);
            INSERT INTO sessions VALUES('session hash',8,2000000000);
            CREATE TABLE assessments(id,teacher,title,filename,questions);
            INSERT INTO assessments VALUES(12,7,'Exercise','quiz.txt','["Explain."]');
            CREATE TABLE attempts(assessment,student,revision,work,submitted,grade,feedback);
            INSERT INTO attempts VALUES(12,8,2,'{"steps":[[1,-2]]}',1800000000,85,'Reviewed.');
        """)
    finally:
        old.close()
    credentials = tmp_path / "logins.json"
    with connect() as db:
        import_sqlite(db, source)
        seed(db, credentials)
    logins = credentials.read_bytes()
    with connect() as db:
        import_sqlite(db, source)
        seed(db, credentials)
        assert db.execute("SELECT count(*) AS n FROM users").fetchone()["n"] == 9
        assert db.execute("SELECT password FROM users WHERE id=7").fetchone()["password"] == "saved hash"
        assert db.execute("SELECT user_id FROM sessions WHERE token='session hash'").fetchone()["user_id"] == 8
        assert db.execute("""SELECT a.questions FROM assessments a JOIN classrooms c ON c.id=a.classroom_id
            JOIN enrollments e ON e.classroom_id=c.id WHERE a.id=12 AND c.join_code='ABC123'
            AND c.teacher_id=7 AND e.student_id=8""").fetchone()["questions"] == ["Explain."]
        assert db.execute("SELECT work,grade,feedback FROM attempts WHERE assessment=12 AND student=8").fetchone() == {
            "work": {"steps": [[1, -2]]}, "grade": 85, "feedback": "Reviewed."}
    assert credentials.read_bytes() == logins


@pytest.mark.skipif(os.getenv("KALAM_BROWSER_TESTS") != "1", reason="requires local Chrome and built editor")
def test_classroom_browser(classroom_db):
    # The HTTP service shares this test's private PostgreSQL schema.
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        config = uvicorn.Config(app, log_level="warning")
        server = uvicorn.Server(config)
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            for _ in range(100):
                if server.started:
                    break
                time.sleep(.05)
            assert server.started
            env = dict(os.environ, KALAM_URL=f"http://127.0.0.1:{sock.getsockname()[1]}")
            engine = Path(__file__).resolve().parents[1] / "engine"
            subprocess.run([shutil.which("node"), "tests/classroom-ui.mjs"], cwd=engine, env=env, check=True, timeout=180)
        finally:
            server.should_exit = True
            thread.join(timeout=10)


def test_teacher_assessment_management(classroom_db):
    base = "/api/classroom"
    def account(name, role, code=""):
        c = TestClient(app)
        assert c.post(base + "/register", json={"name":name,"username":name,"role":role,"code":code,"password":"test-password"}).status_code == 201
        return c
    owner = account("manage-owner", "teacher")
    other = account("manage-other", "teacher")
    room = owner.get(base + "/dashboard").json()["rooms"][0]
    learner = account("manage-learner", "student", room["join_code"])
    body = {"classroom_id":room["id"],"title":"Original","filename":"","questions":["First"]}
    aid = owner.post(base + "/assessments", json=body).json()["id"]
    url = f"{base}/assessments/{aid}"
    edit = {"title":"Revised","questions":["Second"]}
    assert other.patch(url,json=edit).status_code == 404
    assert other.delete(url).status_code == 404
    assert learner.patch(url,json=edit).status_code == 403
    assert owner.patch(url,json=edit).status_code == 200
    assert learner.get(url).json()["questions"] == ["Second"]
    changed = owner.patch(url,json=edit)
    assert changed.status_code == 200
    assert changed.json()["id"] != aid
    assert learner.get(url).status_code == 404
    url = f"{base}/assessments/{changed.json()['id']}"
    assert learner.get(url).json()["questions"] == ["Second"]
    q = {"title": "Second", "lines": [], "history": [], "undo": [], "redo": []}
    work = {"version": 1, "book": 0, "page": 0, "question": 0, "lineId": None,
            "selection": None, "nextLine": 1,
            "books": [{"title": "Revised", "pages": [{"title": "Revised", "questions": [q]}]}]}
    assert learner.put(url, json={"work": work, "revision": 0}).status_code == 200
    assert owner.patch(url,json=edit).status_code == 409
    assert owner.delete(url).status_code == 409
    empty_id = owner.post(base + "/assessments",json=body).json()["id"]
    empty_url = f"{base}/assessments/{empty_id}"
    assert learner.get(empty_url).status_code == 200
    assert owner.delete(empty_url).status_code == 200
    assert learner.get(empty_url).status_code == 404
    pdf_id = owner.post(base + "/assessments",json=body).json()["id"]
    pdf_url = f"{base}/assessments/{pdf_id}"
    assert learner.get(pdf_url).status_code == 200
    pdf = BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(300, 300)
    writer.write(pdf)
    assert learner.put(pdf_url + "/pdf", params={"filename": "draft.pdf"}, content=pdf.getvalue()).status_code == 200
    assert owner.delete(pdf_url).status_code == 409
    assert owner.patch(pdf_url,json=edit).status_code == 409
    aid = owner.post(base + "/assessments",json=body).json()["id"]
    assert owner.delete(f"{base}/assessments/{aid}").status_code == 200
    assert learner.get(f"{base}/assessments/{aid}").status_code == 404
