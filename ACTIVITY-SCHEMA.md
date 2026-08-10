# Activity Definition Schema — Numerical Solutions LMS

This document describes the **JSON format** used to define every activity in
the Numerical Solutions Laboratory LMS. Activities can be authored by people or
by AI assistants (Gemini, ChatGPT, Claude, etc.). If you are an AI being asked
to create an activity, read this file and produce a valid JSON definition, then
paste it into **Instructor Portal → Activities → Definition JSON**.

---

## Overview

Every activity is a JSON object stored in the `activities` table. There are
**two kinds**:

| `kind` | What it does | Validated by |
|---|---|---|
| `"linear-system"` | Generates a **random 4×4 system** `Ax = b` and guides the student through solving it with one of the numerical methods. | The built-in solver engine (deterministic — you never provide the numbers) |
| `"quiz"` | A **static list of step-by-step questions** (numbers, short text, or multiple choice). | Your `expected` answers in the definition |

> **Most activities are numerical methods** → use `"linear-system"` and pick a
> `solver`. The system is different for every student/attempt and the correct
> answers are computed server-side, so you never hard-code the math.

---

## Top-level fields

```jsonc
{
  "schemaVersion": 1,          // always 1
  "kind": "linear-system",     // "linear-system" | "quiz"
  "solver": "cramers",         // ONLY for linear-system: one of the 5 solvers
  "config": {
    "size": 4,                 // optional extra config
    "attemptLimit": 3,         // optional: attempts per step (default 3)
    "attemptGrades": [100,75,60], // optional: grade for correct on attempt 1/2/3
    "timeLimitMinutes": 20     // optional: countdown (default 20)
  },
  "instructions": "Markdown/LaTeX shown to the student at the top of the activity.",
  "steps": [ /* see below */ ]
}
```

### Attempt / grading rules (built into the engine)

Every step allows up to `attemptLimit` attempts (default 3). The grade is
`attemptGrades[attempt-1]` when the step is answered correctly on that attempt,
and **0** if the 3rd attempt is wrong — at which point the correct answer is
revealed and the next step unlocks. All steps are worth an equal share of 100
points. A countdown (`timeLimitMinutes`, default 20) locks unfinished steps at 0
when it expires.

### Allowed `solver` values (linear-system only)

| solver | Method | Step count |
|---|---|---|
| `cramers` | Cramer's Rule | 5 |
| `gaussian` | Gaussian Elimination (Row Echelon + back-substitution) | 4 |
| `gaussjordan` | Gauss-Jordan Elimination (Reduced Row Echelon) | 5 |
| `jacobi` | Jacobi Iteration | 5 |
| `seidel` | Gauss-Seidel Iteration | 5 |

---

## Steps

`steps` is a **non-empty array** of step objects. Steps are shown to the
student **vertically, one after another** — the next step only appears once the
current one is answered correctly.

### Step object fields

| Field | Type | Required | Meaning |
|---|---|---|---|
| `key` | number | ✅ | Unique step number (1, 2, 3, …). |
| `title` | string | ✅ | Short title (supports LaTeX). |
| `prompt` | string | ✅ | Instruction shown to the student (supports LaTeX). |
| `inputs` | array | for most | The inputs the student fills in. |
| `matrix` | boolean | for Gaussian/Jordan | `true` → show a 4×4 augmented-matrix input grid instead of `inputs`. |
| `setup` | boolean | for Jacobi/Seidel step 1 | `true` → show the iterative setup grid instead of `inputs`. |

---

## `inputs`

Each input object:

| Field | Type | Required | Meaning |
|---|---|---|---|
| `key` | string | ✅ | Unique within the step. **Must match a solver output key** for linear-system steps (see below). |
| `label` | string | ✅ | Label shown above the input (supports LaTeX). |
| `type` | string | quiz only | `"number"`, `"text"`, or `"choice"`. Defaults to `"text"`. |
| `expected` | any | quiz only | The correct answer. |
| `tolerance` | number | quiz only | Allowed error for `"number"` inputs (default `0.05`). |
| `options` | array | quiz only | Choices for `"choice"` inputs. |

---

## Linear-system steps — the exact input keys

For `linear-system` activities the engine computes the true answers; your
`inputs[].key` values must match the engine's keys or the step can never be
marked correct. Use **exactly** these:

### Cramer's Rule (`cramers`)

| Step | Inputs |
|---|---|
| 1 | `detA` |
| 2 | `detA1`, `x1` |
| 3 | `detA2`, `x2` |
| 4 | `detA3`, `x3` |
| 5 | `detA4`, `x4` |

### Gaussian Elimination (`gaussian`) — steps 1–3 use `matrix: true`; step 4:

| Step | Inputs |
|---|---|
| 4 | `x1`, `x2`, `x3`, `x4` |

### Gauss-Jordan (`gaussjordan`) — steps 1–4 use `matrix: true`; step 5:

| Step | Inputs |
|---|---|
| 5 | `x1`, `x2`, `x3`, `x4` |

### Jacobi / Gauss-Seidel (`jacobi`, `seidel`)

| Step | Inputs |
|---|---|
| 1 | use `setup: true` (the grid collects `eq_r0_C … eq_r3_x2`) |
| 2 | `i1_x1`,`i1_x2`,`i1_x3`,`i1_x4`, `i2_x1`,`i2_x2`,`i2_x3`,`i2_x4` |
| 3 | `i3_x1`,`i3_x2`,`i3_x3`,`i3_x4`, `i5_x1`,`i5_x2`,`i5_x3`,`i5_x4` |
| 4 | `i7_x1`,`i7_x2`,`i7_x3`,`i7_x4` |
| 5 | `iN_x1`,`iN_x2`,`iN_x3`,`iN_x4` |

> `iN_*` are the converged values at the random target iteration `N` (between
> 11 and 16) shown in the problem.

---

## Quiz examples

A quiz step with a multiple-choice input and a numeric input:

```json
{
  "kind": "quiz",
  "instructions": "Answer each question below.",
  "steps": [
    {
      "key": 1,
      "title": "Concept check",
      "prompt": "Which method solves a linear system by computing determinants?",
      "inputs": [
        { "key": "q1", "label": "Your answer", "type": "choice",
          "options": ["Cramer's rule", "Jacobi", "Gauss-Seidel"],
          "expected": "Cramer's rule" }
      ]
    },
    {
      "key": 2,
      "title": "Quick calculation",
      "prompt": "The determinant of the 2×2 matrix [[2,1],[1,3]] is:",
      "inputs": [
        { "key": "q2", "label": "det =", "type": "number", "expected": "5", "tolerance": 0.05 }
      ]
    }
  ]
}
```

---

## LaTeX support

Anywhere you want math, use inline LaTeX delimiters:

```
\( \det(A) \)      — inline
\[ \mathbf{x} \]   — display
```

For example: `"title": "Compute \\(\\det(A)\\)"`.

> In the admin JSON textarea, backslashes are JSON-escaped, so LaTeX written as
> `\( ... \)` must be typed as `\\( ... \\)`.

---

## Validation rules (enforced by the server)

- `definition` must be a JSON object.
- `steps` must be a non-empty array.
- Every step needs a numeric `key` and a non-empty `title`.
- Every step needs `inputs`, `matrix: true`, or `setup: true`.
- `linear-system` needs a valid `solver`.
- Quiz inputs need `key`, `label`, and `expected`.

If validation fails the server returns a clear error message and the activity
is not saved.
