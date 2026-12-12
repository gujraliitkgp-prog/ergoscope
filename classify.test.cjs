const C = require(require('path').join(__dirname,'classify.cjs'));
let pass=0, fail=0;
const eq=(got,want,label)=>{const g=JSON.stringify(got),w=JSON.stringify(want);
  if(g===w){pass++}else{fail++;console.log('FAIL',label,'\n  got ',g,'\n  want',w);}};

// --- degree: floor vs wish vs escape hatch
eq(C.classifyDegree('<p>Requirements</p><ul><li>MS in Computer Science.</li></ul>'),
   {required:'MS',phd_preferred:false,equivalent_experience:false},'plain MS floor');
eq(C.classifyDegree('Requirements: BS in CS or equivalent practical experience. Preferred qualifications: PhD in ML.'),
   {required:'BS',phd_preferred:true,equivalent_experience:true},'BS + equiv + PhD wish');
eq(C.classifyDegree('Qualifications: PhD preferred in a technical degree field.'),
   {required:'none',phd_preferred:true,equivalent_experience:false},'wish inside requirements is not a floor');
eq(C.classifyDegree('We serve 200ms latency. BS is our internal codename.'),
   {required:'none',phd_preferred:false,equivalent_experience:false},'no degree sentence, no floor');
eq(C.classifyDegree('Requirements: Bachelor degree required. Masters degree a plus.'),
   {required:'BS',phd_preferred:false,equivalent_experience:false},'MS as a plus does not raise floor');
eq(C.classifyDegree(''),{required:'none',phd_preferred:false,equivalent_experience:false},'empty');

// --- bridge: order is load-bearing
eq(C.classifyBridge('Forward Deployed AI Engineer'),'FDE','FDE beats APPLIED');
eq(C.classifyBridge('Research Engineer, Solutions'),'FDE','solutions beats RESENG');
eq(C.classifyBridge('Applied AI Engineer'),'APPLIED','applied');
eq(C.classifyBridge('Machine Learning Engineer'),'APPLIED','mle');
eq(C.classifyBridge('Technical Program Manager, AI'),'AIPM','tpm');
eq(C.classifyBridge('Member of Technical Staff'),'RESENG','mts');
eq(C.classifyBridge('Datacenter Field Engineer'),'NONE','field engineer must not read as FDE');
eq(C.classifyBridge('Millwright'),'NONE','trades');

// --- bridge is orthogonal to function, the whole point
// Recorded, not desired: RE.SWE matches "engineer" and is tested before RE.COM,
// so forward deployed roles land in Software Engineering, NOT Sales & Marketing.
eq(C.classifyFunction('Forward Deployed Engineer'),'SWE','FDE lands in SWE by function');
eq(C.classifyBridge('Forward Deployed Engineer'),'FDE','and FDE by bridge');

// --- tokens
eq(C.extractSkillTokens('We use PyTorch and vLLM for RAG over HIPAA data.','AI Engineer'),
   ['hipaa','pytorch','rag','vllm'],'tokens incl domain');
eq(C.extractSkillTokens('Fast-paced team, great collaboration.','Engineer'),[],'noise words are not vocabulary');

// --- supply side
eq(C.classifyPriorFunction('Engagement Manager at McKinsey'),'CONSULTING','consulting');
eq(C.classifyPriorFunction('Attending Physician'),'CLINICAL','clinical');
eq(C.classifyPriorFunction('Senior Software Engineer'),'SWE','swe');
eq(C.classifyDegreeField('MBA, Finance'),'NON_STEM','non-stem');
eq(C.classifyDegreeField('M.S. Computer Science'),'CS','cs');
eq(C.classifyDegreeField('B.Tech Mechanical Engineering'),'ADJACENT_STEM','adjacent');
eq(C.isCareerSwitcher('CONSULTING',false),true,'switcher');
eq(C.isCareerSwitcher('CONSULTING',true),false,'prior swe means not a switcher');
eq(C.isCareerSwitcher('SWE',false),false,'swe is not a switcher');

