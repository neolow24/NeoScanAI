const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const root=process.argv[2]||path.join(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,'assets/js',name+'.js'),'utf8');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const session=(id,sid='1')=>({user:{id,email:id+'@example.invalid'},access_token:'a.'+Buffer.from(JSON.stringify({session_id:sid})).toString('base64url')+'.sig'});
const tick=()=>new Promise(r=>setImmediate(r));
function harness(initial=session('A')){
 const nodes=new Map(),handlers=[],requests=[],rpcCalls=[],toasts=[],writes=[],downloads=[],readers=[];
 const node=()=>{const classes=new Set(['hidden']);const n={value:'',textContent:'',innerHTML:'',disabled:false,dataset:{},style:{},children:[],elements:{code:{value:'SYNTHETIC'}},open:false,reset(){n.elements.code.value=''},focus(){},setAttribute(){},removeAttribute(){},addEventListener(){},showModal(){n.open=true},close(){n.open=false},replaceChildren(...c){n.children=c;n.textContent=''},append(...c){n.children.push(...c)},querySelector(){return n.button??=node()},classList:{add(...v){v.forEach(x=>classes.add(x))},remove(...v){v.forEach(x=>classes.delete(x))},contains:v=>classes.has(v),toggle(v,b){b?classes.add(v):classes.delete(v)}}};return n;};
 const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 let current=initial,sessionOverride=null,fetchOverride=null,rpcOverride=null,queryOverride=null,forgotOverride=null;
 const sb={auth:{onAuthStateChange(fn){handlers.push(fn)},resetPasswordForEmail:()=>forgotOverride||Promise.resolve({error:null}),getSession:()=>sessionOverride||Promise.resolve({data:{session:current}})},rpc(name,...args){rpcCalls.push(name);return rpcOverride?rpcOverride(name,...args):Promise.resolve({data:[]});},from(table){
  const q={table,op:'select',filters:{},select(){return q},delete(){q.op='delete';return q},eq(k,v){q.filters[k]=v;return q},is(){return q},in(){return q},order(){return q},limit(){return q},maybeSingle(){return q},insert(rows){return q.upsert(rows)},upsert(rows){writes.push(rows);return Promise.resolve({error:null})},then(res,rej){return Promise.resolve(queryOverride?.(q)??{data:table==='user_profiles'?{credits:10,role:'Студент'}:[]}).then(res,rej)}};return q;
 }};
 const ctx=vm.createContext({URL,URLSearchParams,atob,console,AbortController,clearTimeout(){},clearInterval(){},localStorage:{getItem(){return null}},document:{getElementById:get,createElement:node,addEventListener(){},querySelectorAll(){return []}},window:{location:{hash:'',search:'',href:'https://example.invalid/',pathname:'/',protocol:'https:',origin:'https://example.invalid'},supabase:{createClient:()=>sb},addEventListener(){}},history:{replaceState(){}},setTimeout(){},lucide:{createIcons(){}},escapeHtml:s=>String(s??''),formatBytes:()=>'',confirm:()=>true,showToast:s=>toasts.push(s),FileReader:class{readAsText(){readers.push(this)}},fetch:async(url,opts)=>{requests.push({url:String(url),...opts});return fetchOverride?fetchOverride():{ok:true,text:async()=>JSON.stringify({aiProbability:1})}}});
 const libraryFixture=require(require('node:path').join(process.argv[2]||require('node:path').join(__dirname,'..'),'tests/helpers/library-protocol.cjs')).installLibraryProtocol(sb,()=>current?.user?.id);
 ctx.crypto=libraryFixture.webcrypto;ctx.mockLibraryFixtures=libraryFixture.seed;
 const run=code=>vm.runInContext((code.includes('\n')?code:code.replace(/state\.library\s*=\s*(\[[^\]]*\])/g,'state.library=mockLibraryFixtures($1)')),ctx);
 for(const f of ['presets','editor','analysis-core','analysis','ocr','sharing','supabase-client','account','admin','promos','assignment-files','classroom'])run(read(f));
 ctx.downloads=downloads;
 run("renderLibrary=()=>{};handleEditorInput=()=>{};runAnalysis=()=>{};switchInputTab=()=>{};compressImageToDataUrl=async()=> 'data:image/png;base64,AA';downloadExcelFallbackCsv=(rows)=>downloads.push(rows);");
 const emit=(event,s)=>{current=s;handlers.forEach(fn=>fn(event,s))};
 const profile=(admin=false,owner=false,role='Студент',credits=10)=>{ctx.profile={is_admin:admin,is_super_admin:owner,role,credits};run('applyAccountProfile(profile)')};
 const fill=()=>{get('recovery-new-pass').value=get('recovery-confirm-pass').value='test-pass-123'};
 const submit=()=>run('handleRecoveryPasswordSubmit({preventDefault(){}})');
 return {libraryFixture,ctx,run,get,emit,profile,fill,submit,requests,rpcCalls,toasts,writes,downloads,readers,init:()=>run('initAuth()'),sessionOverride:v=>sessionOverride=v,fetchOverride:v=>fetchOverride=v,rpcOverride:v=>rpcOverride=v,queryOverride:v=>queryOverride=v,forgotOverride:v=>forgotOverride=v};
}
async function setup(){const h=harness();await h.init();return h}
test('recovery after A→B during password dispatch cannot overwrite B UI',async()=>{const h=await setup();h.emit('PASSWORD_RECOVERY',session('A'));h.fill();const d=deferred();h.fetchOverride(()=>d.promise);const p=h.submit();await tick();assert.equal(h.requests.length,1);assert.equal(h.requests[0].headers.Authorization,'Bearer '+session('A').access_token);h.emit('SIGNED_IN',session('B'));d.resolve({ok:true});await p;assert.equal(h.run('currentUser.id'),'B');assert.equal(h.run('recoveryIntent'),null);assert.equal(h.get('recovery-new-pass').value,'')});
test('recovery A session 1 cannot be submitted using A session 2',async()=>{const h=await setup();h.emit('PASSWORD_RECOVERY',session('A'));h.fill();h.sessionOverride(Promise.resolve({data:{session:session('A','2')}}));await h.submit();assert.equal(h.requests.length,0)});
test('admin revoke and regrant protects old response',async()=>{const h=await setup();h.profile(true);const d=deferred();h.rpcOverride(()=>({range:()=>d.promise}));const p=h.run('loadAdminUsers()');h.profile(false);h.profile(true);d.resolve({data:[{email:'old@example.invalid'}]});await p;assert.equal(h.run('adminUsersCache.length'),0)});
test('profile newest requested response wins',async()=>{const h=await setup();const a=deferred(),b=deferred();let i=0;h.queryOverride(()=>++i===1?a.promise:b.promise);const p=h.run('loadUserProfile()');await tick();const q=h.run('loadUserProfile()');await tick();b.resolve({data:{credits:100}});await q;a.resolve({data:{credits:10}});await p;assert.equal(h.run('currentProfile.credits'),100)});
test('editor and report cleared on A→B',async()=>{const h=await setup();h.get('source-input').value='private A';h.run("state.lastReport={aiProbability:7};state.lastAnalyzedText='private A';state.config.apiKey='synthetic';");h.emit('SIGNED_IN',session('B'));assert.deepEqual([h.get('source-input').value,h.run('state.lastAnalyzedText'),h.run('state.lastReport===null'),h.run('state.config.apiKey')],['','',true,''])});
test('file read begun by A never upserts into B',async()=>{const h=await setup();const d=deferred();h.ctx.file={name:'a.txt',size:10,text:()=>d.promise};const p=h.run('processFiles([file])');h.emit('SIGNED_IN',session('B'));d.resolve('private A');await p;assert.equal(h.writes.length,0,JSON.stringify(h.writes))});
test('JSON read begun by A never upserts into B',async()=>{const h=await setup();h.ctx.event={target:{files:[{}],value:'x'}};h.run('importLibraryJson(event)');h.emit('SIGNED_IN',session('B'));h.readers[0].onload({target:{result:JSON.stringify([{id:'a',content:'private A'}])}});assert.equal(h.writes.length,0,JSON.stringify(h.writes))});
test('A→B→A new session rejects old library read',async()=>{const h=await setup();const d=deferred();h.queryOverride(()=>d.promise);const p=h.run('syncLibraryFromCloud()');await tick();h.emit('SIGNED_IN',session('B'));h.emit('SIGNED_IN',session('A','2'));d.resolve({data:[{id:'stale'}]});await p;assert.equal(h.run('state.library.length'),0)});
test('old list cannot resurrect deleted library item',async()=>{const h=await setup();const d=deferred();h.queryOverride(q=>q.op==='select'?d.promise:{error:null});h.run("state.library=[{id:'stale'}]");const p=h.run('syncLibraryFromCloud()');await tick();const deletion=h.run("deleteLibraryItem({stopPropagation(){}},'stale')");d.resolve({data:[{id:'stale'}]});await Promise.all([p,deletion]);assert.equal(h.run('state.library.length'),0)});
test('pending clear A must not blank B library',async()=>{const h=await setup();const d=deferred();h.queryOverride(()=>d.promise);h.run("state.library=[{id:'a'}]");const p=h.run('clearAccountLibrary()');await tick();h.emit('SIGNED_IN',session('B'));h.run("state.library=[{id:'b'}]");d.resolve({error:null});await p;assert.equal(h.run('state.library[0]?.id'),'b')});
test('A cloud content cannot dispatch using B token',async()=>{const h=await setup();const d=deferred();h.sessionOverride(d.promise);const p=h.run("fetchCloudAnalysis('private A','cloud_auto')");h.emit('SIGNED_IN',session('B','2'));d.resolve({data:{session:session('B','2')}});await p.catch(()=>{});assert.equal(h.requests.length,0,JSON.stringify(h.requests.map(r=>({body:r.body,usesB:r.headers.Authorization==='Bearer '+session('B','2').access_token}))))});
test('A OCR response cannot set B credits or return old text',async()=>{const h=await setup();const d=deferred();h.fetchOverride(()=>d.promise);const p=h.run('extractTextWithCloudVision({})');await tick();assert.equal(h.requests.length,1);h.emit('SIGNED_IN',session('B'));h.profile(false,false,'Студент',222);d.resolve({ok:true,text:async()=>JSON.stringify({_neoscan:{credits:7},extractedText:'private A'})});const result=await p.catch(()=>null);assert.deepEqual([h.run('currentProfile.credits'),result],[222,null])});
test('profile read begun before promo redemption does not revert balance',async()=>{const h=await setup();const d=deferred();h.queryOverride(()=>d.promise);const p=h.run('loadUserProfile()');await tick();h.rpcOverride(()=>Promise.resolve({data:{added:100,credits:110}}));h.ctx.ev={preventDefault(){},target:h.get('redeem')};await h.run('redeemCreditPromo(ev)');assert.equal(h.run('currentProfile.credits'),110);d.resolve({data:{credits:10}});await p;assert.equal(h.run('currentProfile.credits'),110)});
test('old A promo redemption cannot set A new session credits',async()=>{const h=await setup();const d=deferred();h.rpcOverride(()=>d.promise);h.ctx.ev={preventDefault(){},target:h.get('redeem')};const p=h.run('redeemCreditPromo(ev)');h.emit('SIGNED_IN',session('B'));h.emit('SIGNED_IN',session('A','2'));h.profile(false,false,'Студент',222);d.resolve({data:{added:100,credits:110}});await p;assert.equal(h.run('currentProfile.credits'),222)});
test('teacher downgrade closes and cleans submission detail dialog',async()=>{const h=await setup();h.profile(false,false,'Преподаватель');h.run("classroomState.activeSubmissions=[{student_name:'private name',code_content:'private A',defense_answers:[]}];openSubmissionDetails(0)");assert.equal(h.get('submission-dialog').open,true);h.profile();assert.deepEqual([h.get('submission-dialog').open,h.get('submission-dialog-work').textContent],[false,''])});
test('teacher export pending during revoke must not download',async()=>{const h=await setup();h.profile(false,false,'Преподаватель');h.run("classroomState.teacherRooms=[{id:'roomA',title:'private room'}]");const d=deferred();h.queryOverride(()=>d.promise);const p=h.run('exportAllTeacherRoomsExcel()');await tick();h.profile();d.resolve({data:[{assignment_id:'roomA',student_name:'private name',code_content:'private A',defense_answers:[]}]});await p;assert.equal(h.downloads.length,0,JSON.stringify(h.downloads))});
test('normal password change refuses delayed session of B',async()=>{const h=await setup();const d=deferred();h.sessionOverride(d.promise);h.get('cab-new-pass').value='test-pass-123';const p=h.run('handleChangePassword({preventDefault(){}})');h.emit('SIGNED_IN',session('B'));d.resolve({data:{session:session('B')}});await p;assert.equal(h.requests.length,0)});
test('forgot email response from A cannot close freshly opened recovery of B',async()=>{const h=await setup();const d=deferred();h.forgotOverride(d.promise);h.get('forgot-email').value='a@example.invalid';const p=h.run('handleForgotPassword({preventDefault(){}})');h.emit('PASSWORD_RECOVERY',session('B'));h.fill();d.resolve({error:null});await p;assert.equal(h.run('recoveryIntent?.uid'),'B');assert.equal(h.get('auth-modal').classList.contains('hidden'),false)});
test('normal password change cannot dispatch two simultaneous requests',async()=>{const h=await setup();const d=deferred();h.fetchOverride(()=>d.promise);h.get('cab-new-pass').value='test-pass-123';const p=h.run('handleChangePassword({preventDefault(){}})');await tick();h.get('cab-new-pass').value='test-pass-456';const q=h.run('handleChangePassword({preventDefault(){}})');await tick();const n=h.requests.length;d.resolve({ok:true});await Promise.all([p,q]);assert.equal(n,1)});
test('teacher delayed list ignored after revoke then regrant',async()=>{const h=await setup();h.profile(false,false,'Преподаватель');const d=deferred();h.queryOverride(()=>d.promise);const p=h.run('loadTeacherRooms()');await tick();h.profile();h.profile(false,false,'Преподаватель');d.resolve({data:[{id:'old'}]});await p;assert.equal(h.run('classroomState.teacherRooms.length'),0)});

