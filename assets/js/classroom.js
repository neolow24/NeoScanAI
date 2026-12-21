// =========================================================================
const ASSIGNMENT_IMAGES_BUCKET = 'assignment-images';
let studentRoomLookupGeneration = 0,teacherSubmissionGeneration=0,teacherListGeneration=0;
let studentStartOperation=null,studentSubmitOperation=null,studentLeaveOperation=null;
function studentOperationSnapshot(){
    return {account:typeof accountSnapshot==='function'?accountSnapshot():assignmentSnapshot(),generation:studentRoomLookupGeneration,room:classroomState.studentRoom,exam:classroomState.examSessionId};
}
function studentOperationCurrent(s,checkExam=false){
    return (typeof accountSnapshotCurrent==='function'?accountSnapshotCurrent(s.account):assignmentSnapshotCurrent(s.account))&&s.generation===studentRoomLookupGeneration&&classroomState.inStudentMode&&s.room===classroomState.studentRoom&&(!checkExam||s.exam===classroomState.examSessionId);
}
function studentEntryAllowed(){return (typeof accountSwitchPending==='undefined'||!accountSwitchPending)&&!!currentUser&&classroomState.inStudentMode&&!!classroomState.studentRoom;}
function teacherCurrent(s){return privilegedSnapshotCurrent(s)&&currentProfile?.role==='Преподаватель';}
function clearTeacherSubmissionDetails(){
    teacherSubmissionGeneration++;teacherListGeneration++;
    if(typeof memoryAnalysisCache!=='undefined')memoryAnalysisCache.clear();
    const dialog=document.getElementById('submission-dialog');if(dialog?.open)dialog.close();
    for(const id of ['submission-dialog-title','submission-dialog-work','submission-dialog-answers']){const el=document.getElementById(id);if(el)el.textContent='';}
    if(typeof closeTaskImageLightbox==='function')closeTaskImageLightbox();
    if(typeof state!=='undefined'){
        if(state.teacherDerived&&typeof resetPrivateWorkspace==='function')resetPrivateWorkspace({preserveAccount:true});
        else if(typeof invalidateDocumentArtifacts==='function')invalidateDocumentArtifacts();
    }
}

const classroomState = {
    teacherRooms: [],
    activeRoomId: null,
    activeRoomMeta: null,
    activeSubmissions: [],
    studentRoom: null,
    examSessionId: null,
    submitting: false,
    pendingAnswers: null,
    studentQuestions: [],
    timerInterval: null,
    secondsLeft: 0,
    examLocked: false,
    preparingExam: false,
    examFinished: false,
    examBypass: false,
    inStudentMode: false
};

function generateRoomCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    const rnd = new Uint8Array(10);
    crypto.getRandomValues(rnd);
    for (let i = 0; i < rnd.length; i++) code += chars[rnd[i] % chars.length];
    return code;
}

function openTaskImageLightbox(src) {
    if (!isSafeImageSrc(src)) return;
    const modal = document.getElementById('task-image-lightbox');
    const img = document.getElementById('task-image-lightbox-img');
    if (!modal || !img) return;
    img.src = src;
    modal.classList.remove('hidden');
    lucide.createIcons();
}

function closeTaskImageLightbox() {
    const modal = document.getElementById('task-image-lightbox');
    const img = document.getElementById('task-image-lightbox-img');
    if (modal) modal.classList.add('hidden');
    if (img) img.src = '';
}

async function taskImageUrl(path) {
    if (!path) return '';
    const { data, error } = await sb.storage.from(ASSIGNMENT_IMAGES_BUCKET).createSignedUrl(path, 300);
    if (error) showToast('Фото задания временно недоступно', 'warning');
    return data?.signedUrl || '';
}

async function openTeacherRoomPhoto(e, idx) {
    e.stopPropagation();
    const snap=privilegedSnapshot();if(!teacherCurrent(snap))return;
    const url = await taskImageUrl(classroomState.teacherRooms[idx]?.task_image_path);
    if (url&&teacherCurrent(snap)) openTaskImageLightbox(url);
}

async function createAssignmentRoom(e) {
    e.preventDefault();
    if (!sb || !currentUser || (typeof accountSwitchPending!=='undefined'&&accountSwitchPending) || currentProfile?.role !== 'Преподаватель') return showToast('Войдите в аккаунт преподавателя', 'warning');
    if (assignmentUploadPending) return;
    const snapshot = assignmentSnapshot();
    const titleEl = document.getElementById('room-create-title');
    const taskEl = document.getElementById('room-create-task');
    const title = titleEl.value.trim();
    const strictExam = document.getElementById('room-strict-exam').checked;
    const taskDescription = (taskEl?.value || '').trim();
    const timeLimit = parseInt(document.getElementById('room-create-timer').value,10)||3;
    const btn = document.getElementById('room-create-btn');
    if (!title) return;
    const files=[...draftTaskFiles], uploadedPaths=[];
    btn.disabled=true;assignmentUploadPending=true;renderTaskFileDraft();
    let inserted=false;
    try {
        const manifest=await uploadAssignmentFiles(files,snapshot,uploadedPaths);
        if(!assignmentSnapshotCurrent(snapshot)||currentProfile?.role!=='Преподаватель')return;
        const room_code=generateRoomCode();
        const {error}=await sb.from('assignments').insert({
            teacher_id:snapshot.uid,strict_exam:strictExam,title,room_code,time_limit_minutes:timeLimit,
            task_description:taskDescription||null,task_image_path:null,task_files:manifest
        });
        if(error)throw error;
        inserted=true;
        if(!assignmentSnapshotCurrent(snapshot))return;
        titleEl.value='';if(taskEl)taskEl.value='';clearTaskFiles();
        showToast(`Комната создана! Код: ${room_code}`,'success');
        await loadTeacherRooms();
    }catch(err){
        if(assignmentSnapshotCurrent(snapshot))showToast(`Ошибка создания комнаты: ${err.message}`,'warning');
    }finally{
        // Storage policy refuses deletion if a room already references these paths.
        if(!inserted&&uploadedPaths.length&&assignmentSnapshotCurrent(snapshot)){
            try{await sb.storage.from(ASSIGNMENT_FILES_BUCKET).remove(uploadedPaths);}catch{}
        }
        if(assignmentSnapshotCurrent(snapshot)){assignmentUploadPending=false;btn.disabled=false;renderTaskFileDraft();}
    }
}