// --- regression: existing behaviour untouched
eq(C.classifyFunction('Data Center Technician'),'HW','datacenter still HW');
eq(C.classifyFunction('Software Engineer, Hardware Health'),'SWE','software-first still wins');
eq(C.parseLocation('Washington, DC').states,['DC'],'DC not WA');
eq(C.parseLocation('Seattle, Washington').states,['WA'],'WA not DC');
// Recorded, not desired: PREFERRED_SECTION does not match a bare "Preferred:"
// heading, only "preferred qualifications" and friends. Existing behaviour.
eq(C.extractExperience('Requirements: 8+ years experience. Preferred qualifications: 15+ years experience.'),8,'preferred section excluded');
eq(C.extractExperience('Requirements: 8+ years experience. Preferred: 15+ years experience.'),15,'bare "Preferred:" heading is NOT excluded (known gap)');


// ---- work authorisation ---------------------------------------------------
{
const wa = (h,t)=>C.classifyWorkAuthorisation(h,t);
eq(wa('Active TS/SCI clearance required.','Engineer'),
   {clearance_required:true,sponsorship_denied:false,sponsorship_offered:false},'clearance');
eq(wa('This role is subject to ITAR. Applicants must be a US person.','Eng'),
   {clearance_required:true,sponsorship_denied:false,sponsorship_offered:false},'ITAR is citizenship-gated');
eq(wa('Applicants must be authorised to work in the US without sponsorship.','Eng'),
   {clearance_required:false,sponsorship_denied:true,sponsorship_offered:false},'denial');
eq(wa('We are unable to provide visa sponsorship for this role.','Eng'),
   {clearance_required:false,sponsorship_denied:true,sponsorship_offered:false},'unable to provide');
eq(wa('Visa sponsorship is available for exceptional candidates.','Eng'),
   {clearance_required:false,sponsorship_denied:false,sponsorship_offered:true},'offer');
eq(wa('We sponsor H-1B and provide immigration support.','Eng'),
   {clearance_required:false,sponsorship_denied:false,sponsorship_offered:true},'h1b');
// A posting that says both is refusing. Guessing optimistically here costs an
// application cycle, so denial wins outright.
eq(wa('We sponsor visas for some roles. For this role we cannot offer sponsorship.','Eng'),
   {clearance_required:false,sponsorship_denied:true,sponsorship_offered:false},'denial beats offer');
eq(wa('Great team, fast-paced environment.','Eng'),
   {clearance_required:false,sponsorship_denied:false,sponsorship_offered:false},'silence is not a signal');
eq(wa('',''),
   {clearance_required:null,sponsorship_denied:null,sponsorship_offered:null},'no text is unknown, not false');
}

// ---- Lever ----------------------------------------------------------------
{
const job = {
  id:'abc-123', text:'Forward Deployed Software Engineer',
  categories:{location:'Washington, DC', team:'Government', commitment:'Full-time'},
  description:'<p>Build with customers.</p>',
  lists:[{text:'What we require', content:'<li>BS in Computer Science or equivalent practical experience</li><li>Active security clearance</li>'}],
  additionalPlain:'Salary: $135,000 - $200,000 per year.',
  salaryRange:{min:135000,max:200000,currency:'USD',interval:'per-year-salary'}
};
eq(C.leverSalary(job),{lo:135000,hi:200000,currency:'USD'},'lever structured salary');
eq(C.leverSalary({...job,salaryRange:null}),{lo:135000,hi:200000,currency:'USD'},'lever falls back to text scan');
eq(C.leverLocation(job),'Washington, DC','lever location');
eq(C.parseLocation(C.leverLocation(job)).states,['DC'],'lever location parses to DC not WA');
// The requirements block lives in lists[].content, not description. Reading
// only description would miss the degree and the clearance on most postings.
eq(C.classifyDegree(C.leverText(job)),
   {required:'BS',phd_preferred:false,equivalent_experience:true},'lever degree from lists[]');
eq(C.classifyWorkAuthorisation(C.leverText(job),job.text).clearance_required,true,'lever clearance from lists[]');
eq(C.classifyBridge(job.text),'FDE','lever bridge');
eq(C.classifyDegree(C.leverText({...job,lists:[]})).required,'none','description alone finds no degree');
}

