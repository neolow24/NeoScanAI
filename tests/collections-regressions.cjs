// Functional regression tests for the separate collections workspace.
// All accounts, folder names, works, and database responses here are synthetic.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = name => fs.readFileSync(path.join(__dirname, '../assets/js/', name), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

function fixture({folders, works = []} = {}) {
    const ids = new Map(), downloads = [], spreadsheets = [], requests = [], urls = new Map();
    let sequence = 0, urlSequence = 0;
    const owner = 'synthetic-teacher';
    const data = {
        review_collections: folders || [{id:'A',user_id:owner,name:'Class A'}, {id:'B',user_id:owner,name:'Class B'}],
        review_collection_items: works
    };
    const behavior = {fail: () => null};
    class El {
        constructor(tag='div') {
            this.nodeType = 1; this.tagName = tag.toUpperCase(); this.childNodes = [];
            this.attrs = {}; this.handlers = {}; this.value = ''; this.hidden = false; this.disabled = false;
            const classes = new Set();
            this.classList = {toggle(k,v){ if (v) classes.add(k); else classes.delete(k); }, contains:k=>classes.has(k)};
        }
        get children(){return this.childNodes.filter(n=>n.nodeType===1);}
        get firstChild(){return this.childNodes[0] || null;}
        get textContent(){return this.childNodes.map(n=>n.nodeType===3?n.data:n.textContent).join('');}
        set textContent(s){this.replaceChildren(); if(String(s)) this.append({nodeType:3,data:String(s)});}
        append(...nodes){for(const n of nodes){n.parentElement=this;this.childNodes.push(n);}}
        appendChild(n){this.append(n);return n;}
        replaceChildren(...nodes){this.childNodes=[];this.append(...nodes);}
        setAttribute(k,v){this.attrs[k]=String(v);}
        removeAttribute(k){delete this.attrs[k];}
        getAttribute(k){return this.attrs[k]??null;}
        hasAttribute(k){return Object.hasOwn(this.attrs,k);}
        closest(){return null;}
        addEventListener(type,fn){this.handlers[type]=fn;}
        click(){if(this.disabled||this.hidden||this.parentElement?.hidden)return;if(this.download)downloads.push({name:this.download,blob:urls.get(this.href)});else this.handlers.click?.({target:this});}
        submit(){this.handlers.submit?.({preventDefault(){}});}
        focus(){}
        scrollIntoView(){}
    }
    const html = new El('html');
    const get = id => {if(!ids.has(id)){const el=new El();ids.set(id,el);html.append(el);}return ids.get(id);};
    // Attach controls to their actual structural containers so hidden/disabled
    // collective actions are reflected by mocked clicks.
    for(const id of ['collections-zip','collections-export','collections-rename','collections-delete']){
        const ctl=get(id);html.childNodes.splice(html.childNodes.indexOf(ctl),1);get('collections-folder-actions').append(ctl);
    }
    function walk(n) {return [n,...(n.childNodes||[]).flatMap(walk)];}
    const document = {documentElement:html,getElementById:get,createElement:t=>new El(t),
        querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},
        createTreeWalker(root,mask){const nodes=walk(root).slice(1).filter(n=>mask&({1:1,3:4,8:128}[n.nodeType]));let i=-1;return {nextNode(){return nodes[++i]??null;},get currentNode(){return nodes[i];}};}
    };
    function from(table) {
        const request={table,operation:'select',filters:[],orders:[],fields:'*',range:null,limit:null,payload:null,single:false};
        const q={
            select(fields='*'){request.fields=fields;return q;},
            eq(k,v){request.filters.push([k,v]);return q;},
            order(k,options={}){request.orders.push([k,options.ascending!==false]);return q;},
            limit(n){request.limit=n;return q;},
            range(start,end){request.range=[start,end];return q;},
            insert(row){request.operation='insert';request.payload=structuredClone(row);return q;},
            update(row){request.operation='update';request.payload=structuredClone(row);return q;},
            delete(){request.operation='delete';return q;},
            single(){request.single=true;return q;},
            maybeSingle(){request.single=true;return q;},
            then(resolve,reject){
                return Promise.resolve().then(()=>{
                    requests.push(structuredClone(request));
                    const issue=behavior.fail(request);
                    if(issue==='before')return {data:null,error:{message:'Synthetic request failed'}};
                    const rows=data[table];
                    let result=rows.filter(row=>request.filters.every(([k,v])=>row[k]===v));
                    if(request.operation==='insert'){
                        const row={id:'folder-'+(++sequence),created_at:'2026-12-21T12:00:00Z',...request.payload};
                        if(rows.some(r=>r.id===row.id))return {data:null,error:{message:'Synthetic duplicate'}};
                        rows.push(row);result=[row];
                    }
                    if(request.operation==='update')result.forEach(r=>Object.assign(r,request.payload));
                    if(request.operation==='delete')result.forEach(r=>rows.splice(rows.indexOf(r),1));
                    result.sort((a,b)=>{for(const [key,asc] of request.orders){const x=String(a[key]),y=String(b[key]);if(x!==y)return (asc?1:-1)*(x<y?-1:1);}return 0;});
                    if(request.range)result=result.slice(request.range[0],request.range[1]+1);
                    if(request.limit!==null)result=result.slice(0,request.limit);
                    // Emulate an API ceiling so the tests detect truncated metadata.
                    result=result.slice(0,1000);
                    if(request.fields!=='*')result=result.map(row=>Object.fromEntries(request.fields.split(',').map(k=>[k.trim(),row[k.trim()]])));
                    if(issue==='after')return {data:null,error:{message:'Synthetic response lost'}};
                    return {data:request.single?result[0]??null:result,error:null};
                }).then(resolve,reject);
            }
        };return q;
    }
    const ctx=vm.createContext({document,currentUser:{id:owner},currentProfile:{role:'Преподаватель'},
        privilegedSnapshot:()=>({uid:owner}),privilegedSnapshotCurrent:()=>true,
        state:{lastReport:{aiProbability:24},lastAnalyzedText:'synthetic work',currentDocName:'sample.cpp'},
        documentSnapshot:()=>({text:'synthetic work'}),documentSnapshotCurrent:()=>true,
        generatePlainTextReport:()=>'synthetic report',
        crypto:{randomUUID:()=> 'work-'+(++sequence)},sb:{from},Blob,TextEncoder,
        URL:{createObjectURL(blob){const k='blob:'+ ++urlSequence;urls.set(k,blob);return k;},revokeObjectURL(){}},
        setTimeout(){},confirm:()=>true,localStorage:{getItem:()=>null,setItem(){}},
        MutationObserver:class{observe(){}},NodeFilter:{SHOW_ELEMENT:1,SHOW_TEXT:4,SHOW_COMMENT:128},addEventListener(){},
        XLSX:{utils:{book_new:()=>({}),aoa_to_sheet:rows=>rows,book_append_sheet:(book,sheet)=>{book.sheet=sheet;}},
            writeFile:(book,name)=>spreadsheets.push({book,name})}
    });
    ctx.window=ctx;
    vm.runInContext(source('i18n-catalog.js'),ctx);vm.runInContext(source('i18n.js'),ctx);
    vm.runInContext(source('collections.js'),ctx);
    const select=async name=>{const el=get('collections-list').children.find(el=>el.textContent===name);assert.ok(el,name);el.click();await tick();};
    const open=async save=>{ctx.NeoCollections.open(save);await tick();};
    const submit=async name=>{get('collections-student').value=name;get('collections-save').submit();await tick();};
    const refresh=async()=>{get('collections-refresh').click();await tick();};
    const status=()=>get('collections-status').textContent;
    return {ctx,get,data,behavior,requests,downloads,spreadsheets,select,open,submit,refresh,status,walk,owner};
}
const metadata = r=>r.table==='review_collection_items'&&r.operation==='select'&&r.fields.includes('document_name')&&r.fields.includes('created_at');
const writes = f=>f.requests.filter(r=>r.table==='review_collection_items'&&r.operation==='insert');
const item = (id,collection_id='A',source_text='synthetic text')=>({
    id,user_id:'synthetic-teacher',collection_id,student_name:'Student '+id,document_name:'Закрыть',score:24,
    created_at:'2026-12-21T12:00:00Z',source_text,report_text:'synthetic report'
});

