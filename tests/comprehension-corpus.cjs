// Independent educational-comprehension corpus. Pure synthetic examples;
// these fixtures have NO authorship labels and never measure detector accuracy.
const assert=require('node:assert/strict');
const test=require('node:test');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const script=n=>fs.readFileSync(path.join(root,'assets/js',n),'utf8');
function fixture(){
    const document={documentElement:{},querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},
        createTreeWalker(){return {nextNode(){return null;}};}};
    const ctx=vm.createContext({document,state:{defenseRotation:0},localStorage:{getItem:()=>null,setItem(){}},
        NodeFilter:{SHOW_ELEMENT:1,SHOW_TEXT:4,SHOW_COMMENT:128},MutationObserver:class{observe(){}},addEventListener(){}});
    ctx.window=ctx;
    for(const name of ['i18n-catalog.js','i18n.js','analysis-core.js'])vm.runInContext(script(name),ctx);
    return {ctx,api:ctx.NeoI18n};
}

// All activities are ordinary introductory classroom examples written for this
// test: no student submissions, names, contact details, or provenance claims.
const corpus=[
    {id:'RU-text-short',lang:'ru',code:false,source:'Лёд тает в тёплой воде.'},
    {id:'RU-text-arguments',lang:'ru',code:false,source:'Солнечная энергия помогает уменьшить расход топлива. Однако для её использования нужны подходящие погодные условия.\n\nВ учебном опыте можно сравнить температуру двух сосудов, один из которых стоит на солнце.'},
    {id:'RU-text-long',lang:'ru',code:false,source:'Мы взяли два листа. На один из них мы капнули воду, а на другом её нет. Мы ждали час и потом ещё час. На столе было тихо, оба листа были в тени. Наблюдение показало, что испарение происходит даже в тени.'},
    {id:'RU-text-crlf',lang:'ru',code:false,source:'Маленький опыт показывает, как меняется масса воды при нагревании.\r\n\r\nЁмкость должна быть одинаковой, чтобы результаты было удобно сравнить.'},
    {id:'KK-text-short',lang:'kk',code:false,source:'Бұл қысқа мәтін. Су мұзға айналады.'},
    {id:'KK-text-arguments',lang:'kk',code:false,source:'Мұғалім оқушылардың шығармашылық қабілетін дамыту үшін тәжірибе ұйымдастырды. Қорытындыны әр топ өз сөзімен түсіндірді.\n\nЖұмысты талқылау кезінде әр пікірді нақты дерекпен негіздеу маңызды.'},
    {id:'KK-text-long',lang:'kk',code:false,source:'Күн ашық еді. Біз екі ыдыс алдық. Біріне аз су, біріне көп су құйдық. Екі ыдыс та бір үстелге қойылды. Біз біраз уақыт күттік. Бақылаудың нәтижесінде температураның өзгерісін жаздық.'},
    {id:'KK-text-crlf',lang:'kk',code:false,source:'Ғылыми тәжірибе кезінде өлшемдерді жазып отыру қажет.\r\n\r\nҚоғамдық ортада білімді бөлісу басқа адамның пікірін тыңдауға көмектеседі.'},
    {id:'EN-text-short',lang:'en',code:false,source:'Ice melts in warm water.'},
    {id:'EN-text-arguments',lang:'en',code:false,source:'Renewable resources can reduce reliance on fossil fuels, but their availability varies over time.\n\nAn experiment can compare the output of a solar cell in shade and direct sunlight.'},
    {id:'EN-text-long',lang:'en',code:false,source:'We took two cups. We put one in the sun and one in the shade. Each cup had the same amount of water. We read the dial at noon and again at one. Temperature measurements helped us compare the results.'},
    {id:'EN-text-crlf',lang:'en',code:false,source:'An experiment needs observations that other people can repeat.\r\n\r\nA conclusion should explain the pattern in the observations without claiming more than the evidence supports.'},
    {id:'RU-code-for',lang:'ru',code:true,source:'// Выведем числа от 0 до 4.\nfor (int i = 0; i < 5; i++) {\n    cout << i << "\\n";\n}'},
    {id:'RU-code-function',lang:'ru',code:true,source:'# Квадрат числа\ndef square(x):\n    return x * x\n\nprint(square(4))'},
    {id:'RU-code-input',lang:'ru',code:true,source:'// Чтение целых чисел\nint main() {\n    ios_base::sync_with_stdio(false);\n    int n; cin >> n;\n    cout << n;\n}'},
    {id:'RU-code-comment',lang:'ru',code:true,source:'// Запись while (x < 3) была примером на уроке.\n// Эта программа просто выводит значение.\nint x = 2;\ncout << x;'},
    {id:'KK-code-while',lang:'kk',code:true,source:'// Санағыштың мәнін арттырамыз.\nint n = 0;\nwhile (n < 4) {\n    n++;\n}\ncout << n;'},
    {id:'KK-code-map',lang:'kk',code:true,source:'# Енгізілген сандарды тізімге жинау.\nvalues = list(map(int, input().split()))\nprint(sum(values))'},
    {id:'KK-code-deque',lang:'kk',code:true,source:'# Кезектегі элементтерді кезекпен шығарамыз.\nfrom collections import deque\nqueue = deque([1, 2, 3])\nprint(queue.popleft())'},
    {id:'KK-code-string',lang:'kk',code:true,source:'# Функцияның жазылу үлгісін экранға шығарамыз.\nprint("def example():")\nprint("  return 1")'},
    {id:'EN-code-function',lang:'en',code:true,source:'// Convert minutes to seconds.\nfunction seconds(minutes) {\n    return minutes * 60;\n}\nconsole.log(seconds(3));'},
    {id:'EN-code-average',lang:'en',code:true,source:'// Average of two temperatures, not a search.\nint l = 10, r = 20;\nint mid = (l + r) / 2;\ncout << mid;',avoidTarget:/Бинарный поиск/i},
    {id:'EN-code-array',lang:'en',code:true,source:'// Print the first three values.\nint values[3] = {4, 5, 6};\nfor (int i = 0; i < 3; i++) {\n    cout << values[i];\n}'},
    {id:'EN-code-short',lang:'en',code:true,source:'// Print the total.\nconst total = 2 + 3;\nconsole.log(total);'}
];
const sourceLines=s=>s.split(/\r\n|\r|\n/);
const sourceParagraphs=s=>s.replace(/\r\n|\r/g,'\n').split(/\n\s*\n/).map(p=>p.trim()).filter(Boolean);
const categorical=[
    /(?:авторство\s+(?:доказано|установлено)|(?:текст|код|работ[ау])\s+(?:однозначно\s+)?(?:написан[ао]?|создан[ао]?)\s+(?:искусственным интеллектом|ИИ|человеком)|учащийся\s+списал)/iu,
    /(?:authorship\s+(?:is\s+)?(?:proven|confirmed)|(?:this\s+)?(?:work|text|code)\s+was\s+(?:definitely\s+)?(?:written|generated)\s+by\s+(?:AI|a human)|student\s+cheated)/iu,
    /(?:авторлық\s+(?:дәлелденді|расталды)|(?:мәтінді|кодты|жұмысты)\s+ЖИ\s+жазған|оқушы\s+көшірген)/iu
];
const hypotheticalQuote=/Термин «([^»]+)»/u;

