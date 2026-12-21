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
const studentTaskFileRequests = new WeakMap();
function studentTaskFilePending() { const room=classroomState.studentRoom; return !!room && (studentTaskFileRequests.get(room)||0)>0; }
function taskDownloadAllowed(room,scope) { return scope !== 'student' || !room?.strict_exam || classroomState.preparingExam === true; }
let taskPdf = null, taskPdfRender = null, taskPreviewUrl = null, taskPdfPage = 1;
let taskDocumentCancel = null;

function assignmentSnapshot() { return { uid: currentUser?.id, generation: assignmentFileGeneration }; }
function assignmentSnapshotCurrent(s) { return (typeof accountSwitchPending==='undefined'||!accountSwitchPending)&&!!s.uid && s.uid === currentUser?.id && s.generation === assignmentFileGeneration; }
function fileExtension(name) { return String(name).split('.').pop().toLowerCase(); }
function taskFileInfo(file) {
    const name = String(file?.name || '');
    const ext = fileExtension(name), mime = TASK_FILE_TYPES[ext];
    if (!Object.hasOwn(TASK_FILE_TYPES,ext) || !name.includes('.') || name.length > 180 || /[\u0000-\u001f\u007f/\\]/.test(name)) return null;
    if (!Number.isInteger(file.size) || file.size < 1 || file.size > TASK_FILE_BYTES) return null;
    return {name,ext,mime,size:file.size};
}
function attachTaskFiles(files) {
    if ((typeof accountSwitchPending!=='undefined'&&accountSwitchPending)||!currentUser || currentProfile?.role !== 'Преподаватель' || assignmentUploadPending) return;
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
    list.innerHTML = draftTaskFiles.map((file,index) => `<div class="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-obsidian-border p-2"><i data-lucide="file-text" class="w-4 h-4 shrink-0 text-indigo-500"></i><div class="min-w-0 flex-1"><div class="text-xs font-medium truncate">${escapeHtml(file.name)}</div><div class="text-[10px] text-slate-500">${formatBytes(file.size)}</div></div><button type="button" data-on-click="remove-task-file" data-index="${index}" aria-label="Удалить вложение" data-neo-i18n-aria-label="" class="p-2 text-slate-500 hover:text-rose-500" ${assignmentUploadPending?'disabled':''}><i data-lucide="x" class="w-4 h-4"></i></button></div>`).join('');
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
function canPreviewTaskFile(f) { return [TASK_FILE_TYPES.pdf,TASK_FILE_TYPES.txt,TASK_FILE_TYPES.docx,TASK_FILE_TYPES.xlsx,TASK_FILE_TYPES.jpg,TASK_FILE_TYPES.png,TASK_FILE_TYPES.webp].includes(f.mime); }
function taskFileRows(room, scope) {
    const files = roomTaskFiles(room);
    return files.map((f,index) => `<div class="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 dark:border-obsidian-border px-2 py-2 bg-white dark:bg-obsidian-bg"><i data-lucide="file-text" class="w-4 h-4 text-indigo-500 shrink-0"></i><span class="flex-1 min-w-0 break-all text-xs">${escapeHtml(f.name)} <span class="text-[10px] text-slate-500">(${formatBytes(Number(f.size)||0)})</span></span>${canPreviewTaskFile(f)?`<button type="button" data-on-click="preview-task-file" data-scope="${scope}" data-room-id="${escapeHtml(room.id)}" data-index="${index}" class="px-2 py-1 rounded-lg border text-xs text-indigo-600 dark:text-indigo-300"><!--neo-i18n-->Просмотр<!--/neo-i18n--></button>`:''}${taskDownloadAllowed(room,scope)?`<button type="button" data-on-click="download-task-file" data-scope="${scope}" data-room-id="${escapeHtml(room.id)}" data-index="${index}" class="px-2 py-1 rounded-lg border text-xs"><!--neo-i18n-->Скачать<!--/neo-i18n--></button>`:'<span class="text-[10px] text-slate-500">'+(canPreviewTaskFile(f)?'':'<!--neo-i18n-->Только до старта<!--/neo-i18n-->')+'</span>'}</div>`).join('');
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
    const studentRoom=scope==='student'?classroomState.studentRoom:null;
    if (preview && !canPreviewTaskFile(f)) return;
    if (!preview && !taskDownloadAllowed(studentRoom,scope)) return showToast('Скачивание доступно только до начала экзамена.', 'warning');
    const stillCurrent=()=>assignmentSnapshotCurrent(snapshot) && (!studentRoom || classroomState.studentRoom===studentRoom) && resolveTaskFile(scope,roomId,index)?.path===f.path;
    if(studentRoom)studentTaskFileRequests.set(studentRoom,(studentTaskFileRequests.get(studentRoom)||0)+1);
    element.disabled = true;
    try {
        const {data,error}=await sb.storage.from(ASSIGNMENT_FILES_BUCKET).download(f.path);
        if (!stillCurrent()) return;
        if (error || !data) throw Error('Файл недоступен');
        if (preview) await showTaskFilePreview(f,data,stillCurrent);
        else {
            if (!taskDownloadAllowed(studentRoom,scope)) return;
            const url=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
            const a=document.createElement('a'); a.href=url; a.download=f.name; document.body.appendChild(a); a.click(); a.remove();
            setTimeout(()=>URL.revokeObjectURL(url),30000);
        }
    } catch { if (stillCurrent()) showToast('Не удалось открыть файл задания. Проверьте доступ или попросите преподавателя предоставить PDF.', 'warning'); }
    finally { if(studentRoom)studentTaskFileRequests.set(studentRoom,Math.max(0,(studentTaskFileRequests.get(studentRoom)||1)-1)); if (stillCurrent()) element.disabled=false; }
}
function closeTaskFilePreview() {
    taskPreviewGeneration++;
    if(taskDocumentCancel) { taskDocumentCancel(); taskDocumentCancel=null; }
    if(taskPdfRender) { taskPdfRender.cancel(); taskPdfRender=null; }
    if(taskPdf) { void taskPdf.destroy().catch(()=>{}); taskPdf=null; }
    if(taskPreviewUrl) { URL.revokeObjectURL(taskPreviewUrl); taskPreviewUrl=null; }
    const dialog=document.getElementById('task-file-preview');
    if(dialog?.open) dialog.close();
    const content=document.getElementById('task-preview-content');
    content?.replaceChildren();
    content?.classList.remove('task-document-surface');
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
    } else if(f.mime===TASK_FILE_TYPES.docx || f.mime===TASK_FILE_TYPES.xlsx) {
        const bytes=await blob.arrayBuffer();
        if(generation!==taskPreviewGeneration || !stillCurrent())return;
        content.classList.add('task-document-surface');
        if(f.mime===TASK_FILE_TYPES.docx) {
            const current=()=>generation===taskPreviewGeneration && stillCurrent();
            try { await renderAssignmentWord(bytes,content,dialog,current); }
            catch { if(current())await renderAssignmentWordFallback(bytes,content,dialog,current); }
        } else {
            if(!window.XLSX)throw Error('Excel недоступен');
            const book=window.XLSX.read(bytes,{type:'array',sheetRows:201,cellFormula:false,cellHTML:false});
            if(generation!==taskPreviewGeneration || !stillCurrent())return;
            renderAssignmentWorkbook(book,content);
            dialog.showModal();
        }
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
// The Word renderer is isolated from the app, its auth session and the network.
function renderAssignmentWord(bytes,content,dialog,stillCurrent) {
    return new Promise((resolve,reject)=>{
        const frame=document.createElement('iframe');
        frame.className='assignment-word-frame';
        (globalThis.NeoI18n?.writeAttr ? globalThis.NeoI18n.writeAttr(frame, "title", 'Просмотр документа Word') : frame.title='Просмотр документа Word');
        frame.setAttribute('sandbox','allow-scripts');
        frame.referrerPolicy='no-referrer';
        const status=document.createElement('p');
        status.className='assignment-preview-status';
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(status, 'Открываем документ…') : status.textContent='Открываем документ…');
        let done=false, sent=false;
        let timer;
        const cleanup=()=>{window.removeEventListener('message',onMessage);clearTimeout(timer);if(taskDocumentCancel===cancel)taskDocumentCancel=null;};
        const finish=(error)=>{if(done)return;done=true;cleanup();if(error){frame.remove();(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(status, 'Не удалось открыть Word. Попросите преподавателя предоставить PDF.') : status.textContent='Не удалось открыть Word. Попросите преподавателя предоставить PDF.');reject(error);}else resolve();};
        const cancel=()=>finish();
        const onMessage=(event)=>{
            if(event.source!==frame.contentWindow || event.origin!=='null' || !event.data || !stillCurrent())return;
            if(event.data.type==='neoscan-document-ready' && !sent) {
                sent=true;
                clearTimeout(timer);
                timer=setTimeout(()=>finish(Error('Время отображения Word истекло')),20000);
                (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(status, 'Отображаем страницы документа…') : status.textContent='Отображаем страницы документа…');
                try { frame.contentWindow.postMessage({type:'neoscan-document-render',bytes,language:globalThis.NeoI18n?.language||'ru'},'*'); } catch(error) {finish(error);}
            } else if(event.data.type==='neoscan-document-rendered' && sent) {
                status.remove();finish();
            } else if(event.data.type==='neoscan-document-error') {
                finish(Error('Не удалось отобразить документ Word'));
            }
        };
        timer=setTimeout(()=>finish(Error('Просмотрщик Word не запустился')),7000);
        taskDocumentCancel=cancel;
        window.addEventListener('message',onMessage);
        frame.src='assets/assignment-document.html?v=3&lang='+encodeURIComponent(globalThis.NeoI18n?.language||'ru');
        content.append(status,frame);
        dialog.showModal();
    });
}

// Fallback is rendered only from an inert HTML template with an explicit tag whitelist.
// No source attributes, links, styles or remote images are copied to the page.
async function renderAssignmentWordFallback(bytes,content,dialog,stillCurrent) {
    const status=document.createElement('p');status.className='assignment-preview-status';(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(status, 'Открываем совместимый просмотр Word…') : status.textContent='Открываем совместимый просмотр Word…');
    content.replaceChildren(status);
    if(!dialog.open)dialog.showModal();
    if(!window.mammoth?.convertToHtml){(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(status, 'Не удалось открыть Word. Попросите преподавателя предоставить PDF.') : status.textContent='Не удалось открыть Word. Попросите преподавателя предоставить PDF.');return;}
    const timeout=new Promise((_,reject)=>{const id=setTimeout(()=>reject(Error('Word timeout')),10000);status._cancelTimer=()=>clearTimeout(id);});
    try {
        const result=await Promise.race([window.mammoth.convertToHtml({arrayBuffer:bytes},{includeEmbeddedStyleMap:false,externalFileAccess:false}),timeout]);
        if(!stillCurrent())return;
        const template=document.createElement('template');template.innerHTML=result.value;
        const page=document.createElement('article');page.className='assignment-word-fallback';
        const safe=new Set(['P','H1','H2','H3','H4','H5','H6','B','STRONG','I','EM','U','S','DEL','SUB','SUP','BR','HR','UL','OL','LI','TABLE','THEAD','TBODY','TFOOT','TR','TH','TD','BLOCKQUOTE','PRE','CODE','SPAN','DIV','IMG']);
        const drop=new Set(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','LINK','META','BASE','FORM','SVG','MATH','TEMPLATE']);
        let count=0;
        function copy(node,dest,depth=0){
            if(++count>25000||depth>80)return;
            if(node.nodeType===3){dest.appendChild(document.createTextNode(node.textContent));return;}
            if(node.nodeType!==1||drop.has(node.tagName))return;
            if(node.tagName==='IMG'){
                const src=node.getAttribute('src')||'';
                if(src.length<14000000 && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i.test(src)){
                    const img=document.createElement('img');img.src=src;img.alt=node.getAttribute('alt')||'';dest.appendChild(img);
                }
                return;
            }
            const next=safe.has(node.tagName)?document.createElement(node.tagName.toLowerCase()):dest;
            if(next!==dest){
                if(['TD','TH'].includes(node.tagName))for(const attr of ['colspan','rowspan']){const n=Number(node.getAttribute(attr));if(Number.isInteger(n)&&n>=1&&n<=100)next.setAttribute(attr,String(n));}
                dest.appendChild(next);
            }
            for(const child of node.childNodes)copy(child,next,depth+1);
        }
        for(const child of template.content.childNodes)copy(child,page);
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(status, 'Совместимый просмотр: оформление может немного отличаться от оригинала.') : status.textContent='Совместимый просмотр: оформление может немного отличаться от оригинала.');
        content.replaceChildren(status,page);
    } catch {if(stillCurrent())(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(status, 'Не удалось открыть Word. Попросите преподавателя предоставить PDF.') : status.textContent='Не удалось открыть Word. Попросите преподавателя предоставить PDF.');}
    finally {status._cancelTimer?.();}
}

function renderAssignmentWorkbook(book,content) {
    const names=book.SheetNames.slice(0,10);
    const shell=document.createElement('div');shell.className='assignment-sheet-shell';
    const bar=document.createElement('div');bar.className='assignment-sheet-bar';
    const label=document.createElement('strong');(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(label, 'Книга Excel') : label.textContent='Книга Excel');
    const note=document.createElement('span');(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(note, 'Просмотр: до 10 листов, 200 строк и 30 столбцов') : note.textContent='Просмотр: до 10 листов, 200 строк и 30 столбцов');
    bar.append(label,note);
    const tabs=document.createElement('div');tabs.className='assignment-sheet-tabs';
    const scroller=document.createElement('div');scroller.className='assignment-sheet-scroll';
    const select=(name)=>{
        const sheet=book.Sheets[name];
        scroller.replaceChildren();
        for(const button of tabs.children)button.setAttribute('aria-pressed',String(button.textContent===name));
        if(!sheet?.['!ref']){const p=document.createElement('p');(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(p, 'Пустой лист') : p.textContent='Пустой лист');scroller.appendChild(p);return;}
        const range=window.XLSX.utils.decode_range(sheet['!ref']);
        range.e.r=Math.min(range.e.r,range.s.r+199);
        range.e.c=Math.min(range.e.c,range.s.c+29);
        const table=document.createElement('table');table.className='assignment-sheet-table';
        const head=table.createTHead().insertRow();
        const corner=document.createElement('th');head.appendChild(corner);
        for(let col=range.s.c;col<=range.e.c;col++){const th=document.createElement('th');th.scope='col';th.textContent=window.XLSX.utils.encode_col(col);head.appendChild(th);}
        const body=table.createTBody();
        for(let row=range.s.r;row<=range.e.r;row++){
            const tr=body.insertRow();
            const number=document.createElement('th');number.scope='row';number.textContent=String(row+1);tr.appendChild(number);
            for(let col=range.s.c;col<=range.e.c;col++){
                const td=tr.insertCell(), cell=sheet[window.XLSX.utils.encode_cell({r:row,c:col})];
                td.textContent=String(cell?.w ?? cell?.v ?? '').slice(0,10000);
                if(cell?.t==='n')td.classList.add('number');
            }
        }
        scroller.appendChild(table);
    };
    for(const name of names){const button=document.createElement('button');button.type='button';button.textContent=name;button.addEventListener('click',()=>select(name));tabs.appendChild(button);}
    shell.append(bar,scroller,tabs);content.appendChild(shell);
    if(names.length)select(names[0]);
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
