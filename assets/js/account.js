let currentUser = null;
let currentProfile = null;
let sessionEpoch = 0;
let logoutPending = false;
let logoutUnconfirmed = false;
let loginPending = false;
let resolveAuthReady;
const authReady = new Promise(resolve => { resolveAuthReady = resolve; });
const LOGOUT_MARKER = 'neoscan_logout_unconfirmed';
try { logoutUnconfirmed = sessionStorage.getItem(LOGOUT_MARKER) === '1'; } catch (_) {}

function setLogoutUnconfirmed(value) {
    logoutUnconfirmed = value;
    try {
        if (value) sessionStorage.setItem(LOGOUT_MARKER, '1');
        else sessionStorage.removeItem(LOGOUT_MARKER);
    } catch (_) {}
}


function captureSession() {
    return { epoch: sessionEpoch, uid: currentUser?.id ?? null };
}

function isSessionCurrent(snapshot) {
    return !logoutPending && !logoutUnconfirmed && snapshot.epoch === sessionEpoch && snapshot.uid === (currentUser?.id ?? null);
}

// Invalidate pending work before clearing private UI; never transfer a document between users.
function resetPrivateSession({ clearEditorContent = true } = {}) {
    sessionEpoch++;
    currentProfile = null;
    memoryAnalysisCache.clear();
    state.analysisRun = null;
    state.lastReport = null;
    state.lastAnalyzedText = '';
    state.library = [];
    state.currentDocId = null;
    state.config.apiKey = '';
    if (clearEditorContent) {
        state.currentDocName = 'Ввод из редактора';
        const source = document.getElementById('source-input');
        if (source) source.value = '';
        const name = document.getElementById('current-doc-name');
        if (name) name.textContent = state.currentDocName;
        handleEditorInput();
    }
    for (const id of ['cfg-apikey', 'cab-new-pass', 'share-url-input', 'admin-search-input', 'room-create-title', 'room-create-task', 'login-password', 'reg-password', 'recovery-new-pass', 'recovery-confirm-pass']) {
        const el = document.getElementById(id);
        if (el) el.value = '';
    }
    for (const id of ['teacher-rooms-list','teacher-submissions-tbody','teacher-submissions-count','teacher-submissions-title','admin-users-tbody','admin-users-count','owner-promo-list','owner-promo-result','submission-dialog-work','submission-dialog-answers','submission-dialog-title','highlighted-segments-container','author-defense-container','reverse-qa-container','verdict-description','lexical-tags-container','forensics-3part-container','formatting-summary-box','formatting-metrics-list','xai-factors-container','cab-name','cab-meta','cab-avatar','result-meta-line','qrcode-box','score-number','verdict-pill']) {
        const el = document.getElementById(id);
        if (el) el.textContent = '';
    }
    for (const id of ['results-section','loading-panel','teacher-submissions-panel','cab-teacher-section','cab-admin-section','owner-credit-promos','ocr-progress-card']) {
        document.getElementById(id)?.classList.add('hidden');
    }
    const thumb = document.getElementById('ocr-thumb');
    if (thumb?.dataset.prevObjectUrl) {
        URL.revokeObjectURL(thumb.dataset.prevObjectUrl);
        delete thumb.dataset.prevObjectUrl;
    }
    if (thumb) thumb.removeAttribute('src');
    const dialog = document.getElementById('submission-dialog');
    if (dialog?.open) dialog.close();
    if (typeof adminUsersCache !== 'undefined') adminUsersCache = [];
    if (typeof classroomState !== 'undefined') {
        classroomState.teacherRooms = [];
        classroomState.activeRoomId = null;
        classroomState.activeRoomMeta = null;
        classroomState.activeSubmissions = [];
        clearRoomTaskPhoto();
        if (clearEditorContent) resetStudentSessionUI();
    }
    if (clearEditorContent) {
        isPasswordRecoveryFlow = false;
        const toasts = document.getElementById('toast-container');
        if (toasts) toasts.textContent = '';
    }
    for (const id of ['room-create-btn','btn-export-all-excel','stu-check-room-btn']) {
        const el = document.getElementById(id);
        if (el) el.disabled = false;
    }
    for (const selector of ['#owner-promo-form button[type="submit"]','[data-on-submit="redeem-credit-promo"] button[type="submit"]']) {
        const button = document.querySelector?.(selector);
        if (button) button.disabled = false;
    }
    document.querySelector?.('[data-on-submit="redeem-credit-promo"]')?.reset();
    closeCabinetModal();
    closeShareModal();
    closeSettingsModal();
    renderLibrary();
    updateCreditsUI();
    updateAuthHeaderUI();
}
let isPasswordRecoveryFlow = _IS_RECOVERY_URL;

