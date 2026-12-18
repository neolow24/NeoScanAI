const OCR_VISION_PROMPT = [
    'Ты — точный транскрибатор изображений (рукописные тетради, конспекты, скриншоты и фото кода).',
    'Извлеки весь текст или программный код с изображения максимально дословно.',
    'КРИТИЧЕСКИ ВАЖНЫЕ ПРАВИЛА:',
    '1. КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНО исправлять орфографические, грамматические и пунктуационные ошибки, опечатки, ошибки -тся/-ться, слитное/раздельное написание, пропущенные запятые, отсутствие пробелов после точек/запятых и строчные буквы в начале предложений или абзацев. Переписывай ошибки автора БУКВА В БУКВУ.',
    '2. Для программного кода сохраняй исходные отступы, имена переменных и отсутствие пробелов вокруг операторов («слитки» вроде for(int i=0;i<n;i++), cin>>n;) без автоформатирования.',
    '3. Верни ТОЛЬКО распознанный текст или код без вводных фраз, пояснений и markdown-оберток (```).'
].join('\n');

function formatOcrError(err) {
    if (typeof err === 'string' && err.trim()) return err.trim();
    if (err && typeof err.message === 'string' && err.message.trim()) return err.message.trim();
    return 'Сбой распознавания изображения';
}

function compressImageToDataUrl(file, maxSide = 1280, quality = 0.82) {
    return new Promise((resolve, reject) => {
        const objectUrl = URL.createObjectURL(file);
        const img = new Image();

        img.onload = () => {
            try {
                let { width, height } = img;
                if (width > maxSide || height > maxSide) {
                    const scale = maxSide / Math.max(width, height);
                    width = Math.max(1, Math.round(width * scale));
                    height = Math.max(1, Math.round(height * scale));
                }

                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                if (!ctx) throw new Error('Canvas 2D контекст недоступен');

                // Белый фон для прозрачных PNG-скриншотов перед экспортом в JPEG
                ctx.fillStyle = '#FFFFFF';
                ctx.fillRect(0, 0, width, height);
                ctx.drawImage(img, 0, 0, width, height);

                const dataUrl = canvas.toDataURL('image/jpeg', quality);
                URL.revokeObjectURL(objectUrl);
                resolve(dataUrl);
            } catch (e) {
                URL.revokeObjectURL(objectUrl);
                reject(e);
            }
        };

        img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            // Фолбэк на FileReader, если браузер не декодировал формат через Image
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Не удалось прочитать файл изображения'));
            reader.readAsDataURL(file);
        };

        img.src = objectUrl;
    });
}