test('QA-001: failed refresh preserves a coherent snapshot and blocks stale folder actions',async()=>{
    const f=fixture({works:[item('a')]});await f.open(false);
    assert.equal(f.get('collections-current-title').textContent,'Class A');
    f.data.review_collections.shift();
    f.behavior.fail=r=>metadata(r)?'before':null;await f.refresh();
    assert.equal(f.get('collections-current-title').textContent,'Class A');
    assert.match(f.get('collections-works').textContent,/Student a/);
    assert.ok(f.status());
    const before=f.requests.length;
    f.get('collections-rename').click();f.get('collections-zip').click();
    await tick();
    assert.equal(f.requests.length,before,'stale controls must not fetch/modify the newly selected folder');
    assert.ok(f.get('collections-rename-form').hidden,'rename must not open for stale state');
    f.behavior.fail=()=>null;await f.refresh();
    assert.equal(f.get('collections-current-title').textContent,'Class B');
    f.get('collections-rename').click();assert.equal(f.get('collections-rename-name').value,'Class B');
});
test('QA-001: failure while switching folders leaves the prior rendered snapshot intact',async()=>{
    const f=fixture({works:[item('a')]});await f.open(false);
    f.behavior.fail=r=>metadata(r)?'before':null;
    await f.select('Class B');
    assert.equal(f.get('collections-current-title').textContent,'Class A');
    assert.match(f.get('collections-works').textContent,/Student a/);
});
test('QA-002: a definitively absent failed save can be corrected and retried with the same ID',async()=>{
    const f=fixture();await f.open(true);
    f.behavior.fail=r=>r.operation==='insert'&&r.table==='review_collection_items'?'before':null;
    await f.submit('Student typo');
    assert.equal(f.data.review_collection_items.length,0);assert.equal(writes(f).length,1);
    const id=writes(f)[0].payload.id;
    f.behavior.fail=()=>null;await f.select('Class B');await f.submit('Student corrected');
    assert.equal(f.data.review_collection_items.length,1);
    assert.equal(f.data.review_collection_items[0].id,id);
    assert.equal(f.data.review_collection_items[0].student_name,'Student corrected');
    assert.equal(f.data.review_collection_items[0].collection_id,'B');
    assert.equal(f.get('collections-save').hidden,true);
});
test('QA-002: an earlier committed write with lost response is recognized, not duplicated after a correction',async()=>{
    const f=fixture();await f.open(true);
    f.behavior.fail=r=>r.table==='review_collection_items'&&(r.operation==='insert'?'after':r.single?'before':null);
    await f.submit('Student original');
    assert.equal(f.data.review_collection_items.length,1);
    f.behavior.fail=()=>null;await f.select('Class B');await f.submit('Student corrected');
    assert.equal(f.data.review_collection_items.length,1);
    assert.equal(f.data.review_collection_items[0].student_name,'Student original');
    assert.equal(f.data.review_collection_items[0].collection_id,'A');
    assert.equal(f.get('collections-save').hidden,true,'confirmed earlier save should terminate pending submission');
    assert.ok(f.status(),'the UI must disclose the earlier committed save');
});
test('QA-003: confirmed save hides the form despite a subsequent metadata refresh failure',async()=>{
    const f=fixture();await f.open(true);
    f.behavior.fail=r=>metadata(r)?'before':null;await f.submit('Student test');
    assert.equal(f.data.review_collection_items.length,1);
    assert.equal(f.get('collections-save').hidden,true);
    assert.ok(f.status());
    assert.notEqual(f.status(),'Не удалось выполнить операцию. Обновите список.','confirmed save should have distinct status');
    f.behavior.fail=()=>null;await f.refresh();
    assert.match(f.get('collections-works').textContent,/Student test/);
});
test('QA-004: all metadata is loaded in ordered pages, counted accurately, and exported to Excel',async()=>{
    const works=Array.from({length:1001},(_,i)=>item(String(i).padStart(4,'0')));
    const folders=Array.from({length:501},(_,i)=>({id:i===0?'A':'folder-'+i,name:'Class '+String(i).padStart(4,'0'),user_id:'synthetic-teacher'}));
    const f=fixture({works,folders});await f.open(false);
    assert.equal(f.get('collections-list').children.length,501);
    assert.match(f.get('collections-count').textContent,/1[\s,.]?001/);
    assert.equal(f.get('collections-works').children.length,25);
    assert.match(f.get('collections-works').textContent,/Student 0000/);
    assert.doesNotMatch(f.get('collections-works').textContent,/Student 1000/);
    // Search is applied before UI pagination: the last loaded row is findable
    // without opening the 41st page. Export must ignore this active filter.
    const search=f.get('collections-search');search.value='Student 1000';search.handlers.input({target:search});await tick();
    assert.equal(f.get('collections-works').children.length,1);
    assert.match(f.get('collections-works').textContent,/Student 1000/);
    const pages=f.requests.filter(metadata);
    assert.ok(pages.length>1);assert.ok(pages.every(p=>p.range&&p.orders.some(([key])=>key==='id')));
    f.get('collections-export').click();await tick();
    assert.equal(f.spreadsheets.length,1);
    assert.equal(f.spreadsheets[0].book.sheet.length,1002);
});
test('QA-004: ZIP reports the 500-work limit without silently exporting a partial archive',async()=>{
    const f=fixture({works:Array.from({length:501},(_,i)=>item(String(i)))});await f.open(false);
    f.get('collections-zip').click();await tick();
    assert.equal(f.downloads.length,0);assert.match(f.status(),/500/);
});
test('QA-004: ZIP explicitly reports the 32 MiB archive limit',async()=>{
    const large='x'.repeat(3999999);
    const f=fixture({works:Array.from({length:9},(_,i)=>item(String(i),'A',large))});await f.open(false);
    f.get('collections-zip').click();await tick();
    assert.equal(f.downloads.length,0);assert.match(f.status(),/32/);
});
test('QA-005–006: visible row Delete and date update on locale switch; user filename remains literal',async()=>{
    const f=fixture({works:[item('a')]});await f.open(false);
    const row=f.get('collections-works').children[0];
    const buttons=f.walk(row).filter(el=>el.tagName==='BUTTON');
    const del=buttons.find(el=>el.textContent==='Удалить');assert.ok(del);
    const detail=()=>f.get('collections-works').children[0].children[0].textContent;
    for(const [lang,translated] of [['en','Delete'],['kk','Жою'],['ru','Удалить']]){
        f.ctx.NeoI18n.setLanguage(lang);
        const liveRow=f.get('collections-works').children[0];
        assert.ok(f.walk(liveRow).some(el=>el.tagName==='BUTTON'&&el.textContent===translated),translated);
        assert.match(detail(),/Закрыть/);
        assert.ok(detail().includes(new Date('2026-12-21T12:00:00Z').toLocaleDateString(lang)),detail());
    }
});