function applyAuthSession(next) {
    const previousId = currentUser?.id ?? null;
    const nextId = next?.id ?? null;
    if (previousId === nextId) {
        currentUser = next;
        return;
    }
    const restartLocal = previousId === null && nextId !== null &&
        state.analysisRun?.mode === 'local' &&
        state.analysisRun.text === document.getElementById('source-input')?.value;
    const previousDocId = state.currentDocId;
    currentUser = next;
    resetPrivateSession({ clearEditorContent: previousId !== null });
    // A public preset has no account-owned data. Restart only an explicit local run.
    if (restartLocal) {
        if (previousDocId?.startsWith('preset_')) state.currentDocId = previousDocId;
        void runAnalysis('local');
    }
}

function openPasswordRecoveryModal() {
    closeCabinetModal();
    switchAuthView('recovery');
    const hint = document.getElementById('recovery-email-hint');
    if (hint) {
        hint.textContent = currentUser?.email
            ? `Ссылка подтверждена для ${currentUser.email}. Придумайте новый пароль.`
            : 'Ссылка подтверждена. Придумайте и сохраните новый пароль для вашего аккаунта.';
    }
    const newPassEl = document.getElementById('recovery-new-pass');
    const confPassEl = document.getElementById('recovery-confirm-pass');
    if (newPassEl) newPassEl.value = '';
    if (confPassEl) confPassEl.value = '';
    document.getElementById('auth-modal')?.classList.remove('hidden');
    lucide.createIcons();
    setTimeout(() => newPassEl?.focus(), 80);
}

async function initAuth() {
    try {
        await initializeAuthSession();
    } finally {
        resolveAuthReady();
    }
}

async function initializeAuthSession() {
    if (!sb) {
        state.library = [];
        renderLibrary();
        updateCreditsUI();
        return;
    }

    // Если пользователь перешел по просроченной или уже использованной ссылке сброса
    if (_AUTH_URL_ERROR) {
        const msg = _AUTH_URL_ERROR.code === 'otp_expired'
            ? 'Ссылка для сброса пароля устарела или уже использована. Запросите новое письмо.'
            : `Ошибка ссылки восстановления: ${_AUTH_URL_ERROR.description || _AUTH_URL_ERROR.error}`;
        showToast(msg, 'warning');
        switchAuthView('forgot');
        document.getElementById('auth-modal')?.classList.remove('hidden');
        try { history.replaceState(null, '', window.location.pathname); } catch (_) {}
    }

    // Подписываемся на события авторизации ДО getSession(), чтобы точно поймать PASSWORD_RECOVERY
    sb.auth.onAuthStateChange((event, session) => {
        if ((logoutPending || logoutUnconfirmed) && session?.user) return;
        if (event === 'SIGNED_OUT' && !session?.user && !logoutPending) setLogoutUnconfirmed(false);
        applyAuthSession(session?.user || null);
        updateAuthHeaderUI();
        updateCreditsUI();

        if (event === 'PASSWORD_RECOVERY') {
            isPasswordRecoveryFlow = true;
            openPasswordRecoveryModal();
        }

        if (currentUser) {
            const snapshot = captureSession();
            setTimeout(() => {
                if (isSessionCurrent(snapshot)) void Promise.all([loadUserProfile(), syncLibraryFromCloud()]);
            }, 0);
        }
    });

    if (logoutUnconfirmed) {
        updateAuthHeaderUI();
        updateCreditsUI();
        return;
    }
    const initial = captureSession();
    const { data: { session } } = await sb.auth.getSession();
    if (!isSessionCurrent(initial)) return;
    applyAuthSession(session?.user || null);
    resolveAuthReady();
    updateAuthHeaderUI();
    if (currentUser) {
        const snapshot = captureSession();
        await Promise.all([loadUserProfile(), syncLibraryFromCloud()]);
        if (isSessionCurrent(snapshot) && isPasswordRecoveryFlow) {
            openPasswordRecoveryModal();
        }
    } else {
        currentProfile = null;
        state.library = [];
        renderLibrary();
        updateCreditsUI();
    }
}
window.addEventListener('DOMContentLoaded', initAuth);

