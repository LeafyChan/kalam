"""Set up the local PostgreSQL database, import the legacy classroom, or seed demo accounts."""
import argparse
import json
import secrets
import sqlite3
from contextlib import closing
from pathlib import Path

from psycopg import sql
from psycopg.types.json import Jsonb

from speech_service.classroom import enroll, password_hash
from speech_service.database import ROOT, configure_local, connect, create_classroom, initialize


def applied(db, name):
    return db.execute("SELECT 1 FROM kalam_migrations WHERE name=%s", (name,)).fetchone() is not None


def mark(db, name):
    db.execute("INSERT INTO kalam_migrations(name) VALUES(%s)", (name,))


def import_sqlite(db, source):
    if applied(db, "sqlite-v1"):
        return "Legacy import already applied."
    if db.execute("SELECT 1 FROM users LIMIT 1").fetchone():
        raise ValueError("Import into an empty Kalam database before seeding or registering users.")
    with closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as old:
        old.row_factory = sqlite3.Row
        old.execute("BEGIN")
        users = old.execute("SELECT * FROM users ORDER BY id").fetchall()
        rooms = {}
        for u in users:
            db.execute("INSERT INTO users(id,name,username,password,role) VALUES(%s,%s,%s,%s,%s)",
                       tuple(u[key] for key in ("id", "name", "username", "password", "role")))
            if u["role"] == "teacher":
                rooms[u["id"]] = db.execute("""INSERT INTO classrooms(teacher_id,name,join_code)
                    VALUES(%s,%s,%s) RETURNING id""", (u["id"], u["name"] + "'s classroom", u["code"].upper())).fetchone()["id"]
        for u in users:
            if u["role"] == "student" and u["teacher"] is not None:
                enroll(db, rooms[u["teacher"]], u["id"], "code", u["id"])
        for a in old.execute("SELECT * FROM assessments"):
            db.execute("INSERT INTO assessments(id,classroom_id,title,filename,questions) VALUES(%s,%s,%s,%s,%s)",
                       (a["id"], rooms[a["teacher"]], a["title"], a["filename"], Jsonb(json.loads(a["questions"]))))
        for t in old.execute("SELECT * FROM attempts"):
            db.execute("""INSERT INTO attempts(assessment,student,revision,work,submitted,grade,feedback)
                VALUES(%s,%s,%s,%s,%s,%s,%s)""", (t["assessment"], t["student"], t["revision"],
                Jsonb(json.loads(t["work"])) if t["work"] is not None else None, t["submitted"], t["grade"], t["feedback"]))
        for session in old.execute("SELECT token,user,expires FROM sessions"):
            db.execute("INSERT INTO sessions(token,user_id,expires) VALUES(%s,%s,%s)", tuple(session))
    for table in ("users", "assessments"):
        db.execute(sql.SQL("SELECT setval(pg_get_serial_sequence(%s,'id'), COALESCE(max(id),1), count(*)>0) FROM {}")
                   .format(sql.Identifier(table)), (table,))
    mark(db, "sqlite-v1")
    return f"Imported {len(users)} existing accounts with their classrooms and work."


DEMO = [
    ("Ashish", "ashish", "teacher"), ("Meera Rao", "meera.rao", "teacher"),
    ("Puru", "puru.student", "student"), ("Anaya Shah", "anaya.shah", "student"),
    ("Kabir Sen", "kabir.sen", "student"), ("Diya Nair", "diya.nair", "student"),
    ("Ishan Roy", "ishan.roy", "student"),
]


def seed(db, credentials):
    if applied(db, "demo-v1"):
        return "Demo accounts already seeded."
    # Keep a recoverable local login sheet if a process exits between writing
    # the credentials and committing the database transaction.
    if not credentials.exists():
        credentials.parent.mkdir(parents=True, exist_ok=True)
        with credentials.open("x", encoding="utf-8") as output:
            json.dump({login: secrets.token_urlsafe(14) for _, login, _ in DEMO}, output, indent=2)
    passwords = json.loads(credentials.read_text(encoding="utf-8"))
    ids = {}
    for name, login, role in DEMO:
        salt = secrets.token_hex(16)
        ids[login] = db.execute("""INSERT INTO users(name,username,password,role) VALUES(%s,%s,%s,%s)
            RETURNING id""", (name, login, salt + ":" + password_hash(passwords[login], salt), role)).fetchone()["id"]
    for owner, name, members in [
        ("ashish", "Linear Algebra", ["puru.student", "anaya.shah", "kabir.sen"]),
        ("ashish", "Calculus", ["puru.student", "diya.nair"]),
        ("meera.rao", "Discrete Mathematics", ["kabir.sen", "diya.nair", "ishan.roy"]),
    ]:
        room = create_classroom(db, ids[owner], name)
        for member in members:
            enroll(db, room["id"], ids[member], "teacher", ids[owner])
    mark(db, "demo-v1")
    return f"Created two demo teachers and five demo students. Local logins: {credentials}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    for cmd in ("configure", "init", "seed"):
        commands.add_parser(cmd)
    commands.add_parser("import-sqlite").add_argument("source", type=Path)
    args = parser.parse_args()
    if args.command == "configure":
        configure_local()
        return
    with connect() as db:
        initialize(db)
        if args.command == "import-sqlite":
            print(import_sqlite(db, args.source))
        elif args.command == "seed":
            print(seed(db, ROOT / "data/demo-logins.json"))


if __name__ == "__main__":
    main()
