// ============================================================
// Built-in activity definitions for the Numerical Solutions LMS.
//
// These follow ACTIVITY-SCHEMA.md — the same JSON format that any
// AI (Gemini, ChatGPT, etc.) can be asked to produce when an
// instructor adds a new activity. Step `key`s MUST match the keys
// emitted by the solver engine (see lib/solvers.js) for
// 'linear-system' activities.
// ============================================================

// Default topic grouping (admin-customizable) and per-activity usage
// instructions shown in the "i" info modal on each module.
const DEFAULT_TOPIC = 'System of Linear Equations';
const DEFAULT_USAGE =
  'Before you start:\n' +
  '• Do NOT refresh, close, or leave the module — leaving forfeits your attempt and records your current score. There is no resume.\n' +
  '• You cannot start another activity until this one is submitted.\n' +
  '• Round every answer to 5 decimal places. Round-off tolerance is ±2×10⁻⁵.\n' +
  '• A solution file (PDF or image) is REQUIRED before you can submit.\n' +
  '• There is a time limit per module (configurable by your instructor). After completing the last step you can press Stop Timer to upload at your own pace.\n' +
  '• Each step allows up to 3 attempts (100 / 75 / 60 points); a wrong 3rd attempt reveals the correct answer.';

const CRAMERS_STEPS = [
  {
    key: 1, title: 'Compute \\(\\det(A)\\)',
    prompt: 'A system \\(A\\mathbf{x} = \\mathbf{b}\\) has a unique solution only when the coefficient matrix is non-singular (\\(\\det(A) \\neq 0\\)). Compute \\(\\det(A)\\) by cofactor expansion along any row or column.',
    inputs: [{ key: 'detA', label: '\\(\\det(A)\\)' }],
  },
  {
    key: 2, title: 'Compute \\(\\det(A_{x_1})\\) and \\(x_1\\)',
    prompt: 'Form \\(A_{x_1}\\) by replacing column 1 of \\(A\\) with \\(\\mathbf{b}\\), compute its determinant, then apply Cramer\'s rule: \\(x_1 = \\dfrac{\\det(A_{x_1})}{\\det(A)}\\).',
    inputs: [{ key: 'detA1', label: '\\(\\det(A_{x_1})\\)' }, { key: 'x1', label: '\\(x_1\\)' }],
  },
  {
    key: 3, title: 'Compute \\(\\det(A_{x_2})\\) and \\(x_2\\)',
    prompt: 'Form \\(A_{x_2}\\) by replacing column 2 of \\(A\\) with \\(\\mathbf{b}\\), compute its determinant, then \\(x_2 = \\dfrac{\\det(A_{x_2})}{\\det(A)}\\).',
    inputs: [{ key: 'detA2', label: '\\(\\det(A_{x_2})\\)' }, { key: 'x2', label: '\\(x_2\\)' }],
  },
  {
    key: 4, title: 'Compute \\(\\det(A_{x_3})\\) and \\(x_3\\)',
    prompt: 'Form \\(A_{x_3}\\) by replacing column 3 of \\(A\\) with \\(\\mathbf{b}\\), compute its determinant, then \\(x_3 = \\dfrac{\\det(A_{x_3})}{\\det(A)}\\).',
    inputs: [{ key: 'detA3', label: '\\(\\det(A_{x_3})\\)' }, { key: 'x3', label: '\\(x_3\\)' }],
  },
  {
    key: 5, title: 'Compute \\(\\det(A_{x_4})\\) and \\(x_4\\)',
    prompt: 'Form \\(A_{x_4}\\) by replacing column 4 of \\(A\\) with \\(\\mathbf{b}\\), compute its determinant, then \\(x_4 = \\dfrac{\\det(A_{x_4})}{\\det(A)}\\).',
    inputs: [{ key: 'detA4', label: '\\(\\det(A_{x_4})\\)' }, { key: 'x4', label: '\\(x_4\\)' }],
  },
];

