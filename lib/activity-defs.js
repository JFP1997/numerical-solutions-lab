// ============================================================
// Built-in activity definitions for the Numerical Solutions LMS.
//
// These follow ACTIVITY-SCHEMA.md — the same JSON format that any
// AI (Gemini, ChatGPT, etc.) can be asked to produce when an
// instructor adds a new activity. Step `key`s MUST match the keys
// emitted by the solver engine (see lib/solvers.js) for
// 'linear-system' activities.
// ============================================================

const CRAMERS_STEPS = [
  {
    key: 1, title: 'Compute \\(\\det(A)\\)',
    prompt: 'Compute the determinant of the coefficient matrix \\(A\\) and enter it below.',
    inputs: [{ key: 'detA', label: '\\(\\det(A)\\)' }],
  },
  {
    key: 2, title: 'Compute \\(\\det(A_{x_1})\\) and \\(x_1\\)',
    prompt: 'Replace column 1 of \\(A\\) with \\(\\mathbf{b}\\) to form \\(A_{x_1}\\). Compute its determinant, then \\(x_1 = \\det(A_{x_1})/\\det(A)\\).',
    inputs: [{ key: 'detA1', label: '\\(\\det(A_{x_1})\\)' }, { key: 'x1', label: '\\(x_1\\)' }],
  },
  {
    key: 3, title: 'Compute \\(\\det(A_{x_2})\\) and \\(x_2\\)',
    prompt: 'Replace column 2 of \\(A\\) with \\(\\mathbf{b}\\) to form \\(A_{x_2}\\). Compute its determinant, then \\(x_2 = \\det(A_{x_2})/\\det(A)\\).',
    inputs: [{ key: 'detA2', label: '\\(\\det(A_{x_2})\\)' }, { key: 'x2', label: '\\(x_2\\)' }],
  },
  {
    key: 4, title: 'Compute \\(\\det(A_{x_3})\\) and \\(x_3\\)',
    prompt: 'Replace column 3 of \\(A\\) with \\(\\mathbf{b}\\) to form \\(A_{x_3}\\). Compute its determinant, then \\(x_3 = \\det(A_{x_3})/\\det(A)\\).',
    inputs: [{ key: 'detA3', label: '\\(\\det(A_{x_3})\\)' }, { key: 'x3', label: '\\(x_3\\)' }],
  },
  {
    key: 5, title: 'Compute \\(\\det(A_{x_4})\\) and \\(x_4\\)',
    prompt: 'Replace column 4 of \\(A\\) with \\(\\mathbf{b}\\) to form \\(A_{x_4}\\). Compute its determinant, then \\(x_4 = \\det(A_{x_4})/\\det(A)\\).',
    inputs: [{ key: 'detA4', label: '\\(\\det(A_{x_4})\\)' }, { key: 'x4', label: '\\(x_4\\)' }],
  },
];

const MATRIX_STEPS_GAUSSIAN = [
  { key: 1, title: 'Eliminate column 1', prompt: 'Use integer row operations \\(mR_{pivot} - nR_{target}\\) to zero out the entries below the pivot in column 1. Enter the resulting augmented matrix \\([A \\mid \\mathbf{b}]\\).', matrix: true },
  { key: 2, title: 'Eliminate column 2', prompt: 'Zero out the entries below the pivot in column 2. Enter the resulting augmented matrix.', matrix: true },
  { key: 3, title: 'Eliminate column 3 (Row Echelon Form)', prompt: 'Zero out the entry below the pivot in column 3 to reach Row Echelon Form. Enter the resulting augmented matrix.', matrix: true },
  {
    key: 4, title: 'Back-substitution',
    prompt: 'Solve the upper-triangular system from the bottom up: \\(x_4\\), then \\(x_3\\), \\(x_2\\), \\(x_1\\).',
    inputs: [{ key: 'x1', label: '\\(x_1\\)' }, { key: 'x2', label: '\\(x_2\\)' }, { key: 'x3', label: '\\(x_3\\)' }, { key: 'x4', label: '\\(x_4\\)' }],
  },
];

const MATRIX_STEPS_JORDAN = [
  { key: 1, title: 'Reduce pivot column 1', prompt: 'Use integer row operations \\(mR_{pivot} - nR_{target}\\) to zero out column 1 except the pivot. Enter the resulting augmented matrix.', matrix: true },
  { key: 2, title: 'Reduce pivot column 2', prompt: 'Zero out column 2 except the pivot. Enter the resulting augmented matrix.', matrix: true },
  { key: 3, title: 'Reduce pivot column 3', prompt: 'Zero out column 3 except the pivot. Enter the resulting augmented matrix.', matrix: true },
  { key: 4, title: 'Reduce pivot column 4', prompt: 'Zero out column 4 except the pivot to obtain reduced row echelon form. Enter the resulting augmented matrix.', matrix: true },
  {
    key: 5, title: 'Read off the solution',
    prompt: 'In reduced row echelon form the diagonal entries are 1, so read \\(x_1,\\dots,x_4\\) directly from the right-hand column.',
    inputs: [{ key: 'x1', label: '\\(x_1\\)' }, { key: 'x2', label: '\\(x_2\\)' }, { key: 'x3', label: '\\(x_3\\)' }, { key: 'x4', label: '\\(x_4\\)' }],
  },
];

