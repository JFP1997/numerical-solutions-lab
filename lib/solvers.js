// ============================================================
// Pure numerical-methods solvers — ported verbatim from the Apps
// Script backend (Code.gs) so the math is identical.
// ============================================================

export const METHOD_STEP_COUNT = { cramers: 5, gaussian: 4, gaussjordan: 5, jacobi: 5, seidel: 5 };

// ---- Deterministic PRNG (seeded from a string, e.g. the student's ID) ----
// 128-bit string hash -> 4 uint32 seeds.
function cyrb128(str) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function seedFromString(str) {
  const s = cyrb128(String(str || 'seed'));
  return mulberry32(s[0] ^ (s[3] << 1));
}

// Generates a random, strictly diagonally dominant 4x4 system with integer
// entries (non-singular; Jacobi/Gauss-Seidel always converge). When `seed` is
// given the matrix is deterministic — derived from the student's ID — so every
// student gets a stable, unique dataset.
// Generates a 4x4 linear system with entries close in magnitude (the diagonal is
// NOT artificially large). Deterministic when `seed` is given.
//   mode 'exact'     -> a natural random integer matrix; retried (deterministically)
//                       until it is non-singular AND has non-zero pivots throughout
//                       Gaussian elimination (the exact solvers use no pivoting).
//   mode 'iterative' -> a STRICTLY diagonally dominant matrix (guarantees Jacobi /
//                       Gauss-Seidel converge) with a small dominance margin.
export function generateRandomProblem(seed, mode = 'iterative') {
  const rnd = seed ? seedFromString(seed) : Math.random;
  const exact = mode === 'exact';
  for (let attempt = 0; attempt < 80; attempt++) {
    const A = [];
    const vec = [];
    for (let i = 0; i < 4; i++) {
      const row = new Array(4);
      let offSum = 0;
      for (let j = 0; j < 4; j++) {
        if (i === j) continue;
        const v = exact ? Math.floor(rnd() * 7) - 3 : Math.floor(rnd() * 5) - 2; // -3..3 / -2..2
        row[j] = v;
        offSum += Math.abs(v);
      }
      // Diagonal: exact methods use a modest 4..8; iterative methods use just
      // offSum+1..offSum+3 so dominance is strict but the diagonal stays small.
      row[i] = exact ? 4 + Math.floor(rnd() * 5) : offSum + 1 + Math.floor(rnd() * 3);
      A.push(row);
      vec.push(exact ? Math.floor(rnd() * 9) - 3 : 4 + Math.floor(rnd() * 9)); // -3..5 / 4..12
    }
    if (exact && !eliminationSafe(A)) continue; // deterministic retry
    if (exact && !solutionSized(A, vec)) continue; // keep solutions hand-computable
    return { matrixA: A, vectorB: vec, targetN: 11 + Math.floor(rnd() * 6) };
  }
  // Fallback (never reached for valid seeds): a clean identity system.
  const I = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  return { matrixA: I, vectorB: [1, 1, 1, 1], targetN: 12 };
}

// True if forward Gaussian elimination (no pivoting) never hits a zero pivot.
// This guarantees the matrix is non-singular and the exact solvers never divide
// by zero during elimination or back-substitution.
function eliminationSafe(A) {
  const aug = A.map((r) => r.slice());
  for (let i = 0; i < 4; i++) {
    if (Math.abs(aug[i][i]) < 1e-9) return false;
    for (let j = i + 1; j < 4; j++) {
      const m = aug[j][i];
      if (Math.abs(m) > 1e-9) for (let k = i; k < 4; k++) aug[j][k] = m * aug[i][k] - aug[i][i] * aug[j][k];
    }
  }
  return Math.abs(aug[3][3]) > 1e-9;
}

// True when the exact system's solution has reasonably-sized entries (max |x_i|
// within the cap). Near-singular matrices are non-singular but give unwieldy
// answers; this keeps Cramer's / Gaussian / Gauss-Jordan pleasant by hand.
function solutionSized(A, B, cap = 25) {
  const aug = A.map((r, i) => [...r, B[i]]);
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) {
      const m = aug[j][i];
      if (Math.abs(m) > 1e-9) for (let k = i; k <= 4; k++) aug[j][k] = m * aug[i][k] - aug[i][i] * aug[j][k];
    }
  }
  const x = [0, 0, 0, 0];
  for (let i = 3; i >= 0; i--) {
    let s = aug[i][4];
    for (let j = i + 1; j < 4; j++) s -= aug[i][j] * x[j];
    x[i] = s / aug[i][i];
    if (Math.abs(x[i]) > cap) return false;
  }
  return true;
}

