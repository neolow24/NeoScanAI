// Functional report-quality regression tests. All documents and provider
// responses below are synthetic; no network, real submissions or authorship labels.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
function fixture() {
    const document = { documentElement:{}, querySelector:()=>null, querySelectorAll:()=>[],
        addEventListener(){}, createTreeWalker(){return {nextNode(){return null;}};} };
    const ctx = vm.createContext({document,state:{defenseRotation:0},
        localStorage:{getItem:()=>null,setItem(){}},NodeFilter:{SHOW_ELEMENT:1,SHOW_TEXT:4,SHOW_COMMENT:128},
        MutationObserver:class{observe(){}},addEventListener(){}});
    ctx.window = ctx;
    for (const file of ['i18n-catalog.js','i18n.js','analysis-core.js','analysis.js','results.js']) {
        vm.runInContext(fs.readFileSync(path.join(root,'assets/js',file),'utf8'),ctx);
    }
    return {ctx,api:ctx.NeoI18n};
}
const metric = (report, label) => {
    const found = report.formatting.metrics.find(m=>label.test(m.label));
    assert.ok(found, 'Missing metric: '+label);
    return found;
};
const plain = value => JSON.parse(JSON.stringify(value));
const text = 'The experiment used water. Water evaporated after heating.';
const providerSummary = 'Synthetic provider explanation of style observations.';
const cloud = segments => ({aiProbability:50,segments,verdictSummary:providerSummary});
const insufficient = /недостаточно\s+данных|нет\s+(?:данных|наблюдений)|не\s+применимо/iu;

test('AQ-003: filtered-out cloud segments fall back to nonempty original local fragments',()=>{
    const {ctx}=fixture();
    const local=ctx.analyzeLocally(text);
    for(const payload of [[],[{text:' ',score:50}],[{text:'\n\t',score:50},{text:'',score:50}], [null, {text:123}, {}, 'invalid']]) {
        const report=ctx.reconcileExternalReport(cloud(payload),text);
        assert.deepEqual(plain(report.segments),plain(local.segments));
        assert.deepEqual(plain(report.distribution),plain(local.distribution));
        assert.ok(report.segments.length>0);
        assert.equal(report.hybridSummary.providerSummary,providerSummary);
        assert.equal(report.aiProbability,50,'unchanged overall hybrid score for this regression fixture');
        assert.equal(Object.values(report.distribution).reduce((sum,pct)=>sum+pct,0),100);
    }
});

test('AQ-003: valid cloud fragment stays verbatim, blank sibling is removed',()=>{
    const {ctx}=fixture();
    const excerpt='Water evaporated after heating.';
    const providerReason='Synthetic model observation.';
    const report=ctx.reconcileExternalReport(cloud([{text:' ',score:50},{text:excerpt,score:55,reason:providerReason}]),text);
    assert.equal(report.segments.length,1);
    assert.equal(report.segments[0].text,excerpt);
    assert.equal(report.segments[0].reason,providerReason);
    assert.equal(report.hybridSummary.providerSummary,providerSummary);
    assert.equal(report.hybridSummary.cloudScore,50);
});

test('AQ-004: short RU/KK/EN prose without enough sentences does not report a measured CV or indent percentage',()=>{
    const {ctx}=fixture();
    for(const input of ['Лёд тает в тёплой воде.','Су мұзға айналады.','Ice melts in warm water.',text]) {
        const report=ctx.analyzeLocally(input);
        const cv=metric(report,/Ритм предложений/iu);
        const indent=metric(report,/Отступы и табуляция/iu);
        for(const m of [cv,indent]) {
            assert.equal(m.available,false,input+': '+m.label);
            assert.match(m.value,insufficient);
            assert.doesNotMatch(m.value,/\d+(?:[.,]\d+)?\s*%|\d+[.,]\d+/u);
        }
        assert.doesNotMatch(report.formatting.summary,/(?:CV\)?\s*[:=]?\s*|ритм[^.!\n]*?[:=]\s*)\d+[.,]\d+/iu);
        assert.equal(report.aiProbability,50,'fixture score unchanged; display-only correction');
    }
});

