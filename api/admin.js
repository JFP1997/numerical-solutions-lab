// /api/admin — instructor portal (username + password)
import { supabase, json, envReady, makeSalt, hashPassword, MIN_PASSWORD_LEN } from '../lib/db.js';

async function adminGate(body) {
  const username = String(body.username || '').trim();
  const password = String(body.authPassword || '');
  if (!username || !password) return { ok: false, message: 'Username and password are required.' };
  const { data: acct } = await supabase
    .from('accounts').select('*').eq('id', username).eq('role', 'admin').maybeSingle();
  if (!acct) return { ok: false, message: 'Invalid username or password.' };
  if (acct.status !== 'approved') return { ok: false, message: 'This admin account is not active.' };
  // Staff/admin passwords are stored in PLAINTEXT (password_plain) so the
  // instructor can read them straight from the Supabase table / portal.
  // Students keep salted SHA-256 hashes — this gate only handles admins.
  if (String(password) !== String(acct.password_plain || '')) {
    return { ok: false, message: 'Invalid username or password.' };
  }
  return { ok: true, name: `${acct.first_name} ${acct.last_name}`.trim() || username };
}

async function buildAdminPayload() {
  const { data: accounts } = await supabase.from('accounts').select('*').order('id');
  const { data: scores } = await supabase.from('scores').select('*').order('id', { ascending: false });
  const { data: status } = await supabase.from('module_status').select('*').order('student_id');
  const { data: attempts } = await supabase.from('attempts').select('*').order('id', { ascending: false });
  const { data: activities } = await supabase.from('activities').select('*').order('sort_order');
  const { data: progress } = await supabase.from('activity_progress').select('*').order('student_id');
  const { data: reviews } = await supabase.from('reviews').select('*').order('id', { ascending: false });
  const list = accounts || [];
  return {
    // 11th field (index 10) = password_plain — the RAW staff/admin password.
    // 12th field (index 11) = avatar_url.
    accounts: list.map((a) => [a.id, a.first_name, a.last_name, a.email, a.role, a.status, a.created_at, a.approved_at, a.password_salt, a.password_hash, a.password_plain, a.avatar_url]),
    pending: list.filter((a) => a.status === 'pending').map((a) => [a.id, a.first_name, a.last_name, a.email, a.role, a.status, a.created_at, a.approved_at, a.password_salt, a.password_hash, a.password_plain, a.avatar_url]),
    scores: (scores || []).map((s) => [s.created_at, s.student_id, s.last_name, s.first_name, s.method, s.score, s.file_url, s.tab_switches]),
    status: (status || []).map((s) => [s.student_id, s.name, s.cramers, s.gaussian, s.gaussjordan, s.jacobi, s.seidel]),
    attempts: (attempts || []).map((a) => [a.student_id, a.method, a.matrix_a, a.vector_b, a.target_n, a.status, a.started_at, a.finished_at, a.score, a.file_url, a.step_attempts, a.submitted_answers, a.tab_switches]),
    activities: (activities || []).map((a) => ({ slug: a.slug, title: a.title, description: a.description, icon: a.icon, color: a.color, kind: a.kind, status: a.status, sort_order: a.sort_order, definition: a.definition, topic: a.topic, usage_instructions: a.usage_instructions, created_at: a.created_at })),
    progress: (progress || []).map((p) => [p.student_id, p.activity, p.status, p.score, p.updated_at, p.attempt_count]),
    reviews: (reviews || []).map((r) => [r.id, r.student_id, r.name, r.rating, r.comment, r.created_at]),
  };
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!envReady()) return json(res, 500, { error: 'Supabase is not configured.' });

  const body = req.body || {};
  const action = body.action;

  // LOGIN — username + password (default: adminjhundel / jhundel1497, seeded).
  if (action === 'adminlogin') {
    const gate = await adminGate(body);
    if (!gate.ok) return json(res, 401, { success: false, message: gate.message });
    const data = await buildAdminPayload();
    return json(res, 200, { success: true, adminName: gate.name, data });
  }

  // All other admin actions require a valid staff session.
  const gate = await adminGate(body);
  if (!gate.ok) return json(res, 401, { success: false, message: gate.message });

  // DATA — full portal payload.
  if (action === 'data') {
    const data = await buildAdminPayload();
    return json(res, 200, { success: true, adminName: gate.name, data });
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
    if (role === 'admin' && !pwd) {
      return json(res, 400, { success: false, message: 'Admins need a password too.' });
    }
    const { data: existing } = await supabase.from('accounts').select('id').eq('id', id).maybeSingle();
    if (existing) return json(res, 400, { success: false, message: 'That ID is already taken.' });
    // Students: salted SHA-256.  Admins: plain text (password_plain) — readable in the table/portal.
    const salt = role === 'student' ? makeSalt() : '';
    const hash = role === 'student' ? hashPassword(pwd, salt) : '';
    const password_plain = role === 'admin' ? pwd : '';
    const { error } = await supabase.from('accounts').insert({
      id, first_name: f, last_name: l, email: body.email || '', role,
      status: 'approved', approved_at: new Date().toISOString(), password_salt: salt, password_hash: hash, password_plain,
    });
    if (!error && role === 'student') {
      await supabase.from('module_status').insert({ student_id: id, name: `${l}, ${f}` });
    }
    return json(res, error ? 500 : 200, { success: !error, message: error ? error.message : undefined });
  }

  // RESET PASSWORD.  Students: stored hashed.  Admins: stored plain (password_plain).
  if (action === 'resetpwd') {
    const pwd = String(body.password || '');
    if (pwd.length < MIN_PASSWORD_LEN) return json(res, 400, { success: false, message: `Password must be at least ${MIN_PASSWORD_LEN} characters.` });
    const id = String(body.id || '').trim();
    const { data: acct } = await supabase.from('accounts').select('role').eq('id', id).maybeSingle();
    let error = null;
    if (acct && acct.role === 'admin') {
      const r = await supabase.from('accounts').update({ password_plain: pwd }).eq('id', id);
      error = r.error;
    } else {
      const salt = makeSalt();
      const hash = hashPassword(pwd, salt);
      const r = await supabase.from('accounts').update({ password_salt: salt, password_hash: hash }).eq('id', id);
      error = r.error;
    }
    return json(res, error ? 500 : 200, { success: !error, message: error ? error.message : undefined });
  }

  // RESET ACTIVITY — delete attempts so the student can retake with a fresh problem.
  if (action === 'resetmodule') {
    const sid = String(body.id || '').trim();
    const slug = String(body.method || '').toLowerCase();
    const d1 = await supabase.from('attempts')
      .delete().eq('student_id', sid).eq('method', slug);
    // Remove the submission from the monitoring portal + scores too.
    const d2 = await supabase.from('scores')
      .delete().eq('student_id', sid).ilike('method', slug);
    const statusRes = await setActivityStatus(sid, slug, 'Pending', null);
    const err = (d1 && d1.error) || (d2 && d2.error) || (statusRes && statusRes.error);
    return json(res, err ? 500 : 200, { success: !err, message: err ? err.message : 'Activity reset — attempt and submission removed.' });
  }

  // LIST ACTIVITIES (admin view — includes archived + definitions).
  if (action === 'listactivities') {
    const { data, error } = await supabase.from('activities').select('*').order('sort_order');
    return json(res, error ? 500 : 200, {
      success: !error,
      activities: (data || []).map((a) => ({
        slug: a.slug, title: a.title, description: a.description, icon: a.icon,
        color: a.color, kind: a.kind, status: a.status, sort_order: a.sort_order,
        definition: a.definition, topic: a.topic, usage_instructions: a.usage_instructions, created_at: a.created_at,
      })),
      message: error ? error.message : undefined,
    });
  }

  // DELETE A STUDENT REVIEW (moderation).
  if (action === 'deletereview') {
    const { error } = await supabase.from('reviews').delete().eq('id', Number(body.id));
    return json(res, error ? 500 : 200, { success: !error, message: error ? error.message : undefined });
  }

  // ADD / UPDATE ACTIVITY — validates an AI-authorable definition (ACTIVITY-SCHEMA.md).
  if (action === 'addactivity') {
    const slug = String(body.slug || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-');
    const title = String(body.title || '').trim();
    if (!slug || !title) return json(res, 400, { success: false, message: 'A slug and title are required.' });

    const def = body.definition;
    // The kind is flexible (Linear System, Quiz, Lecture, Lab, Project, …).
    // Normalise the two built-in kinds; keep any custom kind (preserving case for display).
    const rawKind = String(body.kind || 'linear-system').trim();
    const lower = rawKind.toLowerCase();
    const kind = lower === 'linear-system' ? 'linear-system' : (lower === 'quiz' ? 'quiz' : rawKind);
    const validation = validateDefinition(kind, def);
    if (!validation.ok) return json(res, 400, { success: false, message: validation.error });

    const { data: maxRow } = await supabase.from('activities').select('sort_order').order('sort_order', { ascending: false }).limit(1).maybeSingle();
    // Preserve the existing order when editing an activity; only assign a new
    // sort_order for brand-new slugs.
    const { data: existing } = await supabase.from('activities').select('slug, sort_order').eq('slug', slug).maybeSingle();
    const sortOrder = Number(body.sort_order) || (existing && existing.sort_order != null ? existing.sort_order : (maxRow && maxRow.sort_order != null ? maxRow.sort_order + 1 : 1));

    const { error } = await supabase.from('activities').upsert({
      slug,
      title,
      description: String(body.description || ''),
      icon: String(body.icon || '▸'),
      color: String(body.color || '#4f46e5'),
      kind,
      definition: def,
      topic: String(body.topic || 'System of Linear Equations').trim(),
      usage_instructions: String(body.usageInstructions || ''),
      status: body.status === 'archived' ? 'archived' : 'active',
      sort_order: sortOrder,
    }, { onConflict: 'slug' });

    return json(res, error ? 500 : 200, {
      success: !error,
      message: error ? error.message : 'Activity saved.',
      slug,
    });
  }

  // ARCHIVE / UNARCHIVE an activity (hide from students).
  if (action === 'archiveactivity') {
    const slug = String(body.slug || '').trim();
    const status = body.archive === false ? 'active' : 'archived';
    const { error } = await supabase.from('activities')
      .update({ status }).eq('slug', slug);
    return json(res, error ? 500 : 200, { success: !error, message: error ? error.message : undefined });
  }

  return json(res, 400, { error: 'Unknown action' });
}

