/**
 * STHENO WORKSPACE ENGINE
 */
(() => {
  let activeContextTarget = null;
  let currentActiveModeKey = 'new';
  let currentActiveTargetFolder = 'chapters';

  // Memory
  const MODE_STATE_STORE = { chapters:{activeFileId: null}, lore:{activeFileId: null},  stheno:{activeChatId: 'new'} };

  // DOM Helpers
  const $ = (id) => document.getElementById(id);
  const $$ = (sel) => document.querySelectorAll(sel);
  const extractList = (src) => (typeof src === 'object' && !Array.isArray(src) ? Object.keys(src) : (src || []));

  /** Resolve mode visual configuration from prompts.yaml */
  const getModeVisuals = (modeKey) => {
    const cfg = window.STHENO_CONFIG || {};
    const entry = cfg.modes?.[modeKey] || {};
    const fallback = cfg.default_ui || { accent_color: 'var(--accent-1)', accent_bg: 'var(--accent-1-soft)' };

    return {
      key: modeKey,
      label: entry.ui?.label || modeKey,
      targetFolder: entry.settings?.target_folder || (modeKey === 'stheno' ? 'stheno' : 'chapters'),
      accentColor: entry.ui?.accent_color || fallback.accent_color,
      accentBg: entry.ui?.accent_bg || fallback.accent_bg,
      availableIn: Array.isArray(entry.ui?.available_in) ? entry.ui.available_in : null
    };
  };

  /** Sync central viewport and prompt dock visibility with active file/chat */
  const syncViewportState = (modeKey) => {
    const viewport = $('ws-editor-viewport');
    const bar = $('ws-prompt-bar');
    if (!viewport || !bar) return;

    const lockType = window.STHENO_CONFIG?.modes?.[modeKey]?.settings?.lock_type || 'file';
    const isAlwaysOpen = lockType !== 'file';
    const hasActiveFile = Boolean(MODE_STATE_STORE[modeKey]?.activeFileId);

    const isOpen = modeKey === 'stheno' ? MODE_STATE_STORE.stheno.activeChatId !== 'new' : hasActiveFile;
    viewport.classList.toggle('has-file-open', isOpen);
    bar.classList.toggle('has-file', isAlwaysOpen || hasActiveFile);
  };

  /** Deselect active file on logo click */
  window.defocusCurrentMode = () => {
    const mode = $('workspace-layout')?.getAttribute('data-mode') || 'chapters';
    if (mode === 'chapters' || mode === 'lore') {
      MODE_STATE_STORE[mode].activeFileId = null;
      $$('.ws-file-pill').forEach(el => el.classList.remove('is-canon-active', 'is-lore-active'));
      syncViewportState(mode);
    }
    // Сигнал React-компоненту перейти в порожній стан (Empty State)
    window.dispatchEvent(new CustomEvent('stheno:defocus'));
  };

  /** Mount file tree nodes and chat history lists */
  const renderAllTrees = () => {
    const data = window.STHENO_TREE_DATA || window.STHENO_CONFIG?.treeData;
    if (!data) return;

    if ($('tree-view-chapters')) $('tree-view-chapters').innerHTML = renderFolderNodes(data.chapters, 'chapters');
    if ($('tree-lore-content')) $('tree-lore-content').innerHTML = renderFolderNodes(data.lore, 'lore');

    if ($('stheno-chat-list') && data.stheno) {
      $('stheno-chat-list').innerHTML = data.stheno.map(c => `
        <li>
          <button type="button" class="ws-chat-item-btn" id="chat-${c.id}"
                  oncontextmenu="window.openContextMenu(event, '${c.id}', 'chat')"
                  onclick="window.activateChat('${c.id}')">
            ${c.title}
          </button>
        </li>
      `).join('');
    }

    renderDiskWidget();
    renderDropdownOptions();
    syncViewportState('chapters');
  };

  /** Render disk quota status indicator */
  const renderDiskWidget = () => {
    const cfg = window.STHENO_CONFIG?.diskQuota;
    const el = $('workspace-disk-status');
    if (!cfg || !el) return;

    const percent = Math.min(100, Math.round((cfg.usedMB / cfg.totalMB) * 100));
    const totalVal = cfg.totalMB >= 1024 ? (cfg.totalMB / 1024).toFixed(0) : cfg.totalMB;
    const totalUnit = cfg.totalMB >= 1024 ? 'GB' : 'MB';

    el.innerHTML = `
      <span class="disk-label">DISK :</span>
      <span class="disk-value">${cfg.usedMB}</span><span class="disk-unit">MB</span>
      <span class="disk-sep">/</span>
      <span class="disk-value">${totalVal}</span><span class="disk-unit">${totalUnit}</span>
      <span class="disk-badge">(${percent}%)</span>
    `;
  };

  /** Generate custom select dropdown markup */
  const buildDropdownHtml = (id, label, items, activeValue) => `
    <div class="ws-field-group">
      <label class="ws-field-label">${label}</label>
      <div class="ws-dropdown-wrapper" id="${id}">
        <button type="button" class="ws-select-pill-btn" onclick="window.toggleDropdown('${id}')" aria-expanded="false">
          <span class="ws-select-value">${activeValue}</span>
          <svg class="ws-pill-chevron" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
        </button>
        <div class="ws-dropdown-menu" role="listbox">
          ${items.map(item => `
            <button type="button" class="ws-dropdown-item ${item === activeValue ? 'is-selected' : ''}"
                    onclick="window.selectOption('${id}', '${item}')">${item}</button>
          `).join('')}
        </div>
      </div>
    </div>
  `;

  /** Schema-driven generation parameter dropdowns */
  const renderDropdownOptions = () => {
    const cfg = window.STHENO_CONFIG;
    if (!cfg?.input_schema) return;

    if ($('model-selector-container') && cfg.models) {
      $('model-selector-container').innerHTML = buildDropdownHtml('dropdown-model', 'Model', cfg.models, cfg.input_schema.model || '—');
    }

    const container = $('ws-dynamic-params');
    if (!container) return;

    const schemaSources = { lang: cfg.languages, style: cfg.styles, tone: cfg.tones, view: cfg.views };
    const schemaLabels = { lang: 'Language', style: 'Style', tone: 'Tone', view: 'View' };

    container.innerHTML = Object.keys(cfg.input_schema)
      .filter(key => key !== 'model' && schemaSources[key])
      .map(key => {
        const items = extractList(schemaSources[key]);
        if (!items.length) return '';
        let val = cfg.input_schema[key];
        if (!val || val === 'auto' || !items.includes(val)) val = items[0];
        return buildDropdownHtml(`dropdown-${key}`, schemaLabels[key] || key, items, val);
      }).join('');
  };

  /** Recursive tree branch and leaf node renderer */
  const renderFolderNodes = (nodes, mode) => nodes.map(node => {
    if (node.type === 'folder') {
      const hasPlus = mode === 'chapters';
      const children = node.children?.length
        ? `<div class="ws-tree-branch" id="branch-${node.id}" style="${node.isOpen ? '' : 'display:none;'}">
            ${renderFolderNodes(node.children, mode)}
           </div>` : '';

      return `
        <div class="ws-folder-pill ${node.isOpen ? '' : 'is-collapsed'}" id="pill-${node.id}"
             oncontextmenu="window.openContextMenu(event, '${node.id}', 'folder')">
          <button type="button" class="ws-folder-toggle-btn" onclick="window.toggleTreeNode('${node.id}')" aria-expanded="${node.isOpen}">
            <svg class="ws-folder-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"></polyline></svg>
            <span>${node.name}</span>
          </button>
          ${hasPlus ? `
            <button type="button" class="ws-add-file-btn" data-i18n-title="tree.add_chapter_file">
              <svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
            </button>` : ''}
        </div>
        ${children}
      `;
    }
    return `
      <div class="ws-file-pill" id="file-${node.id}"
           oncontextmenu="window.openContextMenu(event, '${node.id}', 'file')"
           onclick="window.selectFileNode('${node.id}', '${mode}')">
        <span class="ws-file-name">${node.name}</span>
        ${node.isCanon ? '<span class="ws-canon-star">★</span>' : ''}
      </div>
    `;
  }).join('');


  // -------------------------------------------------------------------------
  // UI INTERACTION HANDLERS
  // -------------------------------------------------------------------------
  window.toggleTreeNode = (folderId) => {
    const pill = $(`pill-${folderId}`);
    const branch = $(`branch-${folderId}`);
    if (!pill) return;
    const isCollapsed = pill.classList.toggle('is-collapsed');
    if (branch) branch.style.display = isCollapsed ? 'none' : 'flex';
  };

  window.selectFileNode = (fileId, mode) => {
    if (!mode) return;
    MODE_STATE_STORE[mode].activeFileId = fileId;
    $$('.ws-file-pill').forEach(el => el.classList.remove('is-canon-active', 'is-lore-active'));
    if (fileId) $(`file-${fileId}`)?.classList.add(mode === 'chapters' ? 'is-canon-active' : 'is-lore-active');
    syncViewportState(mode);

    // Сповіщення React-компонента про вибір файлу
    const fileName = $(`file-${fileId}`)?.querySelector('.ws-file-name')?.textContent || 'Document';
    window.dispatchEvent(new CustomEvent('stheno:file-selected', { detail: { fileId, mode, fileName } }));
  };

  /** Switch active Stheno chat session */
  window.activateChat = (chatId = 'new') => {
    MODE_STATE_STORE.stheno.activeChatId = chatId;
    $('stheno-new-btn')?.classList.toggle('is-active', chatId === 'new');
    $$('.ws-chat-item-btn').forEach(btn => btn.classList.toggle('is-active', btn.id === `chat-${chatId}`));
    syncViewportState('stheno');

    // Сповіщення React-компонента про активацію сесії чату
    window.dispatchEvent(new CustomEvent('stheno:file-selected', { detail: { fileId: chatId, mode: 'stheno' } }));
  };
  window.activateNewChat = () => window.activateChat('new');
  window.activateChatSession = (id) => window.activateChat(id);

  /** Dynamic mode menu renderer based on current folder context */
  const renderModeMenu = () => {
    const menu = $('mode-menu-up');
    const modes = window.STHENO_CONFIG?.modes;
    if (!menu || !modes) return;

    menu.innerHTML = Object.entries(modes).map(([key, _]) => {
      const v = getModeVisuals(key);
      if (v.availableIn && !v.availableIn.includes(currentActiveTargetFolder)) return '';
      const isActive = currentActiveModeKey === key;
      const activeStyle = isActive ? `style="background-color:${v.accentBg}!important;color:${v.accentColor}!important;border-color:${v.accentColor}!important;"` : '';
      return `<button type="button" class="ws-mode-menu-item ${isActive ? 'is-active' : ''}" ${activeStyle} onclick="window.setPromptMode('${key}')">${v.label}</button>`;
    }).filter(Boolean).join('');
  };

  window.setPromptMode = (modeKey) => {
    currentActiveModeKey = modeKey;
    const v = getModeVisuals(modeKey);
    currentActiveTargetFolder = v.targetFolder;

    $('workspace-layout')?.setAttribute('data-mode', v.targetFolder);
    if ($('mode-pill-label')) $('mode-pill-label').textContent = v.label;

    const bar = $('ws-prompt-bar');
    if (bar) {bar.style.setProperty('--bar-accent', v.accentColor); bar.style.setProperty('--bar-accent-bg', v.accentBg);}

    $('mode-selector-wrap')?.classList.remove('is-open');
    renderModeMenu();

    // Синхронізація вибраного режиму з React
    window.dispatchEvent(new CustomEvent('stheno:mode-changed', { detail: { mode: v.targetFolder, modeKey } }));

    // Restore active focus
    if (v.targetFolder === 'stheno') { window.activateChat(MODE_STATE_STORE.stheno.activeChatId);}
    else { window.selectFileNode(MODE_STATE_STORE[v.targetFolder]?.activeFileId, v.targetFolder);}
  };

  window.toggleModeSelector = (e) => { e.stopPropagation(); $('mode-selector-wrap')?.classList.toggle('is-open'); };

  window.toggleDropdown = (wrapperId) => {
    const target = $(wrapperId);
    const isOpen = target?.classList.contains('is-open');
    $$('.ws-dropdown-wrapper').forEach(w => w.classList.remove('is-open'));
    if (!isOpen && target) target.classList.add('is-open');
  };

  window.selectOption = (wrapperId, value) => {
    const wrapper = $(wrapperId);
    if (!wrapper) return;
    const span = wrapper.querySelector('.ws-select-value');
    if (span) span.textContent = value;
    wrapper.querySelectorAll('.ws-dropdown-item').forEach(i => i.classList.toggle('is-selected', i.textContent.trim() === value));
    wrapper.classList.remove('is-open');
  };

  window.openContextMenu = (e, targetId, itemType) => {
    e.preventDefault();
    e.stopPropagation();
    activeContextTarget = { id: targetId, type: itemType };
    const menu = $('ws-context-menu');
    if ($('ctx-canonize-btn')) $('ctx-canonize-btn').style.display = itemType === 'file' ? 'flex' : 'none';
    if (menu) {menu.style.display = 'flex'; menu.style.left = `${e.pageX + 10}px`; menu.style.top = `${e.pageY - 10}px`;}
  };


  // Context menu action delegates (integrated with Toast engine)
  const closeCtx = () => { if ($('ws-context-menu')) $('ws-context-menu').style.display = 'none'; };

  window.triggerDeleteModal = () => { closeCtx(); if ($('ws-delete-modal')) $('ws-delete-modal').style.display = 'flex'; };
  window.closeDeleteModal = () => { if ($('ws-delete-modal')) $('ws-delete-modal').style.display = 'none'; };

  window.confirmDeleteItem = () => {
    window.closeDeleteModal();
    window.showToast?.('error', 'toast.error', 'common.delete');
  };

  window.handleRenameItem = () => {
    closeCtx();
    window.showToast?.('info', 'toast.info', 'ctx.rename');
  };

  window.handleCanonizeItem = () => {
    closeCtx();
    window.showToast?.('success', 'toast.success', 'ctx.canonize');
  };

  window.handleCopyItem = () => {
    closeCtx();
    window.showToast?.('info', 'toast.info', 'ctx.copy');
  };

  /** Global click dismiss coordinator with input focus preservation */
  let hadInputFocus = false;

  document.addEventListener('mousedown', () => {
    const active = document.activeElement;
    hadInputFocus = Boolean(active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA'));
  }, true);

  document.addEventListener('click', (e) => {
    const ctx = $('ws-context-menu');
    const openDropdowns = $$('.ws-dropdown-wrapper.is-open');
    const modeWrap = $('mode-selector-wrap');

    const shouldAbsorb = hadInputFocus && !e.target.closest('input, textarea');
    hadInputFocus = false;

    if (ctx) ctx.style.display = 'none';
    if (!e.target.closest('.ws-dropdown-wrapper')) openDropdowns.forEach(w => w.classList.remove('is-open'));
    if (!e.target.closest('.ws-mode-selector-wrap') && modeWrap) modeWrap.classList.remove('is-open');

    if (shouldAbsorb) return;
  });

  document.addEventListener('DOMContentLoaded', async () => {
    if (typeof window.loadAppConfig === 'function') await window.loadAppConfig();
    renderModeMenu();
    renderAllTrees();

    // Ініціалізація інпуту API-ключа та зв'язок з Gemini BYOK Engine
    const apiKeyInput = document.getElementById('ws-apikey-input');
    if (apiKeyInput && window.SthenoGemini) {
      const savedKey = window.SthenoGemini.getApiKey();
      if (savedKey) apiKeyInput.value = savedKey;

      apiKeyInput.addEventListener('input', (e) => {
        apiKeyInput.classList.remove('stheno-input-danger');
        window.SthenoGemini.setApiKey(e.target.value);
      });
    }
  });
})();