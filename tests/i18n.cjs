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
