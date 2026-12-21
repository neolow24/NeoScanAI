function formatBytes(bytes) {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    return (bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1) + ' ' + units[i];
}
function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}
function showToast(msg, type = 'info') {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    const styles = {
        success: 'bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-emerald-500/40',
        warning: 'bg-amber-950 text-amber-50 border-amber-500/50',
        info: 'bg-slate-900 dark:bg-zinc-800 text-white border-zinc-700'
    };
    el.className = `pointer-events-auto px-4 py-3 rounded-xl border shadow-lg text-xs font-medium flex items-center justify-between gap-3 ${styles[type] || styles.info}`;
    el.innerHTML = `<span>${escapeHtml(msg)}</span><button data-on-click="dismiss-toast" class="opacity-60 hover:opacity-100">✕</button>`;
    if (globalThis.NeoI18n?.writeText) globalThis.NeoI18n.writeText(el.firstElementChild, msg);
    container.appendChild(el);
    setTimeout(() => el.remove(), 4200);
}