async function loadUserProfile() {
    if (!sb || !currentUser || logoutPending) return null;

    const snapshot = captureSession();
    const userId = currentUser.id;
    const { data, error } = await sb.from('user_profiles').select('*').eq('user_id', userId).maybeSingle();
    if (!isSessionCurrent(snapshot)) return null;
    if (error) console.warn('Profile load error:', error.message);
    currentProfile = data ?? null;
    updateCreditsUI();
    updateAuthHeaderUI();
    return currentProfile;
}

function updateCreditsUI() {
    const badge = document.getElementById('header-credits-badge');
    const badgeText = document.getElementById('header-credits-text');
    const cabCount = document.getElementById('cab-credits-count');

    if (currentUser) {
        const credits = typeof currentProfile?.credits === 'number' ? currentProfile.credits : 0;
        if (badgeText) badgeText.textContent = `⚡ ${credits} кред.`;
        if (badge) {
            badge.title = 'Ваш баланс кредитов. Нажмите, чтобы открыть кабинет.';
            badge.className = 'flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200/80 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 dark:text-amber-300 dark:border-amber-500/30 transition';
        }
        if (cabCount) cabCount.textContent = credits;
    } else {
        if (badgeText) badgeText.textContent = 'Гость (0 кред.)';
        if (badge) {
            badge.title = 'Войдите в аккаунт, чтобы получить +10 бесплатных кредитов';
            badge.className = 'flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-slate-200/80 text-slate-600 border border-[#E2E8F0] dark:bg-obsidian-card dark:hover:bg-obsidian-panel dark:text-zinc-400 dark:border-obsidian-border transition';
        }
    }
}

function updateAuthHeaderUI() {
    const btn = document.getElementById('header-auth-btn');
    const label = document.getElementById('header-auth-label');
    if (!btn || !label) return;
    btn.disabled = logoutPending || loginPending;
    if (logoutUnconfirmed) {
        label.textContent = 'Повторить выход';
        btn.title = 'Выход не подтвержден — нажмите для повтора';
        return;
    }
    btn.title = 'Личный кабинет';

    if (currentUser) {
        const name = currentProfile?.full_name || currentUser.user_metadata?.full_name || currentUser.email.split('@')[0];
        label.textContent = name;
        btn.className = 'flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-[#E2E8F0] shadow-2xs dark:bg-obsidian-card dark:text-zinc-200 dark:border-obsidian-border dark:hover:bg-obsidian-panel transition';
    } else {
        label.textContent = 'Войти';
        btn.className = 'flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 shadow-2xs transition';
    }
}

async function openAccountEntry(sectionId = null) {
    if (logoutPending || loginPending) return;
    if (logoutUnconfirmed) return handleLogout();
    if (!sb) {
        showToast('Укажите SUPABASE_URL и SUPABASE_PUBLISHABLE_KEY в assets/js/supabase-client.js', 'warning');
        return;
    }
    if (!currentUser) {
        switchAuthView('login');
        document.getElementById('auth-modal').classList.remove('hidden');
        lucide.createIcons();
        return;
    }

    const snapshot = captureSession();
    const userId = currentUser.id;
    await loadUserProfile();
    if (!isSessionCurrent(snapshot)) return;

    const name = currentProfile?.full_name || currentUser.user_metadata?.full_name || 'Пользователь';
    const role = currentProfile?.role || 'Пользователь';
    const isTeacher = role === 'Преподаватель';
    const isAdmin = Boolean(currentProfile?.is_admin);
    const cabinet = document.getElementById('cabinet-modal');
    const modalBox = cabinet.firstElementChild;

    document.getElementById('cab-avatar').textContent = name[0].toUpperCase();
    document.getElementById('cab-name').textContent = name;
    document.getElementById('cab-meta').textContent = `${currentUser.email} • ${role}`;
    document.getElementById('cab-teacher-section').classList.toggle('hidden', !isTeacher);
    document.getElementById('cab-admin-section').classList.toggle('hidden', !isAdmin);
    const ownerPromos = document.getElementById('owner-credit-promos');
    ownerPromos.classList.toggle('hidden', !currentProfile?.is_super_admin);
    if (currentProfile?.is_super_admin) void loadCreditPromos();
    modalBox.classList.remove('max-w-md', 'max-w-2xl', 'max-w-4xl');
    modalBox.classList.add(isAdmin ? 'max-w-4xl' : isTeacher ? 'max-w-2xl' : 'max-w-md');
    updateCreditsUI();
    cabinet.classList.remove('hidden');
    lucide.createIcons();
    const section = sectionId && document.getElementById(sectionId);
    if (section && !section.classList.contains('hidden')) section.scrollIntoView({ block: 'nearest' });
    else if (sectionId === 'cab-teacher-section') showToast('Классы доступны преподавателям', 'info');

    if (isTeacher) await loadTeacherRooms();
    if (isAdmin && isSessionCurrent(snapshot)) await loadAdminUsers();
}

