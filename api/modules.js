// /api/modules — start, validate, finalize, giveup, result
// Activity-driven, with strict attempt rules:
//   * each step allows up to 3 attempts (grades 100 / 75 / 60, 0 on 3rd fail)
//   * on the 3rd failed attempt the correct values are revealed and the next
//     step unlocks
//   * a 20-minute countdown (configurable) locks unfinished steps at 0
//   * a student cannot start another activity while one is in progress
//   * uploaded solutions must be PDF or images only
//   * finished attempts expose a full per-step review (student vs correct)
import { supabase, json, envReady } from '../lib/db.js';
import { generateRandomProblem, getSteps, compareStep, validateQuizStep, validateAllSteps, validateQuizSteps } from '../lib/solvers.js';
import { driveConfigured, uploadToDrive } from '../lib/drive.js';

const SOLVERS = { cramers: 1, gaussian: 1, gaussjordan: 1, jacobi: 1, seidel: 1 };
const DEFAULT_GRADES = [100, 75, 60];
const DEFAULT_ATTEMPT_LIMIT = 3;
const DEFAULT_TIME_LIMIT_MIN = 20;
// PDF + every common image format (incl. HEIC/HEIF, TIFF, BMP, SVG, AVIF, ICO).
const ALLOWED_UPLOAD = ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'heic', 'heif', 'svg', 'avif', 'ico', 'img'];

async function getAccount(id) {
  const { data } = await supabase.from('accounts').select('*').eq('id', id.trim()).maybeSingle();
  return data;
}

async function getActivity(slug) {
  const { data } = await supabase.from('activities').select('*').eq('slug', slug.trim()).maybeSingle();
  return data;
}

async function getLatestAttempt(id, method) {
  const { data } = await supabase
    .from('attempts').select('*').eq('student_id', id.trim()).eq('method', method)
    .order('id', { ascending: false }).limit(1).maybeSingle();
  return data;
}

async function getOpenAttempt(id, method) {
  const { data } = await supabase
    .from('attempts').select('*').eq('student_id', id.trim()).eq('method', method).eq('status', 'in-progress')
    .order('id', { ascending: false }).limit(1).maybeSingle();
  return data;
}

async function setProgress(id, slug, status, score) {
  const payload = { student_id: id, activity: slug, status, updated_at: new Date().toISOString() };
  if (score != null) payload.score = score;
  let { error } = await supabase.from('activity_progress').upsert(payload, { onConflict: 'student_id,activity' });
  // Graceful fallback before migration 0006: 'Forfeited' -> 'Finished'.
  if (error && status === 'Forfeited') {
    payload.status = 'Finished';
    error = (await supabase.from('activity_progress').upsert(payload, { onConflict: 'student_id,activity' })).error;
  }
  return error;
}

async function bumpAttemptCount(id, slug) {
  const { data } = await supabase.from('activity_progress')
    .select('attempt_count').eq('student_id', id).eq('activity', slug).maybeSingle();
  const next = ((data && data.attempt_count != null ? Number(data.attempt_count) : 0) + 1);
  await supabase.from('activity_progress').upsert({
    student_id: id, activity: slug, attempt_count: next, updated_at: new Date().toISOString(),
  }, { onConflict: 'student_id,activity' });
  return next;
}

// Closes an unfinished attempt by recording whatever score was accumulated so
// far (from the stored per-step grades). Used when a student leaves/logs out
// mid-module — the attempt is FORFEITED, never resumed.
async function forfeitOpenAttempt(open, acc, def) {
  const id = open.student_id;
  const slug = open.method;
  const attempts = open.step_attempts || {};
  const breakdown = buildBreakdown(def, attempts);
  const score = computeScore(breakdown.map((b) => b.grade), (def.steps || []).length);
  const patch = { finished_at: new Date().toISOString(), score };
  let { error } = await supabase.from('attempts').update({ ...patch, status: 'forfeited' }).eq('id', open.id);
  // Fallback before migration 0006 allows 'forfeited'.
  if (error) error = (await supabase.from('attempts').update({ ...patch, status: 'finished' }).eq('id', open.id)).error;
  if (!error) {
    await supabase.from('scores').insert({
      student_id: id,
      last_name: acc.last_name,
      first_name: acc.first_name,
      method: slug.toUpperCase(),
      score,
      file_url: open.file_url || 'No File Uploaded',
      tab_switches: open.tab_switches || 0,
    });
    await setProgress(id, slug, 'Forfeited', score);
  }
  return score;
}

