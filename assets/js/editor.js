const state = {
    teacherDerived:false,
    systemDocName:false,
    currentDocId: 'preset_cpp_human',
    currentDocName: 'binsearch_contest.cpp',
    library: [],
    analysisRun: null,
    lastReport: null,
    lastAnalyzedText: '',
    defenseRotation: 0,
    segmentFilter: 'all',
    shareUrlMode: 'site',
    config: {
        mode: localStorage.getItem('neoscan_mode')?.replace(/^cloud_claude$/, 'cloud_groq') || 'local',
        provider: localStorage.getItem('neoscan_provider') || 'openai',
        endpoint: localStorage.getItem('neoscan_endpoint') || PROVIDER_PRESETS.openai.endpoint,
        model: localStorage.getItem('neoscan_model') || PROVIDER_PRESETS.openai.model,
        apiKey: '',
        maskPii: localStorage.getItem('neoscan_mask_pii') !== 'false'
    }
};

window.addEventListener('DOMContentLoaded', () => {
    lucide.createIcons();
    // Удаляем устаревший общий локальный кэш медиатеки: теперь файлы строго привязаны к аккаунту
    try {
        localStorage.removeItem('neoscan_library_v5');
        localStorage.removeItem('neoscan_apikey');
        localStorage.removeItem('neoscan_cloud_cache_v3');
    } catch (e) {}
    state.library = [];
    renderLibrary();
    setupDragAndDrop();
    setupClipboardPasteOCR();
    updateHeaderEngineBadge();

    const initRoomCode = new URLSearchParams(window.location.search).get('room');
    if (initRoomCode) {
        openStudentSubmitModal(initRoomCode);
        return;
    }
    if (tryRestoreFromShareHash()) {
        return;
    }
    loadPreset('cpp_human', false);
    runAnalysis('local');
});

function toggleTheme() {
    const isDark = document.documentElement.classList.toggle('dark');
    try { localStorage.setItem('neoscan_theme', isDark ? 'dark' : 'light'); } catch (e) {}
    lucide.createIcons();
}

function loadLibraryFromStorage() {
    // Локальное хранение отключено: медиатека хранится только в облаке конкретного аккаунта
    state.library = [];
    renderLibrary();
}

function persistLibrary() {
    // Переопределяется в облачной секции Supabase для сохранения только в текущий аккаунт
}

async function clearAccountLibrary() {
    if(accountSwitchPending)return;
    if (!sb || !currentUser) {
        showToast('Войдите в аккаунт для управления своей Медиатекой', 'warning');
        return;
    }
    const teacherAtConfirm=currentProfile?.role==='Преподаватель';
    const question=libraryClearOp?'Повторить предыдущую очистку? Документы, сохранённые после её начала, останутся.':teacherAtConfirm?'Удалить все доступные сохранённые файлы из Медиатеки?':'Удалить доступные файлы? Защищённые копии работ учеников останутся в аккаунте.';
    if (!confirm((globalThis.NeoI18n?.t ? globalThis.NeoI18n.t(question) : question))) return;

    const snap=accountSnapshot(),privilege=privilegedAccessGeneration;
    // Freeze intent at confirmation, not when a retry reaches the queue.
    const attempt=libraryClearOp||{
        fence:{kind:'fence',operation_id:libraryUUID(),include_teacher:teacherAtConfirm},
        op:{kind:'clear',operation_id:libraryUUID(),include_teacher:teacherAtConfirm},
        records:new Map(state.library.map(x=>[x.id,libraryRecordToken(x)])),drafts:new Map(libraryDrafts)
    };
    attempt.op.fence_id=attempt.fence.operation_id;
    libraryClearOp=attempt;
    beginLibraryIntent();invalidateDocumentArtifacts();renderLibrary();
    const keep=item=>!attempt.op.include_teacher&&(item.teacherDerived||protectedLibraryIds.has(item.id));
    return queueLibraryMutation(snap,async()=>{
        if(libraryClearOp!==attempt)return {cancelled:true};
        const teacher=teacherAtConfirm&&privilege===privilegedAccessGeneration&&currentProfile?.role==='Преподаватель';
        try{
            if(attempt.op.include_teacher&&!teacher){libraryClearOp=null;libraryRoleRefresh=snap;return {cancelled:true};}
            await ensureLibraryFence(snap,attempt);
            const [result]=await libraryMutate(snap,[attempt.op]);
            if(result.status!=='cleared')throw Error('Очистка не подтверждена');
            if(!accountSnapshotCurrent(snap))return;
            libraryClearOp=null;
            state.library=visibleLibraryItems(state.library.filter(item=>keep(item)||(Number.isSafeInteger(item.libraryGeneration)?item.libraryGeneration>attempt.cutoff:attempt.records.get(item.id)!==libraryRecordToken(item))));
            for(const [id,draft] of attempt.drafts)if(libraryDrafts.get(id)===draft&&!keep(draft.item))libraryDrafts.delete(id);
            if(!state.library.some(x=>x.id===state.currentDocId)&&!libraryDrafts.has(state.currentDocId))state.currentDocId=null;
            libraryRevision++;renderLibrary();
            showToast(teacher?'Доступные документы удалены':'Доступные документы удалены. Защищённые копии сохраняются.','info');
        }catch(error){if(accountSnapshotCurrent(snap))showToast('Очистка не подтверждена. Повторите её: новые документы будут сохранены.','warning');return {error};}
    });
}