// Confirmed mutations and list synchronization are distinct outcomes. Never
// ask the teacher to repeat an operation which was already acknowledged.
test('QA-007: confirmed folder creation survives a subsequent metadata failure',async()=>{
    const f=fixture();await f.open(false);
    f.behavior.fail=r=>metadata(r)?'before':null;
    f.get('collections-name').value='Class new';f.get('collections-create').submit();await tick();
    assert.equal(f.data.review_collections.filter(r=>r.name==='Class new').length,1);
    assert.equal(f.status(),'Папка создана. Не удалось обновить список.');
    assert.equal(f.get('collections-name').value,'');
    assert.equal(f.get('collections-rename').disabled,true);
    f.behavior.fail=()=>null;await f.refresh();
    assert.ok(f.get('collections-list').children.some(el=>el.textContent==='Class new'));
    assert.equal(f.requests.filter(r=>r.table==='review_collections'&&r.operation==='insert').length,1);
});
test('QA-007: confirmed folder rename survives a subsequent metadata failure',async()=>{
    const f=fixture({works:[item('x')]});await f.open(false);
    f.get('collections-rename').click();f.get('collections-rename-name').value='Class renamed';
    f.behavior.fail=r=>metadata(r)?'before':null;f.get('collections-rename-form').submit();await tick();
    assert.equal(f.data.review_collections.find(r=>r.id==='A').name,'Class renamed');
    assert.equal(f.status(),'Папка переименована. Не удалось обновить список.');
    assert.equal(f.get('collections-rename-form').hidden,true);
    assert.equal(f.get('collections-delete').disabled,true);
    f.behavior.fail=()=>null;await f.refresh();
    assert.equal(f.get('collections-current-title').textContent,'Class renamed');
    assert.equal(f.requests.filter(r=>r.table==='review_collections'&&r.operation==='update').length,1);
});
test('QA-007: confirmed empty folder deletion survives a subsequent metadata failure',async()=>{
    const f=fixture();await f.open(false);
    f.behavior.fail=r=>metadata(r)?'before':null;f.get('collections-delete').click();await tick();
    assert.ok(!f.data.review_collections.some(r=>r.id==='A'));
    assert.equal(f.status(),'Папка удалена. Не удалось обновить список.');
    assert.equal(f.get('collections-zip').disabled,true);
    f.behavior.fail=()=>null;await f.refresh();
    assert.equal(f.get('collections-current-title').textContent,'Class B');
    assert.equal(f.get('collections-list').children.length,1);
    assert.equal(f.requests.filter(r=>r.table==='review_collections'&&r.operation==='delete').length,1);
});
test('QA-007: confirmed work move survives a subsequent metadata failure',async()=>{
    const f=fixture({works:[item('x')]});await f.open(false);
    const move=f.walk(f.get('collections-works')).find(el=>el.tagName==='SELECT');assert.ok(move);
    move.value='B';
    f.behavior.fail=r=>metadata(r)?'before':null;move.handlers.change();await tick();
    assert.equal(f.data.review_collection_items[0].collection_id,'B');
    assert.equal(f.status(),'Работа перемещена. Не удалось обновить список.');
    assert.equal(f.get('collections-export').disabled,true);
    f.behavior.fail=()=>null;await f.refresh();
    assert.doesNotMatch(f.get('collections-works').textContent,/Student x/);
    await f.select('Class B');assert.match(f.get('collections-works').textContent,/Student x/);
    assert.equal(f.requests.filter(r=>r.table==='review_collection_items'&&r.operation==='update').length,1);
});
test('QA-007: confirmed work deletion survives a subsequent metadata failure',async()=>{
    const f=fixture({works:[item('x')]});await f.open(false);
    const del=f.walk(f.get('collections-works')).find(el=>el.tagName==='BUTTON'&&el.textContent==='Удалить');assert.ok(del);
    f.behavior.fail=r=>metadata(r)?'before':null;del.click();await tick();
    assert.equal(f.data.review_collection_items.length,0);
    assert.equal(f.status(),'Работа удалена. Не удалось обновить список.');
    assert.equal(f.get('collections-export').disabled,true);
    f.behavior.fail=()=>null;await f.refresh();
    assert.doesNotMatch(f.get('collections-works').textContent,/Student x/);
    assert.equal(f.requests.filter(r=>r.table==='review_collection_items'&&r.operation==='delete').length,1);
});


