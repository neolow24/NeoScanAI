// Independent report-fidelity tests. No real accounts, database or provider.
const assert = require('node:assert/strict');
const test = require('node:test');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '../assets/js', name + '.js'), 'utf8');
const sample = '\n    Water evaporates in the classroom experiment.\n  Жаңа зерттеу.\n';
const factor = 'Синтаксис и операторные «слитки»';
const category = 'Информатика (Человек)';

function fixture() {
    const nodes = new Map(), writes = [], toasts = [], copied = [];
    const get = id => {
        if (!nodes.has(id)) nodes.set(id, {value:'',textContent:'',innerHTML:'',style:{},
            setAttribute(){},classList:{add(){},remove(){}},querySelectorAll(){return []}});
        return nodes.get(id);
    };
    const document = {documentElement:{},querySelector:()=>null,querySelectorAll:()=>[],getElementById:get,
        addEventListener(){},createTreeWalker(){return {nextNode(){return null;}};}};
    const ctx = vm.createContext({document,Blob,TextEncoder,TextDecoder,localStorage:{getItem:()=>null,setItem(){}},
        NodeFilter:{SHOW_ELEMENT:1,SHOW_TEXT:4,SHOW_COMMENT:128},MutationObserver:class{observe(){}},addEventListener(){},
        lucide:{createIcons(){}}, escapeHtml:s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
        currentUser:{id:'synthetic'},accountSwitchPending:false,privilegedAccessGeneration:0,sb:{},beginLibraryIntent(){},rememberProtectedItems(){},
        accountSnapshot:()=>({uid:'synthetic'}),workspaceSnapshot:()=>({uid:'synthetic'}),workspaceSnapshotCurrent:()=>true,
        persistLibrary:(snap,items)=>{assert.equal(snap.uid,'synthetic');writes.push(...items);return Promise.resolve();},
        libraryRecord:()=>null,libraryRecordToken:()=>null,formatBytes:()=>'',showToast:t=>toasts.push(t),
        navigator:{clipboard:{writeText:async text=>copied.push(text)}},isSecureContext:true
    });
    ctx.window=ctx;
    vm.runInContext(read('presets'),ctx);
    for (const file of ['editor','i18n-catalog','i18n','analysis-core','analysis','results','sharing'])
        vm.runInContext(read(file),ctx);
    // editor.js declares the persistence transport; substitute only that boundary.
    ctx.persistLibrary=(snap,items)=>{assert.equal(snap.uid,'synthetic');writes.push(...items);return Promise.resolve();};
    const state=vm.runInContext('state',ctx);
    const setup=(text=sample)=>{
        get('source-input').value=text;
        state.currentDocName='Жұмыс.txt'; state.systemDocName=false;
        state.lastAnalyzedText=text;
        state.analysisRun={finished:true,text,docName:state.currentDocName,mode:'local'};
        state.lastReport=ctx.analyzeLocally(text);
    };
    return {ctx,state,get,writes,toasts,copied,setup};
}

test('RF: saving completed report to library retains exact whitespace and matching score',async()=>{
    const f=fixture();f.setup(sample);
    await f.ctx.saveCurrentToLibrary();
    assert.equal(f.writes.length,1);assert.equal(f.writes[0].content,sample);
    assert.equal(f.writes[0].lastScore,f.state.lastReport.aiProbability);
});

for(const situation of ['edited text','renamed document','pending analysis','missing report','out of range score'])
    test('RF: saving '+situation+' does not attach a stale score',async()=>{
        const f=fixture();f.setup();
        if(situation==='edited text')f.get('source-input').value+='new';
        if(situation==='renamed document')f.state.currentDocName='Different.txt';
        if(situation==='pending analysis')f.state.analysisRun.finished=false;
        if(situation==='missing report')f.state.lastReport=null;
        if(situation==='out of range score')f.state.lastReport.aiProbability=101;
        await f.ctx.saveCurrentToLibrary();
        assert.equal(f.writes.length,1);assert.equal(f.writes[0].lastScore,null);
        assert.equal(f.writes[0].content,f.get('source-input').value);
    });

test('RF: whitespace-only editor content does not create a library record',async()=>{
    const f=fixture();f.setup();f.get('source-input').value='\n\t ';await f.ctx.saveCurrentToLibrary();
    assert.equal(f.writes.length,0);assert.equal(f.toasts.length,1);
});

