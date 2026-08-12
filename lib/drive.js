// ============================================================
// Google Drive uploads for solution files + avatars.
//
// Two ways to authorize (no Google Cloud project needed for #1):
//   1) A Google Apps Script web app (recommended — runs as your own
//      Google account, so no service account / Cloud project). Set
//      GAS_WEBAPP_URL to the deployed /exec URL. The script lives in
//      scripts/gas-uploader.gs — paste it into a new Apps Script
//      project and deploy as "Web app, execute as me, anyone".
//   2) A Google service account (env GOOGLE_SERVICE_ACCOUNT_JSON).
//
// Uploads go into GOOGLE_DRIVE_FOLDER_ID (default: the shared
// Numerical Solutions Lab folder) and each file is made viewable by
// anyone with the link. If neither is configured, the app falls back
// to Supabase Storage (unchanged behaviour).
// ============================================================
import crypto from 'node:crypto';

const DEFAULT_FOLDER = '1I_KhvWLtWAbjXJkjl8iIWxVB-bkZCHD9';

function loadServiceAccount() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const json = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const sa = JSON.parse(json);
    if (!sa.client_email || !sa.private_key) return null;
    return sa;
  } catch (e) {
    return null;
  }
}

export function driveConfigured() {
  return !!process.env.GAS_WEBAPP_URL || !!loadServiceAccount();
}

async function getAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/drive.file',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  };
  const signingInput = b64(header) + '.' + b64(claims);
  const signature = crypto.sign('RSA-SHA256', Buffer.from(signingInput), sa.private_key);
  const assertion = signingInput + '.' + signature.toString('base64url');

  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }).toString(),
  });
  const d = await r.json();
  if (!r.ok || !d.access_token) throw new Error('oauth-token: ' + JSON.stringify(d));
  return d.access_token;
}

// Uploads a file to Drive. Returns { ok, id, url } where url is a
// directly-viewable link (drive.google.com/uc?export=view).
export async function uploadToDrive(fileName, mime, base64Data, folderId) {
  const folder = folderId || process.env.GOOGLE_DRIVE_FOLDER_ID || DEFAULT_FOLDER;
  // Preferred: Google Apps Script web app (runs as the owner's Google account).
  const gasUrl = process.env.GAS_WEBAPP_URL;
  if (gasUrl) {
    try {
      const r = await fetch(gasUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName, mimeType: mime, data: base64Data, folderId: folder }),
      });
      const d = await r.json();
      if (r.ok && d && d.ok && d.url) return { ok: true, id: d.id, url: d.url };
      return { ok: false, reason: 'gas:' + (d && d.error ? d.error : r.status) };
    } catch (e) {
      return { ok: false, reason: 'gas:' + (e && e.message ? e.message : e) };
    }
  }

  // Fallback: Google service account (Drive API).
  const sa = loadServiceAccount();
  if (!sa) return { ok: false, reason: 'no-service-account' };
  const token = await getAccessToken(sa);
  const buf = Buffer.from(base64Data, 'base64');
  const boundary = '----Numsol' + Date.now() + Math.floor(Math.random() * 1e6);
  const meta = JSON.stringify({ name: fileName, parents: [folder] });
  const head = Buffer.from(
    '--' + boundary + '\r\n' +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' + meta + '\r\n' +
    '--' + boundary + '\r\n' +
    'Content-Type: ' + mime + '\r\n\r\n',
    'utf8'
  );
  const tail = Buffer.from('\r\n--' + boundary + '--\r\n', 'utf8');
  const body = Buffer.concat([head, buf, tail]);

  const up = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'multipart/related; boundary=' + boundary,
    },
    body,
  });
  const ud = await up.json();
  if (!up.ok || !ud.id) throw new Error('drive-upload: ' + JSON.stringify(ud));

  // Make it viewable by anyone with the link (so students/admins can open it).
  await fetch('https://www.googleapis.com/drive/v3/files/' + ud.id + '/permissions', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'reader', type: 'anyone' }),
  }).catch(() => {});

  return { ok: true, id: ud.id, url: 'https://drive.google.com/uc?export=view&id=' + ud.id };
}
