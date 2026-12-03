const getNav = () => window.SthenoNav;

/**
 * Выполняет JSON-запрос к FastAPI бэкенду.
 * @param {string} url
 * @param {RequestInit} [options]
 * @returns {Promise<any>}
 */
export const apiRequest = async (url, options = {}) => {
  const nav = getNav();
  if (!nav?.apiRequest) {
    throw new Error('SthenoNav.apiRequest is not initialized');
  }
  return nav.apiRequest(url, options);
};

/**
 * Показывает toast с локализованной ошибкой API.
 * @param {unknown} err
 */
export const showErrorToast = (err) => { getNav()?.showErrorToast?.(err); };

/**
 * Показывает toast-уведомление.
 * @param {'error'|'success'|'warning'|'info'} type
 * @param {string} titleKey
 * @param {string} messageKey
 * @param {number} [duration]
 */
export const showToast = (type, titleKey, messageKey, duration) => { window.showToast?.(type, titleKey, messageKey, duration); };

const postJson = (url, body, method = 'POST') => apiRequest(url, { method, body: JSON.stringify(body) });

// --- Vaults ---
export const fetchVaults = () => apiRequest('/api/vaults');
export const createVault = (name) => postJson('/api/vaults', { name });
export const renameVault = (oldName, newName) => postJson('/api/vaults/rename', { old_name: oldName, new_name: newName }, 'PATCH');
export const deleteVault = (name) => postJson('/api/vaults', { name }, 'DELETE');
export const importVault = (name, files) => postJson('/api/vaults/import', { name, files });

export const logoutAccount = async () => {
  try {
    await fetch('/api/logout', { method: 'POST' });
  } catch {
    // Игнорируем сетевую ошибку при выходе, чтобы гарантированно очистить клиент
  }
  getNav()?.clearSavedApiKeys?.();
};

// --- Workspace ---
export const fetchConfig = () => apiRequest('/api/config');
export const fetchModels = (apiKey) => postJson('/api/models', { api_key: apiKey });
export const fetchVaultTree = (vaultName) => apiRequest(`/api/vault/tree?vault_name=${encodeURIComponent(vaultName)}`);
export const fetchVaultStatus = (vaultName) => apiRequest(`/api/status?vault_name=${encodeURIComponent(vaultName)}`);
export const fetchContextTokens = (payload) => postJson('/api/vault/context-tokens', payload);

export const saveVaultSettings = (vault, settings) => postJson('/api/vault/settings', { vault, settings }, 'PUT');

export const saveFileContent = (vault, id, content) => postJson('/api/vault/file', { vault, id, content }, 'PUT');
export const createVaultFile = (payload) => postJson('/api/vault/file', payload);
export const createVaultFolder = (payload) => postJson('/api/vault/folder', payload);
export const renameVaultItem = (payload) => postJson('/api/vault/rename', payload, 'PATCH');
export const moveVaultItem = (payload) => postJson('/api/vault/move', payload);
export const copyVaultItem = (payload) => postJson('/api/vault/copy', payload);
export const deleteVaultItem = (payload) => postJson('/api/vault/item', payload, 'DELETE');
export const canonizeVaultItem = (payload) => postJson('/api/vault/canonize', payload);

export const startGeneration = (payload) => postJson('/api/generate', payload);
export const cancelGeneration = (payload) => postJson('/api/generate/cancel', payload);