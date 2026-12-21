const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const source = name => fs.readFileSync(path.join(root,'assets/js',name),'utf8');
const cyr = /[А-Яа-яЁё]/;
function createFixture(stored = null, denied = false) {
    const observers = [], listeners = {}, documentListeners = {};
    const text = data => ({nodeType:3,data,parentElement:null});
    const comment = data => ({nodeType:8,data,parentElement:null});
    const el = (tag, attrs = {}, children = []) => {
        const e = {nodeType:1,tagName:tag.toUpperCase(),attributes:{...attrs},children:[],parentElement:null,value:'',
          getAttribute(n){return this.attributes[n]??null;},hasAttribute(n){return Object.hasOwn(this.attributes,n);},
          setAttribute(n,v){this.attributes[n]=String(v);},matches(selector){return selector==='[data-neo-language]'&&this.hasAttribute('data-neo-language');},
          closest(selector){return (selector.includes(this.tagName.toLowerCase())&&['SCRIPT','STYLE','TEXTAREA','PRE','CODE'].includes(this.tagName))||this.hasAttribute('data-no-i18n')||this.hasAttribute('data-neo-language')?this:this.parentElement?.closest(selector)??null;},
          get firstChild(){return this.children[0]??null;},
          get textContent(){return this.children.map(n=>n.nodeType===3?n.data:n.nodeType===1?n.textContent:'').join('');},
          set textContent(v){this.children=[];if(String(v))this.append(text(String(v)));},
          append(n){if(this.children.length)this.children.at(-1).nextSibling=n;this.children.push(n);n.parentElement=this;n.nextSibling=null;return n;}
        };
        children.forEach(n=>e.append(n));return e;
    };
    const title=el('h1',{},[text('Проверка текста и кода на искусственный интеллект')]);
    const input=el('textarea',{placeholder:'Введите текст или код работы…'},[text('Закрыть')]);input.value='Проверить код\nconst x=1;';
    const option=el('option',{value:'Преподаватель'},[text('Преподаватель')]);
    const form=el('select',{},[option]);
    const selector=el('select',{'data-neo-language':''},[el('option',{value:'ru'},[text('Русский')])]);
    const secondSelector=el('select',{'data-neo-language':''});
    const status=el('span',{},[text('Загрузка...')]);
    const raw=el('div',{'data-no-i18n':''},[text('Закрыть')]);
    const body=el('body',{},[title,input,form,selector,secondSelector,status,raw]);
    const html=el('html',{},[body]);
    const document={documentElement:html,querySelector:()=>null,querySelectorAll:()=>[selector,secondSelector],
        createTreeWalker(node,mask){const nodes=[];function walk(n){for(const child of n.children??[]){if(mask & ({1:1,3:4,8:128}[child.nodeType]))nodes.push(child);walk(child);}}walk(node);let i=-1;return {nextNode(){return nodes[++i]??null;},get currentNode(){return nodes[i];}};},
        addEventListener:(type,callback)=>documentListeners[type]=callback};
    const storage={getItem(){if(denied)throw Error('denied');return stored;},setItem(_key,newValue){if(denied)throw Error('denied');stored=newValue;}};
    const ctx=vm.createContext({document,localStorage:storage,NodeFilter:{SHOW_ELEMENT:1,SHOW_TEXT:4,SHOW_COMMENT:128},MutationObserver:class{constructor(cb){observers.push(cb);}observe(){}},addEventListener:(t,c)=>listeners[t]=c});
    ctx.window=ctx;
    vm.runInContext(source('i18n-catalog.js'),ctx);
    vm.runInContext(source('i18n.js'),ctx);
    const add=n=>{body.append(n);observers.forEach(cb=>cb([{type:'childList',addedNodes:[n]}]));};
    return {ctx,api:ctx.NeoI18n,html,title,input,option,selector,secondSelector,status,raw,el,text,comment,add,stored:()=>stored,listeners,documentListeners};
}
test('all catalog entries have both translations and preserve interpolation indices',()=>{
 const {ctx}=createFixture();
 for(const [ru,variants] of Object.entries(ctx.NeoI18nCatalog)){
   assert.equal(variants.length,2,ru);
   for(const variant of variants){assert.ok(variant.trim(),ru);assert.deepEqual([...variant.matchAll(/\{\d+\}/g)].map(x=>x[0]).sort(),[...ru.matchAll(/\{\d+\}/g)].map(x=>x[0]).sort(),ru);}
 }
 assert.ok(Object.keys(ctx.NeoI18nCatalog).length>500);
});
test('Russian, Kazakh and English switch reversibly without modifying input or role values',()=>{
 const f=createFixture();
 for(const [locale,heading,role] of [['kk','Мәтін мен кодты жасанды интеллект белгілеріне тексеру','Оқытушы'],['en','Detect AI signals in text and code','Teacher'],['ru','Проверка текста и кода на искусственный интеллект','Преподаватель']]){
   assert.equal(f.api.setLanguage(locale),true);
   assert.equal(f.html.lang,locale);assert.equal(f.title.textContent,heading);assert.equal(f.option.textContent,role);
   assert.equal(f.option.getAttribute('value'),'Преподаватель');
   assert.equal(f.input.value,'Проверить код\nconst x=1;');
   assert.equal(f.input.textContent,'Закрыть');assert.equal(f.raw.textContent,'Закрыть');
   assert.equal(f.selector.value,locale);assert.equal(f.secondSelector.value,locale);assert.equal(f.stored(),locale);
 }
});
test('dynamic text and placeholders update, unmarked user data stays unchanged',()=>{
 const f=createFixture('en');
 const marked=f.el('button',{'title':'Проверить код','data-neo-i18n-title':''},[f.comment('neo-i18n'),f.text('Закрыть'),f.comment('/neo-i18n')]);
 const raw=f.el('span',{},[f.text('Закрыть')]);
 f.add(marked);f.add(raw);
 assert.equal(marked.textContent,'Close');assert.equal(marked.getAttribute('title'),'Verify code');assert.equal(raw.textContent,'Закрыть');
 f.api.writeText(f.status,'Комната: Проверить код');
 assert.equal(f.status.textContent,'Room: Проверить код');
 f.api.setLanguage('kk');assert.equal(marked.textContent,'Жабу');assert.equal(f.status.textContent,'Бөлме: Проверить код');
 f.api.setLanguage('ru');assert.equal(marked.textContent,'Закрыть');assert.equal(marked.getAttribute('title'),'Проверить код');
});
test('parameters, regex punctuation and arbitrary file names remain unmodified',()=>{
 const f=createFixture('en');
 assert.equal(f.api.t('Документ: a.b [x]  + foo • Сегментов: 4'),'Document: a.b [x]  + foo • Segments: 4');
 assert.equal(f.api.t('⚡ 50 кред.'),'⚡ 50 credits');
 assert.equal(f.api.t('Программный код (C++)'),'Program code (C++)');
 assert.equal(f.api.t('Сохранено в Медиатеку аккаунта: «Мои классы»'),'Saved to account library: “Мои классы”');
 assert.equal(f.api.t('custom data 123'),'custom data 123');
});
test('storage restores language; invalid or denied storage does not break UI',()=>{
 assert.equal(createFixture('kk').html.lang,'kk');
 const denied=createFixture('en',true);assert.equal(denied.html.lang,'ru');assert.equal(denied.api.setLanguage('en'),true);assert.equal(denied.html.lang,'en');
 assert.equal(denied.api.setLanguage('de'),false);assert.equal(denied.html.lang,'en');
 const f=createFixture();f.listeners.storage({key:'neoscan-ui-language',newValue:'kk'});assert.equal(f.html.lang,'kk');
 f.documentListeners.change({target:f.selector});assert.equal(f.html.lang,'kk');
});
test('language switch does not overwrite an application replacement of a text or attribute',()=>{
 const f=createFixture('en');
 f.status.textContent='Пользовательский текст';f.input.setAttribute('placeholder','Custom placeholder');
 f.api.setLanguage('kk');assert.equal(f.status.textContent,'Пользовательский текст');assert.equal(f.input.getAttribute('placeholder'),'Custom placeholder');
});
test('both main and exam views contain the same three locale values and load catalog before application',()=>{
 const index=fs.readFileSync(path.join(root,'index.html'),'utf8');
 const selectors=[...index.matchAll(/<select class="neo-language-select"[^>]*>(.*?)<\/select>/gs)];
 assert.equal(selectors.length,2);
 for(const s of selectors)assert.deepEqual([...s[1].matchAll(/value="(kk|ru|en)"/g)].map(x=>x[1]),['kk','ru','en']);
 assert.ok(index.indexOf('assets/js/i18n-catalog.js')<index.indexOf('assets/js/i18n.js'));
 assert.ok(index.indexOf('assets/js/i18n.js')<index.indexOf('assets/js/account.js'));
});

