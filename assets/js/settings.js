function openSettingsModal() {
    document.querySelectorAll('input[name="ai-mode"]').forEach(r => { r.checked = r.value === state.config.mode; });
    document.getElementById('cfg-provider').value = state.config.provider;
    document.getElementById('cfg-model').value = state.config.model;
    document.getElementById('cfg-endpoint').value = state.config.endpoint;
    document.getElementById('cfg-apikey').value = state.config.apiKey;
    document.getElementById('cfg-mask-pii').checked = state.config.maskPii;
    document.getElementById('test-conn-status').textContent = '';
    onAiModeRadioChange();
    document.getElementById('settings-modal').classList.remove('hidden');
    lucide.createIcons();
}

function closeSettingsModal() {
    document.getElementById('settings-modal').classList.add('hidden');
}

function onAiModeRadioChange() {
    const selected = document.querySelector('input[name="ai-mode"]:checked')?.value || 'local';
    document.getElementById('custom-api-fields').classList.toggle('hidden', selected !== 'custom');
}

function applyProviderPreset() {
    const p = document.getElementById('cfg-provider').value;
    if (PROVIDER_PRESETS[p] && p !== 'custom') {
        document.getElementById('cfg-endpoint').value = PROVIDER_PRESETS[p].endpoint;
        document.getElementById('cfg-model').value = PROVIDER_PRESETS[p].model;
    }
}

function toggleKeyVisibility() {
    const el = document.getElementById('cfg-apikey');
    el.type = el.type === 'password' ? 'text' : 'password';
}

async function testCustomApiConnection() {
    const snap=workspaceSnapshot();if(!workspaceSnapshotCurrent(snap))return;
    const endpoint = document.getElementById('cfg-endpoint').value.trim();
    const model = document.getElementById('cfg-model').value.trim();
    const apiKey = document.getElementById('cfg-apikey').value.trim();
    const statusEl = document.getElementById('test-conn-status');
    if (!endpoint || !apiKey) { (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(statusEl, 'Укажите Endpoint URL и API-ключ.') : statusEl.textContent = 'Укажите Endpoint URL и API-ключ.'); statusEl.className = 'text-xs text-rose-600'; return; }
    (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(statusEl, 'Проверка...') : statusEl.textContent = 'Проверка...'); statusEl.className = 'text-xs text-slate-500';
    try {
        const resp = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` }, body: JSON.stringify({ model: model || 'gpt-4o-mini', max_tokens: 10, messages: [{ role: 'user', content: 'Say OK' }] }) });
        if(!workspaceSnapshotCurrent(snap))return;
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(statusEl, '✅ Соединение установлено!') : statusEl.textContent = '✅ Соединение установлено!'); statusEl.className = 'text-xs font-semibold text-emerald-600';
    } catch (err) { if(!workspaceSnapshotCurrent(snap))return;(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(statusEl, `❌ Ошибка: ${err.message}`) : statusEl.textContent = `❌ Ошибка: ${err.message}`); statusEl.className = 'text-xs font-semibold text-rose-600'; }
}

function saveSettings() {
    if(accountSwitchPending)return;
    const previousConfig={...state.config};
    state.config.mode = document.querySelector('input[name="ai-mode"]:checked')?.value || 'local';
    state.config.provider = document.getElementById('cfg-provider').value;
    state.config.model = document.getElementById('cfg-model').value.trim();
    state.config.endpoint = document.getElementById('cfg-endpoint').value.trim();
    state.config.apiKey = document.getElementById('cfg-apikey').value.trim();
    state.config.maskPii = document.getElementById('cfg-mask-pii').checked;

    try {
        localStorage.setItem('neoscan_mode', state.config.mode);
        localStorage.setItem('neoscan_provider', state.config.provider);
        localStorage.setItem('neoscan_model', state.config.model);
        localStorage.setItem('neoscan_endpoint', state.config.endpoint);
        localStorage.setItem('neoscan_mask_pii', String(state.config.maskPii));
    } catch (e) {}
    if(typeof cancelOcrPreview==='function'&&Object.keys(previousConfig).some(k=>previousConfig[k]!==state.config[k]))cancelOcrPreview();
    memoryAnalysisCache.clear();
    updateHeaderEngineBadge();
    closeSettingsModal();
    showToast('Настройки ИИ сохранены', 'success');
}
function updateHeaderEngineBadge() {
    const dot = document.getElementById('header-engine-dot');
    const label = document.getElementById('header-engine-label');
    if (state.config.mode === 'custom' && state.config.apiKey) { dot.className = 'w-2 h-2 rounded-full bg-indigo-500 shrink-0'; label.textContent = state.config.model || 'Свой API'; }
    else if (cloudModes[state.config.mode]) { dot.className = 'w-2 h-2 rounded-full bg-amber-500 shrink-0'; label.textContent = cloudModes[state.config.mode].name; }
    else { dot.className = 'w-2 h-2 rounded-full bg-emerald-500 shrink-0'; label.textContent = 'NeoScan Lite'; }
    (globalThis.NeoI18n?.writeAttr ? globalThis.NeoI18n.writeAttr(document.getElementById('header-engine-btn'), "title", `Настройки ИИ · ${label.textContent}`) : document.getElementById('header-engine-btn').title = `Настройки ИИ · ${label.textContent}`);
}
