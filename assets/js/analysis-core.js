function classifyScore(score) {
    if (score >= 65) return 'ai';
    if (score >= 36) return 'mixed';
    return 'human';
}

function detectContentType(text) {
    const count = pattern => text.match(pattern)?.length ?? 0;
    const cpp = count(/#include[ \t]*[<"]|\busing\s+namespace\s+\w+\s*;|\bstd::|\b(?:cin\s*>>|cout\s*<<|int\s+main\s*\(|vector\s*<)|(?<!\.)\b(?:scanf|printf)\s*\(|\blong[ \t]+long[ \t]+\w+[ \t]*[=;,]/g);
    const py = count(/^[ \t]*(?:async[ \t]+)?def[ \t]+\w+[ \t]*\(/gm)
        + count(/^[ \t]*(?:from[ \t]+[\w.]+[ \t]+)?import[ \t]+(?:[\w.]+(?:[ \t]+as[ \t]+\w+)?(?:[ \t]*,[ \t]*[\w.]+(?:[ \t]+as[ \t]+\w+)?)*|\*|\()[ \t]*(?:#.*)?$/gm)
        + count(/^[ \t]*(?:(?:if|elif|for|while|with|except|class)[ \t]+[^\n]+|else|try|finally):[ \t]*(?:#.*)?$/gm)
        + count(/^[ \t]*(?:print[ \t]*\(|\w+[ \t]*=[ \t]*(?:input|range|int|float)[ \t]*\()/gm);
    const pas = count(/^[ \t]*program[ \t]+\w+[ \t]*;|^[ \t]*end\.[ \t]*$|\b(?:writeln|readln)[ \t]*\(/gim);
    const js = count(/\bfunction[ \t]*(?:\w+[ \t]*)?\(|\b(?:const|let|var)[ \t]+[\w$]+[ \t]*=|=>|\b(?:console\.\w+|Array\.isArray|document\.\w+)[ \t]*\(/g);
    const html = count(/<\/?(?:div|span|html|head|body|section|script|style|button|p|h[1-6]|main|article|header|footer|nav|aside|ul|ol|li|table|thead|tbody|tfoot|tr|th|td|form|label|input|select|option|textarea|fieldset|legend|img|figure|figcaption|a|br|hr)(?:[ \t\r\n][^<>]*|\/?)>/gi) + count(/<!doctype[ \t]+html[ \t]*>/gi);
    const java = count(/\b(?:public|private|protected)[ \t]+class[ \t]+\w+|\bstatic[ \t]+void[ \t]+\w+[ \t]*\(|\bSystem\.out\.|\bnew[ \t]+Scanner[ \t]*\(/g);

    const maxHits = Math.max(cpp, py, pas, js, html, java);
    if (!maxHits) return { isCode: false, lang: 'Текст', ext: 'txt' };
    if (cpp === maxHits) return { isCode: true, lang: 'C++', ext: 'cpp' };
    if (py === maxHits) return { isCode: true, lang: 'Python', ext: 'py' };
    if (pas === maxHits) return { isCode: true, lang: 'Pascal', ext: 'pas' };
    if (js === maxHits) return { isCode: true, lang: 'JavaScript', ext: 'js' };
    if (html === maxHits) return { isCode: true, lang: 'HTML', ext: 'html' };
    return { isCode: true, lang: 'Java', ext: 'java' };
}

function inspectOperatorSpacing(codeText) {
    // A static markup document has no code operators in its text or attributes.
    if (detectContentType(codeText).lang === 'HTML' && !/<(?:script|style)(?:\s|>)/i.test(codeText)) {
        return { wellSpacedOps: 0, slitkiCount: 0, slitkiExamples: [], cleanSpacingRatio: 100 };
    }
    // Preserve quoted strings and line comments while masking C-style block
    // comments. Keep line breaks intact; this is a formatting scan, not a parser.
    const executableText = codeText.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\/[^\r\n]*|#[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)/g,
        token => token.startsWith('/*') ? token.replace(/[^\r\n]/g, ' ') : token);
    const rawLines = executableText.split(/\r\n|\r|\n/);
    let wellSpacedOps = 0;
    const slitki = [];

    for (const rawLine of rawLines) {
        const t = rawLine.trim();
        if (!t || t.startsWith('#') || t.startsWith('//') || t.startsWith('/*') || t.startsWith('*')) continue;

        let clean = t.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, '').replace(/#.*$/, '');
        clean = clean
            .replace(/\b(vector|set|map|unordered_map|unordered_set|pair|queue|stack|priority_queue|deque|List|Dict|Tuple|Optional|Set|Array|Promise)\s*<[^>]+>/g, '$1_TPL')
            .replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*[^>]*>/g, 'HTML_TAG');

        const cleanNoKwargs = clean.replace(/([,(]\s*)([a-zA-Z_]\w*)=([a-zA-Z0-9_"'\[\(\{])/g, (full, pre, k, val) => {
            if (pre.startsWith('(') || pre.includes(' ')) return `${pre}${k} __KW__ ${val}`;
            return full;
        });

        const spaced = cleanNoKwargs.match(/\s(===|!==|==|!=|>=|<=|>>|<<|\+=|-=|\*=|\/=|%=|&&|\|\||=>|->|:=|=|<|>|\+|\-|\*|\/|%)\s/g) || [];
        wellSpacedOps += spaced.length;

        // Look ahead to the right operand instead of consuming it. Adjacent
        // elementary operators can share an operand without losing an observation.
        const opMatches = cleanNoKwargs.matchAll(/[a-zA-Z0-9_)\]](\s*)(===|!==|==|!=|>=|<=|>>|<<|\+=|-=|\*=|\/=|%=|&&|\|\||:=|=|<|>|\+|\-|\*|\/|%)(\s*)(?=([a-zA-Z0-9_(\[!]))/g);
        for (const m of opMatches) {
            if (!m[1] || !m[3]) {
                // Keep the existing conservative treatment of compact minus
                // while correcting coverage of other elementary operators.
                const excerpt = m[0] + m[4];
                if (!/[a-zA-Z0-9_]-[a-zA-Z0-9_]/.test(excerpt.replace(/\b\d+-[a-zA-Z_]/g, ''))) slitki.push(excerpt.trim());
            }
        }

        (clean.match(/\b(if|for|while|switch|catch)\(|\)\{|\}else\{/g) || []).forEach(x => slitki.push(x));
        (clean.match(/[a-zA-Z0-9_\)],[a-zA-Z0-9_\(]/g) || []).forEach(x => slitki.push(x));
    }

    const total = wellSpacedOps + slitki.length;
    const cleanSpacingRatio = total > 0 ? Math.round((wellSpacedOps / total) * 100) : 100;
    return { wellSpacedOps, slitkiCount: slitki.length, slitkiExamples: Array.from(new Set(slitki)).slice(0, 6), cleanSpacingRatio };
}

const INFORMATICS_HUMAN_CONSTRUCTS = [
    /#include\s*<bits\/stdc\+\+\.h>/, /#include\s*<iostream>/, /using\s+namespace\s+std\s*;/,
    /ios_base::sync_with_stdio/, /cin\.tie\s*\(/, /cin\s*>>/, /cout\s*<</,
    /\b(scanf|printf|freopen)\s*\(/, /map\s*\(\s*int\s*,\s*input\s*\(\s*\)\.split/,
    /sys\.stdin\.readline/, /\b(readln|writeln|longint)\b/i, /\bint\s+main\s*\(/
];
const INFORMATICS_SHORT_VARS_REGEX = /\b(n|m|k|t|q|a|b|c|d|x|y|z|i|j|l|r|mid|ans|res|cnt|cur|tmp|dp|adj|used|vis|mx|mn|inf|mod|mas|kvo|sum)\b/g;
const AI_TUTORIAL_COMMENTS_REGEX = /^\s*(#|\/\/)\s*(Инициализируем|Проверяем|Проходим|Возвращаем|Вычисляем|Обновляем|Считываем|Создаем|Добавляем|Находим|Сортируем|Выводим)\b/i;
const AI_PREPOSITIONS = [
    'в современном мире', 'для того чтобы', 'в случае если', 'с целью', 'в качестве',
    'на основе', 'в зависимости от', 'при помощи', 'с помощью', 'в рамках',
    'несмотря на то что', 'таким образом', 'в заключение', 'следовательно',
    'более того', 'кроме того', 'во-первых', 'во-вторых', 'подводя итог',
    'важно отметить', 'стоит подчеркнуть', 'ключевую роль', 'ключевой аспект',
    'представляет собой', 'можно с уверенностью сказать', 'существенно снизить'
];
const HUMAN_SHORT_NOTES_REGEX = /\/\/\s*(fix|test|todo|hack|костыль|поправить|потом|тут|вручную|проверить)|#\s*(fix|test|todo|костыль|поправить|тут|вручную|проверить)/i;

function detectInformaticsHumanSignals(codeText) {
    const constructsFound = [];
    for (const rx of INFORMATICS_HUMAN_CONSTRUCTS) {
        const m = codeText.match(rx);
        if (m) constructsFound.push(m[0].trim());
    }
    const stripped = codeText.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/gm, '').replace(/#.*$/gm, '');
    const shortVars = Array.from(new Set(stripped.match(INFORMATICS_SHORT_VARS_REGEX) || []));
    return { constructsFound, shortVars, isStrongCompetitive: constructsFound.length >= 2 || (constructsFound.length >= 1 && shortVars.length >= 4) || shortVars.length >= 6 };
}

// A paragraph break contains two actual line endings. A single CRLF is one
// line ending, not two; horizontal whitespace on a blank line is allowed.
function splitEssayParagraphs(text) {
    return text.split(/(?:\r\n|\r(?!\n)|\n)[^\S\r\n]*(?:\r\n|\r(?!\n)|\n)/).map(p => p.trim()).filter(Boolean);
}

// Keep sentence boundaries and lengths consistent across prose reports.
// Decimal points within numbers are not boundaries. Count only terminated
// sentences for rhythm; retain unfinished tails when displaying excerpts.
function essaySentenceSpans(text, includeTail = false) {
    const spans = [];
    let cursor = 0;
    for (const match of text.matchAll(/[.!?…]+(?:[»”"'’)\]]+)?(?=\s|$)/g)) {
        const end = match.index + match[0].length;
        spans.push(text.slice(cursor, end));
        cursor = end;
    }
    if (includeTail && text.slice(cursor).trim()) spans.push(text.slice(cursor));
    return spans;
}

function essaySentenceLengths(text) {
    return essaySentenceSpans(text)
        .map(s => s.trim().split(/\s+/).length)
        .filter(n => n > 2);
}

function buildSmartSegments(text, isCode) {
    const rawBlocks = isCode ? text.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean) : splitEssayParagraphs(text);
    if (!isCode) {
        const segs = [];
        for (const block of rawBlocks) {
            // Slice contiguous ranges instead of reconstructing the original
            // essay from regex matches: never drop quotes or invent spaces.
            const sentences = essaySentenceSpans(block, true);
            if (sentences.length > 4) {
                for (let i = 0; i < sentences.length; i += 2) {
                    const chunk = sentences.slice(i, i + 2).join('').trim();
                    if (chunk) segs.push(chunk);
                }
            } else segs.push(block);
        }
        return segs.length ? segs : [text.trim()];
    }
    if (rawBlocks.length >= 2) {
        const merged = [];
        for (const blk of rawBlocks) {
            const lineCount = blk.split(/\n/).length;
            const startsNewDef = /^(\/\*\*|#|\/\/|def\s|class\s|function\s|int\s+main|void\s+|const\s+\w+\s*=\s*\(|export\s)/.test(blk);
            if (merged.length > 0 && lineCount <= 2 && !startsNewDef && !blk.startsWith('return') && !blk.startsWith('cout') && !blk.startsWith('print')) {
                merged[merged.length - 1] += '\n\n' + blk;
            } else merged.push(blk);
        }
        return merged;
    }
    const lines = text.split(/\r\n|\r|\n/);
    const chunks = [];
    let current = [];
    for (const line of lines) {
        if (current.length >= 6 && /^\s*(def\s|class\s|function\s|int\s+main|\/\/|#|\/\*\*)/.test(line)) {
            chunks.push(current.join('\n').trim());
            current = [line];
        } else current.push(line);
    }
    if (current.length) chunks.push(current.join('\n').trim());
    return chunks.filter(Boolean);
}

function scoreCodeSegment(segText) {
    const lower = segText.toLowerCase();
    const ops = inspectOperatorSpacing(segText);
    const inf = detectInformaticsHumanSignals(segText);
    const lines = segText.split(/\r\n|\r|\n/);
    const reasonsAi = [], reasonsHuman = [];
    let delta = 0, evidence = 0;

    if (inf.constructsFound.length > 0) {
        delta -= Math.min(38, 18 + inf.constructsFound.length * 8);
        evidence += 0.55;
        reasonsHuman.push(`олимпиадные конструкции (${inf.constructsFound.slice(0, 3).join(', ')})`);
    }
    if (inf.shortVars.length >= 3) {
        delta -= Math.min(30, 12 + inf.shortVars.length * 3);
        evidence += 0.45;
        reasonsHuman.push(`короткие математические переменные (${inf.shortVars.slice(0, 5).join(', ')})`);
    }
    if (ops.slitkiCount >= 2) {
        delta -= Math.min(42, 18 + ops.slitkiCount * 5);
        evidence += 0.55;
        reasonsHuman.push(`компактные «слитки» операторов (${ops.slitkiExamples.slice(0, 3).join(', ')})`);
    } else if (ops.slitkiCount === 1) {
        delta -= 14; evidence += 0.35;
        reasonsHuman.push(`слиток без пробелов (${ops.slitkiExamples[0]})`);
    } else if (ops.wellSpacedOps >= 2 && inf.constructsFound.length === 0 && inf.shortVars.length < 3) {
        delta += 26; evidence += 0.4;
        reasonsAi.push(`100% стерильные пробелы вокруг операторов (${ops.wellSpacedOps}/${ops.wellSpacedOps})`);
    }

    const verboseAcademicIds = Array.from(new Set(
        (segText.match(/\b([a-z]{4,}_[a-z]{3,}_[a-z]{2,}|[a-z]{4,}_[a-z]{4,}|[a-z]{4,}[A-Z][a-z]{4,}[A-Z][a-z]+)\b/g) || [])
            .filter(id => !/^(ios_base|sync_with_stdio|unordered_map|unordered_set|priority_queue)$/i.test(id))
    ));
    const hasTypeHints = /:\s*(List|Dict|Optional|Tuple|Set|int|float|str|bool|object)\b|->\s*(Dict|List|Optional|Tuple|int|float|str|bool|None)/.test(segText);
    const hasDocstring = /\/\*\*[\s\S]*?\*\/|"""[\s\S]*?"""/.test(segText);

    if (verboseAcademicIds.length >= 2) {
        delta += Math.min(32, 16 + verboseAcademicIds.length * 4); evidence += 0.45;
        reasonsAi.push(`длинный академический нейминг (${verboseAcademicIds.slice(0, 3).join(', ')})`);
    }
    if (hasTypeHints) { delta += 22; evidence += 0.4; reasonsAi.push('строгие аннотации типов (Type Hints)'); }
    if (hasDocstring) { delta += 22; evidence += 0.4; reasonsAi.push('оформленный Docstring / JSDoc'); }

    const tutorialComments = lines.filter(l => AI_TUTORIAL_COMMENTS_REGEX.test(l));
    const shortHumanNotes = lines.filter(l => HUMAN_SHORT_NOTES_REGEX.test(l));
    const prepHits = AI_PREPOSITIONS.filter(p => lower.includes(p));

    if (tutorialComments.length > 0) {
        delta += Math.min(30, 16 + tutorialComments.length * 7); evidence += 0.45;
        reasonsAi.push(`учебные комментарии к очевидным шагам (${tutorialComments.length} шт.)`);
    }
    if (prepHits.length > 0) { delta += 16; evidence += 0.3; reasonsAi.push(`канцелярские связки («${prepHits[0]}»)`); }
    if (shortHumanNotes.length > 0) { delta -= 24; evidence += 0.4; reasonsHuman.push(`рабочая заметка программиста («${shortHumanNotes[0].trim()}»)`); }

    const localScore = Math.max(4, Math.min(97, Math.round(50 + delta)));
    const strength = Math.min(1, evidence);
    const reason = localScore >= 65
        ? (reasonsAi.join('; ') || 'Недостаточно конкретных локальных признаков')
        : localScore <= 35
            ? (reasonsHuman.join('; ') || 'живой информатический стиль без шаблонов ИИ')
            : ([...reasonsAi.slice(0, 1), ...reasonsHuman.slice(0, 1)].join(' + ') || 'Недостаточно конкретных локальных признаков');
    const reasonParts = localScore >= 65 ? reasonsAi : localScore <= 35 ? reasonsHuman : [...reasonsAi.slice(0, 1), ...reasonsHuman.slice(0, 1)];
    return { localScore, strength, reason, reasonParts: reasonParts.length ? reasonParts : [reason], reasonSeparator: localScore >= 65 || localScore <= 35 ? '; ' : ' + ' };
}

function inspectHumanTextErrors(text) {
    const signals = [];
    let penalty = 0;
    const raw = String(text || '');

    // Убираем URL, домены и стандартные сокращения, чтобы не было ложных срабатываний
    const cleaned = raw
        .replace(/https?:\/\/\S+|\S+\.(?:ru|com|net|org|io|kz|py|cpp|js|html|txt|pdf|docx)(?=$|[^a-zA-Z0-9])/gi, ' ')
        .replace(/(?:^|[^а-яёА-ЯЁ])(?:т\.д|т\.е|т\.п|и\.о|к\.т\.н|д\.т\.н|н\.э|в\.в)\./gi, ' ');

    // 1. Нет пробела после знака препинания (например: использовать.Людям, надо.Начнем)
    const missingSpaces = cleaned.match(/[а-яА-ЯёЁ]{2,}[.!?,;:][А-ЯЁа-яё]{2,}/g) || [];
    if (missingSpaces.length > 0) {
        penalty += Math.min(40, 22 + (missingSpaces.length - 1) * 12);
        signals.push(`нет пробела после знака препинания (${missingSpaces.slice(0, 3).join(', ')})`);
    }

    // 2. Начало текста или абзаца со строчной буквы
    const paras = splitEssayParagraphs(raw).filter(p => p.length > 12);
    const lowerStarts = paras.filter(p => /^[а-яё]/.test(p));
    if (lowerStarts.length > 0) {
        penalty += Math.min(24, 14 + (lowerStarts.length - 1) * 8);
        signals.push(`начало абзаца со строчной буквы (${lowerStarts.length} шт.)`);
    }

    // 3. Типичная человеческая ошибка -тся/-ться после глаголов, требующих инфинитива
    const tsyaRegex = /(?:^|[^а-яёА-ЯЁ])((?:надо|нужно|можно|нельзя|перестать|начать|должны|должен|должна|хочу|хочет|хотят|будем|будут|может|могут|стоит)\s+(?:[а-яёА-ЯЁ-]+\s+){0,3}[а-яёА-ЯЁ]{3,}(?:и|а|я|у|ы|о)тся)(?=$|[^а-яёА-ЯЁ])/gi;
    const tsyaMatches = [];
    let tm;
    while ((tm = tsyaRegex.exec(raw)) !== null) tsyaMatches.push(tm[1]);
    if (tsyaMatches.length > 0) {
        penalty += Math.min(32, 18 + (tsyaMatches.length - 1) * 8);
        signals.push(`ошибка -тся/-ться («${tsyaMatches[0]}»)`);
    }

    // 4. Пропуск обязательных запятых перед союзами (без ложных срабатываний на «для того чтобы»)
    const commaRegex = /(?:^|[^а-яёА-ЯЁ])([а-яёА-ЯЁ]{3,}\s+(?:а\s+также|а\s+так\s+же|ведь|потому\s+что|раньше\s+чем|больше\s+чем|меньше\s+чем|лучше\s+чем|хуже\s+чем)|(?:понимают|понимает|знают|знает|думают|думает|говорят|говорит|видят|видит|считают|считает|с\s+того)\s+что)(?=$|[^а-яёА-ЯЁ])/gi;
    const commaMatches = [];
    let cm;
    while ((cm = commaRegex.exec(raw)) !== null) commaMatches.push(cm[1]);
    if (commaMatches.length >= 2) {
        penalty += Math.min(30, 14 + commaMatches.length * 4);
        signals.push(`пропуск обязательных запятых (${commaMatches.length} шт.)`);
    } else if (commaMatches.length === 1) {
        penalty += 10;
        signals.push(`пропуск запятой («${commaMatches[0]}»)`);
    }

    // 5. Раздельное/школьное написание союзов и наречий («что бы», «а так же», «по уважительнее»)
    const splitRegex = /(?:^|[^а-яёА-ЯЁ])(что\s+бы\s+(?:я|ты|он|она|мы|вы|они|люди|дети|все|никто|не)|(?:а|и)\s+так\s+же(?!\s+как)|по\s+(?:уважительнее|быстрее|лучше|больше|меньше|чаще|аккуратнее|бережнее|внимательнее|ответственнее|скорее|проще))(?=$|[^а-яёА-ЯЁ])/gi;
    const splitMatches = [];
    let sm;
    while ((sm = splitRegex.exec(raw)) !== null) splitMatches.push(sm[1]);
    if (splitMatches.length > 0) {
        penalty += Math.min(26, 14 + (splitMatches.length - 1) * 6);
        signals.push(`живое раздельное написание («${splitMatches[0]}»)`);
    }

    return { penalty: Math.min(75, penalty), signals, count: signals.length };
}

function scoreTextSegment(segText) {
    const lower = segText.toLowerCase();
    const reasonsAi = [], reasonsHuman = [];
    let delta = 0, evidence = 0;

    const humanErr = inspectHumanTextErrors(segText);
    if (humanErr.penalty > 0) {
        delta -= humanErr.penalty;
        evidence += Math.min(0.95, 0.35 + humanErr.count * 0.2);
        reasonsHuman.push(...humanErr.signals.slice(0, 3));
    }

    const prepHits = AI_PREPOSITIONS.filter(p => lower.includes(p));
    if (prepHits.length >= 2) {
        delta += Math.min(46, 20 + prepHits.length * 10); evidence += 0.6;
        reasonsAi.push(`клише и предлоги ИИ («${prepHits.slice(0, 3).join('», «')}»)`);
    } else if (prepHits.length === 1) {
        delta += 24; evidence += 0.4; reasonsAi.push(`конструкция ИИ «${prepHits[0]}»`);
    }

    if (/\u2014/.test(segText) && /«[^»]+»/.test(segText)) {
        delta += 8; evidence += 0.15;
        reasonsAi.push('сочетание кавычек «ёлочек» и длинного тире — (+8%)');
    }
    if (/[!?]{2,}|\)\)/.test(segText)) { delta -= 28; evidence += 0.45; reasonsHuman.push('эмоциональная пунктуация (!! / )))'); }
    if (/  +/.test(segText.trim()) || /\s-\s/.test(segText)) { delta -= 18; evidence += 0.35; reasonsHuman.push('неровная ручная пунктуация'); }

    const sentences = essaySentenceLengths(segText);
    if (sentences.length >= 4 && humanErr.count === 0) {
        const mean = sentences.reduce((a, b) => a + b, 0) / sentences.length;
        const std = Math.sqrt(sentences.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / sentences.length);
        const cv = mean > 0 ? std / mean : 0;
        if (cv < 0.30) { delta += 16; evidence += 0.25; reasonsAi.push('ровный монотонный ритм предложений'); }
        else if (cv > 0.50) { delta -= 18; evidence += 0.25; reasonsHuman.push('естественная вариативность длины предложений'); }
    }

    let localScore = Math.max(4, Math.min(97, Math.round(50 + delta)));
    if (humanErr.count >= 2 && prepHits.length === 0) {
        localScore = Math.min(localScore, 14);
    }
    const strength = Math.min(1, evidence);
    const reason = localScore >= 65
        ? (reasonsAi.join('; ') || 'Недостаточно конкретных локальных признаков')
        : localScore <= 35
            ? (reasonsHuman.join('; ') || 'Недостаточно конкретных локальных признаков')
            : ([...reasonsAi.slice(0, 1), ...reasonsHuman.slice(0, 1)].join(' + ') || 'Недостаточно конкретных локальных признаков');
    const reasonParts = localScore >= 65 ? reasonsAi : localScore <= 35 ? reasonsHuman : [...reasonsAi.slice(0, 1), ...reasonsHuman.slice(0, 1)];
    return { localScore, strength, reason, reasonParts: reasonParts.length ? reasonParts : [reason], reasonSeparator: localScore >= 65 || localScore <= 35 ? '; ' : ' + ' };
}

function analyzeLocally(rawText) {
    const info = detectContentType(rawText);
    const isCode = info.isCode;
    const lines = rawText.split(/\r\n|\r|\n/);
    const lowerAll = rawText.toLowerCase();
    const ops = isCode ? inspectOperatorSpacing(rawText) : { wellSpacedOps: 0, slitkiCount: 0, slitkiExamples: [], cleanSpacingRatio: 100 };
    const inf = isCode ? detectInformaticsHumanSignals(rawText) : { constructsFound: [], shortVars: [], isStrongCompetitive: false };

    const inlineDoubleSpaces = lines.reduce((acc, l) => acc + ((l.trim().match(/ {2,}/g) || []).length), 0);
    const hasTabs = /\t/.test(rawText);
    const spaceIndented = lines.filter(l => /^ {2,}/.test(l));
    const uniformIndents = spaceIndented.filter(l => { const n = l.match(/^ +/)[0].length; return n % 4 === 0 || n % 2 === 0; }).length;
    const indentRatio = spaceIndented.length > 0 ? Math.round((uniformIndents / spaceIndented.length) * 100) : 100;

    const foundPreps = AI_PREPOSITIONS.filter(p => lowerAll.includes(p));
    const tutorialComments = isCode ? lines.filter(l => AI_TUTORIAL_COMMENTS_REGEX.test(l)) : [];
    const shortHumanNotes = isCode ? lines.filter(l => HUMAN_SHORT_NOTES_REGEX.test(l)) : [];
    const docstringCount = (rawText.match(/\/\*\*[\s\S]*?\*\/|"""[\s\S]*?"""/g) || []).length;
    const commentLines = lines.filter(l => /^\s*(#|\/\/)/.test(l));
    const hasEmDash = /\u2014/.test(rawText);
    const hasGuillemets = /«[^»]+»/.test(rawText);

    const allSentences = isCode ? (rawText.match(/[^.!?]+[.!?]+/g) || []).map(s => s.trim().split(/\s+/).length).filter(n => n > 2) : essaySentenceLengths(rawText);
    let burstinessCV = 0.35;
    if (allSentences.length >= 3) {
        const mean = allSentences.reduce((a, b) => a + b, 0) / allSentences.length;
        const std = Math.sqrt(allSentences.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / allSentences.length);
        burstinessCV = mean > 0 ? std / mean : 0.35;
    }

    let docPrior = 50;
    if (isCode) {
        if (inf.isStrongCompetitive) docPrior -= 34;
        else if (inf.constructsFound.length > 0 || inf.shortVars.length >= 3) docPrior -= 18;
        if (ops.slitkiCount >= 3) docPrior -= 24;
        else if (ops.slitkiCount === 0 && ops.wellSpacedOps >= 4 && !inf.isStrongCompetitive) docPrior += 26;
        if (docstringCount > 0) docPrior += 16;
        if (tutorialComments.length >= 2) docPrior += 18;
        if (/:\s*(List|Dict|Optional|Tuple|int|float|str)\b/.test(rawText)) docPrior += 18;
        if (shortHumanNotes.length > 0) docPrior -= 16;
    } else {
        const humanErr = inspectHumanTextErrors(rawText);
        docPrior += Math.min(40, foundPreps.length * 10);
        if (hasEmDash && hasGuillemets) docPrior += 8;
        if (allSentences.length >= 5 && humanErr.count === 0) {
            if (burstinessCV < 0.32) docPrior += 14;
            else if (burstinessCV > 0.50) docPrior -= 16;
        }
        if (inlineDoubleSpaces > 0) docPrior -= 14;
        if (/[!?]{2,}/.test(rawText)) docPrior -= 22;
        if (humanErr.penalty > 0) docPrior -= humanErr.penalty;
    }
    docPrior = Math.max(5, Math.min(96, Math.round(docPrior)));

    const rawSegs = buildSmartSegments(rawText, isCode);
    const segments = rawSegs.map(segText => {
        const evalRes = isCode ? scoreCodeSegment(segText) : scoreTextSegment(segText);
        const localWeight = evalRes.strength >= 0.45 ? 0.86 : (evalRes.strength >= 0.25 ? 0.70 : 0.45);
        const blended = Math.max(4, Math.min(97, Math.round(evalRes.localScore * localWeight + docPrior * (1 - localWeight))));
        return { text: segText, score: blended, status: classifyScore(blended), reason: evalRes.reason, reasonParts: evalRes.reasonParts, reasonSeparator: evalRes.reasonSeparator };
    });

    const { aiProbability, distribution } = computeWeightedStats(segments);

    const textHumanErr = isCode ? { penalty: 0, signals: [], count: 0 } : inspectHumanTextErrors(rawText);
    const factorSpacing = isCode
        ? (ops.slitkiCount === 0 && !inf.isStrongCompetitive ? 94 : Math.max(8, ops.cleanSpacingRatio - ops.slitkiCount * 6 - (inf.isStrongCompetitive ? 20 : 0)))
        : (textHumanErr.count > 0 ? Math.max(6, 22 - textHumanErr.count * 4) : (inlineDoubleSpaces === 0 && hasEmDash && hasGuillemets ? 86 : (inlineDoubleSpaces > 0 ? 22 : 58)));
    const factorNaming = isCode
        ? Math.max(6, Math.min(96, 52 + (/:\s*(List|Dict|Optional|Tuple|int|float|str)\b/.test(rawText) ? 26 : 0) + (docstringCount * 14) - (inf.shortVars.length * 6) - (inf.constructsFound.length * 8)))
        : Math.max(6, Math.min(96, 42 + foundPreps.length * 12 - textHumanErr.penalty));
    const factorComments = isCode
        ? Math.max(6, Math.min(96, 48 + (tutorialComments.length * 16) + (docstringCount * 16) + (foundPreps.length * 12) - (shortHumanNotes.length * 22) - (commentLines.length === 0 && inf.isStrongCompetitive ? 28 : 0)))
        : Math.max(6, Math.min(96, 45 + foundPreps.length * 11 - textHumanErr.penalty));
    const factorStructure = isCode
        ? Math.max(8, Math.min(96, Math.round(indentRatio * 0.65 + (ops.slitkiCount === 0 ? 25 : 0) - (inf.isStrongCompetitive ? 32 : 0) - (hasTabs ? 18 : 0))))
        : (textHumanErr.count > 0 ? Math.max(8, 24 - textHumanErr.count * 3) : (allSentences.length >= 5 && burstinessCV < 0.32 ? 91 : (burstinessCV > 0.50 ? 22 : 52)));

    const sterilityScore = Math.round((factorSpacing + factorStructure) / 2);

    const formattingMetrics = [
        { label: 'Отступы и табуляция', value: hasTabs ? 'Смешанные (Tab + пробелы)' : `${indentRatio}% ровных (2/4 пробела)`, status: !hasTabs && indentRatio >= 95 && !inf.isStrongCompetitive ? 'ai' : 'human', detail: hasTabs ? 'Смешивание табов и пробелов характерно для ручного набора.' : 'Равномерные отступы по стандарту форматирования.' },
        { label: isCode ? 'Пробелы вокруг операторов / «слитки»' : 'Двойные пробелы в тексте', value: isCode ? (ops.slitkiCount === 0 ? `0 слитков (${ops.wellSpacedOps} идеальных)` : `${ops.slitkiCount} слитков (${ops.slitkiExamples.slice(0, 2).join(', ')})`) : (inlineDoubleSpaces === 0 ? '0 двойных пробелов' : `${inlineDoubleSpaces} шт.`), status: isCode ? (ops.slitkiCount === 0 ? 'ai' : (ops.slitkiCount === 1 ? 'mixed' : 'human')) : (inlineDoubleSpaces === 0 ? 'ai' : 'human'), detail: isCode ? (ops.slitkiCount === 0 ? 'Все операторы окружены пробелами.' : 'Компактная запись без пробелов вокруг операторов — признак человека.') : 'Отсутствие случайных двойных пробелов.' },
        { label: 'Проверка типографики', value: isCode ? 'Отключено для кода (0 баллов)' : (hasEmDash && hasGuillemets ? 'Пара «» + — (+8% макс.)' : 'Нейтральная (<> "" ., игнорируются)'), status: 'human', detail: isCode ? 'Символы <> "" ., ; в коде и C++ шаблонах никогда не считаются типографикой ИИ.' : 'Обычные скобки и кавычки исключены; учитывается только пара «ёлочки» + длинное тире —.' },
        { label: isCode ? 'Информатические конструкции' : 'Ритм предложений (Burstiness)', value: isCode ? (inf.constructsFound.length ? `Найдено: ${inf.constructsFound.slice(0, 2).join(', ')}` : 'Академический стиль') : `Коэфф. CV: ${burstinessCV.toFixed(2)}`, status: isCode ? (inf.constructsFound.length > 0 ? 'human' : 'ai') : (burstinessCV < 0.32 ? 'ai' : (burstinessCV > 0.50 ? 'human' : 'mixed')), detail: isCode ? (inf.constructsFound.length > 0 ? 'Олимпиадные директивы и потоковый ввод/вывод указывают на человека.' : 'Отсутствуют характерные для олимпиадной информатики сокращения.') : 'Коэффициент < 0.32 указывает на монотонный ритм нейросети.' }
    ];

    // Report only observed formatting; preserve the historical scoring inputs above.
    const indents = lines.filter(line => line.trim()).map(line => (line.match(/^[ \t]+/) || [''])[0]).filter(Boolean);
    const tabsInIndent = indents.some(indent => indent.includes('\t'));
    const spacesInIndent = indents.some(indent => indent.includes(' '));
    const measurableIndents = indents.filter(indent => /^ {2,}$/.test(indent));
    const noMeasurement = (metric, detail) => Object.assign(metric, { available: false, value: 'Недостаточно данных', detail });
    if (!indents.length) noMeasurement(formattingMetrics[0], 'В материале нет строк с отступами.');
    else if (tabsInIndent && spacesInIndent) Object.assign(formattingMetrics[0], { value: 'Смешанные (Tab + пробелы)', detail: 'В отступах обнаружены пробелы и символы табуляции.' });
    else if (tabsInIndent) Object.assign(formattingMetrics[0], { value: 'Только табуляция', detail: 'Отступы содержат только символы табуляции.' });
    else if (!measurableIndents.length) Object.assign(formattingMetrics[0], { value: 'Только пробелы', detail: 'Отступы содержат только пробелы.' });
    else Object.assign(formattingMetrics[0], {
        value: `${Math.round(measurableIndents.filter(indent => indent.length % 2 === 0).length / measurableIndents.length * 100)}% ровных (2/4 пробела)`,
        detail: 'Доля строк с отступом из двух и более пробелов, кратным двум.'
    });
    const operatorsMeasured = ops.wellSpacedOps + ops.slitkiCount > 0;
    if (isCode) {
        if (!operatorsMeasured) noMeasurement(formattingMetrics[1], 'Операторы для измерения пробелов не найдены.');
        else formattingMetrics[1].detail = ops.slitkiCount ? 'Обнаружены операторы с компактным форматированием.' : 'Обнаруженные операторы оформлены с пробелами.';
    } else {
        formattingMetrics[1].detail = inlineDoubleSpaces ? 'Обнаружены серии из двух и более пробелов.' : 'Двойные пробелы не обнаружены.';
        if (allSentences.length < 3) noMeasurement(formattingMetrics[3], 'Для измерения ритма необходимы минимум три завершённых предложения длиной более двух слов.');
        else formattingMetrics[3].detail = 'Коэффициент отражает разброс длины предложений, а не авторство.';
    }

    const placementDesc = isCode
        ? `Найдено ${docstringCount} docstring, ${tutorialComments.length} учебных комментариев ИИ и ${shortHumanNotes.length} рабочих заметок программиста.`
        : `Абзацная структура: ${rawSegs.length} смысловых блоков с проверкой вводных связок.`;

    const lexicalMarkers = [];
    inf.constructsFound.slice(0, 4).forEach(c => lexicalMarkers.push({ text: c, kind: 'human', category: 'Информатика (Человек)' }));
    if (inf.shortVars.length >= 2) lexicalMarkers.push({ localSystem: true, text: `Переменные: ${inf.shortVars.slice(0, 5).join(', ')}`, kind: 'human', category: 'Математический нейминг' });
    ops.slitkiExamples.slice(0, 4).forEach(s => lexicalMarkers.push({ text: s, kind: 'human', category: 'Операторный слиток' }));
    shortHumanNotes.slice(0, 3).forEach(n => lexicalMarkers.push({ text: n.trim(), kind: 'human', category: 'Заметка автора' }));
    textHumanErr.signals.slice(0, 4).forEach(sig => lexicalMarkers.push({ localSystem: true, text: sig, kind: 'human', category: 'Живые ошибки автора' }));
    foundPreps.slice(0, 5).forEach(p => lexicalMarkers.push({ text: p, kind: 'ai', category: 'Предлог / союз ИИ' }));
    tutorialComments.slice(0, 3).forEach(tc => lexicalMarkers.push({ text: tc.trim(), kind: 'ai', category: 'Учебный комментарий ИИ' }));
    if (isCode && /:\s*(List|Dict|Optional|Tuple|int|float|str)\b/.test(rawText)) lexicalMarkers.push({ text: 'Type Hints (: int / List[...])', kind: 'ai', category: 'Аннотации типов ИИ' });
    if (isCode && ops.slitkiCount === 0 && ops.wellSpacedOps >= 3 && !inf.isStrongCompetitive) lexicalMarkers.push({ localSystem: true, text: `0 слитков (${ops.cleanSpacingRatio}% пробелы)`, kind: 'ai', category: 'Стерильное форматирование' });

    const observedParts = lexicalMarkers.filter(m => m.kind === 'ai').map(m => ({text:m.text, system:m.localSystem === true}));
    if (isCode && docstringCount) observedParts.push({text:`Docstring / JSDoc: ${docstringCount}`,system:true});
    if (isCode && ops.wellSpacedOps > 0) observedParts.push({text:`Операторы с пробелами: ${ops.wellSpacedOps}; без пробелов: ${ops.slitkiCount}`,system:true});
    if (!isCode && allSentences.length >= 5 && burstinessCV < 0.32) observedParts.push({text:`Ровный ритм (CV ${burstinessCV.toFixed(2)})`,system:true});
    const observed = observedParts.map(p=>p.text);
    const verdictTitle = aiProbability >= 65 ? 'Выраженные признаки ИИ' : aiProbability <= 35 ? 'Мало признаков ИИ' : 'Неоднозначные признаки';
    const verdictSummary = `Стилометрическая оценка: ${aiProbability}%. ${observed.length ? 'Обнаруженные признаки: ' + observed.join('; ') + '.' : 'Конкретные признаки ИИ в сводке не выявлены.'} Оценка не доказывает авторство.`;

    return {
        aiProbability, observedParts, contentType: isCode ? `Программный код (${info.lang})` : 'Текст', verdictTitle, verdictSummary, distribution,
        xaiFactors: [
            { label: 'Синтаксис и операторные «слитки»', score: factorSpacing },
            { label: 'Именование переменных и типизация', score: factorNaming },
            { label: 'Комментарии и речевые связки', score: factorComments },
            { label: 'Структура алгоритма / Ритм текста', score: factorStructure }
        ],
        formatting: {
            sterilityScore,
            summary: isCode ? `Язык: ${info.lang}. Пробелы вокруг операторов: ${operatorsMeasured ? `${ops.cleanSpacingRatio}% (${ops.slitkiCount} слитков)` : 'недостаточно данных'}. Типографика отключена (символы <> "" ., ; не штрафуются).` : `Двойных пробелов: ${inlineDoubleSpaces}. Коэффициент ритма (Burstiness CV): ${allSentences.length >= 3 ? burstinessCV.toFixed(2) : 'недостаточно данных'}. Символы <> "" ., игнорируются.`,
            metrics: formattingMetrics
        },
        commentForensics: {
            placement: placementDesc,
            prepositionsSystem: !foundPreps.length,
            patternsSystem: !tutorialComments.length && !shortHumanNotes.length && !inf.constructsFound.length,
            prepositions: foundPreps.length ? foundPreps.slice(0, 7) : ['Канцелярских предлогов ИИ не найдено'],
            verbsAndPatterns: tutorialComments.length ? tutorialComments.slice(0, 4).map(c => c.trim()) : (shortHumanNotes.length ? shortHumanNotes.map(n => n.trim()) : (inf.constructsFound.length ? inf.constructsFound.slice(0, 4) : ['Нейтральный технический стиль']))
        },
        lexicalMarkers,
        reverseQA: buildReverseQA(segments, isCode),
        defenseQuestions: generateDefenseQuestions(rawText, isCode, state.defenseRotation),
        segments
    };
}

function computeWeightedStats(segments) {
    if (!segments || !segments.length) return { aiProbability: 50, distribution: { ai: 0, mixed: 100, human: 0 } };
    let totalChars = 0, weightedScoreSum = 0, aiChars = 0, mixedChars = 0, humanChars = 0;
    for (const s of segments) {
        const len = Math.max(10, (s.text || '').length);
        const sc = Math.max(1, Math.min(99, Number(s.score) || 50));
        s.score = sc; s.status = classifyScore(sc);
        totalChars += len; weightedScoreSum += sc * len;
        if (s.status === 'ai') aiChars += len;
        else if (s.status === 'mixed') mixedChars += len;
        else humanChars += len;
    }
    const aiPct = Math.round((aiChars / totalChars) * 100);
    const humanPct = Math.round((humanChars / totalChars) * 100);
    let mixedPct = Math.max(0, 100 - aiPct - humanPct);
    const fixedAi = aiPct + humanPct + mixedPct !== 100 ? Math.max(0, 100 - humanPct - mixedPct) : aiPct;
    return { aiProbability: Math.max(1, Math.min(99, Math.round(weightedScoreSum / totalChars))), distribution: { ai: fixedAi, mixed: mixedPct, human: humanPct } };
}

function requireExternalScore(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)
        || typeof data.aiProbability !== 'number' || !Number.isFinite(data.aiProbability)
        || data.aiProbability < 0 || data.aiProbability > 100) {
        throw new Error('Некорректный отчёт');
    }
}
function externalNonemptyText(value) { return typeof value === 'string' && value.trim().length > 0; }

function reconcileExternalReport(llmData, originalText) {
    requireExternalScore(llmData);
    const local = analyzeLocally(originalText);
    const merged = { ...local };
    // Only supported report fields may replace local results. Preserve local
    // measurements and discard malformed optional rows rather than crashing.
    const providerSummary = externalNonemptyText(llmData.verdictSummary) ? llmData.verdictSummary : null;
    // A remote verdict is free-form, not a local composed message.
    delete merged.observedParts;
    if (Array.isArray(llmData.segments) && llmData.segments.length > 0) {
        merged.segments = llmData.segments.filter(s => s && typeof s.text === 'string' && s.text.trim()).map(s => {
            const sc = typeof s.score === 'number' && Number.isFinite(s.score) ? s.score : (s.status === 'ai' ? 86 : (s.status === 'human' ? 16 : 50));
            const reason = typeof s.reason === 'string' && s.reason.trim() ? s.reason : null;
            return { text: s.text, score: Math.max(1, Math.min(99, Math.round(sc))), status: classifyScore(sc), reason: reason || 'Оценка облачной модели', ...(reason ? {} : {reasonParts: ['Оценка облачной модели']}) };
        });
        if (!merged.segments.length) merged.segments = local.segments;
    } else {
        merged.segments = local.segments;
    }

    const stats = computeWeightedStats(merged.segments);
    const cloudScore = Math.max(1, Math.min(99, Math.round(llmData.aiProbability)));
    const localScore = local.aiProbability;

    // Гибридная страховка: 75% Облачный ИИ + 25% NeoScanAI Core
    const origInfo = detectContentType(originalText);
    const textErrCheck = origInfo.isCode ? { penalty: 0, signals: [], count: 0 } : inspectHumanTextErrors(originalText);
    const hasStrongHumanErrors = !origInfo.isCode && textErrCheck.count >= 2;

    const strongConflict = (localScore <= 22 && cloudScore >= 65) || (localScore >= 85 && cloudScore <= 35);
    const cloudWeight = strongConflict ? 0.55 : 0.75;
    let finalScore = Math.max(3, Math.min(98, Math.round(cloudScore * cloudWeight + localScore * (1 - cloudWeight))));

    // Жесткое вето: если в русском тексте 2+ явных человеческих ошибки (нет пробелов после точек, -тся/-ться, пропуски запятых),
    // не позволяем облачной модели ошибочно записать ученика в ИИ из-за банальной школьной темы
    if (hasStrongHumanErrors) {
        const humanCap = textErrCheck.count >= 3 ? 12 : 22;
        finalScore = Math.min(finalScore, humanCap);
        merged.segments = merged.segments.map(s => {
            const segCap = Math.min(s.score, humanCap + 6);
            return { ...s, score: segCap, status: classifyScore(segCap) };
        });
        merged.distribution = computeWeightedStats(merged.segments).distribution;
    } else {
        merged.distribution = stats.distribution;
    }

    merged.aiProbability = finalScore;
    merged.verdictTitle = finalScore >= 65
        ? 'Выраженные признаки ИИ'
        : (finalScore <= 35 ? 'Мало признаков ИИ' : 'Неоднозначные признаки');

    const hybridNote = hasStrongHumanErrors
        ? `[Вето по живым ошибкам автора: ${textErrCheck.signals.slice(0, 2).join('; ')} → ${finalScore}%]`
        : `[Гибрид: Облако ${cloudScore}% + Core v5 ${localScore}% → ${finalScore}%]`;
    const baseSummary = (providerSummary || local.verdictSummary || '').trim();
    // Keep provenance separate: system-generated labels are localized at display/export
    // time, while the provider's free-form wording is retained verbatim.
    merged.hybridSummary = {
        cloudScore, localScore, finalScore,
        humanErrorSignals: hasStrongHumanErrors ? textErrCheck.signals.slice(0, 2) : [],
        providerSummary,
        localObservedParts: local.observedParts
    };
    merged.verdictSummary = `${hybridNote} ${baseSummary}`;

    if (!Array.isArray(llmData.xaiFactors) || llmData.xaiFactors.length < 4) {
        merged.xaiFactors = local.xaiFactors;
    } else {
        merged.xaiFactors = llmData.xaiFactors.slice(0, 4).map((f, idx) => {
            const cVal = typeof f?.score === 'number' && f.score >= 0 && f.score <= 100 ? f.score : NaN;
            const lVal = local.xaiFactors[idx]?.score ?? finalScore;
            let blendedFactor = Number.isFinite(cVal)
                ? Math.max(3, Math.min(98, Math.round(cVal * 0.75 + lVal * 0.25)))
                : lVal;
            if (hasStrongHumanErrors) {
                blendedFactor = Math.min(blendedFactor, 18);
            }
            const externalLabel = externalNonemptyText(f?.label);
            return { label: externalLabel ? f.label : local.xaiFactors[idx]?.label || 'Фактор', labelSystem: !externalLabel, score: blendedFactor };
        });
    }

    // Formatting counts are directly measured against the full original input.
    merged.formatting = local.formatting;
    // These measurement fields are always derived locally.
    merged.commentForensics = local.commentForensics;
    const usableRows = (value, normalize) => Array.isArray(value) ? value.map(normalize).filter(Boolean) : [];
    const markers = usableRows(llmData.lexicalMarkers, m =>
        externalNonemptyText(m?.text) && externalNonemptyText(m.category) && ['ai','human'].includes(m.kind)
            ? { text:m.text, category:m.category, categorySystem:false, kind:m.kind } : null);
    const questions = usableRows(llmData.defenseQuestions, q =>
        externalNonemptyText(q?.target) && externalNonemptyText(q.snippet)
        && originalText.includes(q.snippet) && externalNonemptyText(q.question) && externalNonemptyText(q.expectedAnswer)
            ? { target:q.target, snippet:q.snippet, question:q.question, expectedAnswer:q.expectedAnswer,
                keywords:Array.isArray(q.keywords) ? q.keywords.filter(externalNonemptyText) : [] } : null);
    const reverse = usableRows(llmData.reverseQA, q =>
        externalNonemptyText(q?.prompt) && externalNonemptyText(q.excerpt) && originalText.includes(q.excerpt)
            ? { prompt:q.prompt, excerpt:q.excerpt } : null);
    if (markers.length) merged.lexicalMarkers = markers;
    if (questions.length) merged.defenseQuestions = questions;
    if (reverse.length) merged.reverseQA = reverse;
    return merged;
}

// Extract complete original Unicode words; do not normalize, transliterate or
// reinterpret numbers/identifiers as prose terms. Keep combining marks and
// internal hyphens/apostrophes, and count letters rather than UTF-16 units.
function extractProseTerms(text, minLetters = 7) {
    const tokens = text.match(/[\p{L}\p{M}\p{N}_]+(?:[-‐‑'’][\p{L}\p{M}\p{N}_]+)*/gu) || [];
    return tokens.filter(token =>
        /^\p{L}[\p{L}\p{M}]*(?:[-‐‑'’]\p{L}[\p{L}\p{M}]*)*$/u.test(token)
        && (token.match(/\p{L}/gu) || []).length >= minLetters
    );
}

function buildReverseQA(segments, isCode) {
    return segments.slice(0, 3).map(seg => {
        const excerpt = seg.text.length > 260 ? seg.text.slice(0, 260) + '…' : seg.text;
        let prompt = '';
        if (isCode) {
            const fnMatch = seg.text.match(/(?:def|function)\s+([a-zA-Z0-9_]+)/);
            if (fnMatch) prompt = `Напиши функцию ${fnMatch[1]} с аннотациями типов и подробными комментариями для решения задачи.`;
            else if (/while\s*\(|for\s*\(|for\s+\w+\s+in/.test(seg.text)) prompt = 'Реализуй основной вычислительный цикл алгоритма с обновлением промежуточных переменных.';
            else prompt = 'Напиши шаблон ввода-вывода и инициализации структур данных для решения олимпиадной задачи.';
        } else {
            const keywords = extractProseTerms(seg.text, 6).slice(0, 4);
            prompt = keywords.length
                ? `Напиши структурированный абзац в академическом стиле, раскрыв тему: ${keywords.join(', ')}.`
                : 'Сформулируй основную мысль этого фрагмента.';
        }
        return { prompt, excerpt, localSystem: true };
    });
}

function generateDefenseQuestions(rawText, isCode, rotation = 0) {
    const lines = rawText.split(/\r\n|\r|\n/);
    const pool = [];
    if (isCode) {
        const rules = [
            { regex: /long\s+long\s+mid\s*=\s*l\s*\+\s*\(\s*r\s*-\s*l\s*\)\s*\/\s*2|mid\s*=\s*\(\s*l\s*\+\s*r\s*\)\s*\/\s*2/, make: (m, line, num) => ({ target: `Вычисление середины (mid) — строка ${num}`, snippet: line.trim(), question: `Сравните формулы «l + (r - l) / 2» и «(l + r) / 2» на примере строки ${num}. Когда вычисления могут переполниться?`, expectedAnswer: `Объясните риск переполнения суммы l + r. Альтернативная формула помогает, если разность и итог представимы в используемом типе.`, keywords: ['переполнен', 'overflow', 'сумма', 'больш', 'границ', 'числ', 'тип'] }) },
            { regex: /ios_base::sync_with_stdio\s*\(\s*false\s*\)/, make: (m, line, num) => ({ target: `Ускорение ввода-вывода — строка ${num}`, snippet: line.trim(), question: `Что делает «ios_base::sync_with_stdio(false)» на строке ${num} и какую функцию вывода после этого нельзя смешивать с cout?`, expectedAnswer: `Отключает синхронизацию потоков C++ (cin/cout) с потоками C (scanf/printf) для ускорения чтения больших входных данных.`, keywords: ['синхрониз', 'ускор', 'быстр', 'printf', 'scanf', 'поток', 'ввод'] }) },
            { regex: /\bwhile\s*\(\s*([^)]+)\s*\)/, make: (m, line, num) => ({ target: `Цикл while (${m[1].trim()}) — строка ${num}`, snippet: line.trim(), question: `Объясните условие цикла «while (${m[1].trim()})» на строке ${num}. При каких условиях он завершится?`, expectedAnswer: `Назовите условие выхода и изменения переменных в теле цикла. Если условие остаётся истинным и нет другого выхода, завершение не гарантировано.`, keywords: ['границ', 'уменьш', 'очеред', 'итерац', 'услови', 'выход', 'сдвиг'] }) },
            { regex: /\b(?:def|function)\s+([a-zA-Z0-9_]+)\s*\(([^)]*)\)/, make: (m, line, num) => ({ target: `Функция ${m[1]}() — строка ${num}`, snippet: line.trim(), question: `Объясните логику функции «${m[1]}» (строка ${num}): её назначение, сложность и подходящий граничный случай.`, expectedAnswer: `Автор должен обосновать сложность по телу функции и разобрать применимый граничный случай.`, keywords: ['сложност', 'o(n', 'пуст', 'вернет', 'возвращает', 'массив', 'граф', 'цикл'] }) },
            { regex: /map\s*\(\s*int\s*,\s*input\s*\(\s*\)\.split\s*\(\s*\)\s*\)/, make: (m, line, num) => ({ target: `Чтение данных map(int, input().split()) — строка ${num}`, snippet: line.trim(), question: `Что создаёт «map(int, input().split())» на строке ${num}? Что произойдёт при обработке токена, который нельзя преобразовать в целое число?`, expectedAnswer: `В Python 3 map создаёт итератор; преобразование недопустимого целого токена при итерации вызывает ValueError.`, keywords: ['valueerror', 'ошибк', 'распаков', 'меньше', 'количеств', 'элемент'] }) },
            { regex: /deque\s*\(\s*\[([^\]]+)\]\s*\)/, make: (m, line, num) => ({ target: `Очередь deque([${m[1]}]) — строка ${num}`, snippet: line.trim(), question: `Что позволяет структура «deque» на строке ${num}? Сравните удаление с начала deque и list.`, expectedAnswer: `deque поддерживает операции с обоих концов за O(1); list.pop(0) требует сдвига элементов за O(n). Укажите операции, реально используемые в работе.`, keywords: ['o(1)', 'o(n)', 'сдвиг', 'быстр', 'начал', 'очеред', 'сложност'] }) },
            { regex: /\bfor\s*\(\s*int\s+(\w+)\s*=\s*0\s*;\s*\1\s*<\s*([^;]+);/, make: (m, line, num) => ({ target: `Цикл for по ${m[2].trim()} — строка ${num}`, snippet: line.trim(), question: `На строке ${num} цикл использует «< ${m[2].trim()}». Как изменятся итерации при замене «<» на «<=»?`, expectedAnswer: `При единичном шаге и достижимой границе возможна дополнительная итерация. Последствия зависят от тела цикла.`, keywords: ['выход', 'границ', 'индекс', 'ошибк', 'предел', 'память', 'массив'] }) }
        ];
        // For documents with potentially multi-line opaque regions, prefer
        // general comprehension prompts to unsupported syntax claims.
        const uncertainSyntax = /\/\*|<!--|"""|'''|`|\bR"/.test(rawText);
        lines.forEach((line, idx) => {
            // Conservative question grounding: do not infer executable constructs
            // from comments or string literals. Ambiguous lines use generic guidance.
            const boundary = line.search(/["'`#]|\/\/|\/\*/);
            const codePrefix = uncertainSyntax ? '' : (boundary === -1 ? line : line.slice(0, boundary));
            for (const r of rules) {
                const match = codePrefix.match(r.regex);
                if (match && pool.length < 8) {
                    const item = {...r.make(match, line, idx + 1), localSystem: true};
                    if (!pool.some(p => p.target === item.target)) pool.push(item);
                }
            }
        });
    }
    if (isCode && pool.length < 3) {
        lines.forEach((line, idx) => {
            const snippet = line.trim();
            if (pool.length >= 3 || !snippet || /^[{};]+$/.test(snippet) || pool.some(q => q.snippet === snippet)) return;
            pool.push({localSystem: true, target: `Фрагмент кода — строка ${idx + 1}`, snippet,
                question: `Объясните назначение строки ${idx + 1} в контексте работы.`,
                expectedAnswer: 'Автор должен объяснить роль строки и связать её с выполняемой задачей.',
                keywords: ['назначен', 'строк', 'задач']});
        });
    }
    if (!isCode && pool.length < 3) {
        const paras = splitEssayParagraphs(rawText);
        paras.slice(0, 4).forEach((p, idx) => {
            const terms = extractProseTerms(p);
            const sourceTerm = terms[1] || terms[0];
            const termOffset = sourceTerm ? p.indexOf(sourceTerm) : 0;
            const snippetStart = Math.max(0, Math.min(termOffset, termOffset + (sourceTerm?.length || 0) - 130));
            const snippetEnd = Math.min(p.length, Math.max(snippetStart + 130, termOffset + (sourceTerm?.length || 0)));
            const snippet = (snippetStart ? '…' : '') + p.slice(snippetStart, snippetEnd) + (snippetEnd < p.length ? '…' : '');
            const paragraph = idx + 1;
            if (sourceTerm) {
                pool.push({
                    localSystem: true,
                    target: `Термин «${sourceTerm}» — абзац ${paragraph}`,
                    snippet,
                    question: `Объясните своими словами, что означает «${sourceTerm}» в абзаце ${paragraph}, и приведите 1 пример.`,
                    expectedAnswer: 'Автор должен своими словами раскрыть смысл термина и привести конкретный пример.',
                    keywords: [Array.from(sourceTerm.toLowerCase()).slice(0, 5).join(''), 'пример', 'означает', 'потому', 'практик', 'работает']
                });
            } else {
                pool.push({
                    localSystem: true,
                    target: `Тезис — абзац ${paragraph}`,
                    snippet,
                    question: `Объясните своими словами основной тезис абзаца ${paragraph} и приведите 1 пример.`,
                    expectedAnswer: 'Автор должен своими словами изложить главную мысль абзаца и привести конкретный пример.',
                    keywords: ['главн', 'мысль', 'тезис', 'пример']
                });
            }
        });
    }
    if (rotation > 0 && pool.length > 3) {
        const shift = rotation % pool.length;
        return pool.slice(shift).concat(pool.slice(0, shift)).slice(0, 4);
    }
    return pool.slice(0, 4);
}
