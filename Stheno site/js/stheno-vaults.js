// ==========================================
// STHENO VAULTS : ЛОГІКА ВИБОРУ ВОЛТІВ
// ==========================================
(() => {
  const listEl = document.getElementById('vault-list');
  const tableBody = document.getElementById('storage-table-body');
  const contextMenu = document.getElementById('vault-context-menu');
  const deleteModal = document.getElementById('delete-modal-overlay');
  const storageModal = document.getElementById('storage-modal-overlay');
  const nameModal = document.getElementById('vault-name-modal-overlay');
  const nameForm = document.getElementById('vault-name-form');
  const nameInput = document.getElementById('vault-name-input');
  const nameTitle = document.getElementById('vault-name-modal-title');
  const importInput = document.getElementById('vault-import-input');

  let selectedVault = '';
  let nameModalMode = 'create';
  let lastQuota = { usedMB: 0, totalMB: 10 };

  const t = (key) => (window.t ? window.t(key) : key);

  const errText = (data) => {
    if (data?.error_id != null) {
      const tr = t(`err.${data.error_id}`);
      if (tr !== `err.${data.error_id}`) return tr;
    }
    return data?.message || 'err.generation_failed';
  };

  const apiCall = async (url, options = {}) => {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    if (res.status === 401) { location.href = 'login.html'; throw new Error('Unauthorized'); }
    const data = await res.json().catch(() => ({}));
    const duration = Number(res.headers.get('X-Toast-Duration')) || undefined;
    if (!res.ok) throw { data, duration };
    return { data, duration };
  };

  const renderQuota = (q) => {
    if (!q) return;
    lastQuota = q;
    const percent = Math.min(100, Math.round((q.usedMB / q.totalMB) * 100));
    const isGb = q.totalMB >= 1024;
    const totalVal = isGb ? (q.totalMB / 1024).toFixed(0) : q.totalMB;
    document.getElementById('disk-used').textContent = String(q.usedMB);
    document.getElementById('disk-total').textContent = String(totalVal);
    document.getElementById('disk-percent').textContent = `(${percent}%)`;
  };

  const renderVaults = (vaults) => {
    if (!listEl || !tableBody) return;
    listEl.innerHTML = '';
    tableBody.innerHTML = '';

    if (!vaults.length) {
      const emptyLi = document.createElement('li');
      emptyLi.style.cssText = 'color:var(--text-muted);text-align:center;margin:auto;font-weight:600;';
      emptyLi.setAttribute('data-i18n', 'vaults.empty');
      emptyLi.textContent = t('vaults.empty');
      listEl.appendChild(emptyLi);
      return;
    }

    vaults.forEach(v => {
      const li = document.createElement('li');
      li.className = 'vault-item';

      const link = document.createElement('a');
      link.className = 'vault-link';
      link.href = window.SthenoNav ? window.SthenoNav.buildWorkspaceUrl(v.name) : `workspace.html?vault=${encodeURIComponent(v.name)}`;
      link.textContent = v.name;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'vault-dots-btn';
      btn.setAttribute('aria-label', 'Vault options');
      btn.textContent = '⋮';
      btn.addEventListener('click', (e) => window.openContextMenu(e, v.name));

      li.append(link, btn);
      listEl.appendChild(li);

      const tr = document.createElement('tr');
      const tdName = document.createElement('td'); tdName.textContent = v.name;
      const tdFiles = document.createElement('td'); tdFiles.textContent = String(v.files);
      const tdSize = document.createElement('td'); tdSize.textContent = `${v.sizeMB} MB`;
      const tdMod = document.createElement('td'); tdMod.textContent = new Date(v.modified * 1000).toLocaleDateString();
      tr.append(tdName, tdFiles, tdSize, tdMod);
      tableBody.appendChild(tr);
    });
  };

  const loadVaults = async () => {
    try {
      const { data } = await apiCall('/api/vaults');
      renderVaults(data.vaults || []);
      renderQuota(data.diskQuota);
    } catch (err) {
      if (err?.data) window.showToast?.('error', 'toast.error', errText(err.data), err.duration);
    }
  };

  window.openContextMenu = (e, vaultName) => {
    e.stopPropagation();
    selectedVault = vaultName;
    if (!contextMenu) return;
    contextMenu.style.display = 'flex';
    contextMenu.style.left = `${e.pageX + 15}px`;
    contextMenu.style.top = `${e.pageY - 10}px`;
  };

  document.addEventListener('click', () => { if (contextMenu) contextMenu.style.display = 'none'; });

  window.openNameModal = (mode) => {
    if (contextMenu) contextMenu.style.display = 'none';
    nameModalMode = mode;
    if (nameTitle) nameTitle.textContent = t(mode === 'rename' ? 'modal.rename_title' : 'modal.new_vault_title');
    if (nameInput) nameInput.value = mode === 'rename' ? selectedVault : '';
    if (nameModal) nameModal.style.display = 'flex';
    nameInput?.focus();
  };

  window.closeNameModal = () => { if (nameModal) nameModal.style.display = 'none'; };

  window.exportSelectedVault = () => {
    if (contextMenu) contextMenu.style.display = 'none';
    if (!selectedVault) return;
    location.href = `/api/vaults/export?vault_name=${encodeURIComponent(selectedVault)}`;
  };

  window.triggerDeleteModal = () => {
    if (contextMenu) contextMenu.style.display = 'none';
    if (deleteModal) deleteModal.style.display = 'flex';
  };
  window.closeDeleteModal = () => { if (deleteModal) deleteModal.style.display = 'none'; };

  window.confirmDelete = async () => {
    window.closeDeleteModal();
    if (!selectedVault) return;
    try {
      const { duration } = await apiCall('/api/vaults', { method: 'DELETE', body: JSON.stringify({ name: selectedVault }) });
      window.showToast?.('success', 'toast.success', 'toast.vault_deleted', duration);
      await loadVaults();
    } catch (err) {
      if (err?.data) window.showToast?.('error', 'toast.error', errText(err.data), err.duration);
    }
  };

  window.openStorageModal = () => { if (storageModal) storageModal.style.display = 'flex'; };
  window.closeStorageModal = () => { if (storageModal) storageModal.style.display = 'none'; };

  window.logoutAccount = async () => {
    try { await fetch('/api/logout', { method: 'POST' }); } catch (_) {}
    try {
      [localStorage, sessionStorage].forEach(store => {
        Object.keys(store).forEach(k => {
          if (k === 'stheno_gemini_api_key' || k.startsWith('stheno_key_')) store.removeItem(k);
        });
      });
    } catch (_) {}
    location.href = 'index.html';
  };

  nameForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = (nameInput?.value || '').trim();
    if (!val) return;
    try {
      if (nameModalMode === 'create') {
        const { duration } = await apiCall('/api/vaults', { method: 'POST', body: JSON.stringify({ name: val }) });
        window.showToast?.('success', 'toast.success', 'toast.vault_created', duration);
      } else {
        const { duration } = await apiCall('/api/vaults/rename', { method: 'PATCH', body: JSON.stringify({ old_name: selectedVault, new_name: val }) });
        window.showToast?.('success', 'toast.success', 'toast.vault_renamed', duration);
      }
      window.closeNameModal();
      await loadVaults();
    } catch (err) {
      if (err?.data) window.showToast?.('error', 'toast.error', errText(err.data), err.duration);
    }
  });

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
      const { duration } = await apiCall('/api/vaults/import', {
        method: 'POST',
        body: JSON.stringify({ name: folderName, files: payloadFiles })
      });
      window.showToast?.('success', 'toast.success', 'toast.vault_imported', duration);
      await loadVaults();
    } catch (err) {
      if (err?.data) window.showToast?.('error', 'toast.error', errText(err.data), err.duration);
    }
  });

  document.addEventListener('DOMContentLoaded', loadVaults);
})();