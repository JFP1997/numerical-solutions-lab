// /api/auth — session, register, login
import { supabase, json, envReady, makeSalt, hashPassword, verifyPassword, REQUIRE_APPROVAL, MIN_PASSWORD_LEN } from '../lib/db.js';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!envReady()) return json(res, 500, { error: 'Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.' });

  const body = req.body || {};
  const action = body.action;

  // Identity of the signed-in account (Supabase Auth). Not required for the
  // password-based student flow; used later if you enable Supabase Auth.
  if (action === 'session') {
    const email = body.email || '';
    return json(res, 200, { email });
  }

  if (action === 'register') {
    const id = String(body.id || '').trim();
    const f = String(body.firstName || '').trim();
    const l = String(body.lastName || '').trim();
    const pwd = String(body.password || '');
    if (!id || !f || !l) return json(res, 400, { success: false, message: 'Please fill in all fields.' });
    if (pwd.length < MIN_PASSWORD_LEN) {
      return json(res, 400, { success: false, message: `Password must be at least ${MIN_PASSWORD_LEN} characters.` });
    }

    const { data: existing } = await supabase.from('accounts').select('id').eq('id', id).maybeSingle();
    if (existing) return json(res, 400, { success: false, message: 'This ID is already registered.' });

    const status = REQUIRE_APPROVAL ? 'pending' : 'approved';
    const salt = makeSalt();
    const hash = hashPassword(pwd, salt);
    const { error } = await supabase.from('accounts').insert({
      id, first_name: f, last_name: l, email: body.email || '', role: 'student',
      status,
      approved_at: status === 'approved' ? new Date().toISOString() : null,
      password_salt: salt, password_hash: hash,
    });
    if (error) return json(res, 500, { success: false, message: 'Registration failed: ' + error.message });

    await supabase.from('module_status').insert({ student_id: id, name: `${l}, ${f}` });
    return json(res, 200, {
      success: true,
      pending: status === 'pending',
      message: status === 'pending' ? 'Account created — awaiting instructor approval.' : 'Registered!',
    });
  }

  if (action === 'login') {
    const id = String(body.id || '').trim();
    const pwd = String(body.password || '');
    const { data: acc } = await supabase.from('accounts').select('*').eq('id', id).maybeSingle();
    if (!acc) return json(res, 200, { success: false, code: 'notfound', message: 'Student ID not found. Please register first.' });
    if (acc.status === 'pending') return json(res, 200, { success: false, code: 'pending', message: 'Your account is pending approval. Please wait for your instructor.' });
    if (acc.status === 'rejected') return json(res, 200, { success: false, code: 'rejected', message: 'Your account was rejected. Contact your instructor.' });
    if (!verifyPassword(pwd, acc.password_salt, acc.password_hash)) {
      return json(res, 200, { success: false, code: 'password', message: 'Incorrect password.' });
    }

    const completedDbModules = [];
    const latestScores = {};
    const { data: scores } = await supabase.from('scores').select('*').eq('student_id', id).order('id', { ascending: false });
    for (const s of scores || []) {
      const m = String(s.method).toLowerCase();
      if (!completedDbModules.includes(m)) { completedDbModules.push(m); latestScores[m] = s.score; }
    }

    const inProgressModules = [];
    const { data: attempts } = await supabase.from('attempts').select('method').eq('student_id', id).eq('status', 'in-progress');
    for (const a of attempts || []) {
      const m = String(a.method).toLowerCase();
      if (!inProgressModules.includes(m)) inProgressModules.push(m);
    }

    // LMS: activities catalog + per-activity progress (dynamic).
    const { data: activities } = await supabase
      .from('activities').select('*').eq('status', 'active').order('sort_order', { ascending: true });
    const { data: progressRows } = await supabase
      .from('activity_progress').select('*').eq('student_id', id);
    const progress = {};
    for (const p of progressRows || []) progress[p.activity] = { status: p.status, score: p.score };

    const { data: ms } = await supabase.from('module_status').select('student_id').eq('student_id', id).maybeSingle();
    if (!ms) await supabase.from('module_status').insert({ student_id: id, name: `${acc.last_name}, ${acc.first_name}` });

    return json(res, 200, {
      success: true,
      id: acc.id,
      firstName: acc.first_name,
      lastName: acc.last_name,
      fullName: `${acc.last_name}, ${acc.first_name}`,
      email: acc.email || '',
      completedDbModules,
      latestScores,
      inProgressModules,
      activities: (activities || []).map((a) => ({
        slug: a.slug, title: a.title, description: a.description,
        icon: a.icon, color: a.color, kind: a.kind, sort_order: a.sort_order,
      })),
      progress,
    });
  }

  return json(res, 400, { error: 'Unknown action' });
}