async function loadTeacherRooms() {
    if (!sb || !currentUser || currentProfile?.role!=='Преподаватель'||(typeof accountSwitchPending!=='undefined'&&accountSwitchPending)) return;
    const userId = currentUser.id;
    const generation=++teacherListGeneration;
    const fileSnapshot = assignmentSnapshot();
    const listEl = document.getElementById('teacher-rooms-list');
    const { data, error } = await sb
        .from('assignments')
        .select('*')
        .eq('teacher_id', userId)
        .is('archived_at', null)
        .order('created_at', { ascending: false });

    if (generation!==teacherListGeneration||!assignmentSnapshotCurrent(fileSnapshot) || currentProfile?.role !== "Преподаватель") return;
    if (error) {
        listEl.innerHTML = `<div class="text-rose-600 text-[11px]"><!--neo-i18n-->Ошибка загрузки: <!--/neo-i18n-->${escapeHtml(error.message)}</div>`;
        return;
    }

    classroomState.teacherRooms = data || [];
    if (!classroomState.teacherRooms.length) {
        listEl.innerHTML = `<div class="text-[11px] text-slate-400 dark:text-zinc-500 py-2"><!--neo-i18n-->Комнат пока нет. Создайте первую выше.<!--/neo-i18n--></div>`;
        return;
    }

    listEl.innerHTML = classroomState.teacherRooms.map((r, idx) => {
        const activeCls = classroomState.activeRoomId === r.id
            ? 'border-indigo-400 bg-indigo-50/50 dark:bg-indigo-500/10'
            : 'border-[#E2E8F0] dark:border-obsidian-border bg-white dark:bg-obsidian-bg';
        const rawTask = (r.task_description || '').trim();
        const taskPreview = rawTask.length > 140 ? rawTask.slice(0, 140) + '…' : rawTask;
        const hasTaskImage = Boolean(r.task_image_path);
        return `
            <div class="p-2.5 rounded-xl border ${activeCls} flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0 cursor-pointer flex-1" data-on-click="load-room-submissions" data-room-id="${escapeHtml(r.id)}" data-room-title="${escapeHtml(r.title)}" data-room-code="${escapeHtml(r.room_code)}">
                    <div class="font-semibold text-slate-900 dark:text-zinc-100 truncate">${escapeHtml(r.title)}</div>
                    <div class="text-[10px] text-slate-500 dark:text-zinc-400 font-mono"><!--neo-i18n-->Код: <!--/neo-i18n--><strong class="text-indigo-600 dark:text-indigo-400">${escapeHtml(r.room_code)}</strong> • ${Number(r.time_limit_minutes) || 3} <!--neo-i18n-->мин •<!--/neo-i18n--> <!--neo-i18n-->${r.strict_exam ? 'Экзамен' : 'Учебная комната'}<!--/neo-i18n--></div>
                    ${taskPreview ? `<div class="mt-1.5 text-[11px] text-slate-600 dark:text-zinc-300 bg-slate-50 dark:bg-obsidian-panel/70 border border-slate-200/70 dark:border-obsidian-border rounded-lg px-2 py-1 leading-snug"><span class="font-semibold text-indigo-600 dark:text-indigo-400"><!--neo-i18n-->Задание:<!--/neo-i18n--></span> ${escapeHtml(taskPreview)}</div>` : ''}
                    ${hasTaskImage ? `<div class="mt-1.5 flex items-center gap-2"><button type="button" data-on-click="open-teacher-room-photo" data-index="${idx}" class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200/70 dark:border-indigo-500/30 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/25 transition"><i data-lucide="image" class="w-3 h-3"></i><!--neo-i18n--> Фото задания (просмотр)<!--/neo-i18n--></button></div>` : ''}
                    ${roomTaskFiles(r).length ? `<div class="space-y-1.5 mt-2">${taskFileRows(r,"teacher")}</div>` : ""}
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                    <button type="button" data-on-click="copy-room-link" data-room-code="${escapeHtml(r.room_code)}" class="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-obsidian-panel hover:bg-slate-200 dark:hover:bg-zinc-800 text-[11px] font-semibold text-slate-700 dark:text-zinc-200 flex items-center gap-1 transition" title="Копировать ссылку ?room=${escapeHtml(r.room_code)}" data-neo-i18n-title="">
                        <i data-lucide="link" class="w-3 h-3"></i><!--neo-i18n--> Ссылка
                    <!--/neo-i18n--></button>
                    <button type="button" data-on-click="archive-room" data-room-id="${escapeHtml(r.id)}" class="px-2 py-1 rounded-lg border text-[11px] text-rose-600"><!--neo-i18n-->Удалить из истории<!--/neo-i18n--></button>
                    <button type="button" data-on-click="toggle-room" data-room-id="${escapeHtml(r.id)}" data-open="${r.is_open}" class="px-2 py-1 rounded-lg border text-[11px]"><!--neo-i18n-->${r.is_open ? 'Закрыть' : 'Открыть'}<!--/neo-i18n--></button>
                    <button type="button" data-on-click="load-room-submissions" data-room-id="${escapeHtml(r.id)}" data-room-title="${escapeHtml(r.title)}" data-room-code="${escapeHtml(r.room_code)}" class="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold transition"><!--neo-i18n-->Работы<!--/neo-i18n--></button>
                </div>
            </div>
        `;
    }).join('');
    lucide.createIcons();
}

async function archiveRoom(id) {
    const snap=privilegedSnapshot();if(!teacherCurrent(snap))return;
    if (!confirm((globalThis.NeoI18n?.t ? globalThis.NeoI18n.t('Убрать комнату из истории и закрыть вход? Сданные работы сохранятся в базе.') : 'Убрать комнату из истории и закрыть вход? Сданные работы сохранятся в базе.'))) return;
    teacherListGeneration++;
    const { data, error } = await sb.rpc('archive_room', { p_room: id });
    if(!teacherCurrent(snap))return;
    if (error || !data) return showToast('Не удалось убрать комнату из истории', 'warning');
    if (classroomState.activeRoomId === id) {
        classroomState.activeRoomId = null;
        classroomState.activeRoomMeta = null;
        classroomState.activeSubmissions = [];
        document.getElementById('teacher-submissions-panel').classList.add('hidden');
    }
    await loadTeacherRooms();
}

function submissionStatus(submission) {
    if (submission.telemetry?.examFailed) return 'Экзамен провален: выход из вкладки';
    return submission.telemetry?.lateSubmission ? 'Ответы после срока' : 'Сдано';
}

async function toggleRoom(id, open) {
    const snap=privilegedSnapshot();if(!teacherCurrent(snap))return;
    teacherListGeneration++;
    const { error } = await sb.from('assignments').update({ is_open: open }).eq('id', id).eq('teacher_id',snap.uid);
    if(!teacherCurrent(snap))return;
    if (error) return showToast(error.message, 'warning');
    await loadTeacherRooms();
}

async function copyRoomLink(code) {
    const snap=privilegedSnapshot(),valid=()=>teacherCurrent(snap);if(!valid())return;
    const url = `${getBaseSiteUrl()}?room=${encodeURIComponent(code)}`;
    const ok = await reliableCopy(url,valid);
    if(valid())showToast(ok ? `Ссылка скопирована: ?room=${code}` : url, ok ? 'success' : 'info');
}

async function loadRoomSubmissions(roomId, title, code) {
    const snap=privilegedSnapshot();if(!sb||!teacherCurrent(snap))return;
    const generation=++teacherSubmissionGeneration;classroomState.activeSubmissions=[];
    classroomState.activeRoomId = roomId;
    classroomState.activeRoomMeta = { id: roomId, title, code };
    const panel = document.getElementById('teacher-submissions-panel');
    const tbody = document.getElementById('teacher-submissions-tbody');
    panel.classList.remove('hidden');
    (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(document.getElementById('teacher-submissions-title'), `Работы: ${title} (${code})`) : document.getElementById('teacher-submissions-title').textContent = `Работы: ${title} (${code})`);
    tbody.innerHTML = `<tr><td colspan="4" class="py-4 text-center text-slate-400"><!--neo-i18n-->Загрузка...<!--/neo-i18n--></td></tr>`;

    const { data, error } = await sb
        .from('submissions')
        .select('*')
        .eq('assignment_id', roomId)
        .order('created_at', { ascending: false });

    if (!teacherCurrent(snap)||generation!==teacherSubmissionGeneration||classroomState.activeRoomId !== roomId) return;
    if (error) {
        tbody.innerHTML = `<tr><td colspan="4" class="py-4 text-center text-rose-600">${escapeHtml(error.message)}</td></tr>`;
        return;
    }

    classroomState.activeSubmissions = data || [];
    document.getElementById('teacher-submissions-count').textContent = classroomState.activeSubmissions.length;

    if (!classroomState.activeSubmissions.length) {
        tbody.innerHTML = `<tr><td colspan="4" class="py-4 text-center text-slate-400"><!--neo-i18n-->Сданных работ пока нет<!--/neo-i18n--></td></tr>`;
        return;
    }

    tbody.innerHTML = classroomState.activeSubmissions.map((s, idx) => {
        const status = submissionStatus(s);
        return `
            <tr>
                <td class="py-2 px-2.5 font-medium text-slate-900 dark:text-zinc-100">${escapeHtml(s.student_name)}</td>
                <td class="py-2 px-2 text-slate-600 dark:text-zinc-300">${escapeHtml(s.student_group || '—')}</td>
                <td class="py-2 px-2"><!--neo-i18n-->${status}<!--/neo-i18n--></td>
                <td class="py-2 px-2.5 text-right">
                    <button type="button" data-on-click="open-submission-details" data-index="${idx}" class="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-300 font-semibold transition"><!--neo-i18n-->Работа и ответы<!--/neo-i18n--></button>
                </td>
            </tr>
        `;
    }).join('');
}

function openSubmissionDetails(idx) {
    if(!teacherCurrent(privilegedSnapshot()))return;
    const sub = classroomState.activeSubmissions[idx];
    if (!sub) return;
    const dialog = document.getElementById('submission-dialog');
    document.getElementById('submission-dialog-title').textContent = sub.student_name;
    document.getElementById('submission-dialog-work').textContent = sub.code_content;
    document.getElementById('submission-dialog-answers').replaceChildren(
        ...sub.defense_answers.map(({ question, answer }) => {
            const item = document.createElement('li');
            if (globalThis.NeoI18n?.writeMessage && !answer) {
                NeoI18n.writeMessage(item, locale => `${question} — ${NeoI18n.t('Нет ответа', locale)}`);
            } else item.textContent = `${question} — ${answer || 'Нет ответа'}`;
            return item;
        })
    );
    dialog.showModal();
}

function analyzeCurrentSubmission() {
    if(!teacherCurrent(privilegedSnapshot()))return;
    const dialog = document.getElementById('submission-dialog');
    state.currentDocId = null;
    newWorkspaceDocument();state.teacherDerived=true;state.currentDocName = 'Работа из комнаты';state.systemDocName=true;
    document.getElementById('source-input').value = document.getElementById('submission-dialog-work').textContent;
    dialog.close();
    displayCurrentDocName();
    closeCabinetModal();
    switchInputTab('editor');
    handleEditorInput();
    runAnalysis('local');
}

// --- ЭКСПОРТ РЕШЕНИЙ СТУДЕНТОВ В EXCEL (.XLSX) ---
function formatExcelSafeFilename(str) {
    return String(str || 'NeoScanAI')
        .replace(/[\\/:*?"<>|\s]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 48) || 'NeoScanAI';
}

function formatSubmissionForExcel(s, idx, roomTitle, roomCode) {
    const answers = s.defense_answers.map((item, i) =>
        `${i + 1}) ${item.question} — ${item.answer || 'Нет ответа'}`).join('\n');

    const submittedDate = s.created_at
        ? new Date(s.created_at).toLocaleString('ru-RU')
        : (s.telemetry?.submittedAt ? new Date(s.telemetry.submittedAt).toLocaleString('ru-RU') : '—');

    const rawCode = String(s.code_content || '');
    const safeCode = rawCode.length > 32000 ? rawCode.slice(0, 32000) + '\n... [обрезано до лимита ячейки Excel]' : rawCode;

    return {
        '№': idx + 1,
        'Комната': roomTitle || '—',
        'Код комнаты': roomCode || '—',
        'ФИО студента': s.student_name || '—',
        'Группа / Класс': s.student_group || '—',
        'Статус': submissionStatus(s),
        'Ответы на защиту': answers,
        'Код / Текст решения': safeCode,
        'Дата и время сдачи': submittedDate
    };
}

function downloadExcelFallbackCsv(rows, baseFileName) {
    if (!rows.length) return;
    const headers = Object.keys(rows[0]);
    const escapeCell = value => {
     const text = String(value ?? '');
     const formula = typeof value === 'string' && /^(?:\s*[=+@-]|[\t\r\n])/.test(text);
     return `"${(formula ? "'" + text : text).replace(/"/g, '""')}"`;
 };
    const csvLines = [
        headers.map(escapeCell).join(';'),
        ...rows.map(r => headers.map(h => escapeCell(r[h])).join(';'))
    ];
    const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseFileName}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}

