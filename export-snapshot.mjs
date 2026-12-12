#!/usr/bin/env node
// Exports every table ergoscope.html reads into a single bundled snapshot, so
// the deployed page never queries a database at runtime.
//
// Why: a free Supabase project pauses after 7 days idle. Portfolio traffic is
// bursty by nature — a visitor arrives once, weeks apart — which is exactly the
// profile that guarantees a paused project and a page that renders blank with
// no error. The collector still runs twice weekly; only delivery changes.
//
//   node export-snapshot.mjs        -> snapshot.json

import { writeFile } from 'node:fs/promises';

const SB   = process.env.SUPABASE_URL || '';            // your Supabase project URL
const KEY  = process.env.SUPABASE_PUBLISHABLE_KEY || ''; // publishable key only; never a service-role key
const H   = { apikey: KEY, Authorization: 'Bearer ' + KEY };

async function get(path) {
  const r = await fetch(SB + '/rest/v1/' + path, { headers: H });
  if (!r.ok) throw new Error(`${path} -> HTTP ${r.status}`);
  return r.json();
}

// role_snapshot is the big one and PostgREST caps a page at 1000.
async function getAll(table) {
  const out = [];
  for (let off = 0; ; off += 1000) {
    const b = await get(`${table}?select=*&offset=${off}&limit=1000`);
    out.push(...b);
    process.stdout.write(`\r  ${table}: ${out.length} rows`);
    if (b.length < 1000) break;
  }
  process.stdout.write('\n');
  return out;
}

// Each key mirrors exactly one query in ergoscope.html, including its filter and
// ordering, so the page can read the file without re-implementing PostgREST.
const snap = { exported_at: new Date().toISOString(), source: 'supabase' };

snap.role_snapshot    = await getAll('role_snapshot');
snap.finding          = await get('finding?select=*&order=section.asc,ord.asc');
snap.run_status       = await get('run_status?select=run_date&status=eq.complete');
snap.data_availability= await get('data_availability?select=*');
snap.panel            = await get('panel?select=slug,name,description&archived=is.false&order=slug');
snap.panel_member     = await get('panel_member?select=panel_slug,company(name)');
snap.run_panel        = await get('run_panel?select=run_date,panel_slug,n_roles,status');

// The stamp the page shows. Derived, never typed.
const runs = [...new Set(snap.role_snapshot.map(r => r.run_date))].sort();
snap.latest_run = runs[runs.length - 1] ?? null;
snap.runs = runs;

await writeFile(new URL('./snapshot.json', import.meta.url), JSON.stringify(snap));

const kb = n => (JSON.stringify(n).length / 1024).toFixed(0) + 'KB';
console.log('\n  exported_at  ' + snap.exported_at);
console.log('  latest_run   ' + snap.latest_run + `  (${runs.length} run(s): ${runs.join(', ')})`);
for (const k of ['role_snapshot','finding','run_status','data_availability','panel','panel_member','run_panel'])
  console.log(`  ${k.padEnd(18)} ${String(snap[k].length).padStart(5)} rows  ${kb(snap[k])}`);
console.log(`  ${'TOTAL'.padEnd(18)}       ${kb(snap)}`);
