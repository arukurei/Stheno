// ==========================================
// STHENO NAVIGATION ENGINE
// ==========================================
(() => {
  /** Reads the active vault name from URL (?vault=...) */
  const getVaultName = (fallback = 'Vault_1') => {
    const val = new URLSearchParams(window.location.search).get('vault');
    return val && val.trim() ? val.trim() : fallback;
  };

  /** Builds clean workspace URL with vault identifier */
  const buildWorkspaceUrl = (vaultName) => `workspace.html?vault=${encodeURIComponent(vaultName || 'Vault_1')}`;

  /** Builds settings URL preserving origin section and vault name */
  const buildSettingsUrl = () => {
    const currentFile = window.location.pathname.split('/').pop() || '';
    if (currentFile === 'workspace.html') { return `settings.html?from=workspace&vault=${encodeURIComponent(getVaultName())}`; }
    return 'settings.html?from=vaults';
  };

  /** Resolves safe return URL using strict origin key matching */
  const getBackUrl = () => {
    const params = new URLSearchParams(window.location.search);
    const from = params.get('from');
    // Повертаємо користувача лише на дозволені маршрути без ризику підміни URL
    if (from === 'workspace' || from === 'workspace.html') { return buildWorkspaceUrl(params.get('vault')); }
    return 'vaults.html';
  };

  /** Automatically binds end-to-end Back links on settings and account deletion pages */
  document.addEventListener('DOMContentLoaded', () => {
    const currentFile = window.location.pathname.split('/').pop() || '';
    const params = new URLSearchParams(window.location.search);
    const from = params.get('from');
    const vault = params.get('vault');

    // Прокидаємо параметри повернення у вигляді простих ключів без подвійного кодування
    const forwardParams = new URLSearchParams();
    if (from) forwardParams.set('from', from);
    if (vault) forwardParams.set('vault', vault);
    const queryTail = forwardParams.toString() ? `?${forwardParams.toString()}` : '';

    if (currentFile === 'settings.html') {
      const backLink = document.getElementById('back-link');
      if (backLink) backLink.setAttribute('href', getBackUrl());

      const deleteLink = document.querySelector('a[href^="delete-account.html"]');
      if (deleteLink) deleteLink.setAttribute('href', `delete-account.html${queryTail}`);
    }

    if (currentFile === 'delete-account.html') {
      const backLink = document.querySelector('a[href^="settings.html"]');
      if (backLink && queryTail) backLink.setAttribute('href', `settings.html${queryTail}`);
    }
  });

  /** Removes stored Gemini API keys from web storage on logout or account deletion */
  const clearSavedApiKeys = () => {
    try {
      [localStorage, sessionStorage].forEach(store => {
        Object.keys(store).forEach(k => {
          if (k === 'stheno_gemini_api_key' || k.startsWith('stheno_key_')) store.removeItem(k);
        });
      });
    } catch (_) {}
  };

  const DOTS_ICON_SVG = '<svg class="stheno-dots-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>';

  /** Attaches unified scroll-edge fade classes (.can-scroll-top / .can-scroll-bottom) to a scrollable element */
  const bindScrollFade = (el) => {
    if (!el) return { sync: () => {}, destroy: () => {} };
    const sync = () => {
      el.classList.toggle('can-scroll-top', el.scrollTop > 2);
      el.classList.toggle('can-scroll-bottom', el.scrollTop + el.clientHeight < el.scrollHeight - 2);
    };

    sync();
    el.addEventListener('scroll', sync, { passive: true });
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);

    return {
      sync,
      destroy: () => {
        el.removeEventListener('scroll', sync);
        ro.disconnect();
      }
    };
  };

  window.SthenoNav = {
    getVaultName,
    buildWorkspaceUrl,
    buildSettingsUrl,
    getBackUrl,
    clearSavedApiKeys,
    DOTS_ICON_SVG,
    bindScrollFade
  };
})();