function resetLibraryDefaults() {
    clearAccountLibrary();
}

function renderLibrary() {
    const list = document.getElementById('library-items-list');
    const badge = document.getElementById('library-count-badge');
    const subtitle = document.getElementById('library-subtitle');
    const clearBtn = document.getElementById('library-clear-btn');

    const isAuthed = Boolean(typeof currentUser !== 'undefined' && currentUser);
    const drafts=typeof libraryDrafts==='undefined'?[]:[...libraryDrafts.values()].map(d=>({...d.item,draftStatus:d.status}));
    const displayed=[...drafts,...state.library.filter(x=>!drafts.some(d=>d.id===x.id))];
    if (badge) badge.textContent = isAuthed ? state.library.length : 0;
    if (subtitle) (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(subtitle, isAuthed ? 'Личные файлы аккаунта — в 1 клик' : 'Личная медиатека доступна после входа') : subtitle.textContent = isAuthed ? 'Личные файлы аккаунта — в 1 клик' : 'Личная медиатека доступна после входа');
    if (clearBtn) {
        const pendingClear=typeof libraryClearOp!=='undefined'&&!!libraryClearOp;
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(clearBtn, pendingClear?'Повторить очистку':'Очистить') : clearBtn.textContent=pendingClear?'Повторить очистку':'Очистить');
        clearBtn.classList.toggle('hidden', !isAuthed || (!pendingClear && displayed.length === 0));
    }

    if (!isAuthed) {
        list.innerHTML = `
            <div class="py-10 px-4 text-center space-y-3">
                <div class="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
                    <i data-lucide="lock" class="w-5 h-5"></i>
                </div>
                <div class="space-y-1">
                    <p class="text-xs font-semibold text-slate-700 dark:text-zinc-200"><!--neo-i18n-->Медиатека привязана к аккаунту<!--/neo-i18n--></p>
                    <p class="text-[11px] text-slate-400 dark:text-zinc-500 leading-relaxed"><!--neo-i18n-->Файлы не сохраняются локально в браузере. Войдите, чтобы видеть и сохранять только свои документы.<!--/neo-i18n--></p>
                </div>
                <button type="button" data-on-click="open-account-entry" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-2xs transition"><!--neo-i18n-->Войти в аккаунт<!--/neo-i18n--></button>
            </div>
        `;
        lucide.createIcons();
        return;
    }

    if (!displayed.length) {
        list.innerHTML = `<div class="py-10 px-3 text-center text-xs text-slate-400 dark:text-zinc-500"><!--neo-i18n-->В вашем аккаунте пока нет сохраненных файлов. Загрузите файл, фото или нажмите «В медиатеку».<!--/neo-i18n--></div>`;
        return;
    }

    const iconMap = {
        py: 'file-code', js: 'file-code', ts: 'file-code', cpp: 'terminal', c: 'terminal',
        pas: 'cpu', java: 'file-code', html: 'code', css: 'palette', docx: 'file-text',
        pdf: 'file-spreadsheet', ocr: 'camera', txt: 'align-left'
    };

    list.innerHTML = displayed.map(item => {
        const isActive = item.id === state.currentDocId;
        const icon = Object.hasOwn(iconMap, item.ext) ? iconMap[item.ext] : 'file';
        let scoreBadge = '';
        if (typeof item.lastScore === 'number') {
            const cls = item.lastScore >= 65
                ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                : item.lastScore >= 36
                    ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30';
            scoreBadge = `<span class="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${cls} shrink-0">${item.lastScore}%</span>`;
        }

        return `
            <div data-on-click="select-library-item" data-doc-id="${escapeHtml(item.id)}" class="group cursor-pointer p-2.5 rounded-xl border transition flex items-center justify-between gap-2 ${isActive ? 'bg-indigo-50/70 dark:bg-indigo-500/10 border-indigo-300 dark:border-indigo-500/40' : 'bg-white dark:bg-obsidian-card border-[#E2E8F0] dark:border-obsidian-border hover:bg-slate-50 dark:hover:bg-obsidian-panel'}">
                <div class="flex items-center gap-2.5 min-w-0">
                    <div class="w-8 h-8 rounded-lg bg-slate-100 dark:bg-obsidian-panel text-slate-600 dark:text-zinc-300 flex items-center justify-center shrink-0">
                        <i data-lucide="${icon}" class="w-4 h-4"></i>
                    </div>
                    <div class="min-w-0">
                        <p class="text-xs font-semibold text-slate-800 dark:text-zinc-100 truncate">${escapeHtml(item.name)}</p>
                        <div class="flex items-center gap-1.5 text-[10px] text-slate-400 dark:text-zinc-500">
                            <span class="uppercase font-mono">${escapeHtml(item.ext)}</span>
                            <span>•</span><span>${escapeHtml(item.size)}</span>
                            <span>•</span><span>${escapeHtml(item.time)}</span>
                        </div>
                    </div>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                    ${scoreBadge}
                    ${typeof libraryDeleteOps!=='undefined'&&pendingLibraryDelete(item)?'<span class="text-xs text-amber-500"><!--neo-i18n-->Удаление не подтверждено<!--/neo-i18n--></span>':item.draftStatus==='pending'?"<span class=\"text-xs text-slate-400\"><!--neo-i18n-->Сохранение…<!--/neo-i18n--></span>":item.draftStatus==='failed'?"<span class=\"text-xs text-rose-500\"><!--neo-i18n-->Не подтверждён<!--/neo-i18n--></span><button data-on-click=\"retry-library-save\" data-doc-id=\""+escapeHtml(item.id)+'" class="text-xs text-indigo-500"><!--neo-i18n-->Повторить<!--/neo-i18n--></button>':''}
                    <button data-on-click="delete-library-item" data-doc-id="${escapeHtml(item.id)}" class="opacity-0 group-hover:opacity-100 p-1 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition" title="Удалить из медиатеки / повторить удаление" data-neo-i18n-title="">
                        <i data-lucide="x" class="w-3.5 h-3.5"></i>
                    </button>
                </div>
            </div>
        `;
    }).join('');

    lucide.createIcons();
}