test('corpus contains 24 ordinary synthetic educational examples balanced by language and content type',()=>{
    assert.equal(corpus.length,24);
    for(const lang of ['ru','kk','en']){
        assert.equal(corpus.filter(x=>x.lang===lang&&!x.code).length,4);
        assert.equal(corpus.filter(x=>x.lang===lang&&x.code).length,4);
    }
});

for(const sample of corpus)test('comprehension corpus: '+sample.id,()=>{
    const {ctx,api}=fixture();
    const src=sample.source;
    // Check the initial and rotated question sets without scoring authorship.
    const initial=ctx.generateDefenseQuestions(src,sample.code,0);
    const rotated=ctx.generateDefenseQuestions(src,sample.code,1);
    assert.ok(initial.length>=1,'no comprehension question');assert.ok(rotated.length>=1,'no rotated question');
    const unique=new Map([...initial,...rotated].map(q=>[q.target+'\u0000'+q.question,q]));
    const questions=[...unique.values()];
    const before=JSON.stringify(questions);
    const lines=sourceLines(src),paragraphs=sourceParagraphs(src);
    for(const q of questions){
        assert.ok(q.target&&q.question&&q.expectedAnswer&&q.snippet,'incomplete question');
        assert.equal(q.localSystem,true);
        const excerpt=q.snippet.replace(/^…|…$/g,'');
        assert.ok(excerpt&&src.includes(excerpt),'nonexistent original snippet: '+q.snippet);

        if(sample.code){
            const line=q.target.match(/строка\s+(\d+)/iu);
            assert.ok(line,'code question missing a source line reference: '+q.target);
            assert.equal(lines[Number(line[1])-1]?.trim(),q.snippet,'question cites the wrong source line');
            if(sample.avoidTarget)assert.doesNotMatch(q.target,sample.avoidTarget,'question attributes a concept absent from the assignment');
            // A specialized control-flow or function question must describe
            // executable code, not a pedagogical comment or a string printed
            // to show the spelling of a language construct.
            const nonExecutable=/^(?:\/\/|#|\/\*|print\(\s*["']|console\.log\(\s*["'])/u.test(q.snippet);
            if(nonExecutable)assert.match(q.target,/Фрагмент кода/iu,'nonexecuted example treated as a specialized code construct');
        }else{
            const para=q.target.match(/абзац\s+(\d+)/iu);
            assert.ok(para,'prose question missing a paragraph reference');
            const p=paragraphs[Number(para[1])-1];
            assert.ok(p&&p.includes(excerpt.replace(/\r\n|\r/g,'\n')),'wrong paragraph anchor');
            const term=q.target.match(hypotheticalQuote)?.[1];
            if(term){
                assert.ok(p.includes(term),'invented source term');
                assert.ok(q.snippet.includes(term),'the cited term is absent from the visible source snippet');
                assert.ok(q.question.includes(term),'question does not contain its cited term');
            }
        }

        for(const locale of ['ru','kk','en']){
            for(const field of ['target','question','expectedAnswer']){
                const localized=api.t(q[field],locale);
                if(locale==='ru')assert.equal(localized,q[field]);
                else assert.notEqual(localized,q[field],locale+': untranslated system field: '+q[field]);
                for(const pattern of categorical)assert.doesNotMatch(localized,pattern,'categorical authorship claim rather than comprehension guidance');
            }
            const term=q.target.match(hypotheticalQuote)?.[1];
            if(term){
                assert.ok(api.t(q.target,locale).includes(term),'source term changed in localized target');
                assert.ok(api.t(q.question,locale).includes(term),'source term changed in localized question');
            }
        }
    }
    assert.equal(JSON.stringify(questions),before,'localization altered the source/question objects');
    assert.equal(sample.source,src,'source changed');
});

// Ambiguous multi-line lexical contexts in ordinary teaching examples must not
// produce false statements about executable constructs. This is only a
// comprehension-question guard, not an analysis or authorship benchmark.
const multilineTeaching=[
    ['C++ block comment','/* Syntax on the board:\nwhile (counter < 3) { counter++; }\n*/\nint counter=0;\ncout << counter;'],
    ['Python triple-quoted lesson','"""Example syntax from the lesson:\ndef example():\n    return 1\n"""\nprint("Lesson complete")'],
    ['JavaScript template literal','const syntaxExample = `Example syntax:\nfunction example(x) { return x; }\n`;\nconsole.log(syntaxExample);'],
    ['C++ raw string teaching output','const char* lesson = R"(Example:\nwhile (x < 3) { x++; }\n)";\ncout << lesson;']
];
for(const [name,src] of multilineTeaching)test('comprehension ambiguity guard: '+name,()=>{
    const {ctx,api}=fixture();
    const questions=Array.from(ctx.generateDefenseQuestions(src,true,0));
    assert.ok(questions.length>0,'generic comprehension questions must remain available');
    const before=JSON.stringify(questions);
    for(const q of questions){
        assert.match(q.target,/^Фрагмент кода — строка \d+$/u,'ambiguous context must not imply an executable construct');
        const line=Number(q.target.match(/\d+$/u)[0]);
        assert.equal(sourceLines(src)[line-1].trim(),q.snippet,'original source line is retained');
        for(const locale of ['en','kk'])for(const field of ['target','question','expectedAnswer'])
            assert.notEqual(api.t(q[field],locale),q[field],'untranslated generic question: '+q[field]);
    }
    assert.equal(JSON.stringify(questions),before);
});
test('comprehension ambiguity guard: ordinary active while loop still receives a specialized question',()=>{
    const {ctx,api}=fixture();
    const src='// Print counter\nwhile (counter < 3) { counter++; }\ncout << counter;';
    const questions=Array.from(ctx.generateDefenseQuestions(src,true,0));
    const q=questions.find(q=>/Цикл while/u.test(q.target));
    assert.ok(q,'unambiguous executable while question should not be lost');
    assert.equal(q.snippet,sourceLines(src)[1]);
    assert.match(q.target,/строка 2$/u);
    assert.ok(q.question.includes('counter < 3'));
    for(const locale of ['en','kk']){
        assert.notEqual(api.t(q.question,locale),q.question);
        assert.ok(api.t(q.question,locale).includes('counter < 3'),'source condition changed in translation');
    }
});
