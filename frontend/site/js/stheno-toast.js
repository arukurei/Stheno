// ==========================================
// STHENO TOAST ENGINE
// ==========================================
(() => {
  let container = null;
  let queueUntil = 0;
  const TOAST_STEP_MS = 1500;

  /** Shows a toast notification with staggered dismissal so stacked toasts disappear sequentially */
  window.showToast = (type, titleKey, messageKey, duration = 3500) => {
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      document.body.appendChild(container);
    }

    const title = window.t ? window.t(titleKey) : titleKey;
    const message = window.t ? window.t(messageKey) : messageKey;

    const toast = document.createElement('div');
    toast.className = `stheno-toast ${type}`;

    const titleEl = document.createElement('span');
    titleEl.className = 'toast-title';
    titleEl.textContent = title;

    const msgEl = document.createElement('span');
    msgEl.className = 'toast-message';
    msgEl.textContent = message;

    toast.appendChild(titleEl);
    toast.appendChild(msgEl);
    container.appendChild(toast);

    const now = Date.now();
    const baseMs = Number.isFinite(Number(duration)) && Number(duration) > 0 ? Number(duration) : 3500;
    const endAt = Math.max(queueUntil + TOAST_STEP_MS, now + baseMs);
    queueUntil = endAt;
    const hideDelay = Math.max(baseMs, endAt - now);

    setTimeout(() => {
      toast.classList.add('hiding');
      setTimeout(() => toast.remove(), 460);
    }, hideDelay);
  };
})();