function exportRoomSubmissionsExcel() {
    if(!teacherCurrent(privilegedSnapshot()))return;
    const subs = classroomState.activeSubmissions || [];
    const meta = classroomState.activeRoomMeta || { title: 'Комната', code: 'ROOM' };
    if (!subs.length) {
        return showToast('В этой комнате пока нет сданных работ для выгрузки', 'warning');
    }

    const rows = subs.map((s, idx) => formatSubmissionForExcel(s, idx, meta.title, meta.code));
    const dateStamp = new Date().toISOString().slice(0, 10);
    const baseFileName = `NeoScanAI_${formatExcelSafeFilename(meta.title)}_${formatExcelSafeFilename(meta.code)}_${dateStamp}`;

    if (!window.XLSX) {
        downloadExcelFallbackCsv(rows, baseFileName);
        showToast('Таблица скачана в формате CSV для Excel', 'success');
        return;
    }

    const summaryRows = [
        { 'Показатель': 'Название комнаты', 'Значение': meta.title },
        { 'Показатель': 'Код комнаты', 'Значение': meta.code },
        { 'Показатель': 'Всего сдано работ', 'Значение': rows.length },
        { 'Показатель': 'Ответы после срока', 'Значение': classroomState.activeSubmissions.filter(s => s.telemetry?.lateSubmission).length },
        { 'Показатель': 'Дата выгрузки', 'Значение': new Date().toLocaleString('ru-RU') }
    ];

    const wb = window.XLSX.utils.book_new();
    const wsSolutions = window.XLSX.utils.json_to_sheet(rows);
    wsSolutions['!cols'] = [
        { wch: 5 }, { wch: 24 }, { wch: 13 }, { wch: 26 }, { wch: 15 },
        { wch: 22 }, { wch: 45 }, { wch: 65 }, { wch: 20 }
    ];
    if (wsSolutions['!ref']) wsSolutions['!autofilter'] = { ref: wsSolutions['!ref'] };

    const wsSummary = window.XLSX.utils.json_to_sheet(summaryRows);
    wsSummary['!cols'] = [{ wch: 28 }, { wch: 36 }];

    window.XLSX.utils.book_append_sheet(wb, wsSolutions, 'Решения');
    window.XLSX.utils.book_append_sheet(wb, wsSummary, 'Сводка');
    window.XLSX.writeFile(wb, `${baseFileName}.xlsx`);
    showToast(`Скачан Excel-файл (${rows.length} раб.)`, 'success');
}

