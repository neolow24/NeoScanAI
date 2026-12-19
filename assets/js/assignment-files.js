// Original assignment files. All authorization is enforced again by Supabase Storage RLS.
const ASSIGNMENT_FILES_BUCKET = 'assignment-files';
const TASK_FILE_LIMIT = 5;
const TASK_FILE_BYTES = 10 * 1024 * 1024;
const TASK_FILE_TYPES = Object.freeze({
    pdf:'application/pdf', docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    txt:'text/plain', jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp'
});
let assignmentFileGeneration = 0;
let draftTaskFiles = [];
let assignmentUploadPending = false;
let taskPreviewGeneration = 0;
let taskPdf = null, taskPdfRender = null, taskPreviewUrl = null, taskPdfPage = 1;

function assignmentSnapshot() { return { uid: currentUser?.id, generation: assignmentFileGeneration }; }
function assignmentSnapshotCurrent(s) { return !!s.uid && s.uid === currentUser?.id && s.generation === assignmentFileGeneration; }
function fileExtension(name) { return String(name).split('.').pop().toLowerCase(); }
function taskFileInfo(file) {
    const name = String(file?.name || '');
    const ext = fileExtension(name), mime = TASK_FILE_TYPES[ext];
    if (!Object.hasOwn(TASK_FILE_TYPES,ext) || !name.includes('.') || name.length > 180 || /[\u0000-\u001f\u007f/\\]/.test(name)) return null;
    if (!Number.isInteger(file.size) || file.size < 1 || file.size > TASK_FILE_BYTES) return null;
    return {name,ext,mime,size:file.size};
}
function attachTaskFiles(files) {
    if (!currentUser || currentProfile?.role !== 'Преподаватель' || assignmentUploadPending) return;
    let rejected = 0;
    for (const file of files) {
        if (draftTaskFiles.length >= TASK_FILE_LIMIT || !taskFileInfo(file) ||
            draftTaskFiles.some(f => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified)) { rejected++; continue; }
        draftTaskFiles.push(file);
    }
    renderTaskFileDraft();
    if (rejected) showToast('Некоторые файлы не добавлены: формат, размер до 10 МБ, дубликат или лимит 5 файлов', 'warning');
}
function handleTaskFilesChange(event) {
    attachTaskFiles(Array.from(event.target.files || []));
    event.target.value = '';
}
function removeTaskFile(index) {
    if (assignmentUploadPending || !Number.isInteger(index) || index < 0 || index >= draftTaskFiles.length) return;
    draftTaskFiles.splice(index,1); renderTaskFileDraft();
}
function clearTaskFiles() { draftTaskFiles = []; renderTaskFileDraft(); }
function renderTaskFileDraft() {
    const list = document.getElementById('room-task-files-list');
    if (!list) return;
    list.innerHTML = draftTaskFiles.map((file,index) => `<div class="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-obsidian-border p-2"><i data-lucide="file-text" class="w-4 h-4 shrink-0 text-indigo-500"></i><div class="min-w-0 flex-1"><div class="text-xs font-medium truncate">${escapeHtml(file.name)}</div><div class="text-[10px] text-slate-500">${formatBytes(file.size)}</div></div><button type="button" data-on-click="remove-task-file" data-index="${index}" aria-label="Удалить вложение" class="p-2 text-slate-500 hover:text-rose-500" ${assignmentUploadPending?'disabled':''}><i data-lucide="x" class="w-4 h-4"></i></button></div>`).join('');
    document.getElementById('room-task-file-count').textContent = `${draftTaskFiles.length}/${TASK_FILE_LIMIT}`;
    document.getElementById('room-create-files').disabled = assignmentUploadPending;
    document.getElementById('room-add-files-btn').disabled = assignmentUploadPending;
    lucide.createIcons();
}
function invalidateAssignmentFileSession() {
    assignmentFileGeneration++;
    assignmentUploadPending = false;
    clearTaskFiles();
    closeTaskFilePreview();
    const button = document.getElementById('room-create-btn');
    if (button) button.disabled = false;
    const list = document.getElementById('stu-task-files');
    if (list) list.innerHTML = '';
}
async function uploadAssignmentFiles(files, snapshot, uploadedPaths) {
    const manifest = [];
    for (const file of files) {
        if (!assignmentSnapshotCurrent(snapshot) || currentProfile?.role !== 'Преподаватель') throw Error('Сессия изменилась');
        const info = taskFileInfo(file);
        if (!info) throw Error('Некорректный файл');
        const path = `${snapshot.uid}/${crypto.randomUUID()}.${info.ext}`;
        const {error} = await sb.storage.from(ASSIGNMENT_FILES_BUCKET).upload(path,file,{contentType:info.mime,upsert:false,cacheControl:'60'});
        if (error) throw error;
        uploadedPaths.push(path);
        if (!assignmentSnapshotCurrent(snapshot)) throw Error('Сессия изменилась');
        manifest.push({path,name:info.name,size:info.size,mime:info.mime});
    }
    return manifest;
}
function roomTaskFiles(room) {
    return Array.isArray(room?.task_files) ? room.task_files.filter(f => f && typeof f.path === 'string' && typeof f.name === 'string' && Object.values(TASK_FILE_TYPES).includes(f.mime)).slice(0,TASK_FILE_LIMIT) : [];
}
function canPreviewTaskFile(f) { return f.mime === 'application/pdf' || f.mime === 'text/plain' || ['image/jpeg','image/png','image/webp'].includes(f.mime); }
function taskFileRows(room, scope) {
    const files = roomTaskFiles(room);
    return files.map((f,index) => `<div class="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 dark:border-obsidian-border px-2 py-2 bg-white dark:bg-obsidian-bg"><i data-lucide="file-text" class="w-4 h-4 text-indigo-500 shrink-0"></i><span class="flex-1 min-w-0 break-all text-xs">${escapeHtml(f.name)} <span class="text-[10px] text-slate-500">(${formatBytes(Number(f.size)||0)})</span></span>${canPreviewTaskFile(f)?`<button type="button" data-on-click="preview-task-file" data-scope="${scope}" data-room-id="${escapeHtml(room.id)}" data-index="${index}" class="px-2 py-1 rounded-lg border text-xs text-indigo-600 dark:text-indigo-300">Просмотр</button>`:''}<button type="button" data-on-click="download-task-file" data-scope="${scope}" data-room-id="${escapeHtml(room.id)}" data-index="${index}" class="px-2 py-1 rounded-lg border text-xs">Скачать</button></div>`).join('');
}
function resolveTaskFile(scope, roomId, index) {
    if (!currentUser || !Number.isInteger(index) || index < 0) return null;
    const room = scope === 'teacher' && currentProfile?.role === 'Преподаватель'
        ? classroomState.teacherRooms.find(r=>r.id===roomId && r.teacher_id===currentUser.id)
        : scope === 'student' && classroomState.inStudentMode && classroomState.studentRoom?.id===roomId ? classroomState.studentRoom : null;
    return roomTaskFiles(room)[index] || null;
}
async function accessTaskFile(event, element, preview = false) {
    event.stopPropagation();
    const {scope,roomId} = element.dataset, index=Number(element.dataset.index);
    const f=resolveTaskFile(scope,roomId,index), snapshot=assignmentSnapshot();
    if (!f) return;
    if (preview && !canPreviewTaskFile(f)) return;
    const stillCurrent=()=>assignmentSnapshotCurrent(snapshot) && resolveTaskFile(scope,roomId,index)?.path===f.path;
    element.disabled = true;
    try {
        const {data,error}=await sb.storage.from(ASSIGNMENT_FILES_BUCKET).download(f.path);
        if (!stillCurrent()) return;
        if (error || !data) throw Error('Файл недоступен');
        if (preview) await showTaskFilePreview(f,data,stillCurrent);
        else {
            const url=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
            const a=document.createElement('a'); a.href=url; a.download=f.name; document.body.appendChild(a); a.click(); a.remove();
            setTimeout(()=>URL.revokeObjectURL(url),30000);
        }
    } catch { if (stillCurrent()) showToast('Не удалось открыть файл задания. Проверьте доступ или скачайте его.', 'warning'); }
    finally { if (stillCurrent()) element.disabled=false; }
}
function closeTaskFilePreview() {
    taskPreviewGeneration++;
    if(taskPdfRender) { taskPdfRender.cancel(); taskPdfRender=null; }
    if(taskPdf) { void taskPdf.destroy().catch(()=>{}); taskPdf=null; }
    if(taskPreviewUrl) { URL.revokeObjectURL(taskPreviewUrl); taskPreviewUrl=null; }
    const dialog=document.getElementById('task-file-preview');
    if(dialog?.open) dialog.close();
    document.getElementById('task-preview-content')?.replaceChildren();
}
async function showTaskFilePreview(f,blob,stillCurrent) {
    closeTaskFilePreview();
    const generation=taskPreviewGeneration, dialog=document.getElementById('task-file-preview'), content=document.getElementById('task-preview-content');
    document.getElementById('task-preview-name').textContent=f.name;
    document.getElementById('task-pdf-controls').classList.add('hidden');
    if (f.mime==='application/pdf') {
        if(!window.pdfjsLib) throw Error('PDF недоступен');
        window.pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        const bytes=await blob.arrayBuffer();
        if(generation!==taskPreviewGeneration || !stillCurrent())return;
        const pdf=await window.pdfjsLib.getDocument({data:bytes,isEvalSupported:false}).promise;
        if(generation!==taskPreviewGeneration || !stillCurrent()){await pdf.destroy();return;}
        taskPdf=pdf;taskPdfPage=1;
        document.getElementById('task-pdf-controls').classList.remove('hidden');
        dialog.showModal();await renderTaskPdfPage(0);
    } else if(f.mime==='text/plain') {
        const value=await blob.text();
        if(generation!==taskPreviewGeneration || !stillCurrent())return;
        const pre=document.createElement('pre');pre.className='whitespace-pre-wrap break-all text-sm';pre.textContent=value;content.appendChild(pre);dialog.showModal();
    } else {
        if(!stillCurrent())return;
        taskPreviewUrl=URL.createObjectURL(blob);
        const img=document.createElement('img');img.src=taskPreviewUrl;img.alt=f.name;img.className='max-w-full max-h-[70vh] object-contain mx-auto';content.appendChild(img);dialog.showModal();
    }
}
async function renderTaskPdfPage(delta) {
    if(!taskPdf || taskPdfRender) return;
    const pdf=taskPdf, generation=taskPreviewGeneration;
    const next=Math.max(1,Math.min(pdf.numPages,taskPdfPage+delta));
    const previous=document.getElementById('task-pdf-prev'), following=document.getElementById('task-pdf-next');
    previous.disabled=true;following.disabled=true;
    try {
        const page=await pdf.getPage(next);
        if(generation!==taskPreviewGeneration || pdf!==taskPdf)return;
        taskPdfPage=next;
        const base=page.getViewport({scale:1});
        const scale=Math.min(1.6,1400/Math.max(base.width,base.height));
        const viewport=page.getViewport({scale});
        const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);canvas.className='max-w-full h-auto mx-auto';
        const content=document.getElementById('task-preview-content');content.replaceChildren(canvas);
        taskPdfRender=page.render({canvasContext:canvas.getContext('2d'),viewport});
        await taskPdfRender.promise;
        if(generation===taskPreviewGeneration)document.getElementById('task-pdf-page').textContent=`${next} / ${pdf.numPages}`;
    } catch { if(generation===taskPreviewGeneration)showToast('Не удалось отобразить страницу PDF','warning'); }
    finally { if(generation===taskPreviewGeneration){taskPdfRender=null;previous.disabled=next<=1;following.disabled=next>=pdf.numPages;} }
}
document.getElementById('task-file-preview')?.addEventListener('close',()=>{ if(!document.getElementById('task-file-preview').open && (taskPdf || taskPreviewUrl || document.getElementById('task-preview-content')?.childNodes.length))closeTaskFilePreview(); });
