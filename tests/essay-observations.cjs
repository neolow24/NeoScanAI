// Synthetic ordinary classroom essays authored for this QA by the assistant.
// The corpus is for report fidelity, not a calibrated human-vs-AI benchmark.
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.join(__dirname,'../assets/js');
const document={documentElement:{},querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},createTreeWalker(){return {nextNode(){return null;}};}};
const ctx=vm.createContext({document,state:{defenseRotation:0},localStorage:{getItem:()=>null,setItem(){}},NodeFilter:{SHOW_ELEMENT:1,SHOW_TEXT:4,SHOW_COMMENT:128},MutationObserver:class{observe(){}},addEventListener(){}});
ctx.window=ctx;
for(const file of ['i18n-catalog.js','i18n.js','analysis-core.js','results.js'])vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),ctx);

const corpus=[
    ['ru','neutral','Лёд тает в тёплой воде.'],
    ['ru','wrap','На уроке ученики записали результаты\nнаблюдения в свои тетради.'],
    ['ru','long','«Как изменилась температура?» — спросил учитель. Он наблюдал.\nМы записали ответ. Мы сравнили числа. Работа закончилась.  Последнее наблюдение было записано.'],
    ['ru','technical','В учебнике было два типа данных: int и float. Они помогают хранить числа.'],
    ['ru','shortSentences','Снег тает. Вода течёт. Река шумит.'],
    ['ru','paragraphs','Мы измерили температуру.\r\rЗатем ученики записали результат.'],
    ['kk','neutral','Су мұзға айналады.'],
    ['kk','wrap','Сабақта оқушылар тәжірибенің нәтижелерін\nдәптерге мұқият жазып алды.'],
    ['kk','long','«Су қайда кетті?» — деп сұрады мұғалім. Біз тәжірибе жасадық.\r\nСуды өлшедік. Ыдысты үстелге қойдық. Нәтижені дәптерге жаздық.  Сабақ аяқталды.'],
    ['kk','technical','Сабақта екі дерек түрін талқыладық: int және float. Олар сандарды сақтайды.'],
    ['kk','shortSentences','Қар ериді. Су ағады. Өзен толады.'],
    ['kk','paragraphs','Біз суды өлшедік.\r\rСодан кейін нәтижелерді жаздық.'],
    ['en','neutral','Ice melts in warm water.'],
    ['en','wrap','In class the students recorded the results\nof the experiment in their notebooks.'],
    ['en','long','“Where did the water go?” the teacher asked. We measured the water.\nWe used a cup. We watched it closely. We recorded the result.  The class ended.'],
    ['en','technical','We looked at two data types: int and float. Both hold numbers.'],
    ['en','shortSentences','Snow melts. Water flows. Rivers rise.'],
    ['en','paragraphs','We measured the water.\r\rThen the class recorded the results.']
];
const neutral='Недостаточно конкретных локальных признаков';
const norm=t=>t.replace(/\s+/g,' ').trim();
const metric=r=>r.formatting.metrics.find(m=>m.label.includes('Ритм предложений'));
test('essay corpus: 18 assistant-written samples, six per language',()=>{
    assert.equal(corpus.length,18);
    for(const lang of ['ru','kk','en'])assert.equal(corpus.filter(x=>x[0]===lang).length,6);
});
for(const [lang,kind,source] of corpus)test('essay observations: '+lang+' '+kind,()=>{
    const r=ctx.analyzeLocally(source);
    assert.equal(r.contentType,'Текст');
    assert.ok(Number.isFinite(r.aiProbability));
    for(const seg of r.segments)assert.ok(source.includes(seg.text),'fragment not verbatim: '+seg.text);
    assert.equal(norm(r.segments.map(s=>s.text).join(' ')),norm(source),'fragment content lost or duplicated');
    if(kind==='neutral'){
        assert.equal(r.segments[0].reason,neutral);
        assert.equal(r.aiProbability,50);
        for(const locale of ['kk','en'])assert.notEqual(ctx.resultReasonText(r.segments[0],locale),neutral);
    }
    if(kind==='wrap'){
        assert.doesNotMatch(ctx.inspectHumanTextErrors(source).signals.join('; '),/начало абзаца со строчной/);
        assert.equal(r.aiProbability,ctx.analyzeLocally(source.replace(/\r?\n/g,' ')).aiProbability);
    }
    if(kind==='long')assert.ok(r.segments.length>1);
    if(kind==='technical'){
        assert.ok(!r.lexicalMarkers.some(m=>/Аннотации типов|Операторный слиток|Информатика|Учебный комментарий|Заметка автора/.test(m.category)));
        assert.ok(!r.observedParts.some(p=>p.text.includes('Type Hints')));
    }
    if(kind==='shortSentences'){
        assert.equal(metric(r).available,false);
        assert.match(metric(r).detail,/двух слов/);
        for(const locale of ['kk','en'])assert.notEqual(ctx.NeoI18n.t(metric(r).detail,locale),metric(r).detail);
    }
    if(kind==='paragraphs'){
        assert.equal(r.segments.length,2);
        assert.ok(r.defenseQuestions.some(q=>q.target.includes('абзац 2')));
    }
});
test('essay markers do not treat elementary numerical notation in prose as code',()=>{
    for(const source of ['В опыте использовали 5+2 кубика.','Тәжірибеде 5+2 текше қолдандық.','The class used 5+2 blocks in the experiment.']){
        const report=ctx.analyzeLocally(source);
        assert.equal(report.contentType,'Текст');
        assert.ok(!report.lexicalMarkers.some(m=>m.category==='Операторный слиток'));
    }
});
test('a single CRLF line wrap is not a paragraph break',()=>{
    const source='На уроке ученики записали результаты\r\nнаблюдения в свои тетради.';
    assert.equal(ctx.analyzeLocally(source).segments.length,1);
    assert.doesNotMatch(ctx.inspectHumanTextErrors(source).signals.join('; '),/начало абзаца со строчной/);
});
test('essay score bands, separated by language, descriptive only',t=>{
    for(const lang of ['ru','kk','en']){
        const bands={ai:0,mixed:0,human:0};
        for(const sample of corpus.filter(x=>x[0]===lang))bands[ctx.classifyScore(ctx.analyzeLocally(sample[2]).aiProbability)]++;
        assert.equal(Object.values(bands).reduce((a,b)=>a+b,0),6);
        t.diagnostic(lang+' assistant-written QA samples only: '+JSON.stringify(bands)+'; no human reference class');
    }
});

