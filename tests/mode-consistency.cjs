const vm=require('vm'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
// Synthetic local-only transport tests; no calls to deployed services.
const root=path.join(__dirname,'..');
function fixture(){
 const nodes=new Map(),calls=[],toasts=[],renders=[],balances=[],reconciles=[];
 const get=id=>nodes.get(id)||((n)=>{nodes.set(id,n);return n})({value:'',style:{},classList:{add(){},remove(){}},textContent:''});
 const c=vm.createContext({URL,AbortController,setTimeout:(fn,ms)=>setTimeout(fn,ms===220?0:ms),clearTimeout,state:{config:{mode:'cloud_auto',maskPii:false,endpoint:'https://example.invalid/',model:'fixture',apiKey:'SYNTHETIC'},defenseRotation:0,currentDocId:'doc',currentDocName:'doc'},document:{getElementById:get},sb:{auth:{getSession:async()=>({data:{session:{user:{id:'SYNTHETIC'},access_token:'synthetic'}}})}},currentUser:{id:'SYNTHETIC'},currentProfile:{credits:20},workspaceSnapshot:()=>({}),workspaceSnapshotCurrent:()=>true,requireWorkspace(){},requireSession(){},documentSnapshot:()=>({}),documentSnapshotCurrent:()=>true,libraryRecord:()=>null,libraryRecordToken:()=>null,accountSnapshot:()=>({}),loadUserProfile:async()=>{},showToast:(...args)=>toasts.push(args),invalidateDocumentArtifacts(){},renderResults:(...args)=>renders.push(args),console:{error(){},warn(){},log(){}},trackAccountRequest:c=>c,accountRequestControllers:new Set(),beginCreditOperation:()=>({}),finishCreditOperation(){},markCreditReconcile:()=>reconciles.push(1),applySessionCredits:(snap,value)=>balances.push(value),SMOOTH_SERVICE_URL:'https://example.invalid/cloud',SUPABASE_PUBLISHABLE_KEY:'SYNTHKEY'});
 let provider;
 c.fetch=async(url,opts)=>{calls.push({url,opts});return provider(url,opts);};
 c.state.config.mode='cloud_auto';
 for(const f of ['analysis-core.js','analysis.js'])vm.runInContext(fs.readFileSync(path.join(root,'assets/js',f),'utf8'),c);
 get('source-input').value='Synthetic classroom essay about water and evaporation.';
 const valid={aiProbability:60,verdictSummary:'Synthetic provider observation.',_neoscan:{credits:19}};
 const response=value=>({ok:true,text:async()=>typeof value==='string'?value:JSON.stringify(value),json:async()=>value});
 provider=()=>response(valid);
 return {c,get,calls,toasts,renders,balances,reconciles,valid,response,provider:p=>provider=p};
}
const t=require('node:test');
for(const mode of ['cloud_auto','cloud_groq','cloud_free']){
 const name={cloud_auto:'Plus',cloud_groq:'Medium',cloud_free:'High'}[mode];
 t(name+' valid response and cache',async()=>{const h=fixture();await h.c.runAnalysis(mode);assert.equal(h.renders.at(-1)[2],true);assert.equal(h.calls.length,1);assert.equal(h.renders.at(-1)[0].hybridSummary.cloudScore,60);await h.c.runAnalysis(mode);assert.equal(h.calls.length,1);assert.match(h.renders.at(-1)[1],/кэш/);});
 t(name+' missing score fallback and retry',async()=>{const h=fixture();h.provider(()=>h.response({verdictSummary:'Missing score'}));await h.c.runAnalysis(mode);assert.equal(h.renders.at(-1)[2],false);h.provider(()=>h.response(h.valid));await h.c.runAnalysis(mode);assert.equal(h.calls.length,2);assert.equal(h.renders.at(-1)[2],true);});
 for(const invalid of [null,'73',-5,101]){
 t(name+' rejects invalid score '+JSON.stringify(invalid),async()=>{const h=fixture();h.provider(()=>h.response({...h.valid,aiProbability:invalid}));await h.c.runAnalysis(mode);assert.equal(h.renders.at(-1)[2],false);});}
 t(name+' malformed truncated JSON',async()=>{const h=fixture();h.provider(()=>h.response('{"aiProbability":42.9,"verdictSummary":"broken'));await h.c.runAnalysis(mode);assert.equal(h.renders.at(-1)[2],false);});
 t(name+' network TypeError fallback',async()=>{const h=fixture();h.provider(()=>{throw Object.assign(new Error('network'),{name:'TypeError'})});await h.c.runAnalysis(mode);assert.equal(h.renders.at(-1)[2],false);assert.match(h.toasts.at(-1)[0],/Lite/);});
 t(name+' timeout fallback',async()=>{const h=fixture();h.provider(()=>{throw Object.assign(new Error('abort'),{name:'AbortError'})});await h.c.runAnalysis(mode);assert.equal(h.renders.at(-1)[2],false);assert.match(h.toasts.at(-1)[0],/время ожидания/);});
 t(name+' duplicate pending only one transport',async()=>{const h=fixture();const releases=[];h.provider(()=>new Promise(r=>releases.push(r)));const p=h.c.runAnalysis(mode),q=h.c.runAnalysis(mode);await new Promise(r=>setImmediate(r));const n=h.calls.length;releases.forEach(r=>r(h.response(h.valid)));await Promise.all([p,q]);assert.equal(n,1);});
 t(name+' 429 fallback not cached',async()=>{const h=fixture();h.provider(()=>({ok:false,status:429,json:async()=>({error:'synthetic rate limit'})}));await h.c.runAnalysis(mode);assert.equal(h.renders.at(-1)[2],false);h.provider(()=>h.response(h.valid));await h.c.runAnalysis(mode);assert.equal(h.calls.length,2);});
}
t('Lite no external transport',async()=>{const h=fixture();await h.c.runAnalysis('local');assert.equal(h.calls.length,0);assert.equal(h.renders.at(-1)[2],false);});
for(const key of ['defenseQuestions','reverseQA','lexicalMarkers','commentForensics']){
 t('malformed optional '+key,async()=>{const h=fixture();const val=key==='commentForensics'?{prepositions:'not array'}:[null];h.provider(()=>h.response({...h.valid,[key]:val}));await h.c.runAnalysis('cloud_auto');const report=h.renders.at(-1)[0];if(key==='commentForensics'){assert.ok(Array.isArray(report[key].prepositions));}else assert.ok(report[key].every(x=>x&&typeof x==='object'));});
}
for(const mode of ['cloud_auto','cloud_groq','cloud_free']){
 t(mode+' report provenance distinguishes live, cache and fallback without mutating old report',async()=>{
  const h=fixture();await h.c.runAnalysis(mode);
  const live=h.renders.at(-1)[0], snapshot=JSON.stringify(live);
  assert.equal(live.analysisContext.requestedMode,mode);
  assert.equal(live.analysisContext.usedCloud,true);
  assert.equal(live.analysisContext.engineLabel,h.renders.at(-1)[1]);
  await h.c.runAnalysis(mode);
  const cached=h.renders.at(-1)[0];
  assert.match(cached.analysisContext.engineLabel,/кэш/);
  assert.equal(JSON.stringify(live),snapshot);
  h.get('source-input').value+=' Another sentence.';
  h.provider(()=>{throw new Error('Synthetic failure')});
  await h.c.runAnalysis(mode);
  const failed=h.renders.at(-1)[0];
  assert.equal(failed.analysisContext.requestedMode,mode);
  assert.equal(failed.analysisContext.usedCloud,false);
  assert.match(failed.analysisContext.engineLabel,/резерв/);
  assert.equal(failed.analysisContext.piiMaskedCount,0);
 });
}
for(const mode of ['cloud_groq','cloud_free']){
 t(mode+' insufficient credits is labeled as local fallback',async()=>{
  const h=fixture();h.c.currentProfile.credits=0;
  await h.c.runAnalysis(mode);
  assert.equal(h.calls.length,0);
  const {analysisContext}=h.renders.at(-1)[0];
  assert.equal(analysisContext.requestedMode,mode);
  assert.equal(analysisContext.usedCloud,false);
  assert.match(analysisContext.engineLabel,/резерв/);
 });
}
t('Lite provenance identifies local analysis',async()=>{
 const h=fixture();await h.c.runAnalysis('local');
 const {analysisContext}=h.renders.at(-1)[0];
 assert.equal(analysisContext.requestedMode,'local');
 assert.equal(analysisContext.usedCloud,false);
 assert.equal(analysisContext.engineLabel,h.renders.at(-1)[1]);
});
