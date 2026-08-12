/**
 * ============================================================
 * Google Apps Script — Drive file uploader for the
 * Numerical Solutions Laboratory.
 *
 * HOW TO DEPLOY (no Google Cloud / service account needed):
 *   1. Open https://script.google.com and create a NEW project.
 *   2. Delete the default Code.gs content and paste THIS whole file.
 *   3. Deploy -> New deployment -> type: Web app.
 *        Execute as:  Me (your Google account)
 *        Who has access: Anyone
 *   4. Copy the /exec URL and set it as GAS_WEBAPP_URL in
 *      .env.local and on Vercel.
 *
 * The folder it writes to defaults to the shared lab folder
 * (1I_KhvWLtWAbjXJkjl8iIWxVB-bkZCHD9); the app passes folderId.
 * ============================================================
 */

const DEFAULT_FOLDER_ID = '1I_KhvWLtWAbjXJkjl8iIWxVB-bkZCHD9';

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const folderId = body.folderId || DEFAULT_FOLDER_ID;
    const folder = DriveApp.getFolderById(folderId);
    const bytes = Utilities.base64Decode(body.data || '');
    const blob = Utilities.newBlob(bytes, body.mimeType || 'application/octet-stream', body.fileName || 'file');
    const file = folder.createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return json({ ok: true, id: file.getId(), url: 'https://drive.google.com/uc?export=view&id=' + file.getId() });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

function doGet() {
  return json({ ok: true, message: 'Numerical Solutions Lab Drive uploader is live.' });
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
