/* ============================================================================
   ERGOSCOPE — discover.cjs
   What is actually being asked for, when a degree is not.

   77% of postings state no degree floor. So the gate is somewhere else, and a
   hand-written vocabulary cannot find it: a fixed list only ever confirms the
   terms someone already thought of. This file lets the corpus name its own
   requirements.

   TWO STAGES, AND THE SEPARATION IS THE POINT
     Discovery (here)   open vocabulary. Mines requirement bullets, ranks every
                        term by how often it appears AND how much it varies
                        between employers. Output is a CANDIDATE list.
     Production (VOCAB) frozen list in classify.cjs. Only reviewed candidates
                        are promoted, and only then may a term be cited.

   Why not just tokenise openly in production: audit_rules.js must be able to
   re-derive every figure from the frozen rules. An open vocabulary that drifts
   between runs makes the audit impossible, and the audit is the reason this
   project is trustworthy. Discovery proposes; the audit still governs.

   WHAT MAKES A TERM USEFUL
   Not frequency. "Experience" appears in every posting and separates nothing.
   A term earns its place when it is common enough to matter AND varies across
   employers. The 2026-08-05 run made this concrete: `agentic` fired on 100% of
   five companies' postings and 0% elsewhere, `legal-domain` on 100% of
   Harvey's. Both were company positioning copy. High frequency with zero
   spread is boilerplate; that is the same signal the saturation gate uses.

   No raw posting text is ever stored. This accumulates counts in the browser
   during a run and emits a term-by-company frequency table.

   Works in a browser and in Node 18+.
   ============================================================================ */

