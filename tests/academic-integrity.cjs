// Independent education-use regression suite. Only synthetic code/text and
// local VM/DOM fixtures: no cloud calls or user data.
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const source=name=>fs.readFileSync(path.join(root,'assets/js',name),'utf8');

function fixture() {
    const elements=new Map();
    function element() {
        return {style:{},innerHTML:'',attrs:{},value:'',
            setAttribute(key,value){this.attrs[key]=String(value);},
            getAttribute(key){return this.attrs[key]??null;},
            get firstChild(){return this.textNode??null;},
            get textContent(){return this.textNode?.data??'';},
            set textContent(value){this.textNode={nodeType:3,data:String(value)};},
            querySelectorAll(){return [];}, classList:{toggle(){},remove(){},add(){}}
        };
    }
    const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
    const document={documentElement:element(),getElementById:get,querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},
        createTreeWalker(){return {nextNode(){return null;}};}};
    const ctx=vm.createContext({document,state:{defenseRotation:0,segmentFilter:'all',currentDocName:'synthetic.cpp'},
        localStorage:{getItem:()=>null,setItem(){}},NodeFilter:{SHOW_ELEMENT:1,SHOW_TEXT:4,SHOW_COMMENT:128},
        MutationObserver:class{observe(){}},addEventListener(){},lucide:{createIcons(){}},
        escapeHtml:value=>String(value??'').replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]))
    });
    ctx.window=ctx;
    for(const name of ['i18n-catalog.js','i18n.js','analysis-core.js','results.js'])vm.runInContext(source(name),ctx);
    return {ctx,get,api:ctx.NeoI18n};
}
function questions(ctx,input,isCode=true){
    const result=Array.from(ctx.generateDefenseQuestions(input,isCode,0));
    assert.ok(result.length,'nonempty synthetic input must yield a useful question');
    for(const q of result){
        assert.ok(q.target&&q.question&&q.expectedAnswer&&q.snippet);
        assert.ok(input.includes(q.snippet.replace(/…$/,'')),'snippet must retain original source text: '+q.snippet);
    }
    return result;
}
function itemFor(input,token){
    const {ctx}=fixture();
    const result=questions(ctx,input);
    const q=result.find(q=>q.snippet.includes(token));
    assert.ok(q,'expected source token '+token+' in a question snippet');
    return q;
}
test('AIQ-001: local hypothetical prompts have no fabricated numeric confidence',()=>{
    const {ctx}=fixture();
    const literal='Учебное объяснение научного эксперимента.';
    for(const status of ['ai','mixed','human']){
        const rows=Array.from(ctx.buildReverseQA(Array.from({length:3},()=>({text:literal,status})),false));
        assert.equal(rows.length,3);
        for(const row of rows){
            assert.ok(row.prompt.trim());
            assert.equal(row.excerpt,literal);
            assert.ok(!Object.hasOwn(row,'confidence')||row.confidence==null,'local hypothesis has no measured confidence');
        }
    }
});
test('AIQ-001: no invented or legacy/provider confidence appears in hypothetical-prompt UI',()=>{
    const {ctx,get}=fixture();
    const report=ctx.analyzeLocally('This synthetic educational sentence describes a basic science experiment.');
    report.reverseQA=[
        {prompt:'Synthetic prompt A',excerpt:'Synthetic original A',confidence:'93%',localSystem:false},
        {prompt:'Synthetic prompt B',excerpt:'Synthetic original B',localSystem:false}
    ];
    ctx.state.lastReport=report;ctx.renderResults(report,'NeoScan Lite',false,0);
    const html=get('reverse-qa-container').innerHTML;
    assert.match(html,/Synthetic prompt A/);assert.match(html,/Synthetic original A/);
    assert.match(html,/Synthetic prompt B/);assert.match(html,/Synthetic original B/);
    assert.doesNotMatch(html,/(93|88)%/,'legacy score and invented missing-score fallback must not be displayed');
    const page=fs.readFileSync(path.join(root,'index.html'),'utf8');
    const intro=page.slice(page.indexOf('id="author-defense-container"'),page.indexOf('id="reverse-qa-container"'));
    // Explain that a hypothetical prompt is not the original request or proof.
    assert.match(intro,/(?:пример|гипотетическ|возможн)/i);
    assert.match(intro,/(?:не\s+(?:восстанов|определ|доказыва|подтвержда)|невозможн|нельзя)/i);
});
test('AIQ-002: binary midpoint question describes the actual source expression',()=>{
    const original='int mid = (l + r) / 2;';
    const q=itemFor(original,'mid');
    assert.doesNotMatch(q.question,/считается как «l \+ \(r - l\) \/ 2», а не просто/);
    assert.ok(q.question.includes('mid')||q.question.includes('(l + r) / 2')||q.question.includes('строк'));
    const safe=itemFor('long long mid = l + (r - l) / 2;','mid');
    assert.ok(safe.snippet.includes('l + (r - l) / 2'));
    assert.ok(safe.question.trim()&&safe.expectedAnswer.trim());
});
test('AIQ-002: while question does not claim guaranteed termination or nonexistent queue/interval changes',()=>{
    const q=itemFor('int x=0;\nwhile (x < 3) { x++; }','while');
    assert.doesNotMatch(q.expectedAnswer,/границы сужаются|очередь уменьшается|гарантированно станет ложным/i);
    assert.ok(q.question.includes('x < 3')||q.question.includes('while')||q.question.includes('строк'));
});
test('AIQ-002: ordinary for-loop printing is not diagnosed as an out-of-bounds array access',()=>{
    const q=itemFor('for (int i = 0; i < 10; i++) { cout << i; }','for');
    assert.doesNotMatch(q.expectedAnswer,/^Произойдет выход за пределы массива/i);
    assert.ok(q.question.includes('10')||q.question.includes('for')||q.question.includes('строк'));
});
test('AIQ-002: mapping tokens to a list does not falsely imply unpacking failure',()=>{
    const q=itemFor('values = list(map(int, input().split()))','map');
    assert.doesNotMatch(q.question,/меньше чисел, чем переменных/i);
    assert.doesNotMatch(q.expectedAnswer,/^Возникнет исключение ValueError: not enough values to unpack/i);
    const actual=itemFor('a, b = map(int, input().split())','map');
    assert.ok(actual.question.trim()&&actual.expectedAnswer.trim());
});
test('AIQ-002: deque question does not attribute an absent popleft operation to code',()=>{
    const q=itemFor('q = deque([1, 2]); q.pop()','deque');
    assert.doesNotMatch(q.question,/использован.{0,40}popleft/i);
    assert.ok(q.question.includes('deque')||q.question.includes('строк'));
});
test('AIQ-002: short Russian, Kazakh, English student texts each receive a question',()=>{
    const {ctx}=fixture();
    for(const input of ['Это короткий текст.','Бұл қысқа мәтін.','This is a short text.']){
        const qs=questions(ctx,input,false);
        assert.ok(qs.some(q=>q.snippet===input),input);
    }
});
test('AIQ-002: short code lacking known patterns receives a code-oriented question, not a prose thesis',()=>{
    const {ctx}=fixture();
    const input='const x = 1;\nconsole.log(x);';
    const qs=questions(ctx,input,true);
    assert.ok(qs.some(q=>q.snippet.includes('const')||q.snippet.includes('console')));
    for(const q of qs)assert.doesNotMatch(q.question,/основной тезис абзаца|смысл термина/i);
});
test('AIQ-002: revised system questions are translated in three locales while snippets and literal words are preserved',()=>{
    const {ctx,api}=fixture();
    const samples=[
        ['int mid = (l + r) / 2;',true],
        ['long long mid = l + (r - l) / 2;',true],
        ['int x=0;\nwhile (x < 3) { x++; }',true],
        ['for (int i = 0; i < 10; i++) { cout << i; }',true],
        ['values = list(map(int, input().split()))',true],
        ['a, b = map(int, input().split())',true],
        ['q = deque([1, 2]); q.pop()',true],
        ['const x = 1;\nconsole.log(x);',true],
        ['Бұл қысқа мәтін.',false],
        ['Мұғалім оқушылардың шығармашылық қабілетін қалыптастырудың тиімді жолын түсіндірді.',false]
    ];
    for(const [input,isCode] of samples){
        const rows=questions(ctx,input,isCode);
        const snapshot=JSON.stringify(rows);
        for(const q of rows)for(const field of ['target','question','expectedAnswer']){
            const original=q[field];
            assert.equal(api.t(original,'ru'),original);
            for(const locale of ['en','kk'])assert.notEqual(api.t(original,locale),original,locale+': '+original);
        }
        assert.equal(JSON.stringify(rows),snapshot);
    }
    const qa=questions(ctx,samples.at(-1)[0],false).find(q=>q.question.includes('оқушылардың'));
    assert.ok(qa,'complete original Kazakh term must remain in the question');
    for(const locale of ['ru','kk','en'])assert.ok(api.t(qa.question,locale).includes('оқушылардың'));
});
