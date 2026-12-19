const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const read=name=>fs.readFileSync(path.join(__dirname,'../assets/js/',name+'.js'),'utf8');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const session=(id,sid='1')=>({user:{id,email:id+'@example.invalid'},access_token:'a.'+Buffer.from(JSON.stringify({session_id:sid})).toString('base64url')+'.sig'});
function harness(initial=session('A')){
 const nodes=new Map(),handlers=[],requests=[],rpcCalls=[],toasts=[];
 const node=()=>{const classes=new Set(['hidden']);const n={value:'',textContent:'',innerHTML:'',disabled:false,dataset:{},elements:{},reset(){},focus(){},setAttribute(){},replaceChildren(){n.textContent=''},append(){},classList:{add(...v){v.forEach(x=>classes.add(x))},remove(...v){v.forEach(x=>classes.delete(x))},contains:v=>classes.has(v),toggle(v,b){b?classes.add(v):classes.delete(v)}}};return n;};
 const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id)};
 let current=initial,sessionOverride=null,adminResponse=Promise.resolve({data:[]}),promoResponse=Promise.resolve({data:[]});
 const sb={auth:{onAuthStateChange(fn){handlers.push(fn)},getSession:()=>sessionOverride||Promise.resolve({data:{session:current}})},rpc(name){rpcCalls.push(name);return name==='admin_get_users'?{range:()=>adminResponse}:promoResponse;}};
 const ctx=vm.createContext({URL,URLSearchParams,atob,console,document:{getElementById:get,createElement:node},window:{location:{hash:'',search:'',href:'https://example.invalid/',pathname:'/'},supabase:{createClient:()=>sb},addEventListener(){}},history:{replaceState(){}},setTimeout(){},lucide:{createIcons(){}},state:{library:[]},memoryAnalysisCache:{clear(){}},renderLibrary(){},escapeHtml:s=>String(s??''),showToast:s=>toasts.push(s),fetch:async(url,opts)=>{requests.push({url:String(url),...opts});return {ok:true}}});
 const run=code=>vm.runInContext(code,ctx);
 for(const f of ['supabase-client','account','admin','promos'])run(read(f));
 run("loadUserProfile=async()=>{};syncLibraryFromCloud=async()=>{};");
 const emit=(event,s)=>{current=s;handlers.forEach(fn=>fn(event,s))};
 const profile=(admin,owner=false)=>{ctx.profile={is_admin:admin,is_super_admin:owner,role:'Преподаватель'};run('applyAccountProfile(profile)')};
 const fill=()=>{get('recovery-new-pass').value=get('recovery-confirm-pass').value='test-pass-123'};
 const submit=()=>run('handleRecoveryPasswordSubmit({preventDefault(){}})');
 return {run,get,emit,profile,fill,submit,requests,rpcCalls,toasts,init:()=>run('initAuth()'),adminResponse:v=>adminResponse=v,promoResponse:v=>promoResponse=v,sessionOverride:v=>sessionOverride=v};
}
test('verified recovery updates only the exact session token; duplicate submit does not repeat',async()=>{
 const h=harness();await h.init();h.emit('PASSWORD_RECOVERY',session('A'));h.fill();await h.submit();await h.submit();
 assert.equal(h.requests.length,1);assert.equal(h.requests[0].headers.Authorization,'Bearer '+session('A').access_token);assert.equal(h.requests[0].method,'PUT');assert.equal(h.run('recoveryIntent'),null);
});
test('URL/form alone cannot update password',async()=>{
 const h=harness();await h.init();h.run("switchAuthView('recovery')");h.fill();await h.submit();assert.equal(h.requests.length,0);
});
test('recovery is invalidated on another account or a new session of same user',async()=>{
 for(const next of [session('B'),session('A','2')]){
 const h=harness();await h.init();h.emit('PASSWORD_RECOVERY',session('A'));h.fill();h.emit('SIGNED_IN',next);
 assert.equal(h.run('recoveryIntent'),null);assert.equal(h.get('recovery-new-pass').value,'');assert.ok(h.get('auth-modal').classList.contains('hidden'));await h.submit();assert.equal(h.requests.length,0);
 }
});
test('recovery is preserved on token refresh of same session',async()=>{
 const h=harness();await h.init();h.emit('PASSWORD_RECOVERY',session('A'));h.fill();h.emit('TOKEN_REFRESHED',session('A'));await h.submit();assert.equal(h.requests.length,1);
});
test('late getSession does not submit stale recovery credentials',async()=>{
 const h=harness();await h.init();h.emit('PASSWORD_RECOVERY',session('A'));h.fill();const d=deferred();h.sessionOverride(d.promise);const pending=h.submit();h.emit('SIGNED_IN',session('B'));d.resolve({data:{session:session('A')}});await pending;assert.equal(h.requests.length,0);
});
test('early recovery event survives account initialization',async()=>{
 const h=harness();h.emit('PASSWORD_RECOVERY',session('A'));await h.init();h.fill();await h.submit();assert.equal(h.requests.length,1);
});
test('admin role downgrade empties cache and ignores pending list response',async()=>{
 const h=harness();await h.init();h.profile(true);h.run("adminUsersCache=[{email:'private@example.invalid'}]");const d=deferred();h.adminResponse(d.promise);const pending=h.run('loadAdminUsers()');h.profile(false);d.resolve({data:[{email:'private@example.invalid'}]});await pending;assert.equal(h.run('adminUsersCache.length'),0);assert.equal(h.get('admin-users-count').textContent,'0 польз.');
});
test('switch from one administrator to another ignores prior list response',async()=>{
 const h=harness();await h.init();h.profile(true);const d=deferred();h.adminResponse(d.promise);const pending=h.run('loadAdminUsers()');h.emit('SIGNED_IN',session('B'));h.profile(true);d.resolve({data:[{email:'old@example.invalid'}]});await pending;assert.equal(h.run('adminUsersCache.length'),0);
});
test('authorized admin list loads normally; non-admin does not request it',async()=>{
 const h=harness();await h.init();h.profile(false);await h.run('loadAdminUsers()');assert.equal(h.rpcCalls.length,0);
 h.profile(true);h.adminResponse(Promise.resolve({data:[{user_id:'x',email:'test@example.invalid',credits:1}]}));await h.run('loadAdminUsers()');assert.equal(h.run('adminUsersCache.length'),1);
});
test('owner promo response cannot populate UI after owner rights revoked',async()=>{
 const h=harness();await h.init();h.profile(true,true);const d=deferred();h.promoResponse(d.promise);const pending=h.run('loadCreditPromos()');h.profile(true,false);d.resolve({data:[{label:'private promo'}]});await pending;assert.equal(h.get('owner-promo-list').textContent,'');
});