(function (root) {
  'use strict';

  const C = root.ErgoClassify ||
            (typeof require !== 'undefined' ? require('./classify.cjs') : null);
  if (!C) throw new Error('discover.cjs requires ErgoClassify to be loaded first');

  // ---- requirement bullets only ------------------------------------------
  // Responsibilities describe the job; requirements describe the bar. Mining
  // the whole description mixes the two and buries the bar under prose about
  // mission and impact.
  const REQ_HEADING = /(?:minimum |basic |required |key )?(?:qualifications|requirements|what you'?ll need|what we'?re looking for|about you|you have|you'?ll bring|skills(?:\s+(?:and|&)\s+experience)?|experience required)\b/i;
  const NEXT_HEADING = /(?:responsibilities|what you'?ll do|about the role|about us|benefits|perks|compensation|equal opportunity|nice to have|preferred qualifications|bonus)\b/i;

  function extractRequirements(html){
    // Bullets survive stripTags as separated text, so split on the same
    // boundaries classify.cjs uses rather than inventing a second convention.
    const body = C.jobBody(html);
    const m = body.match(REQ_HEADING);
    if (!m) return '';
    const after = body.slice(m.index + m[0].length);
    const end = after.match(NEXT_HEADING);
    return end ? after.slice(0, end.index) : after;
  }

  // ---- terms --------------------------------------------------------------
  const STOP = new Set(('a an the and or of to in for with on at by from as is are be been will you your we our us ' +
    'this that these those it its they them their have has had do does did can could should would may might must ' +
    'more most other such than then there here who whom which what when where how why all any both each few some ' +
    'not no nor only own same so too very just about across into through during before after above below up down ' +
    'out off over under again further once experience years year work working ability strong excellent good great ' +
    'ideal ideally plus preferred required proven demonstrated track record skills skill knowledge understanding ' +
    'including include includes e g i e etc via using use used team teams role position opportunity candidate ' +
    'candidates applicants company companies business businesses new well also').split(/\s+/));

  const isNoise = w => !w || w.length < 2 || STOP.has(w) || /^\d+$/.test(w);

  // Unigrams through trigrams. Multi-word terms are what carry meaning here:
  // "distributed" is ambiguous, "distributed systems" is a requirement.
  function termsOf(text, maxN){
    const words = String(text || '').toLowerCase()
      .replace(/[^a-z0-9+#.\s-]/g, ' ')
      .split(/\s+/).filter(Boolean);
    const out = new Set();
    const N = maxN || 3;
    for (let i = 0; i < words.length; i++){
      if (isNoise(words[i])) continue;
      out.add(words[i]);
      for (let n = 2; n <= N && i + n <= words.length; n++){
        const gram = words.slice(i, i + n);
        // Allow interior stopwords ("years of experience in ml") but never let
        // a phrase start or end on one, which produces junk like "in ml".
        if (isNoise(gram[gram.length - 1])) continue;
        out.add(gram.join(' '));
      }
    }
    return out;
  }

  // ---- accumulator --------------------------------------------------------
  function makeIndex(){
    return {byTerm: new Map(), byCompany: new Map(), nDocs: 0};
  }

  // "databricks" ranked 21st in the bridge-all candidates. Every employer names
  // itself in its own postings, so a company name is perfectly discriminating
  // and perfectly useless. Stopworded per index rather than globally, so the
  // list stays derived from the panel rather than hand-maintained.
  function companyStop(index){
    const s = new Set();
    for (const co of index.byCompany.keys())
      for (const w of String(co).toLowerCase().split(/[^a-z0-9]+/)) if (w.length > 2) s.add(w);
    return s;
  }

  function add(index, company, html){
    const req = extractRequirements(html);
    if (!req.trim()) return false;               // no requirements block found
    index.nDocs++;
    index.byCompany.set(company, (index.byCompany.get(company) || 0) + 1);
    for (const t of termsOf(req)){
      let e = index.byTerm.get(t);
      if (!e){ e = {df: 0, byCo: new Map()}; index.byTerm.set(t, e); }
      e.df++;
      e.byCo.set(company, (e.byCo.get(company) || 0) + 1);
    }
    return true;
  }

  // ---- ranking ------------------------------------------------------------
  // spread = the gap between the employer that asks for a term most and the one
  // that asks least, measured as a share of each one's postings. A term every
  // employer demands equally is table stakes and separates nothing; a term some
  // demand and others never mention is where the market is actually split.
  const MIN_DF = 10, MIN_COMPANIES = 3, MIN_COMPANY_DOCS = 20;

  // SPREAD MUST BE TRIMMED, and this was got wrong first time.
  //
  // The 2026-08-06 run ran this over 26 companies. With that many employers at
  // least one always has zero postings containing any given term, so the raw
  // minimum was 0 for 24 of the top 25 terms, spread collapsed to hi, and
  // score = overall x hi degenerated into a plain frequency count. The ranking
  // silently became the exact thing this file's header says it must not be, and
  // the candidate list came back as generic prose: "build", "complex", "drive",
  // "comfortable".
  //
  // Percentiles instead of extremes, and companies with too few postings are
  // excluded from the spread entirely: one 5-role board swinging 0% to 100% is
  // noise, not disagreement between employers.
  const pct = (sorted, p) => {
    if (!sorted.length) return 0;
    const i = (sorted.length - 1) * p;
    const lo = Math.floor(i), hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  };

  function rank(index, opts){
    const o = opts || {};
    const minDf = o.minDf || MIN_DF;
    const minDocs = o.minCompanyDocs == null ? MIN_COMPANY_DOCS : o.minCompanyDocs;
    // Only employers with enough postings get a vote on whether a term is uneven.
    const companies = [...index.byCompany.keys()].filter(c => (index.byCompany.get(c) || 0) >= minDocs);
    const coStop = companyStop(index);
    const rows = [];

    for (const [term, e] of index.byTerm){
      if (e.df < minDf) continue;
      if (e.byCo.size < (o.minCompanies || MIN_COMPANIES)) continue;
      if (term.split(' ').some(w => coStop.has(w))) continue;

      const rates = companies.map(co => {
        const total = index.byCompany.get(co) || 0;
        return total ? (e.byCo.get(co) || 0) / total : 0;
      }).sort((a, b) => a - b);
      const hi = pct(rates, 0.90), lo = pct(rates, 0.10);
      const overall = e.df / index.nDocs;

      rows.push({
        term, df: e.df, overall: +(100 * overall).toFixed(1),
        hi: +(100 * hi).toFixed(1), lo: +(100 * lo).toFixed(1),
        spread: +(100 * (hi - lo)).toFixed(1),
        // A term must be common enough to matter and uneven enough to inform.
        score: +(100 * overall * (hi - lo)).toFixed(2),
        verdict: overall >= 0.95 ? 'boilerplate'
               : (hi - lo) < 0.10 ? 'table-stakes'
               : 'discriminating',
        known: C.VOCAB_TOKENS.includes(term)
      });
    }
    rows.sort((a, b) => b.score - a.score);
    return rows;
  }

  // Candidates worth promoting into the frozen VOCAB: discriminating, and not
  // already there. Everything else is reported but not proposed.
  function candidates(index, opts){
    return rank(index, opts)
      .filter(r => r.verdict === 'discriminating' && !r.known)
      .slice(0, (opts && opts.top) || 60);
  }

  // Emitted per run so the vocabulary itself has a history: a term appearing
  // for the first time is the earliest signal a role family is changing.
  function toRows(runDate, index, opts){
    return rank(index, opts).map(r => ({
      run_date: runDate, term: r.term, n_postings: r.df,
      pct_overall: r.overall, pct_max_company: r.hi, pct_min_company: r.lo,
      spread: r.spread, score: r.score, verdict: r.verdict, in_vocab: r.known
    }));
  }

  const API = {extractRequirements, termsOf, makeIndex, add, rank, candidates,
               toRows, STOP, MIN_DF, MIN_COMPANY_DOCS, REQ_HEADING, companyStop};
  root.ErgoDiscover = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;

})(typeof globalThis !== 'undefined' ? globalThis : this);