const MATRIX_STEPS_GAUSSIAN = [
  {
    key: 1, title: 'Eliminate column 1',
    prompt: 'Goal: zeros below the pivot in column 1. With \\(m = a_{21}\\), \\(n = a_{11}\\), apply \\(R_2 \\leftarrow mR_1 - nR_2\\) (and likewise \\(R_3, R_4\\)) to zero out \\(a_{21}, a_{31}, a_{41}\\). Enter the resulting augmented matrix \\([A \\mid \\mathbf{b}]\\).',
    matrix: true,
  },
  {
    key: 2, title: 'Eliminate column 2',
    prompt: 'Using the new pivot \\(a_{22}\\), zero out \\(a_{32}\\) and \\(a_{42}\\) below it with the same integer row-operation form. Enter the resulting augmented matrix.',
    matrix: true,
  },
  {
    key: 3, title: 'Eliminate column 3 (Row Echelon Form)',
    prompt: 'Using pivot \\(a_{33}\\), zero out \\(a_{43}\\) below it. The matrix is now upper triangular — Row Echelon Form. Enter the resulting augmented matrix.',
    matrix: true,
  },
  {
    key: 4, title: 'Back-substitution',
    prompt: 'The system is upper triangular. Solve from the bottom up: \\(x_4\\) first, then \\(x_3, x_2, x_1\\) using \\(x_i = \\dfrac{b_i - \\sum_{j>i} a_{ij}\\,x_j}{a_{ii}}\\).',
    inputs: [{ key: 'x1', label: '\\(x_1\\)' }, { key: 'x2', label: '\\(x_2\\)' }, { key: 'x3', label: '\\(x_3\\)' }, { key: 'x4', label: '\\(x_4\\)' }],
  },
];

const MATRIX_STEPS_JORDAN = [
  {
    key: 1, title: 'Reduce pivot column 1',
    prompt: 'Goal: only the pivot \\(a_{11}\\) remains in column 1. For every other row apply \\(R_i \\leftarrow mR_1 - nR_i\\) with \\(m = a_{i1}\\), \\(n = a_{11}\\) to zero out column 1. Enter the resulting augmented matrix.',
    matrix: true,
  },
  {
    key: 2, title: 'Reduce pivot column 2',
    prompt: 'Eliminate column 2 in every row except the pivot row 2, using \\(R_i \\leftarrow mR_2 - nR_i\\). Enter the resulting augmented matrix.',
    matrix: true,
  },
  {
    key: 3, title: 'Reduce pivot column 3',
    prompt: 'Eliminate column 3 in every row except the pivot row 3. Enter the resulting augmented matrix.',
    matrix: true,
  },
  {
    key: 4, title: 'Reduce pivot column 4 (Reduced Row Echelon Form)',
    prompt: 'Eliminate column 4 in every row except the pivot row 4. The coefficient part is now the identity matrix — Reduced Row Echelon Form. Enter the resulting augmented matrix.',
    matrix: true,
  },
  {
    key: 5, title: 'Read off the solution',
    prompt: 'In Reduced Row Echelon Form every row reads \\(x_i = b_i\\) directly from the right-hand column. Enter \\(x_1, x_2, x_3, x_4\\).',
    inputs: [{ key: 'x1', label: '\\(x_1\\)' }, { key: 'x2', label: '\\(x_2\\)' }, { key: 'x3', label: '\\(x_3\\)' }, { key: 'x4', label: '\\(x_4\\)' }],
  },
];

const ITER_SETUP_PROMPT =
  'Rearrange each equation to isolate its diagonal variable, moving every other term to the right-hand side (each moved term <b>changes sign</b>): ' +
  '\\[ x_i = \\frac{b_i - \\sum_{j \\neq i} a_{ij}\\,x_j}{a_{ii}} \\] ' +
  'Enter the constant \\(b_i\\), the divisor \\(a_{ii}\\), and each coefficient exactly as it appears on the right-hand side (negated).';

