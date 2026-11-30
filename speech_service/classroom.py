import hashlib
import hmac
import json
import secrets
import time
from io import BytesIO
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pypdf import PdfReader
from pydantic import BaseModel, Field
from psycopg.types.json import Jsonb
from starlette.concurrency import run_in_threadpool

from .question_documents import extract_questions
from .database import connection, create_classroom

router = APIRouter(prefix="/api/classroom")
COOKIE = "kalam_session"
MAX_SUBMISSION_PDF = 10_000_000
# Commit the request transaction before the browser receives a successful response.
request_db = Depends(connection, scope="function")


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


def identity(request: Request, db=request_db):
    user = db.execute("""SELECT u.id,u.name,u.role,u.username FROM users u
        JOIN sessions s ON u.id=s.user_id WHERE s.token=%s AND s.expires>%s""",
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
    db.execute("DELETE FROM sessions WHERE expires<=%s OR token=%s", (int(time.time()), session_key(request)))
    db.execute("INSERT INTO sessions(token,user_id,expires) VALUES(%s,%s,%s)",
               (hashlib.sha256(token.encode()).hexdigest(), uid, int(time.time()) + 604800))
    response.set_cookie(COOKIE, token, max_age=604800, httponly=True, samesite="strict", secure=request.url.scheme == "https")
    return {"ok": True}


@router.post("/register", status_code=201)
def register(body: Registration, request: Request, response: Response, db=request_db):
    name, username = body.name.strip(), body.username.strip()
    if not name or not username:
        raise HTTPException(422, "Enter a name and username.")
    salt = secrets.token_hex(16)
    row = db.execute("""INSERT INTO users(name,username,password,role) VALUES(%s,%s,%s,%s)
        ON CONFLICT DO NOTHING RETURNING id""", (name, username, salt + ":" + password_hash(body.password, salt), body.role)).fetchone()
    if not row:
        raise HTTPException(409, "That username is already in use.")
    uid = row["id"]
    if body.role == "teacher":
        create_classroom(db, uid, name + "'s classroom")
    elif body.code.strip():
        join_by_code(db, body.code, uid)
    return sign_in(uid, request, response, db)


@router.post("/login")
def login(body: Login, request: Request, response: Response, db=request_db):
    user = db.execute("SELECT id,password FROM users WHERE lower(username)=lower(%s)", (body.username.strip(),)).fetchone()
    salt, stored = user["password"].split(":") if user else ("00" * 16, "")
    if not hmac.compare_digest(password_hash(body.password, salt), stored):
        raise HTTPException(401, "Check your username and password.")
    return sign_in(user["id"], request, response, db)


@router.get("/me")
def me(user=Depends(identity)):
    return user


@router.post("/logout")
def logout(request: Request, response: Response, db=request_db):
    db.execute("DELETE FROM sessions WHERE token=%s", (session_key(request),))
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


class RoomName(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class JoinCode(BaseModel):
    code: str = Field(min_length=1, max_length=40)


class StudentLogin(BaseModel):
    username: str = Field(min_length=1, max_length=80)


def owned(db, cid, teacher_id):
    if not db.execute("SELECT id FROM classrooms WHERE id=%s AND teacher_id=%s", (cid, teacher_id)).fetchone():
        raise HTTPException(404, "Classroom unavailable.")


def enroll(db, cid, sid, via, actor):
    return bool(db.execute("""INSERT INTO enrollments(classroom_id,student_id,joined_via,added_by_user_id)
        VALUES(%s,%s,%s,%s) ON CONFLICT(classroom_id,student_id) DO NOTHING""", (cid, sid, via, actor)).rowcount)


def join_by_code(db, code, sid):
    room = db.execute("SELECT id,name FROM classrooms WHERE join_code=%s", (code.strip().upper(),)).fetchone()
    if not room:
        raise HTTPException(422, "Check the class code with your teacher.")
    return {**room, "added": enroll(db, room["id"], sid, "code", sid)}


@router.post("/rooms", status_code=201)
def new_room(body: RoomName, user=Depends(teacher), db=request_db):
    if not body.name.strip():
        raise HTTPException(422, "Enter a classroom name.")
    return create_classroom(db, user["id"], body.name.strip())


@router.post("/rooms/join")
def join_room(body: JoinCode, user=Depends(student), db=request_db):
    return join_by_code(db, body.code, user["id"])


@router.post("/rooms/{cid}/students")
def add_student(cid: int, body: StudentLogin, user=Depends(teacher), db=request_db):
    owned(db, cid, user["id"])
    member = db.execute("SELECT id,name FROM users WHERE lower(username)=lower(%s) AND role='student'",
                        (body.username.strip(),)).fetchone()
    if not member:
        raise HTTPException(404, "No student account has that username.")
    return {**member, "added": enroll(db, cid, member["id"], "teacher", user["id"])}


class Assessment(BaseModel):
    classroom_id: int = Field(gt=0)
    title: str = Field(min_length=1, max_length=180)
    filename: str = Field(max_length=255)
    questions: list[str] = Field(min_length=1, max_length=100)


@router.post("/assessments", status_code=201)
def publish(body: Assessment, user=Depends(teacher), db=request_db):
    owned(db, body.classroom_id, user["id"])
    questions = [q.strip() for q in body.questions]
    if not body.title.strip() or any(not q or len(q) > 16000 for q in questions):
        raise HTTPException(422, "Give the assessment a title and each question 1 to 16,000 characters.")
    return db.execute("INSERT INTO assessments(classroom_id,title,filename,questions) VALUES(%s,%s,%s,%s) RETURNING id",
                      (body.classroom_id, body.title.strip(), body.filename, Jsonb(questions))).fetchone()


class AssessmentEdit(BaseModel):
    title: str = Field(min_length=1, max_length=180)
    questions: list[str] = Field(min_length=1, max_length=100)


def editable_assessment(db, aid, owner):
    item = db.execute("""SELECT a.* FROM assessments a JOIN classrooms c ON c.id=a.classroom_id
        WHERE a.id=%s AND c.teacher_id=%s FOR UPDATE OF a""", (aid, owner)).fetchone()
    if not item:
        raise HTTPException(404, "Assessment unavailable.")
    # Opening a new attempt takes the assessment lock; existing saves and PDF writes
    # take attempt row locks. Acquire those before checking for protected work.
    attempts = db.execute("SELECT student FROM attempts WHERE assessment=%s ORDER BY student FOR UPDATE",
                          (aid,)).fetchall()
    if db.execute("""SELECT 1 FROM attempts t WHERE t.assessment=%s AND (t.revision <> 0 OR t.work IS NOT NULL OR t.submitted IS NOT NULL
            OR t.grade IS NOT NULL OR t.feedback <> '' OR EXISTS
            (SELECT 1 FROM attempt_pdfs p WHERE p.assessment=t.assessment AND p.student=t.student)) LIMIT 1""",
                  (aid,)).fetchone():
        raise HTTPException(409, "Saved student work, attachments or grades are protected.")
    return item, bool(attempts)


@router.patch("/assessments/{aid}")
def edit_assessment(aid: int, body: AssessmentEdit, user=Depends(teacher), db=request_db):
    item, opened = editable_assessment(db, aid, user["id"])
    questions = [q.strip() for q in body.questions]
    if not body.title.strip() or any(not q or len(q) > 16000 for q in questions):
        raise HTTPException(422, "Enter a title and valid questions.")
    if opened:
        # Replace the assignment ID so an already-open browser cannot save stale work.
        new = db.execute("""INSERT INTO assessments(classroom_id,title,filename,questions)
            VALUES(%s,%s,%s,%s) RETURNING id""",
            (item["classroom_id"], body.title.strip(), item["filename"], Jsonb(questions))).fetchone()
        db.execute("DELETE FROM attempts WHERE assessment=%s", (aid,))
        db.execute("DELETE FROM assessments WHERE id=%s", (aid,))
        return {"ok": True, "id": new["id"]}
    db.execute("UPDATE assessments SET title=%s,questions=%s WHERE id=%s",
               (body.title.strip(), Jsonb(questions), aid))
    return {"ok": True, "id": aid}


@router.delete("/assessments/{aid}")
def delete_assessment(aid: int, user=Depends(teacher), db=request_db):
    editable_assessment(db, aid, user["id"])
    db.execute("DELETE FROM attempts WHERE assessment=%s", (aid,))
    db.execute("DELETE FROM assessments WHERE id=%s", (aid,))
    return {"ok": True}


@router.get("/dashboard")
def dashboard(user=Depends(identity), db=request_db):
    if user["role"] == "teacher":
        rooms = db.execute("SELECT id,name,join_code FROM classrooms WHERE teacher_id=%s ORDER BY id", (user["id"],)).fetchall()
        roster = db.execute("""SELECT e.classroom_id,u.id,u.name,u.username FROM enrollments e JOIN users u ON u.id=e.student_id
            JOIN classrooms c ON c.id=e.classroom_id WHERE c.teacher_id=%s ORDER BY u.name,u.id""", (user["id"],)).fetchall()
        assignments = db.execute("""SELECT a.id,a.title,a.filename,a.classroom_id,a.questions, (SELECT count(*) FROM attempts t WHERE t.assessment=a.id AND (t.revision <> 0 OR t.work IS NOT NULL OR t.submitted IS NOT NULL
            OR t.grade IS NOT NULL OR t.feedback <> '' OR EXISTS
            (SELECT 1 FROM attempt_pdfs p WHERE p.assessment=t.assessment AND p.student=t.student))) AS attempt_count FROM assessments a JOIN classrooms c
            ON c.id=a.classroom_id WHERE c.teacher_id=%s ORDER BY a.id""", (user["id"],))
        inbox = db.execute("""SELECT a.id assessment,a.classroom_id,a.title,u.name,u.id student,t.grade,t.submitted,p.filename pdf_name
            FROM attempts t LEFT JOIN attempt_pdfs p USING(assessment,student)
            JOIN assessments a ON a.id=t.assessment JOIN users u ON u.id=t.student
            JOIN classrooms c ON c.id=a.classroom_id WHERE c.teacher_id=%s AND t.submitted IS NOT NULL
            ORDER BY t.submitted DESC,u.name""", (user["id"],))
        return {"rooms": rooms, "roster": roster, "assessments": assignments.fetchall(), "submissions": inbox.fetchall()}
    rooms = db.execute("""SELECT c.id,c.name,u.name teacher FROM classrooms c JOIN enrollments e ON e.classroom_id=c.id
        JOIN users u ON u.id=c.teacher_id WHERE e.student_id=%s ORDER BY c.id""", (user["id"],)).fetchall()
    items = db.execute("""SELECT a.id,a.title,c.name classroom,a.classroom_id,t.revision,t.submitted,t.grade,t.feedback,p.filename pdf_name
        FROM assessments a JOIN classrooms c ON c.id=a.classroom_id JOIN enrollments e ON e.classroom_id=c.id
        LEFT JOIN attempts t ON t.assessment=a.id AND t.student=e.student_id
        LEFT JOIN attempt_pdfs p ON p.assessment=a.id AND p.student=e.student_id
        WHERE e.student_id=%s ORDER BY a.id""",
                       (user["id"],))
    return {"rooms": rooms, "assessments": items.fetchall()}


def assigned(db, aid, student_id, lock=False):
    item = db.execute("""SELECT a.* FROM assessments a JOIN enrollments e ON e.classroom_id=a.classroom_id
        WHERE a.id=%s AND e.student_id=%s""" + (" FOR UPDATE OF a" if lock else ""), (aid, student_id)).fetchone()
    if not item:
        raise HTTPException(404, "Assessment unavailable.")
    return item


@router.get("/assessments/{aid}")
def open_assessment(aid: int, user=Depends(student), db=request_db):
    item = assigned(db, aid, user["id"], lock=True)
    db.execute("INSERT INTO attempts(assessment,student) VALUES(%s,%s) ON CONFLICT DO NOTHING", (aid, user["id"]))
    attempt = db.execute("""SELECT t.revision,t.work,t.submitted,t.grade,t.feedback,p.filename pdf_name FROM attempts t
        LEFT JOIN attempt_pdfs p USING(assessment,student) WHERE t.assessment=%s AND t.student=%s""",
                         (aid, user["id"])).fetchone()
    return {**attempt, "id": aid, "title": item["title"], "questions": item["questions"]}


def lock_draft(db, aid, sid):
    attempt = db.execute("SELECT submitted FROM attempts WHERE assessment=%s AND student=%s FOR UPDATE",
                         (aid, sid)).fetchone()
    if not attempt or attempt["submitted"] is not None:
        raise HTTPException(409, "Open an unsubmitted assessment to change its PDF.")


def validate_submission_pdf(data):
    if not data.startswith(b"%PDF-"):
        raise ValueError("Missing PDF header")
    reader = PdfReader(BytesIO(data))
    if reader.is_encrypted or not reader.pages:
        raise ValueError("Choose a readable PDF with at least one page")


@router.put("/assessments/{aid}/pdf")
async def upload_submission_pdf(aid: int, filename: str, request: Request, user=Depends(student), db=request_db):
    sid = user["id"]
    await run_in_threadpool(assigned, db, aid, sid)
    if not 4 < len(filename) <= 255 or not filename.lower().endswith(".pdf") or any(
        char in "/\\" or ord(char) < 32 for char in filename
    ):
        raise HTTPException(422, "Choose a PDF with a valid filename.")
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_SUBMISSION_PDF:
            raise HTTPException(413, "Choose a PDF no larger than 10 MB.")
        data.extend(chunk)
    try:
        await run_in_threadpool(validate_submission_pdf, data)
    except Exception as exc:
        raise HTTPException(422, "Choose a readable PDF with at least one page and no password.") from exc

    def store():
        lock_draft(db, aid, sid)
        db.execute("""INSERT INTO attempt_pdfs(assessment,student,filename,pdf) VALUES(%s,%s,%s,%s)
            ON CONFLICT(assessment,student) DO UPDATE SET filename=excluded.filename,pdf=excluded.pdf""",
                   (aid, sid, filename, data))

    await run_in_threadpool(store)
    return {"pdf_name": filename}


@router.get("/assessments/{aid}/pdf")
def download_own_pdf(aid: int, inline: bool = False, user=Depends(student), db=request_db):
    sid = user["id"]
    assigned(db, aid, sid)
    row = db.execute("SELECT filename,pdf FROM attempt_pdfs WHERE assessment=%s AND student=%s",
                     (aid, sid)).fetchone()
    if not row:
        raise HTTPException(404, "Submitted PDF unavailable.")
    disposition = "inline" if inline else "attachment"
    return Response(row["pdf"], media_type="application/pdf", headers={
        "Content-Disposition": f"{disposition}; filename*=UTF-8''" + quote(row["filename"], safe=""),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
    })


@router.delete("/assessments/{aid}/pdf")
def remove_submission_pdf(aid: int, user=Depends(student), db=request_db):
    sid = user["id"]
    assigned(db, aid, sid)
    lock_draft(db, aid, sid)
    db.execute("DELETE FROM attempt_pdfs WHERE assessment=%s AND student=%s", (aid, sid))
    return {"pdf_name": None}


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
    arities = {"blank": 0, "negate": 1, "group": 1, "root": 1, "log": 1, "abs": 1,
               "sin": 1, "cos": 1, "tan": 1, "ln": 1,
               "power": 2, "fraction": 2, "subtract": 2, "equals": 2, "or": 2,
               "derivative": 2, "subscript": 2, "greater": 2, "less": 2,
               "greaterEqual": 2, "lessEqual": 2, "notEqual": 2,
               "evaluation": 3, "integral": 4, "sum": 4}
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
def save(aid: int, body: Save, user=Depends(student), db=request_db):
    item = assigned(db, aid, user["id"])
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
                 and [q["title"] for q in questions] == item["questions"]
                 and type(body.work.get("nextLine")) is int and body.work["nextLine"] > 0
                 and all(valid_question(q) for q in questions))
    except (KeyError, TypeError, ValueError, IndexError):
        valid = False
    if not valid:
        raise HTTPException(422, "The response must match the published questions.")
    updated = db.execute("""UPDATE attempts SET work=%s,revision=revision+1,submitted=%s
        WHERE assessment=%s AND student=%s AND revision=%s AND submitted IS NULL""",
                         (Jsonb(body.work), int(time.time()) if body.complete else None, aid, user["id"], body.revision))
    if not updated.rowcount:
        # A repeated completion after a lost response returns the original receipt.
        prior = db.execute("SELECT revision,work,submitted FROM attempts WHERE assessment=%s AND student=%s", (aid, user["id"])).fetchone()
        if body.complete and prior and prior["submitted"] and prior["work"] == body.work:
            return {"revision": prior["revision"]}
        raise HTTPException(409, "This attempt has changed. Reopen the assessment to load the saved version.")
    return {"revision": body.revision + 1}


def submitted(db, aid, sid, owner):
    row = db.execute("""SELECT t.*,u.name,p.filename pdf_name FROM attempts t
        LEFT JOIN attempt_pdfs p USING(assessment,student) JOIN users u ON u.id=t.student
        JOIN assessments a ON a.id=t.assessment JOIN classrooms c ON c.id=a.classroom_id
        WHERE t.assessment=%s AND t.student=%s AND c.teacher_id=%s AND submitted IS NOT NULL""", (aid, sid, owner)).fetchone()
    if not row:
        raise HTTPException(404, "Submission unavailable.")
    return row


@router.get("/assessments/{aid}/submissions/{sid}")
def review(aid: int, sid: int, user=Depends(teacher), db=request_db):
    row = submitted(db, aid, sid, user["id"])
    return {key: row[key] for key in ("name", "work", "grade", "feedback", "pdf_name")}


@router.get("/assessments/{aid}/submissions/{sid}/pdf")
def download_submission_pdf(aid: int, sid: int, inline: bool = False, user=Depends(teacher), db=request_db):
    row = db.execute("""SELECT p.filename,p.pdf FROM attempt_pdfs p
        JOIN attempts t USING(assessment,student) JOIN assessments a ON a.id=t.assessment
        JOIN classrooms c ON c.id=a.classroom_id
        WHERE p.assessment=%s AND p.student=%s AND c.teacher_id=%s AND t.submitted IS NOT NULL""",
                     (aid, sid, user["id"])).fetchone()
    if not row:
        raise HTTPException(404, "Submitted PDF unavailable.")
    disposition = "inline" if inline else "attachment"
    return Response(row["pdf"], media_type="application/pdf", headers={
        "Content-Disposition": f"{disposition}; filename*=UTF-8''" + quote(row["filename"], safe=""),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
    })


class Grade(BaseModel):
    grade: int = Field(ge=0, le=100, strict=True)
    feedback: str = Field(default="", max_length=4000)


@router.put("/assessments/{aid}/submissions/{sid}/grade")
def grade(aid: int, sid: int, body: Grade, user=Depends(teacher), db=request_db):
    submitted(db, aid, sid, user["id"])
    db.execute("UPDATE attempts SET grade=%s, feedback=%s WHERE assessment=%s AND student=%s",
               (body.grade, body.feedback.strip(), aid, sid))
    return {"ok": True}
