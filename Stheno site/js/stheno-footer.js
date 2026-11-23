// ==========================================
// STHENO FOOTER COMPONENT
// ==========================================
class SthenoFooter extends HTMLElement {
  /** Renders the component HTML and initializes event listeners */
  connectedCallback() {
    const langs = window.getAvailableLanguages?.() || [];
    const savedCode = localStorage.getItem('stheno_lang') || 'en';
    const current = langs.find(l => l.code === savedCode) || langs[0];

    const optionsHtml = langs.map(l => `
      <button type="button" class="stheno-dropdown-item lang-item ${l.code === current?.code ? 'selected' : ''}" data-code="${l.code}" role="option" aria-selected="${l.code === current?.code}">
        <span>${l.name}</span>
        <span class="lang-checkmark">✓</span>
      </button>
    `).join('');

    this.innerHTML = `
      <div class="panel-footer-row">
        <button type="button" class="footer-help-btn" data-i18n-title="common.help" data-i18n-aria="common.help">?</button>
        <div class="footer-select-container">
          <button type="button" class="lang-trigger-btn" aria-haspopup="listbox" aria-expanded="false">
            <span class="lang-label-text">${current?.name || ''}</span>
            <svg class="lang-chevron" viewBox="0 0 24 24" aria-hidden="true"> <polyline points="6 9 12 15 18 9"></polyline> </svg>
          </button>
          <div class="stheno-dropdown-menu lang-dropdown-menu" role="listbox"> ${optionsHtml} </div>
        </div>
      </div>
      <div class="dropdown-backdrop"></div>
    `;

    this.initEvents();
  }

  /** Binds all interactive events for the footer and language dropdown */
  initEvents() {
    const trigger = this.querySelector('.lang-trigger-btn');
    const menu = this.querySelector('.lang-dropdown-menu');
    const backdrop = this.querySelector('.dropdown-backdrop');
    const label = this.querySelector('.lang-label-text');
    const items = this.querySelectorAll('.lang-item');

    /** Toggles the dropdown menu open or closed state */
    const setOpen = (isOpen) => {
      [trigger, menu, backdrop].forEach(el => el.classList.toggle('active', isOpen));
      trigger.setAttribute('aria-expanded', String(isOpen));
    };

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      setOpen(!menu.classList.contains('active'));
    });
    backdrop.addEventListener('click', () => setOpen(false));
    items.forEach(item => {
      item.addEventListener('click', () => {
        const code = item.getAttribute('data-code');
        label.textContent = item.querySelector('span').textContent;
        setOpen(false);
        window.setAppLanguage?.(code);
      });
    });

    /** Updates UI when got language changes signal */
    document.addEventListener('stheno:lang-changed', (e) => {
      if (!e.detail) return;
      label.textContent = e.detail.name;
      items.forEach(i => i.classList.toggle('selected', i.getAttribute('data-code') === e.detail.code));
    });
  }
}

customElements.define('stheno-footer', SthenoFooter); // Custom tag registration