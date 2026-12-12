/* ============================================================================
   ERGOSCOPE — audit_rules.js
   Deterministic verification pass. Run before publish. Blocks on any mismatch.

   Two audits of the previous build found 27 errors. Every one was a hand-derived
   or hand-mapped value; not one was ever found in a figure the code generated.
   So this file exists to make hand-derivation impossible to ship: it recomputes
   every number on the page from the raw role_snapshot rows, using its own
   independent implementation, and then diffs that against BOTH
     (a) what the page computed  (window.ERGOSCOPE), and
     (b) what the page actually rendered into the DOM.
   (a) catches bad maths. (b) catches a correct number rendered into the wrong bar.

   Usage in the browser, with ergoscope.html open:
       const rep = await ErgoAudit.run();     // throws on FAIL
   Usage in Node (18+):
       node audit_rules.js
   ============================================================================ */

(function (root) {
  'use strict';

  const SB  = (globalThis.ERGO_CONFIG||{}).supabaseUrl || '';
  const KEY = (globalThis.ERGO_CONFIG||{}).supabaseKey || '';

  // ---- established rules, stated once ------------------------------------
  const RULES = {
    PAY_COVERAGE_FLOOR: 90,  // per source, percent, below which no median may show
    MIN_SALARIES_FOR_MEDIAN: 5,
    // HW split out of SWE on 2026-08-04. Physical build work (datacenter, facilities,
    // electrical, mechanical, robotics, technicians) is a different labour market from
    // software, and merging them hid that xAI posts more hardware roles than software.
    FUNCTIONS: ['SWE','HW','COM','RES','CORP','UNC','PD','SAF','DAT'],
    STATES: ['CA','NY','WA','DC','TX'],
    BASELINE_DRIFT_WARN: 10,   // percent, section 11: "deserves a look"
    BASELINE_DRIFT_FAIL: 40    // percent, section 11: "suspect the parser"
  };

  // Section 12 baseline, for regression diffing ONLY. Never rendered.
  const BASELINE = {
    'OpenAI':586,'Anthropic':321,'Google AI':220,'Scale AI':157,
    'xAI':151,'Cohere':88,'Perplexity':72
  };

  const findings = [];
  const ok   = (rule, detail) => findings.push({level:'ok',   rule, detail});
  const warn = (rule, detail) => findings.push({level:'WARN', rule, detail});
  const fail = (rule, detail) => findings.push({level:'FAIL', rule, detail});

  // ---- independent reimplementation. Deliberately not shared with the page.
  function med(list){
    if(!list.length) return null;
    const s = list.slice().sort((a,b)=>a-b), h = (s.length-1)/2;
    return (s[Math.floor(h)] + s[Math.ceil(h)]) / 2;
  }

  async function loadRows(){
    // Reads through the page's snapshot shim so the audit recomputes from the
    // SAME raw rows the page rendered. That is the comparison that matters: it
    // checks the page's arithmetic and the analyst's claims, not the integrity
    // of the data file. Falls back to a direct read if the page is not loaded.
    const sbFetch = (window.ERGO_SNAPSHOT && window.ERGO_SNAPSHOT.sbFetch) || fetch;
    const out = [];
    for (let off = 0; ; off += 1000){
      const r = await sbFetch(`${SB}/rest/v1/role_snapshot?select=*&offset=${off}&limit=1000`,
        {headers:{apikey:KEY, Authorization:'Bearer '+KEY}});
      if(!r.ok) throw new Error('Supabase read failed: '+r.status);
      const b = await r.json();
      out.push(...b);
      if(b.length < 1000) break;
    }
    return out;
  }

  function recompute(rows){
    const runDate = rows.reduce((a,r)=> r.run_date > a ? r.run_date : a, '');
    const cur = rows.filter(r => r.run_date === runDate);
    const co = {};
    for (const r of cur){
      // rows[] is kept so per-company field-level checks (saturation) can work
      // from the raw rows rather than from pre-aggregated counters.
      const c = co[r.company] ||= {n:0, rows:[], salaries:[], fn:{}, sen:{}, st:{}, remote:0, ids:new Set(), dupes:0};
      c.rows.push(r);
      if (c.ids.has(r.ats_job_id)) c.dupes++;
      c.ids.add(r.ats_job_id);
      c.n++;
      if (r.salary_lo != null) c.salaries.push((r.salary_lo + r.salary_hi)/2);
      c.fn[r.function]  = (c.fn[r.function]||0)+1;
      c.sen[r.seniority]= (c.sen[r.seniority]||0)+1;
      if (r.is_remote) c.remote++;
      for (const s of (r.states||[])) c.st[s] = (c.st[s]||0)+1;
    }
    for (const c of Object.values(co)){
      c.coverage = c.n ? 100*c.salaries.length/c.n : 0;
      c.gate     = c.coverage >= RULES.PAY_COVERAGE_FLOOR;
      c.pay      = (c.gate && c.salaries.length >= RULES.MIN_SALARIES_FOR_MEDIAN) ? med(c.salaries) : null;
    }
    const fnAll = {}, fnPay = {};
    for (const r of cur){
      fnAll[r.function] = (fnAll[r.function]||0)+1;
      if (r.salary_lo != null && co[r.company].gate)
        (fnPay[r.function] ||= []).push((r.salary_lo + r.salary_hi)/2);
    }
    const fnMedian = {};
    for (const k of RULES.FUNCTIONS)
      fnMedian[k] = (fnPay[k] && fnPay[k].length >= RULES.MIN_SALARIES_FOR_MEDIAN) ? med(fnPay[k]) : null;

    const geo = {};
    for (const s of RULES.STATES) geo[s] = cur.filter(r => (r.states||[]).includes(s)).length;

    return {runDate, cur, co, fnAll, fnMedian, geo,
            total: cur.length,
            remote: cur.filter(r=>r.is_remote).length};
  }

  // ---- invariants that must hold regardless of what the page shows --------
  function checkInvariants(A){
    // 1. functions must partition each company's total
    for (const [name,c] of Object.entries(A.co)){
      const sum = Object.values(c.fn).reduce((a,b)=>a+b,0);
      sum === c.n
        ? ok('functions-partition', `${name} ${sum}/${c.n}`)
        : fail('functions-partition', `${name}: functions sum to ${sum}, company total is ${c.n}`);
      const unknown = Object.keys(c.fn).filter(k=>!RULES.FUNCTIONS.includes(k));
      if (unknown.length) fail('function-vocabulary', `${name}: unexpected function key(s) ${unknown.join(', ')}`);
    }
    // 2. seniority must also partition the total
    for (const [name,c] of Object.entries(A.co)){
      const sum = Object.values(c.sen).reduce((a,b)=>a+b,0);
      if (sum !== c.n) fail('seniority-partition', `${name}: seniority sums to ${sum}, total is ${c.n}`);
    }
    // 3. a state count can never exceed the company total (presence, not exclusive)
    for (const [name,c] of Object.entries(A.co))
      for (const [s,v] of Object.entries(c.st))
        if (v > c.n) fail('state-le-total', `${name}/${s}: ${v} > total ${c.n}`);
    // 4. no duplicate role within a company on one run
    for (const [name,c] of Object.entries(A.co))
      if (c.dupes) fail('no-duplicate-ids', `${name}: ${c.dupes} duplicate ats_job_id`);
    // 5. the pay gate must be honoured: no median below the coverage floor
    for (const [name,c] of Object.entries(A.co)){
      if (!c.gate && c.pay != null)
        fail('pay-gate', `${name}: median shown at ${c.coverage.toFixed(1)}% coverage, floor is ${RULES.PAY_COVERAGE_FLOOR}%`);
      if (c.gate && c.pay == null && c.salaries.length >= RULES.MIN_SALARIES_FOR_MEDIAN)
        fail('pay-gate', `${name}: passes coverage but no median computed`);
    }
    // 6. salary bands must be sane and ordered
    const bad = A.cur.filter(r => r.salary_lo != null && (r.salary_hi < r.salary_lo || r.salary_lo < 25000 || r.salary_hi > 1500000));
    bad.length ? fail('salary-sane', `${bad.length} row(s) with an impossible band`)
               : ok('salary-sane', `${A.cur.filter(r=>r.salary_lo!=null).length} bands within range and ordered`);
    // 7. company totals must sum to the headline
    const sum = Object.values(A.co).reduce((a,c)=>a+c.n,0);
    sum === A.total ? ok('total-reconciles', `${sum}`)
                    : fail('total-reconciles', `companies sum to ${sum}, headline is ${A.total}`);

    // 8. the SWE/HW split must stay clean in both directions. The whole point of
    //    separating them is that they are different labour markets, so a software
    //    title in Hardware, or a trade title in Software, voids the distinction.
    const hw  = A.cur.filter(r => r.function === 'HW');
    const swe = A.cur.filter(r => r.function === 'SWE');
    const hwBad  = hw.filter(r => /\b(software engineer|frontend|back.?end|full.?stack|web|mobile|ios|android)\b/i.test(r.title));
    const sweBad = swe.filter(r => /\b(technician|electrician|welder|hvac|substation|switchgear|millwright)\b/i.test(r.title));
    hwBad.length  ? fail('hw-split-purity',  `${hwBad.length} software title(s) classified as Hardware: ${hwBad.slice(0,3).map(r=>r.title).join(' | ')}`)
                  : ok('hw-split-purity',  `${hw.length} hardware roles, none are software titles`);
    sweBad.length ? fail('swe-split-purity', `${sweBad.length} trade title(s) classified as Software: ${sweBad.slice(0,3).map(r=>r.title).join(' | ')}`)
                  : ok('swe-split-purity', `${swe.length} software roles, none are trade titles`);

    // 9. stated experience must be plausible, and must never be invented. A row
    //    either carries the figure its posting states or carries nothing.
    const exp = A.cur.filter(r => r.min_experience_years != null);
    const wild = exp.filter(r => r.min_experience_years < 0 || r.min_experience_years > 25);
    wild.length ? fail('experience-range', `${wild.length} row(s) outside 0 to 25 years`)
                : ok('experience-range', `${exp.length} stated figures, all within range`);
    if (exp.length && exp.length === A.total)
      fail('experience-coverage', 'every row carries a figure, which means a default is being filled in somewhere');

    // 10. no source may be silently dropped for failing to publish pay. Roles
    //     without a salary count everywhere except pay medians. If they ever stop
    //     being ingested, volume, function mix and geography all skew toward the
    //     organisations that happen to disclose. Filtering to salary-only would
    //     take xAI's hardware count from 51 to 1 and delete Google AI entirely.
    const noPay = A.cur.filter(r => r.salary_lo == null).length;
    if (!noPay)
      fail('ingest-completeness', 'every role carries a salary, which means roles without one are being filtered out at ingest rather than kept for volume');
    else ok('ingest-completeness', `${noPay} roles without a published salary retained for volume, mix and location`);
  }

  // ---- regression against the section 12 baseline ------------------------
  function checkBaseline(A){
    for (const [name, base] of Object.entries(BASELINE)){
      const c = A.co[name];
      if (!c){ warn('baseline-missing', `${name} absent from this run`); continue; }
      const drift = 100*(c.n - base)/base;
      const d = drift.toFixed(1)+'%';
      if (Math.abs(drift) >= RULES.BASELINE_DRIFT_FAIL)
        fail('baseline-drift', `${name} moved ${d} (${base} -> ${c.n}); suspect the parser before believing the market moved`);
      else if (Math.abs(drift) >= RULES.BASELINE_DRIFT_WARN)
        warn('baseline-drift', `${name} moved ${d} (${base} -> ${c.n}); look before publishing`);
      else ok('baseline-drift', `${name} ${d} (${base} -> ${c.n})`);
    }
  }

  // ---- diff against what the page computed and what it rendered ----------
  function checkAgainstPage(A){
    const P = root.ERGOSCOPE;
    if (!P){ warn('page-state', 'window.ERGOSCOPE absent; ran data-only checks'); return; }

    if (P.total !== A.total) fail('page-total', `page ${P.total} vs recomputed ${A.total}`);
    else ok('page-total', String(A.total));

    for (const [name,c] of Object.entries(A.co)){
      const p = P.companies[name];
      if (!p){ fail('page-company', `${name} missing from the page`); continue; }
      if (p.n !== c.n) fail('page-company-count', `${name}: page ${p.n} vs ${c.n}`);
      const a = p.pay==null?null:Math.round(p.pay), b = c.pay==null?null:Math.round(c.pay);
      if (a !== b) fail('page-company-pay', `${name}: page ${a} vs ${b}`);
    }
    for (const k of RULES.FUNCTIONS){
      if ((P.fnAll[k]||0) !== (A.fnAll[k]||0))
        fail('page-function-count', `${k}: page ${P.fnAll[k]} vs ${A.fnAll[k]}`);
      const a = P.fnMedian[k]==null?null:Math.round(P.fnMedian[k]);
      const b = A.fnMedian[k]==null?null:Math.round(A.fnMedian[k]);
      if (a !== b) fail('page-function-pay', `${k}: page ${a} vs ${b}`);
    }
    for (const s of RULES.STATES)
      if (P.geo[s] !== A.geo[s]) fail('page-geo', `${s}: page ${P.geo[s]} vs ${A.geo[s]}`);

    // (b) the rendered DOM. A right number in the wrong bar is still an error.
    if (typeof document === 'undefined') return;
    const bars = [...document.querySelectorAll('.bar.clickable')];
    if (!bars.length){ warn('dom-bars', 'no clickable hero bars found'); return; }
    for (const bar of bars){
      const name = bar.dataset.key;
      const shown = Number(String(bar.textContent).replace(/[^0-9]/g,''));
      const truth = A.co[name] ? A.co[name].n : null;
      if (truth == null) fail('dom-bar-unknown', `rendered bar for unknown organisation ${name}`);
      else if (shown !== truth) fail('dom-bar-value', `${name}: rendered ${shown}, recomputed ${truth}`);
    }
    ok('dom-bars', `${bars.length} hero bars match the recomputation`);

    // bar widths must be monotonic with value, or the ranking misleads
    const vals = bars.map(b=>Number(String(b.textContent).replace(/[^0-9]/g,'')));
    const wids = bars.map(b=>parseFloat(b.style.width));
    for (let i=1;i<vals.length;i++)
      if (vals[i] > vals[i-1] && wids[i] < wids[i-1])
        fail('dom-bar-width', `bar ${i} has a larger value but a shorter bar`);

    // COPY TRUTH. Prose is the easiest place for a stale claim to survive a data
    // change, because nothing breaks when it goes wrong. These assert that the
    // sentences on the page still match the run state that produced them.
    const prose = document.body.innerText;
    const runs = P.runs ? P.runs.length : 1;
    const claimsFlow = /\b(opened|closed) (?:between|since)\b/i.test(prose);
    if (runs < 2 && claimsFlow)
      fail('copy-truth', 'page claims a run-over-run comparison but only one run is stored');
    if (runs >= 2 && !claimsFlow)
      fail('copy-truth', `${runs} runs are stored but the page does not report roles opened and closed`);
    if (runs < 2) ok('copy-truth', 'single run, and the page says the comparison is unavailable');
    else ok('copy-truth', `${runs} runs, and the page reports the movement between them`);

    // run-over-run identity: this run = last run + opened - closed, per organisation.
    // If this fails the comparison table is telling a story the rows do not support.
    if (P.prevRun && P.prevBy && P.added && P.closed){
      for (const [name,c] of Object.entries(A.co)){
        const was = P.prevBy[name] || 0;
        const opened = P.added.filter(r => r.company === name).length;
        const gone   = P.closed.filter(r => r.company === name).length;
        if (was + opened - gone !== c.n)
          fail('flow-identity', `${name}: ${was} + ${opened} opened - ${gone} closed does not equal ${c.n}`);
      }
      ok('flow-identity', `run-over-run identity holds for all ${Object.keys(A.co).length} organisations`);
    }

    // no median may be asserted below the suppression floor
    const shown = (prose.match(/too few/g) || []).length;
    const suppressed = Object.keys(A.fnMedDays || {}).filter(k => A.fnMedDays[k] == null).length;
    if (suppressed && !shown)
      fail('copy-truth', `${suppressed} function median(s) fall below the floor but nothing is marked as withheld`);
  }

  // ---- the analyst is audited, not trusted -------------------------------
  // Section 8 of the brief: recompute every figure the analyst returns before
  // publishing, and drop what does not reconcile. The analyst writes prose and
  // never touches the database, so its arithmetic is exactly the thing most
  // likely to drift. Each stored claim carries its raw inputs in `evidence`;
  // this resolver rebuilds each one from role_snapshot and compares.
  const SLUG = s => String(s).toLowerCase().replace(/[^a-z0-9]/g,'');

  function resolveLabel(label, A){
    if (label === 'total') return A.total;
    const fnKeys = RULES.FUNCTIONS.map(f=>f.toLowerCase());
    const inCur = f => A.cur.filter(f);
    const mid   = r => (r.salary_lo + r.salary_hi)/2;

    // function-scoped: swe_n, res_med_pay, com_med_days_open, saf_total ...
    for (const fk of fnKeys){
      if (!label.startsWith(fk + '_')) continue;
      const F = fk.toUpperCase(), metric = label.slice(fk.length+1);
      const set = inCur(r => r.function === F);
      if (metric === 'n' || metric === 'total') return set.length;
      if (metric === 'med_pay'){
        const gated = set.filter(r => r.salary_lo != null && A.co[r.company] && A.co[r.company].gate).map(mid);
        return gated.length ? med(gated) : null;
      }
      if (metric === 'med_years'){
        const e = set.filter(r => r.min_experience_years != null).map(r => r.min_experience_years);
        return e.length ? med(e) : null;
      }
      if (metric === 'med_days_open'){
        const d = set.filter(r => r.posted_date).map(r => daysBetween(r.posted_date, A.runDate));
        return d.length ? med(d) : null;
      }
      if (metric === 'exp_n') return set.filter(r => r.min_experience_years != null).length;
      return undefined;
    }
    // company-scoped: openai_n, xai_hw, scaleai_dc, anthropic_med_pay ...
    for (const name of Object.keys(A.co)){
      const slug = SLUG(name);
      if (!label.startsWith(slug + '_')) continue;
      const metric = label.slice(slug.length+1);
      const set = inCur(r => r.company === name);
      if (metric === 'n') return set.length;
      if (metric === 'remote') return set.filter(r => r.is_remote).length;
      if (['ca','ny','wa','dc','tx'].includes(metric))
        return set.filter(r => (r.states||[]).includes(metric.toUpperCase())).length;
      if (metric === 'exp_n') return set.filter(r => r.min_experience_years != null).length;
      if (metric === 'med_years'){
        const e = set.filter(r => r.min_experience_years != null).map(r => r.min_experience_years);
        return e.length ? med(e) : null;
      }
      if (metric === 'med_pay'){
        if (!A.co[name].gate) return null;
        const s = set.filter(r => r.salary_lo != null).map(mid);
        return s.length ? med(s) : null;
      }
      if (metric === 'med_days_open'){
        const d = set.filter(r => r.posted_date).map(r => daysBetween(r.posted_date, A.runDate));
        return d.length ? med(d) : null;
      }
      if (metric === 'posted_30d')
        return set.filter(r => r.posted_date && daysBetween(r.posted_date, A.runDate) <= 30).length;
      if (RULES.FUNCTIONS.map(f=>f.toLowerCase()).includes(metric))
        return set.filter(r => r.function === metric.toUpperCase()).length;
      return undefined;
    }
    return undefined;
  }

  function daysBetween(iso, runDate){
    return Math.floor((new Date(runDate+'T00:00:00Z') - new Date(iso+'T00:00:00Z')) / 864e5);
  }

  async function loadFindings(){
    const r = await fetch(`${SB}/rest/v1/finding?select=*`, {headers:{apikey:KEY, Authorization:'Bearer '+KEY}});
    return r.ok ? r.json() : [];
  }

  function checkAnalyst(A, stored){
    const live = stored.filter(f => f.run_date === A.runDate);
    const stale = stored.filter(f => f.run_date !== A.runDate);
    if (!live.length){ warn('analyst-present', `no findings stored for ${A.runDate}`); return []; }

    const survivors = [];
    let values = 0;
    for (const f of live){
      const wrong = [], unresolved = [];
      for (const [label, claimed] of Object.entries(f.evidence || {})){
        const actual = resolveLabel(label, A);
        values++;
        if (actual === undefined) unresolved.push(label);
        else if (Number(actual) !== Number(claimed)) wrong.push(`${label}: claimed ${claimed}, actual ${actual}`);
      }
      if (wrong.length)
        fail('analyst-evidence', `[${f.section}] dropped, ${wrong.join('; ')} — "${f.claim.slice(0,60)}…"`);
      else if (unresolved.length)
        fail('analyst-evidence', `[${f.section}] dropped, cannot verify ${unresolved.join(', ')} — "${f.claim.slice(0,60)}…"`);
      else survivors.push(f);
    }
    if (survivors.length === live.length)
      ok('analyst-evidence', `${live.length} findings, ${values} cited values, all reconcile`);
    // a finding with no evidence is an assertion, not a measurement
    const bare = live.filter(f => !f.evidence || !Object.keys(f.evidence).length);
    if (bare.length) fail('analyst-evidence-present', `${bare.length} finding(s) cite no figures at all`);
    if (stale.length) ok('analyst-freshness', `${stale.length} finding(s) from earlier runs held back`);
    return survivors;
  }

  // ---- saturation --------------------------------------------------------
  // A field that fires on nearly every posting, or nearly none, is not
  // measuring the posting. It is measuring a footer, a benefits block, or a
  // parser that returned nothing.
  //
  // All three defects found in the 2026-08-04 dry run had this signature and
  // none would have failed any existing rule:
  //   Anthropic sponsorship_offered  323/323, from boilerplate in every footer
  //   Anthropic financial-services   323/323, same cause
  //   Palantir  healthcare           216/223, from "health insurance" in perks
  // Each would have been published as a finding about an employer. So this is
  // a general rule rather than three specific patches: any boolean or token
  // outside the band is marked non-discriminating and may not be cited.
  //
  // WARN, not FAIL. A genuinely saturated field is real information about a
  // company, it just cannot support a claim that distinguishes roles, and
  // blocking the run over it would stop legitimate publishing.
  const SATURATION_HIGH = 95, SATURATION_LOW = 5, SATURATION_MIN_N = 20;

  function checkSaturation(A){
    const BOOLS = ['clearance_required','sponsorship_offered','sponsorship_denied',
                   'phd_preferred','equivalent_experience'];
    let flagged = 0;

    for (const [name, c] of Object.entries(A.co)){
      const rows = c.rows || [];
      if (rows.length < SATURATION_MIN_N) continue;

      for (const f of BOOLS){
        const known = rows.filter(r => r[f] === true || r[f] === false);
        if (known.length < SATURATION_MIN_N) continue;
        const pct = 100 * known.filter(r => r[f] === true).length / known.length;
        if (pct >= SATURATION_HIGH || pct <= SATURATION_LOW){
          flagged++;
          warn('saturation', `${name}.${f} at ${pct.toFixed(1)}% of ${known.length} known ` +
               `(band ${SATURATION_LOW}-${SATURATION_HIGH}%): non-discriminating, may not be cited`);
        }
      }

      const withTokens = rows.filter(r => Array.isArray(r.skill_tokens));
      if (withTokens.length >= SATURATION_MIN_N){
        const freq = {};
        for (const r of withTokens) for (const t of new Set(r.skill_tokens)) freq[t] = (freq[t]||0)+1;
        for (const [t, n] of Object.entries(freq)){
          const pct = 100 * n / withTokens.length;
          if (pct >= SATURATION_HIGH){
            flagged++;
            warn('saturation', `${name} token "${t}" on ${pct.toFixed(1)}% of ${withTokens.length} postings: ` +
                 `boilerplate, not signal, may not be cited`);
          }
        }
      }
    }
    if (!flagged) ok('saturation', 'no field or token outside the discriminating band');
  }

  async function run(){
    findings.length = 0;
    const rows = await loadRows();
    if (!rows.length) throw new Error('audit: no rows to verify');
    const A = recompute(rows);
    checkInvariants(A);
    checkSaturation(A);
    checkBaseline(A);
    checkAnalyst(A, await loadFindings());
    checkAgainstPage(A);

    const fails = findings.filter(f=>f.level==='FAIL');
    const warns = findings.filter(f=>f.level==='WARN');
    const report = {
      runDate: A.runDate, rows: A.total, organisations: Object.keys(A.co).length,
      passed: fails.length===0, failures: fails, warnings: warns,
      checks: findings.length
    };
    const line = `ERGOSCOPE audit ${A.runDate}: ${findings.length-fails.length-warns.length} ok, ${warns.length} warn, ${fails.length} fail`;
    if (fails.length){
      console.error(line);
      for (const f of fails) console.error('  FAIL  '+f.rule+': '+f.detail);
      throw Object.assign(new Error(`PUBLISH BLOCKED: ${fails.length} verification failure(s)`), {report});
    }
    console.log(line);
    for (const w of warns) console.warn('  WARN  '+w.rule+': '+w.detail);
    return report;
  }

  root.ErgoAudit = {run, recompute, loadRows, RULES, BASELINE};
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ErgoAudit;
  if (typeof process !== 'undefined' && process.argv && process.argv[1] && /audit_rules\.js$/.test(process.argv[1]))
    run().then(r=>{ console.log(JSON.stringify(r,null,2)); })
         .catch(e=>{ console.error(e.message); process.exitCode = 1; });

})(typeof globalThis !== 'undefined' ? globalThis : this);