// UI pagination is purely presentational; searches and exports use the complete
// metadata set already loaded from the synthetic API.
const pageItems=(length,folder='A',prefix='a')=>Array.from({length},(_,i)=>item(prefix+String(i).padStart(3,'0'),folder));
const visibleNames=f=>f.get('collections-works').children
    .map(row=>row.children[0]?.children[0]?.textContent).filter(Boolean);
const searchInput=async(f,value)=>{
    const field=f.get('collections-search');field.value=value;field.handlers.input({target:field});await tick();
};
const pageClick=async(f,id)=>{f.get(id).click();await tick();};

test('QA-008: pagination navigates all rows once, with disabled first/last controls and no additional API reads',async()=>{
    const f=fixture({works:pageItems(51)});await f.open(false);
    const count=f.requests.length, seen=[];
    assert.equal(f.get('collections-prev').disabled,true);
    assert.equal(f.get('collections-next').disabled,false);
    assert.equal(f.get('collections-pagination').hidden,false);
    assert.ok(f.get('collections-page-info').textContent);
    seen.push(...visibleNames(f));assert.equal(seen.length,25);
    await pageClick(f,'collections-next');assert.equal(visibleNames(f).length,25);
    assert.equal(f.get('collections-prev').disabled,false);
    seen.push(...visibleNames(f));
    await pageClick(f,'collections-next');assert.deepEqual(visibleNames(f),['Student a050']);
    assert.equal(f.get('collections-next').disabled,true);
    seen.push(...visibleNames(f));assert.equal(new Set(seen).size,51);
    assert.equal(f.requests.length,count,'page navigation must not refetch metadata');
    await pageClick(f,'collections-prev');assert.equal(visibleNames(f)[0],'Student a025');
});

