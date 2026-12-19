const SUPABASE_URL = 'https://leouhpxxwuwmogydisui.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_kTkZNDxn93FdP0S9uuGSLg_S66P0Ls3';
const SMOOTH_SERVICE_URL = new URL('/functions/v1/rapid-task', SUPABASE_URL).href;
// Фиксируем параметры ссылки сброса пароля ДО инициализации Supabase (пока клиент не очистил hash)
const _INITIAL_AUTH_HASH = window.location.hash || '';
const _INITIAL_AUTH_SEARCH = window.location.search || '';
const _IS_RECOVERY_URL = /type=recovery\b/i.test(_INITIAL_AUTH_HASH) || /type=recovery\b/i.test(_INITIAL_AUTH_SEARCH);
const _AUTH_URL_ERROR = (() => {
    const hashParams = new URLSearchParams(_INITIAL_AUTH_HASH.replace(/^#/, ''));
    const searchParams = new URLSearchParams(_INITIAL_AUTH_SEARCH);
    const err = hashParams.get('error') || searchParams.get('error');
    if (!err) return null;
    return {
        error: err,
        code: hashParams.get('error_code') || searchParams.get('error_code') || '',
        description: hashParams.get('error_description') || searchParams.get('error_description') || ''
    };
})();

function getAuthRedirectUrl() {
    if (window.location.protocol.startsWith('http')) {
        return `${window.location.origin}${window.location.pathname}`;
    }
    return window.location.href.split(/[?#]/)[0];
}

const isSupabaseConfigured = !SUPABASE_URL.includes('YOUR_PROJECT') && SUPABASE_PUBLISHABLE_KEY !== 'YOUR_PUBLISHABLE_KEY' && window.supabase;
const sb = isSupabaseConfigured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY) : null;

// Capture the authenticated recovery event early, before the editor or account UI initializes.
function authSessionIdentity(session) {
    if(!session?.user?.id)return null;
    let sessionId=null;
    try {
        const part=session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
        const claims=JSON.parse(atob(part.padEnd(Math.ceil(part.length/4)*4,'=')));
        if(typeof claims.session_id==='string')sessionId=claims.session_id;
    } catch {}
    return sessionId?session.user.id+':'+sessionId:null;
}
let pendingRecoverySession=null;
if(sb)sb.auth.onAuthStateChange((event,session)=>{
    const identity=authSessionIdentity(session);
    if(event==='PASSWORD_RECOVERY' && identity)pendingRecoverySession=identity;
    else if(pendingRecoverySession && pendingRecoverySession!==identity)pendingRecoverySession=null;
});

// Bind the mutation to the exact validated session, not a later SDK session.
async function updatePasswordForSession(session,password){
    if(!authSessionIdentity(session)||!session?.access_token)return {error:new Error('Сессия не подтверждена')};
    const response=await fetch(new URL('/auth/v1/user',SUPABASE_URL),{
        method:'PUT',headers:{apikey:SUPABASE_PUBLISHABLE_KEY,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
        body:JSON.stringify({password}),cache:'no-store',redirect:'error'
    });
    if(!response.ok){const data=await response.json().catch(()=>null);return {error:new Error(data?.msg||data?.message||'Сервер отклонил смену пароля')};}
    return {error:null};
}
