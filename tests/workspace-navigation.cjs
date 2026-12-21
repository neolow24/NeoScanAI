const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const root = require('node:path').join(__dirname, '..');
const html = fs.readFileSync(root + '/index.html', 'utf8');
const code = fs.readFileSync(root + '/assets/js/navigation.js', 'utf8');

function harness() {
    let observer;
    const make = () => {
        const classes = new Set(), attrs = new Map(), handlers = {};
        return {
            classList: { contains: c => classes.has(c), toggle(c, v) { if (v) classes.add(c); else classes.delete(c); } },
            setAttribute: (k,v) => attrs.set(k,v), getAttribute: k => attrs.get(k),
            addEventListener: (k,fn) => handlers[k] = fn, handlers,
            focus() { this.focused = true; }, scrollIntoView() { this.scrolled = true; },
            contains: target => target === 'inside'
        };
    };
    const ids = ['main-header','neo-menu-toggle','neo-sidebar','neo-nav-backdrop','analyzer-main','neo-library-panel'];
    const nodes = Object.fromEntries(ids.map(id => [id, make()]));
    const [header,toggle,sidebar,backdrop] = ids.map(id => nodes[id]);
    toggle.setAttribute('aria-expanded','false');
    backdrop.hidden = true;
    const document = make();
    document.getElementById = id => nodes[id];
    const ctx = vm.createContext({document, MutationObserver: class {
        constructor(fn) { observer = fn; } observe() {}
    }});
    vm.runInContext(code,ctx);
    return {header,toggle,sidebar,backdrop,document,nodes,ctx,observe:()=>observer()};
}
test('legacy account, balance, engine and student IDs remain unique inside new layout', () => {
    for (const id of ['header-auth-btn','header-auth-label','header-credits-badge','header-credits-text','header-engine-btn','header-engine-dot','header-engine-label','header-student-btn','theme-toggle-btn','neo-sidebar','neo-menu-toggle','cab-promo-section','neo-library-panel']) {
        assert.equal([...html.matchAll(new RegExp('id="'+id+'"','g'))].length,1,id);
    }
    const nav=html.match(/<nav id="neo-sidebar"[\s\S]*?<\/nav>/)[0];
    for(const action of ['navigate-analysis','navigate-library','open-student-submit-modal','open-teacher-area','open-promo-area','open-settings-modal','open-share-modal','open-account-entry','toggle-theme']) assert.ok(nav.includes('data-on-click="'+action+'"'),action);
    assert.ok(!nav.includes('id="header-credits-badge"'));
});
test('menu toggles aria state and backdrop; Escape returns focus',()=>{
    const h=harness();h.toggle.handlers.click();
    assert.equal(h.toggle.getAttribute('aria-expanded'),'true');assert.equal(h.backdrop.hidden,false);
    h.document.handlers.keydown({key:'Escape'});
    assert.equal(h.toggle.getAttribute('aria-expanded'),'false');assert.equal(h.backdrop.hidden,true);assert.equal(h.toggle.focused,true);
});
test('navigation closes menu but theme leaves it open',()=>{
    const h=harness();h.toggle.handlers.click();
    const click=action=>h.sidebar.handlers.click({target:{closest:()=>({dataset:{onClick:action}})}});
    click('toggle-theme');assert.equal(h.toggle.getAttribute('aria-expanded'),'true');
    click('open-settings-modal');assert.equal(h.toggle.getAttribute('aria-expanded'),'false');
});
test('outside focus and student focus mode close menu; hidden workspace cannot be navigated',()=>{
    const h=harness();h.toggle.handlers.click();h.document.handlers.focusin({target:'outside'});
    assert.equal(h.toggle.getAttribute('aria-expanded'),'false');
    h.toggle.handlers.click();h.header.classList.toggle('hidden',true);h.observe();
    assert.equal(h.toggle.getAttribute('aria-expanded'),'false');
    vm.runInContext("navigateWorkspace('neo-library-panel')",h.ctx);
    assert.equal(h.nodes['neo-library-panel'].scrolled,undefined);
    h.header.classList.toggle('hidden',false);vm.runInContext("navigateWorkspace('neo-library-panel')",h.ctx);
    assert.equal(h.nodes['neo-library-panel'].scrolled,true);assert.equal(h.nodes['neo-library-panel'].focused,true);
});
test('the menu toggle belongs to the full-height sidebar and locale is grouped with credits',()=>{
    const nav=html.match(/<nav id="neo-sidebar"[\s\S]*?<\/nav>/)[0];
    assert.ok(nav.includes('id="neo-menu-toggle"'));
    const actions=html.match(/<div class="neo-header-actions">[\s\S]*?<\/button>/)[0];
    assert.ok(actions.includes('data-neo-language'));
    assert.ok(actions.includes('id="header-credits-badge"'));
    const css=fs.readFileSync(root+'/assets/css/site.css','utf8');
    assert.match(css,/#neo-sidebar\s*\{[^}]*position:\s*fixed;\s*top:\s*0;/);
    assert.match(css,/#neo-menu-toggle\[aria-expanded="true"\][^\n]*rotate\(45deg\)/);
    assert.match(css,/\.neo-nav-backdrop\[hidden\]\s*\{[^}]*pointer-events:\s*none/);
});
