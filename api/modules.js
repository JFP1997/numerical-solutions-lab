// /api/modules — start, validate, finalize, giveup
import { supabase, json, envReady } from '../lib/db.js';
import { generateRandomProblem, getSteps, compareStep, validateAllSteps } from '../lib/solvers.js';

const METHOD_COL = { cramers: 'cramers', gaussian: 'gaussian', gaussjordan: 'gaussjordan', jacobi: 'jacobi', seidel: 'seidel' };
const STEP_COL = { cramers: 3, gaussian: 4, gaussjordan: 5, jacobi: 6, seidel: 7 };

async function getAccount(id) {
  const { data } = await supabase.from('accounts').select('*').eq('id', id.trim()).maybeSingle();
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

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!envReady()) return json(res, 500, { error: 'Supabase is not configured.' });

  const body = req.body || {};
  const action = body.action;
  const id = String(body.id || '').trim();
  const method = String(body.method || '').toLowerCase();
  if (!id || !method || !METHOD_COL[method]) return json(res, 400, { error: 'Bad request' });

  const acc = await getAccount(id);
  if (!acc) return json(res, 200, { success: false, message: 'Student not registered.' });
  if (acc.status !== 'approved') return json(res, 200, { success: false, message: 'Account is not approved.' });

  // START (or resume) an attempt — locks the random problem.
  if (action === 'start') {
    const open = await getOpenAttempt(id, method);
    if (open) {
      return json(res, 200, { success: true, status: 'in-progress', matrixA: open.matrix_a, vectorB: open.vector_b, targetN: open.target_n });
    }
    const finished = await getLatestAttempt(id, method);
    if (finished && finished.status === 'finished') {
      return json(res, 200, { success: true, status: 'finished', score: finished.score });
    }
    const prob = generateRandomProblem();
    const { error } = await supabase.from('attempts').insert({
      student_id: id, method,
      matrix_a: prob.matrixA, vector_b: prob.vectorB, target_n: prob.targetN,
      status: 'in-progress',
    });
    if (error) return json(res, 500, { success: false, message: 'Could not start the module.' });
    return json(res, 200, { success: true, status: 'in-progress', matrixA: prob.matrixA, vectorB: prob.vectorB, targetN: prob.targetN });
  }

  const open = await getOpenAttempt(id, method);
  if (!open) return json(res, 200, { success: false, message: 'No active attempt. Please start the module again.' });
  const prob = { matrixA: open.matrix_a, vectorB: open.vector_b, targetN: open.target_n };

  // VALIDATE — single step or all steps (partial credit + breakdown).
  if (action === 'validate') {
    const answers = body.answers || {};
    if (body.stepNum) {
      const stepNum = Number(body.stepNum);
      const trueAns = getSteps(method, prob)[stepNum] || {};
      const cells = compareStep(method, stepNum, trueAns, answers[stepNum] || {});
      const vals = Object.values(cells);
      return json(res, 200, { isCorrect: vals.length > 0 && vals.every(Boolean), cells });
    }
    return json(res, 200, validateAllSteps(method, prob, answers));
  }

  // FINALIZE — recompute score server-side, upload file, close the attempt.
  if (action === 'finalize' || action === 'giveup') {
    const answers = body.answers || {};
    const result = validateAllSteps(method, prob, answers);

    let fileUrl = 'No File Uploaded';
    if (body.fileData && action === 'finalize') {
      const ext = String(body.oldName || '').split('.').pop().toLowerCase() || 'bin';
      try {
        const buf = Buffer.from(body.fileData, 'base64');
        const path = `${id}/${method}_${Date.now()}.${ext}`;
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
        method: method.toUpperCase(), score: result.score, file_url: fileUrl,
      });
      const col = STEP_COL[method];
      const { data: ms } = await supabase.from('module_status').select('*').eq('student_id', id).maybeSingle();
      if (ms) await supabase.from('module_status').update({ [col]: 'Finished' }).eq('student_id', id);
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
