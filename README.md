# Kalam classroom and student notebook

Teachers manage classroom rosters, publish assessments, receive handwritten answer sheets, and return grades. PostgreSQL stores accounts, classrooms, memberships, questions, drafts, submissions and grades. The **Personal notebook** saves in the student's browser.

## Run locally

Start Docker Desktop. From the repository root, run these commands with your Python environment active (on Windows use `.\venv\Scripts\Activate.ps1`).

```sh
npm --prefix engine ci
npm --prefix engine run build
python -m pip install -r requirements.txt
python -m scripts.manage_classroom configure
docker compose up -d --wait postgres
python -m scripts.manage_classroom init
```

When upgrading from SQLite, stop the old classroom server and run `python -m scripts.manage_classroom import-sqlite data/classroom.sqlite` before seeding or registering accounts. Import preserves existing passwords, sessions, class codes, student work and grades. Each former teacher's class becomes one classroom. Repeated imports and seeds are safe to run.

```sh
python -m scripts.manage_classroom seed
python -m uvicorn speech_service.server:app --port 8143
```

Open [the classroom](http://127.0.0.1:8143). Teachers and students use the same server address. Rebuild after editing TypeScript. Typed commands work as soon as the service starts.

The earlier line editor is available at [Legacy notebook](http://127.0.0.1:8143/legacy-notebook.html). For that page, also run `npm --prefix engine run build:web` and `python scripts/fetch_katex.py`.

The optional demo seed writes the generated passwords to `data/demo-logins.json`. Sign in as `ashish` to manage Linear Algebra and Calculus, or `puru.student` to enter both as a student. PostgreSQL data persists in the Compose volume. The local database listens on port 55432 and reads its password from `data/postgres-password.txt`. To use an existing PostgreSQL database, set `KALAM_DATABASE_URL` to its connection string and run the same initialization, import and seed commands. The schema is in [speech_service/schema.sql](speech_service/schema.sql).

For English microphone dictation, the server uses an existing `models/whisper-small` model or the smaller English model at `models/whisper-base.en`. To install the English model once from the repository root, run `python -c "from faster_whisper.utils import download_model; download_model('base.en', output_dir='models/whisper-base.en')"`. You can override the location with `KALAM_MODEL`. The service loads it on the first recording. A CPU setup can use `DEVICE=cpu` and `COMPUTE=int8`. Use localhost or HTTPS for microphone access.

## Run a classroom assessment

1. Sign in as a teacher to see your class cards. Choose **New class** to add a course or open an existing card to see its class code and manage its **Assessments**, **Submissions**, and **Students**. Under **Students**, add an existing student by username. Students can also join several classes by entering their codes under **Join a classroom with a code**.
2. In the teacher dashboard, upload a UTF-8 TXT, DOCX, or text-based PDF question document. Numbered questions are separated automatically. Review or edit each prompt, then choose **Publish to class**. Scanned PDFs need text extraction before upload.
3. In the student dashboard, start a voice session. Say “list assessments” and “open assessment one.” The question is read aloud. Say “repeat the question,” dictate ordinary sentences, or say “write maths x squared plus one.” The handwriting canvas and accessible transcript update together.
4. Say “next question,” “read my answer,” or “undo” while working. Drafts save after edits. Say “submit assessment” to deliver the final work to the teacher.
5. Before submitting, the student can optionally attach a PDF up to 10 MB. On the teacher dashboard, open the class and choose **Submissions** to review the handwritten pages and transcript, download the student's PDF, and return a grade out of 100 with optional feedback. The student can say “read my grades” on their dashboard.

## Try the personal notebook

Start a voice session and pause between commands, or enter each command in the text field. A voice session continues across turns until you say “stop voice session” or press the stop button. The command guide lists the supported English vocabulary.

1. On the Calculus page, say “Write capital I equals the integral from zero to one of x times e to the x, with respect to x.”
2. Say “Next line, capital I equals x times e to the x, evaluated from zero to one, minus the integral from zero to one of e to the x, with respect to x.”
3. Say “Change the upper bound.” Choose “the integral,” then say “read the upper bound,” “replace with two,” and “undo.”
4. Say “Next line, capital I equals e minus open parenthesis e minus one close parenthesis, equals one.”
5. Say “Open page two,” “write matrix two by two with entries one two three four,” “copy line,” “go to row two column one,” “replace with nine,” and “read row.”
6. Say “Review page” and “submit notebook.” Hand the downloaded file to the teacher. It includes both pages and both versions of the matrix.

For a fraction clarification, try “write x plus one over two.” Choose an option by number or say “cancel.” On the Geometry page, try “draw triangle A B C,” “inspect vertex B,” and “add text All three vertices are connected.” Independent mode supports authoring and structural edits. Students dictate each step themselves.

## Matrix working

The matrix workflow works on any question. Start with “Create a two by two matrix,” dictate “Enter row one: one, two” and “Enter row two: three, four,” then say “Label operation row two minus three times row one.” The label records the student's intended operation. “Copy this matrix to the next step” links the two steps. Each subsequent value comes from the student.

Try “Set row two to zero, two,” “Compare with the previous step,” “Select the last change,” “Make it negative two,” and “Read row two.” “Undo” restores the dictated positive two. “Make it negative two” reapplies the correction. Work saves automatically. After a reload, “Submit notebook” downloads both steps with the operation label and working history.

## Verify

```sh
npm --prefix engine run typecheck
npm --prefix engine test
python -m pytest speech_service
```

With FastAPI running and Chrome installed, run `npm --prefix engine run test:matrix-ui` to exercise the acceptance scenario through the notebook page and inspect the downloaded submission. The test uses a temporary Chrome profile, synthetic audio, and supplied recognition results. Set `KALAM_URL` to test a different local port.

Database tests require a running PostgreSQL database where the configured user can create schemas. To run the full browser acceptance suite in PowerShell, set `$env:KALAM_BROWSER_TESTS='1'` and run `python -m pytest speech_service/test_classroom.py -s`. It starts a temporary HTTP service and uses a dedicated PostgreSQL schema for test accounts. Chrome exercises classroom creation, both enrollment paths, the spelling and order of the matrix comparison, draft reopening, hand-in and grading with synthetic audio and supplied transcripts.