function externalReport(f) {
    return f.ctx.reconcileExternalReport({aiProbability:55,verdictSummary:'Synthetic evaluation',
        xaiFactors:[1,2,3,4].map(()=>({label:factor,score:50})),
        lexicalMarkers:[{text:'literal source',kind:'human',category}],
        defenseQuestions:[{target:'Knowledge',snippet:'Жаңа зерттеу',question:'What does this mean?',expectedAnswer:'A new study'}]
    },sample);
}
test('RF: provider XAI and lexical category that collide with dictionary are not translated',()=>{
    const f=fixture();f.setup();const r=externalReport(f);
    f.state.lastReport=r;f.ctx.renderResults(r,'NeoScan Lite (офлайн)',true,0);
    assert.notEqual(f.ctx.NeoI18n.t(factor,'en'),factor);assert.notEqual(f.ctx.NeoI18n.t(category,'en'),category);
    assert.doesNotMatch(f.get('xai-factors-container').innerHTML,/<!--neo-i18n-->Синтаксис и операторные «слитки»<!--\/neo-i18n-->/);
    assert.doesNotMatch(f.get('lexical-tags-container').innerHTML,/data-neo-i18n-title/);
    assert.match(f.get('lexical-tags-container').innerHTML,/Информатика \(Человек\)/);
});

test('RF: local and fallback system labels are still marked translatable',()=>{
    const f=fixture();const text='int main(){\n int a=1,b=2;\n return a+b;\n}';
    f.setup(text);const report=f.state.lastReport;
    f.ctx.renderResults(report,'NeoScan Lite (офлайн)',false,0);
    assert.match(f.get('xai-factors-container').innerHTML,/<!--neo-i18n-->Синтаксис и операторные «слитки»<!--\/neo-i18n-->/);
    assert.ok(report.lexicalMarkers.length>0);
    assert.match(f.get('lexical-tags-container').innerHTML,/data-neo-i18n-title/);
    const fallback=f.ctx.reconcileExternalReport({aiProbability:55,xaiFactors:[{score:20},{score:30},{score:40},{score:50}]},text);
    f.state.lastReport=fallback;f.ctx.renderResults(fallback,'NeoScan Lite (резерв)',false,0);
    assert.match(f.get('xai-factors-container').innerHTML,/<!--neo-i18n-->Синтаксис и операторные «слитки»<!--\/neo-i18n-->/);
    assert.match(f.get('lexical-tags-container').innerHTML,/data-neo-i18n-title/);
});

test('RF: finished report context and question excerpt survive TXT and unchanged JSON in RU/KK/EN',async()=>{
    const f=fixture();f.setup();const r=externalReport(f);
    f.state.analysisRun.mode='cloud_auto';
    f.ctx.finishAnalysis(f.state.analysisRun,r,'NeoScan Plus (из кэша • 0 кред.)',true,2);
    const saved=f.state.lastReport,before=JSON.stringify(saved);
    assert.equal(saved.analysisContext.engineLabel,'NeoScan Plus (из кэша • 0 кред.)');
    assert.equal(saved.analysisContext.usedCloud,true);assert.equal(saved.analysisContext.requestedMode,'cloud_auto');assert.equal(saved.analysisContext.piiMaskedCount,2);
    const labels={
        ru:['NeoScanAI — ОТЧЕТ','Режим анализа:','Фрагмент из документа:'],
        kk:['NeoScanAI — ЕСЕП',f.ctx.NeoI18n.t('Режим анализа: {0}','kk').split('{0}')[0],f.ctx.NeoI18n.t('Фрагмент из документа:','kk')],
        en:['NeoScanAI — REPORT','Analysis mode:','Document excerpt:']
    };
    for(const locale of ['ru','kk','en']){
        f.ctx.NeoI18n.setLanguage(locale);
        const out=f.ctx.generatePlainTextReport();
        for(const label of labels[locale])assert.ok(out.includes(label),locale+': '+label+'\n'+out);
        assert.ok(out.includes('Жұмыс.txt'));assert.ok(out.includes('Жаңа зерттеу'));
        assert.ok(out.includes('What does this mean?'));assert.ok(out.includes('Synthetic evaluation'));
        assert.ok(out.includes(f.ctx.NeoI18n.t('NeoScan Plus (из кэша • 0 кред.)',locale)));
        await f.ctx.copyJsonReport();
        assert.equal(JSON.stringify(JSON.parse(f.copied.at(-1))),before);
        assert.equal(JSON.stringify(saved),before);
    }
});

test('RF: local fallback context is distinguishable from ordinary local analysis in all locales',()=>{
    const f=fixture();f.setup();f.state.analysisRun.mode='cloud_auto';
    f.ctx.finishAnalysis(f.state.analysisRun,f.state.lastReport,'NeoScan Lite (резерв NeoScan Plus)',false,0);
    const report=f.state.lastReport;
    assert.equal(report.analysisContext.usedCloud,false);assert.equal(report.analysisContext.requestedMode,'cloud_auto');
    for(const locale of ['ru','kk','en']){
        f.ctx.NeoI18n.setLanguage(locale);
        const txt=f.ctx.generatePlainTextReport(),label=f.ctx.NeoI18n.t('NeoScan Lite (резерв NeoScan Plus)',locale);
        assert.ok(txt.includes(label));assert.notEqual(label,f.ctx.NeoI18n.t('NeoScan Lite (офлайн)',locale));
    }
});