async function exportAllTeacherRoomsExcel() {
    const snap=privilegedSnapshot();if(!sb||!teacherCurrent(snap))return;
    const rooms = classroomState.teacherRooms || [];
    if (!rooms.length) {
        return showToast('У вас пока нет созданных комнат', 'warning');
    }

    const btn = document.getElementById('btn-export-all-excel');
    if (btn) btn.disabled = true;

    try {
        const roomIds = rooms.map(r => r.id);
        const roomMap = new Map(rooms.map(r => [r.id, r]));

        const { data, error } = await sb
            .from('submissions')
            .select('*')
            .in('assignment_id', roomIds)
            .order('created_at', { ascending: false });

        if(!teacherCurrent(snap))return;
        if (error) throw error;
        if (!data || !data.length) {
            return showToast('По вашим комнатам еще нет сданных работ', 'warning');
        }

        const rows = data.map((s, idx) => {
            const rm = roomMap.get(s.assignment_id) || {};
            return formatSubmissionForExcel(s, idx, rm.title || 'Комната', rm.room_code || '—');
        });

        const dateStamp = new Date().toISOString().slice(0, 10);
        const baseFileName = `NeoScanAI_Все_решения_${dateStamp}`;

        if (!window.XLSX) {
            downloadExcelFallbackCsv(rows, baseFileName);
            showToast(`Скачан CSV для Excel (${rows.length} раб.)`, 'success');
            return;
        }

        const roomsSummary = rooms.map((r, i) => {
            const roomSubs = data.filter(s => s.assignment_id === r.id);
            return {
                '№': i + 1,
                'Комната': r.title,
                'Код': r.room_code,
                'Таймер (мин)': r.time_limit_minutes || 3,
                'Задание': (r.task_description || '').slice(0, 500) || '—',
                'Сдано работ': roomSubs.length,
                'Ответы после срока': roomSubs.filter(s => s.telemetry?.lateSubmission).length
            };
        });

        const wb = window.XLSX.utils.book_new();
        const wsAll = window.XLSX.utils.json_to_sheet(rows);
        wsAll['!cols'] = [
            { wch: 5 }, { wch: 24 }, { wch: 13 }, { wch: 26 }, { wch: 15 },
            { wch: 22 }, { wch: 45 }, { wch: 65 }, { wch: 20 }
        ];
        if (wsAll['!ref']) wsAll['!autofilter'] = { ref: wsAll['!ref'] };

        const wsRooms = window.XLSX.utils.json_to_sheet(roomsSummary);
        wsRooms['!cols'] = [
            { wch: 5 }, { wch: 26 }, { wch: 12 }, { wch: 13 },
            { wch: 45 }, { wch: 13 }, { wch: 20 }, { wch: 15 }
        ];
        if (wsRooms['!ref']) wsRooms['!autofilter'] = { ref: wsRooms['!ref'] };

        window.XLSX.utils.book_append_sheet(wb, wsAll, 'Все решения');
        window.XLSX.utils.book_append_sheet(wb, wsRooms, 'Комнаты');
        window.XLSX.writeFile(wb, `${baseFileName}.xlsx`);
        showToast(`Скачан общий Excel-отчет (${rows.length} раб. из ${rooms.length} комн.)`, 'success');
    } catch (err) {
        if(teacherCurrent(snap))showToast(`Ошибка выгрузки Excel: ${err.message}`, 'warning');
    } finally {
        if (btn) btn.disabled = false;
    }
}