// ---- experience: the bar, and what the bar is IN --------------------------
{
const bar = h => C.experienceBar(h);

// pre-form and post-form phrasings both occur in the wild
eq(bar('Requirements: 10+ years of software engineering experience.'),
   {years:10,qualifier:'software engineering',domain:'ENGINEERING'},'pre-form engineering');
eq(bar('Requirements: 12+ years of experience in management consulting.'),
   {years:12,qualifier:'management consulting',domain:'CONSULTING_STRATEGY'},'post-form consulting');
eq(bar('Requirements: 10 years of experience in healthcare.').domain,'DOMAIN','domain years');
eq(bar('Requirements: 8+ years of product management experience.').domain,'PRODUCT','product');
eq(bar('Requirements: 10+ years of customer facing experience.').domain,'CUSTOMER','customer');
eq(bar('Requirements: 10+ years of experience.'),
   {years:10,qualifier:'',domain:'GENERIC'},'no qualifier is GENERIC, not ENGINEERING');
eq(bar('No figure stated here.'),{years:null,domain:null,qualifier:null},'silent posting');

// The max sets the bar AND supplies its own qualifier. Reporting the first
// match instead would call this a consulting job, which it is not.
eq(bar('Requirements: 3+ years consulting experience and 9+ years of software engineering experience.'),
   {years:9,qualifier:'software engineering',domain:'ENGINEERING'},'max sets the bar and its own qualifier');

// preferred section still excluded, same rule as extractExperience
eq(bar('Requirements: 6+ years engineering experience. Preferred qualifications: 15+ years of experience.').years,
   6,'preferred section excluded from the bar');

// buckets
eq(C.experienceBucket(0),'0-2','bucket 0');
eq(C.experienceBucket(5),'3-5','bucket 5');
eq(C.experienceBucket(9),'6-9','bucket 9');
eq(C.experienceBucket(10),'10+','bucket 10 is the switcher-relevant edge');
eq(C.experienceBucket(20),'10+','bucket 20');
eq(C.experienceBucket(null),null,'no figure has no bucket');

// the cut that actually matters: 10+ splits into two opposite populations
const senior = [
  'Requirements: 10+ years of software engineering experience.',
  'Requirements: 14+ years of experience in management consulting.',
  'Requirements: 11+ years of healthcare experience.',
  'Requirements: 12+ years of distributed systems experience.'
].map(bar).filter(r=>C.experienceBucket(r.years)==='10+');
eq(senior.length,4,'four senior roles');
eq(senior.filter(r=>r.domain==='ENGINEERING').length,2,'two are engineering-gated');
eq(senior.filter(r=>['CONSULTING_STRATEGY','DOMAIN','PRODUCT','CUSTOMER','LEADERSHIP','GENERIC'].includes(r.domain)).length,
   2,'two are transferable');
}

// ---- senior cohort: filter to 10+, then categorise the whole posting -------
{
const P = (h,t)=>C.experienceProfile(h,t);

// rung 1, stated qualifier is the strongest evidence
eq(P('Requirements: 12+ years of experience in management consulting.','Director'),
   {years:12,bucket:'10+',domain:'CONSULTING_STRATEGY',domain_source:'stated',transferable:true},
   'stated qualifier wins');

// rung 2, no qualifier at all, so read the title. This is the case Gagan's
// ordering exists to catch: filtering first makes it categorisable.
eq(P('Requirements: 10+ years of experience.','Forward Deployed Engineer'),
   {years:10,bucket:'10+',domain:'CUSTOMER',domain_source:'bridge',transferable:true},
   'bare years categorised from the posting, not the phrase');
eq(P('Requirements: 11+ years of experience.','Staff Software Engineer'),
   {years:11,bucket:'10+',domain:'ENGINEERING',domain_source:'title',transferable:false},
   'bare years on an engineering title is not transferable');
eq(P('Requirements: 10+ years of experience.','Head of Healthcare Strategy').domain,
   'CONSULTING_STRATEGY','title carries the domain');

// CORP is deliberately NOT mapped: it spans payroll, recruiting and legal, so
// counting it as transferable would inflate the number that matters most.
eq(P('Requirements: 10+ years of experience.','Payroll Manager'),
   {years:10,bucket:'10+',domain:'OTHER',domain_source:'none',transferable:false},
   'CORP falls through to OTHER rather than inflating the transferable count');

eq(P('No figure.','Engineer'),
   {years:null,bucket:null,domain:null,domain_source:null,transferable:null},'silent posting');

// the cohort, which is the unit of analysis
const rows = [
  {title:'Staff Software Engineer',      html:'Requirements: 12+ years of software engineering experience.'},
  {title:'Deployment Strategist',        html:'Requirements: 10+ years of experience.'},
  {title:'Director, Healthcare Strategy',html:'Requirements: 15+ years of experience in healthcare.'},
  {title:'Software Engineer',            html:'Requirements: 4+ years of experience.'},
  {title:'Recruiter',                    html:'No figure stated.'}
];
const cohort = C.seniorCohort(rows);
eq(cohort.length,3,'cohort is the 10+ subset only');
eq(cohort.filter(r=>r.transferable).length,2,'two of three are transferable');
eq(cohort.filter(r=>r.domain_source==='stated').length,2,'two categorised on stated evidence');
// bridge must outrank the title read, or FDE titles fall into ENGINEERING on
// the word "engineer" and the transferable count collapses
eq(C.experienceProfile('Requirements: 10+ years of experience.','Forward Deployed Engineer').domain_source,
   'bridge','bridge outranks the loose title read');
eq(C.seniorCohort(rows,4).length,4,'floor is adjustable');
}

