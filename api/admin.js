// /api/admin — instructor portal (PIN-protected)
import { supabase, json, envReady, ADMIN_PIN, makeSalt, hashPassword, MIN_PASSWORD_LEN } from '../lib/db.js';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!envReady()) return json(res, 500, { error: 'Supabase is not configured.' });

  const body = req.body || {};
  const action = body.action;
  if (String(body.pin || '') !== ADMIN_PIN) return json(res, 401, { success: false, message: 'Invalid PIN.' });

  // DATA — full portal payload.
  if (action === 'data') {
    const { data: accounts } = await supabase.from('accounts').select('*').order('id');
    const { data: scores } = await supabase.from('scores').select('*').order('id', { ascending: false });
    const { data: status } = await supabase.from('module_status').select('*').order('student_id');
    const { data: attempts } = await supabase.from('attempts').select('*').order('id', { ascending: false });
    const list = accounts || [];
    const admin = list.find((a) => a.role === 'admin' && a.status === 'approved');
    return json(res, 200, {
      success: true,
      adminName: admin ? `${admin.first_name} ${admin.last_name}`.trim() : 'Instructor',
      data: {
        accounts: list.map((a) => [a.id, a.first_name, a.last_name, a.email, a.role, a.status, a.created_at, a.approved_at, a.password_salt, a.password_hash]),
        pending: list.filter((a) => a.status === 'pending').map((a) => [a.id, a.first_name, a.last_name, a.email, a.role, a.status, a.created_at, a.approved_at, a.password_salt, a.password_hash]),
        scores: (scores || []).map((s) => [s.created_at, s.student_id, s.last_name, s.first_name, s.method, s.score, s.file_url]),
        status: (status || []).map((s) => [s.student_id, s.name, s.cramers, s.gaussian, s.gaussjordan, s.jacobi, s.seidel]),
        attempts: (attempts || []).map((a) => [a.student_id, a.method, a.matrix_a, a.vector_b, a.target_n, a.status, a.started_at, a.finished_at, a.score, a.file_url]),
      },
    });
  }

  // APPROVE / REJECT an account.
  if (action === 'approve') {
    const status = String(body.approve) === 'true' ? 'approved' : 'rejected';
    const { error } = await supabase.from('accounts')
      .update({ status, approved_at: new Date().toISOString() })
      .eq('id', String(body.id || '').trim());
    return json(res, error ? 500 : 200, { success: !error, message: error ? error.message : undefined });
  }

  // ADD an account (student or admin).
  if (action === 'add') {
    const id = String(body.id || '').trim();
    const f = String(body.firstName || '').trim();
    const l = String(body.lastName || '').trim();
    const role = String(body.role || 'student') === 'admin' ? 'admin' : 'student';
    if (!id || !f || !l) return json(res, 400, { success: false, message: 'Please fill in the ID and full name.' });
    const pwd = String(body.password || '');
    if (role === 'student' && pwd.length < MIN_PASSWORD_LEN) {
      return json(res, 400, { success: false, message: `Student needs a password of at least ${MIN_PASSWORD_LEN} characters.` });
    }
    const { data: existing } = await supabase.from('accounts').select('id').eq('id', id).maybeSingle();
    if (existing) return json(res, 400, { success: false, message: 'That ID is already taken.' });
    const salt = role === 'student' ? makeSalt() : '';
    const hash = role === 'student' ? hashPassword(pwd, salt) : '';
    const { error } = await supabase.from('accounts').insert({
      id, first_name: f, last_name: l, email: body.email || '', role,
      status: 'approved', approved_at: new Date().toISOString(), password_salt: salt, password_hash: hash,
    });
    if (!error && role === 'student') {
      await supabase.from('module_status').insert({ student_id: id, name: `${l}, ${f}` });
    }
    return json(res, error ? 500 : 200, { success: !error, message: error ? error.message : undefined });
  }

  // RESET PASSWORD (stored hashed).
  if (action === 'resetpwd') {
    const pwd = String(body.password || '');
    if (pwd.length < MIN_PASSWORD_LEN) return json(res, 400, { success: false, message: `Password must be at least ${MIN_PASSWORD_LEN} characters.` });
    const salt = makeSalt();
    const hash = hashPassword(pwd, salt);
    const { error } = await supabase.from('accounts')
      .update({ password_salt: salt, password_hash: hash })
      .eq('id', String(body.id || '').trim());
    return json(res, error ? 500 : 200, { success: !error, message: error ? error.message : undefined });
  }

  // RESET MODULE — delete attempts so the student can retake with a fresh problem.
  if (action === 'resetmodule') {
    const { error } = await supabase.from('attempts')
      .delete()
      .eq('student_id', String(body.id || '').trim())
      .eq('method', String(body.method || '').toLowerCase());
    return json(res, error ? 500 : 200, { success: !error, message: error ? error.message : undefined });
  }

  return json(res, 400, { error: 'Unknown action' });
}
