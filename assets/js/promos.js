async function loadCreditPromos() {
    if (!currentProfile?.is_super_admin) return;
    const snapshot = captureSession();
    if (!isSessionCurrent(snapshot) || !snapshot.uid) return;
    const list = document.getElementById('owner-promo-list');
    const { data, error } = await sb.rpc('owner_list_credit_promos');
    if (!isSessionCurrent(snapshot) || !currentProfile?.is_super_admin) return;
    list.replaceChildren();
    if (error || !data?.length) {
        list.textContent = error ? error.message : 'Промокодов пока нет';
        return;
    }
    for (const promo of data) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'block w-full rounded-lg border border-slate-300 dark:border-obsidian-border px-3 py-2 text-left';
        button.textContent = `${promo.label} · ${promo.credits} кред. · ${promo.used_count}/${promo.max_uses} · ${promo.active ? 'Активен' : 'Выключен'}`;
        button.addEventListener('click', () => {
            if (!isSessionCurrent(snapshot)) return;
            const form = document.getElementById('owner-promo-form');
            form.dataset.promoId = promo.id;
            form.elements.label.value = promo.label;
            form.elements.code.value = '';
            form.elements.credits.value = promo.credits;
            form.elements.limit.value = promo.max_uses;
            form.elements.active.checked = promo.active;
            document.getElementById('owner-promo-result').textContent = 'Редактирование: ' + promo.label;
        });
        list.append(button);
    }
}

function resetCreditPromoEditor() {
    const form = document.getElementById('owner-promo-form');
    form.reset();
    delete form.dataset.promoId;
    document.getElementById('owner-promo-result').textContent = '';
}

function generateCreditPromo() {
    const form = document.getElementById('owner-promo-form');
    const random = crypto.getRandomValues(new Uint8Array(12));
    form.elements.code.value = Array.from(random, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

async function saveCreditPromo(event) {
    event.preventDefault();
    if (!currentProfile?.is_super_admin) return;
    const form = event.target;
    const button = form.querySelector('button[type="submit"]');
    if (button.disabled) return;
    const snapshot = captureSession();
    if (!isSessionCurrent(snapshot) || !snapshot.uid) return;
    const code = form.elements.code.value.trim().toUpperCase();
    button.disabled = true;
    try {
        const { error } = await sb.rpc('owner_save_credit_promo', {
            p_id: form.dataset.promoId || null,
            p_label: form.elements.label.value,
            p_code: code || null,
            p_credits: Number(form.elements.credits.value),
            p_max_uses: Number(form.elements.limit.value),
            p_active: form.elements.active.checked
        });
        if (!isSessionCurrent(snapshot) || !currentProfile?.is_super_admin || document.getElementById('cabinet-modal').classList.contains('hidden')) return;
        const result = document.getElementById('owner-promo-result');
        if (error) {
            result.textContent = error.message;
            return;
        }
        resetCreditPromoEditor();
        result.textContent = code ? `Сохранено. Скопируйте код: ${code}` : 'Изменения сохранены';
        await loadCreditPromos();
    } finally {
        if (isSessionCurrent(snapshot)) button.disabled = false;
    }
}

async function redeemCreditPromo(event) {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('button[type="submit"]');
    if (button.disabled || !currentUser) return;
    const snapshot = captureSession();
    if (!isSessionCurrent(snapshot) || !snapshot.uid) return;
    button.disabled = true;
    try {
        const { data, error } = await sb.rpc('redeem_credit_promo', { p_code: form.elements.code.value });
        if (!isSessionCurrent(snapshot)) return;
        if (error || data?.error || !Number.isInteger(data?.added)) {
            showToast(error?.message || data?.error || 'Промокод недоступен', 'warning');
            return;
        }
        form.reset();
        if (currentProfile) currentProfile.credits = data.credits;
        updateCreditsUI();
        showToast(`Начислено: +${data.added} кредитов`, 'success');
    } finally {
        if (isSessionCurrent(snapshot)) button.disabled = false;
    }
}
