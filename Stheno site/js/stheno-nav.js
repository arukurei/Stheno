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

  /** Persists workspace session state per vault into sessionStorage */
  const saveWorkspaceState = (vaultName, state) => {
    try { sessionStorage.setItem(`stheno_ws_${vaultName}`, JSON.stringify(state)); } catch (_) {}
  };

  /** Restores workspace session state per vault from sessionStorage */
  const loadWorkspaceState = (vaultName) => {
    try {
      const raw = sessionStorage.getItem(`stheno_ws_${vaultName}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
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

  window.SthenoNav = {
    getVaultName,
    buildWorkspaceUrl,
    buildSettingsUrl,
    getBackUrl,
    saveWorkspaceState,
    loadWorkspaceState
  };
})();