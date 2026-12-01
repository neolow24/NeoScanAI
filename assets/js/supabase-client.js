const SUPABASE_URL = 'https://leouhpxxwuwmogydisui.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_kTkZNDxn93FdP0S9uuGSLg_S66P0Ls3';
const SMOOTH_SERVICE_URL = new URL('/functions/v1/rapid-task', SUPABASE_URL).href;
const CLOUD_AUTO_URL = new URL('/functions/v1/cloud-auto', SUPABASE_URL).href;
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
