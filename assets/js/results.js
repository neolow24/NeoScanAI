// Shared UI/TXT presentation helpers. Never rewrite the stored report.
function reportLabel(value, locale) {
    return globalThis.NeoI18n?.t(value,locale) ?? value;
}
function reportMessage(key,args,locale) {
    return globalThis.NeoI18n?.format(key,args,locale) ?? key.replace(/\{(\d+)\}/g,(_,n)=>String(args[n] ?? ''));
}
function localizedLocalSummary(score,parts,locale) {
    return parts.length
        ? reportMessage('Стилометрическая оценка: {0}%. Обнаруженные признаки: {1}. Оценка не доказывает авторство.',[score,parts.map(p=>p.system ? reportLabel(p.text,locale) : p.text).join('; ')],locale)
        : reportMessage('Стилометрическая оценка: {0}%. Конкретные признаки ИИ в сводке не выявлены. Оценка не доказывает авторство.',[score],locale);
}
function localizedReportSummary(report,locale) {
    const h=report.hybridSummary;
    if(h) {
        const prefix=h.humanErrorSignals.length
            ? reportMessage('[Вето по живым ошибкам автора: {0} → {1}%]',[h.humanErrorSignals.map(s=>reportLabel(s,locale)).join('; '),h.finalScore],locale)
            : reportMessage('[Гибрид: Облако {0}% + Core v5 {1}% → {2}%]',[h.cloudScore,h.localScore,h.finalScore],locale);
        const summary=h.providerSummary ?? localizedLocalSummary(h.localScore,h.localObservedParts || [],locale);
        const coverage = report.cloudCoverage;
        const coverageNote = coverage ? ' '+reportMessage('В облачный запрос передано только {0} из {1} символов подготовленного материала; локальный анализ охватывает весь исходный материал.',[coverage.sentChars,coverage.totalChars],locale) : '';
        return prefix+' '+summary+coverageNote;
    }
    if(Array.isArray(report.observedParts)) return localizedLocalSummary(report.aiProbability,report.observedParts,locale);
    return report.verdictSummary; // Legacy/free-form content has no reliable system provenance.
}
function localizedQuestionField(q,field,locale) {
    return q.localSystem===true ? reportLabel(q[field],locale) : q[field];
}
// Translate generated system text only. Keep quoted source fragments and free-form responses intact.
function resultSystemMarkup(value, system = true) {
    const escaped = escapeHtml(value);
    return system ? '<!--neo-i18n-->' + escaped + '<!--/neo-i18n-->' : escaped;
}
function resultReasonMarkup(segment) {
    return Array.isArray(segment.reasonParts)
        ? segment.reasonParts.map(part => resultSystemMarkup(part)).join(escapeHtml(segment.reasonSeparator || '; '))
        : resultSystemMarkup(segment.reason, false);
}
function resultReasonText(segment, locale) {
    return Array.isArray(segment.reasonParts) && globalThis.NeoI18n
        ? segment.reasonParts.map(part=>NeoI18n.t(part,locale)).join(segment.reasonSeparator || '; ')
        : segment.reason;
}
function renderResults(report, engineLabel, usedCloud, piiMaskedCount) {
    (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(document.getElementById('result-engine-badge'), engineLabel) : document.getElementById('result-engine-badge').textContent = engineLabel);
    if (globalThis.NeoI18n?.writeMessage) NeoI18n.writeMessage(document.getElementById('result-meta-line'), locale =>
        NeoI18n.format('Документ: {0} • Сегментов: {1}', [state.systemDocName ? NeoI18n.t(state.currentDocName,locale) : state.currentDocName, report.segments.length],locale));
    else document.getElementById('result-meta-line').textContent = `Документ: ${state.currentDocName} • Сегментов: ${report.segments.length}`;
    document.getElementById('privacy-status-pill').innerHTML = usedCloud
        ? `<i data-lucide="cloud" class="w-3.5 h-3.5"></i><!--neo-i18n--> Облачный ИИ<!--/neo-i18n-->${piiMaskedCount > 0 ? ` <!--neo-i18n-->• Скрыто ПДн: <!--/neo-i18n-->${piiMaskedCount}` : ''}`
        : `<i data-lucide="shield" class="w-3.5 h-3.5"></i><!--neo-i18n--> Локальный анализ<!--/neo-i18n-->`;

    const score = report.aiProbability;
    const arc = document.getElementById('score-gauge-arc');
    arc.style.strokeDashoffset = 314.16 - (score / 100) * 314.16;
    const vPill = document.getElementById('verdict-pill');
    if (score >= 65) {
        arc.setAttribute('stroke', '#E11D48');
        vPill.className = 'inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
    } else if (score >= 36) {
        arc.setAttribute('stroke', '#D97706');
        vPill.className = 'inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30';
    } else {
        arc.setAttribute('stroke', '#059669');
        vPill.className = 'inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30';
    }

    document.getElementById('score-number').textContent = `${score}%`;
    (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(vPill, report.verdictTitle) : vPill.textContent = report.verdictTitle);
    (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(document.getElementById('detected-kind-pill'), report.contentType) : document.getElementById('detected-kind-pill').textContent = report.contentType);
    if (globalThis.NeoI18n?.writeMessage) NeoI18n.writeMessage(document.getElementById('verdict-description'), locale => localizedReportSummary(report,locale));
    else document.getElementById('verdict-description').textContent = report.verdictSummary;

    document.getElementById('xai-factors-container').innerHTML = report.xaiFactors.map(f => {
        const color = f.score >= 65 ? 'bg-rose-600' : (f.score >= 36 ? 'bg-amber-500' : 'bg-emerald-600');
        return `<div class="space-y-1"><div class="flex items-center justify-between text-xs"><span class="text-slate-600 dark:text-zinc-300 font-medium">${resultSystemMarkup(f.label, f.labelSystem!==false)}</span><span class="font-mono font-bold text-slate-800 dark:text-zinc-100">${f.score}%</span></div><div class="w-full h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden"><div class="${color} h-full rounded-full transition-all duration-700" style="width: ${f.score}%"></div></div></div>`;
    }).join('');

    const d = report.distribution;
    document.getElementById('dist-ai-label').textContent = `${d.ai}%`;
    document.getElementById('dist-mixed-label').textContent = `${d.mixed}%`;
    document.getElementById('dist-human-label').textContent = `${d.human}%`;
    document.getElementById('dist-ai-bar').style.width = `${d.ai}%`;
    document.getElementById('dist-mixed-bar').style.width = `${d.mixed}%`;
    document.getElementById('dist-human-bar').style.width = `${d.human}%`;

    const fmt = report.formatting;
    (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(document.getElementById('sterility-badge'), `Стерильность: ${fmt.sterilityScore}%`) : document.getElementById('sterility-badge').textContent = `Стерильность: ${fmt.sterilityScore}%`);
    document.getElementById('formatting-summary-box').innerHTML = `<strong><!--neo-i18n-->Вывод:<!--/neo-i18n--></strong> <!--neo-i18n-->${escapeHtml(fmt.summary)}<!--/neo-i18n-->`;
    document.getElementById('formatting-metrics-list').innerHTML = fmt.metrics.map(m => {
        const stCls = m.available === false ? 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700' : m.status === 'ai' ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30' : m.status === 'mixed' ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30' : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30';
        const stText = m.available === false ? 'Не измерено' : m.status === 'ai' ? 'ИИ' : (m.status === 'mixed' ? 'Смеш.' : 'Норма');
        return `<div class="p-3 rounded-xl bg-slate-50/80 dark:bg-obsidian-panel border border-[#E2E8F0] dark:border-obsidian-border space-y-1"><div class="flex items-start justify-between gap-1.5"><span class="text-[11px] font-semibold text-slate-600 dark:text-zinc-300"><!--neo-i18n-->${escapeHtml(m.label)}<!--/neo-i18n--></span><span class="text-[10px] font-bold px-1.5 py-0.5 rounded border shrink-0 ${stCls}"><!--neo-i18n-->${stText}<!--/neo-i18n--></span></div><div class="text-xs font-mono font-bold text-slate-900 dark:text-zinc-50 break-words"><!--neo-i18n-->${escapeHtml(m.value)}<!--/neo-i18n--></div><p class="text-[11px] text-slate-500 dark:text-zinc-400 leading-snug"><!--neo-i18n-->${escapeHtml(m.detail)}<!--/neo-i18n--></p></div>`;
    }).join('');

    const cf = report.commentForensics;
    (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(document.getElementById('markers-count-pill'), `Маркеров: ${report.lexicalMarkers.length}`) : document.getElementById('markers-count-pill').textContent = `Маркеров: ${report.lexicalMarkers.length}`);
    document.getElementById('forensics-3part-container').innerHTML = `
        <div class="p-3 rounded-xl bg-slate-50/80 dark:bg-obsidian-panel border border-[#E2E8F0] dark:border-obsidian-border"><div class="text-[11px] font-bold text-slate-800 dark:text-zinc-100 mb-1"><!--neo-i18n-->Анализ комментариев<!--/neo-i18n--></div><p class="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed"><!--neo-i18n-->${escapeHtml(cf.placement)}<!--/neo-i18n--></p></div>
        <div class="p-3 rounded-xl bg-slate-50/80 dark:bg-obsidian-panel border border-[#E2E8F0] dark:border-obsidian-border"><div class="text-[11px] font-bold text-slate-800 dark:text-zinc-100 mb-1.5"><!--neo-i18n-->Предлоги и речевые связки<!--/neo-i18n--></div><div class="flex flex-wrap gap-1.5">${(cf.prepositions || []).map(p => `<span class="text-[11px] font-mono px-2 py-0.5 rounded-md bg-white dark:bg-obsidian-card border border-[#E2E8F0] dark:border-obsidian-border text-slate-700 dark:text-zinc-200">${resultSystemMarkup(p, cf.prepositionsSystem===true)}</span>`).join('')}</div></div>
        <div class="p-3 rounded-xl bg-slate-50/80 dark:bg-obsidian-panel border border-[#E2E8F0] dark:border-obsidian-border"><div class="text-[11px] font-bold text-slate-800 dark:text-zinc-100 mb-1.5"><!--neo-i18n-->Паттерны кода / Заметки автора<!--/neo-i18n--></div><div class="flex flex-wrap gap-1.5">${(cf.verbsAndPatterns || []).map(v => `<span class="text-[11px] font-mono px-2 py-0.5 rounded-md bg-white dark:bg-obsidian-card border border-[#E2E8F0] dark:border-obsidian-border text-slate-700 dark:text-zinc-200">${resultSystemMarkup(v, cf.patternsSystem===true)}</span>`).join('')}</div></div>
    `;

    document.getElementById('lexical-tags-container').innerHTML = report.lexicalMarkers.length
        ? report.lexicalMarkers.map(m => `<span ${m.categorySystem!==false ? 'data-neo-i18n-title=""' : ''} title="${escapeHtml(m.category)}" class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-mono font-semibold ${m.kind === 'ai' ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30' : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'}">${resultSystemMarkup(m.text, m.localSystem===true)}</span>`).join('')
        : `<span class="text-xs text-slate-400"><!--neo-i18n-->Явных шаблонных маркеров не выделено.<!--/neo-i18n--></span>`;

    renderDefenseQuestions(report.defenseQuestions);

    const isCodeMode = (report.contentType || '').includes('код');
    document.getElementById('reverse-qa-container').innerHTML = report.reverseQA.map((qa, idx) => `
        <div class="rounded-xl border border-[#E2E8F0] dark:border-obsidian-border overflow-hidden grid grid-cols-1 lg:grid-cols-12">
            <div class="lg:col-span-5 p-4 bg-indigo-50/40 dark:bg-indigo-500/5 border-b lg:border-b-0 lg:border-r border-[#E2E8F0] dark:border-obsidian-border space-y-1.5">
                <div class="flex items-center justify-between"><span class="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300"><!--neo-i18n-->Пример задания #<!--/neo-i18n-->${idx + 1}</span></div>
                <p class="text-xs sm:text-sm font-medium text-slate-800 dark:text-zinc-100 leading-relaxed">«${resultSystemMarkup(qa.prompt, qa.localSystem===true)}»</p>
            </div>
            <div class="lg:col-span-7 p-4 bg-white dark:bg-obsidian-card space-y-1.5">
                <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500"><!--neo-i18n-->Фрагмент из документа:<!--/neo-i18n--></span>
                <div class="p-3 rounded-lg bg-slate-50 dark:bg-obsidian-bg border border-[#E2E8F0] dark:border-obsidian-border text-xs text-slate-700 dark:text-zinc-300 ${isCodeMode ? 'font-mono whitespace-pre-wrap overflow-x-auto' : 'leading-relaxed'}">${escapeHtml(qa.excerpt)}</div>
            </div>
        </div>
    `).join('');

    renderHighlightedSegments();
    lucide.createIcons();
}

