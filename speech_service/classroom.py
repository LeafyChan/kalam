import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
from contextlib import closing
from functools import lru_cache
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from .question_documents import extract_questions

router = APIRouter(prefix="/api/classroom")
COOKIE = "kalam_session"


@lru_cache(maxsize=8)
def initialize(path):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(path)) as db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY, name TEXT NOT NULL, username TEXT UNIQUE COLLATE NOCASE NOT NULL,
                password TEXT NOT NULL, role TEXT NOT NULL, code TEXT UNIQUE, teacher INTEGER REFERENCES users);
            CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user INTEGER REFERENCES users, expires INTEGER);
            CREATE TABLE IF NOT EXISTS assessments (
                id INTEGER PRIMARY KEY, teacher INTEGER NOT NULL REFERENCES users, title TEXT NOT NULL,
                filename TEXT NOT NULL, questions TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS attempts (
                assessment INTEGER NOT NULL REFERENCES assessments, student INTEGER NOT NULL REFERENCES users,
                revision INTEGER NOT NULL DEFAULT 0, work TEXT, submitted INTEGER, grade INTEGER, feedback TEXT NOT NULL DEFAULT '',
                PRIMARY KEY (assessment,student));
        """)


def connection():
    path = os.getenv("KALAM_CLASSROOM_DB", str(Path(__file__).resolve().parents[1] / "data/classroom.sqlite"))
    initialize(path)
    with closing(sqlite3.connect(path, timeout=10, check_same_thread=False)) as db:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        with db:
            yield db


class Login(BaseModel):
    username: str = Field(min_length=1, max_length=80)
    password: str = Field(min_length=1, max_length=256)


class Registration(Login):
    name: str = Field(min_length=1, max_length=100)
    role: Literal["teacher", "student"]
    code: str = Field(default="", max_length=40)
    password: str = Field(min_length=8, max_length=256)


def password_hash(password, salt):
    return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()


def session_key(request):
    return hashlib.sha256(request.cookies.get(COOKIE, "").encode()).hexdigest()


def identity(request: Request, db=Depends(connection)):
    user = db.execute("""SELECT u.id,u.name,u.role,u.code,u.teacher FROM users u
        JOIN sessions s ON u.id=s.user WHERE s.token=? AND s.expires>?""",
                      (session_key(request), int(time.time()))).fetchone()
    if not user:
        raise HTTPException(401, "Please sign in.")
    return dict(user)


def teacher(user=Depends(identity)):
    if user["role"] != "teacher":
        raise HTTPException(403, "This action requires the class teacher.")
    return user


def student(user=Depends(identity)):
    if user["role"] != "student":
        raise HTTPException(403, "This action requires a student account.")
    return user


def sign_in(uid, request, response, db):
    token = secrets.token_urlsafe(32)
    db.execute("DELETE FROM sessions WHERE expires<=? OR token=?", (int(time.time()), session_key(request)))
    db.execute("INSERT INTO sessions VALUES(?,?,?)",
               (hashlib.sha256(token.encode()).hexdigest(), uid, int(time.time()) + 604800))
    response.set_cookie(COOKIE, token, max_age=604800, httponly=True, samesite="strict", secure=request.url.scheme == "https")
    return {"ok": True}


@router.post("/register", status_code=201)
def register(body: Registration, request: Request, response: Response, db=Depends(connection)):
    name, username = body.name.strip(), body.username.strip()
    if not name or not username:
        raise HTTPException(422, "Enter a name and username.")
    owner = None
    if body.role == "student":
        owner = db.execute("SELECT id FROM users WHERE code=? AND role='teacher'", (body.code.strip().upper(),)).fetchone()
        if not owner:
            raise HTTPException(422, "Check the class code with your teacher.")
    salt = secrets.token_hex(16)
    try:
        uid = db.execute("INSERT INTO users(name,username,password,role,code,teacher) VALUES(?,?,?,?,?,?)",
                         (name, username, salt + ":" + password_hash(body.password, salt), body.role,
                          None if owner else secrets.token_hex(5).upper(), owner["id"] if owner else None)).lastrowid
    except sqlite3.IntegrityError:
        raise HTTPException(409, "That username is already in use.")
    return sign_in(uid, request, response, db)


@router.post("/login")
def login(body: Login, request: Request, response: Response, db=Depends(connection)):
    user = db.execute("SELECT id,password FROM users WHERE username=?", (body.username.strip(),)).fetchone()
    salt, stored = user["password"].split(":") if user else ("00" * 16, "")
    if not hmac.compare_digest(password_hash(body.password, salt), stored):
        raise HTTPException(401, "Check your username and password.")
    return sign_in(user["id"], request, response, db)


@router.get("/me")
def me(user=Depends(identity)):
    return user


@router.post("/logout")
def logout(request: Request, response: Response, db=Depends(connection)):
    db.execute("DELETE FROM sessions WHERE token=?", (session_key(request),))
    response.delete_cookie(COOKIE)
    return {"ok": True}


@router.post("/import")
async def import_document(filename: str, request: Request, user=Depends(teacher)):
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > 5_000_000:
            raise HTTPException(413, "Choose a document under 5 MB.")
        data.extend(chunk)
    try:
        questions = await run_in_threadpool(extract_questions, filename, bytes(data))
    except ValueError as exc:
        raise HTTPException(422, str(exc))
    except Exception:
        raise HTTPException(422, "Could not read this document. Check the file or enter the questions in the preview.")
    return {"questions": questions}


class Assessment(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    filename: str = Field(max_length=255)
    questions: list[str] = Field(min_length=1, max_length=100)


@router.post("/assessments", status_code=201)
def publish(body: Assessment, user=Depends(teacher), db=Depends(connection)):
    questions = [q.strip() for q in body.questions]
    if not body.title.strip() or any(not q or len(q) > 16000 for q in questions):
        raise HTTPException(422, "Give the assessment a title and each question 1 to 16,000 characters.")
    aid = db.execute("INSERT INTO assessments(teacher,title,filename,questions) VALUES(?,?,?,?)",
                     (user["id"], body.title.strip(), body.filename, json.dumps(questions))).lastrowid
    return {"id": aid}


@router.get("/dashboard")
def dashboard(user=Depends(identity), db=Depends(connection)):
    if user["role"] == "teacher":
        assignments = db.execute("SELECT id,title,filename FROM assessments WHERE teacher=? ORDER BY id", (user["id"],))
        inbox = db.execute("""SELECT a.id assessment,a.title,u.name,u.id student,t.grade,t.submitted FROM attempts t
            JOIN assessments a ON a.id=t.assessment JOIN users u ON u.id=t.student
            WHERE a.teacher=? AND t.submitted IS NOT NULL ORDER BY t.submitted DESC,u.name""", (user["id"],))
        return {"assessments": list(map(dict, assignments)), "submissions": list(map(dict, inbox))}
    items = db.execute("""SELECT a.id,a.title,t.revision,t.submitted,t.grade,t.feedback FROM assessments a
        LEFT JOIN attempts t ON t.assessment=a.id AND t.student=? WHERE a.teacher=? ORDER BY a.id""",
                       (user["id"], user["teacher"]))
    return {"assessments": list(map(dict, items))}


def assigned(db, aid, owner):
    item = db.execute("SELECT * FROM assessments WHERE id=? AND teacher=?", (aid, owner)).fetchone()
    if not item:
        raise HTTPException(404, "Assessment unavailable.")
    return item


@router.get("/assessments/{aid}")
def open_assessment(aid: int, user=Depends(student), db=Depends(connection)):
    item = assigned(db, aid, user["teacher"])
    db.execute("INSERT OR IGNORE INTO attempts(assessment,student) VALUES(?,?)", (aid, user["id"]))
    attempt = dict(db.execute("SELECT revision,work,submitted,grade,feedback FROM attempts WHERE assessment=? AND student=?",
                              (aid, user["id"])).fetchone())
    attempt["work"] = json.loads(attempt["work"]) if attempt["work"] else None
    return {**attempt, "id": aid, "title": item["title"], "questions": json.loads(item["questions"])}


class Save(BaseModel):
    revision: int = Field(ge=0)
    work: dict
    complete: bool = False


def valid_expression(node, depth=0):
    if depth > 96 or not isinstance(node, dict) or not isinstance(node.get("id"), str):
        return False
    kind, parts = node.get("type"), node.get("children")
    if not isinstance(kind, str) or not isinstance(parts, list):
        return False
    arities = {"blank": 0, "negate": 1, "group": 1, "root": 1, "power": 2, "fraction": 2,
               "subtract": 2, "equals": 2, "or": 2, "evaluation": 3, "integral": 4}
    if kind in ("number", "symbol"):
        return not parts and type(node.get("value")) in (int, float, str)
    if kind in ("row", "matrix", "add", "multiply"):
        if not parts:
            return False
    elif arities.get(kind) != len(parts):
        return False
    if not all(valid_expression(p, depth + 1) for p in parts):
        return False
    return kind != "matrix" or all(p["type"] == "row" and len(p["children"]) == len(parts[0]["children"]) for p in parts)


def valid_line(line):
    if not isinstance(line, dict) or not isinstance(line.get("id"), str) or not isinstance(line.get("label"), str):
        return False
    if not isinstance(line.get("operation", ""), str) or not isinstance(line.get("sourceLineId", ""), str):
        return False
    content = line.get("content")
    if not isinstance(content, dict):
        return False
    if content.get("kind") == "math":
        return type(content.get("nextId")) is int and valid_expression(content.get("root"))
    if content.get("kind") == "triangle":
        vertices = content.get("vertices")
        return isinstance(vertices, list) and len(vertices) == 3 and all(isinstance(v, str) for v in vertices)
    return content.get("kind") == "text" and isinstance(content.get("text"), str)


def valid_question(q):
    if not all(isinstance(q.get(k), list) for k in ("lines", "history", "undo", "redo")):
        return False
    for edit in q["history"]:
        if not isinstance(edit, dict) or not isinstance(edit.get("description"), str) or type(edit.get("index")) is not int:
            return False
        versions = [v for v in (edit.get("before"), edit.get("after")) if v is not None]
        if not versions or not all(valid_line(v) for v in versions):
            return False
    return all(valid_line(line) for line in q["lines"]) and all(
        type(i) is int and 0 <= i < len(q["history"]) for i in q["undo"] + q["redo"])


@router.put("/assessments/{aid}")
def save(aid: int, body: Save, user=Depends(student), db=Depends(connection)):
    item = assigned(db, aid, user["teacher"])
    try:
        work = json.dumps(body.work, ensure_ascii=False, allow_nan=False)
    except (ValueError, RecursionError):
        raise HTTPException(422, "Invalid response data.")
    if len(work.encode()) > 8_000_000:
        raise HTTPException(413, "This assessment exceeds the 8 MB working limit.")
    try:
        book, = body.work["books"]
        page, = book["pages"]
        questions = page["questions"]
        valid = (body.work["version"] == 1 and body.work["book"] == body.work["page"] == 0
                 and 0 <= body.work["question"] < len(questions) and book["title"] == item["title"]
                 and [q["title"] for q in questions] == json.loads(item["questions"])
                 and type(body.work.get("nextLine")) is int and body.work["nextLine"] > 0
                 and all(valid_question(q) for q in questions))
    except (KeyError, TypeError, ValueError, IndexError):
        valid = False
    if not valid:
        raise HTTPException(422, "The response must match the published questions.")
    updated = db.execute("""UPDATE attempts SET work=?,revision=revision+1,submitted=?
        WHERE assessment=? AND student=? AND revision=? AND submitted IS NULL""",
                         (work, int(time.time()) if body.complete else None, aid, user["id"], body.revision))
    if not updated.rowcount:
        # A repeated completion after a lost response returns the original receipt.
        prior = db.execute("SELECT revision,work,submitted FROM attempts WHERE assessment=? AND student=?", (aid, user["id"])).fetchone()
        if body.complete and prior and prior["submitted"] and prior["work"] == work:
            return {"revision": prior["revision"]}
        raise HTTPException(409, "This attempt has changed. Reopen the assessment to load the saved version.")
    return {"revision": body.revision + 1}


def submitted(db, aid, sid, owner):
    assigned(db, aid, owner)
    row = db.execute("""SELECT t.*,u.name FROM attempts t JOIN users u ON u.id=t.student
        WHERE assessment=? AND student=? AND submitted IS NOT NULL""", (aid, sid)).fetchone()
    if not row:
        raise HTTPException(404, "Submission unavailable.")
    return row


@router.get("/assessments/{aid}/submissions/{sid}")
def review(aid: int, sid: int, user=Depends(teacher), db=Depends(connection)):
    row = submitted(db, aid, sid, user["id"])
    return {"name": row["name"], "work": json.loads(row["work"]), "grade": row["grade"], "feedback": row["feedback"]}


class Grade(BaseModel):
    grade: int = Field(ge=0, le=100, strict=True)
    feedback: str = Field(default="", max_length=4000)


@router.put("/assessments/{aid}/submissions/{sid}/grade")
def grade(aid: int, sid: int, body: Grade, user=Depends(teacher), db=Depends(connection)):
    submitted(db, aid, sid, user["id"])
    db.execute("UPDATE attempts SET grade=?, feedback=? WHERE assessment=? AND student=?",
               (body.grade, body.feedback.strip(), aid, sid))
    return {"ok": True}
