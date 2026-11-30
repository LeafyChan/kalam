# Accessible Voice-First Student Notebook

> AI as the student's pen, eraser and navigator — not their brain.

A proposed accessible digital notebook that lets students write, edit, review and submit their own academic work through voice, including text, mathematical notation and structured diagrams.

## 1. Source and status

This concept document synthesizes the discussion in [Explain Five Ideas](chatgpt-conversation://6b0b7a97-571c-83ee-9f9a-f2392292fdfc), particularly the elaboration of the accessible mathematics workspace and its subsequent reframing as a student notebook.

The features, architecture and pitch below describe a proposed product, not a completed or validated system. The competitor discussion preserves concerns raised in that conversation; it is not a new verification of those products or their current capabilities. No additional market research, adoption figures or performance claims have been added.

## 2. The problem

Students need more than access to explanations. They need a way to produce and revisit their own work: write an answer, build an equation, draw a figure, make a mistake, erase a component and show their reasoning to a teacher.

The conversation identifies a particular barrier for visually impaired students: mathematics and diagrams contain structure that ordinary dictation does not adequately capture. A fraction has a numerator and denominator; an exponent belongs to a particular base; a matrix contains individually addressable cells. Editing one part should not require dictating the whole expression again.

The broader notebook idea addresses independent academic participation. Its purpose is to let students practice and complete homework in a digital workspace with the kinds of control they would expect from a physical notebook.

## 3. Core proposition

**Build an accessible digital notebook, with voice as its primary interface.**

The student supplies the reasoning and authors the work. The application records it, maintains its structure and makes it possible to navigate and edit without relying on sight or handwriting.

- **Pen:** capture the student's words, equations and diagram instructions.
- **Eraser:** replace or remove a selected part without recreating the entire answer.
- **Navigator:** move through notebooks, pages, questions, lines and components, with spoken feedback.
- **Record of working:** preserve intermediate steps so a teacher can review the student's approach.

Optional learning assistance belongs in a separate practice mode. Independent homework mode should preserve the distinction between providing access and supplying answers.

## 4. Target students and supporting users

The primary audience discussed is **visually impaired students**, including students who need to author and navigate mathematical work without seeing the screen.

The original workspace also includes **students with motor disabilities** who could benefit from operating an academic editor through voice. The suitability of the interface for different access needs must be tested rather than assumed.

Teachers are supporting users: they provide questions, receive student working and return corrections. Multilingual dictation is a proposed capability, with Hindi and Telugu among the examples discussed; language coverage and recognition quality remain implementation and validation questions.

## 5. Notebook workflow

The proposed organization is:

**Notebooks → pages → questions or answers → editable content blocks**

A student might say: “Open my mathematics notebook, go to yesterday's homework and read question three.”

| Physical notebook activity | Proposed digital workflow |
| --- | --- |
| Open a subject notebook | Find and open it by voice |
| Turn to a page | Navigate by page, assignment or question |
| Write an answer | Dictate a text or mathematics block |
| Draw a figure | Create a structured diagram using spoken commands |
| Inspect earlier work | Read a page, line or selected component aloud |
| Erase a mistake | Select and replace or delete a specific component |
| Show the method | Retain student-authored intermediate steps |
| Hand in homework | Review and submit the recorded work |
| Read corrections | Navigate teacher feedback through audio |

A typical session would be:

1. Open a notebook and assignment.
2. Listen to the question.
3. Create an answer using one or more content blocks.
4. Navigate within the answer and make targeted edits.
5. Review the work through spoken readback; undo or redo when needed.
6. Submit the answer with its intermediate working.

Submission and feedback are part of the product direction. A hackathon implementation can demonstrate a simple submission handoff without building a complete school platform.

## 6. Three content-block engines

### Text blocks

Support ordinary answers, notes, definitions and descriptive writing. Students dictate content, move to the relevant passage and edit their wording.

This provides the general-subject foundation of the notebook rather than restricting it to equations.

### Mathematics blocks

Represent expressions as structured, individually navigable components. Proposed capabilities include:

- Equations, fractions, powers, brackets and roots.
- Separate lines of student-authored working.
- Navigation to a term, numerator, denominator or exponent.
- Matrix navigation by row and column.
- Targeted replacement, deletion, undo and redo.
- Mathematical syntax validation and accessible readback.

For example, begin with:

$$
\frac{x^2+5}{2x-1}
$$

The command “Change the exponent in the numerator to three” should change only the selected exponent:

$$
\frac{x^3+5}{2x-1}
$$

**Ambiguity must be surfaced.** If a student says “x plus one over two,” the system should ask whether they mean `(x + 1) / 2` or `x + (1 / 2)` instead of silently choosing.

### Diagram blocks

Use structured objects and relationships so students can construct and inspect content through voice. The discussion proposes basic geometry, trees and graphs as initial examples.

Possible interactions include creating a triangle, naming its vertices, inspecting an angle, or navigating to the left child of a tree root. The application must maintain the underlying structure and provide meaningful audio feedback.

Circuits, force diagrams, richer coordinate workspaces and other subject-specific diagrams are broader extensions. They should not all be treated as hackathon requirements.

## 7. Student-authored homework example

**Mathematics notebook — Page 12**  
**Question 1: Solve the quadratic equation.**

$$
x^2-5x+6=0
$$

**Student:** “On the next line, write x squared minus two x minus three x plus six equals zero.”

$$
x^2-2x-3x+6=0
$$

**Student:** “Next line, x times bracket x minus two, minus three times bracket x minus two, equals zero.”

$$
x(x-2)-3(x-2)=0
$$

**Student:** “Next line, bracket x minus three times bracket x minus two equals zero.”

$$
(x-3)(x-2)=0
$$

**Student:** “Therefore x equals two or three.”

$$
x=2,\qquad x=3
$$

All four solution steps are supplied by the student. The system records and presents them; it does not choose the factorization or generate the next step. The teacher receives the student's working, not only a final answer.

## 8. Modes and assistance boundaries

| Capability | Practice mode | Independent homework / proposed exam mode |
| --- | --- | --- |
| Voice authoring, editing and navigation | Enabled | Enabled |
| Audio review and undo/redo | Enabled | Enabled |
| Mathematical syntax validation | Enabled | Enabled |
| Student working history | Recorded | Recorded |
| Hints | Optional | Disabled |
| Correctness verification | Optional | Disabled |
| AI-generated solutions | Optional | Disabled |
| Performing a requested mathematical operation | May be enabled | Student dictates intermediate results |

The earlier mathematics-workspace example allowed commands such as “Divide both sides by two” to produce a transformed equation. That belongs in an assisted practice workflow. In strict independent work, the student should dictate the resulting line themselves.

Syntax validation concerns whether an expression is structurally well formed. It must remain distinct from judging whether the student's mathematical reasoning or answer is correct.

Formal examination use would require institutional approval. The concept should not be presented as already accepted for exams.

## 9. Technical architecture: language interpretation, structured execution

The central architectural proposal is to separate interpretation of speech from the actual editing operation.

```text
Student speech
    ↓
Speech recognition
    ↓
Intent extraction into a structured command
    ↓
Command validation and target resolution
    ↓
Deterministic notebook / text / mathematics / diagram engine
    ↓
Updated persistent state and working history
    ↓
Visual rendering and accessible spoken feedback
```

### Structured mathematics

Store mathematical content as an **abstract syntax tree (AST)** rather than relying only on a text or LaTeX string. A fraction contains numerator and denominator nodes; a power contains a base and exponent. The tree supplies the structure needed for precise selection and modification.

The LLM interprets natural language. Programmatic operations validate and execute the edit against the stored structure.

The conversation gives this illustrative command representation:

```json
{
  "action": "replace",
  "target": {
    "section": "numerator",
    "node_type": "exponent",
    "base": "x"
  },
  "new_value": 3
}
```

The editing engine identifies the appropriate node and changes its exponent. If the target or expression is ambiguous, the interaction should resolve that ambiguity before applying the change.

**Deterministic editing does not mean speech interpretation is infallible.** It means that once a valid command and target are resolved, a defined operation changes the stored structure. Readback, ambiguity handling and undo/redo remain essential.

Text and diagram blocks follow the same overall principle: maintain editable state and execute defined operations, rather than asking an LLM to regenerate the whole page after every instruction. This is an implementation interpretation of the specialized editing engines proposed in the conversation.

### Proposed technology choices from the discussion

These are candidate components, not a verified integration plan.

| Component | Candidate technology |
| --- | --- |
| Frontend | React / Next.js |
| Backend | FastAPI |
| Speech recognition | Sarvam AI / Whisper |
| Intent extraction | LLM with structured output |
| Mathematical structure and editing | Custom AST engine |
| Symbolic mathematics for permitted assistance | SymPy |
| Equation rendering | KaTeX / MathJax |
| Accessible mathematical reading | MathCAT / MathML |
| Persistent storage | PostgreSQL |

The initial proposal does not require training a custom LLM. The engineering value lies in the persistent notebook, structured engines and accessible interactions. Symbolic assistance must respect the selected mode.

## 10. Hackathon MVP

The final notebook discussion recommends implementing three content types well rather than supporting every subject at once.

1. **Notebook shell:** create and reopen notebooks, navigate pages and questions by voice.
2. **Text blocks:** dictate, review and edit ordinary answers.
3. **Mathematics blocks:** create and navigate equations, fractions and a small matrix; retain separate solution lines.
4. **Diagram blocks:** demonstrate a deliberately small set of basic geometry, tree or graph operations.
5. **Common controls:** spoken feedback, ambiguity clarification, targeted editing and undo/redo.
6. **Homework flow:** review and submit student-authored work with its working history.
7. **Visible mode boundary:** demonstrate that independent mode disables hints, correctness checking and generated solutions.

The precise supported command set should be bounded for the demo. A polished end-to-end homework task is the objective; full curriculum coverage is not established by this scope.

Broader possibilities from the conversation include calculus, richer matrices, accessible graph exploration through coordinates and audio pitch, circuits, force diagrams, data structures, teacher corrections and multilingual notation. These are expansion directions rather than evidence of implemented capabilities.

## 11. Differentiation from general-purpose LLMs

The distinction proposed in the conversation is **a persistent workspace for doing one's own work**, rather than a conversation that supplies answers.

| Product requirement | Proposed notebook value |
| --- | --- |
| Persistent academic organization | Notebooks, pages, questions and saved blocks |
| Precise edits | Change a selected node or object without rewriting everything |
| Non-visual control | Navigate nested expressions and diagram relationships through audio |
| Independent authorship | Record the student's own intermediate steps |
| Reliable state changes | Validate commands and execute defined structured operations |
| Academic workflow | Review, submission and teacher feedback |

A general-purpose LLM can be a component of this architecture. The claim is not that an LLM can never support these workflows, but that the dedicated notebook infrastructure and accessible editing engines are the product. The chosen LLM should be replaceable.

## 12. Existing competitors and the novelty caveat

The source conversation identified substantial overlap with existing work. Its descriptions are reproduced below as **claims reported in that conversation, not independently checked facts in this document**.

| Project mentioned | Overlap described in the source conversation |
| --- | --- |
| [Phoenix](https://www.assistivity.org/) | Voice-based mathematical creation, editing and manipulation |
| [MathVoice](https://mathvoice.app/docs) | Voice-controlled LaTeX editing and accessible structured commands |
| [Suno Dost](https://sunodost.org/) | Multilingual education for blind Indian students and a deterministic voice mathematics workspace |
| [DicMath](https://github.com/Annabel64/PI2_101_Microsoft_DicMath) | Voice-based equation authoring for visually impaired students |
| [MathCAT](https://daisy.github.io/MathCAT/) | Mathematical speech, Braille and structural navigation; also a possible building block |
| [StereoMath](https://arxiv.org/abs/2501.01404) | Accessible equation editing using spatial audio |

The conversation specifically flags **Suno Dost** as requiring close comparison before making a novelty claim. It warns that targeting India, adding languages or combining more subjects would not by itself establish differentiation.

The broader notebook positioning is therefore a product hypothesis to investigate. Do not pitch it as the first or only accessible voice mathematics editor, or claim that competitors lack notebook, homework or independent-authoring features without checking them.

A follow-up comparison should examine precise editing, non-visual navigation, student authorship, mode boundaries and the end-to-end homework workflow. That research remains outstanding.

## 13. Accessibility validation

The conversation identifies the hardest challenge as making the entire workflow usable without looking at or touching the screen. It explicitly calls for validation with visually impaired students rather than assuming that voice input alone makes the product accessible.

The following is a proposed validation plan derived from those concerns, not a report of completed testing:

- Ask students to open a notebook, find a question, author an answer, correct a mistake, review it and submit it without visual assistance.
- Test navigation inside fractions, exponents and matrix cells, including whether students know which component is selected.
- Test ambiguous speech and whether clarification prevents an unintended expression from being recorded.
- Check whether students can recognize an incorrect edit through readback and recover using undo.
- Test the proposed diagram interactions with users rather than assuming spoken descriptions convey enough structure.
- Assess speech recognition for the intended languages and individual access needs; do not infer support from a provider name.
- Ask teachers whether the submitted work preserves the student's method and whether the assistance boundaries are clear.

Record task completion, required assistance, interpretation errors and recovery problems as observations to guide iteration. No success rates, user outcomes or accessibility compliance claims are established by the conversation.

## 14. Hackathon pitch and demonstration

### Short pitch

Every student deserves a notebook that lets them write, make mistakes, erase and show their own reasoning. We are building a voice-first digital notebook for students who cannot rely on sight or handwriting. Students dictate text, construct equations and navigate structured diagrams, while AI acts as their pen, eraser and navigator — not their brain. The demonstration shows a student completing and submitting their own homework, with every intermediate step preserved.

### Suggested demonstration

1. Open a mathematics notebook and listen to a homework question.
2. Dictate a structured expression and navigate to its numerator or exponent.
3. Correct one component, hear the change and demonstrate undo.
4. Show clarification of an ambiguous fraction.
5. Complete the quadratic example by dictating each solution line in independent mode.
6. Add a short text answer and demonstrate one basic diagram interaction.
7. Review and submit the student's working.

The pitch can connect the concept to the education and everyday-accessibility themes discussed in the source conversation. Current hackathon rules and eligibility have not been checked here.

### What the demonstration should establish

- Voice is central to operating the workspace.
- The student controls the reasoning and authors the answer.
- Structured editing makes individual components navigable and changeable.
- The notebook preserves work across steps and supports a concrete submission workflow.
- Accessibility and differentiation remain subjects for user testing and competitor comparison, not unsupported claims of novelty or impact.

**Pitch line:** “Every student deserves a notebook. We're building one that doesn't require sight or handwriting.”

## 15. Proposed extension for university mathematics

Design the editor around undergraduate assignments from the start. A student may spend a whole page deriving a result, refer back to an earlier equation in a proof, or change a single entry in the third matrix of a calculation. The notebook needs to preserve that page exactly as the student wrote it, including unfinished expressions and mistakes.

### A calculus assignment by voice

Take the assignment “Evaluate the integral of x times e to the x from zero to one.” In independent mode, the student dictates each of the following lines.

1. “Write capital I equals the integral from zero to one of x times e to the x, with respect to x.” The notebook records $I=\int_0^1 x e^x\,dx$.
2. “Next line. Capital I equals x times e to the x, evaluated from zero to one, minus the integral from zero to one of e to the x, with respect to x.” It records $I=\left[x e^x\right]_0^1-\int_0^1 e^x\,dx$.
3. “Next line. Capital I equals e minus open parenthesis e minus one close parenthesis, equals one.” It records $I=e-(e-1)=1$.

Line two contains **two upper bounds**. If the student says “change the upper bound” while the whole line is selected, the notebook asks “The evaluation bracket or the integral?” Selecting “the integral” moves focus there. “Read the upper bound” speaks just its value. “Replace with two” changes that one bound and “undo” restores it. The student can hear the whole line again, then return to the end of the derivation. The example edit can be mathematically wrong and still be a faithful edit.

### What to build into the editor now

- **A page with addressable lines.** Give equations and proof steps stable identifiers. Let the student label an equation, copy it to the next line, add a justification in prose, and return to it by name. A copied line can be edited independently. Inserting another line should preserve references to the original.
- **Notation assembled from named parts.** An integral has a body, a variable of integration and optional bounds. Each part can itself contain an expression. A matrix has rows and cells. Give each new construct rules for entry, navigation, spoken readback and rendering. Support empty slots so a student can build a long expression in pieces.
- **One editing vocabulary across topics.** “Enter,” “next,” “go up,” “where am I?”, “read selection,” “replace” and “undo” should work across structures. Offer direct shortcuts such as “go to row three, column two.” Read a brief overview on request, then let the student choose how deeply to explore.
- **A validated edit for each command.** The language model proposes an operation. The editor resolves the selection, checks that the operation fits the active mode, and applies it to the saved structure. Read the changed part back in context. Preserve grouping, factor order and intermediate steps during saving, reopening and submission. In particular, products such as AB and BA must retain their authored order.
- **Common output for students and teachers.** Generate the teacher's formatted equations and student-facing MathML from the same saved expression. Evaluate MathCAT for spoken navigation and braille. Check that the selection announced to the student corresponds to the part the editor will change. [W3C MathML Core](https://www.w3.org/TR/mathml-core/) · [MathCAT documentation](https://daisy.github.io/MathCAT/)

### Course coverage and delivery order

| Stage | Coursework | What the student should be able to do |
| --- | --- | --- |
| Hackathon | Single-variable calculus and introductory linear algebra | Complete the integration-by-parts example above. On a second page, copy a small matrix, edit one cell, read its row and submit both versions. |
| First course pilot | Calculus and linear algebra assignments | Author limits, derivatives, series, indexed vectors and multi-line row reductions. Navigate bounds, indices and matrix entries directly. Agree on the supported notation with the course instructor. |
| Extension to proofs and further courses | Discrete mathematics, real analysis and multivariable calculus | Interleave prose with quantified statements, label and refer to hypotheses, and author partial derivatives and nested integrals. Add notation as real assignments require it. |

Students can write a proof as prose and mathematics even when the application cannot check the proof. In independent mode, students author every inference. In practice mode, an explicitly requested calculation can run on a copy of a supported expression. If a calculation requires assumptions, ask the student to supply them. For instance, simplifying the square root of x squared to x requires a condition such as x being real and nonnegative.

### When to call a course supported

Select representative homework with the instructor and have blind or low-vision students complete it with their usual assistive setup. Include a nested expression, a multi-line derivation, an ambiguous command and a deliberate dictation error. Check whether students can locate the error, fix just that part, undo, reopen their work and submit it independently. Have the instructor compare the submission to what the student authored, including the order and grouping of every step. Use the observed gaps to decide which notation or interaction to add next.
