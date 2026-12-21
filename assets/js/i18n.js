/* Presentation-only locale layer. Never translates editor values, student work,
   room names, filenames, account properties, model prompts or persisted data.
   Dynamic UI must explicitly opt in via writeText(), writeAttr() or markup markers. */
(() => {
    'use strict';
    const key = 'neoscan-ui-language';
    const locales = ['kk', 'ru', 'en'];
    const catalogue = window.NeoI18nCatalog || {};
    const normal = text => String(text).trim().replace(/\s+/g, ' ');
    const quote = text => text.replace(/[.*+?^$${}()|[\]\\]/g, '\\$&');
    const templates = Object.entries(catalogue).filter(([s]) => /\{\d+\}/.test(s)).map(([s, translation]) => {
        const indexes = [];
        const parts = s.split(/(\{\d+\})/g);
        const expression = parts.map(p => {
            const match = p.match(/^\{(\d+)\}$/);
            if (match) { indexes.push(Number(match[1])); return '([\\s\\S]*?)'; }
            return quote(p);
        }).join('');
        return { regex: new RegExp('^' + expression + '$'), indexes, translation, specificity: s.replace(/\{\d+\}/g, '').length };
    }).sort((a,b) => b.specificity - a.specificity);
    const getStored = () => { try { return localStorage.getItem(key); } catch { return null; } };
    let language = locales.includes(getStored()) ? getStored() : 'ru';
    const textRecords = new WeakMap(), attrRecords = new WeakMap();
    const attrs = ['title', 'aria-label', 'placeholder', 'alt'];
    const skip = 'script,style,textarea,pre,code,[contenteditable=true],[data-neo-language],[data-no-i18n]';
    function t(value, locale = language) {
        if (value == null || locale === 'ru' || !locales.includes(locale)) return value;
        const raw = String(value), source = normal(raw), column = locale === 'kk' ? 0 : 1;
        if (!source) return raw;
        let translated;
        if (Object.hasOwn(catalogue, source)) translated = catalogue[source][column];
        else for (const {regex,indexes,translation} of templates) {
            // Do not normalize interpolations: names and technical details stay byte-for-byte intact.
            const match = raw.trim().match(regex);
            if (!match) continue;
            const values = Object.fromEntries(indexes.map((n,i) => [n,match[i+1]]));
            translated = translation[column].replace(/\{(\d+)\}/g, (_,n) => values[n] ?? '');
            break;
        }
        return translated == null ? raw : raw.match(/^\s*/)[0] + translated + raw.match(/\s*$/)[0];
    }
    function applyText(node, record) {
        if (node.data !== record.last) return; // application replaced this text
        const next = record.render ? record.render(language) : t(record.raw);
        record.last = next;
        if (node.data !== next) node.data = next;
    }
    function registerText(node) {
        if (!node || node.nodeType !== 3 || textRecords.has(node)) return;
        const record = {raw:node.data,last:node.data};
        textRecords.set(node,record); applyText(node,record);
    }
    function applyAttr(el, attr, record) {
        if (el.getAttribute(attr) !== record.last) return;
        const next = record.render ? record.render(language) : t(record.raw);
        record.last = next;
        if (el.getAttribute(attr) !== next) el.setAttribute(attr,next);
    }
    function registerAttr(el, attr) {
        const raw = el.getAttribute(attr);
        if (raw == null) return;
        let records = attrRecords.get(el);
        if (!records) { records = new Map(); attrRecords.set(el, records); }
        if (records.get(attr)?.last === raw) return;
        const record = {raw,last:raw};
        records.set(attr, record); applyAttr(el,attr,record);
    }
    function writeText(el, value) {
        el.textContent = value;
        if (el.firstChild?.nodeType === 3) registerText(el.firstChild);
        return value;
    }
    // System messages can contain nested messages; opaque arguments are never translated.
    function format(key, args = [], locale = language) {
        const translated = locale === 'ru' ? key : (catalogue[key]?.[locale === 'kk' ? 0 : 1] || key);
        return translated.replace(/\{(\d+)\}/g, (_, n) => String(args[n] ?? ''));
    }
    function writeMessage(el, render) {
        el.textContent = render('ru');
        const node = el.firstChild;
        if (node?.nodeType === 3) {
            const record = {raw: node.data, last: node.data, render};
            textRecords.set(node, record); applyText(node, record);
        }
    }
    function writeAttrMessage(el, attr, render) {
        const raw=render('ru'); el.setAttribute(attr,raw);
        let records=attrRecords.get(el);
        if(!records){records=new Map();attrRecords.set(el,records);}
        const record={raw,last:raw,render};records.set(attr,record);applyAttr(el,attr,record);
    }
    function writeAttr(el, attr, value) {
        el.setAttribute(attr,value); registerAttr(el,attr);
    }
    function scan(root, initial = false) {
        const visit = n => {
            if (n.nodeType === 1) {
                for (const attr of attrs) {
                    if (initial || n.hasAttribute('data-neo-i18n-' + attr)) registerAttr(n,attr);
                }
            } else if (n.nodeType === 3 && initial && !n.parentElement?.closest(skip)) {
                // Option text is display-only: preserve implicit form values before translating.
                if (n.parentElement?.tagName === 'OPTION' && !n.parentElement.hasAttribute('value')) return;
                registerText(n);
            } else if(n.nodeType === 8 && n.data === 'neo-i18n') {
                registerText(n.nextSibling);
            }
        };
        visit(root);
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT | NodeFilter.SHOW_COMMENT);
        while (walker.nextNode()) visit(walker.currentNode);
    }
    function refresh() {
        document.documentElement.lang = language;
        const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
            const n = walker.currentNode;
            if (n.nodeType === 3) { const r=textRecords.get(n); if(r)applyText(n,r); }
            else { const records=attrRecords.get(n); if(records)for(const [attr,r] of records)applyAttr(n,attr,r); }
        }
        document.querySelectorAll('[data-neo-language]').forEach(el=>{el.value=language;});
        // Opaque-origin Word preview receives only the allowlisted locale, never account or document data.
        document.querySelectorAll('iframe.assignment-word-frame').forEach(frame=>{
            try { frame.contentWindow?.postMessage({type:'neoscan-document-language',language},'*'); } catch {}
        });
    }
    function setLanguage(value) {
        if (!locales.includes(value)) return false;
        language=value;
        try { localStorage.setItem(key,value); } catch {}
        refresh();
        return true;
    }
    window.NeoI18n=Object.freeze({t,format,writeMessage,writeAttrMessage,writeText,writeAttr,setLanguage,get language(){return language;}});
    scan(document.documentElement,true);
    const description=document.querySelector('meta[name="description"]');
    if(description) registerAttr(description,'content');
    refresh();
    const observer = new MutationObserver(records=>{
        for(const r of records) {
            if(r.type==='childList') for(const node of r.addedNodes) {
                if(node.nodeType===1 || node.nodeType===8)scan(node);
            }
        }
    });
    observer.observe(document.documentElement,{childList:true,subtree:true});
    document.addEventListener('change',event=>{
        if(event.target.matches?.('[data-neo-language]'))setLanguage(event.target.value);
    });
    window.addEventListener('storage',event=>{
        if(event.key===key && locales.includes(event.newValue)) { language=event.newValue;refresh(); }
    });
})();