const ITER_FINAL_STEPS = [
  { key: 1, title: 'Set up the equations', prompt: ITER_SETUP_PROMPT, setup: true },
  {
    key: 2, title: 'Iterations 1 and 2',
    prompt: 'From the initial guess \\(\\mathbf{x}^{(0)} = (0,0,0,0)\\), apply the iteration formula twice. In <b>Jacobi</b>, every component of iteration \\(k+1\\) uses only values from iteration \\(k\\); in <b>Gauss-Seidel</b>, each updated value is used immediately within the same sweep. Enter the values for iterations 1 and 2.',
    inputs: [
      { key: 'i1_x1', label: 'Iter 1 \\(x_1\\)' }, { key: 'i1_x2', label: 'Iter 1 \\(x_2\\)' },
      { key: 'i1_x3', label: 'Iter 1 \\(x_3\\)' }, { key: 'i1_x4', label: 'Iter 1 \\(x_4\\)' },
      { key: 'i2_x1', label: 'Iter 2 \\(x_1\\)' }, { key: 'i2_x2', label: 'Iter 2 \\(x_2\\)' },
      { key: 'i2_x3', label: 'Iter 2 \\(x_3\\)' }, { key: 'i2_x4', label: 'Iter 2 \\(x_4\\)' },
    ],
  },
  {
    key: 3, title: 'Iterations 3 and 5',
    prompt: 'Continue iterating and enter the values at iterations 3 and 5. Notice how the components move toward the exact solution.',
    inputs: [
      { key: 'i3_x1', label: 'Iter 3 \\(x_1\\)' }, { key: 'i3_x2', label: 'Iter 3 \\(x_2\\)' },
      { key: 'i3_x3', label: 'Iter 3 \\(x_3\\)' }, { key: 'i3_x4', label: 'Iter 3 \\(x_4\\)' },
      { key: 'i5_x1', label: 'Iter 5 \\(x_1\\)' }, { key: 'i5_x2', label: 'Iter 5 \\(x_2\\)' },
      { key: 'i5_x3', label: 'Iter 5 \\(x_3\\)' }, { key: 'i5_x4', label: 'Iter 5 \\(x_4\\)' },
    ],
  },
  {
    key: 4, title: 'Iteration 7',
    prompt: 'Enter the values at iteration 7.',
    inputs: [
      { key: 'i7_x1', label: 'Iter 7 \\(x_1\\)' }, { key: 'i7_x2', label: 'Iter 7 \\(x_2\\)' },
      { key: 'i7_x3', label: 'Iter 7 \\(x_3\\)' }, { key: 'i7_x4', label: 'Iter 7 \\(x_4\\)' },
    ],
  },
  {
    key: 5, title: 'Iteration \\(N\\) (convergence)',
    prompt: 'Keep iterating to the target iteration \\(N\\) shown in the problem. Because the matrix is strictly diagonally dominant, the method is guaranteed to converge — enter the converged values at iteration \\(N\\).',
    inputs: [
      { key: 'iN_x1', label: 'Iter \\(N\\) \\(x_1\\)' }, { key: 'iN_x2', label: 'Iter \\(N\\) \\(x_2\\)' },
      { key: 'iN_x3', label: 'Iter \\(N\\) \\(x_3\\)' }, { key: 'iN_x4', label: 'Iter \\(N\\) \\(x_4\\)' },
    ],
  },
];

function linearSystem(solver, title, description, icon, color, instructions, steps, iterative) {
  return {
    schemaVersion: 1,
    kind: 'linear-system',
    solver,
    config: { size: 4, iterative: !!iterative },
    instructions,
    steps,
  };
}