function renderDefenseQuestions(questions) {
    document.getElementById('author-defense-container').innerHTML = (questions || []).map((q, idx) => `
        <div class="p-4 rounded-xl bg-slate-50/80 dark:bg-obsidian-panel border border-[#E2E8F0] dark:border-obsidian-border space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-500/30"><!--neo-i18n-->Вопрос #<!--/neo-i18n-->${idx + 1}: ${resultSystemMarkup(q.target, q.localSystem===true)}</span>
                <button data-on-click="toggle-spoiler" data-index="${idx}" class="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"><i data-lucide="eye" class="w-3.5 h-3.5"></i><!--neo-i18n--> Показать ориентир для проверки<!--/neo-i18n--></button>
            </div>
            <div class="p-2.5 rounded-lg bg-slate-900 dark:bg-obsidian-bg text-emerald-300 font-mono text-xs overflow-x-auto border border-zinc-800">${escapeHtml(q.snippet)}</div>
            <p class="text-xs sm:text-sm font-semibold text-slate-900 dark:text-zinc-100 leading-relaxed">${resultSystemMarkup(q.question,q.localSystem===true)}</p>
            <div id="defense-spoiler-${idx}" class="hidden p-3 rounded-xl bg-indigo-50/80 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 text-xs text-indigo-950 dark:text-indigo-200 leading-relaxed"><strong><!--neo-i18n-->Ориентир для проверки:<!--/neo-i18n--></strong> ${resultSystemMarkup(q.expectedAnswer,q.localSystem===true)}</div>
            <div class="flex flex-col sm:flex-row gap-2">
                <input id="defense-input-${idx}" type="text" placeholder="Введите ответ автора для проверки понимания..." data-neo-i18n-placeholder="" class="flex-1 px-3.5 py-2 rounded-xl border border-[#E2E8F0] dark:border-obsidian-border bg-white dark:bg-obsidian-bg text-xs text-slate-800 dark:text-zinc-100 outline-none focus:border-indigo-500">
                <button data-on-click="check-author-answer" data-index="${idx}" class="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shrink-0 transition"><!--neo-i18n-->Показать рекомендации<!--/neo-i18n--></button>
            </div>
            <div id="defense-feedback-${idx}" class="hidden"></div>
        </div>
    `).join('');
    lucide.createIcons();
}