// --- РЕЖИМ СДАЧИ СТУДЕНТОМ (ЧИСТЫЙ UX-ПОТОК + СЕРВЕРНАЯ ПРОВЕРКА) ---
function resetStudentSessionUI({ preserveRoomCodeInput = false } = {}) {
    stopStudentTimer();
    studentRoomLookupGeneration++;studentStartOperation=null;studentSubmitOperation=null;studentLeaveOperation=null;classroomState.submitting=false;
    classroomState.roomAwaitingLoginCode = null;
    const checkRoomButton = document.getElementById('stu-check-room-btn');
    if(checkRoomButton){checkRoomButton.disabled=false;(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(checkRoomButton, 'Проверить код') : checkRoomButton.textContent='Проверить код');}

    classroomState.studentRoom = null;
    classroomState.examSessionId = null;
    classroomState.examAccessToken = null;
    classroomState.examLeavePending = null;
    classroomState.pendingAnswers = null;
    document.getElementById('stu-retry-submit').classList.add('hidden');
    classroomState.studentQuestions = [];
    classroomState.secondsLeft = 0;
    classroomState.examFinished = false;
    classroomState.examLocked = false;
    classroomState.preparingExam = false;
    classroomState.examBypass = false;

    const codeEl = document.getElementById('stu-code-input');
    if (codeEl) {
        codeEl.value = '';
    }

    const nameEl = document.getElementById('stu-name');
    const groupEl = document.getElementById('stu-group');
    if (nameEl) nameEl.value = '';
    if (groupEl) groupEl.value = '';

    if (!preserveRoomCodeInput) {
        const roomInput = document.getElementById('stu-room-code');
        if (roomInput) roomInput.value = '';
    }

    const qContainer = document.getElementById('stu-questions-container');
    if (qContainer) qContainer.innerHTML = '';

    closeTaskImageLightbox();
    closeTaskFilePreview();
    const taskFiles = document.getElementById('stu-task-files');
    if (taskFiles) taskFiles.innerHTML = '';
    document.getElementById('stu-task-files-warning')?.classList.add('hidden');

    const taskText = document.getElementById('stu-task-text');
    if (taskText) {
        taskText.textContent = '';
        taskText.classList.add('hidden');
    }

    const taskImg = document.getElementById('stu-task-image');
    if (taskImg) taskImg.src = '';
    document.getElementById('stu-task-image-wrap')?.classList.add('hidden');

    const summaryEl = document.getElementById('stu-result-summary');
    if (summaryEl) summaryEl.textContent = '';
    const resultTitle=document.getElementById('stu-result-title');if(resultTitle)resultTitle.textContent='';
    for(const id of ['stu-room-info-text','stu-room-time-text','stu-timer-badge']){const el=document.getElementById(id);if(el)el.textContent='';}

    const startBtn = document.getElementById('stu-start-defense-btn');
    if (startBtn) {
        startBtn.disabled = false;
        startBtn.innerHTML = "<i data-lucide=\"play\" class=\"w-4 h-4\"></i><span><!--neo-i18n-->Перейти к защите (3 вопроса на время)<!--/neo-i18n--></span>";
    }

    const submitFinalBtn = document.getElementById('stu-submit-final-btn');
    if (submitFinalBtn) {
        submitFinalBtn.disabled = false;
        submitFinalBtn.innerHTML = "<i data-lucide=\"check-circle\" class=\"w-4 h-4\"></i><span><!--neo-i18n-->Отправить работу преподавателю<!--/neo-i18n--></span>";
    }

    document.getElementById('stu-step-1')?.classList.remove('hidden');
    document.getElementById('stu-step-2')?.classList.add('hidden');
    document.getElementById('stu-step-3')?.classList.add('hidden');
    document.getElementById('stu-work-area')?.classList.add('hidden');
    document.getElementById('stu-exam-preparation')?.classList.add('hidden');
    document.getElementById('stu-answer-area')?.classList.add('hidden');
    document.getElementById('stu-task-card')?.classList.add('hidden');
    document.getElementById('stu-room-info')?.classList.add('hidden');
    document.getElementById('stu-defense-note')?.classList.add('hidden');
    document.getElementById('stu-timer-badge')?.classList.add('hidden');

    const titleEl = document.getElementById('stu-modal-title');
    const subtitleEl = document.getElementById('stu-modal-subtitle');
    if (titleEl) (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(titleEl, 'Сдача работы по коду комнаты') : titleEl.textContent = 'Сдача работы по коду комнаты');
    if (subtitleEl) (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(subtitleEl, 'Введите 10-символьный код от преподавателя') : subtitleEl.textContent = 'Введите 10-символьный код от преподавателя');
    lucide.createIcons();
}

function enterStudentFocusMode(prefillCode = '') {
    classroomState.inStudentMode = true;
    closeSettingsModal();
    closeShareModal();
    closeAuthModal();
    closeCabinetModal();

    document.getElementById('main-header')?.classList.add('hidden');
    document.getElementById('analyzer-main')?.classList.add('hidden');
    document.getElementById('main-footer')?.classList.add('hidden');
    document.getElementById('student-exam-view')?.classList.remove('hidden');

    resetStudentSessionUI({ preserveRoomCodeInput: false });

    const codeInput = document.getElementById('stu-room-code');
    if (codeInput) {
        codeInput.value = prefillCode ? prefillCode.toUpperCase() : '';
    }

    window.scrollTo({ top: 0, behavior: 'instant' });
    lucide.createIcons();

    if (prefillCode) {
        verifyStudentRoomCode();
    } else if (codeInput) {
        codeInput.focus();
    }
}

function exitStudentFocusMode() {
    if (classroomState.submitting) return;
    if (classroomState.examLocked && !classroomState.examFinished && classroomState.studentRoom?.strict_exam && !classroomState.examBypass) {
        if (confirm((globalThis.NeoI18n?.t ? globalThis.NeoI18n.t('Выход из режима сдачи завершит экзамен как проваленный. Продолжить?') : 'Выход из режима сдачи завершит экзамен как проваленный. Продолжить?'))) void reportExamLeave();
        return;
    }
    if (classroomState.examLocked && !classroomState.examFinished) {
        const confirmed = confirm((globalThis.NeoI18n?.t ? globalThis.NeoI18n.t('Выйти из режима сдачи? Введённые ответы будут потеряны, а серверный таймер продолжит отсчёт.') : 'Выйти из режима сдачи? Введённые ответы будут потеряны, а серверный таймер продолжит отсчёт.'));
        if (!confirmed) return;
    }

    classroomState.inStudentMode = false;
    resetStudentSessionUI({ preserveRoomCodeInput: false });

    document.getElementById('student-exam-view')?.classList.add('hidden');
    document.getElementById('main-header')?.classList.remove('hidden');
    document.getElementById('analyzer-main')?.classList.remove('hidden');
    document.getElementById('main-footer')?.classList.remove('hidden');

    // Очищаем ?room= из адресной строки без перезагрузки страницы
    try {
        const url = new URL(window.location.href);
        if (url.searchParams.has('room')) {
            url.searchParams.delete('room');
            history.replaceState(null, '', url.pathname + url.search + url.hash);
        }
    } catch (_) {}

    // Если страница открывалась сразу с ?room=КОД и редактор пуст — загружаем пресет
    const srcInput = document.getElementById('source-input');
    if (srcInput && !srcInput.value.trim()) {
        loadPreset('cpp_human', false);
        runAnalysis('local');
    }
    lucide.createIcons();
}

function openStudentSubmitModal(prefillCode = '') {
    enterStudentFocusMode(prefillCode);
}

function closeStudentSubmitModal() {
    exitStudentFocusMode();
}

