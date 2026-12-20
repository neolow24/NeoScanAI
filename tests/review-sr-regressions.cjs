const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=process.argv[2]||path.join(__dirname,'..');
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
  const q={table,op:'select',filters:{},select(){return q},delete(){q.op='delete';return q},eq(k,v){q.filters[k]=v;return q},is(){return q},in(){return q},order(){return q},limit(){return q},maybeSingle(){return q},insert(rows){inserts.push(rows);return Promise.resolve(upsertOverride?.(rows)??{error:null})},upsert(rows){writes.push(rows);return Promise.resolve(upsertOverride?.(rows)??{error:null})},then(res,rej){return Promise.resolve(queryOverride?.(q)??{data:table==='user_profiles'?{credits:10,role:'Студент'}:[]}).then(res,rej)}};return q;
 }};
 const ctx=vm.createContext({URL,URLSearchParams,atob,btoa,TextEncoder,TextDecoder,Blob,File,performance,console,AbortController,setInterval:()=>123,clearTimeout(){},clearInterval(){},localStorage:{getItem(){return null}},document:{getElementById:get,createElement:node,addEventListener(){},querySelectorAll(){return []}},window:{location:{hash:'',search:'',href:'https://example.invalid/',pathname:'/',protocol:'https:',origin:'https://example.invalid'},supabase:{createClient:()=>sb},addEventListener(){}},history:{replaceState(){}},setTimeout(){},lucide:{createIcons(){}},escapeHtml:s=>String(s??''),formatBytes:()=>'',confirm:()=>true,showToast:s=>toasts.push(s),FileReader:class{readAsText(){readers.push(this)}},fetch:async(url,opts)=>{requests.push({url:String(url),...opts});return fetchOverride?fetchOverride():{ok:true,text:async()=>JSON.stringify({aiProbability:1})}}});
 const libraryFixture=require(require('node:path').join(process.argv[2]||require('node:path').join(__dirname,'..'),'tests/helpers/library-protocol.cjs')).installLibraryProtocol(sb,()=>current?.user?.id);
 ctx.crypto=libraryFixture.webcrypto;ctx.mockLibraryFixtures=libraryFixture.seed;
 const run=code=>vm.runInContext((code.includes('\n')?code:code.replace(/state\.library\s*=\s*(\[[^\]]*\])/g,'state.library=mockLibraryFixtures($1)')),ctx);
 for(const f of ['presets','editor','analysis-core','analysis','ocr','sharing','supabase-client','account','admin','promos','assignment-files','classroom'])run(read(f));
 ctx.downloads=downloads;
 run("renderLibrary=()=>{};renderResults=()=>{};switchInputTab=()=>{};compressImageToDataUrl=async()=> 'data:image/png;base64,AA';downloadExcelFallbackCsv=(rows)=>downloads.push(rows);");
 const emit=(event,s)=>{current=s;handlers.forEach(fn=>fn(event,s))};
 const profile=(admin=false,owner=false,role='Студент',credits=10)=>{ctx.profile={is_admin:admin,is_super_admin:owner,role,credits};run('applyAccountProfile(profile)')};
 const fill=()=>{get('recovery-new-pass').value=get('recovery-confirm-pass').value='test-pass-123'};
 const submit=()=>run('handleRecoveryPasswordSubmit({preventDefault(){}})');
 return {libraryFixture,ctx,run,get,emit,profile,fill,submit,requests,rpcCalls,toasts,writes,inserts,downloads,readers,init:()=>run('initAuth()'),sessionOverride:v=>sessionOverride=v,fetchOverride:v=>fetchOverride=v,rpcOverride:v=>rpcOverride=v,queryOverride:v=>queryOverride=v,upsertOverride:v=>upsertOverride=v,forgotOverride:v=>forgotOverride=v,loginOverride:v=>loginOverride=v,registerOverride:v=>registerOverride=v};
}
async function setup(){const h=harness();await h.init();return h}
function timers(h){const pending=[];h.ctx.setTimeout=(fn,ms)=>{pending.push({fn,ms});return pending.length};return pending}
function jsonImport(h,items){h.ctx.ev={target:{files:[new Blob(['synthetic'])],value:'x'}};h.run('importLibraryJson(ev)');const r=h.readers.at(-1);return ()=>r.onload({target:{result:JSON.stringify(items)}})}
const item=(id,derived=false)=>({id,name:id+'.txt',ext:'txt',content:'synthetic '+id,teacherDerived:derived});
// Simulated server retains authoritative row timestamps and enforces equality filters.
// All IDs and data are synthetic; no network is used.
function database(h){
 const rows=new Map();h.libraryFixture.attach(rows);const incarnations=new Set();let seq=0;
 const key=r=>r.user_id+'|'+r.id;
 const put=r=>{const old=rows.get(key(r));const v={...old,...r,created_at:old?.created_at||r.created_at||'server-'+(++seq)};if(!old&&incarnations.has(v.incarnation)){v.incarnation=require('node:crypto').randomUUID();v.revision=1;}incarnations.add(v.incarnation);rows.set(key(v),v);return v};
 const match=(r,f)=>Object.entries(f).every(([k,v])=>r[k]===v);
 const query=q=>{if(q.table!=='user_documents')return {data:{role:'Студент',credits:10}};
  if(q.op==='delete'){for(const [k,r] of rows)if(match(r,q.filters))rows.delete(k);return {error:null}}
  return {data:[...rows.values()].filter(r=>match(r,q.filters)).map(r=>({...r}))}};
 const write=rs=>{rs.forEach(put);return {error:null}};
 h.queryOverride(query);h.upsertOverride(write);
 return {rows,put,query,write,get:id=>rows.get('A|'+id),remove:id=>rows.delete('A|'+id)};
}
async function saved(h,db,text='Synthetic original document for analysis'){h.get('source-input').value=text;await h.run('saveCurrentToLibrary()');return h.run('state.currentDocId')}
async function localAnalyze(h){const ts=timers(h);const p=h.run("runAnalysis('local')");ts.find(x=>x.ms===220).fn();await p;await tick()}
test('ordinary successful save followed by unchanged authoritative refresh retains current document association',async()=>{
 const h=await setup(),db=database(h),id=await saved(h,db);
 await h.run('syncLibraryFromCloud()');assert.equal(h.run('state.currentDocId'),id,'unchanged server row detached active document');
});
test('ordinary successful save followed by unchanged refresh must not discard in-flight analysis',async()=>{
 const h=await setup(),db=database(h),id=await saved(h,db),ts=timers(h);
 const p=h.run("runAnalysis('local')");await h.run('syncLibraryFromCloud()');ts.find(x=>x.ms===220).fn();await p;await tick();
 assert.ok(h.run('state.lastReport'),'report cancelled by unchanged refresh');
 assert.equal(typeof db.get(id).last_score,'number');
});
test('failed writeback of changed confirmed document keeps retryable latest revision',async()=>{
 const h=await setup(),db=database(h),id=await saved(h,db);
 h.get('source-input').value='New edited confirmed document for analysis';h.run('handleEditorInput(true)');
 h.upsertOverride(()=>({error:{message:'offline before write'}}));await localAnalyze(h);
 assert.equal(db.get(id).content,'Synthetic original document for analysis');
 assert.equal(h.run("libraryDrafts.get(state.currentDocId)?.item.content"),'New edited confirmed document for analysis','failed update has no retryable draft');
});
test('retry after ambiguous save cannot overwrite remote replacement unseen by first tab',async()=>{
 const h=await setup(),db=database(h);
 h.upsertOverride(rs=>{db.write(rs);return {error:{message:'response lost after commit'}}});
 const id=await saved(h,db,'Original local draft');const old=db.get(id);
 db.remove(id);db.put({...old,created_at:'replacement-2',content:'Independent replacement from other tab'});
 h.get('source-input').value='New local draft edits';h.run('handleEditorInput(true)');
 h.upsertOverride(db.write);await h.run('retryLibrarySave({stopPropagation(){}},state.currentDocId)');
 assert.equal(db.get(id).content,'Independent replacement from other tab','retry overwrote unrelated replacement');
});
test('deleting ambiguous draft cannot delete remote replacement unseen by first tab',async()=>{
 const h=await setup(),db=database(h);
 h.upsertOverride(rs=>{db.write(rs);return {error:{message:'response lost after commit'}}});
 const id=await saved(h,db,'Original local draft');const old=db.get(id);
 db.remove(id);db.put({...old,created_at:'replacement-2',content:'Independent replacement from other tab'});
 await h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');
 assert.equal(db.get(id)?.content,'Independent replacement from other tab','delete removed unrelated replacement');
});
test('completed analysis must not recreate a confirmed document deleted in another tab',async()=>{
 const h=await setup(),db=database(h),id=await saved(h,db),ts=timers(h);
 const p=h.run("runAnalysis('local')");db.remove(id);ts.find(x=>x.ms===220).fn();await p;await tick();
 assert.equal(db.get(id),undefined,'analysis writeback resurrected remotely deleted document');
});
test('unchanged authoritative refresh retains association after ambiguous commit is reconciled',async()=>{
 const h=await setup(),db=database(h);
 h.upsertOverride(rs=>{db.write(rs);return {error:{message:'lost response'}}});
 const id=await saved(h,db);await h.run('syncLibraryFromCloud()');
 assert.equal(h.run('libraryDrafts.size'),0);assert.equal(h.run('state.currentDocId'),id);
 await h.run('syncLibraryFromCloud()');assert.equal(h.run('state.currentDocId'),id);
});
test('ambiguous save followed by edits and refresh preserves both confirmed and local content',async()=>{
 const h=await setup(),db=database(h);
 h.upsertOverride(rs=>{db.write(rs);return {error:{message:'lost response'}}});
 const id=await saved(h,db);h.get('source-input').value='New local edited revision';h.run('handleEditorInput(true)');
 await h.run('syncLibraryFromCloud()');
 assert.equal(h.run('state.currentDocId'),id);assert.equal(h.run('state.library[0].content'),'Synthetic original document for analysis');
 assert.equal(h.run('libraryDrafts.get(state.currentDocId).item.content'),'New local edited revision');
 h.upsertOverride(db.write);await h.run('retryLibrarySave({stopPropagation(){}},state.currentDocId)');
 assert.equal(db.get(id).content,'New local edited revision');assert.equal(h.run('libraryDrafts.size'),0);
});
test('remote replacement observed in sync is protected from local draft retry',async()=>{
 const h=await setup(),db=database(h);
 h.upsertOverride(rs=>{db.write(rs);return {error:{message:'lost response'}}});
 const id=await saved(h,db);const old=db.get(id);db.remove(id);db.put({...old,created_at:'replacement-2',content:'Different remote record'});
 await h.run('syncLibraryFromCloud()');const copy=h.run('state.currentDocId');assert.notEqual(copy,id);
 h.upsertOverride(db.write);await h.run('retryLibrarySave({stopPropagation(){}},state.currentDocId)');
 assert.equal(db.get(id).content,'Different remote record');assert.equal(db.get(copy).content,'Synthetic original document for analysis');
});
test('ambiguous draft whose deletion committed despite response loss can be deleted again safely',async()=>{
 const h=await setup(),db=database(h);
 h.upsertOverride(rs=>{db.write(rs);return {error:{message:'lost save response'}}});
 const id=await saved(h,db);let first=true;h.queryOverride(q=>{const result=db.query(q);if(q.op==='delete'&&first){first=false;return {error:{message:'lost delete response'}}}return result});
 await h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');assert.equal(db.get(id),undefined);assert.equal(h.run('libraryDrafts.size'),1);
 await h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');assert.equal(h.run('libraryDrafts.size'),0);assert.equal(db.get(id),undefined);
});
test('in-flight analysis cannot resurrect a document after same-tab delete commits but response is lost',async()=>{
 const h=await setup(),db=database(h),id=await saved(h,db),ts=timers(h),del=deferred();
 const analysis=h.run("runAnalysis('local')");
 h.queryOverride(q=>{const result=db.query(q);return q.op==='delete'?del.promise:result});
 const deletion=h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');await tick();
 assert.equal(db.get(id),undefined);
 ts.find(x=>x.ms===220).fn();await analysis;await tick();
 del.resolve({error:{message:'response lost after delete commit'}});await deletion;await tick();
 assert.equal(db.get(id),undefined,'queued analysis writeback resurrected deleted record despite delete intent');
});
test('confirmed deletion still wins over an analysis running before deletion',async()=>{
 const h=await setup(),db=database(h),id=await saved(h,db),ts=timers(h);
 const p=h.run("runAnalysis('local')");await h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');
 ts.find(x=>x.ms===220).fn();await p;await tick();assert.equal(db.get(id),undefined);
});
test('failed draft retry already dispatched for A cannot publish into B',async()=>{
 const h=await setup(),db=database(h),d=deferred();
 h.upsertOverride(()=>({error:{message:'offline'}}));const id=await saved(h,db);
 h.upsertOverride(rs=>{db.write(rs);return d.promise});
 const retry=h.run('retryLibrarySave({stopPropagation(){}},state.currentDocId)');await tick();
 h.emit('SIGNED_IN',session('B'));d.resolve({error:null});await retry;
 assert.ok(db.get(id));assert.equal(h.run('currentUser.id'),'B');assert.equal(h.run('state.library.length'),0);assert.equal(h.run('libraryDrafts.size'),0);
});
// Additional server-contract scenarios; the SQL rollback test independently verifies the real implementation.
test('retry preserves exact operation id and payload before a new edited update',async()=>{
 const h=await setup(),db=database(h);h.upsertOverride(rs=>{db.write(rs);return {error:{message:'lost response'}}});
 const id=await saved(h,db,'original text for retry');const first=h.libraryFixture.requests.at(-1);
 h.get('source-input').value='newer edited text';h.run('handleEditorInput(true)');h.upsertOverride(db.write);
 await h.run('retryLibrarySave({stopPropagation(){}},state.currentDocId)');
 const ops=h.libraryFixture.requests;assert.deepEqual(ops.at(-2),first);assert.equal(ops.at(-1).kind,'update');assert.equal(ops.at(-1).expected_revision,1);assert.notEqual(ops.at(-1).operation_id,first.operation_id);assert.equal(db.get(id).content,'newer edited text');assert.equal(db.get(id).revision,2);
});
test('confirmed writeback only updates pinned incarnation and revision',async()=>{
 const h=await setup(),db=database(h),id=await saved(h,db);
 const first=db.get(id);await localAnalyze(h);const op=h.libraryFixture.requests.at(-1);
 assert.equal(op.kind,'update');assert.equal(op.incarnation,first.incarnation);assert.equal(op.expected_revision,1);assert.equal(db.get(id).revision,2);
});
test('successful writeback after refresh retains server metadata and active association',async()=>{
 const h=await setup(),db=database(h),id=await saved(h,db);
 await localAnalyze(h);await h.run('syncLibraryFromCloud()');assert.equal(h.run('state.currentDocId'),id);assert.equal(h.run('state.library[0].serverRevision'),2);assert.equal(h.run('state.library[0].incarnation'),db.get(id).incarnation);
});
test('stale writeback of concurrent update preserves server revision and local copy',async()=>{
 const h=await setup(),db=database(h),id=await saved(h,db);
 const ts=timers(h),p=h.run("runAnalysis('local')");db.put({...db.get(id),revision:2,content:'Remote updated text'});ts.find(x=>x.ms===220).fn();await p;await tick();
 assert.equal(db.get(id).content,'Remote updated text');assert.equal(db.get(id).revision,2);
 assert.equal(h.run('libraryDrafts.size'),1);assert.notEqual(h.run('[...libraryDrafts.keys()][0]'),id);
});
test('a pending DELETE blocks analysis and retry writes until result is known',async()=>{
 const h=await setup(),db=database(h),id=await saved(h,db),d=deferred(),ts=timers(h);
 h.queryOverride(q=>q.op==='delete'?d.promise:db.query(q));
 const del=h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');await tick();
 const a=h.run("runAnalysis('local')");ts.find(x=>x.ms===220).fn();await a;await tick();
 d.resolve({error:{message:'lost delete response'}});await del;assert.equal(h.writes.length,1);
});
test('production sources have no direct document-table mutation',()=>{
 const src=['account','editor','sharing'].map(read).join('\n');
 assert.doesNotMatch(src,/from\(['"]user_documents['"]\)\s*\.(?:upsert|insert|update|delete)\(/);
 assert.match(src,/rpc\('library_mutate_v1'/);
});
// PR regressions: generation cutoff, stale delete journals, and import recovery.
test('failed clear retries its original fence and preserves a newer save',async()=>{
 const h=await setup(),db=database(h),old=await saved(h,db);let fail=true;
 h.queryOverride(q=>q.op==='delete'&&fail?{error:{message:'not delivered'}}:db.query(q));
 await h.run('clearAccountLibrary()');const first=h.libraryFixture.requests.at(-1);
 const newer=await saved(h,db,'New document after failed clear');assert.ok(db.get(newer));
 fail=false;await h.run('clearAccountLibrary()');
 assert.deepEqual(h.libraryFixture.requests.at(-1),first);assert.equal(db.get(old),undefined);assert.ok(db.get(newer));
 assert.equal(h.run('state.library[0].id'),newer);
});
test('delete journal belongs to the old incarnation, not a reused document ID',async()=>{
 const h=await setup(),db=database(h),id=await saved(h,db);
 h.queryOverride(q=>{const r=db.query(q);return q.op==='delete'?{error:{message:'lost delete'}}:r});
 await h.run('deleteLibraryItem({stopPropagation(){}},state.currentDocId)');await h.run('syncLibraryFromCloud()');
 h.queryOverride(db.query);await jsonImport(h,[{id,name:'new.txt',ext:'txt',content:'replacement'}])();
 h.run("state.currentDocId=state.library[0].id;state.currentDocName=state.library[0].name");
 h.get('source-input').value='replacement latest';h.run('handleEditorInput(true)');h.upsertOverride(()=>({error:{message:'lost write'}}));await localAnalyze(h);
 h.upsertOverride(db.write);await h.run('retryLibrarySave({stopPropagation(){}},state.currentDocId)');
 assert.equal(db.get(id).content,'replacement latest');
});
test('repeated JSON import reconciles server record after ambiguous committed import',async()=>{
 const h=await setup(),db=database(h);
 h.upsertOverride(rs=>{db.write(rs);return {error:{message:'lost response'}}});await jsonImport(h,[item('imported')])();
 assert.equal(h.run('state.library.length'),0);assert.ok(db.get('imported'));
 h.upsertOverride(db.write);await jsonImport(h,[{...item('imported'),content:'different'}])();
 assert.equal(h.run('state.library[0].content'),'synthetic imported');assert.equal(db.get('imported').content,'synthetic imported');
});
