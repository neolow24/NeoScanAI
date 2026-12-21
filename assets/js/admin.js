// =========================================================================
let adminUsersCache = [];
let adminLoadGeneration=0;
function invalidateAdminUsers(){
    adminLoadGeneration++;adminUsersCache=[];
    const tbody=document.getElementById('admin-users-tbody');if(tbody)tbody.textContent='';
    const count=document.getElementById('admin-users-count');if(count)(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(count, '0 польз.') : count.textContent='0 польз.');
    const search=document.getElementById('admin-search-input');if(search)search.value='';
}
function adminAccessCurrent(s){return privilegedSnapshotCurrent(s)&&!!currentProfile?.is_admin;}

async function loadAdminUsers() {
    if(!sb||!currentUser||accountSwitchPending||!currentProfile?.is_admin){invalidateAdminUsers();return;}
    const snapshot=privilegedSnapshot(),generation=++adminLoadGeneration;
    const stillCurrent=()=>adminAccessCurrent(snapshot)&&generation===adminLoadGeneration;
    const tbody = document.getElementById('admin-users-tbody');
    if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="py-4 text-center text-slate-400"><!--neo-i18n-->Загрузка списка...<!--/neo-i18n--></td></tr>`;

    try {
        const users = [];
        const pageSize = 100;
        for (let offset = 0; ; offset += pageSize) {
            const { data, error } = await sb.rpc('admin_get_users').range(offset, offset + pageSize - 1);
            if(!stillCurrent())return;
            if (error) throw error;
            if (!Array.isArray(data)) throw new Error('Сервер вернул неверный формат списка');
            users.push(...data);
            if (data.length < pageSize) break;
        }
        if(!stillCurrent())return;
        adminUsersCache=users;
        renderAdminUsersTable();
        const countEl = document.getElementById('admin-users-count');
        if (countEl) (globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(countEl, `${users.length} польз.`) : countEl.textContent = `${users.length} польз.`);
    } catch(error) {
        if(!stillCurrent())return;
        adminUsersCache=[];const count=document.getElementById('admin-users-count');if(count)(globalThis.NeoI18n?.writeText ? globalThis.NeoI18n.writeText(count, '0 польз.') : count.textContent='0 польз.');
        if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="py-4 text-center text-rose-600">${escapeHtml(error.message)}</td></tr>`;
    }
}

