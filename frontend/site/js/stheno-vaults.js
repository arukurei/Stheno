// ==========================================
// STHENO VAULTS : ЛОГІКА ВИБОРУ ВОЛТІВ
// ==========================================
(() => {
  const listEl = document.getElementById('vault-list');
  const diskEl = document.getElementById('vault-disk-status');
  const contextMenu = document.getElementById('vault-context-menu');
  const importInput = document.getElementById('vault-import-input');
  const listScrollFade = window.SthenoNav?.bindScrollFade(listEl);

  let selectedVault = '';
  let lastQuota = { usedMB: 0, totalMB: 10 };

  const t = (key) => (window.t ? window.t(key) : key);

  const renderVaults = (vaults) => {
    if (!listEl) return;
    listEl.innerHTML = '';

    if (!vaults.length) {
      const emptyLi = document.createElement('li');
      emptyLi.style.cssText = 'color:var(--text-muted);text-align:center;margin:auto;font-weight:600;';
      emptyLi.setAttribute('data-i18n', 'vaults.empty');
      emptyLi.textContent = t('vaults.empty');
      listEl.appendChild(emptyLi);
      listScrollFade?.sync();
      return;
    }

    vaults.forEach(v => {
      const li = document.createElement('li');
      li.className = 'vault-item';

      const link = document.createElement('a');
      link.className = 'vault-link';
      link.href = window.SthenoNav.buildWorkspaceUrl(v.name);
      link.textContent = v.name;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vault-dots-btn';
      btn.setAttribute('aria-label', 'Vault options');
      btn.innerHTML = window.SthenoUI?.ICONS.dots || '';
      btn.addEventListener('click', (e) => window.openContextMenu(e, v.name));

      li.append(link, btn);
      listEl.appendChild(li);
    });

    listScrollFade?.sync();
  };

  const loadVaults = async () => {
    try {
      const data = await window.SthenoNav.apiRequest('/api/vaults');
      const vaults = data.vaults || [];
      if (data.diskQuota) lastQuota = data.diskQuota;
      renderVaults(vaults);
      diskEl?.setData?.(data.diskQuota, vaults);
    } catch (err) {
      window.SthenoNav.showErrorToast(err);
    }
  };

  window.openContextMenu = (e, vaultName) => {
    e.stopPropagation();
    selectedVault = vaultName;
    if (!contextMenu) return;
    contextMenu.style.display = 'flex';
    const pos = window.SthenoUI.computeContextMenuPos(
      e,
      contextMenu.offsetWidth || 170,
      contextMenu.offsetHeight || 130
    );
    contextMenu.style.left = `${pos.x}px`;
    contextMenu.style.top = `${pos.y}px`;
  };

  document.addEventListener('click', () => { if (contextMenu) contextMenu.style.display = 'none'; });

  window.openNameModal = (mode) => {
    if (contextMenu) contextMenu.style.display = 'none';
    window.SthenoUI.openNameModal({
      titleKey: mode === 'rename' ? 'modal.rename_title' : 'modal.new_vault_title',
      initialValue: mode === 'rename' ? selectedVault : '',
      onSubmit: async (val) => {
        try {
          if (mode === 'create') {
            await window.SthenoNav.apiRequest('/api/vaults', { method: 'POST', body: JSON.stringify({ name: val }) });
            window.showToast?.('success', 'toast.success', 'toast.vault_created');
          } else {
            await window.SthenoNav.apiRequest('/api/vaults/rename', { method: 'PATCH', body: JSON.stringify({ old_name: selectedVault, new_name: val }) });
            window.showToast?.('success', 'toast.success', 'toast.vault_renamed');
          }
          await loadVaults();
          return true;
        } catch (err) {
          window.SthenoNav.showErrorToast(err);
          return false;
        }
      }
    });
  };

  window.exportSelectedVault = () => {
    if (contextMenu) contextMenu.style.display = 'none';
    if (!selectedVault) return;
    location.href = `/api/vaults/export?vault_name=${encodeURIComponent(selectedVault)}`;
  };

  window.triggerDeleteModal = () => {
    if (contextMenu) contextMenu.style.display = 'none';
    if (!selectedVault) return;
    window.SthenoUI.openConfirmModal({
      onConfirm: async () => {
        try {
          await window.SthenoNav.apiRequest('/api/vaults', { method: 'DELETE', body: JSON.stringify({ name: selectedVault }) });
          window.showToast?.('success', 'toast.success', 'toast.vault_deleted');
          await loadVaults();
        } catch (err) {
          window.SthenoNav.showErrorToast(err);
        }
      }
    });
  };

  window.logoutAccount = async () => {
    try { await fetch('/api/logout', { method: 'POST' }); } catch (_) {}
    window.SthenoNav.clearSavedApiKeys();
    location.href = 'index.html';
  };

  const toBase64 = (buf) => {
    const bytes = new Uint8Array(buf);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return btoa(binary);
  };

  window.triggerImportFolder = () => {
    if (!importInput) return;
    importInput.value = '';
    importInput.click();
  };

  importInput?.addEventListener('change', async () => {
    const fileList = Array.from(importInput.files || []);
    importInput.value = '';
    if (!fileList.length) return;

    const firstRel = fileList[0].webkitRelativePath || fileList[0].name;
    const folderName = firstRel.split('/')[0] || 'Imported_Vault';

    let totalBytes = 0;
    const filesToSend = [];
    for (const f of fileList) {
      const parts = (f.webkitRelativePath || f.name).split('/');
      const relParts = parts.length > 1 ? parts.slice(1) : parts;
      if (relParts[0] === 'logs') continue;
      totalBytes += f.size;
      filesToSend.push({ file: f, relPath: relParts.join('/') });
    }

    const freeBytes = (lastQuota.totalMB - lastQuota.usedMB) * 1024 * 1024;
    if (totalBytes > freeBytes) {
      window.showToast?.('error', 'toast.error', 'err.1008');
      return;
    }

    try {
      const payloadFiles = await Promise.all(
        filesToSend.map(async ({ file, relPath }) => ({
          path: relPath,
          content_b64: toBase64(await file.arrayBuffer())
        }))
      );
      await window.SthenoNav.apiRequest('/api/vaults/import', {
        method: 'POST',
        body: JSON.stringify({ name: folderName, files: payloadFiles })
      });
      window.showToast?.('success', 'toast.success', 'toast.vault_imported');
      await loadVaults();
    } catch (err) {
      window.SthenoNav.showErrorToast(err);
    }
  });

  document.addEventListener('DOMContentLoaded', loadVaults);
})();