test('QA-008: search finds a last-page row, preserves folder count, and resets to first page when cleared',async()=>{
    const f=fixture({works:pageItems(76)});await f.open(false);
    await pageClick(f,'collections-next');assert.equal(visibleNames(f)[0],'Student a025');
    const requestCount=f.requests.length;
    await searchInput(f,'Student a075');assert.deepEqual(visibleNames(f),['Student a075']);
    assert.match(f.get('collections-count').textContent,/76/);
    assert.equal(f.get('collections-prev').disabled,true);
    await searchInput(f,'missing work');assert.equal(visibleNames(f).length,0);
    await searchInput(f,'');assert.equal(visibleNames(f).length,25);
    assert.equal(visibleNames(f)[0],'Student a000');assert.equal(f.requests.length,requestCount);
});

test('QA-008: refreshing preserves a valid page; selecting a different folder resets to its first page',async()=>{
    const f=fixture({works:[...pageItems(52),...pageItems(30,'B','b')]});await f.open(false);
    await pageClick(f,'collections-next');assert.equal(visibleNames(f)[0],'Student a025');
    await f.refresh();assert.equal(visibleNames(f)[0],'Student a025');
    await f.select('Class B');assert.equal(visibleNames(f)[0],'Student b000');
    assert.equal(f.get('collections-prev').disabled,true);
    await pageClick(f,'collections-next');assert.equal(visibleNames(f)[0],'Student b025');
    await f.select('Class A');assert.equal(visibleNames(f)[0],'Student a000');
});

