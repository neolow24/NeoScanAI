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
 let current=initial,sessionOverride=null,fetchOverride=null,rpcOverride=null,queryOverride=null,forgotOverride=null,loginOverride=null,registerOverride=null;
 const sb={auth:{onAuthStateChange(fn){handlers.push(fn)},signOut:async()=>({error:new Error('synthetic logout failure')}),signInWithPassword:()=>loginOverride||Promise.resolve({error:null}),signUp:()=>registerOverride||Promise.resolve({error:null}),resetPasswordForEmail:()=>forgotOverride||Promise.resolve({error:null}),getSession:()=>sessionOverride||Promise.resolve({data:{session:current}})},rpc(name,...args){rpcCalls.push(name);return rpcOverride?rpcOverride(name,...args):Promise.resolve({data:[]});},from(table){
  const q={table,op:'select',filters:{},select(){return q},delete(){q.op='delete';return q},eq(k,v){q.filters[k]=v;return q},is(){return q},in(){return q},order(){return q},limit(){return q},maybeSingle(){return q},upsert(rows){writes.push(rows);return Promise.resolve({error:null})},then(res,rej){return Promise.resolve(queryOverride?.(q)??{data:table==='user_profiles'?{credits:10,role:'Студент'}:[]}).then(res,rej)}};return q;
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
 return {libraryFixture,ctx,run,get,emit,profile,fill,submit,requests,rpcCalls,toasts,writes,downloads,readers,init:()=>run('initAuth()'),sessionOverride:v=>sessionOverride=v,fetchOverride:v=>fetchOverride=v,rpcOverride:v=>rpcOverride=v,queryOverride:v=>queryOverride=v,forgotOverride:v=>forgotOverride=v,loginOverride:v=>loginOverride=v,registerOverride:v=>registerOverride=v};
}
async function setup(){const h=harness();await h.init();return h}
function timers(h){const pending=[];h.ctx.setTimeout=(fn,ms)=>{pending.push({fn,ms});return pending.length};return pending}
test('normal local analysis for a personal file named like teacher sentinel',async()=>{const h=await setup(),ts=timers(h);h.get('source-input').value='This is an ordinary personal essay by a student.';h.run("state.currentDocName='Работа из комнаты';state.currentDocId='personal-file'");const p=h.run("runAnalysis('local')");const t=ts.find(t=>t.ms===220);assert.ok(t);t.fn();await p;assert.ok(h.run('state.lastReport'), 'personal file must be analyzable regardless of its name')});
test('pending import must not leave teacher share URL copied after document replacement and revoke',async()=>{const h=await setup(),d=deferred();h.profile(false,false,'Преподаватель');h.get('source-input').value='synthetic private student work';h.run("state.currentDocName='Работа из комнаты'");h.ctx.file={name:'personal.txt',size:30,text:()=>d.promise};const p=h.run('processFiles([file])');h.run("openShareModal();setShareUrlMode('analysis')");const old=h.get('share-url-input').value;assert.ok(old.includes('#share='));h.run('runAnalysis=()=>{}');d.resolve('my own personal document');await p;h.profile();const copies=[];h.ctx.window.isSecureContext=true;h.ctx.navigator={clipboard:{writeText:async v=>copies.push(v)}};await h.run('copyShareUrl()');assert.ok(!copies.includes(old),'stale teacher URL copied after downgrade')});
test('input edit invalidates pending textual share fallback for old content',async()=>{const h=await setup(),d=deferred();h.get('source-input').value='old private text';h.run("state.shareUrlMode='analysis'");h.ctx.window.isSecureContext=true;const copies=[];h.ctx.navigator={share:()=>d.promise,clipboard:{writeText:async v=>copies.push(v)}};const p=h.run('nativeShareLink()');await tick();h.get('source-input').value='new edited text';h.run('handleEditorInput(true)');d.resolve(Promise.reject(Error('share unavailable')));await p;assert.equal(copies.length,0)});
test('older admin self role response does not regrant teacher UI after newer student response',async()=>{const h=await setup(),a=deferred(),b=deferred();h.profile(true,false,'Студент',10);let n=0;h.rpcOverride(name=>name==='admin_update_user'?(++n===1?a.promise:b.promise):{range:async()=>({data:[]})});const p=h.run("adminModifyUser('A',0,'Преподаватель')");const q=h.run("adminModifyUser('A',0,'Студент')");b.resolve({data:{success:true,credits:10,role:'Студент',is_admin:true}});await q;a.resolve({data:{success:true,credits:10,role:'Преподаватель',is_admin:true}});await p;assert.equal(h.run('currentProfile.role'),'Студент')});
test('pending normal password change must not dispatch after recovery intent is opened',async()=>{const h=await setup(),d=deferred();h.get('cab-new-pass').value='synthetic-old-password';h.sessionOverride(d.promise);const p=h.run('handleChangePassword({preventDefault(){}})');h.emit('PASSWORD_RECOVERY',session('A'));d.resolve({data:{session:session('A')}});await p;assert.equal(h.requests.length,0)});
test('initial auth response must discard guest draft entered before initial session resolves',async()=>{const h=harness(null),d=deferred();h.sessionOverride(d.promise);const p=h.init();h.get('source-input').value='guest private draft';d.resolve({data:{session:session('A')}});await p;assert.equal(h.get('source-input').value,'')});
test('normal teacher derived analysis is blocked on role revoke before cloud response body',async()=>{const h=await setup(),d=deferred();h.profile(false,false,'Преподаватель',20);h.get('source-input').value='student synthetic private text';h.run("state.currentDocName='Работа из комнаты'");h.fetchOverride(()=>({ok:true,text:()=>d.promise}));const p=h.run("runAnalysis('cloud_auto')");await tick();h.profile();d.resolve(JSON.stringify({aiProbability:42,_neoscan:{credits:19}}));await p;assert.equal(h.run('memoryAnalysisCache.size'),0);assert.equal(h.run('state.lastReport'),null)});
test('credit reconciliation follows inverse server mutation order, not request start order',async()=>{const h=await setup(),d=deferred(),ts=timers(h);h.fetchOverride(()=>d.promise);const p=h.run('extractTextWithCloudVision({})');await tick();h.rpcOverride(()=>({data:{added:100,credits:110}}));h.ctx.ev={preventDefault(){},target:h.get('redeem')};await h.run('redeemCreditPromo(ev)');d.resolve({ok:true,text:async()=>JSON.stringify({_neoscan:{credits:109},extractedText:'valid text'})});await p;h.queryOverride(()=>({data:{credits:109,role:'Студент'}}));const t=ts.find(t=>t.ms===0);assert.ok(t);t.fn();await tick();assert.equal(h.run('currentProfile.credits'),109)});
test('successful recovery after stale login response still updates the exact token',async()=>{const h=await setup(),d=deferred();h.loginOverride(d.promise);const p=h.run('handleLogin({preventDefault(){}})');h.emit('PASSWORD_RECOVERY',session('B'));h.fill();d.resolve({error:null});await p;await h.submit();assert.equal(h.requests.length,1);assert.equal(h.requests[0].headers.Authorization,'Bearer '+session('B').access_token)});
test('clipboard fallback remains usable in same session after async rejection',async()=>{const h=await setup();h.ctx.window.isSecureContext=true;h.ctx.navigator={clipboard:{writeText:async()=>{throw Error('denied')}}};let copied=0;h.ctx.document.body={appendChild(n){n.select=()=>{};n.remove=()=>{}}};h.ctx.document.execCommand=()=>{copied++;return true};assert.equal(await h.run("reliableCopy('synthetic text')"),true);assert.equal(copied,1)});
test('promo form must not retain unsubmitted A code after session switch',async()=>{const h=await setup();const form=h.get('redeem');form.elements.code.value='SYNTHETIC-A-UNUSED';h.ctx.document.querySelector=sel=>sel.includes('redeem-credit-promo')?form:null;h.ctx.document.querySelectorAll=sel=>sel.includes('redeem-credit-promo')?[form]:[];h.emit('SIGNED_IN',session('B'));assert.equal(form.elements.code.value,'')});
test('same account refresh does not erase pending promo text or draft',async()=>{const h=await setup();h.get('source-input').value='valid personal draft';const form=h.get('redeem');form.elements.code.value='SYNTHETIC-A-UNUSED';h.emit('TOKEN_REFRESHED',session('A'));assert.equal(h.get('source-input').value,'valid personal draft');assert.equal(form.elements.code.value,'SYNTHETIC-A-UNUSED')});
test('stale credit reconcile timer after A→B cannot read or overwrite B',async(t)=>{const h=await setup(),ts=timers(h);if(h.run("typeof beginCreditOperation")!=='function'){t.skip('credit reconciliation unavailable in parent');return}h.run('markCreditReconcile(accountSnapshot())');const old=ts.find(t=>t.ms===0);assert.ok(old);h.emit('SIGNED_IN',session('B'));h.profile(false,false,'Студент',555);let reads=0;h.queryOverride(()=>{reads++;return {data:{credits:10,role:'Студент'}}});old.fn();await tick();assert.equal(reads,0);assert.equal(h.run('currentProfile.credits'),555)});
test('failed switch navigation immediately clears unlocked student room draft',async()=>{const h=await setup();h.run("classroomState.inStudentMode=true;classroomState.studentRoom={id:'same-room',strict_exam:false}");h.get('stu-name').value='private student name';h.get('stu-code-input').value='private student work';h.ctx.window.location.replace=()=>{throw Error('synthetic navigation blocked')};await h.run('handleSwitchAccount()');assert.equal(h.run('accountSwitchPending'),true);assert.deepEqual([h.get('stu-name').value,h.get('stu-code-input').value,h.run('classroomState.studentRoom===null')],['','',true])});

// Additional boundary and normal-flow scenarios, all with synthetic data.
test('share modal copies the current captured URL and refuses a tampered DOM value',async()=>{
 const h=await setup();h.get('source-input').value='personal document';h.run("openShareModal();setShareUrlMode('analysis')");
 const expected=h.get('share-url-input').value;h.get('share-url-input').value='stale untrusted DOM value';
 const copies=[];h.ctx.window.isSecureContext=true;h.ctx.navigator={clipboard:{writeText:async value=>copies.push(value)}};
 await h.run('copyShareUrl()');assert.deepEqual(copies,[expected]);
 h.get('source-input').value='changed without event';await h.run('copyShareUrl()');assert.deepEqual(copies,[expected]);assert.equal(h.get('share-url-input').value,'');
});
test('editing a document clears old results and reopening share yields the new revision',async()=>{
 const h=await setup();h.get('source-input').value='original private text';h.run("state.lastReport={aiProbability:12};openShareModal();setShareUrlMode('analysis')");
 const old=h.get('share-url-input').value;
 h.get('source-input').value='revised personal text';h.run("handleEditorInput(true)");
 assert.equal(h.run('state.lastReport'),null);assert.equal(h.get('share-url-input').value,'');
 h.run("openShareModal();setShareUrlMode('analysis')");const latest=h.get('share-url-input').value;assert.notEqual(old,latest);
 const copies=[];h.ctx.window.isSecureContext=true;h.ctx.navigator={clipboard:{writeText:async v=>copies.push(v)}};await h.run('copyShareUrl()');assert.deepEqual(copies,[latest]);
});
test('teacher provenance survives edit and is cleared on revoke independent of filename',async()=>{
 const h=await setup();h.profile(false,false,'Преподаватель');
 h.run("state.teacherDerived=true;state.currentDocName='Renamed submission'");h.get('source-input').value='private student work';
 h.run('handleEditorInput(true)');assert.equal(h.run('state.teacherDerived'),true);h.profile();assert.equal(h.get('source-input').value,'');assert.equal(h.run('state.teacherDerived'),false);
});
test('personal draft remains editable after teacher role revoke; report is invalidated',async()=>{
 const h=await setup();h.profile(false,false,'Преподаватель');h.run("state.currentDocName='Работа из комнаты';state.teacherDerived=false;state.lastReport={aiProbability:10}");
 h.get('source-input').value='my personal text without student data';h.profile();assert.equal(h.get('source-input').value,'my personal text without student data');assert.equal(h.run('state.lastReport'),null);
 const ts=timers(h),p=h.run("runAnalysis('local')");ts.find(t=>t.ms===220).fn();await p;assert.ok(h.run('state.lastReport'));
});
test('initial session arrival cancels an already pending guest import',async()=>{
 const h=harness(null),auth=deferred(),file=deferred();h.sessionOverride(auth.promise);const init=h.init();h.ctx.file={name:'guest.txt',size:12,text:()=>file.promise};
 const imp=h.run('processFiles([file])');auth.resolve({data:{session:session('A')}});await init;file.resolve('private guest draft');await imp;assert.equal(h.get('source-input').value,'');assert.equal(h.writes.length,0);
});
test('old promo finally must not unlock new account redemption button',async()=>{
 const h=await setup(),a=deferred(),b=deferred();const form=h.get('redeem');h.ctx.document.querySelectorAll=sel=>sel.includes('redeem-credit-promo')?[form]:[];
 h.ctx.ev={preventDefault(){},target:form};h.rpcOverride(()=>a.promise);const p=h.run('redeemCreditPromo(ev)');
 h.emit('SIGNED_IN',session('B'));assert.equal(form.elements.code.value,'');assert.equal(form.querySelector().disabled,false);
 form.elements.code.value='B-SYNTHETIC';h.rpcOverride(()=>b.promise);const q=h.run('redeemCreditPromo(ev)');
 a.resolve({data:{added:100,credits:110}});await p;assert.equal(form.querySelector().disabled,true);assert.equal(form.elements.code.value,'B-SYNTHETIC');
 b.resolve({data:{added:100,credits:111}});await q;assert.equal(form.querySelector().disabled,false);assert.equal(h.run('currentProfile.credits'),111);
});
test('closed same-session recovery still invalidates old ordinary password operation',async()=>{
 const h=await setup(),d=deferred();h.get('cab-new-pass').value='synthetic-old-password';h.sessionOverride(d.promise);
 const p=h.run('handleChangePassword({preventDefault(){}})');h.emit('PASSWORD_RECOVERY',session('A'));h.run('closeAuthModal()');
 d.resolve({data:{session:session('A')}});await p;assert.equal(h.requests.length,0);
 h.sessionOverride(null);h.get('cab-new-pass').value='synthetic-next-password';await h.run('handleChangePassword({preventDefault(){}})');assert.equal(h.requests.length,1);
});
test('earlier self-role response cannot grant teacher while later mutation is pending',async()=>{
 const h=await setup(),a=deferred(),b=deferred();h.profile(true,false,'Студент',10);let n=0;h.rpcOverride(name=>name==='admin_update_user'?(++n===1?a.promise:b.promise):{range:async()=>({data:[]})});
 const p=h.run("adminModifyUser('A',0,'Преподаватель')"),q=h.run("adminModifyUser('A',0,'Студент')");
 a.resolve({data:{success:true,credits:10,role:'Преподаватель',is_admin:true}});await p;assert.equal(h.run('currentProfile.role'),'Студент');
 b.resolve({data:{success:true,credits:10,role:'Студент',is_admin:true}});await q;assert.equal(h.run('currentProfile.role'),'Студент');
});