export function getSteps(method, prob) {
  const A = prob.matrixA;
  const B = prob.vectorB;
  if (method === 'cramers') return getCramers(A, B);
  if (method === 'gaussian') return getGaussianInteger(A, B);
  if (method === 'gaussjordan') return getGaussJordanInteger(A, B);
  if (method === 'jacobi') return getIterative(A, B, prob.targetN, false);
  if (method === 'seidel') return getIterative(A, B, prob.targetN, true);
  return {};
}

export function getCramers(A, B) {
  const d = calcDet(A);
  const d1 = calcDet(replaceCol(A, B, 0));
  const d2 = calcDet(replaceCol(A, B, 1));
  const d3 = calcDet(replaceCol(A, B, 2));
  const d4 = calcDet(replaceCol(A, B, 3));
  return {
    1: { detA: d },
    2: { detA1: d1, x1: d1 / d },
    3: { detA2: d2, x2: d2 / d },
    4: { detA3: d3, x3: d3 / d },
    5: { detA4: d4, x4: d4 / d },
  };
}

export function getGaussianInteger(A, B) {
  const aug = A.map((r, i) => [...r, B[i]]);
  const steps = {};
  for (let i = 0; i < 3; i++) {
    const n = aug[i][i];
    const state = {};
    for (let j = i + 1; j < 4; j++) {
      const m = aug[j][i];
      if (Math.abs(m) > 1e-9) for (let k = i; k <= 4; k++) aug[j][k] = m * aug[i][k] - n * aug[j][k];
    }
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) state[`r${r}c${c}`] = aug[r][c];
      state[`r${r}B`] = aug[r][4];
    }
    steps[i + 1] = state;
  }
  const x = [0, 0, 0, 0];
  for (let i = 3; i >= 0; i--) {
    x[i] = aug[i][4];
    for (let j = i + 1; j < 4; j++) x[i] -= aug[i][j] * x[j];
    x[i] /= aug[i][i];
  }
  steps[4] = { x1: x[0], x2: x[1], x3: x[2], x4: x[3] };
  return steps;
}

export function getGaussJordanInteger(A, B) {
  const aug = A.map((r, i) => [...r, B[i]]);
  const steps = {};
  for (let pivot = 0; pivot < 4; pivot++) {
    const n = aug[pivot][pivot];
    const state = {};
    for (let i = 0; i < 4; i++) {
      if (i !== pivot) {
        const m = aug[i][pivot];
        if (Math.abs(m) > 1e-9) for (let j = 0; j <= 4; j++) aug[i][j] = m * aug[pivot][j] - n * aug[i][j];
      }
    }
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) state[`r${r}c${c}`] = aug[r][c];
      state[`r${r}B`] = aug[r][4];
    }
    steps[pivot + 1] = state;
  }
  steps[5] = {
    x1: aug[0][4] / aug[0][0], x2: aug[1][4] / aug[1][1],
    x3: aug[2][4] / aug[2][2], x4: aug[3][4] / aug[3][3],
  };
  return steps;
}

