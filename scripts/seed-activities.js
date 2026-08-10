// Seeds the built-in numerical-method activities into Supabase.
// Reads credentials from .env.local (never printed).
//
//   npm run db:seed
//
import fs from 'node:fs';
import path from 'node:path';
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
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
