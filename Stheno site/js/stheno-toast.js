// ==========================================
// STHENO TOAST ENGINE
// ==========================================
(() => {
  let container = null;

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
    toast.innerHTML = `
      <span class="toast-title">${title}</span>
      <span class="toast-message">${message}</span>
    `;

    container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('hiding');
      setTimeout(() => toast.remove(), 460);
    }, duration);
  };
})();