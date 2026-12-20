let sharePayload=null;
function invalidateSharePayload(){
    sharePayload=null;
    const input=document.getElementById('share-url-input');if(input)input.value='';
    const qr=document.getElementById('qrcode-box');if(qr)qr.innerHTML='';
    document.getElementById('share-modal')?.classList?.add('hidden');
}
function openShareModal() {
    if(!documentSnapshotCurrent(documentSnapshot()))return;
    document.getElementById('share-modal').classList.remove('hidden');
    document.getElementById('share-https-notice').classList.toggle('hidden', window.isSecureContext && window.location.protocol === 'https:');
    setShareUrlMode(state.shareUrlMode);
    lucide.createIcons();
}
function closeShareModal() { invalidateSharePayload(); }
function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str); let bin = '';
    bytes.forEach(b => bin += String.fromCharCode(b));
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function base64ToUtf8(b64) {
    const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
}
function getBaseSiteUrl() { return window.location.protocol.startsWith('http') ? `${window.location.origin}${window.location.pathname}` : window.location.href.split(/[?#]/)[0]; }
function buildCurrentShareUrl(mode) {
    const base = getBaseSiteUrl();
    if (mode === 'site') return base;
    const text = (document.getElementById('source-input').value || '').slice(0, 2600);
    if (!text.trim()) return base;
    return `${base}#share=${utf8ToBase64(JSON.stringify({ n: state.currentDocName, c: text, s: state.lastReport ? state.lastReport.aiProbability : null }))}`;
}
function setShareUrlMode(mode) {
    const snap=documentSnapshot();if(!documentSnapshotCurrent(snap))return;
    state.shareUrlMode = mode;
    const activeCls = 'px-2.5 py-1 rounded-md text-[11px] font-semibold bg-white dark:bg-obsidian-card text-slate-900 dark:text-zinc-100 shadow-2xs transition';
    const idleCls = 'px-2.5 py-1 rounded-md text-[11px] font-semibold text-slate-600 dark:text-zinc-400 transition';
    document.getElementById('share-mode-site').className = mode === 'site' ? activeCls : idleCls;
    document.getElementById('share-mode-analysis').className = mode === 'analysis' ? activeCls : idleCls;
    const url = buildCurrentShareUrl(mode);sharePayload={snap,url};
    document.getElementById('share-url-input').value = url;
    renderQRCode(url);
}
function renderQRCode(url) {
    const box = document.getElementById('qrcode-box');
    box.innerHTML = '';
    const qrTarget = url.length > 900 ? getBaseSiteUrl() : url;
    if (window.QRCode) {
        try { new window.QRCode(box, { text: qrTarget, width: 144, height: 144, colorDark: '#0F172A', colorLight: '#FFFFFF', correctLevel: window.QRCode.CorrectLevel.L }); }
        catch (e) { box.innerHTML = `<span class="text-[11px] text-slate-400">QR доступен по HTTPS</span>`; }
    }
}
async function nativeShareLink() {
    const payload=sharePayload,snap=payload?.snap||documentSnapshot();
    const valid=()=>documentSnapshotCurrent(snap)&&(!payload||sharePayload===payload);if(!valid()){if(payload)invalidateSharePayload();return;}
    const url = payload?.url||buildCurrentShareUrl(state.shareUrlMode);
    const scoreText = state.lastReport ? ` (${state.lastReport.aiProbability}% ИИ — ${state.lastReport.verdictTitle})` : '';
    if (navigator.share) {
        try { await navigator.share({ title: `NeoScanAI — ${state.currentDocName}`, text: `Результат проверки «${state.currentDocName}» в NeoScanAI${scoreText}`, url }); if(valid())showToast('Отправлено через системное меню / AirDrop', 'success'); return; }
        catch (err) { if (err.name === 'AbortError') return; }
    }
    if(!valid())return;
    const ok=await reliableCopy(url,valid);
    if(valid())showToast(ok?'Ссылка скопирована в буфер обмена!':'Не удалось скопировать ссылку',ok?'info':'warning');
}
function generatePlainTextReport() {
    const r = state.lastReport;
    if (!r) return 'NeoScanAI — Отчет еще не сформирован.';
    return ['VERISCAN AI v5.0 — ОТЧЕТ', `Документ: ${state.currentDocName}`, `Тип: ${r.contentType}`, `Вероятность ИИ: ${r.aiProbability}% (${r.verdictTitle})`, `Обоснование: ${r.verdictSummary}`, '', '--- ВОПРОСЫ ДЛЯ ДОПРОСА АВТОРА ---', ...(r.defenseQuestions || []).map((q, i) => `${i + 1}. [${q.target}] ${q.question}\n   Эталон: ${q.expectedAnswer}`)].join('\n');
}
async function nativeShareReportFile() {
    const snap=documentSnapshot(),report=state.lastReport,valid=()=>documentSnapshotCurrent(snap)&&state.lastReport===report;if(!valid()||!report)return;
    const text = generatePlainTextReport();
    const fileName = `NeoScanAI_Report_${state.currentDocName.replace(/[^a-zA-Z0-9а-яА-Я_-]/g, '_')}.txt`;
    try {
        const file = new File([text], fileName, { type: 'text/plain;charset=utf-8' });
        if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: `Отчет NeoScanAI — ${state.currentDocName}` });
            if(valid())showToast('Файл отчета отправлен!', 'success'); return;
        }
    } catch (err) { if (err.name === 'AbortError') return; }
    if(valid())downloadTextReport();
}
function downloadTextReport() {
    if(!documentSnapshotCurrent(documentSnapshot())||!state.lastReport)return;
    const blob = new Blob([generatePlainTextReport()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = `NeoScanAI_Report_${Date.now()}.txt`; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    showToast('Отчет сохранен в формате .txt', 'success');
}
async function copyShareUrl() {
    const payload=sharePayload;if(!payload)return;
    const valid=()=>sharePayload===payload&&documentSnapshotCurrent(payload.snap);
    if(!valid()){invalidateSharePayload();return;}
    const ok = await reliableCopy(payload.url,valid);
    if(valid())showToast(ok ? 'Ссылка скопирована!' : 'Скопируйте ссылку вручную.', ok ? 'success' : 'warning');
}
async function copyJsonReport() {
    const report=state.lastReport;if(!report)return;
    const snap=documentSnapshot(),valid=()=>documentSnapshotCurrent(snap)&&state.lastReport===report;if(!valid())return;
    const ok = await reliableCopy(JSON.stringify(report, null, 2),valid);
    if(valid())showToast(ok ? 'JSON-отчет скопирован' : 'Ошибка копирования', ok ? 'success' : 'warning');
}
async function reliableCopy(text,valid=(()=>{const snap=workspaceSnapshot();return ()=>workspaceSnapshotCurrent(snap);})()) {
    if(!valid())return false;
    if (navigator.clipboard && window.isSecureContext) { try { await navigator.clipboard.writeText(text); return valid(); } catch (e) {} }
    if(!valid())return false;
    try { const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.top = '-9999px'; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; } catch (e) { return false; }
}
let startupShare=null;
function captureStartupShare(){
    const pending=startupShare;startupShare=null;
    if(!pending||!documentSnapshotCurrent(pending.snap)||pending.hash!==window.location.hash)return null;
    return pending.payload;
}
function applySharedDocument(payload){
    newWorkspaceDocument();state.currentDocId='shared_'+Date.now();state.currentDocName=payload.n;
    document.getElementById('source-input').value=payload.c;
    document.getElementById('current-doc-name').textContent=payload.n;
    handleEditorInput();runAnalysis('local');
}
function tryRestoreFromShareHash() {
    if (!window.location.hash || !window.location.hash.startsWith('#share=')) return false;
    try {
        const decoded = JSON.parse(base64ToUtf8(window.location.hash.slice('#share='.length)));
        if (typeof decoded?.c==='string' && decoded.c.trim() && decoded.c.length<=2600) {
            const payload={c:decoded.c,n:typeof decoded.n==='string'?decoded.n.slice(0,255):'Общий_документ.txt'};
            applySharedDocument(payload);
            if(typeof initialAuthSettled!=='undefined'&&!initialAuthSettled&&!currentUser)startupShare={payload,snap:documentSnapshot(),hash:window.location.hash};
            return true;
        }
    } catch (e) {}
    return false;
}
function exportLibraryJson() {
    if(accountSwitchPending)return;
    const blob = new Blob([JSON.stringify(state.library, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = 'neoscan_mediateka.json'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    showToast('Медиатека экспортирована в JSON', 'success');
}
function importLibraryJson(e) {
    const file = e.target.files?.[0]; if (!file) return;
    if (!sb || !currentUser) {
        e.target.value = '';
        showToast('Войдите в аккаунт для импорта в личную Медиатеку', 'warning');
        return;
    }
    const snap=accountSnapshot();if(!accountSnapshotCurrent(snap))return;
    const reader = new FileReader();
    reader.onload = ev => {
        if(!accountSnapshotCurrent(snap))return;
        try {
            const data = JSON.parse(ev.target.result);
            if (Array.isArray(data)) {
                state.library = data.filter(item=>item&&typeof item==='object'&&(!item.teacherDerived||currentProfile?.role==='Преподаватель')).slice(0,25).map(item=>({...item,teacherDerived:!!item.teacherDerived}));
                persistLibrary(snap);
                renderLibrary();
                closeShareModal();
                showToast(`Импортировано в ваш аккаунт: ${state.library.length}`, 'success');
            }
        } catch (err) { showToast('Неверный формат JSON', 'warning'); }
    };
    reader.readAsText(file); e.target.value = '';
}
