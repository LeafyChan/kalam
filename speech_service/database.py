import os
import secrets
from pathlib import Path

import psycopg
from psycopg.conninfo import make_conninfo
from psycopg.rows import dict_row

ROOT = Path(__file__).resolve().parents[1]
PASSWORD_FILE = ROOT / "data/postgres-password.txt"


def configure_local():
    PASSWORD_FILE.parent.mkdir(parents=True, exist_ok=True)
    try:
        with PASSWORD_FILE.open("x", encoding="ascii") as output:
            output.write(secrets.token_urlsafe(32))
    except FileExistsError:
        pass


def database_url():
    if url := os.getenv("KALAM_DATABASE_URL"):
        return url
    return make_conninfo(host="127.0.0.1", port=55432, dbname="kalam", user="kalam",
                         password=PASSWORD_FILE.read_text(encoding="ascii").strip())


def connect():
    return psycopg.connect(database_url(), row_factory=dict_row, connect_timeout=5)


def initialize(db):
    db.execute("SELECT pg_advisory_xact_lock(17683921)")
    db.execute(Path(__file__).with_name("schema.sql").read_text(encoding="utf-8"))


def connection():
    with connect() as db:
        yield db


def create_classroom(db, teacher_id, name):
    while True:
        row = db.execute("""INSERT INTO classrooms(teacher_id,name,join_code) VALUES(%s,%s,%s)
            ON CONFLICT(join_code) DO NOTHING RETURNING id,name,join_code""",
                         (teacher_id, name, secrets.token_hex(5).upper())).fetchone()
        if row:
            return row
