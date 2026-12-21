/* Isolated, read-only document renderer. Never access parent DOM, tokens or external links. */
(() => {
    'use strict';
    const parentOrigin=new URL(location.href).origin;
    const root=document.getElementById('word-document');
    const status=document.getElementById('word-status');
    let started=false, readyTimer=null, failed=false;
    const translations={
        ru:['Просмотр Word','Загрузка документа…','Не удалось открыть Word. Попросите преподавателя предоставить PDF.'],
        kk:['Word қарау','Құжат жүктелуде…','Word ашылмады. Оқытушыдан PDF сұраңыз.'],
        en:['Word preview','Loading document…','Could not open Word. Ask your teacher for a PDF.']
    };
    let locale='ru';
    function setLocale(value){
        if(!Object.hasOwn(translations,value))return;
        locale=value;
        document.documentElement.lang=locale;
        document.title=translations[locale][0];
        status.textContent=translations[locale][failed?2:1];
    }
    setLocale(new URL(location.href).searchParams.get('lang')||'ru');
    const send=type=>window.parent.postMessage({type},parentOrigin);
    const fail=()=>{failed=true;setLocale(locale);send('neoscan-document-error');};
    document.addEventListener('click',event=>{if(event.target.closest?.('a'))event.preventDefault();},true);
    document.addEventListener('submit',event=>event.preventDefault(),true);
    function fitPages() {
        const page=root.querySelector('section.docx');
        if(!page)return;
        const natural=page.offsetWidth;
        if(natural>0)root.style.zoom=String(Math.max(0.45,Math.min(1,(window.innerWidth-24)/natural)));
    }
    window.addEventListener('resize',fitPages);
    window.addEventListener('message',async event=>{
        if(event.source!==window.parent || event.origin!==parentOrigin)return;
        if(event.data?.type==='neoscan-document-language'){setLocale(event.data.language);return;}
        if(event.data?.type!=='neoscan-document-render' || started)return;
        setLocale(event.data.language||locale);
        started=true;
        clearInterval(readyTimer);
        const bytes=event.data.bytes;
        if(!(bytes instanceof ArrayBuffer)||bytes.byteLength<1||bytes.byteLength>10485760||!window.JSZip||!window.docx){fail();return;}
        try {
            // Limit ordinary large archives before the renderer decompresses their contents.
            const zip=await window.JSZip.loadAsync(bytes);
            const entries=Object.values(zip.files).filter(entry=>!entry.dir);
            let total=0;
            if(entries.length>2000 || !zip.file('word/document.xml'))throw Error('Archive limit');
            for(const entry of entries){
                const size=entry._data?.uncompressedSize;
                if(!Number.isSafeInteger(size)||size<0||size>33554432)throw Error('Archive entry limit');
                total+=size;
                if(total>104857600)throw Error('Archive size limit');
            }
            // Render to a detached node first; active content and external hyperlinks stay disabled.
            const stage=document.createElement('div');
            await window.docx.renderAsync(bytes,stage,stage,{
                className:'docx',inWrapper:true,ignoreWidth:false,ignoreHeight:false,
                breakPages:true,ignoreLastRenderedPageBreak:false,renderAltChunks:false,
                renderHeaders:true,renderFooters:true,renderFootnotes:true,renderEndnotes:true,
                renderComments:false,renderChanges:false,useBase64URL:true
            });
            for(const node of stage.querySelectorAll('a')){node.removeAttribute('href');node.removeAttribute('target');node.removeAttribute('download');}
            for(const node of stage.querySelectorAll('iframe,object,embed,script,form,link,meta,base'))node.remove();
            root.replaceChildren(...stage.childNodes);
            status.hidden=true;
            fitPages();
            send('neoscan-document-rendered');
        } catch {fail();}
    });
    if(!window.JSZip||!window.docx)fail();else {send('neoscan-document-ready');readyTimer=setInterval(()=>{if(!started)send('neoscan-document-ready');},500);}
})();