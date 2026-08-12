// ============================================================
// E2E audit harness — exercises every module and both portals
// against the REAL Supabase backend via the Vercel handlers.
//
//   node --env-file=.env.local scripts/e2e-audit.js
//
// Creates an audit student, solves all 5 activities with the
// correct answers (computed from lib/solvers.js), tests forfeit,
// tab-switch persistence, uploads, and admin actions, then
// cleans up every row it created.
// ============================================================
import { supabase } from '../lib/db.js';
import { getSteps, matrixRowEquivalent, generateRandomProblem } from '../lib/solvers.js';
import authHandler from '../api/auth.js';
import adminHandler from '../api/admin.js';
import modulesHandler from '../api/modules.js';
import activitiesHandler from '../api/activities.js';

function call(handler, body) {
  return new Promise((resolve, reject) => {
    const res = {
      _status: 200,
      status(s) { this._status = s; return this; },
      setHeader() { return this; },
      json(data) { resolve({ status: this._status, data }); },
    };
    const req = { method: 'POST', body };
    try { Promise.resolve(handler(req, res)).catch(reject); } catch (e) { reject(e); }
  });
}

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log('  \u2705 ' + label); }
  else { fail++; console.log('  \u274c ' + label + (extra !== undefined ? ' \u2014 ' + JSON.stringify(extra) : '')); }
}
function strip(payload) {
  const o = { ...(payload || {}) };
  delete o.step_attempts; delete o.matrix_a; delete o.vector_b; delete o.submitted_answers;
  return o;
}

const SID = 'AUDIT-2026-0001';
const ADMIN = { username: 'adminjhundel', authPassword: 'jhundel1497' };
const TEST_PWD = 'audit123';
const TABS = 3;
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function solveAllSteps(slug, prob) {
  const steps = getSteps(slug, prob);
  const n = Object.keys(steps).length;
  let allOk = true;
  for (let s = 1; s <= n; s++) {
    const answers = {};
    answers[s] = Object.fromEntries(Object.entries(steps[s] || {}).map(([k, v]) => [k, String(v)]));
    const r = await call(modulesHandler, { action: 'validate', id: SID, method: slug, stepNum: s, answers });
    if (!(r.data.isCorrect && r.data.grade === 100)) { allOk = false; console.log('      step ' + s + ' -> ' + JSON.stringify(r.data)); }
  }
  return { n, allOk };
}

