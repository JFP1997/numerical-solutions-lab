// ============================================================
// Custom email sender (password reset).
// Sends through Brevo (ex-Sendinblue) SMTP when BREVO_SMTP_USER +
// BREVO_SMTP_KEY are set; otherwise the reset link is returned to
// the caller as a dev link (fallback).
// ============================================================
import nodemailer from 'nodemailer';

export function appBaseUrl() {
  return process.env.APP_URL || 'https://numerical-solutions-lab.vercel.app';
}

export async function sendEmail(to, subject, html, text) {
  const user = process.env.BREVO_SMTP_USER;
  const key = process.env.BREVO_SMTP_KEY;
  if (!to) return { ok: false, reason: 'no-recipient' };
  if (!user || !key) {
    return { ok: false, reason: 'no-provider', html };
  }
  try {
    const transporter = nodemailer.createTransport({
      host: process.env.BREVO_SMTP_HOST || 'smtp-relay.brevo.com',
      port: Number(process.env.BREVO_SMTP_PORT || 587),
      secure: false, // STARTTLS (587)
      auth: { user, pass: key },
    });
    await transporter.sendMail({
      from: process.env.EMAIL_FROM || 'Numerical Solutions Lab <no-reply@numerical-solutions-lab.vercel.app>',
      to,
      subject,
      html,
      text: text || html.replace(/<[^>]+>/g, ' '),
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: 'brevo:' + (e && e.message ? e.message : e) };
  }
}

// Custom HTML template for the password-reset email.
export function resetEmailHtml(name, resetUrl) {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><style>
  body{font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;background:#eef1f8;margin:0;padding:24px}
  .card{max-width:520px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 10px 30px rgba(31,41,55,.10)}
  .head{background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;padding:20px 24px;font-size:18px;font-weight:800}
  .body{padding:24px;color:#1c2333;font-size:15px;line-height:1.6}
  a.btn{display:inline-block;margin:18px 0;background:linear-gradient(135deg,#4f46e5,#7c3aed);color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:700}
  .muted{color:#6b7280;font-size:13px}
</style></head>
<body>
  <div class="card">
    <div class="head">Numerical Solutions Laboratory — Password reset</div>
    <div class="body">
      <p>Hello ${name || 'student'},</p>
      <p>We received a request to reset your password. Click the button below — the link is valid for <b>1 hour</b>:</p>
      <p style="text-align:center"><a class="btn" href="${resetUrl}" target="_blank">Reset my password</a></p>
      <p class="muted">If the button doesn't work, copy and paste this link into your browser:<br><span style="word-break:break-all">${resetUrl}</span></p>
      <p class="muted">If you didn't request this, you can safely ignore this email.</p>
    </div>
  </div>
</body>
</html>`;
}
