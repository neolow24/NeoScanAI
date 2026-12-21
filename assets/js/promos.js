let ownerPromoGeneration=0,ownerPromoOperation=null;
function invalidateOwnerPromos(){ownerPromoGeneration++;const list=document.getElementById('owner-promo-list');if(list)list.textContent='';const form=document.getElementById('owner-promo-form');if(form?.reset)resetCreditPromoEditor();}
function ownerPromoCurrent(s){return privilegedSnapshotCurrent(s)&&!!currentProfile?.is_super_admin;}
async function loadCreditPromos() {
    if(!currentUser||accountSwitchPending||!currentProfile?.is_super_admin)return;
    const snapshot=privilegedSnapshot(),generation=++ownerPromoGeneration;
    const stillCurrent=()=>ownerPromoCurrent(snapshot)&&generation===ownerPromoGeneration;
    const list = document.getElementById('owner-promo-list');
    const { data, error } = await sb.rpc('owner_list_credit_promos');
    if(!stillCurrent())return;
    list.replaceChildren();
    if (error || !data?.length) {
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(list, error ? error.message : 'Промокодов пока нет') : list.textContent = error ? error.message : 'Промокодов пока нет');
        return;
    }
    for (const promo of data) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'block w-full rounded-lg border border-slate-300 dark:border-obsidian-border px-3 py-2 text-left';
        if (globalThis.NeoI18n?.writeMessage) {
            NeoI18n.writeMessage(button, locale => NeoI18n.format('{0} · {1} кред. · {2}/{3} · {4}',
                [promo.label, promo.credits, promo.used_count, promo.max_uses, NeoI18n.t(promo.active ? 'Активен' : 'Выключен', locale)], locale));
        } else button.textContent = `${promo.label} · ${promo.credits} кред. · ${promo.used_count}/${promo.max_uses} · ${promo.active ? 'Активен' : 'Выключен'}`;
        button.addEventListener('click', () => {
            if(!stillCurrent())return;
            const form = document.getElementById('owner-promo-form');
            form.dataset.promoId = promo.id;
            form.elements.label.value = promo.label;
            form.elements.code.value = '';
            form.elements.credits.value = promo.credits;
            form.elements.limit.value = promo.max_uses;
            form.elements.active.checked = promo.active;
            (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(document.getElementById('owner-promo-result'), 'Редактирование: ' + promo.label) : document.getElementById('owner-promo-result').textContent = 'Редактирование: ' + promo.label);
        });
        list.append(button);
    }
}

function resetCreditPromoEditor() {
    const form = document.getElementById('owner-promo-form');
    ownerPromoOperation=null;
    const button=form.querySelector?.('button[type="submit"]');if(button)button.disabled=false;
    form.reset();
    delete form.dataset.promoId;
    document.getElementById('owner-promo-result').textContent = '';
}

function generateCreditPromo() {
    if(!currentUser||accountSwitchPending||!currentProfile?.is_super_admin)return;
    const form = document.getElementById('owner-promo-form');
    const random = crypto.getRandomValues(new Uint8Array(12));
    form.elements.code.value = Array.from(random, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
}

async function saveCreditPromo(event) {
    event.preventDefault();
    if(!currentUser||accountSwitchPending||!currentProfile?.is_super_admin)return;
    const form=event.target;
    const button = form.querySelector('button[type="submit"]');
    if (button.disabled) return;
    const snapshot=privilegedSnapshot(),op={};ownerPromoOperation=op;
    const valid=()=>ownerPromoOperation===op&&ownerPromoCurrent(snapshot);
    const code=form.elements.code.value.trim().toUpperCase();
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
        if(!valid()||document.getElementById('cabinet-modal').classList.contains('hidden'))return;
        const result = document.getElementById('owner-promo-result');
        if (error) {
            result.textContent = error.message;
            return;
        }
        resetCreditPromoEditor();
        (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(result, code ? `Сохранено. Скопируйте код: ${code}` : 'Изменения сохранены') : result.textContent = code ? `Сохранено. Скопируйте код: ${code}` : 'Изменения сохранены');
        await loadCreditPromos();
    } catch(error){if(valid())showToast('Не удалось сохранить промокод','warning');} finally {
        if(ownerPromoOperation===op){ownerPromoOperation=null;button.disabled=false;}
    }
}

let redeemOperations=new WeakMap();
function invalidateRedeemPromo(){
    redeemOperations=new WeakMap();
    for(const form of document.querySelectorAll?.('form[data-on-submit="redeem-credit-promo"]')||[]){
        form.reset?.();if(form.elements?.code)form.elements.code.value='';
        const button=form.querySelector?.('button[type="submit"]');if(button)button.disabled=false;
    }
}
async function redeemCreditPromo(event) {
    event.preventDefault();
    const form = event.target;
    const button = form.querySelector('button[type="submit"]');
    if (button.disabled || !currentUser || accountSwitchPending) return;
    const snap=accountSnapshot(),creditOp=beginCreditOperation(snap),op={};redeemOperations.set(form,op);
    button.disabled = true;
    try {
        const { data, error } = await sb.rpc('redeem_credit_promo', { p_code: form.elements.code.value });
        if (!accountSnapshotCurrent(snap)) return;
        if (error || data?.error || !Number.isInteger(data?.added)) {
            showToast(error?.message || data?.error || 'Промокод недоступен', 'warning');
            return;
        }
        form.reset();
        applySessionCredits(snap,data.credits,creditOp);
        showToast(`Начислено: +${data.added} кредитов`, 'success');
    } catch{if(accountSnapshotCurrent(snap)){markCreditReconcile(snap);showToast('Не удалось применить промокод','warning');}}finally {
        finishCreditOperation(creditOp);if(redeemOperations.get(form)===op){redeemOperations.delete(form);button.disabled=false;}
    }
}