async function setActivityStatus(studentId, slug, status, score) {
  const payload = { student_id: studentId, activity: slug, status, updated_at: new Date().toISOString() };
  if (score != null) payload.score = score;
  await supabase.from('activity_progress').upsert(payload, { onConflict: 'student_id,activity' });
}

// Lightweight validation so an AI/builder can't save a broken activity.
function validateDefinition(kind, def) {
  if (!def || typeof def !== 'object' || Array.isArray(def)) return { ok: false, error: 'Definition must be a JSON object.' };
  if (kind === 'linear-system') {
    if (!['cramers', 'gaussian', 'gaussjordan', 'jacobi', 'seidel'].includes(def.solver)) {
      return { ok: false, error: 'Linear-system definitions need a valid "solver" (cramers, gaussian, gaussjordan, jacobi, seidel).' };
    }
  }
  if (!Array.isArray(def.steps) || def.steps.length === 0) {
    return { ok: false, error: 'Definition needs a non-empty "steps" array.' };
  }
  for (const step of def.steps) {
    if (!step || typeof step !== 'object') return { ok: false, error: 'Each step must be an object.' };
    if (step.key == null) return { ok: false, error: 'Each step needs a numeric "key".' };
    if (!step.title) return { ok: false, error: `Step ${step.key} needs a "title".` };
    // Linear-system steps must be solvable (matrix/setup/inputs). Other kinds
    // may include informational steps (a prompt with no inputs).
    if (kind === 'linear-system' && !step.matrix && !step.setup && !Array.isArray(step.inputs)) {
      return { ok: false, error: `Step ${step.key} needs "inputs", "matrix": true, or "setup": true.` };
    }
    if (Array.isArray(step.inputs)) {
      for (const inp of step.inputs) {
        if (!inp || !inp.key || !inp.label) return { ok: false, error: `Step ${step.key} inputs need "key" and "label".` };
        if (inp.expected === undefined || inp.expected === '') return { ok: false, error: `Step ${step.key} input "${inp.key}" needs an "expected" answer.` };
      }
    }
  }
  return { ok: true };
}
