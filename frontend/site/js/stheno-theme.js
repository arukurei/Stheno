// ==========================================
// STHENO THEME ENGINE (GLOBAL DARK / LIGHT)
// ==========================================
(() => {
  const STORAGE_KEY = 'stheno_theme';
  const scriptEl = document.currentScript;
  const shouldRenderToggle = scriptEl?.getAttribute('data-theme-toggle') === 'true';

  const ICONS = {
    // 8-конечная звезда с полумесяцем (тёмная тема)
    dark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="M12 2.4L14.8 5.2H18.8V9.2L21.6 12L18.8 14.8V18.8H14.8L12 21.6L9.2 18.8H5.2V14.8L2.4 12L5.2 9.2V5.2H9.2L12 2.4ZM10.2 7.55A4.8 4.8 0 1 1 10.2 16.45A5.0 5.0 0 0 0 10.2 7.55Z"/></svg>',
    // 8-конечная звезда с кольцом (светлая тема)
    light: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" d="M12 2.4L14.8 5.2H18.8V9.2L21.6 12L18.8 14.8V18.8H14.8L12 21.6L9.2 18.8H5.2V14.8L2.4 12L5.2 9.2V5.2H9.2L12 2.4ZM12 7.2A4.8 4.8 0 1 0 12 16.8A4.8 4.8 0 1 0 12 7.2ZM12 9A3 3 0 1 1 12 15A3 3 0 1 1 12 9Z"/></svg>'
  };

  const getSavedTheme = () => {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'light' ? 'light' : 'dark';
    } catch (_) {
      return 'dark';
    }
  };

  const applyTheme = (theme) => {
    const resolved = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', resolved);
    try {
      localStorage.setItem(STORAGE_KEY, resolved);
    } catch (_) {}
    return resolved;
  };

  // Применяем тему синхронно до первой отрисовки, чтобы не мигал старый фон
  let currentTheme = applyTheme(getSavedTheme());

  if (!shouldRenderToggle) return;

  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-toggle-btn';

    const syncButton = () => {
      const key = currentTheme === 'light' ? 'theme.light' : 'theme.dark';
      const label = window.t ? window.t(key) : (currentTheme === 'light' ? 'Theme: Light' : 'Theme: Dark');
      btn.innerHTML = ICONS[currentTheme];
      btn.title = label;
      btn.setAttribute('aria-label', label);
    };

    btn.addEventListener('click', () => {
      currentTheme = applyTheme(currentTheme === 'dark' ? 'light' : 'dark');
      syncButton();
    });

    document.addEventListener('stheno:lang-changed', syncButton);
    syncButton();
    document.body.appendChild(btn);
  });
})();