test('AQ-004: three measured sentences retain a real numeric coefficient',()=>{
    const {ctx}=fixture();
    const report=ctx.analyzeLocally('The experiment used water. Water evaporated after heating. The vapor cooled.');
    const cv=metric(report,/Ритм предложений/iu);
    assert.notEqual(cv.available,false);
    assert.match(cv.value,/0[.,]13/u,'population CV for sentence lengths 4,4,3 rounded to two decimals');
    assert.match(report.formatting.summary,/0[.,]13/u);
    assert.equal(report.aiProbability,50);
});

test('AQ-004: tab-only indentation is not mixed and operator-free code has no measured operator percentage',()=>{
    const {ctx}=fixture();
    const report=ctx.analyzeLocally('def say_hello():\n\tprint("Hello")');
    const indent=metric(report,/Отступы и табуляция/iu);
    assert.notEqual(indent.available,false);
    assert.match(indent.value,/только\s+табуляц/iu);
    assert.doesNotMatch(indent.value,/смешан/iu);
    const operators=metric(report,/Пробелы вокруг операторов/iu);
    assert.equal(operators.available,false);
    assert.match(operators.value,insufficient);
    assert.doesNotMatch(report.formatting.summary,/Пробелы вокруг операторов:\s*100%/iu);
    assert.equal(report.aiProbability,50);
});

test('AQ-004: ordinary space-indented and mixed-indentation examples are distinguished',()=>{
    const {ctx}=fixture();
    const space=ctx.analyzeLocally('def say_hello():\n    print("Hello")');
    const mixed=ctx.analyzeLocally('def show_values():\n\tprint(1)\n    print(2)');
    const a=metric(space,/Отступы и табуляция/iu),b=metric(mixed,/Отступы и табуляция/iu);
    assert.notEqual(a.available,false);assert.notEqual(b.available,false);
    assert.match(a.value,/100\s*%/u);assert.doesNotMatch(a.value,/смешан|табуляция/iu);
    assert.match(b.value,/смешан|табуляц.*пробел|tab.*пробел/iu);
});

test('AQ-004: source with an ordinary arithmetic operator still reports measured observations',()=>{
    const {ctx}=fixture();
    const report=ctx.analyzeLocally('def area(width, height):\n    return width * height');
    const operators=metric(report,/Пробелы вокруг операторов/iu);
    assert.notEqual(operators.available,false);
    assert.doesNotMatch(operators.value,insufficient);
});

test('AQ-005: the explanation agrees with the counted double spaces',()=>{
    const {ctx}=fixture();
    const one=ctx.analyzeLocally('The experiment shows  two phases.');
    const zero=ctx.analyzeLocally('The experiment shows two phases.');
    const a=metric(one,/Двойные пробелы/iu),b=metric(zero,/Двойные пробелы/iu);
    assert.match(a.value,/\b1\b/u);
    assert.doesNotMatch(a.detail,/отсутстви[ея]|не\s+обнаружен|не\s+найден/iu);
    assert.match(a.detail,/двойн|пробел/iu);
    assert.match(b.value,/\b0\b/u);
    assert.match(b.detail,/отсутств|не\s+(?:обнаруж|найден|зафиксирован)/iu);
    assert.equal(one.aiProbability,33);assert.equal(zero.aiProbability,50);
});

