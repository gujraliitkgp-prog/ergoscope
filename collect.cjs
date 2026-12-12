/* ============================================================================
   ERGOSCOPE — collect.cjs
   Source adapters. Everything a run must know about how each ATS differs.

   This file exists because the 2026-08-05 run rediscovered, at runtime, facts
   that had already been paid for once. Every non-obvious line below was a bug
   that cost real rows, and the comment says which one, so the next run reads
   it instead of learning it again:

     Cohere read 46 against a true 88 until secondaryLocations was composed in
     Abridge lost 38 of 43 roles to unlisted office codes
     Palantir's requirements live in lists[], not description
     Fireworks AI was registered under the wrong ATS and 404'd silently

   Pairs with classify.cjs, which stays the single source of truth for how text
   becomes a value. Nothing here classifies. This file only knows where the
   text is; classify.cjs decides what it means.

   Works in a browser (injected with classify.cjs) and in Node 18+.
   ============================================================================ */

(function (root) {
  'use strict';

  const C = root.ErgoClassify ||
            (typeof require !== 'undefined' ? require('./classify.cjs') : null);
  if (!C) throw new Error('collect.cjs requires ErgoClassify to be loaded first');

  const RUN = {
    BATCH: 200,
    // Never filter ingest to roles that publish a salary. Doing so takes xAI's
    // hardware count from 51 to 1 and deletes Google AI entirely, because the
    // roles that omit pay are exactly the facilities and technician roles.
    KEEP_ROLES_WITHOUT_SALARY: true
  };

  const url = {
    greenhouse: s => `https://boards-api.greenhouse.io/v1/boards/${s}/jobs?content=true`,
    ashby     : s => `https://api.ashbyhq.com/posting-api/job-board/${s}?includeCompensation=true`,
    lever     : s => `https://api.lever.co/v0/postings/${s}?mode=json`
  };

  async function getJSON(u){
    const r = await fetch(u);
    if (!r.ok) throw new Error(`HTTP ${r.status} ${u}`);
    return r.json();
  }

  // ---- adapters -----------------------------------------------------------
  // Each returns a flat {id, title, locationText, text, department, salary}.
  // Interpretation happens later and identically for every source.

  const ADAPTERS = {
    // job.id, NEVER job.requisition_id: requisition_id is reused across
    // distinct postings and silently merges roles. Verified: xAI 198 postings
    // share 166 requisition_ids, Anthropic 397 share 363.
    greenhouse: async slug => (await getJSON(url.greenhouse(slug))).jobs.map(j => ({
      id: String(j.id),
      title: j.title,
      locationText: (j.location && j.location.name) || '',
      text: j.content || '',
      department: (j.departments && j.departments[0] && j.departments[0].name) || null,
      salary: C.extractSalary(j.content || '')
    })),

    ashby: async slug => (await getJSON(url.ashby(slug))).jobs.map(j => ({
      id: String(j.id),
      title: j.title,
      // THE COHERE BUG. Ashby's `location` is the PRIMARY office only. Cohere
      // is Toronto-primary with US secondaries, so reading `location` alone
      // returned 46 US roles against a true 88. An identical raw count with
      // half the US rows is what exposed it. Composing both reproduces the
      // audited baseline exactly on all three frontier Ashby boards.
      locationText: [j.location, ...(j.secondaryLocations || [])
        .map(l => (l && l.location) || l)].filter(Boolean).join(', '),
      text: j.descriptionHtml || j.descriptionPlain || '',
      department: j.department || j.team || null,
      // ashbySalary ONLY. The extractSalary text fallback lifts Cohere's
      // coverage from 1.1% to 38.6% and is still wrong: its RANGE branch
      // hard-codes USD, and Cohere publishes CAD. Relabelling CAD as USD would
      // corrupt every pay median that touches a non-US employer. Lower
      // coverage that is right beats higher coverage that is wrong.
      salary: C.ashbySalary(j)
    })),

    lever: async slug => (await getJSON(url.lever(slug))).map(j => ({
      id: String(j.id),
      title: j.text,
      locationText: C.leverLocation(j),
      // Lever splits a posting across description, lists[].content and
      // additionalPlain. leverText returns 6.1x more text than description
      // alone on Palantir, and the requirements blocks holding degree and
      // clearance live in lists[]. Reading description only discards 84%.
      text: C.leverText(j),
      department: (j.categories && j.categories.team) || null,
      salary: C.leverSalary(j)
    })),

    // Google publishes no salary, no posting date and no description, so every
    // text-derived field is null by data availability. That is a fact about
    // the source and must never be reported as a finding about Google.
    custom: async (_slug, opts) => googleAI(opts || {})
  };

  // ---- Google AI ----------------------------------------------------------
  // Careers site, three deduped queries, regex only: Trusted Types blocks
  // DOMParser on google.com. Requires the google.com origin.
  //
  // The AI-signal filter is NOT invented. It was derived from the audited
  // 2026-08-04 baseline and covers 188 of 188 of those rows with zero
  // uncovered. Changing it changes the series, so change it deliberately.
  // Stems where a trailing \b would silently exclude the plural or the -ing
  // form. \brobotic\b never matched "Robotics Researcher", \bagent\b never
  // matched "Agents", \bmodel\b never matched "Modeling". Same bug class that
  // let "Recruiting Solutions Engineer" through the FDE guard.
  //
  // SERIES IMPACT, stated rather than buried: this is BROADER than the filter
  // used for the 2026-08-04 baseline and the 2026-08-05 run, so Google's count
  // will rise again for a reason that is not hiring. Google is already
  // discontinuous at 2026-08-05; this widens the same seam rather than opening
  // a new one, and correctness is worth more here than a comparable wrong number.
  const GOOGLE_AI_SIGNAL = /\b(ai|artificial intelligence|machine learning|\bml\b|deepmind|gemini|llm|generative|neural|deep learning|nlp|computer vision|speech|robotic\w*|research(?:er|ers)?|research scientist|research engineer|model\w*|agent\w*)\b/i;
  const GOOGLE_QUERIES = ['company=DeepMind', 'q=Gemini', 'q=machine%20learning'];

  async function googleAI(opts){
    const maxPages = opts.maxPages || 30;
    const seen = new Map();
    for (const q of GOOGLE_QUERIES){
      for (let page = 1; page <= maxPages; page++){
        const html = await fetch(
          `https://www.google.com/about/careers/applications/jobs/results/?${q}&page=${page}`
        ).then(r => r.text());
        const before = seen.size;
        for (const m of html.matchAll(/jobs\/results\/(\d+)-([a-z0-9-]+)/gi)){
          const id = m[1];
          if (seen.has(id)) continue;
          const title = m[2].replace(/-/g, ' ');
          if (GOOGLE_AI_SIGNAL.test(title)) seen.set(id, title);
        }
        if (seen.size === before) break;   // page depth exhausted for this query
      }
    }
    return [...seen].map(([id, title]) => ({
      id, title, locationText: 'United States', text: '',
      department: null, salary: {lo:null, hi:null, currency:null}
    }));
  }

  // ---- one posting becomes one row ---------------------------------------
  // Identical for every source, so a difference between companies can never be
  // an artefact of which adapter ran.
  function toRow(runDate, companyName, p){
    const loc  = C.parseLocation(p.locationText);
    if (!loc.isUS) return null;                 // US-only index, by design

    const deg  = C.classifyDegree(p.text);
    const auth = C.classifyWorkAuthorisation(p.text, p.title);
    const exp  = C.experienceProfile(p.text, p.title);

    return {
      run_date: runDate,
      // MUST be the registry display name: role_snapshot.company stores
      // "Google AI", not "googleai", and joining on a slug returns nothing.
      company: companyName,
      ats_job_id: p.id,
      title: p.title,
      location: p.locationText,
      states: loc.states,
      is_remote: loc.remote,
      function: C.classifyFunction(p.title),
      seniority: C.classifySeniority(p.title),
      department: p.department,
      salary_lo: p.salary.lo,
      salary_hi: p.salary.hi,
      currency: p.salary.currency,
      min_experience_years: C.extractExperience(p.text),
      exp_domain: exp.domain,
      exp_domain_source: exp.domain_source,
      exp_bucket: exp.bucket,
      degree_required: deg.required,
      phd_preferred: deg.phd_preferred,
      equivalent_experience: deg.equivalent_experience,
      clearance_required: auth.clearance_required,
      sponsorship_offered: auth.sponsorship_offered,
      sponsorship_denied: auth.sponsorship_denied,
      bridge_role: C.classifyBridge(p.title),
      skill_tokens: C.extractSkillTokens(p.text, p.title)
    };
  }

  async function collectCompany(runDate, co){
    const adapter = ADAPTERS[co.ats_type];
    if (!adapter) throw new Error(`no adapter for ats_type=${co.ats_type}`);
    const postings = await adapter(co.ats_slug, co);
    const rows = [];
    const ids = new Set();
    let dupes = 0;
    for (const p of postings){
      if (ids.has(p.id)){ dupes++; continue; }
      ids.add(p.id);
      const r = toRow(runDate, co.name, p);
      if (r) rows.push(r);
    }
    return {rows, raw: postings.length, dupes,
            // A company that fetched fine but yielded nothing is almost always
            // a wrong slug or a changed ATS, not a company with no openings.
            suspectSlug: postings.length === 0};
  }

  const API = {RUN, ADAPTERS, toRow, collectCompany, googleAI,
               GOOGLE_AI_SIGNAL, GOOGLE_QUERIES, url};
  root.ErgoCollect = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;

})(typeof globalThis !== 'undefined' ? globalThis : this);
