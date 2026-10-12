class SthenoFooter extends HTMLElement {
  connectedCallback() {
    this.innerHTML = `
      <style>
        stheno-footer {
          display: block;
          width: 100%;
        }

        /* Точний контейнер з вашого еталонного файлу */
        .panel-footer-row {
          display: flex;
          align-items: center;
          gap: 1.7rem;
          width: 100%;
          position: relative;
          margin-top: 1.25rem;
          box-sizing: border-box;
        }

        /* Кругла кнопка (?) — строго Рівень 5 (#303236), 100% ідентична кнопкам Login/Register */
        .help-btn {
          width: 39px;
          height: 36px;
          flex-shrink: 0;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-weight: 700;
          font-size: 1.3rem;
          border-radius: 50%;
          background-color: #303236;
          border: 1.5px solid #17191c;
          color: var(--text-primary);
          cursor: pointer;
          outline: none;
          user-select: none;
          transform: none !important;
          transition: background-color 0.15s ease, color 0.15s ease;
          margin-left: 13px;
          box-sizing: border-box;
        }

        /* Блокування паразитного ховеру для футера */
        body.no-hover .help-btn:hover {
          background-color: #303236 !important;
        }
        body.no-hover .lang-trigger-btn:not(.active):hover {
          background-color: #2b2e34 !important;
        }

        .help-btn:hover {
          background-color: #3a3e46;
          color: #ffffff;
          transform: none !important;
        }

        /* Контейнер селектора */
        .custom-select-container {
          position: relative;
          flex-grow: 1;
          margin-right: 13px;
        }

        /* Селектор мови: 1. Звичайний стан — #2b2e34 */
        .lang-trigger-btn {
          width: 100%;
          height: 45px;
          background-color: #2b2e34;
          border: 1.5px solid #17191c;
          border-radius: 12px;
          padding: 0 1rem;
          font-size: 0.95rem;
          font-weight: 700;
          font-family: inherit;
          color: var(--text-primary);
          cursor: pointer;
          outline: none;
          display: flex;
          align-items: center;
          justify-content: space-between;
          user-select: none;
          transform: none !important;
          transition: background-color 0.15s ease;
          box-sizing: border-box;
        }

        /* 2. Hover — #353941 */
        .lang-trigger-btn:hover {
          background-color: #353941;
          color: #ffffff;
        }

        /* 3. Відкрите меню — фіксується РІВНО в кольорі hover (#353941) з чорним контуром */
        .lang-trigger-btn.active {
          background-color: #353941 !important;
          border-color: #17191c !important;
          color: #ffffff !important;
        }

        .lang-label-text {
          flex-grow: 1;
          text-align: center;
          padding-left: 14px;
        }

        .lang-arrows {
          display: flex;
          flex-direction: column;
          gap: 0px;
          color: var(--text-muted);
          pointer-events: none;
        }

        .lang-arrows svg {
          width: 18px;
          height: 18px;
          fill: currentColor;
        }

        .lang-arrows svg:last-child {
          margin-top: -6px;
        }

        .dropdown-backdrop {
          display: none;
          position: fixed;
          inset: 0;
          z-index: 80;
          background: transparent;
        }

        .dropdown-backdrop.active {
          display: block;
        }

        /* Спливаюче вікно строго ВГОРУ */
        .lang-dropdown-menu {
          display: none;
          position: absolute;
          bottom: calc(100% + 8px);
          left: 0;
          width: 100%;
          background-color: #1e2023;
          border: 1.5px solid var(--surface-border);
          border-radius: 14px;
          padding: 6px;
          box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255,255,255,0.04);
          z-index: 90;
          max-height: 196px;
          overflow-y: auto;
          box-sizing: border-box;
        }

        .lang-dropdown-menu.active {
          display: block;
        }

        .lang-dropdown-menu::-webkit-scrollbar {
          width: 5px;
        }
        .lang-dropdown-menu::-webkit-scrollbar-track {
          background: transparent;
        }
        .lang-dropdown-menu::-webkit-scrollbar-thumb {
          background: var(--surface-border);
          border-radius: 4px;
        }

        .lang-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          width: 100%;
          padding: 0.55rem 0.85rem;
          border-radius: 8px;
          border: none;
          background: transparent;
          color: var(--text-muted);
          font-size: 0.95rem;
          font-weight: 600;
          font-family: inherit;
          cursor: pointer;
          text-align: left;
          outline: none;
          user-select: none;
          transition: background-color 0.1s ease, color 0.1s ease;
          box-sizing: border-box;
        }

        .lang-item:hover {
          background-color: #2b2e34;
          color: var(--text-primary);
        }

        .lang-item.selected {
          background-color: #32353b;
          color: var(--text-primary);
        }

        .lang-checkmark {
          font-size: 1rem;
          line-height: 1;
          opacity: 0;
        }

        .lang-item.selected .lang-checkmark {
          opacity: 1;
        }

        @media (max-width: 480px) {
          .help-btn {
            margin-left: 0;
          }
          .custom-select-container {
            margin-right: 0;
          }
          .panel-footer-row {
            gap: 0.75rem;
          }
        }
      </style>

      <div class="panel-footer-row">
        <button type="button" class="help-btn" title="Help" aria-label="Help">?</button>

        <div class="custom-select-container">
          <button type="button" class="lang-trigger-btn" aria-haspopup="listbox" aria-expanded="false">
            <span class="lang-label-text">English</span>
            <div class="lang-arrows" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M12 8l-6 6 1.41 1.41L12 10.83l4.59 4.58L18 14z"/></svg>
              <svg viewBox="0 0 24 24"><path d="M16.59 8.59L12 13.17 7.41 8.59 6 10l6 6 6-6z"/></svg>
            </div>
          </button>

          <div class="lang-dropdown-menu" role="listbox">
            <button type="button" class="lang-item selected" data-value="en" role="option" aria-selected="true">
              <span>English</span>
              <span class="lang-checkmark">✓</span>
            </button>
            <button type="button" class="lang-item" data-value="uk" role="option" aria-selected="false">
              <span>Українська</span>
              <span class="lang-checkmark">✓</span>
            </button>
            <button type="button" class="lang-item" data-value="ru" role="option" aria-selected="false">
              <span>Русский</span>
              <span class="lang-checkmark">✓</span>
            </button>
            <button type="button" class="lang-item" data-value="de" role="option" aria-selected="false">
              <span>Deutsch</span>
              <span class="lang-checkmark">✓</span>
            </button>
            <button type="button" class="lang-item" data-value="fr" role="option" aria-selected="false">
              <span>Français</span>
              <span class="lang-checkmark">✓</span>
            </button>
            <button type="button" class="lang-item" data-value="es" role="option" aria-selected="false">
              <span>Español</span>
              <span class="lang-checkmark">✓</span>
            </button>
            <button type="button" class="lang-item" data-value="pl" role="option" aria-selected="false">
              <span>Polski</span>
              <span class="lang-checkmark">✓</span>
            </button>
          </div>
        </div>
      </div>
      <div class="dropdown-backdrop"></div>
    `;

    this.initLogic();
  }

  initLogic() {
    const trigger = this.querySelector('.lang-trigger-btn');
    const menu = this.querySelector('.lang-dropdown-menu');
    const backdrop = this.querySelector('.dropdown-backdrop');
    const label = this.querySelector('.lang-label-text');
    const items = this.querySelectorAll('.lang-item');

    const open = () => {
      trigger.classList.add('active');
      menu.classList.add('active');
      backdrop.classList.add('active');
      trigger.setAttribute('aria-expanded', 'true');
    };

    const close = () => {
      trigger.classList.remove('active');
      menu.classList.remove('active');
      backdrop.classList.remove('active');
      trigger.setAttribute('aria-expanded', 'false');
    };

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      menu.classList.contains('active') ? close() : open();
    });

    backdrop.addEventListener('click', close);

    // Функція тимчасового блокування ховеру до першого фізичного руху миші
    const lockHoverUntilMove = () => {
      document.body.classList.add('no-hover');
      const onMove = () => {
        document.body.classList.remove('no-hover');
        window.removeEventListener('mousemove', onMove);
      };
      window.addEventListener('mousemove', onMove, { passive: true });
    };

    // Блокуємо ховер одразу при завантаженні будь-якої сторінки
    lockHoverUntilMove();

    items.forEach(item => {
      item.addEventListener('click', () => {
        items.forEach(i => {
          i.classList.remove('selected');
          i.setAttribute('aria-selected', 'false');
        });
        item.classList.add('selected');
        item.setAttribute('aria-selected', 'true');

        const langName = item.querySelector('span:first-child').textContent;
        label.textContent = langName;

        trigger.blur(); // Знімаємо фокус з кнопки
        close();

        // Блокуємо ховер після вибору мови до першого руху миші
        lockHoverUntilMove();
      });
    });
  }
}

customElements.define('stheno-footer', SthenoFooter);