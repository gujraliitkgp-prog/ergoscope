const C = require('./classify.cjs');
const K = require('./collect.cjs');
const D = require('./discover.cjs');
let pass=0, fail=0;
const eq=(g,w,l)=>{const a=JSON.stringify(g),b=JSON.stringify(w);
  if(a===b)pass++;else{fail++;console.log('FAIL',l,'\n  got ',a,'\n  want',b);}};

// ---- collect: the Cohere bug, pinned so it cannot come back ---------------
// Ashby's `location` is the PRIMARY office only. Cohere is Toronto-primary with
// US secondaries; reading location alone returned 46 US roles against a true 88.
{
const j = {id:'x1', title:'Member of Technical Staff',
           location:'Toronto, Canada',
           secondaryLocations:[{location:'San Francisco, CA'},{location:'New York, NY'}],
           descriptionHtml:'<p>Requirements: 5+ years of software engineering experience.</p>'};
const composed = [j.location, ...j.secondaryLocations.map(l=>l.location)].join(', ');
eq(C.parseLocation(j.location).isUS,false,'primary office alone reads as non-US');
eq(C.parseLocation(composed).isUS,true,'composed with secondaries it is a US opening');
eq(C.parseLocation(composed).states.sort(),['CA','NY'],'both US states captured');
}

// ---- collect: toRow is uniform, and drops non-US -------------------------
{
const r = K.toRow('2026-08-05','Palantir',{
  id:'p1', title:'Forward Deployed Engineer', locationText:'Washington, DC',
  text:'Requirements: BS in Computer Science or equivalent practical experience. Active security clearance. 11+ years of experience in consulting.',
  department:'Government', salary:{lo:135000,hi:200000,currency:'USD'}});
eq(r.company,'Palantir','company is the display name, not a slug');
eq(r.states,['DC'],'DC not WA');
eq(r.bridge_role,'FDE','bridge');
eq(r.degree_required,'BS','degree floor');
eq(r.equivalent_experience,true,'escape hatch recorded');
eq(r.clearance_required,true,'clearance');
eq(r.exp_bucket,'10+','senior bucket');
eq(r.exp_domain,'CONSULTING_STRATEGY','stated qualifier wins');
eq(K.toRow('2026-08-05','X',{id:'a',title:'Eng',locationText:'London, UK',text:'',
   department:null,salary:{lo:null,hi:null,currency:null}}),null,'non-US row is dropped');
}

// ---- collect: the Google filter is derived, not invented ------------------
{
const S = K.GOOGLE_AI_SIGNAL;
for (const t of ['Research Scientist, Gemini','Machine Learning Engineer','Software Engineer, AI',
                 'Robotics Researcher','Agent Infrastructure Engineer'])
  eq(S.test(t),true,'AI signal: '+t);
eq(S.test('Robotics Researcher'),true,'stem forms match: Robotics, not just robotic');
eq(S.test('Agents Infrastructure'),true,'stem forms match: Agents');
eq(S.test('Facilities Technician'),false,'non-AI title excluded');
eq(S.test('Payroll Analyst'),false,'non-AI title excluded 2');
}

// ---- discover: requirements only, not responsibilities -------------------
{
const html = `<h3>About us</h3><p>We are transforming legal work.</p>
 <h3>Responsibilities</h3><ul><li>Ship features to customers</li></ul>
 <h3>Minimum qualifications</h3><ul><li>Experience with Python and distributed systems</li>
 <li>Familiarity with Kubernetes</li></ul>
 <h3>Preferred qualifications</h3><ul><li>PhD in machine learning</li></ul>
 <h3>Benefits</h3><p>Great health insurance.</p>`;
const req = D.extractRequirements(html);
eq(/python/i.test(req),true,'requirements captured');
eq(/ship features/i.test(req),false,'responsibilities excluded');
eq(/transforming legal/i.test(req),false,'company positioning copy excluded');
eq(/phd/i.test(req),false,'preferred section excluded from the bar');
eq(/health insurance/i.test(req),false,'benefits excluded');
eq(D.extractRequirements('<p>No headings at all.</p>'),'','no requirements block means no terms');

const t = D.termsOf('Experience with distributed systems and Python');
eq(t.has('distributed systems'),true,'bigram carries the meaning');
eq(t.has('python'),true,'unigram');
eq(t.has('experience'),false,'stopword dropped');
eq(t.has('with'),false,'stopword dropped 2');
}

// ---- discover: ranking punishes boilerplate, rewards spread --------------
{
const ix = D.makeIndex();
const REQ = '<h3>Requirements</h3>';
// "agentic" everywhere at one company only, "kubernetes" spread unevenly,
// "communication" everywhere at every company.
for (let i=0;i<40;i++) D.add(ix,'Decagon', REQ+'<li>agentic workflows and communication</li>');
for (let i=0;i<40;i++) D.add(ix,'Databricks', REQ+'<li>kubernetes and communication</li>');
for (let i=0;i<40;i++) D.add(ix,'Sierra', REQ+'<li>communication</li>');
const r = D.rank(ix,{minDf:10,minCompanies:1});
const get = t => r.find(x=>x.term===t);
eq(get('communication').verdict,'boilerplate','present in every posting: separates nothing');
eq(get('agentic').verdict,'discriminating','one employer demands it, others never mention it');
eq(get('kubernetes').verdict,'discriminating','uneven across employers');
eq(get('agentic').score > get('communication').score, true,
   'a discriminating term outranks a universal one despite lower frequency');
eq(D.candidates(ix,{minDf:10,minCompanies:1}).some(c=>c.term==='communication'),false,
   'boilerplate is never proposed for promotion');
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);

// ---- discovery ranking: the 2026-08-06 degeneracy -------------------------
{
// With 26 companies the raw minimum rate is 0 for almost every term, so spread
// collapsed to hi and score became a plain frequency count. Percentiles fix it.
const ix=D.makeIndex(); const REQ='<h3>Requirements</h3>';
// "communication" is everywhere; "kubernetes" is concentrated in two employers.
for(let c=0;c<12;c++){
  const name='Co'+c;
  for(let i=0;i<25;i++)
    D.add(ix,name,REQ+'<li>communication'+(c<2?' and kubernetes':'')+'</li>');
}
// one tiny board that would otherwise swing the spread from 0 to 100
for(let i=0;i<3;i++) D.add(ix,'Tiny',REQ+'<li>kubernetes</li>');

const r=D.rank(ix,{minDf:10,minCompanies:1});
const g=t=>r.find(x=>x.term===t);
eq(g('communication').verdict,'table-stakes','a term every employer wants equally separates nothing');
eq(g('kubernetes').verdict,'discriminating','a term two employers want and ten do not');
eq(g('kubernetes').score>g('communication').score,true,'concentrated beats universal');
// the 3-posting board must not get a vote on spread
eq(D.rank(ix,{minDf:10,minCompanies:1,minCompanyDocs:20}).find(x=>x.term==='kubernetes').hi<=100,true,
   'small boards excluded from the spread');

// employer self-reference is perfectly discriminating and perfectly useless
const ix2=D.makeIndex();
for(let i=0;i<30;i++) D.add(ix2,'Databricks',REQ+'<li>databricks platform work</li>');
for(let i=0;i<30;i++) D.add(ix2,'Sierra',REQ+'<li>platform work</li>');
eq(D.rank(ix2,{minDf:10,minCompanies:1}).some(x=>x.term.includes('databricks')),false,
   'company name stopworded out of its own postings');
eq(D.rank(ix2,{minDf:10,minCompanies:1}).some(x=>x.term==='platform'),true,'real terms survive');
}