test('nested messages preserve literal arguments and update independently when switching locale',()=>{
 const f=createFixture('en'), api=f.api;
 const key='{0} · {1} кред. · {2}/{3} · {4}';
 api.writeMessage(f.status,locale=>api.format(key,['Закрыть',100,0,10,api.t('Активен',locale)],locale));
 assert.equal(f.status.textContent,'Закрыть · 100 credits · 0/10 · Active');
 api.setLanguage('kk');assert.equal(f.status.textContent,'Закрыть · 100 кредит · 0/10 · Белсенді');
 api.setLanguage('ru');assert.equal(f.status.textContent,'Закрыть · 100 кред. · 0/10 · Активен');
 api.writeAttrMessage(f.status,'title',locale=>api.format('Причина: {0}',[api.t('Переменные: a, b',locale)],locale));
 api.setLanguage('en');assert.equal(f.status.getAttribute('title'),'Reason: Variables: a, b');
});
test('reviewed Kazakh phrasing and explicit local analysis translations',()=>{
 const {api,ctx}=createFixture('kk');
 assert.equal(api.t('Проверить на ИИ'),'ЖИ белгілерін тексеру');
 assert.equal(api.t('Ровный ритм (CV 0.20)','en'),'Uniform rhythm (CV 0.20)');
 assert.equal(api.t('Переменные: a, b','en'),'Variables: a, b');
 for(const pair of Object.values(ctx.NeoI18nCatalog)) assert.ok(!/10 МБ дейін|Бағаға үлесі|ЖИ-ге тексеру|Оқушылар жұмыстарының|Сводкада/.test(pair[0]));
});
test('local generated explanations and questions translate across code and essay fixtures without changing report',()=>{
 const {ctx,api}=createFixture();ctx.state={defenseRotation:0};
 vm.runInContext(source('analysis-core.js'),ctx);
 const inputs=[
  '#include <bits/stdc++.h>\nint main(){\nios_base::sync_with_stdio(false);\nint a=0,b=2;\nwhile (a < b) { a++; }\nlong long mid = l + (r - l) / 2;\nfor (int i=0;i<n;i++){a+=i;}\nreturn a;\n}',
  'def total(a):\n    return sum(a)\n\na,b = map(int, input().split())\nq = deque([a])\n# TODO: fix',
  'В рамках исследования важно рассмотреть современное образование. Следует отметить, что технология помогает преподавателям. Таким образом, можно сделать вывод о преимуществах.\n\nПрактические примеры помогают сформировать понимание материала.'
 ];
 for(const input of inputs){
  const report=ctx.analyzeLocally(input);
  const original=JSON.stringify(report);
  const strings=[
   ...report.segments.flatMap(s=>s.reasonParts),
   ...report.observedParts.filter(p=>p.system).map(p=>p.text),
   ...report.lexicalMarkers.filter(m=>m.localSystem).map(m=>m.text),
   ...report.reverseQA.map(q=>q.prompt),
   ...report.defenseQuestions.flatMap(q=>[q.target,q.question,q.expectedAnswer])
  ];
  for(const s of strings.filter(s=>cyr.test(s))){
   assert.notEqual(api.t(s,'kk'),s,'KK: '+s);
   assert.notEqual(api.t(s,'en'),s,'EN: '+s);
   assert.equal(api.t(s,'ru'),s);
  }
  assert.equal(JSON.stringify(report),original);
 }
});