function renderAdminUsersTable() {
    const tbody = document.getElementById('admin-users-tbody');
    if (!tbody) return;
    if(!currentUser||accountSwitchPending||!currentProfile?.is_admin){invalidateAdminUsers();return;}

    const q = (document.getElementById('admin-search-input')?.value || '').trim().toLowerCase();
    const filtered = q
        ? adminUsersCache.filter(u =>
            (u.full_name || '').toLowerCase().includes(q) ||
            (u.email || '').toLowerCase().includes(q) ||
            ['ru', 'kk', 'en'].some(locale => (globalThis.NeoI18n?.t(u.role || '',locale) || u.role || '').toLowerCase().includes(q))
        )
        : adminUsersCache;

    if (!filtered.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="py-4 text-center text-slate-400"><!--neo-i18n-->Пользователи не найдены<!--/neo-i18n--></td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map(u => {
        const isTeacher = u.role === 'Преподаватель';
        const nextRole = isTeacher ? 'Студент' : 'Преподаватель';
        const isSuperAdmin = Boolean(u.is_super_admin);
        const isTargetAdmin = Boolean(u.is_admin);

        const roleBadge = isTeacher
            ? 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30'
            : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700';

        const adminBadge = isTargetAdmin
            ? `<span class="ml-1 px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 text-[9px] font-bold uppercase"><!--neo-i18n-->Admin<!--/neo-i18n--></span>`
            : '';

        const adminActionBtn = isSuperAdmin || !currentProfile?.is_super_admin
            ? `<span class="px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-400 text-[10px] font-semibold"><!--neo-i18n-->${isSuperAdmin ? 'Владелец' : ''}<!--/neo-i18n--></span>`
            : `<button type="button" data-on-click="admin-toggle-admin" data-user-id="${escapeHtml(u.user_id)}" data-make-admin="${!isTargetAdmin}" data-email="${escapeHtml(u.email)}" class="px-2 py-1 rounded-lg ${isTargetAdmin ? 'bg-rose-100 hover:bg-rose-200 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300' : 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300'} font-semibold transition" data-neo-i18n-title="" title="${isTargetAdmin ? 'Забрать права админа' : 'Назначить админом'}"><!--neo-i18n-->${isTargetAdmin ? '− Админ' : '+ Админ'}<!--/neo-i18n--></button>`;



        const canManage = !isSuperAdmin && (!isTargetAdmin || currentProfile?.is_super_admin);
        const deleteBtn = canManage && currentProfile?.is_super_admin
            ? `<button type="button" data-on-click="admin-delete-account" data-user-id="${escapeHtml(u.user_id)}" data-email="${escapeHtml(u.email)}" class="px-2 py-1 rounded bg-rose-600 text-white"><!--neo-i18n-->Удалить аккаунт<!--/neo-i18n--></button>`
            : '';
        return `
            <tr class="hover:bg-slate-50/70 dark:hover:bg-obsidian-panel/50">
                <td class="py-2 px-2.5">
                    <div class="font-semibold text-slate-900 dark:text-zinc-100 flex items-center flex-wrap">
                        <span>${escapeHtml(u.full_name)}</span>${adminBadge}
                    </div>
                    <div class="text-[10px] text-slate-500 dark:text-zinc-400 font-mono">${escapeHtml(u.email)}</div>
                </td>
                <td class="py-2 px-2">
                    <span class="px-2 py-0.5 rounded-md border text-[10px] font-semibold ${roleBadge}"><!--neo-i18n-->${escapeHtml(u.role)}<!--/neo-i18n--></span>
                </td>
                <td class="py-2 px-2 text-slate-600 dark:text-zinc-300 font-mono text-[10px]"><!--neo-i18n-->
                    Док: <!--/neo-i18n--><strong>${Number(u.docs_count) || 0}</strong><!--neo-i18n--> • Комн: <!--/neo-i18n--><strong>${Number(u.rooms_count) || 0}</strong><!--neo-i18n--> • Раб: <!--/neo-i18n--><strong>${Number(u.submissions_count) || 0}</strong>
                </td>
                <td class="py-2 px-2 font-mono font-bold text-amber-600 dark:text-amber-400">
                    ⚡ ${Number(u.credits) || 0}
                </td>
                <td class="py-2 px-2.5 text-right">
                    <details class="neo-user-actions">
                        <summary><!--neo-i18n-->Управление<!--/neo-i18n--></summary>
                        <div class="flex flex-wrap items-center justify-end gap-1 mt-2">
                        ${canManage ? `
                        <button type="button" data-on-click="admin-credits-add-1000" data-user-id="${escapeHtml(u.user_id)}" class="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono font-bold transition" title="Выдать +1000 кредитов" data-neo-i18n-title="">+1000</button>
                        <button type="button" data-on-click="admin-credits-add-500" data-user-id="${escapeHtml(u.user_id)}" class="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono font-semibold transition">+500</button>
                        <button type="button" data-on-click="admin-credits-add-100" data-user-id="${escapeHtml(u.user_id)}" class="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 font-mono font-semibold transition">+100</button>
                        <button type="button" data-on-click="admin-zero-credits" data-user-id="${escapeHtml(u.user_id)}" data-credits="${Number(u.credits) || 0}" class="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold transition" title="Забрать все кредиты" data-neo-i18n-title=""><!--neo-i18n-->Обнулить<!--/neo-i18n--></button>
                        <button type="button" data-on-click="admin-change-role" data-user-id="${escapeHtml(u.user_id)}" data-role="${nextRole}" class="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 font-semibold transition" title="Сменить роль на: ${nextRole}" data-neo-i18n-title=""><!--neo-i18n-->${isTeacher ? '→ Студ.' : '→ Преп.'}<!--/neo-i18n--></button>
                        ` : ''}
                        ${adminActionBtn}
                        ${deleteBtn}
                        </div>
                    </details>
                </td>
            </tr>
        `;
    }).join('');
}

async function adminModifyUser(targetUserId, delta, newRole, newIsAdmin = null) {
    if(!sb||!currentUser||accountSwitchPending||!currentProfile?.is_admin||(newIsAdmin!==null&&!currentProfile?.is_super_admin))return;
    const snapshot=privilegedSnapshot();
    const self=targetUserId===snapshot.uid,roleOp=self?beginRoleMutation(snapshot):null;
    const creditOp=self?beginCreditOperation(snapshot):null;
    try{const { data, error } = await sb.rpc('admin_update_user', {
        target_user_id: targetUserId,
        credits_delta: delta,
        new_role: newRole,
        new_is_admin: newIsAdmin
    });

    if(!adminAccessCurrent(snapshot))return;
    if (error || !data?.success) {
        return showToast(data?.error || error?.message || 'Ошибка обновления', 'warning');
    }

    if (targetUserId === currentUser.id) {
        profileLoadGeneration++;
        applySessionCredits(snapshot,data.credits,creditOp);
        if(roleMutationCurrent(roleOp)){
            const next={...currentProfile,role:data.role,is_admin:data.is_admin};
            applyAccountProfile(roleMutations.size>1?restrictPendingRoleGrant(next):next);
        }
        markCreditReconcile(snapshot);
    }

    showToast('Данные пользователя обновлены', 'success');
    await loadAdminUsers();
    }catch(error){if(adminAccessCurrent(snapshot))showToast('Ошибка обновления','warning');if(creditOp)markCreditReconcile(snapshot);}finally{finishRoleMutation(roleOp);finishCreditOperation(creditOp);}
}

function adminToggleAdmin(targetUserId, makeAdmin, email) {
    if(!currentUser||accountSwitchPending||!currentProfile?.is_super_admin||!currentProfile?.is_admin)return;
    const msg = makeAdmin
        ? `Назначить пользователя ${email} администратором? Он сможет видеть всех пользователей и управлять кредитами.`
        : `Снять права администратора с ${email}?`;
    if (!confirm((globalThis.NeoI18n?.t ? globalThis.NeoI18n.t(msg) : msg))) return;
    adminModifyUser(targetUserId, 0, null, makeAdmin);
}

async function adminZeroCredits(targetUserId) {
    if (!confirm((globalThis.NeoI18n?.t ? globalThis.NeoI18n.t('Обнулить баланс пользователя?') : 'Обнулить баланс пользователя?'))) return;
    await runAdminAccountAction('admin_reset_credits', targetUserId, 'Баланс обнулён');
}

async function adminDeleteAccount(targetUserId, email) {
    if (!confirm((globalThis.NeoI18n?.t ? globalThis.NeoI18n.t(`Удалить аккаунт ${email}? Его комнаты, работы и документы будут удалены без восстановления.`) : `Удалить аккаунт ${email}? Его комнаты, работы и документы будут удалены без восстановления.`))) return;
    await runAdminAccountAction('admin_delete_account', targetUserId, 'Аккаунт удалён');
}

async function runAdminAccountAction(action, userId, successMessage) {
    if(!sb||!currentUser||accountSwitchPending||!currentProfile?.is_admin||!['admin_reset_credits','admin_delete_account'].includes(action)||(action==='admin_delete_account'&&!currentProfile?.is_super_admin))return;
    const snapshot=privilegedSnapshot(),creditOp=action==='admin_reset_credits'&&userId===currentUser.id?beginCreditOperation(accountSnapshot()):null;
    try {
        const { data, error } = await sb.rpc(action, { p_user: userId });
        if(!adminAccessCurrent(snapshot))return;
        if (error || !data) throw new Error(error?.message || 'Аккаунт защищён или не найден');
        if(creditOp)markCreditReconcile(snapshot);
        showToast(successMessage, 'success');
        await loadAdminUsers();
    } catch(error){if(adminAccessCurrent(snapshot))showToast(error.message,'warning');if(creditOp)markCreditReconcile(snapshot);}finally{finishCreditOperation(creditOp);}
}