function closeAuthModal() { document.getElementById('auth-modal').classList.add('hidden'); }
function closeCabinetModal() {
    document.getElementById('cabinet-modal').classList.add('hidden');
    resetCreditPromoEditor();
}

function switchAuthView(view) {
    ['login', 'register', 'forgot', 'recovery'].forEach(v => {
        document.getElementById(`form-${v}`)?.classList.toggle('hidden', v !== view);
    });
    document.getElementById('auth-tabs')?.classList.toggle('hidden', view === 'forgot' || view === 'recovery');
    const titles = {
        login: 'Вход в NeoScanAI',
        register: 'Регистрация',
        forgot: 'Восстановление пароля',
        recovery: 'Смена пароля'
    };
    document.getElementById('auth-modal-title').textContent = titles[view] || 'NeoScanAI';

    const activeCls = 'py-1.5 rounded-lg font-semibold bg-white dark:bg-obsidian-card text-slate-900 dark:text-zinc-100 shadow-2xs transition';
    const idleCls = 'py-1.5 rounded-lg font-semibold text-slate-500 dark:text-zinc-400 transition';
    document.getElementById('auth-tab-login').className = view === 'login' ? activeCls : idleCls;
    document.getElementById('auth-tab-register').className = view === 'register' ? activeCls : idleCls;
}

async function handleRegister(e) {
    e.preventDefault();
    if (logoutPending || logoutUnconfirmed || loginPending) return;
    const email = document.getElementById('reg-email').value.trim();
    const password = document.getElementById('reg-password').value;
    const full_name = document.getElementById('reg-name').value.trim();

    const { error } = await sb.auth.signUp({
        email, password,
        options: {
            data: { full_name },
            emailRedirectTo: getAuthRedirectUrl()
        }
    });
    if (error) return showToast(error.message, 'warning');
    closeAuthModal();
    showToast('Письмо с подтверждением отправлено на вашу почту!', 'success');
}

async function handleLogin(e) {
    e.preventDefault();
    if (logoutPending || logoutUnconfirmed || loginPending) return;
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    loginPending = true;
    updateAuthHeaderUI();
    try {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) return showToast('Неверный email или пароль (или почта не подтверждена)', 'warning');
        document.getElementById('login-password').value = '';
        closeAuthModal();
        showToast('Вы вошли в личный кабинет', 'success');
    } catch (_) {
        showToast('Не удалось подтвердить вход. Повторите попытку.', 'warning');
    } finally {
        loginPending = false;
        updateAuthHeaderUI();
    }
}

async function handleForgotPassword(e) {
    e.preventDefault();
    const email = document.getElementById('forgot-email').value.trim();
    const btn = document.getElementById('forgot-submit-btn');
    if (btn) btn.disabled = true;
    try {
        const { error } = await sb.auth.resetPasswordForEmail(email, {
            redirectTo: getAuthRedirectUrl()
        });
        if (error) return showToast(error.message, 'warning');
        closeAuthModal();
        showToast('Ссылка для смены пароля отправлена на вашу почту!', 'success');
    } finally {
        if (btn) btn.disabled = false;
    }
}

