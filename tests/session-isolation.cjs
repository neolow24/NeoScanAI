// Local-only regression tests, no network or actual Supabase.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const {test} = require('node:test');
const root = require('node:path').join(__dirname, '..');
function harness() {
  const nodes = new Map(), writes = [], toasts = [];
  const node = id => {
    if(!nodes.has(id)) nodes.set(id,{value:'',textContent:'',dataset:{},classList:{add(){},remove(){},toggle(){}},removeAttribute(){}});
    return nodes.get(id);
  };
  const ctx=vm.createContext({console,document:{getElementById:node},window:{addEventListener(){}},
    localStorage:{getItem(){return null}},PROVIDER_PRESETS:{openai:{endpoint:'',model:''}},
    _IS_RECOVERY_URL:false, memoryAnalysisCache:new Map(), URL, setTimeout, clearTimeout,
    lucide:{createIcons(){}},showToast:(...args)=>toasts.push(args),
    sb:{auth:{signOut:async()=>({error:new Error('synthetic failure')})},
      from:()=>({upsert:async rows=>{writes.push(rows);return {error:null}}})},
    formatBytes:()=> '1 B', closeShareModal(){},closeSettingsModal(){},resetCreditPromoEditor(){},
    detectContentType:()=>({isCode:false}), runAnalysis(){}, FileReader:class {
      readAsText(){ctx.reader=this}
    }
  });
  for (const file of ['editor','account','sharing']) vm.runInContext(fs.readFileSync(root+'/assets/js/'+file+'.js','utf8'),ctx);
  vm.runInContext('renderLibrary=()=>{}; handleEditorInput=()=>{}; switchInputTab=()=>{};',ctx);
  const run = code=>vm.runInContext(code,ctx);
  const switchUser=id=>run('currentUser='+JSON.stringify(id?{id,email:id+'@example.invalid'}:null)+'; resetPrivateSession()');
  return {ctx,node,writes,toasts,run,switchUser};
}
test('file read started by A cannot persist under B', async()=>{
  const h=harness();h.switchUser('A');
  let resolve;h.ctx.file={name:'sample.txt',size:1,text:()=>new Promise(r=>resolve=r)};
  const pending=h.run('processFiles([file])');h.switchUser('B');resolve('synthetic A text');await pending;
  assert.equal(h.writes.length,0);assert.equal(h.node('source-input').value,'');
});
test('A → logout → A invalidates old work despite matching UID',async()=>{
  const h=harness();h.switchUser('A');
  let resolve;h.ctx.file={name:'sample.txt',size:1,text:()=>new Promise(r=>resolve=r)};
  const pending=h.run('processFiles([file])');h.switchUser(null);h.switchUser('A');resolve('stale');await pending;
  assert.equal(h.writes.length,0);
});
test('same session upload still works',async()=>{
  const h=harness();h.switchUser('A');h.ctx.file={name:'sample.txt',size:1,text:async()=>'same session'};
  await h.run('processFiles([file])');assert.equal(h.writes.length,1);assert.equal(h.writes[0][0].user_id,'A');
  assert.equal(h.node('source-input').value,'same session');
});
test('failed logout clears editor and report, notifies error',async()=>{
  const h=harness();h.switchUser('A');h.node('source-input').value='private';
  h.run('state.lastReport={private:true}; state.lastAnalyzedText="private"; state.analysisRun={};');
  await h.run('handleLogout()');assert.equal(h.node('source-input').value,'');assert.equal(h.run('state.lastReport'),null);
  assert.equal(h.run('state.analysisRun'),null);assert.equal(h.toasts.at(-1)[1],'warning');
});
test('stale JSON reader cannot import in another account',()=>{
  const h=harness();h.switchUser('A');h.ctx.event={target:{files:[{}],value:'file'}};
  h.run('importLibraryJson(event)');h.switchUser('B');h.ctx.reader.onload({target:{result:'[{"content":"synthetic"}]'}});
  assert.equal(h.writes.length,0);
});