test('AQ-004/005: changed metric and summary messages are localized without mutation in Russian, Kazakh and English',()=>{
    const {ctx,api}=fixture();
    const short=ctx.analyzeLocally('Ice melts in warm water.');
    const tabs=ctx.analyzeLocally('def say_hello():\n\tprint("Hello")');
    const spaced=ctx.analyzeLocally('The experiment shows  two phases.');
    const metrics=[metric(short,/Ритм предложений/iu),metric(short,/Отступы и табуляция/iu),metric(tabs,/Пробелы вокруг операторов/iu),metric(tabs,/Отступы и табуляция/iu),metric(spaced,/Двойные пробелы/iu)];
    const before=JSON.stringify([short,tabs,spaced]);
    for(const m of metrics)for(const field of ['value','detail']) {
        const original=m[field];
        assert.ok(original);
        assert.equal(api.t(original,'ru'),original);
        for(const lang of ['kk','en'])assert.notEqual(api.t(original,lang),original,lang+': '+original);
    }
    for(const r of [short,tabs])for(const lang of ['kk','en']) {
        const translated=api.t(r.formatting.summary,lang);
        assert.notEqual(translated,r.formatting.summary);
        assert.doesNotMatch(translated,/Недостаточно данных|Только табуляция/iu,'left untranslated new metric wording');
    }
    assert.equal(JSON.stringify([short,tabs,spaced]),before);
});

test('AQ-004: formatting measurements remain local when a cloud report contains formatting claims',()=>{
    const {ctx}=fixture();
    const input='def say_hello():\n\tprint("Hello")';
    const result=ctx.reconcileExternalReport({...cloud([]), formatting:{metrics:[{label:'Fake count',value:'100%'}]}},input);
    assert.deepEqual(plain(result.formatting),plain(ctx.analyzeLocally(input).formatting));
});
test('AQ-006: actual transport boundaries and coverage use the same limit in each mode',()=>{
    const {ctx}=fixture();
    for(const [mode,limit] of [['cloud_auto',3500],['cloud_free',6000],['cloud_groq',6000],['custom',6000]]) {
        const at='a'.repeat(limit);
        assert.equal(ctx.cloudInputText(at,mode),at);
        assert.equal(ctx.cloudInputCoverage(at,mode),null);
        assert.deepEqual(plain(ctx.cloudInputCoverage(at+'b',mode)),{sentChars:limit,totalChars:limit+1});
        const unicode='a'.repeat(limit-1)+'😀b';
        assert.equal(ctx.cloudInputText(unicode,mode),'a'.repeat(limit-1));
        assert.deepEqual(plain(ctx.cloudInputCoverage(unicode,mode)),{sentChars:limit-1,totalChars:limit+1});
    }
});
test('AQ-006: truncated coverage is retained in localized report summary without translating provider text',()=>{
    const {ctx}=fixture();
    const report=ctx.reconcileExternalReport(cloud([]),text);
    for(const lang of ['ru','kk','en'])assert.doesNotMatch(ctx.localizedReportSummary(report,lang),/3500|4000/);
    report.cloudCoverage={sentChars:3500,totalChars:4000};
    const before=JSON.stringify(report);
    for(const lang of ['ru','kk','en']) {
        const result=ctx.localizedReportSummary(report,lang);
        assert.match(result,/3500/);assert.match(result,/4000/);assert.ok(result.includes(providerSummary));
        if(lang!=='ru')assert.doesNotMatch(result,/В облачный запрос передано/);
    }
    assert.equal(JSON.stringify(report),before);
});

test('AQ-006: coverage cache preserves whitespace, line endings and masking policy',()=>{
    const {ctx}=fixture();
    ctx.state.config={maskPii:false};
    const exact='Ordinary classroom material. '.repeat(140);
    const key=ctx.buildAnalysisCacheKey(exact,'cloud_auto');
    assert.equal(key,ctx.buildAnalysisCacheKey(exact,'cloud_auto'));
    assert.notEqual(key,ctx.buildAnalysisCacheKey('\n\n'+exact,'cloud_auto'));
    assert.notEqual(ctx.buildAnalysisCacheKey(exact+'\nend','cloud_auto'),ctx.buildAnalysisCacheKey(exact+'\r\nend','cloud_auto'));
    ctx.state.config.maskPii=true;
    assert.notEqual(key,ctx.buildAnalysisCacheKey(exact,'cloud_auto'));
});