export function getIterative(A, B, targetN, isSeidel) {
  const steps = { 1: {}, 2: {}, 3: {}, 4: {}, 5: {} };
  for (let i = 0; i < 4; i++) {
    steps[1][`eq_r${i}_C`] = B[i];
    steps[1][`eq_r${i}_div`] = A[i][i];
    // Coefficients as they appear on the RIGHT-HAND side after transposing the
    // equation — each moved term changes sign, so the expected value is -a_ij.
    for (let j = 0; j < 4; j++) if (i !== j) steps[1][`eq_r${i}_x${j}`] = -A[i][j];
  }
  let x = [0, 0, 0, 0];
  for (let iter = 1; iter <= targetN; iter++) {
    const xNew = [...x];
    for (let i = 0; i < 4; i++) {
      let sum = 0;
      for (let j = 0; j < 4; j++) if (i !== j) sum += A[i][j] * (isSeidel ? xNew[j] : x[j]);
      xNew[i] = (B[i] - sum) / A[i][i];
    }
    x = [...xNew];
    if (iter === 1) { steps[2].i1_x1 = x[0]; steps[2].i1_x2 = x[1]; steps[2].i1_x3 = x[2]; steps[2].i1_x4 = x[3]; }
    if (iter === 2) { steps[2].i2_x1 = x[0]; steps[2].i2_x2 = x[1]; steps[2].i2_x3 = x[2]; steps[2].i2_x4 = x[3]; }
    if (iter === 3) { steps[3].i3_x1 = x[0]; steps[3].i3_x2 = x[1]; steps[3].i3_x3 = x[2]; steps[3].i3_x4 = x[3]; }
    if (iter === 5) { steps[3].i5_x1 = x[0]; steps[3].i5_x2 = x[1]; steps[3].i5_x3 = x[2]; steps[3].i5_x4 = x[3]; }
    if (iter === 7) { steps[4].i7_x1 = x[0]; steps[4].i7_x2 = x[1]; steps[4].i7_x3 = x[2]; steps[4].i7_x4 = x[3]; }
    if (iter === targetN) { steps[5].iN_x1 = x[0]; steps[5].iN_x2 = x[1]; steps[5].iN_x3 = x[2]; steps[5].iN_x4 = x[3]; }
  }
  return steps;
}

export function calcDet(m) {
  if (m.length === 1) return m[0][0];
  if (m.length === 2) return m[0][0] * m[1][1] - m[0][1] * m[1][0];
  let det = 0;
  for (let c = 0; c < m.length; c++) {
    const sub = [];
    for (let r = 1; r < m.length; r++) {
      const row = [];
      for (let j = 0; j < m.length; j++) if (j !== c) row.push(m[r][j]);
      sub.push(row);
    }
    det += Math.pow(-1, c) * m[0][c] * calcDet(sub);
  }
  return det;
}

function replaceCol(matrix, vector, colIndex) {
  const n = matrix.map((r) => [...r]);
  for (let i = 0; i < matrix.length; i++) n[i][colIndex] = vector[i];
  return n;
}

export function matrixRowEquivalent(trueObj, studentObj, rowKeys) {
  const ratios = [];
  let studentHasNonZero = false;
  let trueHasNonZero = false;
  for (const k of rowKeys) {
    const tVal = trueObj[k];
    const sVal = parseFloat(studentObj[k]);
    if (isNaN(sVal)) return false;
    if (Math.abs(tVal) >= 1e-9) trueHasNonZero = true;
    if (Math.abs(sVal) >= 1e-5) studentHasNonZero = true;
    if (Math.abs(tVal) < 1e-9) { if (Math.abs(sVal) > 1e-5) return false; }
    else ratios.push(sVal / tVal);
  }
  // An entirely-zero row is NOT a valid scalar multiple of a non-zero expected
  // row — this stops students from entering a zero matrix to get a step marked
  // correct (0 is trivially 0× anything).
  if (trueHasNonZero && !studentHasNonZero) return false;
  if (ratios.length === 0) return true;
  const firstRatio = ratios[0];
  for (let i = 1; i < ratios.length; i++) {
    if (Math.abs((ratios[i] - firstRatio) / firstRatio) > 0.05) return false;
  }
  return true;
}

// Per-cell pass/fail flags (never the correct values — no answer leakage).
export function compareStep(method, stepNum, trueObj, studentObj) {
  const cells = {};
  const isMatrixStep = (method === 'gaussian' && stepNum < 4) || (method === 'gaussjordan' && stepNum < 5);
  if (isMatrixStep) {
    for (let r = 0; r < 4; r++) {
      const rowKeys = [];
      for (let c = 0; c < 4; c++) rowKeys.push(`r${r}c${c}`);
      rowKeys.push(`r${r}B`);
      const ok = matrixRowEquivalent(trueObj, studentObj, rowKeys);
      rowKeys.forEach((k) => (cells[k] = ok));
    }
    return cells;
  }
  for (const key in trueObj) {
    const tVal = trueObj[key];
    const sVal = studentObj[key];
    const num = parseFloat(sVal);
    // Round-off tolerance: students round answers to 5 decimal places (±2×10⁻⁵).
    cells[key] = !(sVal === '' || sVal === undefined || isNaN(num) || Math.abs(tVal - num) > 2e-5);
  }
  return cells;
}

