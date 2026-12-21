// Personal archive of completed checks, separate from working media documents.
globalThis.NeoCollections = (() => {
    const $ = id => document.getElementById(id);
    const dialog = () => $('collections-dialog');
    let session = null, folders = [], works = [], folder = null, pending = null, busy = false, stale = true, page = 1, pageCount = 1;
    const pageSize = 25;
    const teacher = () => !!currentUser && currentProfile?.role === 'Преподаватель';
    const valid = s => !!s && session === s && privilegedSnapshotCurrent(s) && teacher() && dialog() && !dialog().hidden;
    const t = key => globalThis.NeoI18n?.t(key) || key;
    function label(el, key) { NeoI18n.writeText(el,key); return el; }
    function node(tag, value, cls='') { const el=document.createElement(tag);el.className=cls;el.textContent=value;return el; }
    function button(key, fn) { const el=label(node('button','', 'collection-btn'),key);el.type='button';el.addEventListener('click',fn);return el; }
    function status(key) { label($('collections-status'),key); }
    function reset() {
        session=null;folders=[];works=[];folder=null;pending=null;busy=false;stale=true;page=1;pageCount=1;
        if(dialog())dialog().hidden=true;
        $('analyzer-main')?.classList.toggle('neo-collections-active',false);
        $('collections-open')?.removeAttribute('aria-current');
        dialog()?.removeAttribute('aria-busy');
        for(const id of ['collections-list','collections-works','collections-current-title','collections-count','collections-save-document','collections-status','collections-page-info']) $(id)?.replaceChildren();
        for(const id of ['collections-name','collections-student','collections-search','collections-rename-name']) if($(id))$(id).value='';
        if($('collections-save'))$('collections-save').hidden=true;
        if($('collections-pagination'))$('collections-pagination').hidden=true;
        if($('collections-rename-form'))$('collections-rename-form').hidden=true;
    }
    function access() {
        for(const id of ['collections-open','collections-save-result']) {const el=$(id);if(el)el.classList.toggle('hidden',!teacher());}
        if(!teacher() || (session&&!privilegedSnapshotCurrent(session)))reset();
    }
    async function query(q,s) {
        if(!valid(s))throw Error('stale');
        const {data,error}=await q;
        if(!valid(s)||error)throw Error('query');
        return data;
    }
    function controls() {
        const blocked=busy||stale;
        for(const el of dialog()?.querySelectorAll?.('button,input,select')||[]) {
            if(el.id==='collections-close')continue;
            if(el.id==='collections-refresh'){el.disabled=busy;continue;}
            el.disabled=blocked||el.dataset?.collectionUnavailable==='true';
        }
        $('collections-save-submit').disabled=blocked||!folder;
        for(const id of ['collections-rename','collections-delete','collections-export','collections-zip']) $(id).disabled=blocked||!folder;
        $('collections-prev').disabled=blocked||page<=1;
        $('collections-next').disabled=blocked||page>=pageCount;
    }
    async function run(fn, allowStale=false) {
        const s=session;if(!valid(s)||busy||(stale&&!allowStale))return;
        busy=true;dialog().setAttribute('aria-busy','true');status('Загрузка…');controls();
        try {const message=await fn(s);if(valid(s))status(message||'');}
        catch {if(valid(s))status('Не удалось выполнить операцию. Обновите список.');}
        finally {if(valid(s)){busy=false;dialog().removeAttribute('aria-busy');controls();}}
    }
    // Only publish the new folder and its rows together, after all requests succeed.
    async function pages(makeQuery,s) {
        const rows=[], seen=new Set(), size=200;
        for(let start=0;;start+=size) {
            const batch=await query(makeQuery().range(start,start+size-1),s);
            for(const row of batch) {
                if(seen.has(row.id))throw Error('list changed during refresh');
                seen.add(row.id);rows.push(row);
            }
            if(batch.length<size)return rows;
        }
    }
    async function load(s, requested=folder) {
        stale=true;controls();
        const nextFolders=await pages(()=>sb.from('review_collections').select('id,name').eq('user_id',s.uid).order('name').order('id'),s);
        const nextFolder=nextFolders.some(f=>f.id===requested)?requested:(nextFolders[0]?.id||null);
        const nextWorks=nextFolder?await pages(()=>sb.from('review_collection_items').select('id,student_name,document_name,score,created_at').eq('user_id',s.uid).eq('collection_id',nextFolder).order('created_at',{ascending:false}).order('id'),s):[];
        if(valid(s)){
            if(folder!==nextFolder){$('collections-rename-form').hidden=true;page=1;}
            folders=nextFolders;folder=nextFolder;works=nextWorks;stale=false;render();controls();
        }
    }
    async function refreshAfterMutation(s, requested, success, refreshFailure) {
        try {await load(s,requested);}
        catch {return refreshFailure;}
        return success;
    }
    function render() {
        const list=$('collections-list');list.replaceChildren();
        for(const f of folders){
            const b=node('button','','collection-folder-item');b.type='button';b.addEventListener('click',()=>run(async s=>{await load(s,f.id);}));
            b.textContent=f.name;b.setAttribute('aria-pressed',String(folder===f.id));list.append(b);
        }
        const selected=folders.find(f=>f.id===folder);
        if(selected){const title=$('collections-current-title');title.textContent=selected.name;}
        else label($('collections-current-title'),'Выберите или создайте папку');
        const count=$('collections-count');
        if(selected) {if(NeoI18n.writeMessage)NeoI18n.writeMessage(count,locale=>NeoI18n.format('Работ: {0}',[works.length],locale));else count.textContent=String(works.length);}
        else count.textContent='';
        $('collections-save').hidden=!pending;
        $('collections-save-submit').disabled=busy||stale||!selected;
        $('collections-save-document').textContent=pending?.document_name||'';
        $('collections-folder-actions').hidden=!folder;
        renderWorks();
    }
    function renderWorks() {
        const selected=folders.find(f=>f.id===folder);
        const items=$('collections-works');items.replaceChildren();
        const search=$('collections-search').value.toLocaleLowerCase();
        const visible=works.filter(x=>(x.student_name+' '+x.document_name).toLocaleLowerCase().includes(search));
        pageCount=Math.max(1,Math.ceil(visible.length/pageSize));
        page=Math.min(Math.max(page,1),pageCount);
        const start=(page-1)*pageSize,end=Math.min(start+pageSize,visible.length);
        const pagination=$('collections-pagination'), indicator=$('collections-page-info');
        pagination.hidden=pageCount<=1;
        if(visible.length){
            const range=[start+1,end,visible.length];
            if(NeoI18n.writeMessage)NeoI18n.writeMessage(indicator,locale=>NeoI18n.format('Показано {0}–{1} из {2}',range,locale));
            else indicator.textContent=range[0]+'–'+range[1]+' / '+range[2];
        }else indicator.textContent='';
        if(!visible.length){items.append(label(node('p','','collection-empty'),!selected?'Выберите или создайте папку':search?'Ничего не найдено':'В этой папке пока нет работ'));return;}
        for(const w of visible.slice(start,end)){
            const row=node('div','','collection-row');const info=node('div','');
            const meta=node('small','');
            const format=locale=>w.document_name+' · '+w.score+'% · '+new Date(w.created_at).toLocaleDateString(locale);
            if(NeoI18n.writeMessage)NeoI18n.writeMessage(meta,format);else meta.textContent=format(NeoI18n.language);
            info.append(node('strong',w.student_name),meta);
            const actions=node('div','','collection-row-actions');
            actions.append(button('Скачать работу',()=>run(async s=>{const data=await detail(s,w.id);if(valid(s))download(data.document_name+'.txt',data.source_text);})),
                button('Скачать отчёт',()=>run(async s=>{const data=await detail(s,w.id);if(valid(s))download(data.document_name+'-report.txt',data.report_text);})));
            const move=node('select','','');NeoI18n.writeAttr?.(move,'aria-label','Переместить');
            const placeholder=label(node('option',''),'Переместить');placeholder.value='';move.append(placeholder);
            for(const f of folders.filter(f=>f.id!==folder)){const option=node('option',f.name);option.value=f.id;move.append(option);}
            move.disabled=folders.length<2;if(move.dataset)move.dataset.collectionUnavailable=String(move.disabled);move.addEventListener('change',()=>{
                const id=move.value;move.value='';
                if(id&&folders.some(f=>f.id===id)&&id!==folder)void run(async s=>{await query(sb.from('review_collection_items').update({collection_id:id}).eq('user_id',s.uid).eq('id',w.id).select('id').single(),s);return refreshAfterMutation(s,folder,'Работа перемещена.','Работа перемещена. Не удалось обновить список.');});
            });
            const del=button('Удалить',()=>run(async s=>{if(confirm(t('Удалить сохранённую работу?'))&&valid(s)){await query(sb.from('review_collection_items').delete().eq('user_id',s.uid).eq('id',w.id).select('id').single(),s);return refreshAfterMutation(s,folder,'Работа удалена.','Работа удалена. Не удалось обновить список.');}}));
            del.className+=' collection-danger';actions.append(move,del);row.append(info,actions);items.append(row);
        }
    }
    async function detail(s,id) {return query(sb.from('review_collection_items').select('document_name,source_text,report_text').eq('user_id',s.uid).eq('id',id).single(),s);}
    function download(name,text) {
        const url=URL.createObjectURL(text instanceof Blob?text:new Blob([text],{type:'text/plain;charset=utf-8'}));
        const a=node('a','');a.href=url;a.download=name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
    function zip(files) {
        const enc=new TextEncoder(), chunks=[], directory=[];let offset=0, directorySize=0;
        const crc32=bytes=>{let crc=-1;for(const byte of bytes){crc^=byte;for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^-1)>>>0;};
        for(const file of files){
            const name=enc.encode(file.name),body=enc.encode(file.text),crc=crc32(body);
            if(offset+30+name.length+body.length+directorySize+46+name.length+22>32*1024*1024)throw Error('archive too big');
            const local=new Uint8Array(30),l=new DataView(local.buffer);
            l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);
            l.setUint32(14,crc,true);l.setUint32(18,body.length,true);l.setUint32(22,body.length,true);l.setUint16(26,name.length,true);
            const central=new Uint8Array(46),c=new DataView(central.buffer);
            c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);
            c.setUint32(16,crc,true);c.setUint32(20,body.length,true);c.setUint32(24,body.length,true);c.setUint16(28,name.length,true);c.setUint32(42,offset,true);
            chunks.push(local,name,body);directory.push(central,name);offset+=30+name.length+body.length;directorySize+=46+name.length;
        }
        const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,directorySize,true);e.setUint32(16,offset,true);
        return new Blob([...chunks,...directory,end],{type:'application/zip'});
    }
    function open(save=false) {
        if(!teacher())return;
        if(!save&&valid(session))return;
        reset();session=privilegedSnapshot();
        if(save){
            const snap=documentSnapshot();
            if(!state.lastReport||!documentSnapshotCurrent(snap)||snap.text!==state.lastAnalyzedText)return reset();
            const score=state.lastReport.aiProbability;
            if(!Number.isFinite(score)||score<0||score>100)return reset();
            pending={document_name:state.currentDocName,source_text:snap.text,report_text:generatePlainTextReport(),score:Math.round(score)};
        }
        dialog().hidden=false;
        $('analyzer-main').classList.toggle('neo-collections-active',true);
        $('collections-open').setAttribute('aria-current','page');
        dialog().focus?.({preventScroll:true});dialog().scrollIntoView?.({block:'start'});
        status('');$('collections-save').hidden=!pending;void run(load,true);
    }
    function init() {
        $('collections-save-result').addEventListener('click',()=>open(true));
        $('collections-close').addEventListener('click',()=>{reset();$('analyzer-main')?.focus?.();});
        document.querySelector?.('.neo-brand')?.addEventListener('click',reset);
        $('collections-refresh').addEventListener('click',()=>run(load,true));
        $('collections-search').addEventListener('input',()=>{if(valid(session)&&!busy&&!stale){page=1;renderWorks();controls();}});
        $('collections-prev').addEventListener('click',()=>{if(valid(session)&&!busy&&!stale&&page>1){page--;renderWorks();controls();}});
        $('collections-next').addEventListener('click',()=>{if(valid(session)&&!busy&&!stale&&page<pageCount){page++;renderWorks();controls();}});
        $('collections-create').addEventListener('submit',e=>{e.preventDefault();void run(async s=>{
            const name=$('collections-name').value.trim();if(!name)return;
            const row=await query(sb.from('review_collections').insert({user_id:s.uid,name}).select('id').single(),s);
            $('collections-name').value='';return refreshAfterMutation(s,row.id,'Папка создана.','Папка создана. Не удалось обновить список.');
        });});
        $('collections-save').addEventListener('submit',e=>{e.preventDefault();void run(async s=>{
            const student_name=$('collections-student').value.trim();if(!folder||!pending||!student_name)throw Error('missing folder or student');
            // A retry keeps the same UUID even if the user corrects the name/folder.
            // A late earlier write may win; reconcile the exact known payload, never duplicate it.
            pending.id ||= crypto.randomUUID();
            pending.attempts ||= [];
            const request={id:pending.id,user_id:s.uid,collection_id:folder,student_name,document_name:pending.document_name,source_text:pending.source_text,report_text:pending.report_text,score:pending.score};
            const matches=(a,b)=>!!b&&Object.keys(a).every(k=>a[k]===b[k]);
            if(!pending.attempts.some(a=>matches(a,request)))pending.attempts.push(request);
            let earlier=false;
            try {await query(sb.from('review_collection_items').insert(request).select('id').single(),s);}
            catch(err){
                if(!valid(s))throw err;
                let existing;
                try {existing=await query(sb.from('review_collection_items').select('id,user_id,collection_id,student_name,document_name,source_text,report_text,score').eq('user_id',s.uid).eq('id',request.id).maybeSingle(),s);}
                catch {return 'Не удалось подтвердить сохранение. Повторите попытку.';}
                if(!pending.attempts.some(a=>matches(a,existing)))return 'Не удалось подтвердить сохранение. Повторите попытку.';
                earlier=!matches(request,existing);
            }
            pending=null;$('collections-student').value='';$('collections-save').hidden=true;$('collections-save-document').textContent='';
            try {await load(s);}catch {return earlier?'Работа сохранена с прежними данными. Обновите список.':'Работа сохранена. Не удалось обновить список.';}
            return earlier?'Работа сохранена с прежними данными. Обновите список.':'Работа сохранена.';
        });});
        $('collections-rename').addEventListener('click',()=>{
            if(!valid(session)||busy||stale||!folder)return;
            $('collections-rename-form').hidden=false;$('collections-rename-name').value=folders.find(f=>f.id===folder)?.name||'';$('collections-rename-name').focus?.();
        });
        $('collections-rename-cancel').addEventListener('click',()=>{$('collections-rename-form').hidden=true;});
        $('collections-rename-form').addEventListener('submit',e=>{e.preventDefault();void run(async s=>{
            const name=$('collections-rename-name').value.trim();if(!name||!folder)return;
            await query(sb.from('review_collections').update({name}).eq('user_id',s.uid).eq('id',folder).select('id').single(),s);
            $('collections-rename-form').hidden=true;return refreshAfterMutation(s,folder,'Папка переименована.','Папка переименована. Не удалось обновить список.');
        });});
        $('collections-delete').addEventListener('click',()=>run(async s=>{
            if(!folder)return;
            if(works.length)return 'Сначала переместите или удалите работы из папки.';
            if(confirm(t('Удалить папку? Сначала удалите или переместите работы.'))&&valid(s)){await query(sb.from('review_collections').delete().eq('user_id',s.uid).eq('id',folder).select('id').single(),s);return refreshAfterMutation(s,folder,'Папка удалена.','Папка удалена. Не удалось обновить список.');}
        }));
        $('collections-zip').addEventListener('click',()=>run(async s=>{
            if(!folder)return;
            const ids=await query(sb.from('review_collection_items').select('id,student_name').eq('user_id',s.uid).eq('collection_id',folder).order('created_at').order('id').limit(501),s);
            if(ids.length>500)return 'ZIP доступен для папок до 500 работ. Используйте Excel или скачайте работы отдельно.';
            const files=[];let size=0;
            for(const [i,item] of ids.entries()){
                const w=await detail(s,item.id);if(!valid(s))return;
                const safe=(item.student_name||'student').replace(/[^\p{L}\p{N} _-]/gu,'_').slice(0,80);
                size+=new TextEncoder().encode(w.source_text+w.report_text).length;if(size>32*1024*1024)return 'Размер ZIP превышает 32 МБ. Скачайте работы отдельно.';
                files.push({name:(i+1)+'-'+safe+'/work.txt',text:w.source_text},{name:(i+1)+'-'+safe+'/report.txt',text:w.report_text});
            }
            if(valid(s)){let archive;try{archive=zip(files);}catch{return 'Размер ZIP превышает 32 МБ. Скачайте работы отдельно.';}download('NeoScan-collection.zip',archive);}
        }));
        $('collections-export').addEventListener('click',()=>run(async s=>{
            if(!folder)return;
            const rows=await pages(()=>sb.from('review_collection_items').select('id,student_name,document_name,score,created_at').eq('user_id',s.uid).eq('collection_id',folder).order('created_at').order('id'),s);
            if(!globalThis.XLSX)throw Error('no xlsx');
            const data=[[t('ФИО студента'),t('Документ'),t('Оценка признаков ИИ'),t('Дата')],...rows.map(w=>[w.student_name,w.document_name,w.score,w.created_at])];
            const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(data),'Results');XLSX.writeFile(book,'NeoScan-collection.xlsx');
        }));
        access();
    }
    return {init,reset,access,open,zip};
})();
globalThis.NeoCollections.init();