function actConfig(def) {
  const c = (def && def.config) || {};
  return {
    grades: Array.isArray(c.attemptGrades) && c.attemptGrades.length ? c.attemptGrades : DEFAULT_GRADES,
    limit: Number(c.attemptLimit) || DEFAULT_ATTEMPT_LIMIT,
    timeLimitMin: Number(c.timeLimitMinutes) || DEFAULT_TIME_LIMIT_MIN,
  };
}

function deadlineIso(startedAt, timeLimitMin) {
  return new Date(new Date(startedAt).getTime() + timeLimitMin * 60000).toISOString();
}

function isExpired(startedAt, timeLimitMin) {
  return Date.now() > new Date(startedAt).getTime() + timeLimitMin * 60000;
}

function stepState(map, key) {
  const s = (map && map[key]) || {};
  return { attempts: Number(s.attempts) || 0, status: s.status || 'not-started', grade: Number(s.grade) || 0 };
}

function trueAnswers(kind, def, solver, prob, stepNum) {
  if (kind !== 'linear-system') {
    const step = (def.steps || []).find((x) => Number(x.key) === Number(stepNum));
    const out = {};
    ((step && step.inputs) || []).forEach((inp) => { out[inp.key] = String(inp.expected ?? ''); });
    if (!Object.keys(out).length) out.__info = true; // informational step = trivially correct
    return out;
  }
  return getSteps(solver, prob)[stepNum] || {};
}

function computeScore(grades, totalSteps) {
  if (!totalSteps) return 0;
  const sum = (grades || []).reduce((a, b) => a + (Number(b) || 0), 0);
  return Math.round(sum / totalSteps);
}

function buildBreakdown(def, attempts) {
  const steps = (def && def.steps) || [];
  const total = steps.length;
  const stepPoints = total ? Math.round((100 / total) * 100) / 100 : 0;
  return steps.map((s) => {
    const st = stepState(attempts, s.key);
    return {
      step: s.key,
      status: st.status,
      attempts: st.attempts,
      grade: st.grade,
      earned: Math.round((st.grade / 100) * stepPoints * 100) / 100,
      total: stepPoints,
      fraction: st.grade,
      isCorrect: st.grade > 0,
    };
  });
}

function quizOk(inp, val) {
  const v = String(val ?? '').trim();
  if (v === '') return false;
  if (inp.type === 'choice') return v === String(inp.expected ?? '');
  if (inp.type === 'number') {
    const num = parseFloat(v), exp = parseFloat(inp.expected);
    if (isNaN(num) || isNaN(exp)) return false;
    const tol = inp.tolerance != null ? Number(inp.tolerance) : 0.05;
    return Math.abs(num - exp) <= tol;
  }
  return v.toLowerCase() === String(inp.expected ?? '').toLowerCase();
}