function selectLibraryItem(id) {
    const item = libraryRecord(id);
    if (!item) return;
    if ((item.teacherDerived||protectedLibraryIds.has(item.id)) && currentProfile?.role !== 'Преподаватель') return;
    newWorkspaceDocument();state.teacherDerived=item.teacherDerived===true||protectedLibraryIds.has(item.id);state.currentDocId = item.id;
    state.currentDocName = item.name;
    document.getElementById('source-input').value = item.content;
    document.getElementById('current-doc-name').textContent = item.name;
    switchInputTab('editor');
    handleEditorInput();
    renderLibrary();
    runAnalysis();
}

function deleteLibraryItem(e, id) {
    e.stopPropagation();
    state.library = state.library.filter(x => x.id !== id);
    persistLibrary();
    renderLibrary();
}

function saveCurrentToLibrary() {
    if(accountSwitchPending)return;
    if (!sb || !currentUser) {
        showToast('Войдите в аккаунт, чтобы сохранять файлы в личную Медиатеку', 'warning');
        openAccountEntry();
        return;
    }
    const text = document.getElementById('source-input').value;
    if (!text.trim()) return showToast('Поле редактора пустое — нечего сохранять.', 'warning');
    const run = state.analysisRun, report = state.lastReport;
    const score = run?.finished === true && run.text === text && run.docName === state.currentDocName
        && state.lastAnalyzedText === text && Number.isFinite(report?.aiProbability)
        && report.aiProbability >= 0 && report.aiProbability <= 100 ? report.aiProbability : null;
    beginLibraryIntent();
    const info = detectContentType(text);
    const ext = info.isCode ? info.ext : 'txt';
    const now = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const newItem = {
        id: 'doc_' + Date.now() + '_' + Math.random().toString(36).slice(2),
        teacherDerived:state.teacherDerived===true,
        name: state.currentDocName || `Документ_${state.library.length + 1}.${ext}`,
        ext, size: formatBytes(new Blob([text]).size), time: now, lastScore: score, content: text
    };
    rememberProtectedItems([newItem]);
    state.currentDocId = newItem.id;
    return persistLibrary(accountSnapshot(),[newItem],{notify:true});
}

