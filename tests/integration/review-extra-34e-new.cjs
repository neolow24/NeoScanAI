const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=process.argv[2]||path.resolve(__dirname,'../..');
const read=name=>fs.readFileSync(path.join(root,'assets/js',name+'.js'),'utf8');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const session=(id,sid='1')=>({user:{id,email:id+'@example.invalid'},access_token:'a.'+Buffer.from(JSON.stringify({session_id:sid})).toString('base64url')+'.sig'});
const tick=()=>new Promise(r=>setImmediate(r));
function harness(initial=session('A')){
 const nodes=new Map(),handlers=[],requests=[],rpcCalls=[],toasts=[],writes=[],inserts=[],downloads=[],readers=[];
 const node=()=>{const classes=new Set(['hidden']);const n={value:'',textContent:'',innerHTML:'',disabled:false,dataset:{},style:{},children:[],elements:{code:{value:'SYNTHETIC'}},open:false,reset(){n.elements.code.value=''},focus(){},setAttribute(){},removeAttribute(){},addEventListener(){},showModal(){n.open=true},close(){n.open=false},replaceChildren(...c){n.children=c;n.textContent=''},append(...c){n.children.push(...c)},querySelector(){return n.button??=node()},classList:{add(...v){v.forEach(x=>classes.add(x))},remove(...v){v.forEach(x=>classes.delete(x))},contains:v=>classes.has(v),toggle(v,b){b?classes.add(v):classes.delete(v)}}};return n;};
 const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 let current=initial,sessionOverride=null,fetchOverride=null,rpcOverride=null,queryOverride=null,upsertOverride=null,forgotOverride=null,loginOverride=null,registerOverride=null;
 const sb={auth:{onAuthStateChange(fn){handlers.push(fn)},signOut:async()=>({error:new Error('synthetic logout failure')}),signInWithPassword:()=>loginOverride||Promise.resolve({error:null}),signUp:()=>registerOverride||Promise.resolve({error:null}),resetPasswordForEmail:()=>forgotOverride||Promise.resolve({error:null}),getSession:()=>sessionOverride||Promise.resolve({data:{session:current}})},rpc(name,...args){rpcCalls.push(name);return rpcOverride?rpcOverride(name,...args):Promise.resolve({data:[]});},from(table){
  const q={table,op:'select',filters:{},select(){return q},delete(){q.op='delete';return q},eq(k,v){q.filters[k]=v;return q},is(){return q},in(k,v){q.ids=v;return q},order(){return q},limit(){return q},maybeSingle(){return q},insert(rows){inserts.push(rows);return Promise.resolve(upsertOverride?.(rows)??{error:null})},upsert(rows){writes.push(rows);return Promise.resolve(upsertOverride?.(rows)??{error:null})},then(res,rej){return Promise.resolve(queryOverride?.(q)??{data:table==='user_profiles'?{credits:10,role:'Студент'}:[]}).then(res,rej)}};return q;
 }};
 const ctx=vm.createContext({URL,URLSearchParams,atob,btoa,TextEncoder,TextDecoder,Blob,File,performance,console,AbortController,setInterval:()=>123,clearTimeout(){},clearInterval(){},localStorage:{getItem(){return null}},document:{getElementById:get,createElement:node,addEventListener(){},querySelectorAll(){return []}},window:{location:{hash:'',search:'',href:'https://example.invalid/',pathname:'/',protocol:'https:',origin:'https://example.invalid'},supabase:{createClient:()=>sb},addEventListener(){}},history:{replaceState(){}},setTimeout(){},lucide:{createIcons(){}},escapeHtml:s=>String(s??''),formatBytes:()=>'',confirm:()=>true,showToast:s=>toasts.push(s),FileReader:class{readAsText(){readers.push(this)}},fetch:async(url,opts)=>{requests.push({url:String(url),...opts});return fetchOverride?fetchOverride():{ok:true,text:async()=>JSON.stringify({aiProbability:1})}}});
 const run=code=>vm.runInContext(code,ctx);
 for(const f of ['presets','editor','analysis-core','analysis','ocr','sharing','supabase-client','account','admin','promos','assignment-files','classroom'])run(read(f));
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
function sql(mode,uid,extra={}){const p=spawnSync('python',[path.join(__dirname,'review-34e-pg-bridge.py')],{input:JSON.stringify({mode,uid,...extra}),encoding:'utf8'});if(p.status!==0)throw Error(p.stderr);return JSON.parse(p.stdout);}
async function pgsetup(){
 const uid=randomUUID();sql('init',uid);
 const h=harness(session(uid));h.ctx.crypto=webcrypto;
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
test('fence committed but response lost: subsequent save resolves original cutoff and survives clear',async()=>{
 const h=await pgsetup(),old=await save(h,'Old');
 let f;h.dispatch(ops=>{f=ops[0];assert.equal(f.kind,'fence');h.direct(ops);return lost()});
 await h.run('clearAccountLibrary()');assert.equal(h.run('libraryClearOp.cutoff'),undefined);
 const requests=[];h.dispatch(ops=>{requests.push(...ops);return h.direct(ops)});
 const next=await save(h,'New');assert.equal(requests[0].operation_id,f.operation_id);assert.equal(row(h,next).library_generation,2);
 await h.run('clearAccountLibrary()');assert.equal(row(h,old),undefined);assert.ok(row(h,next));
});
test('confirmed fence, clear response lost after commit, new save survives exact replay',async()=>{
 const h=await pgsetup(),old=await save(h,'Old');let clear;
 h.dispatch(ops=>{const result=h.direct(ops);if(ops[0].kind==='clear'){clear=ops[0];return lost()}return result});
 await h.run('clearAccountLibrary()');assert.equal(row(h,old),undefined);
 const requests=[];h.dispatch(ops=>{requests.push(...ops);return h.direct(ops)});
 const next=await save(h,'New');await h.run('clearAccountLibrary()');assert.equal(requests.at(-1).operation_id,clear.operation_id);assert.ok(row(h,next));assert.equal(h.run('libraryClearOp'),null);
});
test('late A fence response after account switch must neither clear nor alter generation of B',async()=>{
 const h=await pgsetup(),aid=await save(h,'A');const d=deferred();
 h.dispatch(ops=>{assert.equal(ops[0].kind,'fence');d.result=h.direct(ops);return d.promise});
 const p=h.run('clearAccountLibrary()');await tick();assert.equal(d.result.data[0].generation,2);
 const b=randomUUID();sql('init',b);
 h.emit('SIGNED_IN',session(b));
 h.rpcOverride((name,arg)=>name==='library_mutate_v1'?Promise.resolve(sql('rpc',b,{target:arg.p_user_id,ops:arg.p_operations})):Promise.resolve({data:[]}));
 h.queryOverride(q=>q.table==='user_documents'?sql('select',b):{data:{credits:50,role:'Студент'}});
 await h.run('syncLibraryFromCloud()');assert.equal(h.run('libraryGeneration'),1);
 const bid=await save(h,'B distinct');
 d.resolve(d.result);await p;assert.equal(h.run('libraryGeneration'),1);assert.equal(h.run('libraryClearOp'),null);assert.ok(row(h,aid));assert.equal(sql('select',b).data[0].id,bid);
});
test('generation refresh after a different tab fence must allow a newly initiated save',async()=>{
 const h=await pgsetup();assert.equal(h.run('libraryGeneration'),1);remoteFence(h);
 // This is a new user intent after an explicit cloud synchronization, not a retry.
 await h.run('syncLibraryFromCloud()');const id=await save(h,'New document following explicit refresh');
 assert.ok(row(h,id),'known current server generation not fetched during refresh, so fresh save failed');
 assert.equal(h.run('libraryDrafts.size'),0);
});
test('fresh JSON import after another tab fence and cloud refresh must not fail on stale cached generation',async()=>{
 const h=await pgsetup();remoteFence(h);await h.run('syncLibraryFromCloud()');
 await jsonImport(h,[item('fresh-json')])();assert.ok(row(h,'fresh-json'),'fresh JSON import conflicted on stale generation after refresh');
});
test('old delayed create cannot revive a discarded local draft after ID collision and replacement deletion',async()=>{
 const h=await pgsetup();let old;
 h.dispatch(ops=>{old=ops[0];return lost()});const id=await save(h,'Discard this draft');assert.equal(old.kind,'create');
 const replacement={kind:'create',operation_id:randomUUID(),id,incarnation:randomUUID(),generation:1,payload:{name:'replacement.txt',ext:'txt',content:'Replacement'}};
 assert.equal(h.direct([replacement]).data[0].status,'ok');
 h.dispatch(h.direct);await h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');
 assert.equal(h.run('libraryDrafts.size'),0);assert.ok(row(h,id));
 const r=row(h,id);assert.equal(h.direct([h.ops('delete',r,{expected_revision:r.revision})]).data[0].status,'deleted');
 h.direct([old]);assert.equal(row(h,id),undefined,'discarded pending create resurrected following collision');
});
test('stale create from another session cannot commit after fence even before clear',async()=>{
 const h=await pgsetup();let old;
 h.dispatch(ops=>{old=ops[0];return lost()});const id=await save(h,'Old intent');
 remoteFence(h);assert.equal(h.direct([old]).data[0].status,'conflict');assert.equal(row(h,id),undefined);
});
test('account B cannot replay A fence by referencing its operation ID',async()=>{
 const h=await pgsetup();const {f}=remoteFence(h);const b=randomUUID();sql('init',b);
 const r=sql('rpc',b,{target:b,ops:[{kind:'clear',operation_id:randomUUID(),fence_id:f.operation_id,include_teacher:false}]});assert.equal(r.data[0].status,'conflict');
});

test('lost fence response after commit can be replayed before new save',async()=>{const h=await pgsetup(),old=await save(h,'Old');h.dispatch(ops=>{h.direct(ops);return lost()});await h.run('clearAccountLibrary()');h.dispatch(h.direct);const newer=await save(h,'New');await h.run('clearAccountLibrary()');assert.equal(row(h,old),undefined);assert.equal(row(h,newer).content,'New')});
test('lost clear response after commit keeps subsequent new save on retry',async()=>{const h=await pgsetup(),old=await save(h,'Old');h.dispatch(ops=>{const r=h.direct(ops);return ops[0].kind==='clear'?lost():r});await h.run('clearAccountLibrary()');assert.equal(row(h,old),undefined);h.dispatch(h.direct);const newer=await save(h,'New');await h.run('clearAccountLibrary()');assert.ok(row(h,newer));assert.equal(h.run('state.library.length'),1)});
test('new save remains retryable while pending fence unreachable',async()=>{const h=await pgsetup();await save(h,'Old');h.dispatch(lost);await h.run('clearAccountLibrary()');const newer=await save(h,'New offline');assert.equal(row(h,newer),undefined);assert.equal(h.run('libraryDrafts.get(state.currentDocId).status'),'failed');h.dispatch(h.direct);await h.run('retryLibrarySave({stopPropagation(){}},state.currentDocId)');await h.run('clearAccountLibrary()');assert.equal(row(h,newer).content,'New offline')});
test('lost import repeat with different content recovers original without overwrite',async()=>{const h=await pgsetup();h.dispatch(ops=>{h.direct(ops);return lost()});await jsonImport(h,[item('imported')])();h.dispatch(h.direct);await jsonImport(h,[{...item('imported'),content:'different content'}])();assert.equal(row(h,'imported').content,'synthetic imported');assert.equal(h.run('state.library[0].content'),'synthetic imported')});
test('import reconciliation finds existing record beyond display window',async()=>{const h=await pgsetup();h.dispatch(ops=>{h.direct(ops);return lost()});await jsonImport(h,[item('old-import')])();h.dispatch(h.direct);const ops=Array.from({length:25},(_,i)=>h.ops('create',{id:'new-'+i,incarnation:randomUUID()},{payload:{name:'new.txt',ext:'txt',content:'new'}}));assert.equal(h.direct(ops).data.length,25);await h.run('syncLibraryFromCloud()');assert.equal(h.run('state.library.some(x=>x.id==="old-import")'),false);await jsonImport(h,[item('old-import')])();assert.equal(h.run('state.library.some(x=>x.id==="old-import")'),true)});

test('lost cancellation then replacement refresh preserves exact retry',async()=>{
 const h=await pgsetup();let old;h.dispatch(ops=>{old=ops[0];return lost()});const id=await save(h,'Discard me');
 const replacement=h.ops('create',{id,incarnation:randomUUID()},{payload:{name:'replacement.txt',ext:'txt',content:'Replacement'}});
 assert.equal(h.direct([replacement]).data[0].status,'ok');
 let cancel;h.dispatch(ops=>{cancel=ops[0];return lost()});await h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');
 h.dispatch(h.direct);await h.run('syncLibraryFromCloud()');assert.equal(h.run('libraryDrafts.size'),1);assert.equal(h.run('libraryDeleteOps.size'),1);
 const replay=[];h.dispatch(ops=>{replay.push(...ops);return h.direct(ops)});await h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');
 assert.equal(replay[0].operation_id,cancel.operation_id);assert.equal(h.run('libraryDrafts.size'),0);assert.equal(row(h,id).incarnation,replacement.incarnation);
 h.direct([h.ops('delete',row(h,id),{expected_revision:1})]);assert.equal(h.direct([old]).data[0].status,'conflict');
});
test('generation refresh with nonempty library does not rebase pending create',async()=>{
 const h=await pgsetup();await save(h,'Existing');let old;h.dispatch(ops=>{old=ops[0];return lost()});await save(h,'Pending old');remoteFence(h);
 h.dispatch(h.direct);await h.run('syncLibraryFromCloud()');assert.equal(h.run('libraryGeneration'),2);const requests=[];
 h.dispatch(ops=>{requests.push(...ops);return h.direct(ops)});await h.run('retryLibrarySave({stopPropagation(){}},state.currentDocId)');
 assert.equal(requests[0].operation_id,old.operation_id);assert.equal(requests[0].generation,1);
});
test('late generation probe cannot roll back cached generation',async()=>{
 const h=await pgsetup(),d=deferred();h.dispatch(ops=>{d.result=h.direct(ops);return d.promise});const p=h.run('syncLibraryFromCloud()');await tick();
 assert.equal(d.result.data[0].generation,1);remoteFence(h);h.dispatch(h.direct);await h.run('syncLibraryFromCloud()');assert.equal(h.run('libraryGeneration'),2);
 d.resolve(d.result);await p;assert.equal(h.run('libraryGeneration'),2);
});
