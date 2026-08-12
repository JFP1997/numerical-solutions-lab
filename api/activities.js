// /api/activities — list activities + fetch a full activity definition.
import { supabase, json, envReady } from '../lib/db.js';

function summarize(a) {
  return {
    slug: a.slug,
    title: a.title,
    description: a.description,
    icon: a.icon,
    color: a.color,
    kind: a.kind,
    topic: a.topic || 'System of Linear Equations',
    usage_instructions: a.usage_instructions || '',
    sort_order: a.sort_order,
  };
}

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (!envReady()) return json(res, 500, { error: 'Supabase is not configured.' });

  const body = req.body || {};
  const action = body.action;

  // LIST — all active activities (+ this student's progress when an id is given).
  if (action === 'list') {
    const id = String(body.id || '').trim();
    const { data: acts, error } = await supabase
      .from('activities')
      .select('*')
      .eq('status', 'active')
      .order('sort_order', { ascending: true });
    if (error) return json(res, 500, { success: false, message: error.message });

    let progress = {};
    if (id) {
      const { data: rows } = await supabase
        .from('activity_progress')
        .select('*')
        .eq('student_id', id);
      for (const r of rows || []) progress[r.activity] = { status: r.status, score: r.score };
    }
    return json(res, 200, { success: true, activities: (acts || []).map(summarize), progress });
  }

  // GET — full definition for one activity (used by the module workspace).
  if (action === 'get') {
    const slug = String(body.slug || '').trim();
    const { data: a, error } = await supabase
      .from('activities')
      .select('*')
      .eq('slug', slug)
      .maybeSingle();
    if (error) return json(res, 500, { success: false, message: error.message });
    if (!a) return json(res, 404, { success: false, message: 'Activity not found.' });
    return json(res, 200, {
      success: true,
      activity: {
        slug: a.slug,
        title: a.title,
        description: a.description,
        icon: a.icon,
        color: a.color,
        kind: a.kind,
        topic: a.topic || 'System of Linear Equations',
        usage_instructions: a.usage_instructions || '',
        definition: a.definition,
      },
    });
  }

  return json(res, 400, { error: 'Unknown action' });
}
