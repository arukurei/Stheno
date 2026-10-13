/**
 * STHENO WORKSPACE ENGINE — ДЕЦЕНТРАЛИЗОВАННЫЙ МЕНЕДЖЕР ФОКУСА И РЕЖИМОВ
 */
(() => {
  let activeContextTarget = null;

  // 1. ПАМЯТЬ ФОКУСА ДЛЯ КАЖДОГО РЕЖИМА
  // Изначально Chapters и Lore без фокуса (null). Stheno ожидает нового чата ('new').
  const MODE_STATE_STORE = {
    chapters: { activeFileId: null },
    lore:     { activeFileId: null },
    stheno:   { activeChatId: 'new' }
  };

  const WORKSPACE_MODES = {
    chapters: {
      label: 'new',
      accentColor: 'var(--heading-3)',
      accentBg: 'var(--callout-orange-bg)'
    },
    lore: {
      label: 'lore',
      accentColor: 'var(--heading-5)',
      accentBg: 'var(--callout-blue-bg)'
    },
    stheno: {
      label: 'stheno',
      accentColor: 'var(--heading-1)',
      accentBg: 'var(--callout-red-bg)'
    }
  };

  /**
   * Синхронизация центрального вьюпорта с состоянием текущего режима.
   * Поведение ввода определяется параметром lock_type из STHENO_CONFIG.modes:
   * lock_type !== 'file' -> поле ввода активно всегда (Lore, Stheno).
   */
  const syncViewportState = (modeKey) => {
    const viewport = document.getElementById('ws-editor-viewport');
    const bar = document.getElementById('ws-prompt-bar');
    if (!viewport || !bar) return;

    const modeConfig = window.STHENO_CONFIG?.modes?.[modeKey];
    const lockType = modeConfig?.settings?.lock_type || 'file';
    const isAlwaysInputMode = lockType !== 'file';

    if (modeKey === 'stheno') {
      const isNew = MODE_STATE_STORE.stheno.activeChatId === 'new';
      viewport.classList.toggle('has-file-open', !isNew);
    } else {
      const hasActive = Boolean(MODE_STATE_STORE[modeKey].activeFileId);
      viewport.classList.toggle('has-file-open', hasActive);
    }

    // Если lock_type папочный или чатовый (не file) — ввод открыт всегда
    if (isAlwaysInputMode) {
      bar.classList.add('has-file');
    } else {
      const hasActive = Boolean(MODE_STATE_STORE[modeKey]?.activeFileId);
      bar.classList.toggle('has-file', hasActive);
    }
  };

  /**
   * Снятие фокуса с файла (дефокус при клике в пустое место)
   */
  const defocusCurrentMode = () => {
    const layout = document.getElementById('workspace-layout');
    const currentMode = layout?.getAttribute('data-mode') || 'chapters';

    if (currentMode === 'chapters' || currentMode === 'lore') {
      MODE_STATE_STORE[currentMode].activeFileId = null;
      document.querySelectorAll('.ws-file-pill').forEach(el => {
        el.classList.remove('is-canon-active', 'is-lore-active');
      });
      syncViewportState(currentMode);
    }
  };

  /**
   * Рендеринг деревьев из реестра данных STHENO_TREE_DATA
   */
  const renderAllTrees = () => {
    if (!window.STHENO_TREE_DATA) return;

    // 1. Chapters
    const chaptersContainer = document.getElementById('tree-view-chapters');
    if (chaptersContainer) {
      chaptersContainer.innerHTML = renderFolderNodes(window.STHENO_TREE_DATA.chapters, 'chapters');
    }

    // 2. Lore
    const loreContainer = document.getElementById('tree-lore-content');
    if (loreContainer) {
      loreContainer.innerHTML = renderFolderNodes(window.STHENO_TREE_DATA.lore, 'lore');
    }

    // 3. Stheno
    const sthenoContainer = document.getElementById('stheno-chat-list');
    if (sthenoContainer) {
      sthenoContainer.innerHTML = window.STHENO_TREE_DATA.stheno.map(c => `
        <button type="button" class="ws-chat-item-btn" id="chat-${c.id}"
                oncontextmenu="window.openContextMenu(event, '${c.id}', 'chat')"
                onclick="window.activateChatSession('${c.id}')">
          ${c.title}
        </button>
      `).join('');
    }

    // Рендерим статус диска и выпадающие списки из STHENO_CONFIG
    renderDiskWidget();
    renderDropdownOptions();

    // При старте синхронизируем дефолтный режим
    syncViewportState('chapters');
  };

  /**
   * Универсальный расчет и рендеринг плашки диска из конфига
   */
  const renderDiskWidget = () => {
    const config = window.STHENO_CONFIG?.diskQuota;
    if (!config) return;

    const used = config.usedMB;
    const total = config.totalMB;
    const percent = Math.min(100, Math.round((used / total) * 100));

    // Форматирование общего объема: если >= 1024 MB — выводим в GB
    const totalDisplayValue = total >= 1024 ? (total / 1024).toFixed(0) : total;
    const totalUnit = total >= 1024 ? 'GB' : 'MB';

    const diskWidget = document.getElementById('workspace-disk-status');
    if (diskWidget) {
      diskWidget.innerHTML = `
        <span class="disk-label">DISK :</span>
        <span class="disk-value" id="disk-used">${used}</span><span class="disk-unit">MB</span>
        <span class="disk-sep">/</span>
        <span class="disk-value" id="disk-total">${totalDisplayValue}</span><span class="disk-unit">${totalUnit}</span>
        <span class="disk-badge" id="disk-percent">(${percent}%)</span>
      `;
    }
  };

  /**
   * ДИНАМИЧЕСКИЙ РЕНДЕРИНГ СЕЛЕКТОРА
   * Генерирует универсальную HTML-разметку выпадающего списка
   */
  const buildDropdownHtml = (id, label, items, activeValue) => {
    const optionsHtml = items.map(item => `
      <button type="button" class="ws-dropdown-item ${item === activeValue ? 'is-selected' : ''}"
              onclick="window.selectOption('${id}', '${item}')">
        ${item}
      </button>
    `).join('');

    return `
      <div class="ws-field-group">
        <label class="ws-field-label">${label}</label>
        <div class="ws-dropdown-wrapper" id="${id}">
          <button type="button" class="ws-select-pill-btn" onclick="window.toggleDropdown('${id}')" aria-expanded="false">
            <span class="ws-select-value">${activeValue}</span>
            <svg class="ws-pill-chevron" viewBox="0 0 24 24" aria-hidden="true">
              <polyline points="6 9 12 15 18 9"></polyline>
            </svg>
          </button>
          <div class="ws-dropdown-menu" role="listbox">
            ${optionsHtml}
          </div>
        </div>
      </div>
    `;
  };

  /**
   * СХЕМАТИЧЕСКИЙ ДВИЖОК ПРАВОЙ ПАНЕЛИ
   * Читает input_schema: если поле есть в схеме — строит селектор, если нет — удаляет.
   */
  const renderDropdownOptions = () => {
    const cfg = window.STHENO_CONFIG;
    if (!cfg || !cfg.input_schema) return;

    // 1. Компактный селектор модели в верхней карточке
    const modelContainer = document.getElementById('model-selector-container');
    if (modelContainer && cfg.models && cfg.input_schema.model) {
      modelContainer.innerHTML = buildDropdownHtml(
        'dropdown-model',
        'Model',
        cfg.models,
        cfg.input_schema.model
      );
    }

    // 2. Универсальные параметры генерации в нижней карточке
    const paramsContainer = document.getElementById('ws-dynamic-params');
    if (!paramsContainer) return;

    let html = '';
    const schema = cfg.input_schema;

    // Маппинг ключей схемы к справочникам и отображаемым названиям
    const schemaMap = {
      lang: {
        label: 'Language',
        getItems: () => typeof cfg.languages === 'object' && !Array.isArray(cfg.languages)
          ? Object.keys(cfg.languages)
          : cfg.languages
      },
      style: {
        label: 'Style',
        getItems: () => typeof cfg.styles === 'object' && !Array.isArray(cfg.styles)
          ? Object.keys(cfg.styles)
          : cfg.styles
      },
      tone: {
        label: 'Tone',
        getItems: () => cfg.tones
      },
      view: {
        label: 'View',
        getItems: () => cfg.views
      }
    };

    // Проходим строго по полям, объявленным в input_schema
    Object.keys(schema).forEach(key => {
      if (key === 'model') return; // Модель уже отрендерена в своей секции
      const meta = schemaMap[key];
      if (meta && meta.getItems()) {
        const items = meta.getItems();
        const activeVal = schema[key];
        html += buildDropdownHtml(`dropdown-${key}`, meta.label, items, activeVal);
      }
    });

    paramsContainer.innerHTML = html;
  };

  const renderFolderNodes = (nodes, mode) => {
    return nodes.map(node => {
      if (node.type === 'folder') {
        const hasPlus = mode === 'chapters';
        const childrenHtml = node.children && node.children.length
          ? `<div class="ws-tree-branch" id="branch-${node.id}" style="${node.isOpen ? '' : 'display: none;'}">
              ${renderFolderNodes(node.children, mode)}
             </div>`
          : '';

        return `
          <div class="ws-folder-pill ${node.isOpen ? '' : 'is-collapsed'}" id="pill-${node.id}"
               oncontextmenu="window.openContextMenu(event, '${node.id}', 'folder')">
            <button type="button" class="ws-folder-toggle-btn" onclick="window.toggleTreeNode('${node.id}')" aria-expanded="${node.isOpen}">
              <svg class="ws-folder-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"></polyline></svg>
              <span>${node.name}</span>
            </button>
            ${hasPlus ? `
              <button type="button" class="ws-add-file-btn" title="Create chapter file" aria-label="Create chapter file" data-i18n-title="tree.add_chapter_file">
                <svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
              </button>
            ` : ''}
          </div>
          ${childrenHtml}
        `;
      } else {
        return `
          <div class="ws-file-pill" id="file-${node.id}"
               oncontextmenu="window.openContextMenu(event, '${node.id}', 'file')"
               onclick="window.selectFileNode('${node.id}', '${mode}')">
            <span class="ws-file-name">${node.name}</span>
            ${node.isCanon ? '<span class="ws-canon-star" aria-label="canon">★</span>' : ''}
          </div>
        `;
      }
    }).join('');
  };

  // -------------------------------------------------------------------------
  // ГЛОБАЛЬНЫЕ МЕТОДЫ ДЛЯ HTML
  // -------------------------------------------------------------------------
  window.toggleTreeNode = (folderId) => {
    const pill = document.getElementById(`pill-${folderId}`);
    const branch = document.getElementById(`branch-${folderId}`);
    if (!pill) return;
    const isCollapsed = pill.classList.toggle('is-collapsed');
    if (branch) branch.style.display = isCollapsed ? 'none' : 'flex';
  };

  window.selectFileNode = (fileId, mode) => {
    // Запоминаем фокус для этого режима
    MODE_STATE_STORE[mode].activeFileId = fileId;

    document.querySelectorAll('.ws-file-pill').forEach(el => {
      el.classList.remove('is-canon-active', 'is-lore-active');
    });

    const target = document.getElementById(`file-${fileId}`);
    if (target) {
      target.classList.add(mode === 'chapters' ? 'is-canon-active' : 'is-lore-active');
    }

    syncViewportState(mode);
  };

  window.setPromptMode = (modeKey) => {
    const mode = WORKSPACE_MODES[modeKey];
    if (!mode) return;

    const layout = document.getElementById('workspace-layout');
    const bar = document.getElementById('ws-prompt-bar');
    const label = document.getElementById('mode-pill-label');
    const wrap = document.getElementById('mode-selector-wrap');

    if (layout) layout.setAttribute('data-mode', modeKey);
    if (label) label.textContent = mode.label;

    if (bar) {
      bar.style.setProperty('--bar-accent', mode.accentColor);
      bar.style.setProperty('--bar-accent-bg', mode.accentBg);
    }

    document.querySelectorAll('.ws-mode-menu-item').forEach(item => {
      item.classList.toggle('is-active', item.getAttribute('data-mode-item') === modeKey);
    });

    if (wrap) {
      wrap.classList.remove('is-open');
      const btn = wrap.querySelector('.ws-mode-pill-btn');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }

    // Восстанавливаем подсветку сохраненного фокуса в дереве
    if (modeKey === 'chapters' || modeKey === 'lore') {
      const savedFileId = MODE_STATE_STORE[modeKey].activeFileId;
      document.querySelectorAll('.ws-file-pill').forEach(el => {
        el.classList.remove('is-canon-active', 'is-lore-active');
      });
      if (savedFileId) {
        const target = document.getElementById(`file-${savedFileId}`);
        if (target) target.classList.add(modeKey === 'chapters' ? 'is-canon-active' : 'is-lore-active');
      }
    } else if (modeKey === 'stheno') {
      const activeChat = MODE_STATE_STORE.stheno.activeChatId;
      const newBtn = document.getElementById('stheno-new-btn');
      document.querySelectorAll('.ws-chat-item-btn').forEach(btn => btn.classList.remove('is-active'));

      if (activeChat === 'new' && newBtn) {
        newBtn.classList.add('is-active');
      } else if (activeChat) {
        const target = document.getElementById(`chat-${activeChat}`);
        if (target) target.classList.add('is-active');
      }
    }

    // Восстанавливаем сохраненное состояние центра
    syncViewportState(modeKey);
  };

  window.activateNewChat = () => {
    MODE_STATE_STORE.stheno.activeChatId = 'new';
    const newBtn = document.getElementById('stheno-new-btn');
    if (newBtn) newBtn.classList.add('is-active');

    document.querySelectorAll('.ws-chat-item-btn').forEach(btn => {
      btn.classList.remove('is-active');
    });

    syncViewportState('stheno');
  };

  window.activateChatSession = (chatId) => {
    MODE_STATE_STORE.stheno.activeChatId = chatId;
    const newBtn = document.getElementById('stheno-new-btn');
    if (newBtn) newBtn.classList.remove('is-active');

    document.querySelectorAll('.ws-chat-item-btn').forEach(btn => {
      btn.classList.remove('is-active');
    });

    const target = document.getElementById(`chat-${chatId}`);
    if (target) target.classList.add('is-active');

    syncViewportState('stheno');
  };

  // Контекстное меню и дропдауны
  window.toggleModeSelector = (e) => {
    e.stopPropagation();
    const wrap = document.getElementById('mode-selector-wrap');
    if (wrap) wrap.classList.toggle('is-open');
  };

  window.toggleDropdown = (wrapperId) => {
    const target = document.getElementById(wrapperId);
    const isOpen = target?.classList.contains('is-open');
    document.querySelectorAll('.ws-dropdown-wrapper').forEach(w => w.classList.remove('is-open'));
    if (!isOpen && target) target.classList.add('is-open');
  };

  window.selectOption = (wrapperId, value) => {
    const wrapper = document.getElementById(wrapperId);
    if (!wrapper) return;
    const valueSpan = wrapper.querySelector('.ws-select-value');
    if (valueSpan) valueSpan.textContent = value;
    wrapper.querySelectorAll('.ws-dropdown-item').forEach(item => {
      item.classList.toggle('is-selected', item.textContent.trim() === value);
    });
    wrapper.classList.remove('is-open');
  };

  window.openContextMenu = (e, targetId, itemType) => {
    e.preventDefault();
    e.stopPropagation();
    activeContextTarget = { id: targetId, type: itemType };
    const menu = document.getElementById('ws-context-menu');
    const canonBtn = document.getElementById('ctx-canonize-btn');
    if (canonBtn) canonBtn.style.display = itemType === 'file' ? 'flex' : 'none';
    if (menu) {
      menu.style.display = 'flex';
      menu.style.left = e.pageX + 10 + 'px';
      menu.style.top = e.pageY - 10 + 'px';
    }
  };

  window.triggerDeleteModal = () => {
    document.getElementById('ws-context-menu').style.display = 'none';
    document.getElementById('ws-delete-modal').style.display = 'flex';
  };
  window.closeDeleteModal = () => document.getElementById('ws-delete-modal').style.display = 'none';
  window.confirmDeleteItem = () => {
    window.closeDeleteModal();
    alert(`Deleted item: ${activeContextTarget?.id}`);
  };
  window.handleRenameItem = () => {
    document.getElementById('ws-context-menu').style.display = 'none';
    const name = prompt('New name:');
    if (name) alert(`Renamed: ${name}`);
  };
  window.handleCanonizeItem = () => {
    document.getElementById('ws-context-menu').style.display = 'none';
    alert('Marked as canon ★');
  };
  window.handleCopyItem = () => {
    document.getElementById('ws-context-menu').style.display = 'none';
    alert('Copied');
  };

  /**
   * ЕДИНЫЙ КООРДИНАТОР КЛИКА (DISMISS-FIRST + УНИВЕРСАЛЬНАЯ ЗАЩИТА ФОКУСА ИНПУТОВ):
   * Браузер переносит фокус с инпута на mousedown (до наступления click).
   * Запоминаем состояние фокуса на фазе перехвата mousedown для любого input / textarea.
   */
  let hadInputFocusBeforeClick = false;

  document.addEventListener('mousedown', () => {
    const active = document.activeElement;
    hadInputFocusBeforeClick = Boolean(active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA'));
  }, true);

  document.addEventListener('click', (e) => {
    const ctx = document.getElementById('ws-context-menu');
    const isCtxOpen = ctx && ctx.style.display === 'flex';
    const openDropdowns = document.querySelectorAll('.ws-dropdown-wrapper.is-open');
    const modeWrap = document.getElementById('mode-selector-wrap');
    const isModeOpen = modeWrap && modeWrap.classList.contains('is-open');

    const clickedOutsideAnyInput = !e.target.closest('input, textarea');
    const shouldAbsorbInputDismiss = hadInputFocusBeforeClick && clickedOutsideAnyInput;
    hadInputFocusBeforeClick = false; // сбрасываем флаг для следующего клика

    const hadAnyMenuOpen = isCtxOpen || openDropdowns.length > 0 || isModeOpen;

    // 1. Закрываем все открытые оверлеи
    if (ctx) ctx.style.display = 'none';
    if (!e.target.closest('.ws-dropdown-wrapper')) {
      openDropdowns.forEach(w => w.classList.remove('is-open'));
    }
    if (!e.target.closest('.ws-mode-selector-wrap') && modeWrap) {
      modeWrap.classList.remove('is-open');
    }

    // 2. Если мы только что сняли фокус с любого поля ввода — поглощаем клик целиком, файл не закрываем!
    if (shouldAbsorbInputDismiss) {
      return;
    }

    // 3. Если было открыто хоть одно меню — клик только погасил его, файл не трогаем
    if (hadAnyMenuOpen) {
      return;
    }

    // 4. Обычный дефокус: только вторым осознанным кликом по пустой области фона
    const isInsideCard = e.target.closest('.hatched-card') ||
                         e.target.closest('.ws-md-editor-card') ||
                         e.target.closest('.context-menu') ||
                         e.target.closest('.modal-overlay') ||
                         e.target.closest('.ws-prompt-dock');

    if (!isInsideCard) {
      defocusCurrentMode();
    }
  });

  document.addEventListener('DOMContentLoaded', renderAllTrees);
})();