// Validates every step and returns per-step breakdown + partial-credit score.
export function validateAllSteps(method, prob, answers) {
  const steps = getSteps(method, prob);
  const total = METHOD_STEP_COUNT[method] || Object.keys(steps).length;
  const stepResults = {};
  const breakdown = [];
  let earnedSum = 0;
  for (let s = 1; s <= total; s++) {
    const trueAns = steps[s] || null;
    const studentAns = (answers && answers[s]) || {};
    const cells = trueAns ? compareStep(method, s, trueAns, studentAns) : {};
    const vals = Object.values(cells);
    const earned = vals.filter((v) => v === true).length;
    const isCorrect = vals.length > 0 && earned === vals.length;
    earnedSum += vals.length > 0 ? earned / vals.length : 0;
    stepResults[s] = { isCorrect, cells };
    breakdown.push({
      step: s,
      earned,
      total: vals.length,
      fraction: vals.length > 0 ? Math.round((earned / vals.length) * 100) : 0,
      isCorrect,
    });
  }
  return {
    stepResults,
    breakdown,
    correctCount: breakdown.filter((b) => b.isCorrect).length,
    total,
    score: Math.round((earnedSum / total) * 100),
  };
}

// ============================================================
// QUIZ activities — generic step-by-step Q&A validation.
// Each input in a quiz step may be:
//   { key, label, type: 'number', expected, tolerance }
//   { key, label, type: 'text',   expected }        (case-insensitive)
//   { key, label, type: 'choice', options, expected }
// ============================================================

function quizInputOk(input, raw) {
  const val = String(raw ?? '').trim();
  if (val === '') return false;
  if (input.type === 'choice') return val === String(input.expected ?? '');
  if (input.type === 'number') {
    const num = parseFloat(val);
    const exp = parseFloat(input.expected);
    if (isNaN(num) || isNaN(exp)) return false;
    const tol = input.tolerance != null ? Number(input.tolerance) : 0.05;
    return Math.abs(num - exp) <= tol;
  }
  // text (default)
  return val.toLowerCase() === String(input.expected ?? '').toLowerCase();
}

function quizStepInputs(step) {
  if (!step) return [];
  if (Array.isArray(step.inputs)) return step.inputs;
  return [];
}

export function validateQuizStep(definition, stepNum, studentAnswers) {
  const step = (definition.steps || []).find((s) => Number(s.key) === Number(stepNum));
  const cells = {};
  const inputs = quizStepInputs(step);
  if (!inputs.length) { cells.__info = true; return cells; } // informational step = done
  for (const input of inputs) {
    cells[input.key] = quizInputOk(input, studentAnswers && studentAnswers[input.key]);
  }
  return cells;
}

// Same result shape as validateAllSteps so the API and UI are identical.
export function validateQuizSteps(definition, answers) {
  const steps = definition.steps || [];
  const stepResults = {};
  const breakdown = [];
  let earnedSum = 0;
  for (const step of steps) {
    const s = Number(step.key);
    const cells = validateQuizStep(definition, s, (answers && answers[s]) || {});
    const vals = Object.values(cells);
    const earned = vals.filter((v) => v === true).length;
    const isCorrect = vals.length > 0 && earned === vals.length;
    earnedSum += vals.length > 0 ? earned / vals.length : 0;
    stepResults[s] = { isCorrect, cells };
    breakdown.push({
      step: s,
      earned,
      total: vals.length,
      fraction: vals.length > 0 ? Math.round((earned / vals.length) * 100) : 0,
      isCorrect,
    });
  }
  return {
    stepResults,
    breakdown,
    correctCount: breakdown.filter((b) => b.isCorrect).length,
    total: steps.length,
    score: steps.length ? Math.round((earnedSum / steps.length) * 100) : 0,
  };
}