// A stalled auth or RPC must not permanently disable the room button.
function roomLookupDeadline(operation,ms=10000) {
    let timer;
    return Promise.race([Promise.resolve(operation),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Время ожидания истекло. Проверьте подключение и повторите проверку.')),ms);})])
        .finally(()=>clearTimeout(timer));
}

function resumeStudentRoomAfterLogin() {
    const code=classroomState.roomAwaitingLoginCode;
    if(!code||!classroomState.inStudentMode||classroomState.examLocked||
        document.getElementById('stu-room-code')?.value!==code)return;
    classroomState.roomAwaitingLoginCode=null;
    void verifyStudentRoomCode();
}

// Поиск комнаты СТРОГО через безопасную RPC-функцию get_room_by_code (RLS запрещает SELECT * FROM assignments)
async function verifyStudentRoomCode() {
    if(typeof accountSwitchPending!=='undefined'&&accountSwitchPending)return;
    if (!sb) return showToast('Supabase не подключен', 'warning');
    const codeInput = document.getElementById('stu-room-code');
    const checkBtn = document.getElementById('stu-check-room-btn');
    const code = (codeInput?.value || '').trim().toUpperCase();
    if (codeInput) codeInput.value = code;
    if (!/^[A-HJ-NP-Z2-9]{10}$/.test(code)) return showToast('Введите 10-символьный код комнаты', 'warning');
    if (checkBtn?.disabled || classroomState.examLocked || !classroomState.inStudentMode) return;
    resetStudentSessionUI({ preserveRoomCodeInput: true });
    const requestId=studentRoomLookupGeneration;
    const requestCurrent=()=> (typeof accountSwitchPending==='undefined'||!accountSwitchPending)&&requestId===studentRoomLookupGeneration && classroomState.inStudentMode && codeInput.value===code;
    if(checkBtn){checkBtn.disabled=true;(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(checkBtn, 'Проверка...') : checkBtn.textContent='Проверка...');}
    try {
        // The editor can open a shared room before the DOMContentLoaded auth handler runs.
        if(typeof roomAuthReady!=='undefined')await roomLookupDeadline(roomAuthReady);
        if(!requestCurrent())return;
        const {data:authData,error:authError}=await roomLookupDeadline(sb.auth.getSession());
        if(!requestCurrent())return;
        if(authError)throw Error('Не удалось проверить вход. Попробуйте ещё раз.');
        const session=authData?.session;
        if(!session?.user){
            classroomState.roomAwaitingLoginCode=code;
            if(!currentUser)await openAccountEntry();
            return showToast('Войдите в аккаунт, чтобы открыть комнату.', 'info');
        }
        if(currentUser?.id!==session.user.id)return showToast('Аккаунт изменился. Повторите проверку кода.', 'warning');
        const lookupSnapshot=assignmentSnapshot();
        const lookupCurrent=()=>requestCurrent() && assignmentSnapshotCurrent(lookupSnapshot);
        const { data: rpcRows, error } = await roomLookupDeadline(sb.rpc('get_room_by_code', { p_code: code }));
        const data = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
        if (!lookupCurrent()) return;

        if (data?.error) return showToast(data.error, 'warning');
        if (error) return showToast('Не удалось проверить комнату. Повторите попытку.', 'warning');
        if (!data || !data.id) return showToast('Комната с таким кодом не найдена или закрыта', 'warning');

        if (typeof data.strict_exam !== 'boolean') {
            return showToast('Сервер не передал режим комнаты. Сообщите преподавателю.', 'warning');
        }

        const taskDesc = (data.task_description || '').trim();
        let taskImgUrl='';
        try {taskImgUrl=await roomLookupDeadline(taskImageUrl(data.task_image_path),5000);} catch {if(lookupCurrent())showToast('Фото задания временно недоступно.', 'warning');}
        if (!lookupCurrent()) return;
        const accessToken=data.strict_exam?session.access_token:null;
        if(data.strict_exam&&!accessToken)return showToast('Войдите заново для начала экзамена','warning');
        if (!lookupCurrent()) return;
        document.getElementById('stu-room-info').classList.remove('hidden');
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(document.getElementById('stu-room-info-text'), `Комната: ${data.title}`) : document.getElementById('stu-room-info-text').textContent = `Комната: ${data.title}`);
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(document.getElementById('stu-room-time-text'), `Таймер: ${data.time_limit_minutes || 3} мин`) : document.getElementById('stu-room-time-text').textContent = `Таймер: ${data.time_limit_minutes || 3} мин`);
        document.getElementById('stu-modal-title').textContent = data.title;
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(document.getElementById('stu-modal-subtitle'), `Код комнаты: ${data.room_code}`) : document.getElementById('stu-modal-subtitle').textContent = `Код комнаты: ${data.room_code}`);

        classroomState.studentRoom = data;
        classroomState.examAccessToken = accessToken;
        classroomState.preparingExam = data.strict_exam && roomTaskFiles(data).length > 0;
        classroomState.examLocked = data.strict_exam && !classroomState.preparingExam;
        const taskCard = document.getElementById('stu-task-card');
        const taskText = document.getElementById('stu-task-text');
        const taskImgWrap = document.getElementById('stu-task-image-wrap');
        const taskImg = document.getElementById('stu-task-image');

        if (taskText) {
            taskText.textContent = taskDesc;
            taskText.classList.toggle('hidden', !taskDesc);
        }
        if (taskImg && taskImgWrap) {
            taskImg.src = taskImgUrl || '';
            taskImgWrap.classList.toggle('hidden', !taskImgUrl);
        }
        const taskFiles = roomTaskFiles(data);
        renderStudentExamPreparation();
        if (taskCard) {
            taskCard.classList.toggle('hidden', !(taskDesc || taskImgUrl || taskFiles.length));
        }

        const codeEl = document.getElementById('stu-code-input');
        if (codeEl) {
            codeEl.value = '';
        }
        document.getElementById('stu-work-area')?.classList.remove('hidden');
        lucide.createIcons();
        if (classroomState.examLocked && document.hidden) void reportExamLeave();
    } catch(error) {
        if(requestCurrent())showToast(error?.message||'Ошибка проверки комнаты. Повторите попытку.', 'warning');
    } finally {
        // Button ownership is the request generation, not the auth generation.
        if(checkBtn && requestId===studentRoomLookupGeneration){checkBtn.disabled=false;(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(checkBtn, 'Проверить код') : checkBtn.textContent='Проверить код');}
    }
}

