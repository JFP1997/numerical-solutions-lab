// ============================================================
// Custom email sender (password reset).
// Sends through Brevo. Preferred path: the Brevo REST API using the
// xkeysib- API key (BREVO_API_KEY). Fallback: Brevo SMTP
// (BREVO_SMTP_USER + BREVO_SMTP_KEY). If neither is configured the
// reset link is returned to the caller as a dev link.
// ============================================================
import nodemailer from 'nodemailer';

export function appBaseUrl() {
  return process.env.APP_URL || 'https://numerical-solutions-lab.vercel.app';
}

const FROM_EMAIL = () => process.env.EMAIL_FROM || 'jhundelfpajarillaga@gmail.com';
const FROM_NAME = () => process.env.EMAIL_FROM_NAME || 'Numerical Solutions Lab';

export async function sendEmail(to, subject, html, text) {
  if (!to) return { ok: false, reason: 'no-recipient' };
  const apiKey = (process.env.BREVO_API_KEY || '').trim();

  // Preferred: Brevo REST API (uses the xkeysib- API key).
  if (apiKey) {
    try {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sender: { email: FROM_EMAIL(), name: FROM_NAME() },
          to: [{ email: to }],
          subject,
          htmlContent: html,
          textContent: text || html.replace(/<[^>]+>/g, ' '),
        }),
      });
      if (r.ok) return { ok: true };
      const bodyTxt = (await r.text()).slice(0, 160);
      return { ok: false, reason: 'brevo-api:' + r.status + ':' + bodyTxt };
    } catch (e) {
      return { ok: false, reason: 'brevo-api:' + (e && e.message ? e.message : e) };
    }
  }

  // Fallback: Brevo SMTP.
  const user = process.env.BREVO_SMTP_USER;
  const key = process.env.BREVO_SMTP_KEY;
  if (user && key) {
    try {
      const transporter = nodemailer.createTransport({
        host: process.env.BREVO_SMTP_HOST || 'smtp-relay.brevo.com',
        port: Number(process.env.BREVO_SMTP_PORT || 587),
        secure: false, // STARTTLS (587)
        auth: { user, pass: key },
      });
      await transporter.sendMail({
        from: FROM_NAME() + ' <' + FROM_EMAIL() + '>',
        to,
        subject,
        html,
        text: text || html.replace(/<[^>]+>/g, ' '),
      });
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: 'brevo-smtp:' + (e && e.message ? e.message : e) };
    }
  }

  return { ok: false, reason: 'no-provider', html };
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
