const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const code = fs.readFileSync(path.join(__dirname,'../assets/js/account.js'),'utf8');
const ids = ['cab-profile-section','cab-teacher-section','cab-guide-section','cab-promo-section','cab-admin-section'];
function harness(profile) {
    const nodes = new Map(), calls = [];
    const get = id => {
        if(!nodes.has(id)) {
            const classes=new Set(), attrs=new Map();
            nodes.set(id,{classList:{toggle(k,v){if(v)classes.add(k);else classes.delete(k)},add(...ks){ks.forEach(k=>classes.add(k))},remove(...ks){ks.forEach(k=>classes.delete(k))},contains:k=>classes.has(k)},setAttribute:(k,v)=>attrs.set(k,v),getAttribute:k=>attrs.get(k),textContent:'',scrollTop:5});
        }
        return nodes.get(id);
    };
    get('cabinet-modal').firstElementChild=get('modal-box');
    const ctx=vm.createContext({
        _IS_RECOVERY_URL:false,window:{addEventListener(){}},document:{getElementById:get},
        sb:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:profile,error:null})})})})},
        lucide:{createIcons(){}},showToast:()=>{},loadTeacherRooms:async()=>calls.push('teacher'),loadAdminUsers:async()=>calls.push('admin'),loadCreditPromos:async()=>calls.push('promo'),
        resetCreditPromoEditor:()=>{},console
    });
    vm.runInContext(code,ctx);
    vm.runInContext("currentUser={id:'A',email:'test@example.invalid'}",ctx);
    return {get,calls,run:s=>vm.runInContext(s,ctx),visible:()=>ids.filter(id=>!get(id).classList.contains('hidden'))};
}
test('profile opens alone, without admin or teacher data requests',async()=>{
    const h=harness({role:'Преподаватель',is_admin:true,is_super_admin:true,full_name:'Test',credits:10});
    await h.run('openAccountEntry()');
    assert.deepEqual(h.visible(),['cab-profile-section']);assert.deepEqual(h.calls,[]);
    assert.equal(h.get('neo-admin-nav').classList.contains('hidden'),false);
    assert.equal(h.get('cab-credits-count').textContent,10);
});
test('each privileged section loads only its own data',async()=>{
    const h=harness({role:'Преподаватель',is_admin:true,is_super_admin:true});
    for(const id of ids.slice(1)) {
        await h.run('openAccountEntry('+JSON.stringify(id)+')');
        assert.deepEqual(h.visible(),[id]);
        assert.equal(h.get('tab-'+id).getAttribute('aria-pressed'),'true');
    }
    assert.deepEqual(h.calls,['teacher','promo','admin']);
});
test('student cannot open privileged sections; regular promo still works',async()=>{
    const h=harness({role:'Студент',is_admin:false,is_super_admin:false});
    await h.run("openAccountEntry('cab-admin-section')");
    assert.deepEqual(h.visible(),['cab-profile-section']);
    assert.equal(h.get('neo-admin-nav').classList.contains('hidden'),true);
    await h.run("openAccountEntry('cab-promo-section')");
    assert.deepEqual(h.visible(),['cab-promo-section']);assert.deepEqual(h.calls,[]);
    assert.equal(h.get('owner-credit-promos').classList.contains('hidden'),true);
});
test('loss of admin rights returns visible cabinet to profile',async()=>{
    const h=harness({role:'Преподаватель',is_admin:true,is_super_admin:true});
    await h.run("openAccountEntry('cab-admin-section')");
    h.run('currentProfile={role:"Студент",is_admin:false,is_super_admin:false}; updateCabinetAccess()');
    assert.deepEqual(h.visible(),['cab-profile-section']);
    assert.equal(h.get('neo-admin-nav').classList.contains('hidden'),true);
});

test('only teachers see classes and instructions; support is available to everyone',async()=>{
    for (const [role,allowed] of [['Преподаватель',true],['Студент',false]]) {
        const h=harness({role,is_admin:false});
        await h.run('openAccountEntry()');
        for(const id of ['neo-teacher-nav','neo-guide-nav','tab-cab-teacher-section','tab-cab-guide-section']) {
            assert.equal(h.get(id).classList.contains('hidden'),!allowed,id);
        }
        await h.run("openAccountEntry('cab-guide-section')");
        assert.deepEqual(h.visible(),[allowed?'cab-guide-section':'cab-profile-section']);
        assert.deepEqual(h.calls,[]);
        await h.run("openAccountEntry('cab-teacher-section')");
        assert.deepEqual(h.visible(),[allowed?'cab-teacher-section':'cab-profile-section']);
        assert.deepEqual(h.calls,allowed?['teacher']:[]);
        h.run('currentUser=null; currentProfile=null; updateCabinetAccess()');
        assert.equal(h.get('neo-teacher-nav').classList.contains('hidden'),true);
        assert.equal(h.get('neo-guide-nav').classList.contains('hidden'),true);
    }
    const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
    assert.match(html,/href="https:\/\/t\.me\/neolow3"[^>]*rel="noopener noreferrer"/);
    assert.match(html,/id="neo-teacher-nav" class="neo-nav-item hidden"/);
    assert.match(html,/id="neo-guide-nav" class="neo-nav-item hidden"/);
});
