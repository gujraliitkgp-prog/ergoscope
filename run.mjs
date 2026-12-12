#!/usr/bin/env node
/* ============================================================================
   ERGOSCOPE — twice-weekly runner (deterministic, zero-LLM)

   Why this exists: the run was designed as a three-stage agent driven by Chrome.
   Verified 2026-09-02, the database holds three runs ever, the last on
   2026-08-06 — begin_run was never even called, so no run was attempted for 27
   days while the page went on calling itself a twice-weekly index. On this
   machine the only scheduled jobs that survive are deterministic scripts; every
   agent-driven schedule is dead. So collection is rebuilt here as a script.

   Node has no CORS, which is the only reason Chrome was load-bearing. Every
   adapter in collect.cjs already runs in Node 18+, so nothing is reimplemented:
   this file is orchestration and gates, and classify.cjs remains the single
   source of truth for how text becomes a value.

   NOT COVERED, deliberately: stage 2's analyst findings need an LLM, and the
   DOM half of audit_rules.js needs a browser. This publishes roles, not
   findings. `finding` already lagged at 2026-08-04 while runs reached 08-06.

     node run.mjs              collect, gate, report. WRITES NOTHING.
     node run.mjs --write      the same, then begin_run/ingest/complete_run
     node run.mjs --write --deploy   ...then export the snapshot and deploy
   ============================================================================ */

import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
const require = createRequire(import.meta.url);
const Collect = require('./collect.cjs');

const SB   = process.env.SUPABASE_URL || '';            // your Supabase project URL
const KEY  = process.env.SUPABASE_PUBLISHABLE_KEY || ''; // publishable key only; never a service-role key
const H    = { apikey: KEY, Authorization: 'Bearer ' + KEY };
const HJ   = { ...H, 'content-type': 'application/json' };

// Weekly is exactly Supabase's 7-day idle-pause threshold, and the public page
// never touches the database, so nothing else keeps it awake. A midweek read is
// all it takes; without it a missed run can leave the project asleep and the
// next run unable to write.
if (process.argv.includes('--ping')) {
  const r = await fetch(`${SB}/rest/v1/run_status?select=run_date&limit=1`, { headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } });
  console.log(`ergoscope keep-alive ${new Date().toISOString()} -> HTTP ${r.status}`);
  process.exit(r.ok ? 0 : 1);
}

const WRITE  = process.argv.includes('--write');
const DEPLOY = process.argv.includes('--deploy');
// The run date is the collector's own day in IST, matching the schedule.
const RUN_DATE = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

const log = (...a) => console.log(...a);
const fail = (msg) => { console.error(`\n  HARD GATE — ${msg}\n  Run held. Nothing published; the page keeps its last good run.\n`); process.exit(1); };