// Additional normal-flow and race regression tests.
test('same-session file and JSON import still save to the owning account',async()=>{
 const h=await setup();h.ctx.file={name:'a.txt',size:20,text:async()=>'normal private file'};
 await h.run('processFiles([file])');await tick();
 assert.equal(h.writes[0][0].user_id,'A');assert.equal(h.get('source-input').value,'normal private file');
 h.ctx.event={target:{files:[{}],value:'x'}};h.run('importLibraryJson(event)');
 h.readers[0].onload({target:{result:JSON.stringify([{id:'b',name:'b.txt',content:'normal JSON'}])}});await tick();
 assert.equal(h.writes.at(-1)[0].user_id,'A');assert.equal(h.writes.at(-1)[0].content,'normal JSON');
});
test('guest file import remains local, then account change discards guest content',async()=>{
 const h=harness(null);await h.init();h.ctx.file={name:'guest.txt',size:20,text:async()=>'guest private text'};
 await h.run('processFiles([file])');assert.equal(h.get('source-input').value,'guest private text');assert.equal(h.writes.length,0);
 h.emit('SIGNED_IN',session('A'));assert.equal(h.get('source-input').value,'');assert.equal(h.writes.length,0);
});
test('same-session cloud analysis and OCR still work and update credits',async()=>{
 const h=await setup();h.profile(false,false,'Студент',20);
 h.fetchOverride(()=>({ok:true,text:async()=>JSON.stringify({aiProbability:42,_neoscan:{credits:19}})}));
 const report=await h.run("fetchCloudAnalysis('valid material','cloud_auto')");
 assert.equal(report.aiProbability,42);assert.equal(report._billingUserId,'A');
 h.fetchOverride(()=>({ok:true,text:async()=>JSON.stringify({extractedText:'normal OCR',_neoscan:{credits:18}})}));
 assert.equal(await h.run('extractTextWithCloudVision({})'),'normal OCR');assert.equal(h.run('currentProfile.credits'),18);
});
test('old profile can update revoked role without overwriting newer credit balance',async()=>{
 const h=await setup();h.profile(false,false,'Преподаватель',10);
 const d=deferred();h.queryOverride(()=>d.promise);const p=h.run('loadUserProfile()');await tick();
 h.run('applySessionCredits(accountSnapshot(),110)');d.resolve({data:{credits:10,role:'Студент'}});await p;
 assert.equal(h.run('currentProfile.role'),'Студент');assert.equal(h.run('currentProfile.credits'),110);
});
test('queued media mutation does not run under another account',async()=>{
 const h=await setup(),d=deferred();h.queryOverride(()=>d.promise);
 h.run("state.library=[{id:'a'}];deleteLibraryItem({stopPropagation(){}},'a')");
 await tick();h.run("state.library=[{id:'private',content:'A'}];persistLibrary()");
 h.emit('SIGNED_IN',session('B'));d.resolve({error:null});await tick();
 assert.equal(h.writes.length,0);
});
test('pending logout fails closed for import and clears editor immediately',async()=>{
 const h=await setup();h.get('source-input').value='private A';
 h.ctx.file={name:'late.txt',size:20,text:async()=>'late private A'};
 await h.run('handleLogout()'); // intentionally missing signOut in mock -> unconfirmed logout
 assert.equal(h.run('accountSwitchPending'),true);assert.equal(h.get('source-input').value,'');
 await h.run('processFiles([file])');assert.equal(h.writes.length,0);assert.equal(h.get('source-input').value,'');
});
test('teacher export succeeds without role change',async()=>{
 const h=await setup();h.profile(false,false,'Преподаватель');h.run("classroomState.teacherRooms=[{id:'roomA',title:'room'}]");
 h.queryOverride(()=>({data:[{assignment_id:'roomA',student_name:'Synthetic',code_content:'sample',defense_answers:[]}]}));
 await h.run('exportAllTeacherRoomsExcel()');assert.equal(h.downloads.length,1);
});