async function processImageOCR(file, name) {
    const snapshot = captureSession();
    if (!isSessionCurrent(snapshot)) return;
    const card = document.getElementById('ocr-progress-card');
    const thumb = document.getElementById('ocr-thumb');
    const statusLbl = document.getElementById('ocr-status-label');
    const pctLbl = document.getElementById('ocr-percent-label');
    const bar = document.getElementById('ocr-bar');

    card.classList.remove('hidden');
    if (thumb.dataset.prevObjectUrl) {
        URL.revokeObjectURL(thumb.dataset.prevObjectUrl);
    }
    const previewUrl = URL.createObjectURL(file);
    thumb.src = previewUrl;
    thumb.dataset.prevObjectUrl = previewUrl;

    statusLbl.textContent = 'Сжатие и подготовка изображения...';
    pctLbl.textContent = '10%';
    bar.style.width = '10%';

    try {
        // Подтягиваем сессию и профиль, если они еще не загружены
        if (sb && currentUser && (!currentProfile || typeof currentProfile.credits !== 'number')) {
            await loadUserProfile();
            if (!isSessionCurrent(snapshot)) return;
        }

        let extracted = '';
        let usedVisionEngine = '';

        // 1. Режим «Свой API-ключ» (0 кредитов платформы)
        if (state.config.mode === 'custom' && state.config.apiKey && state.config.endpoint) {
            try {
                statusLbl.textContent = `Распознавание через Vision API (${state.config.model || 'custom'})...`;
                pctLbl.textContent = '45%';
                bar.style.width = '45%';
                extracted = await extractTextWithVisionAPI(file, snapshot);
                if (!isSessionCurrent(snapshot)) return;
                if (extracted) usedVisionEngine = 'Vision API';
            } catch (vErr) {
                if (!isSessionCurrent(snapshot)) return;
                console.warn('Custom Vision API недоступен:', vErr);
                showToast(`Свой Vision API недоступен (${formatOcrError(vErr)}). Пробуем резерв.`, 'warning');
            }
        }

        // 2. Cloud Vision включается только при явно выбранном Cloud Auto.
        const userCredits = typeof currentProfile?.credits === 'number' ? currentProfile.credits : 0;
        const shouldUseCloudVision = !extracted && (
            Boolean(cloudModes[state.config.mode])
        );

        if (shouldUseCloudVision) {
            if (!sb || !currentUser) {
                showToast('Облачное распознавание рукописи (Vision OCR) стоит 1 кредит. Войдите в аккаунт — пока пробуем локальный Tesseract.js.', 'warning');
            } else if (userCredits < 1) {
                showToast('Недостаточно кредитов для Cloud Vision OCR (нужно 1 кред.). Используем локальный Tesseract.js.', 'warning');
            } else {
                try {
                    statusLbl.textContent = 'Распознавание рукописи и текста (Cloud Vision • -1 кред.)...';
                    pctLbl.textContent = '45%';
                    bar.style.width = '45%';
                    extracted = await extractTextWithCloudVision(file, snapshot);
                    if (!isSessionCurrent(snapshot)) return;
                    if (extracted) usedVisionEngine = 'Cloud Vision (-1 кред.)';
                } catch (cErr) {
                    if (!isSessionCurrent(snapshot)) return;
                    console.warn('Cloud Vision OCR error:', cErr);
                    showToast(`Cloud Vision недоступен (${formatOcrError(cErr)}). Пробуем локальный Tesseract.js.`, 'warning');
                }
            }
        }

        // 3. Фолбэк на локальный Tesseract.js (для печатного текста и скриншотов)
        if (!extracted) {
            if (!window.Tesseract) {
                throw new Error('Библиотека локального OCR (Tesseract.js) не загружена.');
            }
            statusLbl.textContent = 'Локальный OCR (загрузка Tesseract rus+eng)...';
            pctLbl.textContent = '20%';
            bar.style.width = '20%';

            // Сжатый JPEG защищает Safari/WebKit от переполнения памяти WASM на фото с телефона
            const tesseractInput = await compressImageToDataUrl(file, 1600, 0.9).catch(() => file);
            if (!isSessionCurrent(snapshot)) return;
            const res = await window.Tesseract.recognize(tesseractInput, 'rus+eng', {
                workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
                corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
                logger: m => {
                    if (!isSessionCurrent(snapshot)) return;
                    if (m.status === 'recognizing text') {
                        const pct = Math.max(20, Math.round((m.progress || 0) * 100));
                        statusLbl.textContent = 'Локальный OCR (Tesseract rus+eng)...';
                        pctLbl.textContent = `${pct}%`;
                        bar.style.width = `${pct}%`;
                    }
                }
            });
            if (!isSessionCurrent(snapshot)) return;
            extracted = (res?.data?.text || '').trim();
            if (extracted) usedVisionEngine = 'Tesseract.js';
        }

        if (!extracted || extracted.length < 5) {
            throw new Error('Не удалось распознать читаемый текст на изображении.');
        }

        pctLbl.textContent = '100%';
        bar.style.width = '100%';
        statusLbl.textContent = `Готово (${usedVisionEngine})! Перенос в редактор...`;

        const now = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
        const newItem = {
            id: 'ocr_' + Date.now(),
            name: `[OCR] ${name}`,
            ext: 'ocr',
            size: formatBytes(file.size),
            time: now,
            lastScore: null,
            content: extracted
        };
        if (sb && currentUser) {
            state.library.unshift(newItem);
            state.library = state.library.slice(0, 25);
            state.currentDocId = newItem.id;
        } else {
            state.currentDocId = null;
        }
        state.currentDocName = newItem.name;
        document.getElementById('source-input').value = extracted;
        document.getElementById('current-doc-name').textContent = newItem.name;
        if (sb && currentUser) persistLibrary();
        renderLibrary();

        setTimeout(() => {
            if (!isSessionCurrent(snapshot)) return;
            switchInputTab('editor');
            handleEditorInput();
            runAnalysis();
        }, 350);
        showToast(`Распознано через ${usedVisionEngine}! Запускаем экспертизу.`, 'success');
    } catch (err) {
        if (!isSessionCurrent(snapshot)) return;
        const errMsg = formatOcrError(err);
        statusLbl.textContent = 'Ошибка OCR: ' + errMsg;
        pctLbl.textContent = '0%';
        bar.style.width = '0%';
        showToast('Ошибка OCR: ' + errMsg, 'warning');
    }
}

