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
  const ADMIN_USER = env.ADMIN_USERNAME || 'adminjhundel';
  const ADMIN_PASS = env.ADMIN_PASSWORD || 'jhundel1497';
  const salt = crypto.randomBytes(8).toString('hex');
  const hash = crypto.createHash('sha256').update(salt + ':' + ADMIN_PASS).digest('hex');
  const { data: existingAdmin } = await supabase
    .from('accounts').select('id').eq('id', ADMIN_USER).eq('role', 'admin').maybeSingle();
  if (existingAdmin) {
    console.log(`✓ admin exists: ${ADMIN_USER} (password unchanged)`);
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
    });
    if (aErr) console.error(`✗ admin seed: ${aErr.message}`);
    else console.log(`✓ seeded admin: ${ADMIN_USER}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
