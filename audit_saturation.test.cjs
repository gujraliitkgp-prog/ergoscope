// Reproduce the three dry-run defects and confirm the band flags all three,
// and that a genuinely discriminating field is left alone.
const HIGH=95, LOW=5, MIN=20;
const mk=(n,f)=>Array.from({length:n},(_,i)=>f(i));
function pct(rows,f){const k=rows.filter(r=>r[f]===true||r[f]===false);
  return k.length<MIN?null:100*k.filter(r=>r[f]===true).length/k.length;}
const flagged=p=>p!==null&&(p>=HIGH||p<=LOW);

const anthropic = mk(323,()=>({sponsorship_offered:true, clearance_required:false}));
const palantir  = mk(223,i=>({clearance_required:i<138, sponsorship_offered:false}));

let pass=0,fail=0;
const t=(got,want,l)=>got===want?pass++:(fail++,console.log('FAIL',l,got,want));
t(flagged(pct(anthropic,'sponsorship_offered')),true ,'Anthropic sponsorship 100% flagged');
t(flagged(pct(palantir ,'clearance_required')) ,false,'Palantir clearance 61.9% is real signal, not flagged');
t(flagged(pct(palantir ,'sponsorship_offered')),true ,'Palantir sponsorship 0% flagged as parser-or-silence');
t(pct(mk(10,()=>({x:true})),'x'),null,'below n=20 is not judged at all');
console.log(`${pass} passed, ${fail} failed`); process.exit(fail?1:0);