function buildReview(kind, def, solver, prob, answers, attempts) {
  const steps = [];
  for (const step of (def && def.steps) || []) {
    const s = Number(step.key);
    const st = stepState(attempts, s);
    const stud = (answers && answers[s]) || {};
    const cells = {};
    if (kind !== 'linear-system') {
      for (const inp of (step.inputs || [])) {
        const sv = String(stud[inp.key] ?? '');
        cells[inp.key] = { student: sv, correct: String(inp.expected ?? ''), isCorrect: quizOk(inp, sv) };
      }
      if (!Object.keys(cells).length) cells.__info = { student: '', correct: '', isCorrect: true };
    } else {
      const to = getSteps(solver, prob)[s] || {};
      for (const k in to) {
        const sv = String(stud[k] ?? '');
        const num = parseFloat(sv);
        cells[k] = {
          student: sv,
          correct: String(to[k] ?? ''),
          // Round-off tolerance: answers rounded to 5 decimal places (±2×10⁻⁵).
          isCorrect: !(sv === '' || isNaN(num) || Math.abs(Number(to[k]) - num) > 2e-5),
        };
      }
    }
    steps.push({ key: s, title: step.title || ('Step ' + s), status: st.status, attempts: st.attempts, grade: st.grade, cells });
  }
  return steps;
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!envReady()) return json(res, 500, { error: 'Supabase is not configured.' });

  const body = req.body || {};
  const action = body.action;
  const id = String(body.id || '').trim();
  const slug = String(body.method || '').trim().toLowerCase();
  if (!id || !slug) return json(res, 400, { error: 'Bad request' });

  const acc = await getAccount(id);
  if (!acc) return json(res, 200, { success: false, message: 'Student not registered.' });
  if (acc.status !== 'approved') return json(res, 200, { success: false, message: 'Account is not approved.' });

  const activity = await getActivity(slug);
  if (!activity || activity.status !== 'active') {
    return json(res, 200, { success: false, message: 'Activity not found.' });
  }
  const def = activity.definition || {};
  const kind = activity.kind || 'linear-system';
  const solver = def.solver && SOLVERS[def.solver] ? def.solver : slug;
  const cfg = actConfig(def);

  // PRACTICE MODE — independent of any real attempt: unlimited tries, no timer,
  // no upload; results go ONLY to practice_attempts.
  if (action === 'practice-start') {
    const p = practiceProblem(kind, solver);
    return json(res, 200, { success: true, status: 'practice', kind, matrixA: p.matrixA, vectorB: p.vectorB, targetN: p.targetN });
  }
  if (action === 'practice-validate') {
    const stepNum = Number(body.stepNum);
    const probP = { matrixA: body.matrixA, vectorB: body.vectorB, targetN: body.targetN };
    const studentAns = (body.answers && body.answers[stepNum]) || {};
    let cells;
    if (kind !== 'linear-system') cells = validateQuizStep(def, stepNum, studentAns);
    else cells = compareStep(solver, stepNum, getSteps(solver, probP)[stepNum] || {}, studentAns);
    const vals = Object.values(cells);
    const isCorrect = vals.length > 0 && vals.every(Boolean);
    return json(res, 200, { isCorrect, cells, correctValues: practiceCorrectValues(kind, def, solver, stepNum, probP) });
  }
  if (action === 'practice-finish') {
    const answers = body.answers || {};
    const probP = { matrixA: body.matrixA, vectorB: body.vectorB, targetN: body.targetN };
    const total = (def.steps || []).length;
    let score = 0;
    if (kind !== 'linear-system') score = validateQuizSteps(def, answers).score;
    else score = validateAllSteps(solver, probP, answers).score;
    const { error } = await supabase.from('practice_attempts').insert({
      student_id: id, activity: slug, matrix_a: probP.matrixA, vector_b: probP.vectorB, target_n: probP.targetN, score, answers,
    });
    return json(res, 200, { success: !error, score, total, message: error ? 'Could not save the practice attempt.' : undefined });
  }

  // START (or resume) — blocks starting another activity while one is open.
  if (action === 'start') {
    const { data: otherOpen } = await supabase.from('attempts')
      .select('method').eq('student_id', id).eq('status', 'in-progress').neq('method', slug).limit(1).maybeSingle();
    if (otherOpen) {
      return json(res, 200, { success: false, message: 'Finish your current module first.' });
    }

    const open = await getOpenAttempt(id, slug);
    if (open) {
      // No "continue"/resume: an attempt left unfinished is FORFEITED and its
      // accumulated score recorded. A fresh attempt (new problem) is created below.
      await forfeitOpenAttempt(open, acc, def);
    }

    const finished = await getLatestAttempt(id, slug);
    if (finished && (finished.status === 'finished' || finished.status === 'forfeited')) {
      return json(res, 200, { success: true, status: 'finished', score: finished.score });
    }

    // New attempt — deterministic problem seeded from the student's ID.
    // Exact methods (cramers/gaussian/gaussjordan) share ONE matrix; iterative
    // methods (jacobi/seidel) share a strictly diagonally-dominant matrix. The
    // attempt number keeps retakes fresh.
    const attemptNo = await bumpAttemptCount(id, slug);
    const exact = ['cramers', 'gaussian', 'gaussjordan'].includes(solver);
    const seed = `${id}|${exact ? 'exact' : 'iterative'}|${attemptNo}`;
    let prob = null;
    if (kind === 'linear-system') prob = generateRandomProblem(seed, exact ? 'exact' : 'iterative');

    const { error } = await supabase.from('attempts').insert({
      student_id: id,
      method: slug,
      matrix_a: prob ? prob.matrixA : null,
      vector_b: prob ? prob.vectorB : null,
      target_n: prob ? prob.targetN : 0,
      status: 'in-progress',
      step_attempts: {},
      submitted_answers: {},
    });
    if (error) return json(res, 500, { success: false, message: 'Could not start the activity.' });
    await setProgress(id, slug, 'In Progress', null);
    const open2 = await getOpenAttempt(id, slug);
    const startedAt = open2 ? open2.started_at : new Date().toISOString();
    return json(res, 200, {
      success: true, status: 'in-progress', kind,
      matrixA: prob ? prob.matrixA : null, vectorB: prob ? prob.vectorB : null, targetN: prob ? prob.targetN : 0,
      startedAt, deadline: deadlineIso(startedAt, cfg.timeLimitMin),
      timeLimitMinutes: cfg.timeLimitMin, stepAttempts: {},
    });
  }

  // RESULT — full review of a finished/forfeited attempt.
  if (action === 'result') {
    const finished = await getLatestAttempt(id, slug);
    if (!finished || (finished.status !== 'finished' && finished.status !== 'forfeited')) {
      return json(res, 200, { success: false, message: 'No finished result for this activity.' });
    }
    const prob = { matrixA: finished.matrix_a, vectorB: finished.vector_b, targetN: finished.target_n };
    const attempts = finished.step_attempts || {};
    const answers = finished.submitted_answers || {};
    const breakdown = buildBreakdown(def, attempts);
    const review = buildReview(kind, def, solver, prob, answers, attempts);
    return json(res, 200, {
      success: true, status: finished.status,
      score: finished.score,
      correctCount: breakdown.filter((b) => b.isCorrect).length,
      total: (def.steps || []).length,
      breakdown,
      review,
      kind,
      definition: def,
      matrixA: prob.matrixA, vectorB: prob.vectorB, targetN: prob.targetN,
      fileUrl: finished.file_url,
      tabSwitches: finished.tab_switches || 0,
    });
  }

  const open = await getOpenAttempt(id, slug);
  if (!open) return json(res, 200, { success: false, message: 'No active attempt. Please start the activity again.' });
  const prob = { matrixA: open.matrix_a, vectorB: open.vector_b, targetN: open.target_n };
  // Once the student stops the timer (after the last step) the countdown is
  // bypassed so they have unlimited time to upload their solution.
  const expired = !open.timer_stopped_at && isExpired(open.started_at, cfg.timeLimitMin);

  // VALIDATE — single step or all steps (3-attempt grading + reveal).
  if (action === 'validate') {
    if (expired) return json(res, 200, { expired: true, message: 'Time is up — submit your solution.' });
    const answers = body.answers || {};
    const attempts = open.step_attempts || {};

    const checkOne = (stepNum, studentAns) => {
      const st = stepState(attempts, stepNum);
      if (st.status === 'correct' || st.status === 'revealed') {
        return { isCorrect: st.status === 'correct', cells: {}, attemptsUsed: st.attempts, attemptLimit: cfg.limit, grade: st.grade, status: st.status, revealed: st.status === 'revealed' };
      }
      let cells;
      if (kind !== 'linear-system') cells = validateQuizStep(def, stepNum, studentAns);
      else cells = compareStep(solver, stepNum, getSteps(solver, prob)[stepNum] || {}, studentAns);
      const vals = Object.values(cells);
      const allCorrect = vals.length > 0 && vals.every(Boolean);
      st.attempts += 1;
      let revealed = false;
      if (allCorrect) {
        st.status = 'correct';
        st.grade = cfg.grades[Math.min(st.attempts, cfg.limit) - 1] ?? 0;
      } else if (st.attempts >= cfg.limit) {
        st.status = 'revealed';
        st.grade = 0;
        revealed = true;
      } else {
        st.status = 'wrong';
      }
      attempts[stepNum] = st;
      return {
        isCorrect: allCorrect, cells, attemptsUsed: st.attempts, attemptLimit: cfg.limit,
        grade: st.grade, status: st.status, revealed,
        correctValues: revealed ? trueAnswers(kind, def, solver, prob, stepNum) : undefined,
      };
    };

    if (body.stepNum) {
      const stepNum = Number(body.stepNum);
      const out = checkOne(stepNum, (answers && answers[stepNum]) || {});
      await supabase.from('attempts').update({ step_attempts: attempts }).eq('id', open.id);
      return json(res, 200, out);
    }

    // validate all steps
    const stepResults = {};
    for (const step of (def.steps || [])) {
      const s = Number(step.key);
      const st = stepState(attempts, s);
      if (st.status === 'correct' || st.status === 'revealed') {
        stepResults[s] = { isCorrect: st.status === 'correct', cells: {}, attemptsUsed: st.attempts, grade: st.grade, status: st.status, revealed: st.status === 'revealed' };
        continue;
      }
      const out = checkOne(s, (answers && answers[s]) || {});
      stepResults[s] = out;
    }
    await supabase.from('attempts').update({ step_attempts: attempts }).eq('id', open.id);
    const breakdown = buildBreakdown(def, attempts);
    return json(res, 200, {
      stepResults,
      breakdown,
      correctCount: breakdown.filter((b) => b.isCorrect).length,
      total: (def.steps || []).length,
      score: computeScore(breakdown.map((b) => b.grade), (def.steps || []).length),
      expired: false,
    });
  }

  // FINALIZE / GIVE UP — score from stored step grades, upload (finalize only), close.
  if (action === 'finalize' || action === 'giveup') {
    // A submission is NOT accepted without an uploaded solution file. (Forfeits
    // via giveup are exempt — they just record the partial score on leaving.)
    if (action === 'finalize' && !body.fileData) {
      return json(res, 200, { success: false, message: 'Please upload your solution file before submitting.' });
    }
    const answers = body.answers || {};
    const attempts = open.step_attempts || {};
    const tabSwitches = Math.min(Math.max(Number(body.tabSwitches) || 0, 0), 9999);
    const breakdown = buildBreakdown(def, attempts);
    const score = computeScore(breakdown.map((b) => b.grade), (def.steps || []).length);
    const correctCount = breakdown.filter((b) => b.isCorrect).length;
    const review = buildReview(kind, def, solver, prob, answers, attempts);

    let fileUrl = 'No File Uploaded';
    if (body.fileData && action === 'finalize') {
      const ext = String(body.oldName || '').split('.').pop().toLowerCase() || '';
      if (!ALLOWED_UPLOAD.includes(ext)) {
        return json(res, 200, {
          success: false, message: 'Only PDF or image files are allowed (pdf, png, jpg, jpeg, gif, webp).',
          score, correctCount, total: (def.steps || []).length, breakdown, review, expired,
        });
      }
      try {
        const buf = Buffer.from(body.fileData, 'base64');
        // Prefer Google Drive when a service account is configured (avoids
        // overloading Supabase Storage); otherwise use the lab-files bucket.
        if (driveConfigured()) {
          const d = await uploadToDrive(`${slug}_${Date.now()}.${ext}`, body.mimeType || 'application/octet-stream', body.fileData);
          if (d.ok) fileUrl = d.url;
        }
        if (fileUrl === 'No File Uploaded' || fileUrl === 'Upload Failed') {
          const path = `${id}/${slug}_${Date.now()}.${ext}`;
          const { error: upErr } = await supabase.storage.from('lab-files').upload(path, buf, {
            contentType: body.mimeType || 'application/octet-stream',
            upsert: true,
          });
          if (!upErr) fileUrl = supabase.storage.from('lab-files').getPublicUrl(path).data.publicUrl;
        }
      } catch (e) { fileUrl = 'Upload Failed'; }
    }

    const isGiveup = action === 'giveup';
    const finalStatus = isGiveup ? 'forfeited' : 'finished';
    const finalProgStatus = isGiveup ? 'Forfeited' : 'Finished';
    const patch = {
      finished_at: new Date().toISOString(),
      score,
      file_url: fileUrl,
      step_attempts: attempts,
      submitted_answers: answers,
      tab_switches: tabSwitches,
    };
    let { error } = await supabase.from('attempts').update({ ...patch, status: finalStatus }).eq('id', open.id);
    // Fallback before migration 0006 allows 'forfeited'.
    if (error && finalStatus === 'forfeited') {
      error = (await supabase.from('attempts').update({ ...patch, status: 'finished' }).eq('id', open.id)).error;
    }

    if (!error) {
      await supabase.from('scores').insert({
        student_id: id, last_name: acc.last_name, first_name: acc.first_name,
        method: slug.toUpperCase(), score, file_url: fileUrl, tab_switches: tabSwitches,
      });
      await setProgress(id, slug, finalProgStatus, score);
    }

    return json(res, 200, {
      success: !error,
      status: finalStatus,
      score,
      correctCount,
      total: (def.steps || []).length,
      breakdown,
      review,
      kind,
      definition: def,
      matrixA: prob.matrixA, vectorB: prob.vectorB, targetN: prob.targetN,
      fileUrl,
      tabSwitches,
      expired,
      message: error ? 'Could not save your submission.' : undefined,
    });
  }

  // STOP TIMER — allowed once all steps are done (or anytime the attempt is
  // open). Bypasses the countdown so the student can upload at leisure.
  if (action === 'stoptimer') {
    if (!open) return json(res, 200, { success: false, message: 'No active attempt.' });
    if (open.timer_stopped_at) return json(res, 200, { success: true, alreadyStopped: true });
    const { error } = await supabase.from('attempts').update({ timer_stopped_at: new Date().toISOString() }).eq('id', open.id);
    return json(res, 200, { success: !error, message: error ? 'Could not stop the timer.' : undefined });
  }

  return json(res, 400, { error: 'Unknown action' });
}

// ---- PRACTICE MODE ----
// Unrelated to the real module: unlimited attempts, no timer, no upload, and
// the results are stored ONLY in practice_attempts (never scores/progress).
// PRACTICE START — a fresh random problem every time (Math.random, unseeded).
function practiceProblem(kind, solver) {
  if (kind === 'linear-system') {
    const exact = ['cramers', 'gaussian', 'gaussjordan'].includes(solver);
    return generateRandomProblem(undefined, exact ? 'exact' : 'iterative');
  }
  return { matrixA: null, vectorB: null, targetN: 0 };
}

function practiceCorrectValues(kind, def, solver, stepNum, prob) {
  if (kind !== 'linear-system') {
    const step = (def.steps || []).find((x) => Number(x.key) === Number(stepNum));
    const o = {};
    ((step && step.inputs) || []).forEach((inp) => { o[inp.key] = String(inp.expected ?? ''); });
    if (!Object.keys(o).length) o.__info = true;
    return o;
  }
  return getSteps(solver, prob)[stepNum] || {};
}
