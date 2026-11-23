// ==========================================
// STHENO UI : SHARED ICONS, MODALS & MENUS
// ==========================================
(() => {
  const t = (key) => (window.t ? window.t(key) : key);

  const ICONS = {
    dots: '<svg class="stheno-dots-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>',
    door: '<svg viewBox="0 0 100 100" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor" fill="none" aria-hidden="true"><rect x="20" y="24" width="28" height="52" rx="4"/><line x1="24" y1="42" x2="38" y2="28" stroke-width="7"/><line x1="24" y1="60" x2="44" y2="40" stroke-width="7"/><line x1="30" y1="72" x2="44" y2="58" stroke-width="7"/><polygon points="48,16 76,26 76,74 48,84"/><path d="M 76 36 L 84 36"/><path d="M 76 64 L 84 64"/></svg>',
    settings: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>',
    export: '<svg viewBox="0 0 24 24" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor" fill="none" aria-hidden="true"><path d="M12 3v13"/><polyline points="7 11 12 16 17 11"/><line x1="5" y1="20" x2="19" y2="20"/></svg>',
    edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/><path d="m15 5 3 3"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7h-3a2 2 0 0 1-2-2V2"/><path d="M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z"/><path d="M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h11"/></svg>',
    trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>',
    regen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
    folder: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
    fileEdit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4Z"/></svg>',
    sortArrows: '<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="7 15 12 20 17 15"/><polyline points="7 9 12 4 17 9"/></svg>',
    chevron: '<svg class="stheno-chevron" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>'
  };

  /** Replaces placeholder elements ([data-stheno-icon]) with SVG from ICONS registry */
  const hydrateIcons = (root = document) => {
    root.querySelectorAll('[data-stheno-icon]').forEach(el => {
      const name = el.getAttribute('data-stheno-icon');
      const extraClass = el.getAttribute('data-icon-class') || '';
      if (!ICONS[name]) return;
      el.innerHTML = ICONS[name];
      const svg = el.firstElementChild;
      if (svg && extraClass) svg.classList.add(...extraClass.split(/\s+/).filter(Boolean));
      el.removeAttribute('data-stheno-icon');
    });
  };

  /** Computes viewport-clamped position for context menus */
  const computeContextMenuPos = (e, menuW = 185, menuH = 165) => {
    const rect = e.currentTarget?.getBoundingClientRect();
    const clientX = e.clientX || rect?.right || 100;
    const clientY = e.clientY || rect?.top || 100;
    return {
      x: Math.max(8, Math.min(clientX + 10, window.innerWidth - menuW - 12)) + window.scrollX,
      y: Math.max(8, Math.min(clientY - 10, window.innerHeight - menuH - 12)) + window.scrollY
    };
  };

  // Shared Name Prompt Modal
  let nameOverlay = null;
  let nameForm = null;
  let nameTitleEl = null;
  let nameInputEl = null;
  let nameSubmitHandler = null;

  const closeNameModal = () => {
    if (nameOverlay) nameOverlay.style.display = 'none';
    nameSubmitHandler = null;
  };

  const openNameModal = ({ titleKey, initialValue = '', onSubmit }) => {
    if (!nameOverlay) {
      nameOverlay = document.createElement('div');
      nameOverlay.id = 'stheno-name-modal';
      nameOverlay.className = 'modal-overlay';
      nameOverlay.setAttribute('role', 'dialog');
      nameOverlay.setAttribute('aria-modal', 'true');
      nameOverlay.innerHTML = `
        <form class="modal-box">
          <h2 class="modal-title"></h2>
          <input type="text" class="stheno-input" required>
          <div class="actions-row">
            <button type="button" class="stheno-btn stheno-btn-secondary" data-action="cancel"></button>
            <button type="submit" class="stheno-btn stheno-btn-primary" data-action="save"></button>
          </div>
        </form>
      `;
      nameForm = nameOverlay.querySelector('form');
      nameTitleEl = nameOverlay.querySelector('.modal-title');
      nameInputEl = nameOverlay.querySelector('input');
      nameOverlay.querySelector('[data-action="cancel"]').addEventListener('click', closeNameModal);
      nameOverlay.addEventListener('click', (e) => { if (e.target === nameOverlay) closeNameModal(); });
      nameForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const val = nameInputEl.value.trim();
        if (!val || !nameSubmitHandler) return;
        const ok = await nameSubmitHandler(val);
        if (ok !== false) closeNameModal();
      });
      document.body.appendChild(nameOverlay);
    }

    nameTitleEl.textContent = t(titleKey);
    nameInputEl.placeholder = t('modal.name_placeholder');
    nameInputEl.value = initialValue;
    nameOverlay.querySelector('[data-action="cancel"]').textContent = t('common.cancel');
    nameOverlay.querySelector('[data-action="save"]').textContent = t('common.save');
    nameSubmitHandler = onSubmit;
    nameOverlay.style.display = 'flex';
    nameInputEl.focus();
  };

  // Shared Delete Confirm Modal
  let confirmOverlay = null;
  let confirmHandler = null;

  const closeConfirmModal = () => {
    if (confirmOverlay) confirmOverlay.style.display = 'none';
    confirmHandler = null;
  };

  const openConfirmModal = ({ onConfirm }) => {
    if (!confirmOverlay) {
      confirmOverlay = document.createElement('div');
      confirmOverlay.id = 'stheno-confirm-modal';
      confirmOverlay.className = 'modal-overlay';
      confirmOverlay.setAttribute('role', 'dialog');
      confirmOverlay.setAttribute('aria-modal', 'true');
      confirmOverlay.innerHTML = `
        <div class="modal-box">
          <h2 class="modal-title"></h2>
          <div class="actions-row">
            <button type="button" class="stheno-btn stheno-btn-secondary" data-action="back"></button>
            <button type="button" class="stheno-btn stheno-btn-primary btn-with-icon" data-action="confirm">
              <span data-stheno-icon="trash" data-icon-class="btn-icon"></span>
              <span class="confirm-label"></span>
            </button>
          </div>
        </div>
      `;
      hydrateIcons(confirmOverlay);
      confirmOverlay.querySelector('[data-action="back"]').addEventListener('click', closeConfirmModal);
      confirmOverlay.addEventListener('click', (e) => { if (e.target === confirmOverlay) closeConfirmModal(); });
      confirmOverlay.querySelector('[data-action="confirm"]').addEventListener('click', async () => {
        const fn = confirmHandler;
        closeConfirmModal();
        if (fn) await fn();
      });
      document.body.appendChild(confirmOverlay);
    }

    confirmOverlay.querySelector('.modal-title').textContent = t('modal.sure');
    confirmOverlay.querySelector('[data-action="back"]').textContent = t('nav.back');
    confirmOverlay.querySelector('.confirm-label').textContent = t('common.delete');
    confirmHandler = onConfirm;
    confirmOverlay.style.display = 'flex';
  };

  document.addEventListener('DOMContentLoaded', () => hydrateIcons());

  window.SthenoUI = {
    ICONS,
    hydrateIcons,
    computeContextMenuPos,
    openNameModal,
    closeNameModal,
    openConfirmModal,
    closeConfirmModal
  };
})();