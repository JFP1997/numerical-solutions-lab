// Seeds the built-in numerical-method activities into Supabase.
// Reads credentials from .env.local (never printed).
//
//   npm run db:seed
//
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { BUILTIN_ACTIVITIES } from '../lib/activity-defs.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.join(__dirname, '..', '.env.local');

function loadEnv() {
  const out = {};
  if (!fs.existsSync(envFile)) return out;
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

const env = loadEnv();
const url = env.SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY missing from .env.local');
  process.exit(1);
}

const supabase = createClient(url, key);

async function main() {
  // Ensure the public solution-files bucket exists (idempotent). The CLI can't
  // create storage buckets, but the service-role Storage API can — this keeps
  // uploads working after a fresh `npm run db:seed`.
  const { data: buckets, error: bErr } = await supabase.storage.listBuckets();
  if (bErr) {
    console.error(`✗ could not list storage buckets: ${bErr.message}`);
  } else if (!(buckets || []).some((b) => b.name === 'lab-files')) {
    const { error: cErr } = await supabase.storage.createBucket('lab-files', { public: true });
    if (cErr) console.error(`✗ could not create lab-files bucket: ${cErr.message}`);
    else console.log('✓ created public lab-files storage bucket');
  } else {
    console.log('✓ lab-files storage bucket exists');
  }

  for (const a of BUILTIN_ACTIVITIES) {
    const { data: existing } = await supabase
      .from('activities')
      .select('id')
      .eq('slug', a.slug)
      .maybeSingle();

    const payload = {
      slug: a.slug,
      title: a.title,
      description: a.description,
      icon: a.icon,
      color: a.color,
      kind: a.kind,
      definition: a.definition,
      topic: a.topic || 'System of Linear Equations',
      usage_instructions: a.usage_instructions || '',
      status: 'active',
      sort_order: a.sort_order,
    };

    const { error } = await supabase
      .from('activities')
      .upsert(payload, { onConflict: 'slug' });

    if (error) {
      console.error(`✗ ${a.slug}: ${error.message}`);
    } else {
      console.log(`${existing ? '✓ updated ' : '✓ seeded  '} ${a.slug} — ${a.title}`);
    }
  }

  const { count, error: cErr } = await supabase
    .from('activities')
    .select('id', { count: 'exact', head: true });
  if (cErr) console.error('Could not count activities:', cErr.message);
  else console.log(`\nTotal activities in DB: ${count}`);

  // Default instructor account (username + password).
  // The admin password is stored in PLAINTEXT (password_plain) so it can be
  // read directly in the Supabase accounts table. The salted hash is also kept
  // for backwards compatibility, but the portal now logs admins in via
  // password_plain.
  const ADMIN_USER = env.ADMIN_USERNAME || 'adminjhundel';
  const ADMIN_PASS = env.ADMIN_PASSWORD || 'jhundel1497';
  const salt = crypto.randomBytes(8).toString('hex');
  const hash = crypto.createHash('sha256').update(salt + ':' + ADMIN_PASS).digest('hex');
  const { data: existingAdmin } = await supabase
    .from('accounts').select('id').eq('id', ADMIN_USER).eq('role', 'admin').maybeSingle();
  if (existingAdmin) {
    // Backfill/refresh the plain-text password (and matching hash) so the
    // configured credentials ALWAYS work, even after re-seeding.
    const { error: uErr } = await supabase.from('accounts').update({
      password_plain: ADMIN_PASS,
      password_salt: salt,
      password_hash: hash,
      status: 'approved',
    }).eq('id', ADMIN_USER).eq('role', 'admin');
    if (uErr) console.error(`✗ admin update: ${uErr.message}`);
    else console.log(`✓ admin updated: ${ADMIN_USER} (password_plain set)`);
  } else {
    const { error: aErr } = await supabase.from('accounts').insert({
      id: ADMIN_USER,
      first_name: 'Instructor',
      last_name: 'Account',
      email: '',
      role: 'admin',
      status: 'approved',
      approved_at: new Date().toISOString(),
      password_salt: salt,
      password_hash: hash,
      password_plain: ADMIN_PASS,
    });
    if (aErr) console.error(`✗ admin seed: ${aErr.message}`);
    else console.log(`✓ seeded admin: ${ADMIN_USER} (password_plain set)`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
