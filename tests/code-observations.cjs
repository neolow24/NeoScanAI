// Elementary classroom-code observations, written by the assistant for this QA.
// No human-authored submissions are included. These are not a validated authorship
// benchmark: score bands are descriptive, not a sensitivity/accuracy estimate.
const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const core = fs.readFileSync(path.join(__dirname,'../assets/js/analysis-core.js'),'utf8');
const ctx = vm.createContext({state:{defenseRotation:0}});
vm.runInContext(core,ctx);
const corpus = [
    ['cpp-output','C++','ip','#include <iostream>\nint main() {\n    std::cout << 42;\n}'],
    ['cpp-map','C++','ip','#include <map>\nint main() {\n    std::map<int, int> scores;\n    scores[1] = 4;\n}'],
    ['cpp-compare','C++','ip','#include <iostream>\nint main() {\n    int value = 8;\n    if (value > 3) std::cout << value;\n}'],
    ['python-division','Python','ip','def average(total, count):\n    return total / count',1,0],
    ['python-less','Python','ip','def smaller(left, right):\n    return left < right',1,0],
    ['python-arithmetic','Python','ip','def total(a, b, c):\n    return a + b*c',1,1],
    ['pascal-output','Pascal','ip','program Hello;\nbegin\n  writeln(42);\nend.'],
    ['pascal-division','Pascal','ip','program Divide;\nbegin\n  writeln(10 / 2);\nend.',1,0],
    ['pascal-compare','Pascal','ip','program Compare;\nbegin\n  if 8 > 3 then writeln(8);\nend.',1,0],
    ['js-output','JavaScript','ip','const value = 4;\nconsole.log(value);'],
    ['js-division','JavaScript','ip','function quotient(total, count) {\n    return total / count;\n}',1,0],
    ['js-comparison','JavaScript','ip','function larger(left, right) {\n    return left > right;\n}',1,0],
    ['html-list','HTML','markup','<ul>\n  <li>Apple</li>\n  <li>Orange</li>\n</ul>'],
    ['html-table','HTML','markup','<table>\n  <tr><th>Item</th><th>Count</th></tr>\n  <tr><td>Notebook</td><td>10</td></tr>\n</table>'],
    ['html-form','HTML','markup','<form>\n  <label for="answer">Answer</label>\n  <input id="answer" type="text">\n</form>'],
    ['java-output','Java','ip','class Main {\n  public static void main(String[] args) {\n    System.out.println(42);\n  }\n}'],
    ['java-division','Java','ip','class Main {\n  public static void main(String[] args) {\n    System.out.println(10 / 2);\n  }\n}',1,0],
    ['java-compare','Java','ip','class Main {\n  public static void main(String[] args) {\n    System.out.println(10 > 2);\n  }\n}',1,0],
];
const metric=r=>r.formatting.metrics.find(m=>m.label.includes('Пробелы вокруг операторов'));
test('code corpus: 18 assistant-generated elementary examples, three per language',()=>{
    assert.equal(corpus.length,18);
    for(const lang of ['C++','Python','Pascal','JavaScript','HTML','Java'])assert.equal(corpus.filter(x=>x[1]===lang).length,3);
});
for(const [id, lang, kind, source, spaced, compact] of corpus) test('code observations: '+id,()=>{
    const type=ctx.detectContentType(source);
    assert.equal(type.isCode,true);
    assert.equal(type.lang,lang);
    const report=ctx.analyzeLocally(source);
    assert.equal(report.contentType,`Программный код (${lang})`);
    assert.ok(Number.isFinite(report.aiProbability));
    if(kind==='markup')assert.equal(metric(report).available,false);
    if(spaced!==undefined){
        const obs=ctx.inspectOperatorSpacing(source);
        assert.equal(obs.wellSpacedOps,spaced);
        assert.equal(obs.slitkiCount,compact);
        assert.notEqual(metric(report).available,false);
    }
});
test('prose control is still text and C++ standard headers are not HTML',()=>{
    for(const source of ['The class measured the temperature of water.','Список содержит три элемента.','Оқушы сандарды салыстырды.'])assert.equal(ctx.detectContentType(source).isCode,false);
    assert.equal(ctx.detectContentType('#include <vector>\n#include <map>\nint main() {}').lang,'C++');
});
test('report score-band distribution on assistant-generated corpus (descriptive only)',t=>{
    const bands={ai:0,mixed:0,human:0};
    for(const sample of corpus)bands[ctx.classifyScore(ctx.analyzeLocally(sample[3]).aiProbability)]++;
    assert.equal(Object.values(bands).reduce((a,b)=>a+b,0),18);
    t.diagnostic('assistant-generated QA fixtures; score bands only: '+JSON.stringify(bands)+'; no human reference class; not detector accuracy');
});

test('operator observations exclude inline and multiline C-style comments',()=>{
    const cases=[
        ['#include <iostream>\nint main() {\n    int result = 8; /* Divide 10 / 2 in the example. */\n    std::cout << result;\n}',2],
        ['#include <iostream>\nint main() {\n/*\n Demonstration: 10 / 2 equals 5.\n*/\n    std::cout << 5;\n}',1],
        ['const answer = 5;\n/* Example: 10 / 2 > 3. */\nconsole.log(answer);',1],
        ['const label = "/*";\nconst answer = 10 / 2;\nconsole.log(label, answer);',3],
    ];
    for(const [source,expected] of cases)assert.equal(ctx.inspectOperatorSpacing(source).wellSpacedOps,expected);
});
test('static HTML does not count arithmetic in lesson text or HTML comments',()=>{
    for(const source of ['<ul>\n  <li>10 / 2 equals 5.</li>\n  <li>8 > 3.</li>\n</ul>','<p>Lesson</p>\n<!-- 10 / 2 > 3 -->']){
        assert.equal(ctx.detectContentType(source).lang,'HTML');
        assert.equal(ctx.inspectOperatorSpacing(source).wellSpacedOps,0);
        assert.equal(metric(ctx.analyzeLocally(source)).available,false);
    }
});
