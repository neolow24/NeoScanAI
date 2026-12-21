// Presentation-only navigation. Existing account, room and analysis handlers remain authoritative.
function navigateWorkspace(id) {
    const target = document.getElementById(id);
    if (!target || document.getElementById('main-header').classList.contains('hidden')) return;
    globalThis.NeoCollections?.reset();
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
}

(function initNavigation() {
    const header = document.getElementById('main-header');
    const toggle = document.getElementById('neo-menu-toggle');
    const sidebar = document.getElementById('neo-sidebar');
    const backdrop = document.getElementById('neo-nav-backdrop');
    if (!header || !toggle || !sidebar || !backdrop) return;

    function setExpanded(expanded, restoreFocus = false) {
        header.classList.toggle('neo-menu-open', expanded);
        toggle.setAttribute('aria-expanded', String(expanded));
        const label = expanded ? 'Свернуть меню' : 'Раскрыть меню';
        (globalThis.NeoI18n?.writeAttr ? globalThis.NeoI18n.writeAttr(toggle, 'aria-label', label) : toggle.setAttribute('aria-label', label));
        (globalThis.NeoI18n?.writeAttr ? globalThis.NeoI18n.writeAttr(toggle, "title", label) : toggle.title = label);
        backdrop.hidden = !expanded;
        if (restoreFocus) toggle.focus();
    }
    toggle.addEventListener('click', () => setExpanded(toggle.getAttribute('aria-expanded') !== 'true'));
    backdrop.addEventListener('click', () => setExpanded(false, true));
    sidebar.addEventListener('click', event => {
        const action = event.target.closest('button[data-on-click]')?.dataset.onClick;
        if (action && action !== 'toggle-theme') setExpanded(false);
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
            setExpanded(false, true);
        }
    });
    document.addEventListener('focusin', event => {
        if (toggle.getAttribute('aria-expanded') === 'true' && !header.contains(event.target)) {
            setExpanded(false);
        }
    });
    // Student focus mode hides the whole header, including the rail.
    new MutationObserver(() => {
        if (header.classList.contains('hidden')) {
            globalThis.NeoCollections?.reset();
            if (toggle.getAttribute('aria-expanded') === 'true') setExpanded(false);
        }
    }).observe(header, { attributes: true, attributeFilter: ['class'] });
})();
