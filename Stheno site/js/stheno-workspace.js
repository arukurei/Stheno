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
   * Синхронизация центрального вьюпорта с состоянием текущего режима
   */
  const syncViewportState = (modeKey) => {
    const viewport = document.getElementById('ws-editor-viewport');
    const bar = document.getElementById('ws-prompt-bar');
    if (!viewport || !bar) return;

    if (modeKey === 'stheno') {
      const isNew = MODE_STATE_STORE.stheno.activeChatId === 'new';
      viewport.classList.toggle('has-file-open', !isNew);
      bar.classList.add('has-file'); // Ввод открыт всегда
    } else {
      const hasActive = Boolean(MODE_STATE_STORE[modeKey].activeFileId);
      viewport.classList.toggle('has-file-open', hasActive);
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
   * Автоматический рендеринг списков опций селекторов правой панели из конфига
   */
  const renderDropdownOptions = () => {
    const opts = window.STHENO_CONFIG?.generationOptions;
    if (!opts) return;

    const populateMenu = (wrapperId, items, defaultVal) => {
      const wrapper = document.getElementById(wrapperId);
      if (!wrapper) return;
      const menu = wrapper.querySelector('.ws-dropdown-menu');
      const valSpan = wrapper.querySelector('.ws-select-value');
      if (!menu) return;

      if (valSpan && defaultVal) valSpan.textContent = defaultVal;

      menu.innerHTML = items.map(item => `
        <button type="button" class="ws-dropdown-item ${item === defaultVal ? 'is-selected' : ''}"
                onclick="window.selectOption('${wrapperId}', '${item}')">
          ${item}
        </button>
      `).join('');
    };

    populateMenu('dropdown-lang', opts.languages, 'English');
    populateMenu('dropdown-style', opts.styles, 'default');
    populateMenu('dropdown-tone', opts.tones, 'default');
    populateMenu('dropdown-view', opts.views, 'default');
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
              <button type="button" class="ws-add-file-btn" title="Створити новий файл глави" aria-label="Add file">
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
            ${node.isCanon ? '<span class="ws-canon-star">★</span>' : ''}
            <span>${node.name}</span>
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

  /**
   * Надежный дефокус: клик строго по самой темной области (фон --surface-4)
   * снимает фокус с файла и закрывает документ
   */
  document.addEventListener('click', (e) => {
    // Игнорируем клики внутри карточек, меню, кнопок и инпутов
    const isInsideCard = e.target.closest('.hatched-card') ||
                         e.target.closest('.ws-md-editor-card') ||
                         e.target.closest('.context-menu') ||
                         e.target.closest('.modal-overlay') ||
                         e.target.closest('.ws-prompt-dock');

    if (!isInsideCard) {
      defocusCurrentMode();
    }
  });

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

  // Глобальный клик закрытия меню
  document.addEventListener('click', (e) => {
    const ctx = document.getElementById('ws-context-menu');
    if (ctx) ctx.style.display = 'none';
    if (!e.target.closest('.ws-dropdown-wrapper')) {
      document.querySelectorAll('.ws-dropdown-wrapper').forEach(w => w.classList.remove('is-open'));
    }
    if (!e.target.closest('.ws-mode-selector-wrap')) {
      document.getElementById('mode-selector-wrap')?.classList.remove('is-open');
    }
  });

  document.addEventListener('DOMContentLoaded', renderAllTrees);
})();