function filterSegments(filter) {
    state.segmentFilter = filter;
    document.querySelectorAll('.seg-filter-btn').forEach(btn => {
        const isSelected = btn.getAttribute('data-filter') === filter;
        btn.classList.toggle('ring-2', isSelected);
        btn.classList.toggle('ring-indigo-500', isSelected);
        btn.classList.toggle('ring-offset-1', isSelected);
    });
    renderHighlightedSegments();
}

function toggleSegmentDetail(idx) {
    const el = document.getElementById(`seg-detail-${idx}`);
    if (el) el.classList.toggle('hidden');
}

// A location is display-only and must be supported by one exact source match.
function locateSegmentLines(source, segmentText) {
    if (typeof source !== 'string' || typeof segmentText !== 'string') return null;
    const normalized = source.replace(/\r\n|\r/g, '\n');
    const fragment = segmentText.replace(/\r\n|\r/g, '\n');
    if (!fragment.trim()) return null;
    const offset = normalized.indexOf(fragment);
    if (offset < 0 || normalized.indexOf(fragment, offset + 1) >= 0) return null;
    const start = normalized.slice(0, offset).split('\n').length;
    return fragment.split('\n').map((_, i) => start + i);
}

function renderHighlightedSegments() {
    if (!state.lastReport) return;
    const isCodeMode = (state.lastReport.contentType || '').includes('код');
    const filtered = state.lastReport.segments.map((seg, originalIndex) => ({seg, originalIndex})).filter(({seg}) => state.segmentFilter === 'all' || seg.status === state.segmentFilter);
    const container = document.getElementById('highlighted-segments-container');
    if (!filtered.length) {
        container.innerHTML = `<div class="p-6 text-center text-xs text-slate-400 dark:text-zinc-500"><!--neo-i18n-->Нет фрагментов для выбранного фильтра.<!--/neo-i18n--></div>`;
        return;
    }
    container.innerHTML = filtered.map(({seg, originalIndex}, i) => {
        const segLines = seg.text.split(/\r\n|\r|\n/);
        const locations = isCodeMode ? locateSegmentLines(state.lastAnalyzedText, seg.text) : null;
        const locationLabel = isCodeMode
            ? (locations ? `Строки ${locations[0]}–${locations[locations.length - 1]}` : 'Диапазон строк не подтверждён')
            : `Блок #${originalIndex + 1}`;
        let boxCls = 'bg-emerald-50/75 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 border-l-emerald-600';
        let pillCls = 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300';
        let label = 'Мало признаков ИИ';
        if (seg.status === 'ai') {
            boxCls = 'bg-rose-50/80 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 border-l-rose-600';
            pillCls = 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300';
            label = 'Выраженные признаки ИИ';
        } else if (seg.status === 'mixed') {
            boxCls = 'bg-amber-50/80 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 border-l-amber-500';
            pillCls = 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300';
            label = 'Смешанный стиль';
        }
        const numberedContent = isCodeMode
            ? segLines.map((ln, lIdx) => `<div class="flex gap-3">${locations ? `<span class="select-none text-slate-400 dark:text-zinc-500 w-7 text-right shrink-0">${locations[lIdx]}</span>` : ''}<span class="flex-1 whitespace-pre-wrap break-words">${escapeHtml(ln) || ' '}</span></div>`).join('')
            : `<div class="whitespace-pre-line">${escapeHtml(seg.text)}</div>`;
        return `<div data-on-click="toggle-segment-detail" data-index="${i}" title="Причина: ${escapeHtml(seg.reason)}" class="cursor-pointer p-4 rounded-xl border border-l-4 ${boxCls} space-y-2 transition hover:shadow-xs"><div class="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-black/5 dark:border-white/5"><div class="flex items-center gap-2"><span class="text-[11px] font-mono text-slate-500 dark:text-zinc-400"><!--neo-i18n-->${locationLabel}<!--/neo-i18n--></span><span class="text-[11px] font-bold px-2 py-0.5 rounded-md ${pillCls}"><!--neo-i18n-->${label}<!--/neo-i18n--> • ${seg.score}%</span></div><span class="text-xs text-slate-600 dark:text-zinc-300">${resultReasonMarkup(seg)}</span></div><div class="text-xs sm:text-[13px] text-slate-900 dark:text-zinc-100 leading-relaxed ${isCodeMode ? 'font-mono overflow-x-auto' : ''}">${numberedContent}</div><div id="seg-detail-${i}" class="hidden pt-2 border-t border-black/5 dark:border-white/5 text-[11px] text-slate-600 dark:text-zinc-400"><strong><!--neo-i18n-->Детальный разбор оценки:<!--/neo-i18n--></strong> <!--neo-i18n-->Оценка признаков ИИ — <!--/neo-i18n--><strong>${seg.score}%</strong> (${resultSystemMarkup(label)}). <!--neo-i18n-->Технические основания: <!--/neo-i18n-->${resultReasonMarkup(seg)}.</div></div>`;
    }).join('');
    if(globalThis.NeoI18n?.writeAttrMessage && container.querySelectorAll) {
        container.querySelectorAll('[data-on-click="toggle-segment-detail"]').forEach((el,i) =>
            NeoI18n.writeAttrMessage(el,'title', locale=>NeoI18n.format('Причина: {0}',[resultReasonText(filtered[i].seg,locale)],locale)));
    }
}
