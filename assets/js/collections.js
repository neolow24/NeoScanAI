// Personal archive of completed checks, separate from working media documents.
globalThis.NeoCollections = (() => {
    const $ = id => document.getElementById(id);
    const dialog = () => $('collections-dialog');
    let session = null, folders = [], works = [], folder = null, pending = null, busy = false;
    const teacher = () => !!currentUser && currentProfile?.role === 'Преподаватель';
    const valid = s => session === s && privilegedSnapshotCurrent(s) && teacher() && dialog()?.open;
    const t = key => globalThis.NeoI18n?.t(key) || key;
    function label(el, key) { NeoI18n.writeText(el,key); return el; }
    function node(tag, value, cls='') { const el=document.createElement(tag);el.className=cls;el.textContent=value;return el; }
    function button(key, fn) { const el=label(node('button','', 'collection-btn'),key);el.type='button';el.addEventListener('click',fn);return el; }
    function status(key) { label($('collections-status'),key); }
    function reset() {
        session=null;folders=[];works=[];folder=null;pending=null;busy=false;
        if(dialog()?.open)dialog().close();
        dialog()?.removeAttribute('aria-busy');
        for(const id of ['collections-list','collections-works']) $(id)?.replaceChildren();
        for(const id of ['collections-name','collections-student','collections-search']) if($(id))$(id).value='';
        if($('collections-save'))$('collections-save').hidden=true;
    }
    function access() {
        for(const id of ['collections-open','collections-save-result']) {const el=$(id);if(el)el.classList.toggle('hidden',!teacher());}
        if(!teacher())reset();
    }
    async function query(q,s) {
        if(!valid(s))throw Error('stale');
        const {data,error}=await q;
        if(!valid(s)||error)throw Error('query');
        return data;
    }
    async function run(fn) {
        const s=session;if(!valid(s)||busy)return;
        busy=true;dialog().setAttribute('aria-busy','true');
        try {await fn(s);if(valid(s))status('');}
        catch {if(valid(s))status('Не удалось выполнить операцию. Обновите список.');}
        finally {if(valid(s)){busy=false;dialog().removeAttribute('aria-busy');}}
    }
    async function load(s) {
        const nextFolders=await query(sb.from('review_collections').select('id,name').eq('user_id',s.uid).order('name').limit(500),s);
        if(!valid(s))return;folders=nextFolders;
        if(!folders.some(f=>f.id===folder))folder=folders[0]?.id||null;
        const nextWorks=folder?await query(sb.from('review_collection_items').select('id,student_name,document_name,score,created_at').eq('user_id',s.uid).eq('collection_id',folder).order('created_at',{ascending:false}).limit(500),s):[];
        if(valid(s)){works=nextWorks;render();}
    }
    function render() {
        const list=$('collections-list');list.replaceChildren();
        for(const f of folders){
            const b=node('button','','collection-btn');b.type='button';b.addEventListener('click',()=>run(async s=>{folder=f.id;await load(s);}));
            b.textContent=f.name;b.setAttribute('aria-pressed',String(folder===f.id));list.append(b);
        }
        $('collections-save').hidden=!pending;
        $('collections-folder-actions').hidden=!folder;
        const items=$('collections-works');items.replaceChildren();
        const search=$('collections-search').value.toLocaleLowerCase();
        for(const w of works.filter(x=>(x.student_name+' '+x.document_name).toLocaleLowerCase().includes(search))){
            const row=node('div','','collection-row');const info=node('div','');
            info.append(node('strong',w.student_name),node('small',w.document_name+' · '+w.score+'% · '+new Date(w.created_at).toLocaleDateString(NeoI18n.language)));
            row.append(info,button('Скачать работу',()=>run(async s=>{const data=await detail(s,w.id);download(data.document_name+'.txt',data.source_text);})),
                button('Скачать отчёт',()=>run(async s=>{const data=await detail(s,w.id);download(data.document_name+'-report.txt',data.report_text);})),
                button('Переместить',()=>run(async s=>{
                    const target=folders.find(f=>f.name===prompt(t('Введите название папки назначения')));
                    if(target&&target.id!==folder&&valid(s)){await query(sb.from('review_collection_items').update({collection_id:target.id}).eq('user_id',s.uid).eq('id',w.id).select('id').single(),s);await load(s);}
                })),
                button('Удалить',()=>run(async s=>{if(confirm(t('Удалить сохранённую работу?'))&&valid(s)){await query(sb.from('review_collection_items').delete().eq('user_id',s.uid).eq('id',w.id).select('id').single(),s);await load(s);}})));
            items.append(row);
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
            if(offset+body.length>32*1024*1024)throw Error('archive too big');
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
        reset();session=privilegedSnapshot();
        if(save){
            const snap=documentSnapshot();
            if(!state.lastReport||!documentSnapshotCurrent(snap)||snap.text!==state.lastAnalyzedText)return reset();
            const score=state.lastReport.aiProbability;
            if(!Number.isFinite(score)||score<0||score>100)return reset();
            pending={document_name:state.currentDocName,source_text:snap.text,report_text:generatePlainTextReport(),score:Math.round(score)};
        }
        dialog().showModal();status('');$('collections-save').hidden=!pending;void run(load);
    }
    function init() {
        $('collections-open').addEventListener('click',()=>open());
        $('collections-save-result').addEventListener('click',()=>open(true));
        $('collections-close').addEventListener('click',reset);
        dialog().addEventListener('close',()=>{if(!dialog().open)reset();});
        $('collections-refresh').addEventListener('click',()=>run(load));
        $('collections-search').addEventListener('input',render);
        $('collections-create').addEventListener('submit',e=>{e.preventDefault();void run(async s=>{
            const name=$('collections-name').value.trim();if(!name)return;
            const row=await query(sb.from('review_collections').insert({user_id:s.uid,name}).select('id').single(),s);
            folder=row.id;$('collections-name').value='';await load(s);
        });});
        $('collections-save').addEventListener('submit',e=>{e.preventDefault();void run(async s=>{
            const student_name=$('collections-student').value.trim();if(!folder||!pending||!student_name)throw Error('missing folder or student');
            if(!pending.request)pending.request={id:crypto.randomUUID(),user_id:s.uid,collection_id:folder,student_name,document_name:pending.document_name,source_text:pending.source_text,report_text:pending.report_text,score:pending.score};
            const request=pending.request;
            if(request.collection_id!==folder||request.student_name!==student_name)throw Error('retry original');
            try {await query(sb.from('review_collection_items').insert(request).select('id').single(),s);}
            catch(err){
                if(!valid(s))throw err;
                const existing=await query(sb.from('review_collection_items').select('id,user_id,collection_id,student_name,document_name,source_text,report_text,score').eq('user_id',s.uid).eq('id',request.id).maybeSingle(),s);
                if(!existing||Object.keys(request).some(k=>request[k]!==existing[k]))throw err;
            }
            pending=null;$('collections-student').value='';await load(s);
        });});
        $('collections-rename').addEventListener('click',()=>run(async s=>{
            const name=prompt(t('Новое название папки'),folders.find(f=>f.id===folder)?.name)?.trim();
            if(name&&valid(s)){await query(sb.from('review_collections').update({name}).eq('user_id',s.uid).eq('id',folder).select('id').single(),s);await load(s);}
        }));
        $('collections-delete').addEventListener('click',()=>run(async s=>{
            if(confirm(t('Удалить папку? Сначала удалите или переместите работы.'))&&valid(s)){await query(sb.from('review_collections').delete().eq('user_id',s.uid).eq('id',folder).select('id').single(),s);await load(s);}
        }));
        $('collections-zip').addEventListener('click',()=>run(async s=>{
            const ids=await query(sb.from('review_collection_items').select('id,student_name').eq('user_id',s.uid).eq('collection_id',folder).order('created_at').limit(501),s);
            if(ids.length>500)throw Error('too many');
            const files=[];let size=0;
            for(const [i,item] of ids.entries()){
                const w=await detail(s,item.id);if(!valid(s))return;
                const safe=(item.student_name||'student').replace(/[^\p{L}\p{N} _-]/gu,'_').slice(0,80);
                size+=new TextEncoder().encode(w.source_text+w.report_text).length;if(size>32*1024*1024)throw Error('archive too big');
                files.push({name:(i+1)+'-'+safe+'/work.txt',text:w.source_text},{name:(i+1)+'-'+safe+'/report.txt',text:w.report_text});
            }
            if(valid(s))download('NeoScan-collection.zip',zip(files));
        }));
        $('collections-export').addEventListener('click',()=>run(async s=>{
            const rows=await query(sb.from('review_collection_items').select('student_name,document_name,score,created_at').eq('user_id',s.uid).eq('collection_id',folder).order('created_at').limit(501),s);
            if(rows.length>500)throw Error('too many');
            if(!globalThis.XLSX)throw Error('no xlsx');
            const data=[[t('ФИО студента'),t('Документ'),t('Оценка признаков ИИ'),t('Дата')],...rows.map(w=>[w.student_name,w.document_name,w.score,w.created_at])];
            const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(data),'Results');XLSX.writeFile(book,'NeoScan-collection.xlsx');
        }));
        access();
    }
    return {init,reset,access,zip};
})();
globalThis.NeoCollections.init();