async function extractTextWithCloudVision(file, snapshot = captureSession()) {
    if (!sb) throw new Error('Supabase не подключен');
    const { data: { session } } = await sb.auth.getSession();
    if (!isSessionCurrent(snapshot) || session?.user?.id !== snapshot.uid) throw new Error('Сессия изменилась');
    if (!session?.access_token) throw new Error('Войдите в аккаунт для Cloud Vision OCR');

    const imageBase64 = await compressImageToDataUrl(file, 1280, 0.82);
    if (!isSessionCurrent(snapshot)) throw new Error("Сессия изменилась");
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);

    try {
        const resp = await fetch(SMOOTH_SERVICE_URL, {
            method: 'POST',
            signal: controller.signal,
            headers: {
                'Content-Type': 'application/json',
                'apikey': SUPABASE_PUBLISHABLE_KEY,
                'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({
                action: 'ocr',
                provider: 'gemini',
                imageBase64
            })
        });

        const rawText = await resp.text();
        if (!isSessionCurrent(snapshot)) throw new Error("Сессия изменилась");
        let data = null;
        try { data = JSON.parse(rawText); } catch (_) {}

        if (!resp.ok) {
            throw new Error(data?.error || `HTTP ${resp.status}${rawText ? ': ' + rawText.slice(0, 100) : ''}`);
        }

        if (typeof data?._neoscan?.credits === 'number') {
            if (!currentProfile) currentProfile = { user_id: currentUser.id };
            currentProfile.credits = data._neoscan.credits;
            updateCreditsUI();
        } else {
            await loadUserProfile();
        }

        return String(data?.extractedText || '').replace(/^```[\w]*\n?|\n?```$/g, '').trim();
    } catch (err) {
        if (err?.name === 'AbortError') throw new Error('Таймаут Cloud Vision (45 сек)');
        throw err;
    } finally {
        clearTimeout(timeoutId);
    }
}

async function extractTextWithVisionAPI(file, snapshot = captureSession()) {
    const imageBase64 = await compressImageToDataUrl(file, 1280, 0.82);
    if (!isSessionCurrent(snapshot)) throw new Error("Сессия изменилась");
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);

    try {
        const resp = await fetch(state.config.endpoint.trim(), {
            method: 'POST',
            signal: controller.signal,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${state.config.apiKey.trim()}`
            },
            body: JSON.stringify({
                model: state.config.model.trim() || 'gpt-4o-mini',
                temperature: 0,
                max_tokens: 2048,
                messages: [{
                    role: 'user',
                    content: [
                        { type: 'text', text: OCR_VISION_PROMPT },
                        { type: 'image_url', image_url: { url: imageBase64 } }
                    ]
                }]
            })
        });

        if (!resp.ok) {
            const errBody = await resp.text().catch(() => '');
            throw new Error(`HTTP ${resp.status}${errBody ? ': ' + errBody.slice(0, 90) : ''}`);
        }

        const data = await resp.json();
        return String(data?.choices?.[0]?.message?.content || '')
            .replace(/^```[\w]*\n?|\n?```$/g, '')
            .trim();
    } catch (err) {
        if (err?.name === 'AbortError') throw new Error('Таймаут Vision API (45 сек)');
        throw err;
    } finally {
        clearTimeout(timeoutId);
    }
}
