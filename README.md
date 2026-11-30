# Kalam classroom and student notebook

Teachers publish assessments to a class, receive each student's handwritten answer sheets, and return grades. Classroom accounts, assessments, drafts, and submissions are stored in SQLite at `data/classroom.sqlite`. Set `KALAM_CLASSROOM_DB` to choose a different database. The separate **Personal notebook** uses the existing browser-local storage.

## Run locally

From the repository root, install the locked frontend dependencies, compile the editor, and start FastAPI. Use a Python environment with the project requirements installed.

```sh
npm --prefix engine ci
npm --prefix engine run build
python -m pip install -r requirements.txt
python -m uvicorn speech_service.server:app --port 8143
```

Open [the classroom](http://127.0.0.1:8143). Teachers and students use the same server address. Rebuild after editing TypeScript. Typed commands work as soon as the service starts.

For English microphone dictation, the server uses an existing `models/whisper-small` model or the smaller English model at `models/whisper-base.en`. To install the English model once from the repository root, run `python -c "from faster_whisper.utils import download_model; download_model('base.en', output_dir='models/whisper-base.en')"`. You can override the location with `KALAM_MODEL`. The service loads it on the first recording. A CPU setup can use `DEVICE=cpu` and `COMPUTE=int8`. Use localhost or HTTPS for microphone access.

## Run a classroom assessment

1. Create a teacher account and give its class code to the students. Each student creates their own account with that code.
2. In the teacher dashboard, upload a UTF-8 TXT, DOCX, or text-based PDF question document. Numbered questions are separated automatically. Review or edit each prompt, then choose **Publish to class**. Scanned PDFs need text extraction before upload.
3. In the student dashboard, start a voice session. Say “list assessments” and “open assessment one.” The question is read aloud. Say “repeat the question,” dictate ordinary sentences, or say “write maths x squared plus one.” The handwriting canvas and accessible transcript update together.
4. Say “next question,” “read my answer,” or “undo” while working. Drafts save after edits. Say “submit assessment” to deliver the final work to the teacher.
5. Open the submission in the teacher dashboard, review the handwritten pages and transcript, and return a grade out of 100 with optional feedback. The student can say “read my grades” on their dashboard.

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

For the classroom browser test, start FastAPI with `KALAM_CLASSROOM_DB` pointing to a disposable SQLite file. Run `npm --prefix engine run test:classroom-ui`. It creates separate teacher and student accounts, imports a document, dictates an answer using simulated audio and transcripts, reopens the draft, submits, and checks the teacher's downloaded handwriting and returned grade.
