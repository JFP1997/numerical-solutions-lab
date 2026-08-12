// ============================================================
// Migrate existing solution files + avatars from Supabase Storage
// to the Google Drive folder.
//
//   node --env-file=.env.local scripts/migrate-to-drive.js [--delete]
//
// Downloads every file in the `lab-files` bucket and uploads it to
// Google Drive (via the configured service account). Pass `--delete`
// to also remove each file from Supabase Storage after a successful
// Drive upload (frees Supabase space).
// ============================================================
import { supabase } from '../lib/db.js';
import { driveConfigured, uploadToDrive } from '../lib/drive.js';

const DELETE_AFTER = process.argv.includes('--delete');

if (!driveConfigured()) {
  console.error('✗ Google Drive is not configured. Set GAS_WEBAPP_URL (Apps Script uploader, recommended — see scripts/gas-uploader.gs) or GOOGLE_SERVICE_ACCOUNT_JSON in .env.local');
  process.exit(1);
}

const bucket = supabase.storage.from('lab-files');
let uploaded = 0, skipped = 0, failed = 0;

async function walk(prefix) {
  const { data, error } = await bucket.list(prefix);
  if (error) { console.error('  ✗ list ' + (prefix || '/') + ': ' + error.message); return; }
  for (const item of data || []) {
    const path = prefix ? prefix + '/' + item.name : item.name;
    if (item.metadata && item.metadata.size != null) {
      // It's a file.
      try {
        const { data: blob, error: dlErr } = await bucket.download(path);
        if (dlErr || !blob) { console.error('  ✗ download ' + path + ': ' + (dlErr && dlErr.message)); failed++; continue; }
        const arr = new Uint8Array(await blob.arrayBuffer());
        const b64 = Buffer.from(arr).toString('base64');
        const mime = (item.metadata.mimetype || 'application/octet-stream');
        const d = await uploadToDrive(path.replace(/\//g, '__'), mime, b64);
        if (d.ok) {
          console.log('  ✓ ' + path + ' -> ' + d.url);
          uploaded++;
          if (DELETE_AFTER) {
            const rm = await bucket.remove([path]);
            if (rm.error) console.error('  ✗ could not delete from Supabase: ' + rm.error.message);
            else console.log('    (removed from Supabase)');
          }
        } else {
          console.error('  ✗ drive upload ' + path + ': ' + (d.reason || 'unknown'));
          failed++;
        }
      } catch (e) {
        console.error('  ✗ ' + path + ': ' + e.message);
        failed++;
      }
    } else {
      await walk(path); // folder
    }
  }
}

console.log('Migrating lab-files -> Google Drive' + (DELETE_AFTER ? ' (deleting from Supabase after upload)' : ''));
console.log('Top level:');
const { data: top } = await bucket.list('');
const folders = (top || []).filter((i) => !(i.metadata && i.metadata.size != null)).map((i) => i.name);
const files = (top || []).filter((i) => i.metadata && i.metadata.size != null).map((i) => i.name);
console.log('  folders: ' + (folders.join(', ') || '(none)'));
console.log('  loose files: ' + (files.join(', ') || '(none)'));
for (const f of files) {
  const path = f;
  try {
    const { data: blob } = await bucket.download(path);
    const b64 = Buffer.from(new Uint8Array(await blob.arrayBuffer())).toString('base64');
    const d = await uploadToDrive(path.replace(/\//g, '__'), 'application/octet-stream', b64);
    if (d.ok) { console.log('  ✓ ' + path); uploaded++; if (DELETE_AFTER) await bucket.remove([path]); }
    else { console.error('  ✗ ' + path); failed++; }
  } catch (e) { console.error('  ✗ ' + path + ': ' + e.message); failed++; }
}
for (const folder of folders) await walk(folder);

console.log('\nDone: ' + uploaded + ' uploaded, ' + skipped + ' skipped, ' + failed + ' failed' + (DELETE_AFTER ? ' (deleted from Supabase)' : ''));
process.exit(failed ? 1 : 0);
