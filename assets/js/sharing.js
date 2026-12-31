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
function restrictedDocumentExport(){return state.teacherDerived===true;}
function buildCurrentShareUrl(mode) {
    const base = getBaseSiteUrl();
    if (mode === 'site'||restrictedDocumentExport()) return base;
    const text = (document.getElementById('source-input').value || '').slice(0, 2600);
    if (!text.trim()) return base;
    return `${base}#share=${utf8ToBase64(JSON.stringify({ n: state.currentDocName, c: text, s: state.lastReport ? state.lastReport.aiProbability : null }))}`;
}
function setShareUrlMode(mode) {
    const snap=documentSnapshot();if(!documentSnapshotCurrent(snap))return;
    const restricted=restrictedDocumentExport();
    if(restricted&&mode==='analysis'){mode='site';showToast('Ссылки на работы учеников отключены. Можно поделиться сайтом.','warning');}
    document.getElementById('share-mode-analysis').disabled=restricted;
    const shareModeButton=document.getElementById('share-mode-analysis');
    const shareTitle=restricted?'Работы учеников нельзя публиковать по ссылке':'';
    if(globalThis.NeoI18n?.writeAttr) NeoI18n.writeAttr(shareModeButton,'title',shareTitle);
    else shareModeButton.title=shareTitle;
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
        catch (e) { box.innerHTML = `<span class="text-[11px] text-slate-400"><!--neo-i18n-->QR-код недоступен. Скопируйте ссылку.<!--/neo-i18n--></span>`; }
    } else box.innerHTML = `<span class="text-[11px] text-slate-400"><!--neo-i18n-->QR-код недоступен. Скопируйте ссылку.<!--/neo-i18n--></span>`;
}
async function nativeShareLink() {
    const payload=sharePayload,snap=payload?.snap||documentSnapshot();
    const valid=()=>documentSnapshotCurrent(snap)&&(!payload||sharePayload===payload);if(!valid()){if(payload)invalidateSharePayload();return;}
    const url = payload?.url||buildCurrentShareUrl(state.shareUrlMode);
    const restricted=restrictedDocumentExport(),siteOnly=restricted||state.shareUrlMode==='site';
    const scoreText = !siteOnly&&state.lastReport ? ` ${reportMessage('Оценка признаков ИИ: {0}%. Не доказывает авторство.',[state.lastReport.aiProbability],globalThis.NeoI18n?.language || 'ru')}` : '';
    if (navigator.share) {
        try { await navigator.share({ title: siteOnly?'NeoScanAI':`NeoScanAI — ${state.currentDocName}`, text: siteOnly?'NeoScanAI — проверка учебных работ':`Результат проверки «${state.currentDocName}» в NeoScanAI${scoreText}`, url }); if(valid())showToast('Отправлено через системное меню / AirDrop', 'success'); return; }
        catch (err) { if (err.name === 'AbortError') return; }
    }
    if(!valid())return;
    const ok=await reliableCopy(url,valid);
    if(valid())showToast(ok?'Ссылка скопирована в буфер обмена!':'Не удалось скопировать ссылку',ok?'info':'warning');
}
function generatePlainTextReport() {
    const r = state.lastReport, locale = globalThis.NeoI18n?.language || 'ru';
    if (!r) return reportLabel('NeoScanAI — Отчет еще не сформирован.',locale);
    const name=state.systemDocName ? reportLabel(state.currentDocName,locale) : state.currentDocName;
    return [
        reportLabel('NeoScanAI — ОТЧЕТ',locale),
        reportMessage('Документ: {0}',[name],locale),
        reportMessage('Тип: {0}',[reportLabel(r.contentType,locale)],locale),
        reportMessage('Оценка признаков ИИ: {0}% ({1})',[r.aiProbability,reportLabel(r.verdictTitle,locale)],locale),
        ...(r.analysisContext ? [reportMessage('Режим анализа: {0}',[reportLabel(r.analysisContext.engineLabel,locale)],locale)] : []),
        reportMessage('Обоснование: {0}',[localizedReportSummary(r,locale)],locale),
        reportLabel('Оценка признаков ИИ не доказывает авторство.',locale),
        '', reportLabel('--- ВОПРОСЫ ДЛЯ ПРОВЕРКИ ПОНИМАНИЯ ---',locale),
        ...(r.defenseQuestions || []).map((q,i)=>`${i+1}. [${localizedQuestionField(q,'target',locale)}] ${localizedQuestionField(q,'question',locale)}\n   ${reportMessage('Ориентир: {0}',[localizedQuestionField(q,'expectedAnswer',locale)],locale)}${typeof q.snippet === 'string' && q.snippet.length ? '\n   '+reportLabel('Фрагмент из документа:',locale)+'\n'+q.snippet : ''}`)
    ].join('\n');
}
async function nativeShareReportFile() {
    if(restrictedDocumentExport()){showToast('Системная отправка отчёта по работе ученика отключена.','warning');return;}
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
    if(restrictedDocumentExport()){showToast('Копирование JSON-отчёта работы ученика отключено.','warning');return;}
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
        if(decoded?.teacherDerived===true||decoded?.teacher_derived===true){showToast('Публичная ссылка на учебную работу не поддерживается.','warning');return false;}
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
    const personal=state.library.filter(item=>!item.teacherDerived&&!protectedLibraryIds.has(item.id));
    const blob = new Blob([JSON.stringify(personal, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a');
    a.href = url; a.download = 'neoscan_mediateka.json'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
    showToast(personal.length===state.library.length?'Медиатека экспортирована в JSON':'Личные файлы экспортированы. Защищённые работы учеников не включены.', 'success');
}

// Merge, never replace the cloud library. Existing IDs are not overwritten.
// Validate the whole selected payload before any writes, then publish only after
// a successful database response (RLS is authoritative).
function parseLibraryImport(raw) {
    const data=JSON.parse(raw);
    if(!Array.isArray(data)||data.length>25)throw new Error('Ожидается JSON-массив до 25 документов');
    const ids=new Set();
    return data.map(item=>{
        if(!item||typeof item!=='object'||Array.isArray(item))throw new Error('Некорректный документ');
        const {id,name,content}=item,ext=item.ext??'txt';
        if(typeof id!=='string'||!id.trim()||id.length>120||ids.has(id)||typeof name!=='string'||!name.trim()||name.length>255||typeof content!=='string'||typeof ext!=='string'||ext.length>32||!ext.trim())throw new Error('Некорректные поля или повторяющийся ID');
        const bytes=typeof TextEncoder==='function'?new TextEncoder().encode(content).length:content.length*3;
        if(bytes>1000000)throw new Error('Документ превышает 1 МБ');
        if(('teacherDerived' in item&&typeof item.teacherDerived!=='boolean')||('teacher_derived' in item&&typeof item.teacher_derived!=='boolean'))throw new Error('Некорректная маркировка документа');
        ids.add(id);
        const metadata=(value,max)=>typeof value==='string'?value.slice(0,max):'';
        return {id,name,content,ext,size:metadata(item.size,64),time:metadata(item.time,64),lastScore:Number.isInteger(item.lastScore)&&item.lastScore>=0&&item.lastScore<=100?item.lastScore:null,teacherDerived:item.teacherDerived===true||item.teacher_derived===true};
    });
}
function importLibraryJson(e) {
    const file = e.target.files?.[0]; if (!file) return;
    e.target.value='';
    if (!sb || !currentUser) {
        showToast('Войдите в аккаунт для импорта в личную Медиатеку', 'warning');
        return;
    }
    if(file.size>30000000){showToast('JSON слишком большой (до 30 МБ)','warning');return;}
    const snap=accountSnapshot();if(!accountSnapshotCurrent(snap))return;
    const intent=beginLibraryIntent();
    const modalPayload=sharePayload;
    const valid=()=>accountSnapshotCurrent(snap)&&libraryIntentCurrent(intent);
    const reader = new FileReader();
    reader.onload = async ev => {
        if(!valid())return;
        let items;
        try {items=parseLibraryImport(ev.target.result);}
        catch(err){if(valid())showToast('Неверный формат JSON: '+err.message,'warning');return;}
        const privilege=privilegedAccessGeneration,teacherEpoch=teacherLibraryGeneration;
        try {
            await queueLibraryMutation(snap,async()=>{
                if(!valid())return;
                const allowed=item=>!protectedLibraryIds.has(item.id)&&(!item.teacherDerived||(currentProfile?.role==='Преподаватель'&&privilege===privilegedAccessGeneration));
                const candidates=items.filter(item=>allowed(item)&&!libraryRecord(item.id));
                let written=[],reconciled=[],conflicted=0;
                if(candidates.length){
                    // Exclude IDs outside the 25-row window without replacing existing documents.
                    const existing=await sb.from('user_documents').select('*').eq('user_id',snap.uid).in('id',candidates.map(x=>x.id));
                    if(!valid())return;
                    if(existing.error)throw existing.error;
                    const ids=new Set((existing.data||[]).map(row=>row.id));
                    reconciled=(existing.data||[]).filter(row=>row.user_id===snap.uid&&candidates.some(item=>item.id===row.id)&&libraryVersion(cloudLibraryItem(row))).map(cloudLibraryItem);
                    written=candidates.filter(item=>allowed(item)&&!ids.has(item.id));
                    if(written.length){
                        const generation=await libraryCreateGeneration(snap);
                        if(!valid())return;
                        written=written.filter(allowed);
                        const ops=written.map(item=>libraryOperation('create',{...item,incarnation:libraryUUID()},{payload:libraryPayload(item),source:'import',generation}));
                        if(!ops.length)return;
                        const results=await libraryMutate(snap,ops);
                        conflicted=results.filter(x=>x.status==='conflict').length;
                        written=results.filter(x=>x.status==='ok').map(x=>cloudLibraryItem(x.row));
                        if(accountSnapshotCurrent(snap))rememberProtectedItems(written);
                    }
                }
                if(!accountSnapshotCurrent(snap))return;
                const accepted=written.filter(item=>!item.teacherDerived||(currentProfile?.role==='Преподаватель'&&teacherEpoch===teacherLibraryGeneration));
                const recovered=reconciled.filter(item=>!item.teacherDerived||(currentProfile?.role==='Преподаватель'&&teacherEpoch===teacherLibraryGeneration));
                commitLibraryRecords([...accepted,...recovered]);
                if(valid()&&sharePayload===modalPayload)closeShareModal();
                showToast(`Импортировано: ${accepted.length}. Уже на сервере: ${recovered.length}. Пропущено: ${items.length-accepted.length-recovered.length-conflicted}. Не подтверждено: ${conflicted}. Существующие файлы сохранены.`, conflicted?'warning':'success');
            });
        } catch(err){if(accountSnapshotCurrent(snap))showToast('Не удалось импортировать Медиатеку: '+(err?.message||'Ошибка сохранения'),'warning');}
    };
    reader.onerror=()=>{if(valid())showToast('Не удалось прочитать JSON','warning');};
    reader.readAsText(file);
}
