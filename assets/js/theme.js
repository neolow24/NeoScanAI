tailwind.config = {
    darkMode: 'class',
    theme: {
        extend: {
            fontFamily: {
                sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
                mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
            },
            colors: {
                obsidian: {
                    bg: '#09090B',
                    card: '#111115',
                    panel: '#18181D',
                    border: '#27272A',
                }
            }
        }
    }
};

// Мгновенное применение сохраненной темы (по умолчанию — чистая белая)
(function initThemeEarly() {
    try {
        if (localStorage.getItem('neoscan_theme') === 'dark') {
            document.documentElement.classList.add('dark');
        } else {
            document.documentElement.classList.remove('dark');
        }
    } catch (e) {}
})();
