// /api/modules — start, validate, finalize, giveup
// Activity-driven: every activity lives in the `activities` table.
//   'linear-system' → math validated by lib/solvers.js using definition.solver
//   'quiz'          → static Q&A validated by validateQuizStep(s) in lib/solvers.js
import { supabase, json, envReady } from '../lib/db.js';
import {
  generateRandomProblem, getSteps, compareStep, validateAllSteps,
  validateQuizStep, validateQuizSteps,
} from '../lib/solvers.js';

const SOLVERS = { cramers: 1, gaussian: 1, gaussjordan: 1, jacobi: 1, seidel: 1 };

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
  await supabase.from('activity_progress').upsert(payload, { onConflict: 'student_id,activity' });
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

  // START (or resume) an attempt — locks the random problem (linear-system only).
  if (action === 'start') {
    const open = await getOpenAttempt(id, slug);
    if (open) {
      await setProgress(id, slug, 'In Progress', null);
      return json(res, 200, {
        success: true, status: 'in-progress', kind,
        matrixA: open.matrix_a, vectorB: open.vector_b, targetN: open.target_n,
      });
    }
    const finished = await getLatestAttempt(id, slug);
    if (finished && finished.status === 'finished') {
      return json(res, 200, { success: true, status: 'finished', score: finished.score });
    }

    let prob = null;
    if (kind === 'linear-system') prob = generateRandomProblem();

    const { error } = await supabase.from('attempts').insert({
      student_id: id,
      method: slug,
      matrix_a: prob ? prob.matrixA : null,
      vector_b: prob ? prob.vectorB : null,
      target_n: prob ? prob.targetN : 0,
      status: 'in-progress',
    });
    if (error) return json(res, 500, { success: false, message: 'Could not start the activity.' });
    await setProgress(id, slug, 'In Progress', null);
    return json(res, 200, {
      success: true, status: 'in-progress', kind,
      matrixA: prob ? prob.matrixA : null, vectorB: prob ? prob.vectorB : null, targetN: prob ? prob.targetN : 0,
    });
  }

  const open = await getOpenAttempt(id, slug);
  if (!open) return json(res, 200, { success: false, message: 'No active attempt. Please start the activity again.' });
  const prob = { matrixA: open.matrix_a, vectorB: open.vector_b, targetN: open.target_n };

  // VALIDATE — single step or all steps (partial credit + breakdown).
  if (action === 'validate') {
    const answers = body.answers || {};
    if (body.stepNum) {
      const stepNum = Number(body.stepNum);
      let cells;
      if (kind === 'quiz') {
        cells = validateQuizStep(def, stepNum, answers[stepNum] || {});
      } else {
        const trueAns = getSteps(solver, prob)[stepNum] || {};
        cells = compareStep(solver, stepNum, trueAns, answers[stepNum] || {});
      }
      const vals = Object.values(cells);
      return json(res, 200, { isCorrect: vals.length > 0 && vals.every(Boolean), cells });
    }
    const result = kind === 'quiz'
      ? validateQuizSteps(def, answers)
      : validateAllSteps(solver, prob, answers);
    return json(res, 200, result);
  }

  // FINALIZE / GIVE UP — recompute score server-side, upload file, close attempt.
  if (action === 'finalize' || action === 'giveup') {
    const answers = body.answers || {};
    const result = kind === 'quiz'
      ? validateQuizSteps(def, answers)
      : validateAllSteps(solver, prob, answers);

    let fileUrl = 'No File Uploaded';
    if (body.fileData && action === 'finalize') {
      const ext = String(body.oldName || '').split('.').pop().toLowerCase() || 'bin';
      try {
        const buf = Buffer.from(body.fileData, 'base64');
        const path = `${id}/${slug}_${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage.from('lab-files').upload(path, buf, {
          contentType: body.mimeType || 'application/octet-stream',
          upsert: true,
        });
        if (!upErr) fileUrl = supabase.storage.from('lab-files').getPublicUrl(path).data.publicUrl;
      } catch (e) { fileUrl = 'Upload Failed'; }
    }

    const { error } = await supabase.from('attempts').update({
      status: 'finished',
      finished_at: new Date().toISOString(),
      score: result.score,
      file_url: fileUrl,
    }).eq('id', open.id);

    if (!error) {
      await supabase.from('scores').insert({
        student_id: id, last_name: acc.last_name, first_name: acc.first_name,
        method: slug.toUpperCase(), score: result.score, file_url: fileUrl,
      });
      await setProgress(id, slug, 'Finished', result.score);
    }

    return json(res, 200, {
      success: !error,
      status: 'finished',
      score: result.score,
      correctCount: result.correctCount,
      total: result.total,
      breakdown: result.breakdown,
      fileUrl,
      message: error ? 'Could not save your submission.' : undefined,
    });
  }

  return json(res, 400, { error: 'Unknown action' });
}
