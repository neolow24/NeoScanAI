// Regression scenarios reconstructed from independent CR report. No real network.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {test}=require('node:test'),path=require('node:path');
const root=path.join(__dirname,'..');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
function harness(){
 const nodes=new Map(),writes=[],downloads=[],toasts=[],fetches=[],storage=new Map();
 const node=id=>{
  if(!nodes.has(id)) nodes.set(id,{value:'',textContent:'',innerHTML:'',disabled:false,dataset:{},checked:false,style:{},classList:{add(){},remove(){},toggle(){},contains(){return false}},removeAttribute(){},focus(){}});
  return nodes.get(id);
 };
 const ctx=vm.createContext({console,document:{getElementById:node,addEventListener(){},querySelector(){return null}},window:{addEventListener(){},scrollTo(){}},
 localStorage:{getItem(){return null}},sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
 PROVIDER_PRESETS:{openai:{endpoint:'',model:''}},_IS_RECOVERY_URL:false,_AUTH_URL_ERROR:null,URL,Blob,AbortController,crypto:require('node:crypto').webcrypto,
 setTimeout,clearTimeout,setInterval,clearInterval,performance,confirm:()=>true,
 lucide:{createIcons(){}},showToast:(...a)=>toasts.push(a),formatBytes:()=> '1 B',
 escapeHtml:s=>String(s??''),detectContentType:()=>({isCode:false}),renderResults(){},
 analyzeLocally:()=>({aiProbability:50}),SMOOTH_SERVICE_URL:'https://example.invalid',SUPABASE_PUBLISHABLE_KEY:'synthetic',
 fetch:async(...a)=>{fetches.push(a);throw new Error('unexpected fetch')},
 sb:{auth:{signOut:async()=>({error:new Error('synthetic failure')}),getSession:async()=>({data:{session:null}}),onAuthStateChange:cb=>{ctx.authEvent=cb}},from:()=>({upsert:async rows=>{writes.push(rows);return {error:null}}})}
 });
 for(const f of ['editor','analysis','account','sharing','classroom','admin','ocr','settings'])vm.runInContext(fs.readFileSync(root+'/assets/js/'+f+'.js','utf8'),ctx);
 const run=c=>vm.runInContext(c,ctx);
 run('renderLibrary=()=>{}; handleEditorInput=()=>{}; switchInputTab=()=>{}; resetCreditPromoEditor=()=>{}; loadUserProfile=async()=>{}; syncLibraryFromCloud=async()=>{};');
 ctx.downloads=downloads;run('downloadExcelFallbackCsv=(rows)=>downloads.push(rows);');
 const user=id=>({id,email:id+'@example.invalid'});
 const switchUser=id=>{ctx.nextUser=id?user(id):null;run('applyAuthSession(nextUser);')};
 return {ctx,node,writes,downloads,toasts,fetches,run,switchUser,user,storage};
}
test('CR-001 stale room creation does not insert or clean using account B',async()=>{
 const h=harness();h.switchUser('A');h.node('room-create-title').value='Synthetic A';h.run('classroomState.draftTaskImageBlob={size:1}');
 const upload=deferred();h.ctx.upload=upload.promise;h.ctx.event={preventDefault(){}};
 h.run('uploadRoomTaskPhotoToStorage=()=>upload;');h.ctx.sb.from=()=>({insert:async row=>{h.writes.push(row);return {error:null}}});
 const pending=h.run('createAssignmentRoom(event)');h.switchUser('B');upload.resolve({path:'A/synthetic.jpg'});await pending;
 assert.equal(h.writes.length,0);assert.equal(h.node('room-create-btn').disabled,false);
});
test('same-session room creation still works',async()=>{
 const h=harness();h.switchUser('A');h.node('room-create-title').value='Demo';h.ctx.event={preventDefault(){}};
 h.ctx.sb.from=()=>({insert:async row=>{h.writes.push(row);return {error:null}}});h.run('loadTeacherRooms=async()=>{}');
 await h.run('createAssignmentRoom(event)');assert.equal(h.writes[0].teacher_id,'A');assert.equal(h.node('room-create-btn').disabled,false);
});
test('CR-001 stale photo preparation is discarded',async()=>{
 const h=harness();h.switchUser('A');const d=deferred();h.ctx.pending=d.promise;h.ctx.file={name:'mock.png',type:'image/png'};
 h.run('compressImageToBlob=()=>pending');
 const work=h.run('attachRoomTaskPhotoFile(file)');h.switchUser('B');d.resolve(new Blob(['mock']));await work;
 assert.equal(h.run('classroomState.draftTaskImageBlob'),null);
});
test('CR-002 stale all-room export does not download',async()=>{
 const h=harness();h.switchUser('A');h.run('classroomState.teacherRooms=[{id:"R",title:"Demo",room_code:"ABC"}]');
 const d=deferred();h.ctx.sb.from=()=>({select:()=>({in:()=>({order:()=>d.promise})})});
 const work=h.run('exportAllTeacherRoomsExcel()');h.switchUser('B');d.resolve({data:[{assignment_id:'R',defense_answers:[],code_content:'A synthetic'}],error:null});await work;
 assert.equal(h.downloads.length,0);
});
test('CR-003 late completion of delete does not erase B library',async()=>{
 const h=harness();h.switchUser('A');h.run('state.library=[{id:"A-doc"}]');
 const d=deferred();h.ctx.sb.from=()=>({delete:()=>({eq:()=>d.promise})});
 const work=h.run('clearAccountLibrary()');h.switchUser('B');h.run('state.library=[{id:"B-doc"}];state.currentDocId="B-doc"');d.resolve({error:null});await work;
 assert.equal(h.run('state.library[0].id'),'B-doc');assert.equal(h.run('state.currentDocId'),'B-doc');
});
test('CR-004 late admin list does not refill cache of B',async()=>{
 const h=harness();h.switchUser('A');h.run('currentProfile={is_admin:true}');const d=deferred();
 h.ctx.sb.rpc=()=>({range:()=>d.promise});const work=h.run('loadAdminUsers()');
 h.switchUser('B');h.run('currentProfile={is_admin:true}');d.resolve({data:[{email:'synthetic-A@example.invalid'}],error:null});await work;
 assert.equal(h.run('adminUsersCache.length'),0);
});
test('CR-005 failed logout blocks refresh and permits explicit retry',async()=>{
 const h=harness();await h.run('initAuth()');h.ctx.authEvent('SIGNED_IN',{user:h.user('A')});
 await h.run('handleLogout()');h.ctx.authEvent('TOKEN_REFRESHED',{user:h.user('A')});
 assert.equal(h.run('currentUser'),null);assert.equal(h.run('logoutUnconfirmed'),true);assert.equal(h.storage.get('neoscan_logout_unconfirmed'),'1');
 h.ctx.sb.auth.signOut=async()=>({error:null});await h.run('openAccountEntry()');
 assert.equal(h.run('logoutUnconfirmed'),false);assert.equal(h.storage.has('neoscan_logout_unconfirmed'),false);
 h.ctx.authEvent('SIGNED_IN',{user:h.user('B')});assert.equal(h.run('currentUser.id'),'B');
});
test('CR-006 initial auth restarts local preset, no cloud',async()=>{
 const h=harness();await h.run('initAuth()');h.node('source-input').value='Synthetic demo example';
 const initial=h.run('state.currentDocId="preset_demo";runAnalysis("local")');h.ctx.authEvent('INITIAL_SESSION',{user:h.user('A')});await initial;
 await new Promise(r=>setTimeout(r,260));assert.equal(h.run('state.lastReport.aiProbability'),50);assert.equal(h.fetches.length,0);
});
test('cloud response session UID mismatch prevents sending request',async()=>{
 const h=harness();h.switchUser('A');h.ctx.sb.auth.getSession=async()=>({data:{session:{user:h.user('B'),access_token:'mock'}}});
 await assert.rejects(h.run('fetchCloudAnalysis("synthetic text","cloud_auto")'));assert.equal(h.fetches.length,0);
});
test('late OCR response does not alter B credits',async()=>{
 const h=harness();h.switchUser('A');h.ctx.sb.auth.getSession=async()=>({data:{session:{user:h.user('A'),access_token:'mock'}}});h.run('compressImageToDataUrl=async()=>"synthetic"');
 const d=deferred(),started=deferred();h.ctx.fetch=()=>{started.resolve();return d.promise};
 const work=h.run('extractTextWithCloudVision({})');await started.promise;h.switchUser('B');h.run('currentProfile={credits:99}');d.resolve({ok:true,text:async()=>JSON.stringify({_neoscan:{credits:2},extractedText:'mock'})});
 await assert.rejects(work);assert.equal(h.run('currentProfile.credits'),99);
});
test('auth event A → B → A rejects stale file',async()=>{
 const h=harness();await h.run('initAuth()');h.ctx.authEvent('SIGNED_IN',{user:h.user('A')});
 const d=deferred();h.ctx.file={name:'mock.txt',text:()=>d.promise,size:1};const work=h.run('processFiles([file])');
 h.ctx.authEvent('SIGNED_IN',{user:h.user('B')});h.ctx.authEvent('SIGNED_IN',{user:h.user('A')});d.resolve('old synthetic text');await work;
 assert.equal(h.writes.length,0);
});
test('same-session export still downloads synthetic results',async()=>{
 const h=harness();h.switchUser('A');h.run('classroomState.teacherRooms=[{id:"R",title:"Demo",room_code:"ABC"}]');
 h.ctx.sb.from=()=>({select:()=>({in:()=>({order:async()=>({data:[{assignment_id:'R',defense_answers:[],code_content:'synthetic'}],error:null})})})});
 await h.run('exportAllTeacherRoomsExcel()');assert.equal(h.downloads.length,1);
});
test('late paginated admin response cannot request another page',async()=>{
 const h=harness();h.switchUser('A');h.run('currentProfile={is_admin:true}');const d=deferred();let calls=0;
 h.ctx.sb.rpc=()=>({range:()=>{calls++;return d.promise}});const work=h.run('loadAdminUsers()');
 h.switchUser('B');h.run('currentProfile={is_admin:true}');d.resolve({data:Array(100).fill({email:'synthetic@example.invalid'}),error:null});await work;
 assert.equal(calls,1);assert.equal(h.run('adminUsersCache.length'),0);
});
