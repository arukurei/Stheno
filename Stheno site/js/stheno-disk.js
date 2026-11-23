// ==========================================
// STHENO DISK WIDGET & STORAGE BREAKDOWN MODAL
// ==========================================
(() => {
  const t = (key) => (window.t ? window.t(key) : key);

  const formatSize = (mb) => {
    const val = Number(mb) || 0;
    if (val >= 1024) return { value: String(Number((val / 1024).toFixed(2))), unit: 'GB' };
    return { value: String(val), unit: 'MB' };
  };

  let modalOverlay = null;
  let tableBody = null;
  let scrollWrap = null;
  let scrollController = null;

  const closeModal = () => {
    if (modalOverlay) modalOverlay.style.display = 'none';
  };

  const ensureModal = () => {
    if (modalOverlay) return;
    modalOverlay = document.createElement('div');
    modalOverlay.id = 'storage-modal-overlay';
    modalOverlay.className = 'modal-overlay';
    modalOverlay.setAttribute('role', 'dialog');
    modalOverlay.setAttribute('aria-modal', 'true');
    modalOverlay.innerHTML = `
      <div class="modal-box storage-modal-box">
        <h2 class="modal-title" data-i18n="storage.title">${t('storage.title')}</h2>
        <div class="storage-table-scroll scroll-fade">
          <table class="storage-table">
            <thead>
              <tr>
                <th scope="col" data-i18n="storage.th_vault">${t('storage.th_vault')}</th>
                <th scope="col" data-i18n="storage.th_files">${t('storage.th_files')}</th>
                <th scope="col" data-i18n="storage.th_size">${t('storage.th_size')}</th>
                <th scope="col" data-i18n="storage.th_modified">${t('storage.th_modified')}</th>
              </tr>
            </thead>
            <tbody></tbody>
          </table>
        </div>
        <div class="actions-row" style="grid-template-columns: 1fr;">
          <button type="button" class="stheno-btn stheno-btn-secondary" data-i18n="common.close">${t('common.close')}</button>
        </div>
      </div>
    `;

    tableBody = modalOverlay.querySelector('tbody');
    scrollWrap = modalOverlay.querySelector('.storage-table-scroll');
    modalOverlay.querySelector('button').addEventListener('click', closeModal);
    modalOverlay.addEventListener('click', (e) => {
      if (e.target === modalOverlay) closeModal();
    });

    document.body.appendChild(modalOverlay);
    scrollController = window.SthenoNav?.bindScrollFade(scrollWrap) || null;
  };

  const renderModalRows = (vaults) => {
    if (!tableBody) return;
    tableBody.innerHTML = '';

    if (!vaults.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 4;
      td.style.cssText = 'text-align:center;color:var(--text-muted);padding:1.25rem;';
      td.textContent = t('vaults.empty');
      tr.appendChild(td);
      tableBody.appendChild(tr);
      scrollController?.sync();
      return;
    }

    vaults.forEach(v => {
      const sz = formatSize(v.sizeMB);
      const tr = document.createElement('tr');
      const tdName = document.createElement('td'); tdName.textContent = v.name;
      const tdFiles = document.createElement('td'); tdFiles.textContent = String(v.files);
      const tdSize = document.createElement('td'); tdSize.textContent = `${sz.value} ${sz.unit}`;
      const tdMod = document.createElement('td'); tdMod.textContent = new Date(v.modified * 1000).toLocaleDateString();
      tr.append(tdName, tdFiles, tdSize, tdMod);
      tableBody.appendChild(tr);
    });

    requestAnimationFrame(() => scrollController?.sync());
  };

  const openStorageModal = async (cachedVaults = null) => {
    ensureModal();
    // Refresh static labels in case UI language changed
    modalOverlay.querySelectorAll('[data-i18n]').forEach(el => {
      el.textContent = t(el.getAttribute('data-i18n'));
    });

    let vaults = Array.isArray(cachedVaults) ? cachedVaults : null;
    if (!vaults) {
      try {
        const res = await fetch('/api/vaults');
        if (res.status === 401) { location.href = 'login.html'; return; }
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.message || 'err.generation_failed');
        vaults = data.vaults || [];
      } catch (err) {
        window.showToast?.('error', 'toast.error', err.message || 'err.generation_failed');
        return;
      }
    }

    modalOverlay.style.display = 'flex';
    renderModalRows(vaults);
  };

  class SthenoDisk extends HTMLElement {
    constructor() {
      super();
      this._quota = { usedMB: 0, totalMB: 10 };
      this._vaults = null;
      this._onLang = () => this.render();
    }

    connectedCallback() {
      this.render();
      document.addEventListener('stheno:lang-changed', this._onLang);
    }

    disconnectedCallback() {
      document.removeEventListener('stheno:lang-changed', this._onLang);
    }

    /** Updates quota values and optional preloaded vaults list (resets cache when null) */
    setData(quota, vaults = null) {
      if (quota) this._quota = quota;
      this._vaults = Array.isArray(vaults) ? vaults : null;
      this.render();
    }

    render() {
      const q = this._quota || { usedMB: 0, totalMB: 10 };
      const percent = Math.min(100, Math.round((q.usedMB / (q.totalMB || 1)) * 100));
      const used = formatSize(q.usedMB);
      const total = formatSize(q.totalMB);

      this.innerHTML = `
        <button type="button" class="vault-disk-status" title="${t('storage.disk_tooltip')}">
          <span class="disk-label">DISK :</span>
          <span class="disk-value">${used.value}</span><span class="disk-unit">${used.unit}</span>
          <span class="disk-sep">/</span>
          <span class="disk-value">${total.value}</span><span class="disk-unit">${total.unit}</span>
          <span class="disk-badge">(${percent}%)</span>
        </button>
      `;

      this.querySelector('button').addEventListener('click', () => openStorageModal(this._vaults));
    }
  }

  customElements.define('stheno-disk', SthenoDisk);
  window.SthenoDisk = { formatSize, openStorageModal };
})();