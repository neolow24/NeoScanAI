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
 const ctx=vm.createContext({URL,URLSearchParams,atob,btoa,TextEncoder,TextDecoder,Blob,performance,console,AbortController,setInterval:()=>123,clearTimeout(){},clearInterval(){},localStorage:{getItem(){return null}},document:{getElementById:get,createElement:node,addEventListener(){},querySelectorAll(){return []}},window:{location:{hash:'',search:'',href:'https://example.invalid/',pathname:'/',protocol:'https:',origin:'https://example.invalid'},supabase:{createClient:()=>sb},addEventListener(){}},history:{replaceState(){}},setTimeout(){},lucide:{createIcons(){}},escapeHtml:s=>String(s??''),formatBytes:()=>'',confirm:()=>true,showToast:s=>toasts.push(s),FileReader:class{readAsText(){readers.push(this)}},fetch:async(url,opts)=>{requests.push({url:String(url),...opts});return fetchOverride?fetchOverride():{ok:true,text:async()=>JSON.stringify({aiProbability:1})}}});
 const libraryFixture=require(require('node:path').join(process.argv[2]||require('node:path').join(__dirname,'..'),'tests/helpers/library-protocol.cjs')).installLibraryProtocol(sb,()=>current?.user?.id);
 ctx.crypto=libraryFixture.webcrypto;ctx.mockLibraryFixtures=libraryFixture.seed;
 const run=code=>vm.runInContext((code.includes('\n')?code:code.replace(/state\.library\s*=\s*(\[[^\]]*\])/g,'state.library=mockLibraryFixtures($1)')),ctx);
 for(const f of ['presets','editor','analysis-core','analysis','ocr','sharing','supabase-client','account','admin','promos','assignment-files','classroom'])run(read(f));
 ctx.downloads=downloads;
 run("renderLibrary=()=>{};handleEditorInput=()=>{};renderResults=()=>{};switchInputTab=()=>{};compressImageToDataUrl=async()=> 'data:image/png;base64,AA';downloadExcelFallbackCsv=(rows)=>downloads.push(rows);");
 const emit=(event,s)=>{current=s;handlers.forEach(fn=>fn(event,s))};
 const profile=(admin=false,owner=false,role='Студент',credits=10)=>{ctx.profile={is_admin:admin,is_super_admin:owner,role,credits};run('applyAccountProfile(profile)')};
 const fill=()=>{get('recovery-new-pass').value=get('recovery-confirm-pass').value='test-pass-123'};
 const submit=()=>run('handleRecoveryPasswordSubmit({preventDefault(){}})');
 return {libraryFixture,ctx,run,get,emit,profile,fill,submit,requests,rpcCalls,toasts,writes,downloads,readers,init:()=>run('initAuth()'),sessionOverride:v=>sessionOverride=v,fetchOverride:v=>fetchOverride=v,rpcOverride:v=>rpcOverride=v,queryOverride:v=>queryOverride=v,forgotOverride:v=>forgotOverride=v,loginOverride:v=>loginOverride=v,registerOverride:v=>registerOverride=v};
}
async function setup(){const h=harness();await h.init();return h}
// Synthetic-only VM. Network and clipboard are controlled mocks, never real.
test('cloud OCR successful response without optional credits still returns extracted text',async()=>{const h=await setup();h.fetchOverride(()=>({ok:true,text:async()=>JSON.stringify({extractedText:'synthetic readable text'})}));assert.equal(await h.run('extractTextWithCloudVision({})'),'synthetic readable text')});
test('native share rejection after A→B must not copy old private link',async()=>{const h=await setup(),d=deferred();const copies=[];h.ctx.navigator={share:()=>d.promise};h.ctx.copies=copies;h.run("reliableCopy=async text=>{copies.push(text);return true};state.shareUrlMode='analysis'");h.get('source-input').value='private A';const p=h.run('nativeShareLink()');await tick();h.emit('SIGNED_IN',session('B'));d.resolve(Promise.reject(new Error('share unavailable')));await p;assert.equal(copies.length,0,JSON.stringify(copies))});
test('late register response cannot dismiss new recovery intent',async()=>{const h=await setup(),d=deferred();h.registerOverride(d.promise);const p=h.run('handleRegister({preventDefault(){}})');h.emit('PASSWORD_RECOVERY',session('B'));h.fill();d.resolve({error:null});await p;assert.equal(h.run('recoveryIntent?.uid'),'B')});
test('late login response cannot dismiss new recovery intent',async()=>{const h=await setup(),d=deferred();h.loginOverride(d.promise);const p=h.run('handleLogin({preventDefault(){}})');h.emit('PASSWORD_RECOVERY',session('B'));h.fill();d.resolve({error:null});await p;assert.equal(h.run('recoveryIntent?.uid'),'B')});
function room(h){h.run("classroomState.inStudentMode=true;classroomState.studentRoom={id:'same-room',strict_exam:false};classroomState.examFinished=false;classroomState.preparingExam=false");h.get('stu-name').value='Student';h.get('stu-group').value='Group';h.get('stu-code-input').value='synthetic private work';}
test('late start_defense A cannot attach old exam session to B in same room',async()=>{const h=await setup(),d=deferred();room(h);h.rpcOverride(()=>d.promise);const p=h.run('startStudentDefense()');assert.equal(h.rpcCalls.at(-1),'start_defense');h.emit('SIGNED_IN',session('B'));room(h);d.resolve({data:{session_id:'old-A-session',questions:[{target:'A',question:'old A question'}],seconds_left:60}});await p;assert.equal(h.run('classroomState.examSessionId'),null)});
test('late failed submit from A must not change result of B',async()=>{const h=await setup(),d=deferred();room(h);h.run("classroomState.examSessionId='A-exam';classroomState.studentQuestions=[]");h.rpcOverride(()=>d.promise);const p=h.run('submitStudentWork()');assert.equal(h.rpcCalls.at(-1),'submit_exam');h.emit('SIGNED_IN',session('B'));room(h);h.get('stu-result-title').textContent='B result';d.resolve(Promise.reject(new Error('old A error')));await p;assert.equal(h.get('stu-result-title').textContent,'B result')});
test('old pending submit must not block new account submitting',async()=>{const h=await setup(),d=deferred();room(h);h.run("classroomState.examSessionId='A-exam';classroomState.studentQuestions=[]");h.rpcOverride(()=>d.promise);const p=h.run('submitStudentWork()');h.emit('SIGNED_IN',session('B'));room(h);h.run("classroomState.examSessionId='B-exam';classroomState.studentQuestions=[]");const q=h.run('submitStudentWork()');const n=h.rpcCalls.filter(x=>x==='submit_exam').length;d.resolve({data:{success:true}});await Promise.all([p,q]);assert.equal(n,2)});
test('late fail_exam_room_on_leave from A cannot fail B in same room',async()=>{const h=await setup(),d=deferred();room(h);h.run("classroomState.studentRoom.strict_exam=true;classroomState.examLocked=true");h.rpcOverride(()=>d.promise);const p=h.run('reportExamLeave()');assert.equal(h.rpcCalls.at(-1),'fail_exam_room_on_leave');h.emit('SIGNED_IN',session('B'));room(h);h.run("classroomState.studentRoom.strict_exam=true;classroomState.examLocked=true");d.resolve({data:true});await p;assert.equal(h.run('classroomState.examFinished'),false)});
test('old OCR balance cannot overwrite a later server promo balance',async()=>{const h=await setup(),d=deferred();h.fetchOverride(()=>d.promise);const p=h.run('extractTextWithCloudVision({})');await tick();assert.equal(h.requests.length,1);h.rpcOverride(()=>({data:{added:100,credits:109}}));h.ctx.ev={preventDefault(){},target:h.get('redeem')};await h.run('redeemCreditPromo(ev)');assert.equal(h.run('currentProfile.credits'),109);d.resolve({ok:true,text:async()=>JSON.stringify({_neoscan:{credits:9},extractedText:'valid text'})});await p;assert.equal(h.run('currentProfile.credits'),109)});
test('late teacher list must not replace newer list in same account',async()=>{const h=await setup(),a=deferred(),b=deferred();h.profile(false,false,'Преподаватель');let n=0;h.queryOverride(()=>++n===1?a.promise:b.promise);const p=h.run('loadTeacherRooms()');await tick();const q=h.run('loadTeacherRooms()');await tick();b.resolve({data:[]});await q;a.resolve({data:[{id:'old',title:'old',room_code:'SYNTH'}]});await p;assert.equal(h.run('classroomState.teacherRooms.length'),0)});
test('pending cloud request is aborted on new session of same user',async()=>{const h=await setup(),d=deferred();h.fetchOverride(()=>d.promise);const p=h.run("fetchCloudAnalysis('synthetic private code','cloud_auto')").catch(e=>e);await tick();assert.equal(h.requests.length,1);h.emit('SIGNED_IN',session('A','2'));assert.equal(h.requests[0].signal.aborted,true);d.resolve({ok:true,text:async()=>JSON.stringify({aiProbability:42})});assert.equal((await p).name,'SessionChangedError')});
test('same session token refresh preserves editor and does not abort request',async()=>{const h=await setup(),d=deferred();h.get('source-input').value='valid private text';h.fetchOverride(()=>d.promise);const p=h.run("fetchCloudAnalysis('valid private text','cloud_auto')");await tick();h.emit('TOKEN_REFRESHED',session('A'));assert.equal(h.get('source-input').value,'valid private text');assert.equal(h.requests[0].signal.aborted,false);d.resolve({ok:true,text:async()=>JSON.stringify({aiProbability:42})});assert.equal((await p).aiProbability,42)});
test('teacher draft title and task are cleared on role loss',async()=>{const h=await setup();h.profile(false,false,'Преподаватель');h.get('room-create-title').value='private title';h.get('room-create-task').value='private task';h.profile();assert.deepEqual([h.get('room-create-title').value,h.get('room-create-task').value],['',''])});
test('late analysis response must not repopulate cache of revoked teacher material',async()=>{const h=await setup(),d=deferred();h.profile(false,false,'Преподаватель',20);h.get('source-input').value='Synthetic student private essay with words';h.run("state.currentDocName='Работа из комнаты'");h.fetchOverride(()=>d.promise);const p=h.run("runAnalysis('cloud_auto')");await tick();assert.equal(h.requests.length,1);h.profile();d.resolve({ok:true,text:async()=>JSON.stringify({aiProbability:42,verdictSummary:'synthetic',_neoscan:{credits:19}})});await p;assert.equal(h.run('memoryAnalysisCache.size'),0)});
test('logout pending must reject further student submission',async()=>{const h=await setup();room(h);h.run("classroomState.examSessionId='A-exam';classroomState.studentQuestions=[]");await h.run('handleLogout()');assert.equal(h.run('accountSwitchPending'),true);h.rpcOverride(()=>({data:{success:true}}));await h.run('submitStudentWork()');assert.equal(h.rpcCalls.filter(x=>x==='submit_exam').length,0)});
test('pending library write is serialized ahead of same-session delete',async()=>{const h=await setup(),d=deferred();h.queryOverride(q=>q.op==='delete'?d.promise:{data:[]});h.run("state.library=[{id:'a'}];deleteLibraryItem({stopPropagation(){}},'a')");await tick();h.run("state.library=[{id:'b',content:'B'}];persistLibrary()");await tick();assert.equal(h.writes.length,0);d.resolve({error:null});await tick();assert.equal(h.writes.length,1)});

