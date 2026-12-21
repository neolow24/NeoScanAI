const { chromium } = require('playwright');
const assert=require('node:assert/strict');
const base=process.env.NEOSCAN_TEST_URL || 'http://127.0.0.1:8765/';
if (!['127.0.0.1','localhost'].includes(new URL(base).hostname)) throw Error('Use a local test server, never production.');
(async()=>{
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
try{
const context=await browser.newContext({viewport:{width:1440,height:900}});
await context.route('**/*', route=>route.request().url().startsWith(base)?route.continue():route.abort());
await context.addInitScript(()=>{window.lucide={createIcons(){}};});
const page=await context.newPage(); const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto(base,{waitUntil:'load'});
await page.waitForFunction(()=>window.NeoI18n);
console.log('initial',await page.locator('h1').first().textContent(),errors);
const select=page.locator('#main-header [data-neo-language]');
const source=page.locator('#source-input');
await source.fill('Проверить на ИИ\nconst test = 42;');
await select.selectOption('kk');assert.equal(await page.locator('html').getAttribute('lang'),'kk');
console.log('kk',await page.locator('h1').first().textContent(),await page.locator('#header-credits-text').textContent());
assert.equal(await source.inputValue(),'Проверить на ИИ\nconst test = 42;');
await page.evaluate(()=>renderDefenseQuestions([{target:'Проверить ответ',snippet:'Закрыть',question:'Проверить на ИИ',expectedAnswer:'Мои классы'}]));
await page.waitForTimeout(100);
console.log('defense',await page.locator('#author-defense-container').innerText());
await page.locator('#defense-input-0').evaluate(e=>e.value='Проверить ответ');
await select.selectOption('en');assert.equal(await page.locator('html').getAttribute('lang'),'en');
assert.equal(await page.locator('#defense-input-0').inputValue(),'Проверить ответ');
assert.equal(await page.locator('#defense-input-0').getAttribute('placeholder'),'Enter the author\'s answer to assess understanding...');
assert.equal(await page.locator('[data-on-click="check-author-answer"]').first().textContent(),'Show recommendations');
assert.ok((await page.locator('#author-defense-container').textContent()).includes('Проверить на ИИ'));
await page.evaluate(()=>showToast('Сохранено в Медиатеку аккаунта: «Проверить ответ»','success'));
assert.ok((await page.locator('#toast-container').textContent()).includes('Saved to account library: “Проверить ответ”'));
await select.selectOption('ru');
assert.equal(await page.locator('[data-on-click="check-author-answer"]').first().textContent(),'Показать рекомендации');
await select.selectOption('en');await page.reload();await page.waitForFunction(()=>window.NeoI18n);
assert.equal(await page.locator('html').getAttribute('lang'),'en');
await page.evaluate(()=>enterStudentFocusMode());
await page.waitForTimeout(100);
console.log('student',await page.locator('#stu-check-room-btn').count(),await page.locator('#student-exam-view [data-neo-language]').inputValue(),errors);
await page.locator('#student-exam-view [data-neo-language]').selectOption('kk');
assert.equal(await page.locator('html').getAttribute('lang'),'kk');
for(const width of [320,390,768,1440]){
 await page.setViewportSize({width,height:900});
 await page.waitForTimeout(100);
 const dimensions=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,header:document.querySelector('#student-exam-view .sticky').scrollWidth}));
 console.log('layout',dimensions);assert.ok(dimensions.scroll<=width+1);
}
assert.deepEqual(errors,[]);
console.log('PASS');
}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
