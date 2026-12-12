/* ============================================================================
   ERGOSCOPE — classify.js
   The single source of truth for how a raw posting becomes an ERGOSCOPE row.

   Every rule here is a pure function of the posting's own text, so the same
   input always yields the same output and audit_rules.js can re-derive any
   figure without re-fetching. Nothing in this file may be tuned to make a
   number match; if a rule is wrong, fix the rule and re-run.

   Works unchanged in a browser and in Node 18+.
   ============================================================================ */

(function (root) {
  'use strict';

  // ---- function taxonomy -------------------------------------------------
  // SWE  Software Engineering      HW    Hardware & Datacenter
  // RES  Research                  SAF   AI Safety
  // COM  Sales & Marketing         CORP  Legal, Finance & Ops
  // PD   Product & Design          DAT   Data & Analytics
  // UNC  Other
  const LABEL = {
    SWE:'Software Engineering', HW:'Hardware & Datacenter', RES:'Research',
    SAF:'AI Safety', COM:'Sales & Marketing', CORP:'Legal, Finance & Ops',
    PD:'Product & Design', DAT:'Data & Analytics', UNC:'Other'
  };

  // Order matters. HW is tested before SWE because "Data Center Engineer" and
  // "Mechanical Engineer" both contain "engineer"; without the split they were
  // all counted as software and xAI's build-out disappeared into Engineering.
  const RE = {
    SAF : /safety|alignment|\beval|red team|trust|safeguard|preparedness|threat|abuse|enforcement|integrity|security|cyber/,
    RES : /research scientist|research engineer|research manager|research economist|scientist|researcher|interpretability|post.?doc/,
    PD  : /product manager|product lead|product operations|product management|product strategy|product analyst|product designer|designer|design|user experience|\bux\b|\bui\b/,
    DAT : /\bdata\b|analytics|insights|business intelligence/,
    HW  : /hardware|\basic\b|\bchip\b|silicon|semiconductor|robot|humanoid|mechanical|electrical|electrician|\bhvac\b|thermal|cooling|data ?cent(?:er|re)|facilit|construction|commissioning|\bfiber\b|cabling|substation|switchgear|\bgenerator\b|\bpower\b|technician|welder|millwright|rigger|manufacturing|controls engineer|field engineer|critical environment|\bplumb|\bwelding\b/,
    SWE : /software|engineer|developer|technical lead|architect|member of technical staff|\bmts\b|infrastructure|platform|systems|\bgpu\b|cuda|kernel|inference|compiler|\bsre\b|reliability/,
    COM : /solution|sales|account|partnership|partner|customer|support|go.to.market|\bgtm\b|forward deployed|deployment|renewal|marketing|communications|social media|content|events|community|brand|demand|revenue/,
    CORP: /policy|legal|counsel|governance|compliance|privacy|government affairs|external affairs|export control|finance|financial|treasury|payroll|billing|pricing|accounting|controller|recruit|people|human resources|\bhr\b|talent|sourcer|operations|workplace|executive assistant|program manager|project manager|procurement|vendor|contract|real estate|chief of staff|strategy/
  };
  const DATACENTRE = /data ?cent(?:er|re)/;

  // An explicit software title beats the domain it serves. "Robotics Software
  // Engineer" and "Software Engineer, Hardware Health" are software hires
  // competing in the software talent pool, however physical the subject matter.
  // Without this, 9 such roles were counted as datacenter build-out.
  const SOFTWARE_FIRST = /\bsoftware engineer|software technical lead|software developer|\bfrontend\b|\bfront.end\b|\bback.?end\b|full.?stack|\bweb\b|\bmobile\b|\bios\b|\bandroid\b/;

  function classifyFunction(title){
    const t = String(title || '').toLowerCase();
    if (RE.SAF.test(t)) return 'SAF';
    if (RE.RES.test(t)) return 'RES';
    if (RE.PD.test(t))  return 'PD';
    if (RE.DAT.test(t) && !DATACENTRE.test(t)) return 'DAT';  // "datacenter" is not "data"
    if (SOFTWARE_FIRST.test(t)) return 'SWE';
    if (RE.HW.test(t))  return 'HW';
    if (RE.SWE.test(t)) return 'SWE';
    if (RE.COM.test(t)) return 'COM';
    if (RE.CORP.test(t))return 'CORP';
    return 'UNC';
  }

  function classifySeniority(title){
    const t = String(title || '').toLowerCase();
    if (/\b(vp|vice president|head of|director|chief|president)\b/.test(t)) return 'exec';
    if (/\b(principal|staff|distinguished|fellow)\b/.test(t))               return 'principal';
    if (/\b(senior|sr\.?|lead)\b/.test(t))                                  return 'senior';
    if (/\b(intern|new grad|university|early career|associate|junior|jr\.?)\b/.test(t)) return 'junior';
    return 'mid';
  }

  // ---- location ----------------------------------------------------------
  const ST = {'alabama':'AL','alaska':'AK','arizona':'AZ','arkansas':'AR','california':'CA','colorado':'CO','connecticut':'CT','delaware':'DE','florida':'FL','georgia':'GA','hawaii':'HI','idaho':'ID','illinois':'IL','indiana':'IN','iowa':'IA','kansas':'KS','kentucky':'KY','louisiana':'LA','maine':'ME','maryland':'MD','massachusetts':'MA','michigan':'MI','minnesota':'MN','mississippi':'MS','missouri':'MO','montana':'MT','nebraska':'NE','nevada':'NV','new hampshire':'NH','new jersey':'NJ','new mexico':'NM','new york':'NY','north carolina':'NC','north dakota':'ND','ohio':'OH','oklahoma':'OK','oregon':'OR','pennsylvania':'PA','rhode island':'RI','south carolina':'SC','south dakota':'SD','tennessee':'TN','texas':'TX','utah':'UT','vermont':'VT','virginia':'VA','washington':'WA','west virginia':'WV','wisconsin':'WI','wyoming':'WY'};
  const CITY = {'san francisco':'CA','palo alto':'CA','mountain view':'CA','menlo park':'CA','sunnyvale':'CA','san jose':'CA','los angeles':'CA','san mateo':'CA','santa clara':'CA','redwood city':'CA','cupertino':'CA','berkeley':'CA','oakland':'CA','irvine':'CA','san diego':'CA','culver city':'CA','playa vista':'CA','fremont':'CA','san bruno':'CA','goleta':'CA','new york':'NY','brooklyn':'NY','seattle':'WA','bellevue':'WA','redmond':'WA','kirkland':'WA','austin':'TX','dallas':'TX','houston':'TX','memphis':'TN','boston':'MA','cambridge':'MA','chicago':'IL','denver':'CO','boulder':'CO','thornton':'CO','atlanta':'GA','miami':'FL','phoenix':'AZ','portland':'OR','pittsburgh':'PA','philadelphia':'PA','detroit':'MI','ann arbor':'MI','madison':'WI','raleigh':'NC','durham':'NC','nashville':'TN','salt lake city':'UT','las vegas':'NV','reno':'NV','minneapolis':'MN','columbus':'OH','arlington':'VA','mclean':'VA','reston':'VA','bethesda':'MD','baltimore':'MD','princeton':'NJ','stamford':'CT','addison':'TX',
  // Office-code shorthand. Abridge writes every US location as "SF Office",
  // "NYC Office", "CHI Office", "PGH Office", and without these 38 of its 43
  // roles were dropped as non-US on the 2026-08-05 run. The "<code> office"
  // form is required for the ambiguous codes so a bare "sf" or "la" in prose
  // cannot invent a location.
  'nyc':'NY','sf office':'CA','sfo office':'CA','la office':'CA','sea office':'WA',
  'chi office':'IL','pgh office':'PA','bos office':'MA','atx office':'TX',
  'dc office':'DC','nyc office':'NY','den office':'CO','phl office':'PA'};
  // Two-letter codes that are also common English words; only accepted when the
  // full state name or a known city gives them away.
  const AMBIGUOUS = ['IN','OR','ME','OK','HI','DE','LA','MS','PA'];
  const CODES = Object.values(ST);

  function parseLocation(raw){
    let txt = ' ' + String(raw || '').toLowerCase().replace(/[‐-―]/g,'-') + ' ';
    const states = new Set();

    // The Washington problem, resolved in both directions in one place.
    //   Bug 3 (2026-08-03): bare "Washington" must not become DC.
    //   Bug 3 inverse (2026-08-04): "Washington, DC" must not become WA.
    // Getting one right while getting the other wrong is what made WA read 344
    // against a true 241, so both live here and nowhere else.
    const isDC = /washington,?\s*d\.?\s*c\.?|district of columbia|\bd\.c\.\b/.test(txt);
    if (isDC) states.add('DC');
    txt = txt.replace(/washington,?\s*d\.?\s*c\.?/g,' dcx ').replace(/district of columbia/g,' dcx ');

    for (const [name,code] of Object.entries(ST)) if (txt.includes(name)) states.add(code);
    for (const m of txt.matchAll(/(?:^|[,;(\s])([a-z]{2})(?=$|[,;)\s])/g)){
      const c = m[1].toUpperCase();
      if (CODES.includes(c) && !AMBIGUOUS.includes(c)) states.add(c);
    }
    for (const [city,code] of Object.entries(CITY)) if (txt.includes(city)) states.add(code);

    const remote = /\bremote\b|\bdistributed\b|work from home/.test(txt);
    // A posting naming both a US and a non-US location is still a US opening.
    // Rejecting those cost Cohere 19 of its 88 US roles.
    const usToken = /\bunited states\b|\busa\b|\bu\.s\.?\b|\bus\b|\bamericas\b|\bnorth america\b/.test(txt);
    return { states:[...states], remote, isUS: states.size > 0 || usToken };
  }

  // ---- salary ------------------------------------------------------------
  // Entity decoding must not use innerHTML: Trusted Types blocks it on
  // google.com, and the pipeline has to behave identically on every origin.
  const NAMED = {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',dollar:'$'};
  function decodeOnce(s){
    return String(s || '')
      .replace(/&#x([0-9a-fA-F]+);/g, (m,h)=>String.fromCodePoint(parseInt(h,16)))
      .replace(/&#(\d+);/g,          (m,d)=>String.fromCodePoint(+d))
      .replace(/&([a-zA-Z]+);/g,     (m,n)=>NAMED[n.toLowerCase()] !== undefined ? NAMED[n.toLowerCase()] : m);
  }
  // Greenhouse content is double-encoded. One pass returns zero matches and
  // throws nothing, which is why this failed silently at HTTP 200.
  const decode = s => decodeOnce(decodeOnce(s));
  // Tags sit between the two numbers, so markup must go before matching.
  const stripTags = s => String(s).replace(/<[^>]+>/g,' ').replace(/ /g,' ').replace(/\s+/g,' ');

  const ANNUAL = /Annual Salary:?\s*([$€£])\s*([\d.,]+)\s*[–—-]{1,3}\s*[$€£]?\s*([\d.,]+)\s*([A-Z]{3})?/;
  const RANGE  = /\$\s*(\d{2,3}(?:,\d{3})+|\d{5,7}|\d{2,3}(?:\.\d)?\s*[kK])\s*(?:-|–|—|to|and)\s*\$?\s*(\d{2,3}(?:,\d{3})+|\d{5,7}|\d{2,3}(?:\.\d)?\s*[kK])/;
  const MIN_SALARY = 25000, MAX_SALARY = 1500000;

  function toNumber(s){
    s = String(s).trim();
    const isK = /[kK]$/.test(s);
    return Math.round(parseFloat(s.replace(/[,kK\s]/g,'')) * (isK ? 1000 : 1));
  }
  function sane(lo,hi){ return lo >= MIN_SALARY && hi <= MAX_SALARY && hi >= lo; }

  function extractSalary(html){
    const text = stripTags(decode(html));
    let m = text.match(ANNUAL);
    if (m){ const lo = toNumber(m[2]), hi = toNumber(m[3]); if (sane(lo,hi)) return {lo,hi,currency:m[4]||'USD'}; }
    m = text.match(RANGE);
    if (m){ const lo = toNumber(m[1]), hi = toNumber(m[2]); if (sane(lo,hi)) return {lo,hi,currency:'USD'}; }
    return {lo:null, hi:null, currency:null};
  }

  // Ashby publishes pay in a nested structure, not the flat field the docs show.
  function ashbySalary(job){
    let lo = null, hi = null, currency = null;
    const tiers = (job.compensation && job.compensation.compensationTiers) || [];
    for (const tier of tiers) for (const c of (tier.components || [])){
      if (c.compensationType !== 'Salary' || c.interval !== '1 YEAR' || c.minValue == null) continue;
      const a = Math.round(c.minValue), b = Math.round(c.maxValue != null ? c.maxValue : c.minValue);
      if (sane(a,b) && (lo == null || a < lo)){ lo = a; hi = b; currency = c.currencyCode || 'USD'; }
    }
    return {lo, hi, currency};
  }

  // ---- years of experience ----------------------------------------------
  // Seniority read off a job title is a guess. This is the figure the employer
  // states, so it is measured. Only the requirements section counts: "preferred"
  // and "nice to have" describe a wish, and reading them inflates the number.
  const PREFERRED_SECTION = /preferred qualification|nice to have|bonus point|preferred experience|preferred skills/i;
  const YEARS = /\b(\d{1,2})\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:[\w-]+\s+){0,3}experience/gi;
  const MAX_PLAUSIBLE_YEARS = 25;

  function extractExperience(html){
    const required = stripTags(decode(html || '')).split(PREFERRED_SECTION)[0];
    const stated = [...required.matchAll(YEARS)]
      .map(m => Number(m[1]))
      .filter(v => v >= 0 && v <= MAX_PLAUSIBLE_YEARS);
    // A posting asking "8+ years in X and 3+ in Y" sets its bar at 8.
    return stated.length ? Math.max(...stated) : null;
  }

  // ---- degree requirement -------------------------------------------------
  // The credential gate, and the field the whole masters question turns on.
  //
  // Three separate facts, never collapsed into one:
  //   required   the floor stated in the REQUIREMENTS section
  //   preferred  a wish. "PhD preferred" is not a PhD requirement and reading
  //              it as one would overstate every gate on the page
  //   equivalent the "or equivalent practical experience" escape hatch. A
  //              stated MS that can be substituted is not a real MS floor, and
  //              a tab that cannot tell those apart answers nothing
  //
  // Matching is sentence-scoped. Bare "MS" and "BS" are only tested inside a
  // sentence that already mentions a degree, so "200ms latency" and "BS in the
  // job description" cannot promote a posting's floor.
  // The bare-abbreviation clause is what makes "MS in Computer Science" count.
  // It fires only when the abbreviation is followed by "in" later in the same
  // sentence, which is how a degree is always written and how a latency figure
  // never is. Without it the commonest phrasing of all scored as no degree.
  const DEG_SENTENCE = /degree|bachelor|master|ph\.?\s?d|doctorate|\bb\.s\.|\bm\.s\.|\b(?:bs|ms|ba|bsc|msc)\b(?=[^.]*\bin\b)/i;
  const DEG_PHD      = /ph\.?\s?d|doctoral|doctorate/i;
  const DEG_MS       = /master|\bm\.s\.|\bmsc\b|\bms\b|graduate degree|advanced degree/i;
  const DEG_BS       = /bachelor|\bb\.s\.|\bbsc\b|\bbs\b|\bb\.a\.|undergraduate degree/i;
  // A sentence can be a wish even inside the requirements block.
  const DEG_WISH     = /preferred|nice to have|a plus|bonus|ideally|desirable|we favour|we favor/i;
  const DEG_EQUIV    = /or equivalent(?:\s+(?:practical|relevant|professional|industry|work))?\s+experience|equivalent practical experience|in lieu of a degree|or relevant experience|or commensurate experience/i;
  const DEG_RANK     = {none:0, BS:1, MS:2, PHD:3};

  function levelOf(sentence){
    if (DEG_PHD.test(sentence)) return 'PHD';
    if (DEG_MS.test(sentence))  return 'MS';
    if (DEG_BS.test(sentence))  return 'BS';
    return 'none';
  }

  function classifyDegree(html){
    const full     = stripTags(decode(html || ''));
    const parts    = full.split(PREFERRED_SECTION);
    const required = parts[0] || '';
    const wishlist = parts.slice(1).join(' ');

    let floor = 'none', phdPreferred = false, equivalent = false;

    for (const s of required.split(/(?<=[.;:])\s+|\n|•|·/)){
      if (!DEG_SENTENCE.test(s)) continue;
      const lvl = levelOf(s);
      if (lvl === 'none') continue;
      if (DEG_WISH.test(s)){                       // a wish, even here
        if (lvl === 'PHD') phdPreferred = true;
        continue;
      }
      if (DEG_EQUIV.test(s)) equivalent = true;
      if (DEG_RANK[lvl] > DEG_RANK[floor]) floor = lvl;
    }
    if (DEG_PHD.test(wishlist)) phdPreferred = true;

    return {required: floor, phd_preferred: phdPreferred, equivalent_experience: equivalent};
  }

  // ---- bridge roles -------------------------------------------------------
  // Deliberately orthogonal to `function`. A Forward Deployed Engineer is COM
  // by function and FDE by bridge role. Collapsing the two is what filed the
  // most switcher-accessible family in the dataset under Sales and Marketing,
  // alongside brand and social media.
  //
  // Order is load-bearing. FDE beats APPLIED because "Forward Deployed AI
  // Engineer" is an FDE job. RESENG is last so "Research Engineer, Solutions"
  // reads as the solutions role it is.
  //
  // "field engineer" is deliberately absent: it collides with the datacenter
  // field technician roles that dominate xAI's hardware build-out.
  const BRIDGE = {
    FDE     : /forward.deployed|\bfde\b|solutions? (?:engineer|architect|consultant|lead|manager)|(?:engineer|architect|manager), solutions?\b|deployment (?:engineer|strategist|specialist)|implementation (?:engineer|consultant|specialist)|technical account manager|customer engineer|professional services|delivery (?:engineer|architect)|integration engineer/,
    APPLIED : /applied (?:ai|ml|machine learning) engineer|applied scientist|\bai engineer\b|\bml engineer\b|machine learning engineer|gen(?:erative)?.?ai engineer|\bllm engineer\b|agentic? engineer|ai solutions? engineer/,
    AIPM    : /product manager|product lead|technical program manager|\btpm\b|program manager, (?:ai|ml|research)|product operations/,
    RESENG  : /research engineer|research scientist|member of technical staff|\bmts\b/
  };
  const BRIDGE_ORDER = ['FDE','APPLIED','AIPM','RESENG'];

  // Unambiguous forward-deployed terms. These name the job outright and no
  // internal-systems qualifier can override them.
  const FDE_STRONG = /forward.deployed|\bfde\b|deployment (?:engineer|strategist|specialist)|technical account manager|customer engineer|professional services/;

  // The loose alternates, "solutions engineer" and "integration engineer",
  // also describe back-office work. Anthropic's only two FDE hits on the dry
  // run were "Finance Systems Integration Engineer" and "Recruiting Solutions
  // Engineer": internal tooling roles, and 100% of that board's FDE count.
  // These qualifiers disqualify a loose match but never a strong one.
  // Stems, not whole words: the trailing \b in \brecruit\b never matches
  // "Recruiting", which was the exact title that slipped through.
  const INTERNAL_FN = /\b(?:financ\w*|business systems|accounting|recruit\w*|talent|people ops|human resources|\bhr\b|payroll|workplace|internal|corporate|revenue operations|sales operations|marketing operations|helpdesk|help desk|procurement|facilit\w*)\b/;

  function classifyBridge(title){
    const t = String(title || '').toLowerCase();
    if (FDE_STRONG.test(t)) return 'FDE';
    if (BRIDGE.FDE.test(t) && !INTERNAL_FN.test(t)) return 'FDE';
    for (const k of BRIDGE_ORDER) if (k !== 'FDE' && BRIDGE[k].test(t)) return k;
    return 'NONE';
  }

  // ---- skill tokens -------------------------------------------------------
  // Controlled vocabulary, never open tokenisation. An open vocabulary cannot
  // be re-derived by audit_rules.js, and audit is the point. It also returns
  // "collaborate" and "fast-paced" as top tokens, which measure nothing.
  //
  // Tier 5 is the one nobody tracks and the reason it is here: it tests whether
  // domain background carries a price, rather than assuming it.
  const VOCAB = [
    // 1. tooling, the volatile layer
    ['pytorch',/\bpytorch\b/], ['jax',/\bjax\b/], ['triton',/\btriton\b/],
    ['cuda',/\bcuda\b/], ['vllm',/\bvllm\b/], ['ray',/\bray\b(?!mond)/],
    ['kubernetes',/\bkubernetes\b|\bk8s\b/], ['terraform',/\bterraform\b/],
    ['langchain',/\blangchain\b/], ['dspy',/\bdspy\b/], ['mcp',/\bmcp\b|model context protocol/],
    // Bare \bspark\b fired on 100% of Baseten postings by matching "Spark
    // Capital" in the investor blurb. It was measuring a VC firm.
    ['spark',/apache spark|\bpyspark\b|spark sql|spark job|spark cluster|spark streaming/],
    ['airflow',/\bairflow\b/],
    // 2. technique, the substantive shift
    ['rag',/\brag\b|retrieval.augmented/], ['fine-tuning',/fine.?tun/],
    ['rlhf',/\brlhf\b/], ['dpo',/\bdpo\b/], ['evals',/\bevals?\b|evaluation harness/],
    ['guardrails',/guardrail/], ['agentic',/\bagentic\b|\bai agents?\b/],
    ['multi-agent',/multi.agent/], ['distillation',/distillation/],
    ['quantisation',/quantis|quantiz/], ['long-context',/long.context/],
    ['inference-optimisation',/inference (?:optimi|efficien|latency)/],
    ['fleet-orchestration',/orchestration/],
    // 3. deployment, the switcher tier
    ['forward-deployed',/forward.deployed/], ['customer-facing',/customer.facing|client.facing/],
    ['solution-design',/solution design|solutioning|architect the solution/],
    ['pre-sales',/pre.?sales|sales engineering/], ['poc',/proof of concept|\bpoc\b|\bpilot\b/],
    // The bare /integrat/ stem fired above 95% at three companies. Every
    // product claims to integrate with something; the token is only useful
    // when integration is the work.
    ['integration',/integration engineer|systems integration|api integration|third.party integration|customer integration|integration architect/],
    ['onboarding',/onboarding/],
    ['technical-account',/technical account/], ['stakeholder',/stakeholder/],
    // 4. credential, the gate
    ['phd-token',/ph\.?\s?d/], ['advanced-degree',/advanced degree|graduate degree/],
    ['equivalent-experience',/or equivalent (?:practical |relevant |work )?experience/],
    ['cs-degree',/degree in computer science|computer science or (?:a )?related/],
    // 5. domain, the differentiation thesis under test.
    // Bare \bhealth\b is deliberately absent: it fires on "health insurance"
    // in any benefits block that survives the boilerplate cut, and this token
    // carries the whole domain-edge thesis, so a false positive here is worse
    // than a miss.
    ['healthcare',/healthcare|health care|health system|health plan|patient|payer|provider network|\behr\b|\bemr\b/],
    ['hipaa',/\bhipaa\b/],
    ['clinical',/clinical|clinician|physician|\behr\b|\bemr\b/],
    ['life-sciences',/life sciences|biotech|pharma/],
    ['regulated',/regulated industr|\bfda\b|\bsoc ?2\b|\bhitrust\b/],
    ['financial-services',/financial services|\bfintech\b|banking/],
    ['legal-domain',/\blegal\b|\blaw firm\b|litigation/],
    ['public-sector',/public sector|government|\bfedramp\b|defen[cs]e/]
  ];

  // Benefits, perks and EEO blocks are boilerplate: identical across every
  // posting a company publishes, and they describe the employer rather than the
  // job. Scanning them for domain tokens made Palantir read as 97% healthcare,
  // because "health insurance" sits in every benefits list. A token that fires
  // on 97% of a defence contractor's postings is detecting a perk, not work.
  //
  // Cut at the first boilerplate heading. Everything after it is employer
  // description, and nothing that belongs in a skill vector lives down there.
  const BOILERPLATE = /\b(?:benefits(?:\s+(?:and|&)\s+perks)?|perks(?:\s+(?:and|&)\s+benefits)?|what we offer|compensation\s+(?:and|&)\s+benefits|our benefits|life at\b|why join|equal (?:employment )?opportunity|\beeo\b|we are an equal|commitment to diversity|diversity,?\s+equity|reasonable accommodation|e-verify|pay transparency|applicant privacy)\b/i;

  function jobBody(html){
    const text = stripTags(decode(html || ''));
    const m = text.match(BOILERPLATE);
    return m ? text.slice(0, m.index) : text;
  }

  function extractSkillTokens(html, title){
    const text = (String(title || '') + ' ' + jobBody(html)).toLowerCase();
    const out = [];
    for (const [token, re] of VOCAB) if (re.test(text)) out.push(token);
    return out.sort();
  }

  // ---- what the years are IN ----------------------------------------------
  // A bare "10+ years" count is not decision-grade. "10+ years of software
  // engineering experience" and "10+ years in management consulting" both land
  // in a 10+ bucket and mean opposite things to a career switcher: the first is
  // a closed door regardless of any degree, the second is the door.
  //
  // So the qualifier is extracted, not just the number. Both phrasings occur
  // and both are captured:
  //   pre-form   "10+ years of software engineering experience"
  //   post-form  "10+ years of experience in software engineering"
  const YEARS_PRE  = /\b(\d{1,2})\+?\s*(?:years?|yrs?)\s+(?:of\s+)?((?:[\w-]+\s+){0,4}?)experience/gi;
  // The capture must not require a trailing space on the last word, or a
  // qualifier ending a sentence ("...in management consulting.") loses its
  // final and most meaningful token.
  const YEARS_POST = /\b(\d{1,2})\+?\s*(?:years?|yrs?)\s+(?:of\s+)?experience\s+(?:in|with|building|leading|working(?:\s+in|\s+with)?)\s+([\w-]+(?:\s+[\w-]+){0,4})/gi;

  // Ordered. ENGINEERING is tested last of the specific buckets because
  // "technical program management" and "solutions engineering" both contain
  // engineering-ish tokens while describing work a non-engineer can hold.
  const EXP_DOMAIN = [
    ['CONSULTING_STRATEGY', /consult|advisory|strategy|strategic|management consulting|corporate development|transformation/],
    ['DOMAIN',              /healthcare|clinical|life science|pharma|financial services|legal|regulated|insurance|public sector|government|defen[cs]e|industry/],
    ['PRODUCT',             /product manage|product|program manage|project manage|\bpm\b|roadmap|go.to.market|\bgtm\b/],
    ['CUSTOMER',            /customer|client|account|sales|pre.?sales|solution|deployment|implementation|professional services|consulting engineer/],
    ['RESEARCH',            /research|publication|academic|\bphd\b|scientific/],
    ['ENGINEERING',         /software|engineering|engineer|development|developer|programming|coding|distributed systems|infrastructure|backend|frontend|full.?stack|machine learning|\bml\b|\bai\b|data science/],
    ['LEADERSHIP',          /leading|leadership|managing|management|people manage|team lead/]
  ];

  function classifyExperienceDomain(qualifier){
    const q = String(qualifier || '').toLowerCase().trim();
    if (!q) return 'GENERIC';                       // "10+ years of experience"
    for (const [k, re] of EXP_DOMAIN) if (re.test(q)) return k;
    return 'OTHER';
  }

  // Returns every stated requirement, requirements section only, same rule as
  // extractExperience. The bar is the max, but the qualifiers on ALL of them
  // matter: "8+ years engineering and 3+ years consulting" is an engineering
  // job, and reporting only the qualifier attached to the max would say so
  // correctly, while reporting only the first would not.
  function extractExperienceDetail(html){
    const required = stripTags(decode(html || '')).split(PREFERRED_SECTION)[0];
    const out = [];
    for (const re of [YEARS_PRE, YEARS_POST]){
      re.lastIndex = 0;
      for (const m of required.matchAll(re)){
        const years = Number(m[1]);
        if (!(years >= 0 && years <= MAX_PLAUSIBLE_YEARS)) continue;
        out.push({years, qualifier: (m[2] || '').trim(),
                  domain: classifyExperienceDomain(m[2])});
      }
    }
    return out;
  }

  // The bar, and what the bar is in. Where several requirements are stated the
  // highest one sets the bar, and its own qualifier describes it.
  function experienceBar(html){
    const all = extractExperienceDetail(html);
    if (!all.length) return {years:null, domain:null, qualifier:null};
    // Both patterns match "12+ years of experience in consulting": the pre-form
    // matches with an empty qualifier, the post-form carries the real one. On a
    // tie the qualified match wins, otherwise every post-form phrasing in the
    // corpus would silently read as GENERIC.
    let best = all[0];
    for (const r of all){
      if (r.years > best.years) best = r;
      else if (r.years === best.years && !best.qualifier && r.qualifier) best = r;
    }
    return best;
  }

  // Buckets. 10+ exists because a switcher with 15 years is asking a different
  // question at the top of the range than at the bottom: 0-5 tests whether the
  // pivot restarts the clock, 10+ tests whether it relabels existing seniority.
  const EXP_BUCKETS = [
    ['0-2',  0,  2],
    ['3-5',  3,  5],
    ['6-9',  6,  9],
    ['10+', 10, MAX_PLAUSIBLE_YEARS]
  ];

  function experienceBucket(years){
    if (years == null) return null;
    for (const [label, lo, hi] of EXP_BUCKETS) if (years >= lo && years <= hi) return label;
    return null;
  }

  // ---- the senior cohort --------------------------------------------------
  // Filter first, categorise second. Once the 10+ postings are the population,
  // they can be categorised on the whole posting rather than on the handful of
  // words attached to the years phrase, which is both simpler and better: a
  // posting saying only "10+ years of experience" carries no qualifier at all,
  // and on the dry-run boards that phrasing is common.
  //
  // The fallback chain is ordered by evidence strength and the result records
  // WHICH rung it came from. A stated qualifier is a fact about the posting; an
  // inference from the title is a reading of it. Blending the two silently
  // would let a weak signal be reported with the confidence of a strong one.
  const FN_TO_DOMAIN = {
    SWE:'ENGINEERING', HW:'ENGINEERING', DAT:'ENGINEERING',
    RES:'RESEARCH',    SAF:'RESEARCH',
    PD:'PRODUCT',      COM:'CUSTOMER'
    // CORP and UNC are deliberately absent. CORP spans legal, payroll,
    // recruiting and strategy, so mapping it wholesale to CONSULTING_STRATEGY
    // would inflate the transferable count with roles that are nothing of the
    // kind. Those fall through to OTHER and are counted as uncategorised.
  };
  const BRIDGE_TO_DOMAIN = {
    FDE:'CUSTOMER', APPLIED:'ENGINEERING', AIPM:'PRODUCT', RESENG:'RESEARCH'
  };

  // Domains where 15 years of non-engineering work is the qualification rather
  // than a disqualification. This is the whole point of the 10+ cut.
  const TRANSFERABLE = ['CONSULTING_STRATEGY','DOMAIN','PRODUCT','CUSTOMER','LEADERSHIP'];

  function experienceProfile(html, title){
    const bar = experienceBar(html);
    if (bar.years == null)
      return {years:null, bucket:null, domain:null, domain_source:null, transferable:null};

    const bucket = experienceBucket(bar.years);
    let domain = null, source = null;

    // Rung order is by precision, not convenience. classifyBridge is a
    // purpose-built classifier and must outrank the free-text title read,
    // which matches "engineer" inside "Forward Deployed Engineer" and would
    // file the most switcher-accessible family in the dataset as ENGINEERING.
    // That is the exact failure bridge_role was added to prevent, so letting
    // the loose heuristic win here would reintroduce it one layer down.
    const br = classifyBridge(title);
    if (bar.domain && bar.domain !== 'GENERIC' && bar.domain !== 'OTHER'){
      domain = bar.domain; source = 'stated';
    } else if (BRIDGE_TO_DOMAIN[br]){
      domain = BRIDGE_TO_DOMAIN[br]; source = 'bridge';
    } else {
      const fromTitle = classifyExperienceDomain(title);
      if (fromTitle !== 'GENERIC' && fromTitle !== 'OTHER'){
        domain = fromTitle; source = 'title';
      } else {
        domain = FN_TO_DOMAIN[classifyFunction(title)] || 'OTHER';
        source = domain === 'OTHER' ? 'none' : 'function';
      }
    }
    return {years:bar.years, bucket, domain, domain_source:source,
            transferable: TRANSFERABLE.includes(domain)};
  }

  // The cohort itself. Pass rows already carrying html and title.
  function seniorCohort(rows, minYears){
    const floor = minYears == null ? 10 : minYears;
    const out = [];
    for (const r of rows){
      const p = experienceProfile(r.html || r.content, r.title);
      if (p.years != null && p.years >= floor) out.push({...r, ...p});
    }
    return out;
  }

  // ---- CS versus AI -------------------------------------------------------
  // The degree LABEL is not measurable: postings overwhelmingly say "Computer
  // Science or a related technical field" and almost never name AI. So what
  // separates the two masters is measured as what the role requires you to be
  // able to do, not what it calls the qualification.
  //
  // Requirements section only. Responsibilities describe the job; requirements
  // describe the bar, and only the bar is a gate.
  const CS_CORE = [
    /distributed systems?/, /concurren/, /\bdatabases?\b/, /networking/, /compilers?/,
    /operating systems?/, /systems programming/, /data structures/, /algorithms?/,
    /\bapi design/, /scalab/, /low.latency/, /performance (?:tuning|optimi)/,
    /\bc\+\+|\bgolang\b|\brust\b|\bjava\b/, /microservices?/, /message quque|kafka|queue/
  ];
  const AI_SPEC = [
    /pytorch|tensorflow|\bjax\b/, /transformers?\b/, /fine.?tun/, /\brlhf\b|\brlaif\b|\bdpo\b/,
    /\bevals?\b|evaluation harness/, /\brag\b|retrieval.augmented/, /inference (?:optimi|efficien)/,
    /\bcuda\b|triton|kernel/, /model training|pre.?training|pretrain/, /embeddings?\b/,
    /prompt engineering/, /\bllms?\b|large language model/, /diffusion|generative model/,
    /publications?|neurips|\bicml\b|\biclr\b/
  ];

  const density = (text, list) => list.reduce((n, re) => n + (re.test(text) ? 1 : 0), 0);

  // Requirements-scoped so company boilerplate about "building AI" cannot score
  // as an AI requirement. jobBody already strips benefits and EEO.
  function requirementsText(html){
    const body = jobBody(html);
    const m = body.match(/(?:minimum |basic |required )?(?:qualifications|requirements|what you'?ll need|what we'?re looking for|about you|you have)\b/i);
    const from = m ? body.slice(m.index + m[0].length) : body;
    return from.split(PREFERRED_SECTION)[0].toLowerCase();
  }

  function csAiProfile(html){
    const t = requirementsText(html);
    const cs = density(t, CS_CORE), ai = density(t, AI_SPEC);
    return {cs_core_score: cs, ai_spec_score: ai,
            // Co-occurrence is the question that actually decides the degree:
            // if AI requirements travel WITH systems requirements, an AI masters
            // is additive and CS is the safer base. If they are disjoint, it is
            // a real fork. BOTH is the answer that says "CS with AI electives".
            cs_ai_mix: cs && ai ? 'BOTH' : cs ? 'CS_ONLY' : ai ? 'AI_ONLY' : 'NEITHER'};
  }

  // The named field, when there is one. The useful output is not "how many say
  // AI" but the ratio of a SPECIFIC field to "or a related technical field",
  // because that ratio says how much any label matters at all.
  const DF_AI  = /\b(artificial intelligence|machine learning|\bai\b|\bml\b|deep learning|nlp|computer vision|robotics)\b/i;
  const DF_CS  = /\b(computer science|computer engineering|software engineering|\bcs\b|informatics)\b/i;
  const DF_ENG = /\b(electrical engineering|mathematics|statistics|physics|engineering)\b/i;
  const DF_REL = /related (?:technical |quantitative |scientific )?field|related discipline|similar field|technical field/i;

  function degreeFieldStated(html){
    const parts = stripTags(decode(html || '')).split(PREFERRED_SECTION);
    const req = parts[0] || '';
    const sentences = req.split(/(?<=[.;:])\s+|\n|•|·/).filter(s => DEG_SENTENCE.test(s));
    if (!sentences.length) return null;
    const joined = sentences.join(' ');
    const out = [];
    if (DF_AI.test(joined))  out.push('AI_ML');
    if (DF_CS.test(joined))  out.push('CS');
    if (!out.length && DF_ENG.test(joined)) out.push('ENG');
    if (DF_REL.test(joined)) out.push('RELATED');
    return out.length ? out.join('+') : 'UNNAMED';
  }

  // ---- the no-degree cluster ----------------------------------------------
  // 77% of postings state no degree floor, and reading that as "77% are open"
  // is the most reassuring and most wrong number this project could produce.
  // Silence is at least four different things:
  //   OPEN            the employer means it
  //   ASSUMED         so obvious it is redundant. A Staff Software Engineer
  //                   posting does not say "BS in CS" because it need not, and
  //                   that silence is the strongest gate on the page
  //   SUPPRESSED      employer policy is to omit degree lines; the requirement
  //                   still operates in screening
  //   NOT_APPLICABLE  technicians, trades, datacenter build-out
  //
  // Deliberately conservative: ambiguity resolves to ASSUMED, and UNKNOWN is a
  // real bucket rather than a rounding destination. The two errors are not
  // symmetric. Calling an ASSUMED role OPEN inflates the addressable surface
  // that a two-year, six-figure decision rests on; calling an OPEN role ASSUMED
  // costs one missed posting.
  const PROOF_OF_WORK = /demonstrated experience|track record of (?:building|shipping|delivering)|\bportfolio\b|open.source contribution|shipped|things you'?ve built|show us what|work samples/i;
  const TRADE_TITLE   = /technician|electrician|welder|millwright|rigger|plumb|hvac|driver|operator|custodian|security officer/i;
  const SENIOR_TITLE  = /\b(staff|principal|distinguished|fellow|senior|lead|architect|head of|director)\b/i;
  const TECH_DENSITY_ASSUMED = 3;   // CS_CORE hits above which a degree is implied

  function classifyDegreeGate(o){
    // A stated floor is not this cluster's business.
    if (o.degree_required && o.degree_required !== 'none') return 'STATED';
    if (TRADE_TITLE.test(o.title || ''))                   return 'NOT_APPLICABLE';

    // Where an employer never states a degree on ANY posting, its silence
    // carries no information about this one. Same rule as saturation: a field
    // only informs where it varies.
    if (o.companyStatementRate != null && o.companyStatementRate < 0.05) return 'SUPPRESSED';

    const tech   = o.cs_core_score || 0;
    const senior = SENIOR_TITLE.test(o.title || '');
    const engYrs = o.exp_domain === 'ENGINEERING' || o.exp_domain === 'RESEARCH';

    // The years requirement is the lock when the degree line is absent.
    if (engYrs && (o.min_experience_years || 0) >= 5)   return 'ASSUMED';
    if (tech >= TECH_DENSITY_ASSUMED)                   return 'ASSUMED';
    if (senior && tech >= 2)                            return 'ASSUMED';

    // Screening on evidence rather than credential, stated out loud.
    if (PROOF_OF_WORK.test(o.text || ''))               return 'OPEN';
    if (tech === 0 && !engYrs)                          return 'OPEN';

    return 'UNKNOWN';
  }

  // ---- work authorisation -------------------------------------------------
  // For a non-citizen this gate outranks the degree gate, so it is measured
  // with the same care. Three separate facts, never collapsed, and silence is
  // recorded as unknown rather than assumed either way.
  //
  //   clearance_required   closed door. A US security clearance and ITAR both
  //                        require citizenship or US-person status, so these
  //                        roles leave the addressable surface entirely rather
  //                        than being discounted within it.
  //   sponsorship_denied   stated refusal
  //   sponsorship_offered  stated willingness
  //
  // Denial is tested first and wins. "We are unable to sponsor" and "we
  // sponsor" share too much surface for the optimistic reading to be safe, and
  // the failure mode of guessing wrong here is a wasted application cycle.
  const CLEARANCE = /security clearance|\bts\/sci\b|top secret|secret clearance|public trust|polygraph|active clearance|\bitar\b|export control(?:led)? (?:data|information)|must be a u\.?s\.? citizen|u\.?s\.? citizenship (?:is )?required|us person status/i;
  // "unable to provide" needs the `to` optional independently of `able`, which
  // is the difference between catching the commonest refusal phrasing and
  // silently reading it as silence.
  const SPON_DENY = /(?:not|unable|cannot|can not|do not|does not|won'?t|will not)\s+(?:be\s+)?(?:able\s+)?(?:to\s+)?(?:provide|offer|sponsor|support)[^.]{0,60}(?:sponsorship|visa|immigration)|without (?:the need for )?(?:visa |employer |immigration )?sponsorship|no visa sponsorship|sponsorship is not (?:available|offered|provided)|not (?:currently )?sponsoring/i;
  const SPON_OFFER = /(?:visa|immigration|h-?1b|employment) sponsorship (?:is )?(?:available|offered|provided|supported)|we (?:will |can |do |are happy to )?sponsor|we offer (?:visa |immigration )?sponsorship|sponsorship available|immigration support|we support (?:visa|work authoris|work authoriz)/i;

  function classifyWorkAuthorisation(html, title){
    const text = (String(title || '') + ' ' + stripTags(decode(html || '')));
    if (!text.trim()) return {clearance_required:null, sponsorship_denied:null, sponsorship_offered:null};
    const denied = SPON_DENY.test(text);
    return {
      clearance_required : CLEARANCE.test(text),
      sponsorship_denied : denied,
      // Denial wins outright. A posting that says both is refusing.
      sponsorship_offered: denied ? false : SPON_OFFER.test(text)
    };
  }

  // ---- Lever --------------------------------------------------------------
  // A third ATS shape. Palantir and Included Health publish here, and Palantir
  // is the strongest single test of the switcher path, so this is not optional.
  //
  // Lever splits a posting across description, lists[].content and
  // additionalPlain. Reading only `description` misses the requirements block
  // on most postings, which is exactly where degree and sponsorship live.
  function leverText(job){
    const parts = [job && job.description, job && job.descriptionPlain];
    for (const l of ((job && job.lists) || [])) parts.push(l.text, l.content);
    parts.push(job && job.additional, job && job.additionalPlain);
    return parts.filter(Boolean).join(' \n ');
  }

  // salaryRange is present only on accounts that opted in; fall back to the
  // text scan rather than reporting no band.
  function leverSalary(job){
    const r = job && job.salaryRange;
    if (r && r.min != null){
      const lo = Math.round(r.min), hi = Math.round(r.max != null ? r.max : r.min);
      const yearly = !r.interval || /year|annual/i.test(r.interval);
      if (yearly && sane(lo,hi)) return {lo, hi, currency: r.currency || 'USD'};
    }
    return extractSalary(leverText(job));
  }

  function leverLocation(job){
    const c = (job && job.categories) || {};
    return [c.location, c.allLocations && c.allLocations.join(', '), job && job.workplaceType]
      .filter(Boolean).join(', ');
  }

  // ---- supply side --------------------------------------------------------
  // Used by the profile pass, not the demand run. Lives here so the coding of a
  // person's prior background is the same single source of truth as everything
  // else, and so the audit can recompute career_switcher rather than trust it.
  //
  // CLINICAL is split from COMMERCIAL_HEALTHCARE on purpose. Health AI firms
  // buy clinical knowledge by hiring clinicians. Merging the two would report
  // the doctors' door as though it were everyone's.
  const PRIOR_FN = [
    ['CLINICAL',      /\b(physician|\bmd\b|\brn\b|nurse|pharmacist|clinician|resident|surgeon)\b/],
    ['RESEARCH_ACAD', /\b(postdoc|post.doc|phd candidate|professor|research fellow|research scientist|lecturer)\b/],
    ['SALES_ENG',     /\b(sales engineer|solutions? engineer|solutions? architect|technical account|pre.?sales|customer success)\b/],
    ['CONSULTING',    /\b(consultant|consulting|advisory|mckinsey|bain|\bbcg\b|deloitte|accenture|\bpwc\b|\bey\b|kpmg|strategy manager)\b/],
    ['PRODUCT',       /\b(product manager|product lead|product owner|\bpm\b|program manager)\b/],
    ['DATA',          /\b(data scientist|data analyst|analytics|business intelligence|data engineer)\b/],
    ['FOUNDER',       /\b(founder|co.founder|\bceo\b|\bcto\b)\b/],
    ['SWE',           /\b(software engineer|developer|swe|engineer|programmer|architect|\bsre\b|technical lead)\b/],
    ['OPS',           /\b(operations|chief of staff|business operations|\bbizops\b|project manager)\b/]
  ];

  function classifyPriorFunction(text){
    const t = String(text || '').toLowerCase();
    for (const [k, re] of PRIOR_FN) if (re.test(t)) return k;
    return 'OTHER';
  }

  const FIELD_CS       = /computer science|\bcs\b|software engineering|computer engineering|artificial intelligence|machine learning|informatics|data science/i;
  const FIELD_ADJACENT = /electrical|electronics|mathematic|statistic|physics|mechanical|chemical|aerospace|civil|biomedical|operations research|engineering/i;

  function classifyDegreeField(text){
    const t = String(text || '');
    if (!t.trim()) return 'NONE';
    if (FIELD_CS.test(t))       return 'CS';
    if (FIELD_ADJACENT.test(t)) return 'ADJACENT_STEM';
    return 'NON_STEM';
  }

  // Derived, never typed. Stored so the audit can recompute and disagree.
  function isCareerSwitcher(priorFunction, hadSweRoleBefore){
    return priorFunction !== 'SWE' && hadSweRoleBefore === false;
  }

  const API = {LABEL, classifyFunction, classifySeniority, parseLocation,
               extractSalary, ashbySalary, extractExperience, decode, stripTags,
               classifyDegree, classifyBridge, extractSkillTokens,
               classifyWorkAuthorisation, leverText, leverSalary, leverLocation, jobBody,
               csAiProfile, degreeFieldStated, classifyDegreeGate, requirementsText,
               CS_CORE, AI_SPEC, DEGREE_GATES:['STATED','OPEN','ASSUMED','SUPPRESSED','NOT_APPLICABLE','UNKNOWN'],
               extractExperienceDetail, experienceBar, experienceBucket,
               classifyExperienceDomain, experienceProfile, seniorCohort,
               EXP_BUCKETS, TRANSFERABLE,
               DOMAIN_SOURCES: ['stated','bridge','title','function','none'],
               EXP_DOMAINS: ['ENGINEERING','PRODUCT','CONSULTING_STRATEGY','DOMAIN',
                             'CUSTOMER','RESEARCH','LEADERSHIP','GENERIC','OTHER'],
               classifyPriorFunction, classifyDegreeField, isCareerSwitcher,
               MAX_PLAUSIBLE_YEARS, VOCAB, BRIDGE_ORDER, DEG_RANK,
               VOCAB_TOKENS: VOCAB.map(v => v[0]),
               DEGREES: ['none','BS','MS','PHD'],
               BRIDGE_ROLES: ['FDE','APPLIED','AIPM','RESENG','NONE'],
               FUNCTIONS: Object.keys(LABEL)};
  root.ErgoClassify = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;

})(typeof globalThis !== 'undefined' ? globalThis : this);