export const BUILTIN_ACTIVITIES = [
  {
    slug: 'cramers', title: "Cramer's Rule",
    description: 'Solve a 4×4 system by determinants — replace one column at a time and divide by det(A).',
    icon: '∇', color: '#7c3aed', kind: 'linear-system', sort_order: 1, topic: DEFAULT_TOPIC, usage_instructions: DEFAULT_USAGE,
    definition: linearSystem('cramers', "Cramer's Rule", 'Solve a 4×4 system by determinants — replace one column at a time and divide by det(A).', '∇', '#7c3aed',
      "Cramer's rule solves \\(A\\mathbf{x} = \\mathbf{b}\\) when \\(\\det(A) \\neq 0\\) by determinants:<ol><li>Compute \\(\\det(A)\\).</li><li>For each variable \\(x_i\\), replace column \\(i\\) of \\(A\\) with \\(\\mathbf{b}\\) to form \\(A_{x_i}\\).</li><li>Compute \\(\\det(A_{x_i})\\) and obtain \\[ x_i = \\frac{\\det(A_{x_i})}{\\det(A)}. \\]</li></ol>",
      CRAMERS_STEPS, false),
  },
  {
    slug: 'gaussian', title: 'Gaussian Elimination',
    description: 'Reduce the augmented matrix to Row Echelon Form with integer row operations, then back-substitute.',
    icon: '▽', color: '#2563eb', kind: 'linear-system', sort_order: 2, topic: DEFAULT_TOPIC, usage_instructions: DEFAULT_USAGE,
    definition: linearSystem('gaussian', 'Gaussian Elimination', 'Reduce the augmented matrix to Row Echelon Form with integer row operations, then back-substitute.', '▽', '#2563eb',
      'Gaussian elimination has two phases:<ol><li><b>Forward elimination</b> — use integer row operations of the form \\(R_j \\leftarrow mR_i - nR_j\\) to create zeros below each pivot, reaching <b>Row Echelon Form</b> (upper triangular).</li><li><b>Back-substitution</b> — solve from the last row upward: \\(x_i = \\frac{b_i - \\sum_{j>i} a_{ij}x_j}{a_{ii}}\\).</li></ol>',
      MATRIX_STEPS_GAUSSIAN, false),
  },
  {
    slug: 'gaussjordan', title: 'Gauss-Jordan Elimination',
    description: 'Reduce the augmented matrix all the way to Reduced Row Echelon Form and read off the solution.',
    icon: '⬢', color: '#0891b2', kind: 'linear-system', sort_order: 3, topic: DEFAULT_TOPIC, usage_instructions: DEFAULT_USAGE,
    definition: linearSystem('gaussjordan', 'Gauss-Jordan Elimination', 'Reduce the augmented matrix all the way to Reduced Row Echelon Form and read off the solution.', '⬢', '#0891b2',
      'Gauss-Jordan elimination extends Gaussian elimination: after forward elimination you keep going and <b>eliminate above every pivot as well</b> using \\(R_i \\leftarrow mR_j - nR_i\\), until the coefficient part is the identity matrix (<b>Reduced Row Echelon Form</b>). The solution \\(\\mathbf{x}\\) is then read directly from the right-hand column.',
      MATRIX_STEPS_JORDAN, false),
  },
  {
    slug: 'jacobi', title: 'Jacobi Iteration',
    description: 'Rearrange the system into fixed-point form and iterate to convergence (all values from the previous sweep).',
    icon: '↻', color: '#ea580c', kind: 'linear-system', sort_order: 4, topic: DEFAULT_TOPIC, usage_instructions: DEFAULT_USAGE,
    definition: linearSystem('jacobi', 'Jacobi Iteration', 'Rearrange the system into fixed-point form and iterate to convergence (all values from the previous sweep).', '↻', '#ea580c',
      'Rearrange each equation to isolate its diagonal variable, then iterate from the initial guess \\(\\mathbf{x}^{(0)} = (0,0,0,0)\\):<br><br>' +
      '\\[ x_i^{(k+1)} = \\frac{b_i - \\sum_{j \\neq i} a_{ij}\\,x_j^{(k)}}{a_{ii}} \\]<br>' +
      'In <b>Jacobi iteration</b> every component of sweep \\(k+1\\) is computed using only values from sweep \\(k\\) (the previous sweep). Because the matrix is strictly diagonally dominant, the sequence is guaranteed to converge.',
      ITER_FINAL_STEPS, true),
  },
  {
    slug: 'seidel', title: 'Gauss-Seidel Iteration',
    description: 'Rearrange the system into fixed-point form and iterate, using each newest value immediately.',
    icon: '⇄', color: '#16a34a', kind: 'linear-system', sort_order: 5, topic: DEFAULT_TOPIC, usage_instructions: DEFAULT_USAGE,
    definition: linearSystem('seidel', 'Gauss-Seidel Iteration', 'Rearrange the system into fixed-point form and iterate, using each newest value immediately.', '⇄', '#16a34a',
      'Rearrange each equation to isolate its diagonal variable, then iterate from the initial guess \\(\\mathbf{x}^{(0)} = (0,0,0,0)\\):<br><br>' +
      '\\[ x_i^{(k+1)} = \\frac{b_i - \\sum_{j < i} a_{ij}\\,x_j^{(k+1)} - \\sum_{j > i} a_{ij}\\,x_j^{(k)}}{a_{ii}} \\]<br>' +
      'In <b>Gauss-Seidel iteration</b> each updated component is used <b>immediately</b> within the same sweep, so it usually converges faster than Jacobi. Strict diagonal dominance guarantees convergence.',
      ITER_FINAL_STEPS, true),
  },
];