async function get(path) {
  const r = await fetch(`${SB}/rest/v1/${path}`, { headers: H });
  if (!r.ok) throw new Error(`GET ${path} -> HTTP ${r.status}`);
  return r.json();
}
// PostgREST caps a page at 1000 rows. role_snapshot is far bigger than that, so a
// single GET silently truncates and every run-over-run percentage computed from it
// is fiction. export-snapshot.mjs already learned this; this is the same lesson.
async function getAll(path) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(`${SB}/rest/v1/${path}`, {
      headers: { ...H, Range: `${from}-${from + 999}` },
    });
    if (!r.ok) throw new Error(`GET ${path} -> HTTP ${r.status}`);
    const page = await r.json();
    out.push(...page);
    if (page.length < 1000) return out;
  }
}
async function rpc(fn, body) {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, { method: 'POST', headers: HJ, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`rpc/${fn} -> HTTP ${r.status} ${await r.text()}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

// ---------------------------------------------------------------------------
log(`\nERGOSCOPE run ${RUN_DATE}  ${WRITE ? '(WRITING)' : '(dry run — no writes)'}\n`);

const companies = (await get('company?select=*&active=eq.true&collect_ok=eq.true&order=slug'));
const prevRuns  = await get('run_status?select=run_date&status=eq.complete&order=run_date.desc&limit=1');
const prevDate  = prevRuns[0]?.run_date ?? null;
log(`  ${companies.length} collectable companies · last complete run ${prevDate ?? 'none'}\n`);

// Per-company counts from the last complete run, for the zero-drop and volume gates.
const prevCounts = {};
if (prevDate) {
  for (const r of await getAll(`role_snapshot?select=company&run_date=eq.${prevDate}`))
    prevCounts[r.company] = (prevCounts[r.company] ?? 0) + 1;
}

const all = [];
const problems = [];
for (const co of companies) {
  try {
    const { rows, raw, dupes, suspectSlug } = await Collect.collectCompany(RUN_DATE, co);
    // role_snapshot.source is NOT NULL and holds the ATS the row came from, not the
    // company. toRow does not set it — the agent used to. Registry ats_type maps
    // straight across except Google, whose careers site is registered as 'custom'.
    const source = co.slug === 'googleai' ? 'google_careers' : co.ats_type;
    for (const r of rows) r.source = source;
    all.push(...rows);
    const was = prevCounts[co.name] ?? null;
    const move = was ? ((rows.length - was) / was) * 100 : null;
    const flag = suspectSlug ? '  SUSPECT SLUG' : (move !== null && Math.abs(move) > 10 ? `  moved ${move > 0 ? '+' : ''}${move.toFixed(0)}%` : '');
    log(`  ${co.slug.padEnd(18)} ${String(rows.length).padStart(4)} rows  ${String(raw).padStart(4)} raw${dupes ? `  ${dupes} dupes` : ''}${flag}`);
    if (was && rows.length === 0) problems.push(`${co.slug} had ${was} roles last run and returned 0`);
    if (move !== null && Math.abs(move) > 40) problems.push(`${co.slug} moved ${move.toFixed(0)}% against the last complete run`);
  } catch (e) {
    log(`  ${co.slug.padEnd(18)} FETCH FAILED — ${e.message}`);
    problems.push(`${co.slug} fetch failed: ${e.message}`);
  }
}

// ---- gates ----------------------------------------------------------------
const seen = new Set(), dupKeys = [];
for (const r of all) {
  const k = `${r.company}|${r.ats_job_id}`;
  if (seen.has(k)) dupKeys.push(k); else seen.add(k);
}
if (dupKeys.length) problems.push(`${dupKeys.length} duplicate (company, ats_job_id) rows in this run`);

const FRONTIER = ['Anthropic', 'Cohere', 'Google AI', 'OpenAI', 'Perplexity', 'Scale AI', 'xAI'];
const frontierWithRows = FRONTIER.filter((n) => all.some((r) => r.company === n)).length;
if (frontierWithRows < 6) problems.push(`only ${frontierWithRows} of 7 frontier sources returned rows`);

log(`\n  TOTAL ${all.length} rows across ${new Set(all.map(r => r.company)).size} companies`);
if (prevDate) log(`  last complete run had ${Object.values(prevCounts).reduce((a, b) => a + b, 0)} rows`);

if (problems.length) { log(''); problems.forEach(p => log(`  · ${p}`)); fail(`${problems.length} gate(s) fired`); }
log(`\n  all gates passed`);

if (!WRITE) { log(`\n  Dry run. Re-run with --write to publish.\n`); process.exit(0); }

// ---- write ----------------------------------------------------------------
await rpc('begin_run', { p_run_date: RUN_DATE });
let written = 0;
for (let i = 0; i < all.length; i += 200) {
  written += (await rpc('ingest_roles', { p_run_date: RUN_DATE, p_rows: all.slice(i, i + 200) })) ?? 0;
}
log(`  ingested ${written} rows`);
await rpc('complete_run', { p_run_date: RUN_DATE, p_note: `deterministic runner, ${all.length} rows` });
log(`  run ${RUN_DATE} marked complete`);

if (!DEPLOY) { log(`\n  Published to the database. Re-run with --deploy to reach the site.\n`); process.exit(0); }

// ---- deliver: snapshot -> portfolio -> site --------------------------------
const HERE = new URL('.', import.meta.url).pathname;
const SITE = process.env.SITE_DIR || ''; // optional: a static site folder to copy the snapshot into
execFileSync('node', ['export-snapshot.mjs'], { cwd: HERE, stdio: 'inherit' });
if (SITE) {
  execFileSync('cp', [`${HERE}snapshot.json`, `${SITE}/public/ergoscope/snapshot.json`], { stdio: 'inherit' });
  execFileSync('./deploy.sh', [], { cwd: SITE, stdio: 'inherit' });
}
log(`\n  deployed\n`);