test('local fallback words translate, while original keywords remain unchanged',()=>{
 const {ctx,api}=createFixture();
 vm.runInContext(source('analysis-core.js'),ctx);
 const fallback=vm.runInContext("buildReverseQA([{text:'Short text. Small words. One more.',status:'human'}],false)[0]",ctx);
 const original=vm.runInContext("buildReverseQA([{text:'алгоритмическое мышление',status:'human'}],false)[0]",ctx);
 assert.match(api.t(fallback.prompt,'en'),/algorithmic thinking/);
 assert.match(api.t(fallback.prompt,'kk'),/Алгоритмдік ойлау/);
 assert.match(api.t(original.prompt,'en'),/алгоритмическое, мышление/);
 const q=vm.runInContext("generateDefenseQuestions('one two six five one two six five one two six five',false)[0]",ctx);
 assert.match(api.t(q.target,'en'),/Main point/);
 assert.match(api.t(q.question,'kk'),/негізгі ойын/);
});
test('hybrid summaries localize only system wording, retaining the provider text and numbers',()=>{
 const {ctx}=createFixture();
 ctx.state={defenseRotation:0};
 vm.runInContext(source('analysis-core.js'),ctx);
 vm.runInContext(source('results.js'),ctx);
 const actual=vm.runInContext(`(()=>{
  const r=reconcileExternalReport({aiProbability:60,verdictSummary:'Закрыть',segments:[{text:'int main() { return 0; }',score:60}]},'int main() { return 0; }');
  const raw=JSON.stringify(r);
  return [localizedReportSummary(r,'en'),localizedReportSummary(r,'kk'),localizedReportSummary(r,'ru'),resultReasonText(r.segments[0],'en'),JSON.stringify(r)===raw];
 })()`,ctx);
 assert.match(actual[0],/^\[Hybrid: Cloud 60% .*\] Закрыть$/);
 assert.match(actual[1],/^\[Гибрид: бұлт 60% .*\] Закрыть$/);
 assert.match(actual[2],/^\[Гибрид: Облако 60% .*\] Закрыть$/);
 assert.equal(actual[3],'Cloud model assessment');assert.equal(actual[4],true);
});