test('QA-008: deletion of the last item on the last page clamps to the remaining page',async()=>{
    const f=fixture({works:pageItems(26)});await f.open(false);
    await pageClick(f,'collections-next');assert.deepEqual(visibleNames(f),['Student a025']);
    const del=f.walk(f.get('collections-works')).find(el=>el.tagName==='BUTTON'&&el.textContent==='Удалить');assert.ok(del);
    del.click();await tick();
    assert.equal(f.data.review_collection_items.length,25);
    assert.equal(visibleNames(f).length,25);assert.equal(visibleNames(f)[0],'Student a000');
    assert.equal(f.get('collections-prev').disabled,true);
    assert.equal(f.get('collections-next').disabled,true);
});

test('QA-008: moving the last item on the last page clamps the source page and exposes the moved work in its destination',async()=>{
    const f=fixture({works:pageItems(26)});await f.open(false);
    await pageClick(f,'collections-next');assert.deepEqual(visibleNames(f),['Student a025']);
    const move=f.walk(f.get('collections-works')).find(el=>el.tagName==='SELECT');assert.ok(move);
    move.value='B';move.handlers.change();await tick();
    assert.equal(visibleNames(f).length,25);assert.equal(visibleNames(f)[0],'Student a000');
    assert.equal(f.get('collections-prev').disabled,true);
    await f.select('Class B');assert.deepEqual(visibleNames(f),['Student a025']);
});

test('QA-008: filtered multi-page folder ZIP and Excel still export all 26 works',async()=>{
    const f=fixture({works:pageItems(26)});await f.open(false);
    await searchInput(f,'Student a025');assert.deepEqual(visibleNames(f),['Student a025']);
    f.get('collections-export').click();await tick();
    assert.equal(f.spreadsheets[0].book.sheet.length,27);
    f.get('collections-zip').click();await tick();
    assert.equal(f.downloads.length,1);
    const bytes=Buffer.from(await f.downloads[0].blob.arrayBuffer());
    assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50,'ZIP end marker');
    assert.equal(bytes.readUInt16LE(bytes.length-12),52,'26 works plus 26 reports');
});

test('QA-008: active pagination information updates when switching locale without changing page',async()=>{
    const f=fixture({works:pageItems(51)});await f.open(false);
    await pageClick(f,'collections-next');assert.equal(visibleNames(f)[0],'Student a025');
    const ru=f.get('collections-page-info').textContent;
    for(const locale of ['en','kk']){
        f.ctx.NeoI18n.setLanguage(locale);
        const label=f.get('collections-page-info').textContent;
        assert.ok(label);assert.notEqual(label,ru);
        assert.equal(visibleNames(f)[0],'Student a025');
    }
    f.ctx.NeoI18n.setLanguage('ru');
    assert.equal(f.get('collections-page-info').textContent,ru);
});
