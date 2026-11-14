// ==========================================
// STHENO VAULTS : ЛОГІКА ВИБОРУ ВОЛТІВ
// ==========================================
(() => {
  const contextMenu = document.getElementById('vault-context-menu');
  const deleteModal = document.getElementById('delete-modal-overlay');
  const storageModal = document.getElementById('storage-modal-overlay');

  window.openContextMenu = (e, vaultName) => {
    e.stopPropagation();
    if (!contextMenu) return;
    contextMenu.style.display = 'flex';
    contextMenu.style.left = `${e.pageX + 15}px`;
    contextMenu.style.top = `${e.pageY - 10}px`;
  };

  document.addEventListener('click', () => { if (contextMenu) contextMenu.style.display = 'none'; });

  window.triggerDeleteModal = () => {
    if (contextMenu) contextMenu.style.display = 'none';
    if (deleteModal) deleteModal.style.display = 'flex';
  };
  window.closeDeleteModal = () => { if (deleteModal) deleteModal.style.display = 'none'; };
  window.confirmDelete = () => {
    window.closeDeleteModal();
    window.showToast?.('success', 'toast.success', 'toast.vault_deleted');
  };

  window.openStorageModal = () => { if (storageModal) storageModal.style.display = 'flex'; };
  window.closeStorageModal = () => { if (storageModal) storageModal.style.display = 'none'; };

  /** Automatically synchronizes disk quota */
  document.addEventListener('DOMContentLoaded', () => {
    const cfg = window.STHENO_CONFIG?.diskQuota;
    if (!cfg) return;

    const usedEl = document.getElementById('disk-used');
    const totalEl = document.getElementById('disk-total');
    const percentEl = document.getElementById('disk-percent');

    const percent = Math.min(100, Math.round((cfg.usedMB / cfg.totalMB) * 100));
    const totalVal = cfg.totalMB >= 1024 ? (cfg.totalMB / 1024).toFixed(0) : cfg.totalMB;

    if (usedEl) usedEl.textContent = String(cfg.usedMB);
    if (totalEl) totalEl.textContent = String(totalVal);
    if (percentEl) percentEl.textContent = `(${percent}%)`;
  });
})();