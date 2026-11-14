// ==========================================
// STHENO TOAST ENGINE
// ==========================================
/** Підтримує типи: 'error', 'success', 'warning', 'info' */
(() => {
  let container = null;

  window.showToast = (type, titleKey, messageKey, duration = 4000) => {
    // 1. Init
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      document.body.appendChild(container);
    }

    // 2. Get localization text
    const title = window.t ? window.t(titleKey) : titleKey;
    const message = window.t ? window.t(messageKey) : messageKey;

    // 3. Create DOM element
    const toast = document.createElement('div');
    toast.className = `stheno-toast ${type}`;

    toast.innerHTML = `
      <span class="toast-title">${title}</span>
      <span class="toast-message">${message}</span>
    `;

    container.appendChild(toast);

    // 4. Timer kill
    setTimeout(() => {
      // Фиксируем текущую высоту в px, чтобы CSS transition плавно сжал её до 0 без скачка
      toast.style.height = `${toast.offsetHeight}px`;
      toast.offsetHeight;
      toast.classList.add('hiding');
      setTimeout(() => toast.remove(), 360);
    }, duration);
  };
})();