function loadPreset(key, autoRun = true) {
    const p = PRESETS[key];
    if (!p) return;
    newWorkspaceDocument();state.currentDocId = p.id;
    state.currentDocName = p.name;
    document.getElementById('source-input').value = p.content;
    document.getElementById('current-doc-name').textContent = p.name;
    switchInputTab('editor');
    handleEditorInput();
    renderLibrary();
    if (autoRun) runAnalysis();
}

function clearEditor() {
    newWorkspaceDocument();
    document.getElementById('source-input').value = '';
    state.currentDocId = null;
    state.currentDocName = 'Ввод из редактора'; state.systemDocName = true;
    displayCurrentDocName();
    handleEditorInput();
    renderLibrary();
}

function switchInputTab(tab) {
    ['editor', 'upload', 'ocr'].forEach(t => {
        const panel = document.getElementById(`tab-panel-${t}`);
        const btn = document.getElementById(`tab-btn-${t}`);
        if (t === tab) {
            panel.classList.remove('hidden');
            btn.className = 'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white dark:bg-obsidian-card text-slate-900 dark:text-zinc-50 shadow-2xs transition';
        } else {
            panel.classList.add('hidden');
            btn.className = 'flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 transition';
        }
    });
}

function handleEditorInput(userEdit = false) {
    if(userEdit)invalidateDocumentArtifacts();
    const text = document.getElementById('source-input').value;
    if(userEdit)updateLibraryDraftFromEditor();
    if (userEdit && state.currentDocId?.startsWith('preset_')) {
        state.currentDocId = null;
        state.currentDocName = 'Ввод из редактора'; state.systemDocName = true;
        displayCurrentDocName();
    }
    const run = state.analysisRun;
    if (run && (run.text !== text || run.docName !== state.currentDocName)) {
        state.analysisRun = null;
        state.lastReport = null;
        state.lastAnalyzedText = '';
        document.getElementById('loading-panel').classList.add('hidden');
        document.getElementById('results-section').classList.add('hidden');
    }
    document.getElementById('stat-chars').textContent = text.length.toLocaleString('ru-RU');
    document.getElementById('stat-words').textContent = (text.trim() ? text.trim().split(/\s+/).length : 0).toLocaleString('ru-RU');
    document.getElementById('stat-lines').textContent = (text ? text.split(/\r\n|\r|\n/).length : 0).toLocaleString('ru-RU');
    const info = detectContentType(text);
    (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(document.getElementById('live-type-badge'), info.isCode ? `Код: ${info.lang}` : 'Текст') : document.getElementById('live-type-badge').textContent = info.isCode ? `Код: ${info.lang}` : 'Текст');
}

function setupDragAndDrop() {
    const zone = document.getElementById('drop-zone');
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(ev => {
        zone.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); });
    });
    zone.addEventListener('dragover', () => zone.classList.add('border-indigo-500'));
    zone.addEventListener('dragleave', () => zone.classList.remove('border-indigo-500'));
    zone.addEventListener('drop', e => {
        zone.classList.remove('border-indigo-500');
        if (e.dataTransfer.files?.length) processFiles(e.dataTransfer.files);
    });
}

