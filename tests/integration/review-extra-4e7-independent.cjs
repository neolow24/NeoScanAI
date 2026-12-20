const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=process.argv[2]||path.resolve(__dirname,'../..');
const read=name=>fs.readFileSync(path.join(root,'assets/js',name+'.js'),'utf8');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const session=(id,sid='1')=>({user:{id,email:id+'@example.invalid'},access_token:'a.'+Buffer.from(JSON.stringify({session_id:sid})).toString('base64url')+'.sig'});
const tick=()=>new Promise(r=>setImmediate(r));
function harness(initial=session('A'),sourceRoot=root){
 const nodes=new Map(),handlers=[],requests=[],rpcCalls=[],toasts=[],writes=[],inserts=[],downloads=[],readers=[];
 const node=()=>{const classes=new Set(['hidden']);const n={value:'',textContent:'',innerHTML:'',disabled:false,dataset:{},style:{},children:[],elements:{code:{value:'SYNTHETIC'}},open:false,reset(){n.elements.code.value=''},focus(){},setAttribute(){},removeAttribute(){},addEventListener(){},showModal(){n.open=true},close(){n.open=false},replaceChildren(...c){n.children=c;n.textContent=''},append(...c){n.children.push(...c)},querySelector(){return n.button??=node()},classList:{add(...v){v.forEach(x=>classes.add(x))},remove(...v){v.forEach(x=>classes.delete(x))},contains:v=>classes.has(v),toggle(v,b){b?classes.add(v):classes.delete(v)}}};return n;};
 const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 let current=initial,sessionOverride=null,fetchOverride=null,rpcOverride=null,queryOverride=null,upsertOverride=null,forgotOverride=null,loginOverride=null,registerOverride=null;
 const sb={auth:{onAuthStateChange(fn){handlers.push(fn)},signOut:async()=>({error:new Error('synthetic logout failure')}),signInWithPassword:()=>loginOverride||Promise.resolve({error:null}),signUp:()=>registerOverride||Promise.resolve({error:null}),resetPasswordForEmail:()=>forgotOverride||Promise.resolve({error:null}),getSession:()=>sessionOverride||Promise.resolve({data:{session:current}})},rpc(name,...args){rpcCalls.push(name);return rpcOverride?rpcOverride(name,...args):Promise.resolve({data:[]});},from(table){
  const q={table,op:'select',filters:{},select(){return q},delete(){q.op='delete';return q},eq(k,v){q.filters[k]=v;return q},is(){return q},in(k,v){q.ids=v;return q},order(){return q},limit(){return q},maybeSingle(){return q},insert(rows){inserts.push(rows);return Promise.resolve(upsertOverride?.(rows)??{error:null})},upsert(rows){writes.push(rows);return Promise.resolve(upsertOverride?.(rows)??{error:null})},then(res,rej){return Promise.resolve(queryOverride?.(q)??{data:table==='user_profiles'?{credits:10,role:'Студент'}:[]}).then(res,rej)}};return q;
 }};
 const ctx=vm.createContext({URL,URLSearchParams,atob,btoa,TextEncoder,TextDecoder,Blob,File,performance,console,AbortController,setInterval:()=>123,clearTimeout(){},clearInterval(){},localStorage:{getItem(){return null}},document:{getElementById:get,createElement:node,addEventListener(){},querySelectorAll(){return []}},window:{location:{hash:'',search:'',href:'https://example.invalid/',pathname:'/',protocol:'https:',origin:'https://example.invalid'},supabase:{createClient:()=>sb},addEventListener(){}},history:{replaceState(){}},setTimeout(){},lucide:{createIcons(){}},escapeHtml:s=>String(s??''),formatBytes:()=>'',confirm:()=>true,showToast:s=>toasts.push(s),FileReader:class{readAsText(){readers.push(this)}},fetch:async(url,opts)=>{requests.push({url:String(url),...opts});return fetchOverride?fetchOverride():{ok:true,text:async()=>JSON.stringify({aiProbability:1})}}});
 const run=code=>vm.runInContext(code,ctx);
 for(const f of ['presets','editor','analysis-core','analysis','ocr','sharing','supabase-client','account','admin','promos','assignment-files','classroom'])run(fs.readFileSync(fs.existsSync(path.join(sourceRoot,'assets/js',f+'.js'))?path.join(sourceRoot,'assets/js',f+'.js'):path.join(root,'assets/js',f+'.js'),'utf8'));
 ctx.downloads=downloads;
 run("renderLibrary=()=>{};renderResults=()=>{};switchInputTab=()=>{};compressImageToDataUrl=async()=> 'data:image/png;base64,AA';downloadExcelFallbackCsv=(rows)=>downloads.push(rows);");
 const emit=(event,s)=>{current=s;handlers.forEach(fn=>fn(event,s))};
 const profile=(admin=false,owner=false,role='Студент',credits=10)=>{ctx.profile={is_admin:admin,is_super_admin:owner,role,credits};run('applyAccountProfile(profile)')};
 const fill=()=>{get('recovery-new-pass').value=get('recovery-confirm-pass').value='test-pass-123'};
 const submit=()=>run('handleRecoveryPasswordSubmit({preventDefault(){}})');
 return {ctx,run,get,emit,profile,fill,submit,requests,rpcCalls,toasts,writes,inserts,downloads,readers,init:()=>run('initAuth()'),sessionOverride:v=>sessionOverride=v,fetchOverride:v=>fetchOverride=v,rpcOverride:v=>rpcOverride=v,queryOverride:v=>queryOverride=v,upsertOverride:v=>upsertOverride=v,forgotOverride:v=>forgotOverride=v,loginOverride:v=>loginOverride=v,registerOverride:v=>registerOverride=v};
}
async function setup(){const h=harness();await h.init();return h}
function timers(h){const pending=[];h.ctx.setTimeout=(fn,ms)=>{pending.push({fn,ms});return pending.length};return pending}
function jsonImport(h,items){h.ctx.ev={target:{files:[new Blob(['synthetic'])],value:'x'}};h.run('importLibraryJson(ev)');const r=h.readers.at(-1);return ()=>r.onload({target:{result:JSON.stringify(items)}})}
const item=(id,derived=false)=>({id,name:id+'.txt',ext:'txt',content:'synthetic '+id,teacherDerived:derived});
const {randomUUID,webcrypto}=require('node:crypto'),{spawnSync}=require('node:child_process');
function sql(mode,uid,extra={}){const p=spawnSync('python',[path.join(__dirname,'review-4e7-independent-bridge.py')],{input:JSON.stringify({mode,uid,...extra}),encoding:'utf8'});if(p.status!==0)throw Error(p.stderr);return JSON.parse(p.stdout);}
async function pgsetup(sourceRoot=root){
 const uid=randomUUID();sql('init',uid);
 const h=harness(session(uid),sourceRoot);h.ctx.crypto=webcrypto;
 const direct=ops=>sql('rpc',uid,{target:uid,ops});
 const list=()=>sql('select',uid).data;
 let dispatch=(ops)=>direct(ops);
 h.rpcOverride((name,arg)=>name==='library_mutate_v1'?Promise.resolve(dispatch(arg.p_operations)):Promise.resolve({data:[]}));
 h.queryOverride(q=>q.table==='user_documents'?sql('select',uid,{ids:q.ids}):{data:{credits:50,role:'Студент'}});
 await h.init();return Object.assign(h,{uid,list,direct,dispatch:fn=>dispatch=fn,ops:(kind,row,extra={})=>({kind,operation_id:randomUUID(),id:row.id,incarnation:row.incarnation,...(kind==='create'?{generation:h.run('libraryGeneration')}:{}),...extra})});
}
const lost=()=>({error:{message:'synthetic transport failure'}});
async function save(h,text='Synthetic original document for analysis'){h.get('source-input').value=text;await h.run('saveCurrentToLibrary()');return h.run('state.currentDocId')}
async function analyze(h){const ts=timers(h);const p=h.run("runAnalysis('local')");ts.find(x=>x.ms===220).fn();await p;await tick()}
const row=(h,id)=>h.list().find(r=>r.id===id);
function replace(h,r){assert.equal(h.direct([h.ops('delete',r,{expected_revision:r.revision})]).data[0].status,'deleted');return h.direct([h.ops('create',{id:r.id,incarnation:randomUUID()},{generation:1,payload:{name:'replacement.txt',ext:'txt',content:'Independent remote replacement'}})]).data[0].row}
function remoteFence(h){const f={kind:'fence',operation_id:randomUUID(),include_teacher:false};const r=h.direct([f]).data[0];assert.equal(r.status,'fenced');return {f,r,clear:{kind:'clear',operation_id:randomUUID(),include_teacher:false,fence_id:f.operation_id}}}
test('lost cancellation AFTER commit, read replacement, then replay original cancellation',async()=>{
 const h=await pgsetup();let old;h.dispatch(ops=>{old=ops[0];return lost()});const id=await save(h,'Cancelled draft');
 const replacement=h.ops('create',{id,incarnation:randomUUID()},{payload:{name:'replacement.txt',ext:'txt',content:'Replacement'}});
 assert.equal(h.direct([replacement]).data[0].status,'ok');let cancel;
 h.dispatch(ops=>{cancel=ops[0];const r=h.direct(ops);assert.equal(r.data[0].cancellation_confirmed,true);return lost()});
 await h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');
 h.dispatch(h.direct);await h.run('syncLibraryFromCloud()');assert.equal(h.run('libraryDrafts.size'),1);
 const req=[];h.dispatch(ops=>{req.push(...ops);return h.direct(ops)});
 await h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');
 assert.equal(req[0].operation_id,cancel.operation_id);assert.equal(h.run('libraryDrafts.size'),0);assert.equal(row(h,id).incarnation,replacement.incarnation);
 h.direct([h.ops('delete',row(h,id),{expected_revision:1})]);assert.equal(h.direct([old]).data[0].status,'conflict');assert.equal(row(h,id),undefined);
});
test('late cancellation A after switching to B never mutates B state',async()=>{
 const h=await pgsetup();let pending;h.dispatch(ops=>{pending=ops[0];return lost()});const id=await save(h,'A draft');
 const d=deferred();h.dispatch(ops=>{d.result=h.direct(ops);return d.promise});
 const p=h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');await tick();assert.equal(d.result.data[0].cancellation_confirmed,true);
 const b=randomUUID();sql('init',b);h.emit('SIGNED_IN',session(b));
 h.rpcOverride((name,arg)=>name==='library_mutate_v1'?Promise.resolve(sql('rpc',b,{target:arg.p_user_id,ops:arg.p_operations})):Promise.resolve({data:[]}));
 h.queryOverride(q=>q.table==='user_documents'?sql('select',b,{ids:q.ids}):{data:{credits:50,role:'Студент'}});
 await h.run('syncLibraryFromCloud()');const bid=await save(h,'B document');
 d.resolve(d.result);await p;assert.equal(h.run('currentUser.id'),b);assert.equal(h.run('state.library[0].id'),bid);assert.equal(h.run('libraryDeleteOps.size'),0);
 assert.equal(h.direct([pending]).data[0].status,'conflict');assert.equal(row(h,id),undefined);
});
test('unconfirmed cancellation on live incarnation elsewhere retains draft rather than falsely confirming',async()=>{
 const h=await pgsetup();let old;h.dispatch(ops=>{old=ops[0];return lost()});const id=await save(h,'Local draft');
 const other={...old,id:'other',operation_id:randomUUID()};
 assert.equal(h.direct([other]).data[0].status,'ok');h.dispatch(h.direct);
 await h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');
 assert.equal(h.run('libraryDrafts.size'),1);assert.equal(h.run('libraryDrafts.get(state.currentDocId).status'),'failed');assert.ok(row(h,'other'));
});
test('actual previous generation-era client still performs create/update/delete',async()=>{
 const h=await pgsetup(path.join(__dirname,'fixtures/34eb410'));const id=await save(h,'Older client content');
 assert.ok(row(h,id));h.get('source-input').value='Older client edited content';h.run('handleEditorInput(true)');await analyze(h);
 assert.equal(row(h,id).content,'Older client edited content');await h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');assert.equal(row(h,id),undefined);
});
test('actual previous generation-era client can discard collision without resurrecting original request',async()=>{
 const h=await pgsetup(path.join(__dirname,'fixtures/34eb410'));let old;h.dispatch(ops=>{old=ops[0];return lost()});const id=await save(h,'Old client discarded draft');
 h.direct([h.ops('create',{id,incarnation:randomUUID()},{payload:{name:'replacement.txt',ext:'txt',content:'Replacement'}})]);h.dispatch(h.direct);
 await h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');assert.equal(h.run('libraryDrafts.size'),0);
 const r=row(h,id);h.direct([h.ops('delete',r,{expected_revision:1})]);assert.equal(h.direct([old]).data[0].status,'conflict');assert.equal(row(h,id),undefined);
});
test('actual pre-generation client cannot create blindly, retains local draft',async()=>{
 const h=await pgsetup(path.join(__dirname,'fixtures/afa1167'));const id=await save(h,'Old pre-generation draft');
 assert.equal(h.list().length,0);assert.equal(h.run('libraryDrafts.size'),1);assert.equal(h.run('libraryDrafts.values().next().value.status'),'failed');
});
test('late generation response from A does not contaminate B after switch',async()=>{
 const h=await pgsetup();remoteFence(h);const d=deferred();
 h.dispatch(ops=>{d.result=h.direct(ops);return d.promise});const p=h.run('syncLibraryFromCloud()');await tick();assert.equal(d.result.data[0].generation,2);
 const b=randomUUID();sql('init',b);h.emit('SIGNED_IN',session(b));
 h.rpcOverride((name,arg)=>name==='library_mutate_v1'?Promise.resolve(sql('rpc',b,{target:arg.p_user_id,ops:arg.p_operations})):Promise.resolve({data:[]}));
 h.queryOverride(q=>q.table==='user_documents'?sql('select',b,{ids:q.ids}):{data:{credits:50,role:'Студент'}});
 await h.run('syncLibraryFromCloud()');const bid=await save(h,'B document');d.resolve(d.result);await p;
 assert.equal(h.run('libraryGeneration'),1);assert.equal(h.run('currentUser.id'),b);assert.equal(sql('select',b).data[0].id,bid);
});
