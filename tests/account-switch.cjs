const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/js/account.js'),'utf8');
function harness({allow=true,signOutError=null,session=null,sessionError=null,throws=false,locked=false}={}){
 const calls=[],button={disabled:false};
 const ctx=vm.createContext({
  _IS_RECOVERY_URL:false, URL, window:{addEventListener(){},location:{origin:'https://example.invalid',pathname:'/NeoScanAI/',replace(url){calls.push(['replace',url])}}},
  document:{getElementById:()=>button},sb:{auth:{signOut:async opts=>{calls.push(['signOut',opts.scope]);if(throws)throw Error('test');return {error:signOutError}},getSession:async()=>{calls.push(['getSession']);return {data:{session},error:sessionError}}}},
  confirm:()=>allow,showToast:(text)=>calls.push(['toast',text]),classroomState:{examLocked:locked,examFinished:false}
 });
 vm.runInContext(source,ctx);vm.runInContext("currentUser={id:'A'}",ctx);
 return {calls,button,run:()=>vm.runInContext('handleSwitchAccount()',ctx)};
}
test('confirmed local sign-out starts a clean page with login intent',async()=>{
 const h=harness();await h.run();
 assert.deepEqual(h.calls,[['signOut','local'],['getSession'],['replace','https://example.invalid/NeoScanAI/?switch_account=1']]);
 assert.equal(h.button.disabled,true); await h.run();assert.equal(h.calls.length,3);
});
test('unconfirmed logout never opens the login flow automatically',async()=>{
 for(const input of [{signOutError:Error('failure')},{session:{user:{id:'A'}}},{sessionError:Error('failure')},{throws:true}]){
  const h=harness(input);await h.run();assert.equal(h.calls.at(-1)[1],'https://example.invalid/NeoScanAI/?switch_account=retry');
 }
});
test('cancel and active exam do not sign out',async()=>{
 const cancel=harness({allow:false});await cancel.run();assert.deepEqual(cancel.calls,[]);
 const exam=harness({locked:true});await exam.run();assert.equal(exam.calls[0][0],'toast');assert.equal(exam.calls.length,1);
});
test('fresh-page intent opens login only when current session is absent and confirmed',async()=>{
 for(const [intent,session,error,expected] of [['1',null,null,true],['retry',null,null,false],['1',{user:{id:'A'}},null,false],['1',null,Error('network'),false]]){
  const calls=[];
  const ctx=vm.createContext({
   _IS_RECOVERY_URL:false,_AUTH_URL_ERROR:null,URL,
   window:{addEventListener(){},location:{href:'https://example.invalid/NeoScanAI/?switch_account='+intent}},
   history:{replaceState(){calls.push('clean-url')}},
   sb:{auth:{onAuthStateChange(){},getSession:async()=>({data:{session},error})}},
   state:{library:[]},renderLibrary(){},showToast(){calls.push('warning')},setTimeout,console
  });
  vm.runInContext(source,ctx);
  vm.runInContext("updateAuthHeaderUI=()=>{}; updateCreditsUI=()=>{}; loadUserProfile=async()=>{}; syncLibraryFromCloud=async()=>{};",ctx);
  ctx.markLogin=()=>calls.push('login');
  vm.runInContext("openAccountEntry=async()=>markLogin()",ctx);
  await vm.runInContext('initAuth()',ctx);
  assert.equal(calls.includes('login'),expected);
  assert.ok(calls.includes('clean-url'));
 }
});