// ---- dry-run defect 1: benefits boilerplate polluted the domain tokens -----
{
// Palantir read 97% healthcare because "health insurance" sits in every
// benefits list. The token carries the entire domain-edge thesis, so a false
// positive here is worse than a miss. Two layers now guard it.
const perks = 'Build data integrations. Benefits: we offer great health insurance, dental and health savings accounts.';
eq(C.extractSkillTokens(perks,'Software Engineer').includes('healthcare'),false,
   'health insurance in a benefits block is not healthcare work');
eq(C.extractSkillTokens('We build tools for patient care and EHR integration.','Engineer').includes('healthcare'),true,
   'real healthcare work still fires');
eq(C.jobBody(perks),'Build data integrations. ','boilerplate is cut at the first heading');
eq(C.jobBody('No boilerplate here.'),'No boilerplate here.','no heading means no cut');
// EEO blocks too
eq(C.extractSkillTokens('Ship code. Equal Employment Opportunity: we welcome all, including in healthcare.','Eng')
    .includes('healthcare'),false,'EEO block is cut');

// ---- dry-run defect 2: FDE false positives on internal back-office ---------
// Anthropic's only two FDE hits were internal tooling roles, ie 100% of that
// board's FDE count was noise.
eq(C.classifyBridge('Finance Systems Integration Engineer'),'NONE','internal finance tooling is not FDE');
eq(C.classifyBridge('Recruiting Solutions Engineer'),'NONE','internal recruiting tooling is not FDE');
eq(C.classifyBridge('Business Systems Solutions Architect'),'NONE','internal business systems is not FDE');
// but the real thing still classifies, and a strong term beats the guard
eq(C.classifyBridge('Solutions Engineer'),'FDE','customer solutions engineer is FDE');
eq(C.classifyBridge('Integration Engineer'),'FDE','bare integration engineer is FDE');
eq(C.classifyBridge('Deployment Strategist'),'FDE','Palantir title still FDE');
eq(C.classifyBridge('Forward Deployed Engineer, Finance Vertical'),'FDE',
   'a strong term beats the internal guard: this is customer work in a finance vertical');
eq(C.classifyBridge('Technical Account Manager, Corporate'),'FDE','strong term beats corporate');
}

// ---- 2026-08-05 run defects ------------------------------------------------
{
// Abridge writes every US location as "<CODE> Office". 38 of its 43 roles were
// dropped as non-US because CITY had no entry for these.
eq(C.parseLocation('SF Office').states,['CA'],'SF Office is California');
eq(C.parseLocation('NYC Office').states,['NY'],'NYC Office is New York');
eq(C.parseLocation('CHI Office').states,['IL'],'CHI Office is Illinois');
eq(C.parseLocation('PGH Office').states,['PA'],'PGH Office is Pennsylvania');
eq(C.parseLocation('SF Office').isUS,true,'and it counts as US');
// the ambiguous codes must not fire in prose
eq(C.parseLocation('We ship fast and la dee da').states,[],'bare la in prose invents nothing');
eq(C.parseLocation('London, UK').isUS,false,'genuinely non-US still drops');

// Baseten scored spark on 100% of postings by matching "Spark Capital" in the
// investor blurb. It was measuring a VC firm, not Apache Spark.
eq(C.extractSkillTokens('Backed by Spark Capital and others.','Engineer').includes('spark'),false,
   'Spark Capital is not Apache Spark');
eq(C.extractSkillTokens('You will tune Apache Spark jobs.','Engineer').includes('spark'),true,
   'real Spark still fires');

// /integrat/ fired above 95% at three companies. Every product integrates with
// something; the token is only useful when integration is the work.
eq(C.extractSkillTokens('Our product integrates with your CRM.','Engineer').includes('integration'),false,
   'marketing integration claim is not the work');
eq(C.extractSkillTokens('Own customer integration and API integration.','Engineer').includes('integration'),true,
   'integration as the work still fires');
}