async function handleRecoveryPasswordSubmit(e) {
    e.preventDefault();
    if (!sb) return;
    const newPass = document.getElementById('recovery-new-pass').value;
    const confirmPass = document.getElementById('recovery-confirm-pass').value;
    const btn = document.getElementById('recovery-submit-btn');

    if (newPass.length < 6) {
        return showToast('Пароль должен быть не короче 6 символов', 'warning');
    }
    if (newPass !== confirmPass) {
        return showToast('Пароли не совпадают — проверьте ввод', 'warning');
    }

    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Сохранение...';
    }
    try {
        const { error } = await sb.auth.updateUser({ password: newPass });
        if (error) return showToast(`Ошибка смены пароля: ${error.message}`, 'warning');

        isPasswordRecoveryFlow = false;
        document.getElementById('recovery-new-pass').value = '';
        document.getElementById('recovery-confirm-pass').value = '';
        try { history.replaceState(null, '', window.location.pathname); } catch (_) {}
        closeAuthModal();
        showToast('Новый пароль успешно сохранен! Вы вошли в аккаунт.', 'success');
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Сохранить новый пароль';
        }
    }
}

async function handleChangePassword(e) {
    e.preventDefault();
    const password = document.getElementById('cab-new-pass').value;
    const { error } = await sb.auth.updateUser({ password });
    if (error) return showToast(error.message, 'warning');
    document.getElementById('cab-new-pass').value = '';
    showToast('Пароль успешно обновлен!', 'success');
}

async function handleLogout() {
    if (logoutPending || loginPending) return;
    logoutPending = true;
    setLogoutUnconfirmed(true);
    currentUser = null;
    resetPrivateSession();
    try {
        const { error } = await sb.auth.signOut();
        if (error) throw error;
        setLogoutUnconfirmed(false);
        showToast('Вы вышли из аккаунта', 'info');
    } catch (error) {
        setLogoutUnconfirmed(true);
        showToast('Локальные данные очищены. Серверный выход не подтвержден. Нажмите «Повторить выход» в шапке.', 'warning');
    } finally {
        logoutPending = false;
        updateAuthHeaderUI();
    }
}

async function syncLibraryFromCloud() {
    if (!sb || !currentUser) {
        state.library = [];
        renderLibrary();
        return;
    }
    const snapshot = captureSession();
    const uid = currentUser.id;
    const { data, error } = await sb
        .from('user_documents')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: false })
        .limit(25);

    // Защита от гонки запросов при быстрой смене аккаунта
    if (!isSessionCurrent(snapshot)) return;

    if (error) {
        console.warn('Cloud library load error:', error.message);
        state.library = [];
    } else {
        // Всегда полностью заменяем список (даже если 0 файлов), чтобы не показывать чужие/локальные документы
        state.library = (data || []).map(d => ({
            id: d.id, name: d.name, ext: d.ext, size: d.size,
            time: d.time, lastScore: d.last_score, content: d.content
        }));
    }
    renderLibrary();
}

persistLibrary = function() {
    // Строго облачное сохранение в аккаунт текущего пользователя (без localStorage)
    if (!sb || !currentUser || logoutPending || !state.library.length) return;
    const rows = state.library.slice(0, 25).map(item => ({
        id: item.id, user_id: currentUser.id, name: item.name, ext: item.ext,
        size: item.size || '', time: item.time || '',
        last_score: typeof item.lastScore === 'number' ? item.lastScore : null,
        content: item.content
    }));
    sb.from('user_documents').upsert(rows, { onConflict: 'id,user_id' }).then(({ error }) => {
        if (error) console.warn('Cloud sync error:', error);
    });
};

deleteLibraryItem = function(e, id) {
    e.stopPropagation();
    if (!sb || !currentUser) return;
    state.library = state.library.filter(x => x.id !== id);
    if (state.currentDocId === id) state.currentDocId = null;
    renderLibrary();
    sb.from('user_documents').delete().eq('id', id).eq('user_id', currentUser.id).then(({ error }) => {
        if (error) console.warn('Cloud delete error:', error);
    });
};// =========================================================================
// 15. РЕЖИМ «КЛАСС / КОНТРОЛЬНАЯ РАБОТА», STORAGE, СЕРВЕРНАЯ ЗАЩИТА И АНТИЧИТ