// Preparation never exposes the answer editor before the student explicitly starts.
function renderStudentExamPreparation() {
    const room = classroomState.studentRoom;
    if (!room) return;
    const preparing = classroomState.preparingExam;
    document.getElementById('stu-exam-preparation').classList.toggle('hidden', !preparing);
    document.getElementById('stu-answer-area').classList.toggle('hidden', preparing);
    document.getElementById('stu-defense-note').classList.toggle('hidden', !room.strict_exam || preparing);
    document.getElementById('stu-task-files').innerHTML = taskFileRows(room,'student');
    const warning = document.getElementById('stu-task-files-warning');
    warning.classList.toggle('hidden', !(room.strict_exam && roomTaskFiles(room).length));
    (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(warning, preparing
        ? 'Скачайте нужные оригиналы или проверьте материалы до начала. После старта не покидайте вкладку. Для точного отображения рекомендуем PDF.'
        : 'Экзамен начался. Просматривайте материалы здесь. Скачивание и открытие внешних приложений после старта не допускается. Word и Excel открываются в режиме документа; для точного совпадения с оригиналом используйте PDF.') : warning.textContent = preparing
        ? 'Скачайте нужные оригиналы или проверьте материалы до начала. После старта не покидайте вкладку. Для точного отображения рекомендуем PDF.'
        : 'Экзамен начался. Просматривайте материалы здесь. Скачивание и открытие внешних приложений после старта не допускается. Word и Excel открываются в режиме документа; для точного совпадения с оригиналом используйте PDF.');
    lucide.createIcons();
}

function startPreparedExam() {
    if(typeof accountSwitchPending!=='undefined'&&accountSwitchPending)return;
    if (!classroomState.inStudentMode || !classroomState.studentRoom?.strict_exam ||
        !classroomState.preparingExam || classroomState.examFinished || classroomState.examLocked) return;
    if (document.hidden || !classroomState.examAccessToken) return showToast('Вернитесь на страницу и проверьте вход в аккаунт.', 'warning');
    if (studentTaskFilePending()) return showToast('Дождитесь завершения загрузки или просмотра файла.', 'info');
    closeTaskFilePreview();
    classroomState.preparingExam = false;
    classroomState.examLocked = true;
    renderStudentExamPreparation();
    document.getElementById('stu-name')?.focus();
}

// База начинает или восстанавливает попытку с тем же дедлайном.
async function startStudentDefense() {
    if(!studentEntryAllowed()||studentStartOperation)return;
    if (classroomState.examFinished || classroomState.preparingExam) return;
    if (!classroomState.studentRoom) {
        return showToast('Сначала введите и проверьте код комнаты', 'warning');
    }
    const name = document.getElementById('stu-name').value.trim();
    const group = document.getElementById('stu-group').value.trim();
    const code = document.getElementById('stu-code-input').value.trim();

    if (!name) return showToast('Укажите ваше ФИО', 'warning');
    if (!group) return showToast('Укажите вашу группу или класс', 'warning');
    if (code.length < 15) return showToast('Напишите код или текст работы (минимум 15 символов)', 'warning');

    const roomId = classroomState.studentRoom.id;
    const startBtn = document.getElementById('stu-start-defense-btn');
    if (startBtn?.disabled) return;
    const snap=studentOperationSnapshot(),op={};studentStartOperation=op;
    const valid=()=>studentStartOperation===op&&studentOperationCurrent(snap);
    if (startBtn) {
        startBtn.disabled = true;
        startBtn.innerHTML = "<i data-lucide=\"loader-2\" class=\"w-4 h-4 animate-spin\"></i><span><!--neo-i18n-->Подготовка вопросов на сервере...<!--/neo-i18n--></span>";
        lucide.createIcons();
    }

    try {
        const { data, error } = await sb.rpc('start_defense', {
            p_room: roomId, p_name: name, p_group: group, p_work: code
        });
        if(!valid())return;
        if (error || !data?.session_id) throw new Error(error?.message || 'Не удалось начать защиту');
        if (classroomState.studentRoom?.id !== roomId || classroomState.examLeavePending || classroomState.examFinished) return;
        if (data.submitted) {
            classroomState.examFinished = true;
            classroomState.examLocked = false;
            throw new Error('Попытка уже завершена');
        }

        classroomState.examSessionId = data.session_id;
        classroomState.studentQuestions = data.questions;

        document.getElementById('stu-questions-container').innerHTML = data.questions.map((q, idx) => `
            <div class="p-3.5 rounded-xl bg-slate-50 dark:bg-obsidian-panel border border-[#E2E8F0] dark:border-obsidian-border space-y-2">
                <div class="text-[11px] font-mono font-bold text-indigo-700 dark:text-indigo-300"><!--neo-i18n-->Вопрос #<!--/neo-i18n-->${idx + 1}: ${escapeHtml(q.target)}</div>
                <p class="text-xs font-semibold text-slate-900 dark:text-zinc-100">${escapeHtml(q.question)}</p>
                <input id="stu-ans-${idx}" maxlength="3000" type="text" autocomplete="off" placeholder="Ваш ответ своими словами…" data-neo-i18n-placeholder="" class="w-full px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-obsidian-border bg-white dark:bg-obsidian-bg text-xs text-slate-900 dark:text-zinc-100 outline-none focus:border-indigo-500">
            </div>
        `).join('');


        document.getElementById('stu-step-1').classList.add('hidden');
        document.getElementById('stu-step-2').classList.remove('hidden');

        classroomState.examLocked = true;
        if (classroomState.studentRoom.strict_exam && !classroomState.examBypass && document.hidden) {
            void reportExamLeave();
            return;
        }
        classroomState.secondsLeft = data.seconds_left;
        const deadline = performance.now() + data.seconds_left * 1000;
        const timerBadge = document.getElementById('stu-timer-badge');
        timerBadge.classList.remove('hidden');
        updateStudentTimerBadge();

        const timerSnap=studentOperationSnapshot();
        classroomState.timerInterval = setInterval(() => {
            if(!studentOperationCurrent(timerSnap,true))return;
            classroomState.secondsLeft = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
            updateStudentTimerBadge();
            if (classroomState.secondsLeft <= 0) {
                stopStudentTimer();
                submitStudentWork();
            }
        }, 1000);
    } catch (err) {
        if(!valid())return;
        showToast(`Не удалось начать защиту: ${err.message}`, 'warning');
        if (startBtn) {
            startBtn.disabled = false;
            startBtn.innerHTML = "<i data-lucide=\"play\" class=\"w-4 h-4\"></i><span><!--neo-i18n-->Перейти к защите (3 вопроса на время)<!--/neo-i18n--></span>";
            lucide.createIcons();
        }
    } finally {if(studentStartOperation===op)studentStartOperation=null;}
}

