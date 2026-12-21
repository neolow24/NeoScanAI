const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const base = process.env.NEOSCAN_TEST_URL || 'http://127.0.0.1:8765/';
if (!['127.0.0.1','localhost'].includes(new URL(base).hostname)) throw Error('Local test server required');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true,args:['--no-sandbox']});
 try {
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 await context.route('**/*',route=>route.request().url().startsWith(base)?route.continue():route.abort());
 // Render icon-sized placeholders so geometry tests include icon width.
 await context.addInitScript(()=>{window.lucide={createIcons(){document.querySelectorAll('i[data-lucide]').forEach(i=>{const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('class',i.className);svg.setAttribute('width','24');svg.setAttribute('height','24');i.replaceWith(svg);});}};});
 await context.addInitScript(()=>{
   window.supabase={createClient:()=>({
    auth:{onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),getSession:async()=>({data:{session:null},error:null})},
    rpc:async name=>{if(name!=='owner_list_credit_promos') throw Error('Unexpected fixture request: '+name);
      return {data:[{id:'a',label:'Закрыть',credits:100,used_count:0,max_uses:10,active:true},{id:'b',label:'Проверить ответ',credits:300,used_count:1,max_uses:10,active:false}],error:null};}
   })};
 });
 const page=await context.newPage(),errors=[]; page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base,{waitUntil:'load'}); await page.waitForFunction(()=>window.NeoI18n);
 const tick=()=>page.waitForTimeout(80);
 const lang=async l=>{await page.evaluate(l=>NeoI18n.setLanguage(l),l);await tick();};
 const texts=async sels=>page.evaluate(sels=>Object.fromEntries(sels.map(s=>[s,document.querySelector(s)?.textContent.trim()])),sels);
 // I18N-002: actual control geometry in all 24 combinations, not scrollWidth alone.
 let layouts=0;
 for (const width of [320,390,768,1440]) for (const dark of [false,true]) for (const locale of ['ru','kk','en']) {
  await page.setViewportSize({width,height:900}); await page.evaluate(d=>document.documentElement.classList.toggle('dark',d),dark);await lang(locale);
  await page.evaluate(()=>switchInputTab('editor'));
  const geometry=await page.evaluate(()=>{
   const rect=s=>{const {left,right,top,bottom,width}=document.querySelector(s).getBoundingClientRect();return {left,right,top,bottom,width};};
   const controls=['.neo-brand','#main-header .neo-language-select','#header-credits-badge','#tab-btn-editor','#tab-btn-upload','#tab-btn-ocr'].map(rect);
   const card=rect('.neo-input-tabs');
   return {width:innerWidth,body:document.body.scrollWidth,controls,card};
  });
  assert.ok(geometry.body<=width+1,JSON.stringify({locale,dark,width,geometry}));
  for(const r of geometry.controls) assert.ok(r.width>0 && r.left>=-1 && r.right<=width+1,JSON.stringify({locale,dark,width,geometry}));
  const [brand,selector,credits,...tabs]=geometry.controls;
  for(const [a,b] of [[brand,selector],[brand,credits],[selector,credits]]) assert.ok(a.right<=b.left+1 || b.right<=a.left+1 || a.bottom<=b.top+1 || b.bottom<=a.top+1,JSON.stringify(geometry));
  for(const r of tabs) assert.ok(r.left>=geometry.card.left-1 && r.right<=geometry.card.right+1,JSON.stringify(geometry));
  layouts++;
 }
 console.log('I18N-002',layouts,'/24 layouts');
 await page.setViewportSize({width:1440,height:900});
 // I18N-001: render actual local analysis; the report and submitted code remain byte-identical.
 const source='int main() {\n  int a = 1, b = 2;\n  while (a < b) { a++; }\n  return a+b;\n}';
 await page.evaluate(src=>{state.currentDocName='Проверить ответ';state.systemDocName=false;state.lastReport=analyzeLocally(src);renderResults(state.lastReport,'NeoScan Lite',false,0);},source);
 const initial=await page.evaluate(()=>JSON.stringify(state.lastReport));
 const expect=[['ru','Операторы с пробелами','Переменные:','Канцелярских предлогов','Цикл while'],['kk','Бос орындары бар операторлар','Айнымалылар:','кеңсе стиліндегі','while ('],['en','Operators with spaces','Variables:','No AI-style bureaucratic phrases','while (']];
 for(const [locale,operators,vars,phrases,question] of expect){
  await lang(locale);
  const t=await texts(['#verdict-description','#lexical-tags-container','#forensics-3part-container','#author-defense-container','#reverse-qa-container','#highlighted-segments-container','#result-meta-line']);
  assert.ok(t['#verdict-description'].includes(operators),JSON.stringify(t));
  assert.ok(t['#lexical-tags-container'].includes(vars),JSON.stringify(t));
  assert.ok(t['#forensics-3part-container'].includes(phrases),JSON.stringify(t));
  assert.ok(t['#author-defense-container'].includes(question),JSON.stringify(t));
  assert.ok(t['#result-meta-line'].includes('Проверить ответ'));
  assert.equal(await page.evaluate(()=>JSON.stringify(state.lastReport)),initial);
  if(locale==='en') assert.ok(!/[А-Яа-яЁё]/.test(t['#verdict-description']),JSON.stringify(t));
 }
 console.log('I18N-001 all three locales, generated result plus raw source');
 // I18N-006: origin is explicit, including file name collision.
 for(const [locale,expected] of [['ru','Ввод из редактора'],['kk','Редактордан енгізілген мәтін'],['en','Editor input']]){
  await lang(locale);await page.evaluate(()=>clearEditor());await tick();
  assert.equal(await page.locator('#current-doc-name').textContent(),expected);
  assert.equal(await page.evaluate(()=>state.currentDocName),'Ввод из редактора');
  await page.evaluate(()=>{newWorkspaceDocument();state.currentDocName='Ввод из редактора';displayCurrentDocName();});
  await lang(locale==='en'?'kk':'en');assert.equal(await page.locator('#current-doc-name').textContent(),'Ввод из редактора');
 }
 console.log('I18N-006 document name origin');
 // Synthetic local-only role fixtures; no authentication or live API calls.
 await page.evaluate(()=>{
  currentUser={id:'fixture-owner'};currentProfile={role:'Преподаватель',is_admin:true,is_super_admin:true};accountSwitchPending=false;
  adminUsersCache=[
   {user_id:'owner',full_name:'Fixture Owner',email:'owner@example.invalid',role:'Преподаватель',is_admin:true,is_super_admin:true},
   {user_id:'qa',full_name:'QA Alpha',email:'alpha@example.invalid',role:'Преподаватель'}
  ];
 });
 for(const [locale,role,owner,tip] of [['ru','Преподаватель','Владелец','Назначить админом'],['kk','Оқытушы','Иесі','Әкімші ету'],['en','Teacher','Owner','Make admin']]){
  await lang(locale);
  await page.evaluate(q=>{document.querySelector('#admin-search-input').value=q;renderAdminUsersTable();},role);await tick();
  assert.ok((await page.locator('#admin-users-tbody').textContent()).includes('QA Alpha'));
  assert.ok((await page.locator('#admin-users-tbody').textContent()).includes(owner));
  assert.equal(await page.locator('[data-on-click="admin-toggle-admin"]').getAttribute('title'),await page.evaluate(()=>NeoI18n.t('Назначить админом')));
 }
 console.log('I18N-003/004 role filter and badges/tooltips');
 // I18N-005: nested localized status but literal custom labels and numbers.
 await page.evaluate(()=>loadCreditPromos());await tick();
 for(const locale of ['ru','kk','en']){
  await lang(locale);
  const rows=await page.locator('#owner-promo-list button').allTextContents();
  const expected=await page.evaluate(()=>[
    NeoI18n.format('{0} · {1} кред. · {2}/{3} · {4}',['Закрыть',100,0,10,NeoI18n.t('Активен')]),
    NeoI18n.format('{0} · {1} кред. · {2}/{3} · {4}',['Проверить ответ',300,1,10,NeoI18n.t('Выключен')])
  ]);
  assert.deepEqual(rows,expected);
 }
 console.log('I18N-005 promo labels, numbers and statuses');
 // I18N-007: both missing QR implementation and constructor error.
 for(const locale of ['ru','kk','en']){
  await lang(locale);
  for(const fail of [false,true]){
   await page.evaluate(f=>{window.QRCode=f?class{static CorrectLevel={L:1};constructor(){throw Error('fixture');}}:undefined;renderQRCode('http://127.0.0.1/');},fail);await tick();
   assert.equal(await page.locator('#qrcode-box').textContent(),await page.evaluate(()=>NeoI18n.t('QR-код недоступен. Скопируйте ссылку.')));
  }
 }
 console.log('I18N-007 QR fallback x6');
 // I18N-008: literal student data must not be translated.
 await page.evaluate(()=>{classroomState.activeSubmissions=[{student_name:'Закрыть',code_content:'const s = "Проверить ответ";',defense_answers:[{question:'Проверить ответ',answer:''},{question:'Вопрос',answer:'Мои классы'}]}];openSubmissionDetails(0);});
 for(const locale of ['ru','kk','en']){
  await lang(locale);
  const actual=await page.locator('#submission-dialog-answers li').allTextContents();
  assert.deepEqual(actual,['Проверить ответ — '+await page.evaluate(()=>NeoI18n.t('Нет ответа')),'Вопрос — Мои классы']);
  assert.equal(await page.locator('#submission-dialog-title').textContent(),'Закрыть');
 }
 console.log('I18N-008 empty vs original student answers');
 assert.deepEqual(errors,[]);
 console.log('PASS localization regressions');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