const ITER_SETUP_PROMPT =
  'Rearrange each equation to isolate the diagonal variable: \\( x_i = \\dfrac{C_i - \\sum_{j \\neq i} a_{ij}\\,x_j}{a_{ii}} \\). Enter the constant \\(C_i\\), the divisor \\(a_{ii}\\), and the other coefficients for each row.';

const ITER_FINAL_STEPS = [
  { key: 1, title: 'Set up the equations', prompt: ITER_SETUP_PROMPT, setup: true },
  {
    key: 2, title: 'Iterations 1 and 2',
    prompt: 'Perform two iterations of the iterative method from the initial guess \\(\\mathbf{x}^{(0)} = (0,0,0,0)\\). Enter the values for iterations 1 and 2.',
    inputs: [
      { key: 'i1_x1', label: 'Iter 1 \\(x_1\\)' }, { key: 'i1_x2', label: 'Iter 1 \\(x_2\\)' },
      { key: 'i1_x3', label: 'Iter 1 \\(x_3\\)' }, { key: 'i1_x4', label: 'Iter 1 \\(x_4\\)' },
      { key: 'i2_x1', label: 'Iter 2 \\(x_1\\)' }, { key: 'i2_x2', label: 'Iter 2 \\(x_2\\)' },
      { key: 'i2_x3', label: 'Iter 2 \\(x_3\\)' }, { key: 'i2_x4', label: 'Iter 2 \\(x_4\\)' },
    ],
  },
  {
    key: 3, title: 'Iterations 3 and 5',
    prompt: 'Continue iterating. Enter the values for iterations 3 and 5.',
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
    prompt: 'Continue until the values converge at the target iteration \\(N\\) shown in the problem. Enter the converged values at iteration \\(N\\).',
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
    description: 'Solve a 4×4 system using determinants of matrices formed by replacing one column at a time.',
    icon: '∇', color: '#7c3aed', kind: 'linear-system', sort_order: 1,
    definition: linearSystem('cramers', "Cramer's Rule", "Solve a 4×4 system using determinants of matrices formed by replacing one column at a time.", '∇', '#7c3aed',
      "Use **Cramer's rule**: for the coefficient matrix \\(A\\) and right-hand side \\(\\mathbf{b}\\), first compute \\(\\det(A)\\). Then for each variable \\(x_i\\), replace column \\(i\\) of \\(A\\) with \\(\\mathbf{b}\\) to form \\(A_{x_i}\\), compute \\(\\det(A_{x_i})\\), and obtain \\(x_i = \\det(A_{x_i})/\\det(A)\\).",
      CRAMERS_STEPS, false),
  },
  {
    slug: 'gaussian', title: 'Gaussian Elimination',
    description: 'Reduce the augmented matrix to Row Echelon Form with integer row operations, then back-substitute.',
    icon: '▽', color: '#2563eb', kind: 'linear-system', sort_order: 2,
    definition: linearSystem('gaussian', 'Gaussian Elimination', 'Reduce the augmented matrix to Row Echelon Form with integer row operations, then back-substitute.', '▽', '#2563eb',
      'Perform **forward elimination** using integer row operations of the form \\(mR_{pivot} - nR_{target}\\) to reach Row Echelon Form (zeros below each pivot), then solve by **back-substitution**.',
      MATRIX_STEPS_GAUSSIAN, false),
  },
  {
    slug: 'gaussjordan', title: 'Gauss-Jordan Elimination',
    description: 'Reduce the augmented matrix all the way to Reduced Row Echelon Form and read off the solution.',
    icon: '⬢', color: '#0891b2', kind: 'linear-system', sort_order: 3,
    definition: linearSystem('gaussjordan', 'Gauss-Jordan Elimination', 'Reduce the augmented matrix all the way to Reduced Row Echelon Form and read off the solution.', '⬢', '#0891b2',
      'Perform **Gauss-Jordan elimination**: eliminate each pivot column above and below the pivot using \\(mR_{pivot} - nR_{target}\\) until the matrix is in Reduced Row Echelon Form, then read off \\(\\mathbf{x}\\) directly.',
      MATRIX_STEPS_JORDAN, false),
  },
  {
    slug: 'jacobi', title: 'Jacobi Iteration',
    description: 'Rearrange the system into fixed-point form and iterate to convergence.',
    icon: '↻', color: '#ea580c', kind: 'linear-system', sort_order: 4,
    definition: linearSystem('jacobi', 'Jacobi Iteration', 'Rearrange the system into fixed-point form and iterate to convergence.', '↻', '#ea580c',
      'Rearrange each equation to solve for its diagonal variable (the **Jacobi** form), then iterate from \\(\\mathbf{x}^{(0)} = (0,0,0,0)\\). In Jacobi iteration, iteration \\(k+1\\) uses only values from iteration \\(k\\).',
      ITER_FINAL_STEPS, true),
  },
  {
    slug: 'seidel', title: 'Gauss-Seidel Iteration',
    description: 'Rearrange the system into fixed-point form and iterate using the newest values immediately.',
    icon: '⇄', color: '#16a34a', kind: 'linear-system', sort_order: 5,
    definition: linearSystem('seidel', 'Gauss-Seidel Iteration', 'Rearrange the system into fixed-point form and iterate using the newest values immediately.', '⇄', '#16a34a',
      'Rearrange each equation to solve for its diagonal variable (the **Gauss-Seidel** form), then iterate from \\(\\mathbf{x}^{(0)} = (0,0,0,0)\\). In Gauss-Seidel, each updated component is used immediately in the same sweep.',
      ITER_FINAL_STEPS, true),
  },
];
