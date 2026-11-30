// ==========================================
// STHENO NAVIGATION ENGINE
// ==========================================
(() => {
  /** Reads the active vault name from SPA hash (#/workspace/<name>) or query (?vault=...) */
  const getVaultName = (fallback = 'Vault_1') => {
    const hashMatch = window.location.hash.match(/^#\/workspace\/([^/?#]+)/);
    if (hashMatch && hashMatch[1]) {
      try {
        const decoded = decodeURIComponent(hashMatch[1]).trim();
        if (decoded) return decoded;
      } catch (_) {}
    }
    const val = new URLSearchParams(window.location.search).get('vault');
    return val && val.trim() ? val.trim() : fallback;
  };

  /** Builds SPA workspace URL with vault identifier */
  const buildWorkspaceUrl = (vaultName) => `app.html#/workspace/${encodeURIComponent(vaultName || 'Vault_1')}`;

  /** Builds settings URL preserving origin section and vault name */
  const buildSettingsUrl = () => {
    const currentFile = window.location.pathname.split('/').pop() || '';
    const isWorkspaceRoute = currentFile === 'workspace.html'
      || (currentFile === 'app.html' && window.location.hash.startsWith('#/workspace/'));
    if (isWorkspaceRoute) { return `settings.html?from=workspace&vault=${encodeURIComponent(getVaultName())}`; }
    return 'settings.html?from=vaults';
  };

  /** Resolves safe return URL using strict origin key matching */
  const getBackUrl = () => {
    const params = new URLSearchParams(window.location.search);
    const from = params.get('from');
    // Повертаємо користувача лише на дозволені маршрути без ризику підміни URL
    if (from === 'workspace' || from === 'workspace.html') { return buildWorkspaceUrl(params.get('vault')); }
    return 'app.html#/vaults';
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
          if (k.startsWith('stheno_key_')) store.removeItem(k);
        });
      });
    } catch (_) {}
  };

  const t = (key) => (window.t ? window.t(key) : key);
  const WARNING_ERROR_IDS = new Set([1001, 1002, 1003, 1005]);

  /** Resolves localized error text by numeric error_id or falls back to server message/HTTP status */
  const formatApiError = (errObj, fallbackStatus) => {
    const errId = errObj?.error_id ?? errObj?.errorId;
    if (errId !== null && errId !== undefined) {
      const key = `err.${errId}`;
      const translated = t(key);
      return translated !== key ? translated : `Error #${errId}`;
    }
    return errObj?.message || (fallbackStatus ? `HTTP ${fallbackStatus}` : t('err.generation_failed'));
  };

  /** Shows warning toast for soft user/lock errors or error toast for failures */
  const showErrorToast = (errObj) => {
    const errId = errObj?.error_id ?? errObj?.errorId;
    const isWarn = WARNING_ERROR_IDS.has(errId);
    window.showToast?.(isWarn ? 'warning' : 'error', isWarn ? 'toast.warning' : 'toast.error', formatApiError(errObj));
  };

  /** Unified JSON fetch against Stheno FastAPI backend */
  const apiRequest = async (url, options = {}) => {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && data.error_type === 'NotAuthenticatedError') {
      location.href = 'login.html';
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      const err = new Error(formatApiError(data, res.status));
      err.status = res.status;
      err.errorType = data.error_type;
      err.errorId = data.error_id;
      err.data = data;
      throw err;
    }
    return data;
  };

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
    formatApiError,
    showErrorToast,
    apiRequest,
    bindScrollFade
  };
})();