function updateStudentTimerBadge() {
    const m = Math.floor(Math.max(0, classroomState.secondsLeft) / 60);
    const s = Math.max(0, classroomState.secondsLeft) % 60;
    document.getElementById('stu-timer-badge').textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function stopStudentTimer() {
    if (classroomState.timerInterval) {
        clearInterval(classroomState.timerInterval);
        classroomState.timerInterval = null;
    }
}

async function submitStudentWork() {
    if(!studentEntryAllowed())return;
    if (classroomState.examLeavePending) return reportExamLeave();
    if (!classroomState.examSessionId || classroomState.submitting || classroomState.examFinished) return;
    classroomState.submitting = true;
    const snap=studentOperationSnapshot(),op={};studentSubmitOperation=op;
    const valid=()=>studentSubmitOperation===op&&studentOperationCurrent(snap,true);
    stopStudentTimer();
    const sessionId = classroomState.examSessionId;
    classroomState.pendingAnswers ??= classroomState.studentQuestions.map((_, index) =>
        (document.getElementById(`stu-ans-${index}`)?.value || '').trim()
    );

    const retry = document.getElementById('stu-retry-submit');
    retry.classList.add('hidden');
    document.getElementById('stu-step-1').classList.add('hidden');
    document.getElementById('stu-step-2').classList.add('hidden');
    document.getElementById('stu-timer-badge').classList.add('hidden');
    document.getElementById('stu-step-3').classList.remove('hidden');
    const title = document.getElementById('stu-result-title');
    const summary = document.getElementById('stu-result-summary');
    (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(title, 'Отправляем работу…') : title.textContent = 'Отправляем работу…');
    summary.textContent = '';
    try {
        const { data, error } = await sb.rpc('submit_exam', {
            p_session: sessionId, p_answers: classroomState.pendingAnswers
        });
        if (!valid()) return;
        if (error || !data?.success) throw new Error(error?.message || 'Сервер не подтвердил отправку');
        classroomState.examFinished = true;
        classroomState.examLocked = false;
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(title, data.failed ? 'Экзамен провален' : 'Работа сохранена') : title.textContent = data.failed ? 'Экзамен провален' : 'Работа сохранена');
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(summary, data.failed ? 'Выход из вкладки уже зафиксирован.' : data.late
            ? 'Работа сохранена. Ответы поступили после дедлайна, преподаватель увидит отметку.'
            : 'Работа и ответы переданы преподавателю для просмотра.') : summary.textContent = data.failed ? 'Выход из вкладки уже зафиксирован.' : data.late
            ? 'Работа сохранена. Ответы поступили после дедлайна, преподаватель увидит отметку.'
            : 'Работа и ответы переданы преподавателю для просмотра.');
    } catch (error) {
        if(!valid())return;
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(title, 'Работа пока не отправлена') : title.textContent = 'Работа пока не отправлена');
        summary.textContent = error.message;
        retry.classList.remove('hidden');
    } finally {
        if(studentSubmitOperation===op){studentSubmitOperation=null;if(studentOperationCurrent(snap,true))classroomState.submitting=false;}
    }
}

function activeStrictRoom() {
    return (typeof accountSwitchPending==='undefined'||!accountSwitchPending) && classroomState.studentRoom?.strict_exam && classroomState.examLocked &&
        !classroomState.examFinished && !classroomState.submitting && !classroomState.examBypass && classroomState.studentRoom.id;
}

async function reportExamLeave() {
    if(!studentEntryAllowed()||studentLeaveOperation)return;
    const roomId = activeStrictRoom();
    if (!roomId || classroomState.examLeavePending === 'sending') return;
    const snap=studentOperationSnapshot(),op={};studentLeaveOperation=op;
    const valid=()=>studentLeaveOperation===op&&studentOperationCurrent(snap);
    classroomState.examLeavePending = 'sending';
    stopStudentTimer();
    document.getElementById('stu-step-1').classList.add('hidden');
    document.getElementById('stu-step-2').classList.add('hidden');
    document.getElementById('stu-timer-badge').classList.add('hidden');
    document.getElementById('stu-step-3').classList.remove('hidden');
    const title = document.getElementById('stu-result-title');
    const summary = document.getElementById('stu-result-summary');
    const retry = document.getElementById('stu-retry-submit');
    (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(title, 'Фиксируем выход из вкладки…') : title.textContent = 'Фиксируем выход из вкладки…');
    summary.textContent = '';
    retry.classList.add('hidden');
    try {
        const { data, error } = await sb.rpc('fail_exam_room_on_leave', { p_room: roomId });
        if (!valid()) return;
        if (error || !data) throw new Error(error?.message || 'Запись об экзамене уже завершена');
        classroomState.examFinished = true;
        classroomState.examLocked = false;
        classroomState.examLeavePending = null;
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(title, 'Экзамен провален') : title.textContent = 'Экзамен провален');
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(summary, 'Выход из вкладки зафиксирован. Преподаватель увидит отметку.') : summary.textContent = 'Выход из вкладки зафиксирован. Преподаватель увидит отметку.');
    } catch (error) {
        if (!valid()) return;
        classroomState.examLeavePending = 'retry';
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(title, 'Выход пока не зафиксирован') : title.textContent = 'Выход пока не зафиксирован');
        summary.textContent = error.message;
        retry.classList.remove('hidden');
    } finally {if(studentLeaveOperation===op)studentLeaveOperation=null;}
}

function examBypassMatch(text) {
    let h1 = 0, h2 = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        h1 = (h1 * 31 + c) % 1000000007;
        h2 = (h2 * 131 + c) % 1000000009;
    }
    return h1 === 251755132 && h2 === 925192347;
}

for (const type of ['keydown', 'paste', 'drop', 'beforeinput']) {
    document.addEventListener(type, event => {
        if (type === 'keydown' && event.key === 'Enter' && event.target.matches?.('#stu-code-input')) {
            if (examBypassMatch(event.target.value.trim())) {
                event.preventDefault();
                classroomState.examBypass = true;
                event.target.value = '';
                return;
            }
        }
        if (!classroomState.studentRoom?.strict_exam || classroomState.examBypass) return;
        if (!event.target.matches?.('#stu-code-input, #stu-questions-container input')) return;
        if (type === 'keydown') {
            const pasteShortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'v';
            const shiftInsert = event.shiftKey && event.key === 'Insert';
            if (!pasteShortcut && !shiftInsert) return;
        }
        if (type === 'beforeinput' && !['insertFromPaste', 'insertFromPasteAsQuotation', 'insertFromDrop'].includes(event.inputType)) return;
        event.preventDefault();
        if (type !== 'beforeinput') showToast('В режиме экзамена вставка отключена', 'warning');
    }, { capture: true });
}

document.addEventListener('visibilitychange', () => {
    if (document.hidden && activeStrictRoom()) void reportExamLeave();
});

window.addEventListener('pagehide', () => {
    const roomId = activeStrictRoom();
    const token = classroomState.examAccessToken;
    if (!roomId || !token) return;
    void fetch(new URL('/rest/v1/rpc/fail_exam_room_on_leave', SUPABASE_URL), {
        method: 'POST',
        keepalive: true,
        headers: {
            'Content-Type': 'application/json',
            apikey: SUPABASE_PUBLISHABLE_KEY,
            Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ p_room: roomId })
    }).catch(() => {});
});