// Supplemental success paths and boundary checks.
test('normal sign-in callback and SDK result complete the current login',async()=>{
 const h=harness(null);await h.init();const d=deferred();h.loginOverride(d.promise);
 h.get('login-email').value='A@example.invalid';h.get('login-password').value='synthetic';
 h.get('auth-modal').classList.remove('hidden');h.run("resumeStudentRoomAfterLogin=()=>showToast('resume room')");
 const p=h.run('handleLogin({preventDefault(){}})');h.emit('SIGNED_IN',session('A'));d.resolve({data:{session:session('A')},error:null});await p;
 assert.equal(h.run('currentUser.id'),'A');assert.equal(h.get('auth-modal').classList.contains('hidden'),true);assert.ok(h.toasts.includes('resume room'));
});
test('normal email confirmation sign-up closes current form',async()=>{
 const h=harness(null);await h.init();h.get('reg-email').value='A@example.invalid';h.get('auth-modal').classList.remove('hidden');
 h.registerOverride(Promise.resolve({data:{session:null},error:null}));await h.run('handleRegister({preventDefault(){}})');
 assert.ok(h.get('auth-modal').classList.contains('hidden'));assert.ok(h.toasts.some(x=>x.includes('Письмо')));
});
test('overlapping credit mutations reconcile to authoritative server profile',async()=>{
 const h=await setup(),d=deferred(),timers=[];h.ctx.setTimeout=(fn,ms)=>{if(ms===0)timers.push(fn);return 1;};
 h.fetchOverride(()=>d.promise);const p=h.run('extractTextWithCloudVision({})');await tick();
 h.rpcOverride(()=>({data:{added:100,credits:109}}));h.ctx.ev={preventDefault(){},target:h.get('redeem')};await h.run('redeemCreditPromo(ev)');
 d.resolve({ok:true,text:async()=>JSON.stringify({_neoscan:{credits:9},extractedText:'valid text'})});await p;
 assert.equal(h.run('currentProfile.credits'),109);assert.equal(timers.length,1);
 h.queryOverride(()=>({data:{role:'Студент',credits:108}}));timers.shift()();await tick();assert.equal(h.run('currentProfile.credits'),108);
});
test('teacher role loss during session lookup prevents dispatch of student document',async()=>{
 const h=await setup(),d=deferred();h.profile(false,false,'Преподаватель',20);h.get('source-input').value='Synthetic private student text for analysis';
 h.run("state.teacherDerived=true;state.currentDocName='Renamed student document'");h.sessionOverride(d.promise);
 const p=h.run("runAnalysis('cloud_auto')");h.profile();d.resolve({data:{session:session('A')}});await p;
 assert.equal(h.requests.length,0);assert.equal(h.get('source-input').value,'');
});
test('clipboard rejection after switch cannot invoke legacy fallback',async()=>{
 const h=await setup(),d=deferred();let fallback=0;h.ctx.window.isSecureContext=true;h.ctx.navigator={clipboard:{writeText:()=>d.promise}};
 h.ctx.document.execCommand=()=>{fallback++;return true;};const p=h.run("reliableCopy('synthetic private A')");
 h.emit('SIGNED_IN',session('B'));d.resolve(Promise.reject(Error('clipboard unavailable')));assert.equal(await p,false);assert.equal(fallback,0);
});
test('late same-account defense result is ignored after resetting room',async()=>{
 const h=await setup(),d=deferred();room(h);h.rpcOverride(()=>d.promise);const p=h.run('startStudentDefense()');
 h.run('resetStudentSessionUI()');room(h);d.resolve({data:{session_id:'old',questions:[],seconds_left:60}});await p;assert.equal(h.run('classroomState.examSessionId'),null);
});