function handleFilesSelected(e) {
    if (e.target.files?.length) processFiles(e.target.files);
    e.target.value = '';
}

async function processFiles(fileList) {
    const snap=workspaceSnapshot();if(!workspaceSnapshotCurrent(snap))return;
    invalidateDocumentArtifacts();
    let intent=documentSnapshot(), imported=false;
    const saves=[];
    const libraryIntent=beginLibraryIntent();
    const valid=()=>documentSnapshotCurrent(intent)&&libraryIntentCurrent(libraryIntent);
    const batch=snap.uid?beginLibraryMutation():null;
    try {
    for (const file of Array.from(fileList)) {
        if(!valid())return;
        const ext = (file.name.split('.').pop() || 'txt').toLowerCase();
        if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) {
            switchInputTab('ocr');
            const result=await processImageOCR(file,file.name,{libraryIntent,autoAnalyze:false});
            if(!result||!libraryIntentCurrent(libraryIntent)||!documentSnapshotCurrent(result.snapshot))return;
            intent=result.snapshot;imported=imported||result.imported;
            continue;
        }
        let text = '';
        try {
            if (ext === 'docx' && window.mammoth) {
                const buf = await file.arrayBuffer();
                const res = await window.mammoth.extractRawText({ arrayBuffer: buf });
                text = res.value || '';
            } else if (ext === 'pdf' && window.pdfjsLib) {
                text = await extractPdfText(file);
            } else {
                text = await file.text();
            }
        } catch (err) {
            if(!valid())return;
            showToast(`Ошибка чтения ${file.name}: ${err.message}`, 'warning');
            continue;
        }
        if(!valid())return;
        const now = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        const newItem = {
            id: 'file_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
            name: file.name, ext, size: formatBytes(file.size), time: now, lastScore: null, content: text
        };
        if(!valid())return;
        if (sb && currentUser) {
            state.currentDocId = newItem.id;
        } else {
            state.currentDocId = null;
        }
        newWorkspaceDocument();state.currentDocName = newItem.name;
        document.getElementById('source-input').value = text;
        document.getElementById('current-doc-name').textContent = newItem.name;
        imported=true;intent=documentSnapshot();
        if (sb && snap.uid) saves.push(persistLibrary(snap,[newItem]));
        handleEditorInput();renderLibrary();
    }
    if(!valid()||!imported)return;
    renderLibrary();
    switchInputTab('editor');
    handleEditorInput();
    runAnalysis();
    showToast(`Файл «${state.currentDocName}» открыт в редакторе`, 'success');
    await Promise.all(saves);
    } finally {if(batch)endLibraryMutation(batch);}
}

async function extractPdfText(file) {
    const buf = await file.arrayBuffer();
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const pdf = await window.pdfjsLib.getDocument({ data: buf, isEvalSupported: false }).promise;
    let out = '';
    for (let i = 1; i <= Math.min(pdf.numPages, 20); i++) {
        const page = await pdf.getPage(i);
        const content = await page.getTextContent();
        out += content.items.map(it => it.str).join(' ') + '\n\n';
    }
    return out.trim();
}

function setupClipboardPasteOCR() {
    window.addEventListener('paste', e => {
        const items = (e.clipboardData || e.originalEvent?.clipboardData)?.items;
        if (!items) return;

        // Не перехватываем вставку фото в OCR во время экзамена студента
        const studentModalOpen = !document.getElementById('student-exam-view')?.classList.contains('hidden');
        if (studentModalOpen) return;

        // Если открыт кабинет преподавателя — прикрепляем вставленный скриншот к заданию комнаты
        const cabinetOpen = !document.getElementById('cabinet-modal')?.classList.contains('hidden');
        const teacherVisible = !document.getElementById('cab-teacher-section')?.classList.contains('hidden');

        for (const item of items) {
            if (item.type && item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) {
                    if (cabinetOpen && teacherVisible) {
                        e.preventDefault();
                        attachTaskFiles([file]);
                        return;
                    }
                    switchInputTab('ocr');
                    processImageOCR(file, `Скриншот_${new Date().toLocaleTimeString('ru-RU').replace(/:/g, '-')}.png`);
                }
            }
        }
    });
}

