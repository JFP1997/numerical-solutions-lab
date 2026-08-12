// /api/auth — session, register, login, forgot/reset password, profile
import crypto from 'node:crypto';
import { supabase, authClient, json, envReady, makeSalt, hashPassword, verifyPassword, REQUIRE_APPROVAL, MIN_PASSWORD_LEN } from '../lib/db.js';
import { appBaseUrl, sendEmail, resetEmailHtml } from '../lib/email.js';
import { driveConfigured, uploadToDrive } from '../lib/drive.js';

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

  // FORGOT PASSWORD — issue a reset token and email a custom reset link via Brevo SMTP.
  if (action === 'forgot') {
    const q = String(body.q || '').trim();
    if (!q) return json(res, 200, { success: false, message: 'Enter your student ID or email.' });
    let { data: acc } = await supabase.from('accounts').select('*').eq('id', q).maybeSingle();
    if (!acc) acc = (await supabase.from('accounts').select('*').ilike('email', q).maybeSingle()).data;
    // Always respond the same way (don't leak which IDs exist).
    if (!acc || !acc.email) {
      return json(res, 200, { success: false, message: 'If that account exists and has an email on file, a reset link has been sent.' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    await supabase.from('password_resets').insert({ account_id: acc.id, token, expires_at: expiresAt });
    const resetUrl = appBaseUrl() + '/?reset=' + token + '&id=' + encodeURIComponent(acc.id);
    const emailRes = await sendEmail(acc.email, 'Reset your password — Numerical Solutions Lab', resetEmailHtml(`${acc.first_name} ${acc.last_name}`.trim() || acc.id, resetUrl));
    console.log('[auth] forgot-password for ' + acc.id + (emailRes.ok ? ' (email sent via Brevo)' : ' (' + emailRes.reason + ')'));
    return json(res, 200, {
      success: true,
      devLink: emailRes.ok ? undefined : resetUrl, // shown only when the email couldn't be sent
      message: emailRes.ok
        ? 'A password-reset link has been emailed to your account.'
        : 'Reset link generated, but the email could not be sent. The link is shown below for this deployment.',
    });
  }

  // RESET PASSWORD — Supabase recovery link (token_hash or access_token) or legacy token.
  if (action === 'resetpassword') {
    const pwd = String(body.password || '');
    if (pwd.length < MIN_PASSWORD_LEN) {
      return json(res, 200, { success: false, message: 'Password too short (min ' + MIN_PASSWORD_LEN + ').' });
    }
    const tokenHash = String(body.tokenHash || body.token_hash || '').trim();
    const accessToken = String(body.accessToken || '').trim();
    let authUser = null;
    if (tokenHash) {
      // Recovery link from the Supabase email (token_hash landing or our dev link).
      const v = await authClient().auth.verifyOtp({ type: 'recovery', token_hash: tokenHash });
      if (v.error || !v.data || !v.data.user) {
        return json(res, 200, { success: false, message: 'This reset link is invalid or has expired.' });
      }
      authUser = v.data.user;
    } else if (accessToken) {
      // Recovery landing after Supabase verified the email link (implicit session in the URL hash).
      const u = await authClient().auth.getUser(accessToken);
      if (u.error || !u.data || !u.data.user) {
        return json(res, 200, { success: false, message: 'This reset session is invalid or has expired.' });
      }
      authUser = u.data.user;
    } else if (body.token && body.id) {
      // Legacy emailed token (custom flow, kept for old reset links).
      const token = String(body.token).trim();
      const id = String(body.id).trim();
      const { data: rec } = await supabase.from('password_resets').select('*').eq('token', token).eq('account_id', id).maybeSingle();
      if (!rec || rec.used || new Date(rec.expires_at).getTime() < Date.now()) {
        return json(res, 200, { success: false, message: 'This reset link is invalid or has expired.' });
      }
      const salt = makeSalt();
      const hash = hashPassword(pwd, salt);
      const { error } = await supabase.from('accounts').update({ password_salt: salt, password_hash: hash, updated_at: new Date().toISOString() }).eq('id', id);
      if (error) return json(res, 500, { success: false, message: 'Could not update the password.' });
      await supabase.from('password_resets').update({ used: true }).eq('id', rec.id);
      return json(res, 200, { success: true, message: 'Password updated — you can now log in.' });
    } else {
      return json(res, 200, { success: false, message: 'Invalid reset link.' });
    }

    // Update the Supabase Auth password so the Auth-side record matches too.
    const up = await supabase.auth.admin.updateUserById(authUser.id, { password: pwd });
    if (up.error) return json(res, 500, { success: false, message: 'Could not update the password.' });

    // Update our accounts table so the custom login uses the new password.
    // Prefer the account's email (the reset link was sent to it); fall back to
    // the account_id recorded on the Supabase Auth user.
    const meta = authUser.user_metadata || {};
    const accEmail = String(authUser.email || '').toLowerCase();
    const accId = meta.account_id || null;
    const salt = makeSalt();
    const hash = hashPassword(pwd, salt);
    const patch = { password_salt: salt, password_hash: hash, updated_at: new Date().toISOString() };
    let upd = null;
    let matchedId = null;
    if (accEmail) {
      upd = await supabase.from('accounts').update(patch).ilike('email', accEmail);
      if (!upd.error) {
        const m = await supabase.from('accounts').select('id').ilike('email', accEmail).maybeSingle();
        if (m.data) matchedId = m.data.id;
      }
    } else if (accId) {
      upd = await supabase.from('accounts').update(patch).eq('id', accId);
      matchedId = accId;
    }
    if (upd && upd.error) return json(res, 500, { success: false, message: 'Could not update the account password.' });
    if (matchedId) await supabase.from('password_resets').update({ used: true }).eq('account_id', matchedId);
    return json(res, 200, { success: true, message: 'Password updated — you can now log in.' });
  }

  // CHANGE PASSWORD (from the profile, requires the current password).
  if (action === 'changepassword') {
    const id = String(body.id || '').trim();
    const cur = String(body.currentPassword || '');
    const pwd = String(body.newPassword || '');
    if (pwd.length < MIN_PASSWORD_LEN) return json(res, 200, { success: false, message: 'New password must be at least ' + MIN_PASSWORD_LEN + ' characters.' });
    const { data: acc } = await supabase.from('accounts').select('*').eq('id', id).maybeSingle();
    if (!acc || !verifyPassword(cur, acc.password_salt, acc.password_hash)) {
      return json(res, 200, { success: false, message: 'Current password is incorrect.' });
    }
    const salt = makeSalt();
    const hash = hashPassword(pwd, salt);
    await supabase.from('accounts').update({ password_salt: salt, password_hash: hash, updated_at: new Date().toISOString() }).eq('id', id);
    return json(res, 200, { success: true, message: 'Password updated.' });
  }

  // UPDATE PROFILE (name + email; requires the current password).
  if (action === 'updateprofile') {
    const id = String(body.id || '').trim();
    const pwd = String(body.password || '');
    const { data: acc } = await supabase.from('accounts').select('*').eq('id', id).maybeSingle();
    if (!acc || !verifyPassword(pwd, acc.password_salt, acc.password_hash)) {
      return json(res, 200, { success: false, message: 'Incorrect password.' });
    }
    const f = String(body.firstName || acc.first_name).trim();
    const l = String(body.lastName || acc.last_name).trim();
    const email = String(body.email || '').trim();
    const { error } = await supabase.from('accounts')
      .update({ first_name: f, last_name: l, email, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return json(res, 500, { success: false, message: 'Could not update the profile.' });
    await supabase.from('module_status').upsert({ student_id: id, name: `${l}, ${f}` }, { onConflict: 'student_id' });
    return json(res, 200, { success: true, message: 'Profile updated.', firstName: f, lastName: l, email });
  }

  // UPLOAD PROFILE PICTURE (requires the current password; stored in lab-files).
  if (action === 'uploadavatar') {
    const id = String(body.id || '').trim();
    const pwd = String(body.password || '');
    const { data: acc } = await supabase.from('accounts').select('*').eq('id', id).maybeSingle();
    if (!acc || !verifyPassword(pwd, acc.password_salt, acc.password_hash)) {
      return json(res, 200, { success: false, message: 'Incorrect password.' });
    }
    if (!body.fileData) return json(res, 200, { success: false, message: 'No image provided.' });
    const ext = String(body.oldName || 'png').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
    try {
      const buf = Buffer.from(body.fileData, 'base64');
      // Prefer Google Drive for avatars when a service account is configured.
      if (driveConfigured()) {
        const d = await uploadToDrive('avatar_' + id + '_' + Date.now() + '.' + ext, body.mimeType || 'image/png', body.fileData);
        if (d.ok) {
          await supabase.from('accounts').update({ avatar_url: d.url, updated_at: new Date().toISOString() }).eq('id', id);
          return json(res, 200, { success: true, avatarUrl: d.url, message: 'Profile picture updated.' });
        }
      }
      const path = 'avatars/' + id + '_' + Date.now() + '.' + ext;
      const { error: upErr } = await supabase.storage.from('lab-files').upload(path, buf, { contentType: body.mimeType || 'image/png', upsert: true });
      if (upErr) return json(res, 200, { success: false, message: 'Upload failed: ' + upErr.message });
      const url = supabase.storage.from('lab-files').getPublicUrl(path).data.publicUrl;
      await supabase.from('accounts').update({ avatar_url: url, updated_at: new Date().toISOString() }).eq('id', id);
      return json(res, 200, { success: true, avatarUrl: url, message: 'Profile picture updated.' });
    } catch (e) {
      return json(res, 200, { success: false, message: 'Could not save the image.' });
    }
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
      avatarUrl: acc.avatar_url || '',
      completedDbModules,
      latestScores,
      inProgressModules,
      activities: (activities || []).map((a) => {
        const def = a.definition || {};
        const stepCount = (def.steps && def.steps.length) || 0;
        const timeLimitMinutes = (def.config && def.config.timeLimitMinutes) || 20;
        return {
          slug: a.slug, title: a.title, description: a.description,
          icon: a.icon, color: a.color, kind: a.kind, sort_order: a.sort_order,
          topic: a.topic || 'System of Linear Equations', usage_instructions: a.usage_instructions || '',
          stepCount, timeLimitMinutes,
        };
      }),
      progress,
    });
  }

  // REVIEWS / RECOMMENDATIONS
  if (action === 'listreviews') {
    const { data } = await supabase.from('reviews').select('*').order('id', { ascending: false }).limit(50);
    return json(res, 200, {
      success: true,
      reviews: (data || []).map((r) => ({ id: r.id, name: r.name, rating: r.rating, comment: r.comment, created_at: r.created_at })),
    });
  }
  if (action === 'submitreview') {
    const id = String(body.id || '').trim();
    const rating = Math.min(5, Math.max(1, Number(body.rating) || 5));
    const comment = String(body.comment || '').trim().slice(0, 2000);
    const { data: acc } = await supabase.from('accounts').select('*').eq('id', id).maybeSingle();
    if (!acc || acc.status !== 'approved') {
      return json(res, 200, { success: false, message: 'Your account must be approved to post a review.' });
    }
    const { error } = await supabase.from('reviews').insert({
      student_id: id, name: `${acc.first_name} ${acc.last_name}`.trim() || id, rating, comment,
    });
    return json(res, 200, { success: !error, message: error ? 'Could not submit the review.' : 'Thank you for your feedback!' });
  }

  return json(res, 400, { error: 'Unknown action' });
}