async function main() {
  console.log('E2E AUDIT \u2014 Numerical Solutions Lab (real backend)');
  console.log('Student ID under test: ' + SID);

  // Clean up any previous run.
  await supabase.from('accounts').delete().eq('id', SID);
  await supabase.from('accounts').delete().eq('id', 'AUDIT-ADMIN-1');
  await supabase.from('activities').delete().eq('slug', 'audit-quiz');

  console.log('\n== 1. REGISTER (self-service, pending) ==');
  let r = await call(authHandler, { action: 'register', id: SID, firstName: 'Audit', lastName: 'Student', password: TEST_PWD, email: 'audit@example.com' });
  ok(r.data.success && r.data.pending === true, 'register creates a pending account', r.data);

  console.log('\n== 2. ADMIN LOGIN + APPROVE ==');
  r = await call(adminHandler, { action: 'adminlogin', ...ADMIN });
  ok(r.status === 200 && r.data.success, 'admin login works', r.data && r.data.message);
  r = await call(adminHandler, { action: 'approve', ...ADMIN, id: SID, approve: 'true' });
  ok(r.data.success, 'admin approves the pending account', r.data);

  console.log('\n== 3. STUDENT LOGIN ==');
  r = await call(authHandler, { action: 'login', id: SID, password: TEST_PWD });
  ok(r.data.success && r.data.id === SID, 'student login works', r.data && r.data.message);
  const activities = r.data.activities || [];
  ok(activities.length === 5, 'catalog has 5 activities', activities.map(a => a.slug));

  console.log('\n== 4. SOLVE ALL 5 MODULES (correct answers, 1st-attempt 100%) ==');
  for (const a of activities) {
    const slug = a.slug;
    r = await call(modulesHandler, { action: 'start', id: SID, method: slug });
    ok(r.data.success && r.data.status === 'in-progress', 'start ' + slug, strip(r.data));
    const prob = { matrixA: r.data.matrixA, vectorB: r.data.vectorB, targetN: r.data.targetN };
    const { n, allOk } = await solveAllSteps(slug, prob);
    ok(allOk, 'all ' + n + ' steps correct on 1st attempt (' + slug + ')');
    // Submission WITHOUT a solution file must be rejected.
    const noFile = await call(modulesHandler, { action: 'finalize', id: SID, method: slug, answers: {}, tabSwitches: TABS });
    ok(!noFile.data.success && /upload/i.test(noFile.data.message || ''), 'finalize ' + slug + ' rejected without a solution file');
    // With a solution file it is accepted and scores 100%.
    r = await call(modulesHandler, { action: 'finalize', id: SID, method: slug, answers: {}, tabSwitches: TABS, fileData: PNG, oldName: 'solution.png', mimeType: 'image/png' });
    ok(r.data.success && r.data.score === 100, 'finalize ' + slug + ' = 100% with upload (tabSwitches=' + TABS + ')', strip(r.data));
  }

  console.log('\n== 5. FORFEIT via giveup records the partial score ==');
  // Admin reset must also remove the submission from the monitoring portal (scores).
  const { count: jacScoresBefore } = await supabase.from('scores').select('id', { count: 'exact', head: true }).eq('student_id', SID).ilike('method', 'jacobi');
  r = await call(adminHandler, { action: 'resetmodule', ...ADMIN, id: SID, method: 'jacobi' });
  ok(r.data.success, 'admin reset jacobi for retake', r.data);
  const { count: jacScoresAfter } = await supabase.from('scores').select('id', { count: 'exact', head: true }).eq('student_id', SID).ilike('method', 'jacobi');
  ok(jacScoresAfter === 0 && jacScoresBefore > 0, 'reset removes the submission from scores (' + jacScoresBefore + ' -> ' + jacScoresAfter + ')');
  r = await call(modulesHandler, { action: 'start', id: SID, method: 'jacobi' });
  ok(r.data.status === 'in-progress', 'start jacobi (fresh after reset)');
  const probJ = { matrixA: r.data.matrixA, vectorB: r.data.vectorB, targetN: r.data.targetN };
  const step1 = getSteps('jacobi', probJ)[1];
  const ans1 = {}; ans1[1] = Object.fromEntries(Object.entries(step1 || {}).map(([k, v]) => [k, String(v)]));
  let vres = await call(modulesHandler, { action: 'validate', id: SID, method: 'jacobi', stepNum: 1, answers: ans1 });
  ok(vres.data.isCorrect, 'jacobi step 1 validated correct');
  r = await call(modulesHandler, { action: 'giveup', id: SID, method: 'jacobi', answers: {}, tabSwitches: 5 });
  ok(r.data.success && r.data.score > 0 && r.data.score < 100, 'giveup records partial score ' + r.data.score, strip(r.data));
  ok(r.data.status === 'forfeited' || r.data.status === 'finished', 'giveup closes the attempt (forfeited after migration 0006)', r.data.status);
  const { data: jp } = await supabase.from('activity_progress').select('status').eq('student_id', SID).eq('activity', 'jacobi').maybeSingle();
  ok(jp && (jp.status === 'Forfeited' || jp.status === 'Finished'), 'activity progress closed (Forfeited after migration 0006)', jp && jp.status);

  console.log('\n== 6. NO RESUME \u2014 leaving forfeits on next start ==');
  r = await call(modulesHandler, { action: 'start', id: SID, method: 'jacobi' });
  ok(r.data.status === 'finished', 'start after forfeit returns finished (no resume)', r.data);
  // Fresh seidel attempt, then re-start it to prove auto-forfeit of the open one.
  r = await call(adminHandler, { action: 'resetmodule', ...ADMIN, id: SID, method: 'seidel' });
  ok(r.data.success, 'admin reset seidel for forfeit-on-start test', r.data);
  r = await call(modulesHandler, { action: 'start', id: SID, method: 'seidel' });
  ok(r.data.status === 'in-progress', 'start seidel (in-progress)');
  r = await call(modulesHandler, { action: 'start', id: SID, method: 'seidel' });
  ok(r.data.status === 'finished', 're-start seidel auto-forfeits the open attempt', r.data);

  console.log('\n== 7. UPLOAD (PNG) stored + public URL ==');
  r = await call(adminHandler, { action: 'resetmodule', ...ADMIN, id: SID, method: 'cramers' });
  ok(r.data.success, 'admin reset cramers for upload test', r.data);
  r = await call(modulesHandler, { action: 'start', id: SID, method: 'cramers' });
  ok(r.data.status === 'in-progress', 'start cramers after reset');
  const probC = { matrixA: r.data.matrixA, vectorB: r.data.vectorB, targetN: r.data.targetN };
  const { allOk: cOk } = await solveAllSteps('cramers', probC);
  ok(cOk, 'cramers steps solved for upload');
  r = await call(modulesHandler, { action: 'finalize', id: SID, method: 'cramers', answers: {}, tabSwitches: 1, fileData: PNG, oldName: 'solution.png', mimeType: 'image/png' });
  ok(r.data.success && r.data.fileUrl && /^https?:\/\//.test(r.data.fileUrl), 'upload stored + public URL returned', r.data.fileUrl);

  console.log('\n== 8. ADMIN ACTIONS ==');
  r = await call(adminHandler, { action: 'add', ...ADMIN, id: 'AUDIT-ADMIN-1', firstName: 'Extra', lastName: 'Admin', email: '', role: 'admin', password: 'extra123' });
  ok(r.data.success, 'admin adds a second admin account', r.data);
  r = await call(adminHandler, { action: 'adminlogin', username: 'AUDIT-ADMIN-1', authPassword: 'extra123' });
  ok(r.data.success, 'new admin logs in with plain password', r.data && r.data.message);
  r = await call(adminHandler, { action: 'resetpwd', ...ADMIN, id: SID, password: 'newpass123' });
  ok(r.data.success, 'admin resets student password', r.data);
  r = await call(authHandler, { action: 'login', id: SID, password: 'newpass123' });
  ok(r.data.success, 'student logs in with the reset password', r.data && r.data.message);
  r = await call(adminHandler, {
    action: 'addactivity', ...ADMIN, slug: 'audit-quiz', title: 'Audit Quiz', description: 'temporary',
    icon: '?', color: '#000', kind: 'quiz',
    definition: { kind: 'quiz', config: {}, steps: [{ key: 1, title: 'Q', prompt: 'P', inputs: [{ key: 'q1', label: 'A', type: 'number', expected: '5', tolerance: 0.05 }] }] },
  });
  ok(r.data.success, 'admin adds a quiz activity', r.data);
  r = await call(adminHandler, { action: 'archiveactivity', ...ADMIN, slug: 'audit-quiz', archive: true });
  ok(r.data.success, 'admin archives activity');
  r = await call(adminHandler, { action: 'archiveactivity', ...ADMIN, slug: 'audit-quiz', archive: false });
  ok(r.data.success, 'admin restores activity');

  // Flexible kind: a custom (non-linear, non-quiz) activity works end-to-end.
  // (Gated on migration 0006 relaxing the activities_kind constraint.)
  r = await call(adminHandler, {
    action: 'addactivity', ...ADMIN, slug: 'audit-lecture', title: 'Audit Lecture', description: 'temporary',
    icon: '?', color: '#000', kind: 'Lecture',
    definition: { kind: 'Lecture', config: {}, steps: [
      { key: 1, title: 'Read', prompt: 'Read the notes.', inputs: [] },
      { key: 2, title: 'Check', prompt: 'What is 2 + 2?', inputs: [{ key: 'q1', label: 'Answer', type: 'number', expected: '4', tolerance: 0.05 }] },
    ] },
  });
  if (r.data.success) {
    ok(true, 'admin adds a custom-kind activity (Lecture)');
    await call(adminHandler, { action: 'resetmodule', ...ADMIN, id: SID, method: 'audit-lecture' });
    r = await call(modulesHandler, { action: 'start', id: SID, method: 'audit-lecture' });
    ok(r.data.status === 'in-progress', 'custom-kind activity starts');
    r = await call(modulesHandler, { action: 'validate', id: SID, method: 'audit-lecture', stepNum: 1, answers: {} });
    ok(r.data.isCorrect, 'informational step is auto-correct', r.data);
    r = await call(modulesHandler, { action: 'validate', id: SID, method: 'audit-lecture', stepNum: 2, answers: { 2: { q1: '4' } } });
    ok(r.data.isCorrect, 'custom-kind question validates (quiz-style)', r.data);
  } else {
    // Migration 0006 not applied yet — custom kinds are gated on the schema.
    ok(/constraint|kind/i.test(r.data.message || ''), 'custom kind gated on migration 0006 — apply supabase/migrations/0006_forfeited.sql', r.data.message);
  }

  console.log('\n== 9. TAB-SWITCH COUNTER PERSISTED ==');
  const { data: scores } = await supabase.from('scores').select('tab_switches').eq('student_id', SID).order('id', { ascending: false }).limit(8);
  ok((scores || []).some(s => Number(s.tab_switches) === TABS), 'tab_switches persisted on scores', scores);

  console.log('\n== 10. ADMIN DATA PAYLOAD (portal) ==');
  r = await call(adminHandler, { action: 'data', ...ADMIN });
  const d = r.data.data || {};
  ok(r.data.success && d.accounts && d.attempts && d.scores, 'portal payload complete');
  ok(Array.isArray(d.accounts[0]) && d.accounts[0].length === 12, 'accounts rows expose 12 fields (plain password + avatar)', d.accounts && d.accounts[0] && d.accounts[0].length);
  ok(Array.isArray(d.scores[0]) && d.scores[0].length === 8, 'scores rows expose 8 fields (incl. tab switches)', d.scores && d.scores[0] && d.scores[0].length);
  ok(Array.isArray(d.attempts[0]) && d.attempts[0].length === 13, 'attempts rows expose 13 fields (incl. tab switches)', d.attempts && d.attempts[0] && d.attempts[0].length);

  console.log('\n== 11. MATRIX ROW INTEGRITY (zero-row must be rejected) ==');
  const rowKeys = ['r0c0', 'r0c1', 'r0c2', 'r0c3', 'r0B'];
  const exactRow = { r0c0: '21', r0c1: '2', r0c2: '0', r0c3: '1', r0B: '14' };
  const zeroRow = { r0c0: '0', r0c1: '0', r0c2: '0', r0c3: '0', r0B: '0' };
  ok(matrixRowEquivalent(exactRow, exactRow, rowKeys) === true, 'exact row is accepted');
  ok(matrixRowEquivalent(exactRow, { r0c0: '42', r0c1: '4', r0c2: '0', r0c3: '2', r0B: '28' }, rowKeys) === true, 'non-zero scalar multiple (2x) accepted');
  ok(matrixRowEquivalent(exactRow, zeroRow, rowKeys) === false, 'all-zero row is REJECTED');

  console.log('\n== 12. PROBLEM GENERATOR (exact vs iterative) + SETUP SIGN CHANGE ==');
  const exP = generateRandomProblem('audit|exact|1', 'exact');
  const itP = generateRandomProblem('audit|iterative|1', 'iterative');
  const strictlyDominant = (m) => m.every((row, i) => Math.abs(row[i]) > row.reduce((s, v, j) => s + (j === i ? 0 : Math.abs(v)), 0));
  ok(strictlyDominant(itP.matrixA), 'iterative matrix is strictly diagonally dominant');
  ok(!strictlyDominant(exP.matrixA), 'exact matrix is NOT forced to be diagonally dominant');
  // Expert-audit improvement: exact solutions must stay hand-computable (|x_i| <= 25).
  const exSol = getSteps('gaussian', exP)[4];
  ok(['x1', 'x2', 'x3', 'x4'].every((k) => Math.abs(exSol[k]) <= 25), 'exact solution is reasonably sized (<= 25)', exSol);
  const setup = getSteps('jacobi', itP)[1];
  ok(Math.abs(Number(setup.eq_r0_x1) - (-itP.matrixA[0][1])) < 1e-9, 'setup coefficients are NEGATED (transposed to the other side)');
  ok(Math.abs(Number(setup.eq_r0_C) - itP.vectorB[0]) < 1e-9, 'setup constant is b_i');

  console.log('\n== 13. FORGOT + RESET PASSWORD (Brevo email flow) ==');
  r = await call(authHandler, { action: 'forgot', q: SID });
  ok(r.data.success === true, 'forgot password issues a reset token', r.data);
  const { data: pr } = await supabase.from('password_resets').select('*').eq('account_id', SID).order('id', { ascending: false }).limit(1).maybeSingle();
  ok(!!pr && !pr.used, 'reset token stored (unused)', !!pr);
  if (pr) {
    r = await call(authHandler, { action: 'resetpassword', token: pr.token, id: SID, password: 'reset789' });
    ok(r.data.success, 'reset password with token', r.data);
    r = await call(authHandler, { action: 'login', id: SID, password: 'reset789' });
    ok(r.data.success, 'student logs in with the reset password', r.data && r.data.message);
  }

  console.log('\n== 14. PROFILE + AVATAR + CHANGE PASSWORD ==');
  r = await call(authHandler, { action: 'updateprofile', id: SID, password: 'reset789', firstName: 'Audit2', lastName: 'Renamed', email: 'audit@example.com' });
  ok(r.data.success && r.data.firstName === 'Audit2', 'update profile (name/email)', r.data);
  r = await call(authHandler, { action: 'uploadavatar', id: SID, password: 'reset789', fileData: PNG, oldName: 'me.png', mimeType: 'image/png' });
  // Free-tier storage can occasionally rate-limit during the audit's upload burst — retry once.
  if (!(r.data && r.data.success)) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    r = await call(authHandler, { action: 'uploadavatar', id: SID, password: 'reset789', fileData: PNG, oldName: 'me.png', mimeType: 'image/png' });
  }
  ok(r.data.success && /^https?:\/\//.test(r.data.avatarUrl || ''), 'avatar uploaded + URL set', r.data.avatarUrl);
  r = await call(authHandler, { action: 'changepassword', id: SID, currentPassword: 'reset789', newPassword: 'final321' });
  ok(r.data.success, 'change password from profile', r.data);
  r = await call(authHandler, { action: 'login', id: SID, password: 'final321' });
  ok(r.data.success, 'student logs in with the changed password', r.data && r.data.message);

  console.log('\n== 15. STOP TIMER (after last step) ==');
  r = await call(adminHandler, { action: 'resetmodule', ...ADMIN, id: SID, method: 'jacobi' });
  await call(modulesHandler, { action: 'start', id: SID, method: 'jacobi' });
  r = await call(modulesHandler, { action: 'stoptimer', id: SID, method: 'jacobi' });
  ok(r.data.success, 'stop timer on an open attempt', r.data);
  const { data: attStopped } = await supabase.from('attempts').select('timer_stopped_at').eq('student_id', SID).eq('method', 'jacobi').order('id', { ascending: false }).limit(1).maybeSingle();
  ok(!!attStopped && !!attStopped.timer_stopped_at, 'timer_stopped_at persisted', attStopped && attStopped.timer_stopped_at);
  await call(modulesHandler, { action: 'giveup', id: SID, method: 'jacobi', answers: {} });

  console.log('\n== 16. PRACTICE MODE (stored separately, NOT graded) ==');
  const { count: scoresBefore } = await supabase.from('scores').select('id', { count: 'exact', head: true }).eq('student_id', SID).eq('method', 'CRAMERS');
  r = await call(modulesHandler, { action: 'practice-start', id: SID, method: 'cramers' });
  ok(r.data.success && r.data.status === 'practice' && !!r.data.matrixA, 'practice-start returns a fresh problem', !!r.data.matrixA);
  const pp = { matrixA: r.data.matrixA, vectorB: r.data.vectorB, targetN: r.data.targetN };
  // Every practice start must give a different problem (unseeded Math.random).
  const p2 = await call(modulesHandler, { action: 'practice-start', id: SID, method: 'cramers' });
  ok(!!p2.data.matrixA && JSON.stringify(p2.data.matrixA) !== JSON.stringify(pp.matrixA), 'practice problems are different each time', !!p2.data.matrixA);
  const pSteps = getSteps('cramers', pp);
  const pAns = {};
  let pOk = true;
  for (let s = 1; s <= 5; s++) {
    pAns[s] = Object.fromEntries(Object.entries(pSteps[s] || {}).map(([k, v]) => [k, String(v)]));
    const pv = await call(modulesHandler, { action: 'practice-validate', id: SID, method: 'cramers', stepNum: s, answers: pAns, matrixA: pp.matrixA, vectorB: pp.vectorB, targetN: pp.targetN });
    if (!pv.data.isCorrect || !pv.data.correctValues) pOk = false;
  }
  ok(pOk, 'practice-validate works and returns correct values (guess feature)');
  r = await call(modulesHandler, { action: 'practice-finish', id: SID, method: 'cramers', answers: pAns, matrixA: pp.matrixA, vectorB: pp.vectorB, targetN: pp.targetN });
  ok(r.data.success && r.data.score === 100, 'practice-finish scores 100%', r.data);
  const { data: prac } = await supabase.from('practice_attempts').select('*').eq('student_id', SID).eq('activity', 'cramers').maybeSingle();
  ok(!!prac && prac.score === 100, 'practice_attempts row created', !!prac);
  const { count: scoresAfter } = await supabase.from('scores').select('id', { count: 'exact', head: true }).eq('student_id', SID).eq('method', 'CRAMERS');
  ok(scoresBefore === scoresAfter, 'practice does NOT add to real scores (' + scoresBefore + ' vs ' + scoresAfter + ')');

  console.log('\n== 17. REVIEWS + MODERATION ==');
  r = await call(authHandler, { action: 'submitreview', id: SID, rating: 5, comment: 'Great app for practice!' });
  ok(r.data.success, 'submit a review', r.data);
  r = await call(authHandler, { action: 'listreviews' });
  ok(r.data.success && (r.data.reviews || []).some((x) => x.name === 'Audit2 Renamed'), 'review listed with student name');
  const { data: rev } = await supabase.from('reviews').select('id').eq('student_id', SID).order('id', { ascending: false }).limit(1).maybeSingle();
  if (rev) {
    r = await call(adminHandler, { action: 'deletereview', ...ADMIN, id: rev.id });
    ok(r.data.success, 'admin deletes a review', r.data);
  }

  console.log('\n== 18. ACTIVITY TOPIC + USAGE INSTRUCTIONS ==');
  r = await call(activitiesHandler, { action: 'list', id: SID });
  ok(r.data.success && (r.data.activities || []).every((a) => a.topic), 'activities expose a topic', (r.data.activities || [])[0] && (r.data.activities || [])[0].topic);
  ok((r.data.activities || []).every((a) => typeof a.usage_instructions === 'string'), 'activities expose usage instructions');

  console.log('\n== CLEANUP ==');
  await supabase.from('accounts').delete().eq('id', SID);
  await supabase.from('accounts').delete().eq('id', 'AUDIT-ADMIN-1');
  await supabase.from('activities').delete().eq('slug', 'audit-quiz');
  await supabase.from('activities').delete().eq('slug', 'audit-lecture');
  // Storage objects are not cascade-deleted — remove them explicitly (incl. avatar).
  const { data: objs } = await supabase.storage.from('lab-files').list(SID);
  for (const o of (objs || [])) await supabase.storage.from('lab-files').remove([SID + '/' + o.name]);
  const { data: avs } = await supabase.storage.from('lab-files').list('avatars');
  for (const o of (avs || [])) { if (String(o.name).startsWith(SID + '_')) await supabase.storage.from('lab-files').remove(['avatars/' + o.name]); }
  console.log('  cleaned up audit student + admin + activity + storage');

  console.log('\n===== RESULT: ' + pass + ' passed, ' + fail + ' failed =====');
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error('HARNESS ERROR:', e); process.exit(2); });