function multilingualFixture() {
 const f=createFixture();
 f.ctx.state={defenseRotation:0};
 vm.runInContext(source('analysis-core.js'),f.ctx);
 return f;
}

test('I18N-014: Kazakh question cites a full original word, not a truncated fragment',()=>{
 const {ctx,api}=multilingualFixture();
 const input='Мұғалім оқушылардың шығармашылық қабілетін қалыптастырудың тиімді жолын түсіндірді. Қоғамдық өзгерістер білімге байланысты.';
 const report=ctx.analyzeLocally(input);
 const q=report.defenseQuestions[0];
 assert.match(q.target,/оқушылардың/);
 assert.ok(!q.question.includes('армашылы»'));
 const original=JSON.stringify(report);
 for(const locale of ['ru','kk','en']){
  assert.ok(api.t(q.target,locale).includes('оқушылардың'));
  assert.ok(api.t(q.question,locale).includes('оқушылардың'));
 }
 assert.equal(JSON.stringify(report),original);
});

test('I18N-014: every Kazakh-specific letter and case remains exactly as typed',()=>{
 const {ctx}=multilingualFixture();
 const tokens=['Әділетті','Ғылыми','Қоғамдық','Жаңалықтар','Өркениет','Ұйымдастыру','Үйлестіру','Қаһармандық','Іскерлік','әділетті','ғылыми','қоғамдық','жаңалықтар','өркениет','ұйымдастыру','үйлестіру','қаһармандық','іскерлік'];
 for(const token of tokens){
  const found=Array.from(ctx.extractProseTerms(token,1));
  assert.deepEqual(found,[token],token);
  const question=ctx.generateDefenseQuestions(token+' '+token+' '+token+' '+token+' '+token+' '+token,false)[0];
  if(Array.from(token.match(/\p{L}/gu)).length>=7) assert.ok(question.target.includes(token),question.target);
 }
});