for(const [lang,decimal,ellipsis] of [
    ['ru','На уроке температура выросла на 2.5 градуса. Ученики записали число в тетрадь. Затем мы вместе обсудили измерение.','Сначала мы прочитали текст… Потом мы обсудили его… Наконец мы записали выводы…'],
    ['kk','Сабақта температура 2.5 градусқа дейін көтерілді. Оқушылар нәтижені дәптерге жазып алды. Содан кейін біз өлшеуді талқыладық.','Алдымен біз мәтінді оқыдық… Содан кейін оны талқыладық… Соңында біз қорытынды жаздық…'],
    ['en','In class the temperature rose by 2.5 degrees today. The students recorded the number in their notebooks. Then we discussed the measurement as a group.','First we read the text… Then we discussed its meaning… Finally we wrote our conclusions…']
]){
    test('essay rhythm: '+lang+' decimal points',()=>{
        const expected=decimal.split(/\.\s+|\.$/).filter(Boolean).map(s=>s.trim().split(/\s+/).length);
        assert.deepEqual(Array.from(ctx.essaySentenceLengths(decimal)),expected);
        const mean=expected.reduce((a,b)=>a+b,0)/expected.length;
        const cv=Math.sqrt(expected.reduce((a,b)=>a+(b-mean)**2,0)/expected.length)/mean;
        const r=ctx.analyzeLocally(decimal);
        assert.notEqual(metric(r).available,false);
        assert.ok(r.formatting.summary.includes('CV): '+cv.toFixed(2)),r.formatting.summary);
    });
    test('essay rhythm: '+lang+' Unicode ellipsis',()=>{
        const r=ctx.analyzeLocally(ellipsis);
        assert.equal(ctx.essaySentenceLengths(ellipsis).length,3);
        assert.notEqual(metric(r).available,false);
        assert.ok(r.formatting.summary.includes('CV): '));
    });
}