// ---- CS versus AI ---------------------------------------------------------
{
const R=b=>'<h3>Requirements</h3>'+b;
eq(C.csAiProfile(R('Experience with distributed systems, concurrency and databases.')),
   {cs_core_score:3,ai_spec_score:0,cs_ai_mix:'CS_ONLY'},'systems requirements score CS only');
eq(C.csAiProfile(R('Experience with PyTorch, fine-tuning and evals.')).cs_ai_mix,'AI_ONLY','AI only');
eq(C.csAiProfile(R('Distributed systems experience and PyTorch fine-tuning.')).cs_ai_mix,'BOTH',
   'co-occurrence: AI additive to CS, which argues for CS with electives');
eq(C.csAiProfile(R('Strong communication and stakeholder management.')).cs_ai_mix,'NEITHER',
   'the third cluster: neither degree is the gate');
// company positioning copy must not score as an AI requirement
eq(C.csAiProfile('<p>We are building the future of AI with LLMs.</p><h3>Requirements</h3><p>Manage vendors.</p>').ai_spec_score,
   0,'company blurb about building AI is not an AI requirement');

// the ratio that matters is specific field versus "or a related field"
eq(C.degreeFieldStated('Requirements: MS in Computer Science or a related technical field.'),'CS+RELATED','CS plus escape');
eq(C.degreeFieldStated('Requirements: MS in Machine Learning.'),'AI_ML','named AI field');
eq(C.degreeFieldStated('Requirements: Bachelor degree required.'),'UNNAMED','degree with no field named');
eq(C.degreeFieldStated('Requirements: 5 years experience.'),null,'no degree sentence at all');
}

// ---- the no-degree cluster ------------------------------------------------
{
const G=C.classifyDegreeGate;
eq(G({degree_required:'BS'}),'STATED','a stated floor is not this cluster');
eq(G({degree_required:'none',title:'Datacenter Technician'}),'NOT_APPLICABLE','trades');

// silence from an employer that never states degrees carries no information
eq(G({degree_required:'none',title:'Engineer',companyStatementRate:0.0,cs_core_score:0}),
   'SUPPRESSED','company policy of omitting degrees makes every null uninformative');

// the years requirement is the lock when the degree line is absent
eq(G({degree_required:'none',title:'Engineer',exp_domain:'ENGINEERING',min_experience_years:8,
      companyStatementRate:0.5}),'ASSUMED','8 years of engineering is the gate, degree line or not');
// technical density implies the degree nobody wrote down
eq(G({degree_required:'none',title:'Engineer',cs_core_score:4,companyStatementRate:0.5}),
   'ASSUMED','high CS density implies an unstated degree');
eq(G({degree_required:'none',title:'Staff Engineer',cs_core_score:2,companyStatementRate:0.5}),
   'ASSUMED','senior title plus some depth');

// screening on evidence rather than credential: the switcher's door, stated
eq(G({degree_required:'none',title:'Forward Deployed Engineer',cs_core_score:1,
      companyStatementRate:0.5,text:'Demonstrated experience shipping with customers.'}),
   'OPEN','proof-of-work language is an open door');
eq(G({degree_required:'none',title:'Solutions Consultant',cs_core_score:0,
      exp_domain:'CONSULTING_STRATEGY',companyStatementRate:0.5}),'OPEN','no depth, no engineering years');

// ambiguity resolves to UNKNOWN, never optimistically to OPEN
eq(G({degree_required:'none',title:'Engineer',cs_core_score:2,companyStatementRate:0.5}),
   'UNKNOWN','ambiguous stays UNKNOWN rather than being rounded to OPEN');
// the asymmetry: never call an engineering-heavy role open
eq(['OPEN'].includes(G({degree_required:'none',title:'Senior Backend Engineer',cs_core_score:3,
      exp_domain:'ENGINEERING',min_experience_years:6,companyStatementRate:0.5})),false,
   'an engineering-heavy role is never classified OPEN');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