test('I18N-014: Unicode combining marks, Russian ё, hyphens and apostrophes are retained',()=>{
 const {ctx}=multilingualFixture();
 const words=['Cafe\u0301culture','переосмыслённый','научно-исследовательский','scientific‑method','researcher’s','қазақша-орысша','Éducation'];
 const actual=Array.from(ctx.extractProseTerms(words.join(', ')));
 assert.deepEqual(actual,words);
 assert.equal(actual[0].normalize('NFC')===actual[0],false);
});

test('I18N-014: mixed scripts, punctuation, numeric IDs and short words do not form invented terms',()=>{
 const {ctx}=multilingualFixture();
 const input='Қоғамдық,education;технология 123456789 alpha_beta word123 123example short. café';
 assert.deepEqual(Array.from(ctx.extractProseTerms(input)),['Қоғамдық','education','технология']);
 assert.deepEqual(Array.from(ctx.extractProseTerms('short,words')),[]);
 const qa=ctx.buildReverseQA([{text:input,status:'human'}],false)[0];
 assert.ok(qa.prompt.includes('Қоғамдық, education, технология'));
 assert.ok(!qa.prompt.includes('Қоғамдықeducation'));
});

test('I18N-015: main-point question and reference answer agree in RU, KK and EN',()=>{
 const {ctx,api}=multilingualFixture();
 const input='Kids read books. They talk, they play, and they learn each day.';
 const report=ctx.analyzeLocally(input),q=report.defenseQuestions[0];
 const expected=[
 ['ru','Тезис — абзац 1','основной тезис','главную мысль абзаца','термина'],
 ['kk','Негізгі ой — 1-абзац','негізгі ойын','негізгі ойын','терминнің'],
 ['en','Main point — paragraph 1','main point','main point of the paragraph','the term']
 ];
 for(const [locale,target,question,answer,unrelated] of expected){
  assert.equal(api.t(q.target,locale),target);
  assert.ok(api.t(q.question,locale).includes(question));
  assert.ok(api.t(q.expectedAnswer,locale).includes(answer));
  assert.ok(!api.t(q.expectedAnswer,locale).includes(unrelated));
 }
 assert.deepEqual(Array.from(q.keywords),['главн','мысль','тезис','пример']);
});

test('I18N-014/015: paragraph rotation and hybrid fallback retain full terms and correct answer type',()=>{
 const {ctx}=multilingualFixture();
 const main='Kids read books. They talk, they play, and they learn each day.';
 const kazakh='Мұғалім оқушылардың шығармашылық қабілетін қалыптастырудың тиімді жолын түсіндірді.';
 const input=[main,kazakh,main,kazakh].join('\n\n');
 const normal=ctx.generateDefenseQuestions(input,false,0);
 const rotated=ctx.generateDefenseQuestions(input,false,1);
 assert.equal(normal.length,4);
 assert.equal(rotated[0].question,normal[1].question);
 assert.ok(rotated[0].expectedAnswer.includes('термина'));
 assert.ok(rotated[1].expectedAnswer.includes('главную мысль'));
 const r=ctx.reconcileExternalReport({aiProbability:60,verdictSummary:'Original provider response'},input);
 assert.ok(r.defenseQuestions[0].expectedAnswer.includes('главную мысль'));
 assert.ok(r.defenseQuestions[1].question.includes('оқушылардың'));
});