function handlePhotoSelected(e) {
    const file = e.target.files?.[0];
    if (file) processImageOCR(file, file.name);
    e.target.value = '';
}

// Clear private workspace state, including rendered report data and previews.
let documentGeneration=0;
function documentSnapshot(){return {account:workspaceSnapshot(),generation:documentGeneration,teacher:state.teacherDerived===true,privileged:privilegedAccessGeneration,text:document.getElementById('source-input')?.value||'',name:state.currentDocName};}
function documentSnapshotCurrent(s){return workspaceSnapshotCurrent(s.account)&&s.generation===documentGeneration&&s.text===(document.getElementById('source-input')?.value||'')&&s.name===state.currentDocName&&(!s.teacher||(currentProfile?.role==='Преподаватель'&&s.privileged===privilegedAccessGeneration));}
function invalidateDocumentArtifacts(){
    if(typeof cancelOcrPreview==='function')cancelOcrPreview();
    documentGeneration++;state.analysisRun=null;state.lastReport=null;state.lastAnalyzedText='';
    for(const id of ['loading-panel','results-section'])document.getElementById(id)?.classList?.add('hidden');
    for(const id of ['author-defense-container','highlighted-segments-container','forensics-3part-container','formatting-metrics-list','formatting-summary-box','lexical-tags-container','reverse-qa-container','xai-factors-container','verdict-description','result-meta-line']){const el=document.getElementById(id);if(el)el.textContent='';}
    if(typeof invalidateSharePayload==='function')invalidateSharePayload();
}
function newWorkspaceDocument(){invalidateDocumentArtifacts();state.teacherDerived=false;state.systemDocName=false;}
function resetPrivateWorkspace({preserveAccount=false}={}){
    globalThis.NeoCollections?.reset();
    newWorkspaceDocument();
    state.analysisRun=null;state.lastReport=null;state.lastAnalyzedText='';state.currentDocId=null;
    state.currentDocName='Ввод из редактора';state.systemDocName=true;if(!preserveAccount){state.library=[];state.config.apiKey='';}state.defenseRotation=0;state.segmentFilter='all';state.shareUrlMode='site';
    if(typeof memoryAnalysisCache!=='undefined')memoryAnalysisCache.clear();
    for(const id of ['source-input','share-url-input','ocr-camera-input','ocr-gallery-input',...(!preserveAccount?['cfg-apikey']:[])]){const el=document.getElementById(id);if(el)el.value='';}
    for(const id of ['current-doc-name','result-engine-badge','result-meta-line','author-defense-container','highlighted-segments-container','forensics-3part-container','formatting-metrics-list','formatting-summary-box','lexical-tags-container','reverse-qa-container','xai-factors-container','verdict-description','verdict-pill','score-number','markers-count-pill','privacy-status-pill','detected-kind-pill','sterility-badge','dist-ai-label','dist-human-label','dist-mixed-label','test-conn-status','qrcode-box','ocr-status-label','ocr-percent-label','stat-chars','stat-words','stat-lines']){const el=document.getElementById(id);if(el)el.textContent='';}
    for(const id of ['results-section','loading-panel','share-modal','ocr-progress-card','settings-modal'])document.getElementById(id)?.classList?.add('hidden');
    const thumb=document.getElementById('ocr-thumb');if(thumb){if(thumb.dataset?.prevObjectUrl){URL.revokeObjectURL(thumb.dataset.prevObjectUrl);delete thumb.dataset.prevObjectUrl;}thumb.removeAttribute?.('src');}
    const name=document.getElementById('current-doc-name');if(name)displayCurrentDocName();
    const live=document.getElementById('live-type-badge');if(live)(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(live, 'Текст') : live.textContent='Текст');
    renderLibrary();
}

function displayCurrentDocName() {
    const el = document.getElementById('current-doc-name');
    if (!el) return;
    if (state.systemDocName && globalThis.NeoI18n?.writeText) NeoI18n.writeText(el, state.currentDocName);
    else el.textContent = state.currentDocName;
}
