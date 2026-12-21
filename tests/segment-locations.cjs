// Independent source-location presentation regressions. Synthetic code/text only.
const assert=require('node:assert/strict');
const test=require('node:test');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');

function fixture(){
    const container={innerHTML:'',querySelectorAll(){return [];}};
    const ctx=vm.createContext({
        state:{segmentFilter:'all',defenseRotation:0,lastAnalyzedText:''},
        document:{getElementById:()=>container},
        escapeHtml:s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
    });
    for(const name of ['analysis-core.js','results.js'])
        vm.runInContext(fs.readFileSync(path.join(__dirname,'../assets/js/',name),'utf8'),ctx);
    const locate=(source,text)=>{
        const value=ctx.locateSegmentLines(source,text);
        return value===null?null:Array.from(value);
    };
    const render=(source,report,filter='all')=>{
        ctx.state.lastAnalyzedText=source;ctx.state.lastReport=report;ctx.state.segmentFilter=filter;
        const before=JSON.stringify(report);
        ctx.renderHighlightedSegments();
        assert.equal(JSON.stringify(report),before,'presentation must not change scores or stored segments');
        assert.equal(ctx.state.lastAnalyzedText,source,'source document must remain untouched');
        return container.innerHTML;
    };
    return {ctx,locate,render};
}
const codeReport=segments=>({contentType:'Программный код (C++)',segments});
const proseReport=segments=>({contentType:'Текст',segments});
const frag=(text,status='human',score=status==='ai'?82:status==='mixed'?50:24)=>({text,status,score,reason:'Синтетическое объяснение'});
const ranges=html=>Array.from(html.matchAll(/Строки\s+(\d+)\s*[–—-]\s*(\d+)/g),m=>[Number(m[1]),Number(m[2])]);
const blockIndices=html=>Array.from(html.matchAll(/Блок\s*#\s*(\d+)/g),m=>Number(m[1]));
const cards=html=>html.split(/<div\s+data-on-click="toggle-segment-detail"/).slice(1);
const hasUnconfirmed=html=>/(?:без\s+(?:подтвержд[её]нной\s+)?привязки|не\s+(?:подтвержд[её]н|удалось\s+(?:подтвердить|найти|сопоставить))|не\s+определ[её]н|неизвестн[а-яё]*\s+(?:строк|диапазон|позиц)|(?:строк[аи]?|диапазон|позиц)[а-яё\s]*неизвестн)/iu.test(html);

test('STR-001: location matches original source lines with LF, CRLF and CR',()=>{
    const {locate}=fixture();
    const lines=['','','int main() {','  return 0;','}','','','','// note','int x=1;',''];
    for(const eol of ['\n','\r\n','\r']){
        const src=lines.join(eol);
        assert.deepEqual(locate(src,'int main() {\n  return 0;\n}'),[3,4,5]);
        assert.deepEqual(locate(src,'// note\r\nint x=1;'),[9,10]);
    }
    const mixed='one\r\ntwo\nthree\rfour';
    assert.deepEqual(locate(mixed,'two\rthree\r\nfour'),[2,3,4]);
});
test('STR-001: exact match preserves interior empty lines and does not assume a gap between adjacent chunks',()=>{
    const {locate}=fixture();
    const src='start\n\nend\nnext\nlast';
    assert.deepEqual(locate(src,'start\n\nend'),[1,2,3]);
    assert.deepEqual(locate(src,'next\nlast'),[4,5]);
    assert.deepEqual(locate(src,'end\nnext'),[3,4]);
});
test('STR-001: lone partial line match retains original line number',()=>{
    const {locate}=fixture();
    assert.deepEqual(locate('header\n    cout << value; // original\nfooter','cout << value;'),[2]);
});
test('STR-001: absent, changed and ambiguous fragments are not assigned invented line locations',()=>{
    const {locate}=fixture();
    assert.equal(locate('a\nb\nc','not in document'),null);
    assert.equal(locate('a + b','a - b'),null);
    assert.equal(locate('repeat();\nrepeat();','repeat();'),null);
    assert.equal(locate('x+x','x'),null);
    assert.equal(locate('abc',''),null);
    assert.equal(locate('a\n\n\nb','a\n\nb'),null,'collapsed blank lines are not a literal EOL-normalized match');
});
test('STR-001: local analysis ranges use the original leading blanks and intervening blank lines in every EOL convention',()=>{
    const f=fixture(),lines=['','','int main() {','  return 0;','}','','','','// note','int x=1;',''];
    for(const eol of ['\n','\r\n','\r']){
        const src=lines.join(eol),report=f.ctx.analyzeLocally(src);
        assert.equal(report.segments.length,2);
        assert.deepEqual(ranges(f.render(src,report)),[[3,5],[9,10]]);
    }
});
test('STR-001: code filtering does not renumber the selected source segment',()=>{
    const f=fixture();
    const src='\n\nint main() {\n  return 0;\n}\n\n\n\n// note\nint x=1;';
    const report=codeReport([frag('int main() {\n  return 0;\n}'),frag('// note\nint x=1;','ai')]);
    assert.deepEqual(ranges(f.render(src,report,'all')),[[3,5],[9,10]]);
    const ai=f.render(src,report,'ai');
    assert.deepEqual(ranges(ai),[[9,10]]);
    assert.match(ai,/\/\/ note/);assert.doesNotMatch(ai,/return 0/);
    assert.deepEqual(ranges(f.render(src,report,'human')),[[3,5]]);
    assert.match(f.render(src,report,'mixed'),/Нет фрагментов/);
});
test('STR-001: prose block index is stable across filters rather than re-enumerating visible blocks',()=>{
    const f=fixture(),src='First paragraph.\n\nSecond paragraph.\n\nThird paragraph.';
    const report=proseReport([frag('First paragraph.'),frag('Second paragraph.','ai'),frag('Third paragraph.','mixed')]);
    assert.deepEqual(blockIndices(f.render(src,report,'all')),[1,2,3]);
    assert.deepEqual(blockIndices(f.render(src,report,'ai')),[2]);
    assert.deepEqual(blockIndices(f.render(src,report,'mixed')),[3]);
    assert.deepEqual(blockIndices(f.render(src,report,'human')),[1]);
});
test('STR-001: cloud fragments can be reordered; missing and duplicate fragments are visibly unconfirmed',()=>{
    const f=fixture();
    const src='\n\nint main() {\n  return 0;\n}\n\nrepeat();\nrepeat();\n// note\nint x=1;';
    const report=f.ctx.reconcileExternalReport({aiProbability:70,segments:[
        {text:'// note\nint x=1;',score:80},
        {text:'cloud invented excerpt',score:60},
        {text:'repeat();',score:60},
        {text:'int main() {\n  return 0;\n}',score:20}
    ]},src);
    const html=f.render(src,report),list=cards(html);
    assert.equal(list.length,4);
    assert.deepEqual(ranges(list[0]),[[9,10]]);
    for(const card of [list[1],list[2]]){
        assert.deepEqual(ranges(card),[],'unconfirmed fragment must not have a guessed range');
        assert.ok(hasUnconfirmed(card),'unconfirmed fragment must have a plain-language status');
        assert.doesNotMatch(card,/w-7 text-right shrink-0">\s*\d+\s*</,'unconfirmed excerpt must not invent line gutter numbers');
    }
    assert.deepEqual(ranges(list[3]),[[3,5]]);
    assert.match(list[1],/cloud invented excerpt/);assert.match(list[2],/repeat\(\);/);
});
test('STR-001: local fragment with lost blank-line spacing is honestly unconfirmed rather than renumbered',()=>{
    const f=fixture(),src='int a=1;\n\n\nint b=2;';
    const report=codeReport([frag('int a=1;\n\nint b=2;')]);
    const html=f.render(src,report);
    assert.deepEqual(ranges(html),[]);assert.ok(hasUnconfirmed(html));
    assert.match(html,/int a=1;/);assert.match(html,/int b=2;/);
});
