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

  let currentActiveModeKey = 'new';
  let currentActiveTargetFolder = 'chapters'; // Текущая открытая папка дерева (chapters, lore, stheno)

  /**
   * Динамическое получение визуальных свойств режима из YAML-манифеста.
   * Если режим не найден — используется нейтральный fallback.
   */
  const getModeVisuals = (modeKey) => {
    const cfg = window.STHENO_CONFIG || {};
    const modes = cfg.modes || {};
    const fallback = cfg.default_ui || {
      accent_color: 'var(--accent-1)',
      accent_bg: 'var(--accent-1-soft)'
    };

    const entry = modes[modeKey] || {};
    const ui = entry.ui || {};
    // Целевая папка берется из настроек пайплайна (target_folder)
    const targetFolder = entry.settings?.target_folder || (modeKey === 'stheno' ? 'stheno' : 'chapters');

    return {
      key: modeKey,
      label: ui.label || modeKey,
      targetFolder: targetFolder,
      accentColor: ui.accent_color || fallback.accent_color,
      accentBg: ui.accent_bg || fallback.accent_bg,
      availableIn: Array.isArray(ui.available_in) ? ui.available_in : null
    };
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
   * Снятие фокуса с файла (дефокус при осознанном клике по карте логотипа)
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
  window.defocusCurrentMode = defocusCurrentMode;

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
        <li>
          <button type="button" class="ws-chat-item-btn" id="chat-${c.id}"
                  oncontextmenu="window.openContextMenu(event, '${c.id}', 'chat')"
                  onclick="window.activateChatSession('${c.id}')">
            ${c.title}
          </button>
        </li>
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

    // 1. Компактный селектор модели: рендерится всегда, даже если в схеме модель пустая ""
    const modelContainer = document.getElementById('model-selector-container');
    if (modelContainer && cfg.models) {
      const activeModel = cfg.input_schema?.model || '—';
      modelContainer.innerHTML = buildDropdownHtml(
        'dropdown-model',
        'Model',
        cfg.models,
        activeModel
      );
    }

    // 2. Универсальные параметры генерации в нижней карточке
    const paramsContainer = document.getElementById('ws-dynamic-params');
    if (!paramsContainer) return;

    let html = '';
    const schema = cfg.input_schema;

    // Маппинг ключей схемы: извлекаем ключи из словарей (languages, styles, tones) или берем готовые списки (views)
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
        getItems: () => typeof cfg.tones === 'object' && !Array.isArray(cfg.tones)
          ? Object.keys(cfg.tones)
          : (cfg.tones || [])
      },
      view: {
        label: 'View',
        getItems: () => typeof cfg.views === 'object' && !Array.isArray(cfg.views)
          ? Object.keys(cfg.views)
          : (cfg.views || [])
      }
    };

    // Проходим по полям схемы: строим селекторы только для тех, у кого есть зарегистрированный справочник в schemaMap
    Object.keys(schema).forEach(key => {
      if (key === 'model') return; // Модель вынесена в верхнюю карточку
      const meta = schemaMap[key];
      if (meta && typeof meta.getItems === 'function') {
        const items = meta.getItems();
        if (!items || !items.length) return;

        // Если в Python-схеме значение 'auto' или пустое — берем первый доступный вариант
        let activeVal = schema[key];
        if (!activeVal || activeVal === 'auto' || !items.includes(activeVal)) {
          activeVal = items[0];
        }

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

  /**
   * Динамический рендеринг меню режимов с привязкой к активному дереву файлов (Target Folder).
   */
  const renderModeMenu = () => {
    const menu = document.getElementById('mode-menu-up');
    const modes = window.STHENO_CONFIG?.modes;
    if (!menu || !modes) return;

    const currentFolder = currentActiveTargetFolder;
    const currentKey = currentActiveModeKey;

    menu.innerHTML = Object.entries(modes).map(([key, _]) => {
      const visuals = getModeVisuals(key);

      // Контекстная фильтрация: режим виден, если его available_in содержит текущую открытую папку дерева
      if (visuals.availableIn) {
        const isAllowed = visuals.availableIn.includes(currentFolder);
        if (!isAllowed) return '';
      }

      const isActive = currentKey === key;
      const activeStyle = isActive
        ? `style="background-color: ${visuals.accentBg} !important; color: ${visuals.accentColor} !important; border-color: ${visuals.accentColor} !important;"`
        : '';

      return `
        <button type="button"
                class="ws-mode-menu-item ${isActive ? 'is-active' : ''}"
                data-mode-key="${key}"
                ${activeStyle}
                onclick="window.setPromptMode('${key}')">
          ${visuals.label}
        </button>
      `;
    }).filter(Boolean).join('');
  };

  window.setPromptMode = (modeKey) => {
    currentActiveModeKey = modeKey;
    const visuals = getModeVisuals(modeKey);
    const targetFolder = visuals.targetFolder; // chapters, lore или stheno
    currentActiveTargetFolder = targetFolder;

    const layout = document.getElementById('workspace-layout');
    const bar = document.getElementById('ws-prompt-bar');
    const label = document.getElementById('mode-pill-label');
    const wrap = document.getElementById('mode-selector-wrap');

    // Переключаем видимость дерева в левой колонке под целевую папку режима
    if (layout) layout.setAttribute('data-mode', targetFolder);
    if (label) label.textContent = visuals.label;

    if (bar) {
      bar.style.setProperty('--bar-accent', visuals.accentColor);
      bar.style.setProperty('--bar-accent-bg', visuals.accentBg);
    }

    if (wrap) {
      wrap.classList.remove('is-open');
      const btn = wrap.querySelector('.ws-mode-pill-btn');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }

    // Перерисовываем меню, чтобы скрыть или открыть зависимые режимы (available_in)
    renderModeMenu();

    // Восстанавливаем подсветку сохраненного фокуса в дереве выбранной папки
    if (targetFolder === 'chapters' || targetFolder === 'lore') {
      const savedFileId = MODE_STATE_STORE[targetFolder]?.activeFileId;
      document.querySelectorAll('.ws-file-pill').forEach(el => {
        el.classList.remove('is-canon-active', 'is-lore-active');
      });
      if (savedFileId) {
        const target = document.getElementById(`file-${savedFileId}`);
        if (target) target.classList.add(targetFolder === 'chapters' ? 'is-canon-active' : 'is-lore-active');
      }
    } else if (targetFolder === 'stheno') {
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

    // Синхронизируем состояние вьюпорта по целевой папке
    syncViewportState(targetFolder);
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

    // Дефокус по клику на тёмный фон полностью отключён:
    // Файл закрывается только осознанным кликом по карте логотипа в левой колонке.
  });

  const initializeWorkspace = async () => {
    if (typeof window.loadAppConfig === 'function') {
      await window.loadAppConfig();
    }
    renderModeMenu();
    renderAllTrees();
  };

  document.addEventListener('DOMContentLoaded', initializeWorkspace);
})();