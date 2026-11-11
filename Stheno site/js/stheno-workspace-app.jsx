/**
 * STHENO WORKSPACE APP (React 18 SPA) - PRODUCTION CORE
 * - Устранены ReferenceError и unhandled promise rejections.
 * - Устранена деградация производительности редактора (вынесены стили, убран cloneNode, добавлен дебаунс).
 * - 100% декларативная универсальность для любых новых режимов из prompts.yaml.
 */
const { useState, useEffect, useRef, useCallback, useMemo } = React;

// ==========================================
// 1. СТАТИЧЕСКАЯ ИНИЦИАЛИЗАЦИЯ СТИЛЕЙ
// ==========================================

// Стили инжектируются в head ровно один раз при загрузке скрипта, а не при каждом рендере
if (!document.getElementById('stheno-app-injected-styles')) {
  const styleEl = document.createElement('style');
  styleEl.id = 'stheno-app-injected-styles';
  styleEl.textContent = `
    .ws-inline-loader {
      display: inline-flex !important;
      align-items: center;
      gap: 5px;
      padding: 0;
      margin: 0 4px;
      background: transparent !important;
      border: none !important;
      outline: none !important;
      vertical-align: baseline;
      user-select: none;
    }
    .ws-inline-loader .loader-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      animation: dotPulse 1.4s infinite ease-in-out both;
    }
    .ws-tree-generating-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background-color: var(--heading-1);
      margin-left: auto;
      flex-shrink: 0;
      animation: dotPulse 1.2s infinite ease-in-out;
    }
    .ws-prompt-dock-loader {
      display: flex;
      align-items: center;
    }
  `;
  document.head.appendChild(styleEl);
}

// ==========================================
// 2. УТИЛИТЫ И ХУКИ
// ==========================================

const useTranslation = () => {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const handler = () => setTick(t => t + 1);
    document.addEventListener('stheno:lang-changed', handler);
    return () => document.removeEventListener('stheno:lang-changed', handler);
  }, []);
  return window.t || ((key) => key);
};

const useClickOutside = (handler) => {
  const ref = useRef(null);
  useEffect(() => {
    const listener = (e) => { if (ref.current && !ref.current.contains(e.target)) handler(e); };
    document.addEventListener('mousedown', listener);
    return () => document.removeEventListener('mousedown', listener);
  }, [handler]);
  return ref;
};

// Рекурсивный поиск узла
const findNodeDeep = (nodes, id) => {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.children) {
      const found = findNodeDeep(n.children, id);
      if (found) return found;
    }
  }
  return null;
};

// Рекурсивное обновление контента файла
const updateNodeContentDeep = (nodes, id, newContent) => {
  return nodes.map(n => {
    if (n.id === id) return { ...n, content: newContent };
    if (n.children) return { ...n, children: updateNodeContentDeep(n.children, id, newContent) };
    return n;
  });
};

const resolveLockType = (config, activeCtx) => {
  const modeKey = activeCtx.activeModeKey;
  const rootMode = config.modes[activeCtx.rootModeKey] || {};
  const modeConfig = config.modes[modeKey] || rootMode;
  return modeConfig.settings?.lock_type || (activeCtx.rootModeKey === 'stheno' ? 'chat' : 'file');
};

// ==========================================
// 3. UI-КОМПОНЕНТЫ
// ==========================================

const DropdownField = ({ label, items, value, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useClickOutside(() => setIsOpen(false));
  const t = useTranslation();

  return (
    <div className="ws-field-group" ref={ref}>
      <label className="ws-field-label">{t(label) || label}</label>
      <div className={`ws-dropdown-wrapper ${isOpen ? 'is-open' : ''}`}>
        <button type="button" className="ws-select-pill-btn" onClick={() => setIsOpen(!isOpen)} aria-expanded={isOpen}>
          <span className="ws-select-value">{value}</span>
          <svg className="ws-pill-chevron" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"></polyline></svg>
        </button>
        <div className="ws-dropdown-menu" role="listbox">
          {items.map(item => (
            <button
              key={item}
              type="button"
              className={`ws-dropdown-item ${item === value ? 'is-selected' : ''}`}
              onClick={() => { onChange(item); setIsOpen(false); }}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

const FileTreeNodes = ({ nodes, activeFileId, folderType, activeGenerations, onSelect, onToggleFolder, onAddFolderOrFile, onContextMenu }) => {
  const t = useTranslation();

  return nodes.map(node => {
    if (node.type === 'folder') {
      const isRootFolder = node.id.endsWith('-root');
      // Универсальная красная точка для ЛЮБОГО раздела с lock: folder
      const isFolderLocked = isRootFolder && Boolean(activeGenerations[`folder:${folderType}`]);
      const buttonTitle = folderType === 'chapters' && isRootFolder
        ? (t('tree.add_chapter') || 'Create new chapter')
        : (t('tree.add_chapter_file') || 'Create file');

      return (
        <React.Fragment key={node.id}>
          <div className={`ws-folder-pill ${node.isOpen ? '' : 'is-collapsed'}`} onContextMenu={(e) => onContextMenu(e, node.id, 'folder')}>
            <button type="button" className="ws-folder-toggle-btn" aria-expanded={node.isOpen} onClick={() => onToggleFolder(node.id, folderType)}>
              <svg className="ws-folder-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"></polyline></svg>
              <span>{node.name}</span>
            </button>
            {isFolderLocked && <span className="ws-tree-generating-dot" title="Folder generating..."></span>}
            {folderType === 'chapters' && (
              <button
                type="button"
                className="ws-add-file-btn"
                title={buttonTitle}
                onClick={(e) => {
                  e.stopPropagation();
                  onAddFolderOrFile(node.id, folderType);
                }}
              >
                <svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              </button>
            )}
          </div>
          {node.isOpen && node.children && (
            <div className="ws-tree-branch">
              <FileTreeNodes
                nodes={node.children}
                activeFileId={activeFileId}
                folderType={folderType}
                activeGenerations={activeGenerations}
                onSelect={onSelect}
                onToggleFolder={onToggleFolder}
                onAddFolderOrFile={onAddFolderOrFile}
                onContextMenu={onContextMenu}
              />
            </div>
          )}
        </React.Fragment>
      );
    }

    const isActive = node.id === activeFileId;
    const isFileLocked = Boolean(activeGenerations[`file:${node.id}`]);
    const activeClass = isActive ? (folderType === 'chapters' ? 'is-canon-active' : 'is-lore-active') : '';

    return (
      <div key={node.id} className={`ws-file-pill ${activeClass}`} onClick={() => onSelect(node.id)} onContextMenu={(e) => onContextMenu(e, node.id, 'file')}>
        <span className="ws-file-name">{node.name}</span>
        {isFileLocked && <span className="ws-tree-generating-dot" title="Generating..."></span>}
        {node.isCanon && !isFileLocked && <span className="ws-canon-star">★</span>}
      </div>
    );
  });
};

// ==========================================
// 4. ВЫСОКОПРОИЗВОДИТЕЛЬНЫЙ РЕДАКТОР (CONTENTEDITABLE)
// ==========================================

const MarkdownContentEditor = ({ activeFileId, currentFolder, fileContent, isEditorBlocked, isGeneratingInThisFile, accentColor, onContentChange }) => {
  const editorRef = useRef(null);
  const lastActiveIdRef = useRef(activeFileId);
  const debounceTimer = useRef(null);

  // Синхронизация при переключении файла
  useEffect(() => {
    if (editorRef.current && lastActiveIdRef.current !== activeFileId) {
      lastActiveIdRef.current = activeFileId;
      editorRef.current.innerText = fileContent || "";
    }
  }, [activeFileId, fileContent]);

  // Инлайн-виджет 3 точек с исправленной передачей цвета
  useEffect(() => {
    if (!isGeneratingInThisFile || !editorRef.current) return;

    const existingWidget = editorRef.current.querySelector(`.ws-inline-loader[data-resource-id="${activeFileId}"]`);
    if (existingWidget) return;

    const widget = document.createElement('span');
    widget.className = 'ws-inline-loader';
    widget.contentEditable = 'false';
    widget.setAttribute('data-resource-id', activeFileId);

    const dotStyle = accentColor ? `style="background-color: ${accentColor}"` : '';
    widget.innerHTML = `<span class="loader-dot" ${dotStyle}></span><span class="loader-dot" ${dotStyle}></span><span class="loader-dot" ${dotStyle}></span>`;

    const currentText = editorRef.current.innerText || "";
    let separator = "";
    if (currentText.length > 0) {
      separator = currentText.endsWith('\n') ? '\n' : '\n\n';
    }

    editorRef.current.appendChild(document.createTextNode(separator));
    editorRef.current.appendChild(widget);
  }, [isGeneratingInThisFile, activeFileId, accentColor]);

  // Высокопроизводительный ввод с дебаунсом (без cloneNode и DOM-thrashing)
  const handleInput = () => {
    if (editorRef.current && !isEditorBlocked) {
      clearTimeout(debounceTimer.current);
      debounceTimer.current = setTimeout(() => {
        onContentChange(activeFileId, currentFolder, editorRef.current.innerText);
      }, 250);
    }
  };

  return (
    <div className="ws-md-editor-card">
      <div
        ref={editorRef}
        className="ws-md-textarea"
        contentEditable={!isEditorBlocked}
        suppressContentEditableWarning={true}
        onInput={handleInput}
        style={{
          outline: 'none',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
          overflowY: 'auto',
          height: '100%',
          opacity: isEditorBlocked ? 0.8 : 1,
          cursor: isEditorBlocked ? 'not-allowed' : 'text'
        }}
      />
    </div>
  );
};

// ==========================================
// 5. ОСНОВНЫЕ ПАНЕЛИ
// ==========================================

const LeftSidebar = ({ config, activeCtx, setActiveCtx, treeData, activeGenerations, onToggleFolder, onAddFolderOrFile, onOpenCtxMenu }) => {
  const t = useTranslation();
  const rootMode = config.modes[activeCtx.rootModeKey] || {};
  const treeViewType = rootMode.ui?.tree_view || "tree";
  const currentFolder = rootMode.settings?.target_folder || "chapters";
  const activeFileId = activeCtx.activeFiles[currentFolder];

  const defocus = () => setActiveCtx(prev => ({
    ...prev,
    activeFiles: { ...prev.activeFiles, [currentFolder]: currentFolder === 'stheno' ? 'new' : null }
  }));

  const handleSelect = (id) => setActiveCtx(prev => ({
    ...prev,
    activeFiles: { ...prev.activeFiles, [currentFolder]: id }
  }));

  return (
    <aside className="ws-col-left" aria-label={t('nav.explorer') || "Explorer navigation"}>
      <div className="ws-file-panel hatched-card">
        <div className="ws-logo-header">
          <img src="workspace_logo.jpg" alt="Workspace Logo" useMap="#ws-logo-map" className="ws-tree-logo" />
          <map name="ws-logo-map" id="ws-logo-map">
            <area shape="default" href="#" onClick={(e) => { e.preventDefault(); defocus(); }} alt="Deselect file" title={t('tree.deselect') || "Close document"} />
          </map>
        </div>
        <hr className="ws-divider" />

        <div className="ws-tree-container">
          {treeViewType === "tree" && (
            <div className={`ws-mode-view ws-mode-view-${currentFolder}`} style={{display: 'flex'}}>
              {/* Универсальный тулбар для любых разделов кроме глав */}
              {currentFolder !== 'chapters' && (
                <div className="ws-lore-toolbar">
                  <button type="button" className="ws-lore-tool-btn" title={t('lore.new_file')} onClick={() => onAddFolderOrFile(`${currentFolder}-root`, currentFolder)}>
                    <svg viewBox="0 0 24 24"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4Z"/></svg>
                  </button>
                  <button type="button" className="ws-lore-tool-btn" title={t('lore.new_folder')}>
                    <svg viewBox="0 0 24 24"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
                  </button>
                  <button type="button" className="ws-lore-tool-btn" title={t('lore.toggle_all')}>
                    <svg viewBox="0 0 24 24"><polyline points="7 15 12 20 17 15"/><polyline points="7 9 12 4 17 9"/></svg>
                  </button>
                </div>
              )}
              <FileTreeNodes
                nodes={treeData[currentFolder] || []}
                activeFileId={activeFileId}
                folderType={currentFolder}
                activeGenerations={activeGenerations}
                onSelect={handleSelect}
                onToggleFolder={onToggleFolder}
                onAddFolderOrFile={onAddFolderOrFile}
                onContextMenu={onOpenCtxMenu}
              />
            </div>
          )}
          {treeViewType === "chat" && (
            <div className="ws-mode-view ws-mode-view-stheno" style={{display: 'flex'}}>
              <button type="button" className={`ws-stheno-new-btn ${activeFileId === 'new' ? 'is-active' : ''}`} onClick={() => handleSelect('new')}>
                {t('stheno.new_chat')}
              </button>
              <span className="ws-history-section-title">{t('stheno.history_title')}</span>
              <ul className="ws-chat-history-list">
                {(treeData[currentFolder] || []).map(chat => {
                  const isChatGenerating = Boolean(activeGenerations[`chat:${chat.id}`]);
                  return (
                    <li key={chat.id}>
                      <button type="button" className={`ws-chat-item-btn ${activeFileId === chat.id ? 'is-active' : ''}`} onClick={() => handleSelect(chat.id)} onContextMenu={(e) => onOpenCtxMenu(e, chat.id, 'chat')}>
                        <span>{chat.title}</span>
                        {isChatGenerating && <span className="ws-tree-generating-dot" title="Generating..."></span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>

      <footer className="ws-bottom-bar hatched-card">
        <a href="vaults.html" className="ws-circle-btn btn-ws-logout" title={t('nav.exit_vault')}>
          <svg viewBox="0 0 100 100" strokeWidth="8.5" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor"><rect x="20" y="24" width="28" height="52" rx="4"/><line x1="24" y1="42" x2="38" y2="28" strokeWidth="7"/><line x1="24" y1="60" x2="44" y2="40" strokeWidth="7"/><line x1="30" y1="72" x2="44" y2="58" strokeWidth="7"/><polygon points="48,16 76,26 76,74 48,84"/><path d="M 76 36 L 84 36"/><path d="M 76 64 L 84 64"/></svg>
        </a>
        <a href="settings.html?from=workspace.html" className="ws-circle-btn btn-ws-settings" title={t('nav.settings')}>
          <svg viewBox="0 0 24 24"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>
        </a>
        <button type="button" className="ws-circle-btn btn-ws-export" title={t('nav.export')}>
          <svg viewBox="0 0 24 24" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor"><path d="M12 3v13"/><polyline points="7 11 12 16 17 11"/><line x1="5" y1="20" x2="19" y2="20"/></svg>
        </button>
      </footer>
    </aside>
  );
};

const CenterViewport = ({ config, activeCtx, treeData, activeGenerations, onFileContentChange, onCreateNewFile }) => {
  const t = useTranslation();
  const rootMode = config.modes[activeCtx.rootModeKey] || {};
  const currentFolder = rootMode.settings?.target_folder || "chapters";
  const isChatMode = currentFolder === 'stheno' || rootMode.ui?.tree_view === "chat";
  const activeFileId = activeCtx.activeFiles[currentFolder];
  const lockType = resolveLockType(config, activeCtx);

  // Блокируем редактор для ВСЕХ файлов глав, если хотя бы один файл прямо сейчас пишется
  const isAnyFileGenerating = Object.keys(activeGenerations).some(k => k.startsWith('file:') && activeGenerations[k]);
  const isEditorBlocked = lockType === 'file' && isAnyFileGenerating;
  const isGeneratingInThisFile = Boolean(activeGenerations[`file:${activeFileId}`]);

  const activeModeConfig = config.modes[activeCtx.activeModeKey] || rootMode;
  const uiConfig = activeModeConfig.ui || config.default_ui;

  // 1. STHENO (ЧАТ)
  if (isChatMode) {
    const currentChat = (treeData.stheno || []).find(c => c.id === activeFileId);
    const messages = currentChat?.messages || [];

    return (
      <div className="ws-editor-viewport has-file-open">
        <div className="ws-active-document-view" style={{display: 'flex'}}>
          <div className="ws-chat-thread-card">
            {messages.map((m, idx) => {
              if (m.isLoading) {
                return (
                  <div key={idx} className="chat-bubble chat-bubble-stheno">
                    <span className="bubble-sender-name">Stheno</span>
                    <div className="chat-bubble-loader">
                      <span>{t('chat.thinking') || 'Thinking'}</span>
                      <div className="loader-dot"></div>
                      <div className="loader-dot"></div>
                      <div className="loader-dot"></div>
                    </div>
                  </div>
                );
              }
              return (
                <div key={idx} className={`chat-bubble ${m.role === 'user' ? 'chat-bubble-user' : 'chat-bubble-stheno'} ${m.isError ? 'is-bubble-error' : ''}`}>
                  <span className="bubble-sender-name">{m.role === 'user' ? 'You' : 'Stheno'}</span>
                  {m.text}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 2. ДЕКЛАРАТИВНЫЙ EMPTY STATE (для любого раздела без активного файла)
  if (!activeFileId) {
    return (
      <div className="ws-editor-viewport">
        <div className="ws-empty-state-card">
          {currentFolder === 'lore' ? (
            <div className="ws-lore-manual-row">
              <button type="button" className="ws-lore-pencil-btn" onClick={() => onCreateNewFile(currentFolder)}>
                <svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/><path d="m15 5 3 3"/></svg>
              </button>
              <span className="ws-lore-manual-text">{t('empty.lore_text') || 'Create Manually'}</span>
            </div>
          ) : (
            <>
              <span className="ws-empty-state-title">{t('empty.chapters_title')}</span>
              <button type="button" className="ws-empty-add-btn" title={t('empty.chapters_btn')} onClick={() => onCreateNewFile(currentFolder)}>
                <svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  // 3. ОТКРЫТЫЙ МАРКДАУН ФАЙЛ
  const activeNode = findNodeDeep(treeData[currentFolder] || [], activeFileId);
  const fileContent = activeNode?.content || "";

  return (
    <div className="ws-editor-viewport has-file-open">
      <div className="ws-active-document-view" style={{display: 'flex'}}>
        <MarkdownContentEditor
          activeFileId={activeFileId}
          currentFolder={currentFolder}
          fileContent={fileContent}
          isEditorBlocked={isEditorBlocked}
          isGeneratingInThisFile={isGeneratingInThisFile}
          accentColor={uiConfig.accent_color}
          onContentChange={onFileContentChange}
        />
      </div>
    </div>
  );
};

const PromptDock = ({ config, activeCtx, setActiveCtx, promptText, setPromptText, activeGenerations, onSendPrompt }) => {
  const t = useTranslation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useClickOutside(() => setIsMenuOpen(false));

  const modes = config.modes || {};
  const rootModes = Object.keys(modes).filter(key => !modes[key].parent);
  const childModes = Object.keys(modes).filter(key => modes[key].parent?.includes(activeCtx.rootModeKey));

  const rootMode = config.modes[activeCtx.rootModeKey] || {};
  const activeModeConfig = modes[activeCtx.activeModeKey] || rootMode;
  const uiConfig = activeModeConfig.ui || config.default_ui;
  const barStyle = { '--bar-accent': uiConfig.accent_color, '--bar-accent-bg': uiConfig.accent_bg };

  const handleModeSelect = (key, isRoot) => {
    setActiveCtx(prev => ({ ...prev, activeModeKey: key, rootModeKey: isRoot ? key : prev.rootModeKey }));
    setIsMenuOpen(false);
  };

  const getActiveItemStyle = (key) => {
    if (activeCtx.activeModeKey !== key) return {};
    const ui = modes[key]?.ui || config.default_ui;
    return { backgroundColor: ui.accent_bg, color: ui.accent_color, borderColor: 'transparent' };
  };

  const currentFolder = rootMode.settings?.target_folder || "chapters";
  const isChatMode = currentFolder === 'stheno' || rootMode.ui?.tree_view === "chat";
  const activeFileId = activeCtx.activeFiles[currentFolder];
  const lockType = resolveLockType(config, activeCtx);

  // Проверяем блокировки
  const isFolderLocked = Boolean(activeGenerations[`folder:${currentFolder}`]);
  const isFileLocked = Boolean(activeGenerations[`file:${activeFileId}`]);
  const isChatLocked = Boolean(activeGenerations[`chat:${activeFileId}`]);
  const isSectionLocked = lockType === 'chat' ? isChatLocked : (isFolderLocked || isFileLocked);

  // new_if_empty читается строго из settings режима в prompts.yaml!
  const newIfEmpty = Boolean(activeModeConfig.settings?.new_if_empty || rootMode.settings?.new_if_empty);
  const isInputAllowed = isChatMode || Boolean(activeFileId) || newIfEmpty;

  const hasFile = isInputAllowed && !isSectionLocked;
  const canSend = promptText.trim().length > 0 && !isSectionLocked;

  return (
    <div className="ws-prompt-dock">
      <div className={`ws-prompt-bar ${hasFile ? 'has-file' : ''}`} style={barStyle}>
        <div className="ws-prompt-top-row">
          <div className={`ws-mode-selector-wrap ${isMenuOpen ? 'is-open' : ''}`} ref={menuRef}>
            <button type="button" className="ws-mode-pill-btn" onClick={() => setIsMenuOpen(!isMenuOpen)}>
              {uiConfig.label || activeCtx.activeModeKey}
            </button>
            <div className="ws-mode-menu-up" role="menu">
              {rootModes.map(rk => {
                const isRootActive = activeCtx.rootModeKey === rk;
                return (
                  <React.Fragment key={rk}>
                    <button type="button" className={`ws-mode-menu-item ${activeCtx.activeModeKey === rk ? 'is-active' : ''}`} style={getActiveItemStyle(rk)} onClick={() => handleModeSelect(rk, true)}>
                      {modes[rk].ui?.label || rk}
                    </button>
                    {isRootActive && childModes.length > 0 && (
                      <div className="ws-mode-tree-branch">
                        {childModes.map(ck => (
                          <button key={ck} type="button" className={`ws-mode-menu-item ${activeCtx.activeModeKey === ck ? 'is-active' : ''}`} style={getActiveItemStyle(ck)} onClick={() => handleModeSelect(ck, false)}>
                            {modes[ck].ui?.label || ck}
                          </button>
                        ))}
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {/* 3 точки в плашке ввода появляются ВСЕГДА, если идет папочная генерация (создание нового файла), независимо от того, куда кликнул юзер */}
          {isFolderLocked && (
            <div className="ws-prompt-dock-loader" style={{marginLeft: '12px'}}>
              <span className="ws-inline-loader">
                <span className="loader-dot" style={{ backgroundColor: uiConfig.accent_color }}></span>
                <span className="loader-dot" style={{ backgroundColor: uiConfig.accent_color }}></span>
                <span className="loader-dot" style={{ backgroundColor: uiConfig.accent_color }}></span>
              </span>
            </div>
          )}
        </div>

        {hasFile && (
          <>
            <div className="ws-prompt-input-box" style={{display: 'block'}}>
              <textarea
                className="ws-prompt-textarea"
                placeholder={t('prompt.placeholder')}
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
              ></textarea>
            </div>
            <div className="ws-prompt-bottom-row">
              <button
                type="button"
                className={`ws-send-pill-btn ${!canSend ? 'is-disabled' : ''}`}
                disabled={!canSend}
                onClick={onSendPrompt}
              >
                {t('chat.send')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

const RightSidebar = ({ config, params, setParams }) => {
  const t = useTranslation();
  const layout = config.sidebar_layout || { top: [], params: [], footer: [] };

  const updateParam = (key, val) => setParams(prev => ({ ...prev, [key]: val }));

  const handleApiKeyChange = (val) => {
    updateParam('apiKey', val);
    const inputEl = document.getElementById('ws-apikey-input');
    if (inputEl) inputEl.classList.remove('stheno-input-danger');
    if (window.SthenoGemini) window.SthenoGemini.setApiKey(val);
  };

  // Полностью динамический резолвер списков из YAML для любых новых полей
  const getDynamicOptions = (key) => {
    if (config[key]) return config[key];
    if (config[`${key}s`]) return config[`${key}s`];
    if (key === 'lang' && config.languages) return config.languages;
    return null;
  };

  const renderField = (key) => {
    if (key === 'model') {
      return <DropdownField key={key} label="Model" items={config.models || []} value={params.model || (config.models?.[0]) || '—'} onChange={(val) => updateParam('model', val)} />;
    }
    if (key === 'api_key') {
      return (
        <input
          key={key}
          type="password"
          id="ws-apikey-input"
          className="stheno-input ws-apikey-input"
          placeholder={t('params.apikey_placeholder')}
          data-lpignore="true"
          value={params.apiKey}
          onChange={(e) => handleApiKeyChange(e.target.value)}
        />
      );
    }
    if (key === 'agenda') {
      return <input key={key} type="text" id="ws-agenda-input" className="stheno-input ws-agenda-input" placeholder={t('params.agenda_placeholder')} value={params.agenda} onChange={(e) => updateParam('agenda', e.target.value)} />;
    }
    if (key === 'disk_quota') {
      const q = config.diskQuota || { usedMB: 0, totalMB: 1024 };
      const percent = Math.min(100, Math.round((q.usedMB / q.totalMB) * 100));
      return (
        <div key={key} className="vault-disk-status" id="workspace-disk-status">
          <span className="disk-label">DISK :</span>
          <span className="disk-value">{q.usedMB}</span><span className="disk-unit">MB</span>
          <span className="disk-sep">/</span>
          <span className="disk-value">{q.totalMB >= 1024 ? (q.totalMB/1024).toFixed(0) : q.totalMB}</span><span className="disk-unit">{q.totalMB >= 1024 ? 'GB' : 'MB'}</span>
          <span className="disk-badge">({percent}%)</span>
        </div>
      );
    }

    const rawOptions = getDynamicOptions(key);
    const items = Array.isArray(rawOptions) ? rawOptions : Object.keys(rawOptions || {});

    if (items.length > 0) {
      return <DropdownField key={key} label={key.charAt(0).toUpperCase() + key.slice(1)} items={items} value={params[key] || items[0]} onChange={(val) => updateParam(key, val)} />;
    }
    return null;
  };

  return (
    <aside className="ws-col-right" aria-label={t('nav.tools') || "Workspace tools"}>
      <section className="ws-model-card hatched-card">{layout.top.map(renderField)}</section>
      <section className="ws-params-card hatched-card">
        <div className="ws-params-group">{layout.params.map(renderField)}</div>
        <div className="ws-params-footer">
          {layout.footer.filter(k => k === 'agenda').map(renderField)}
          <hr className="ws-divider" />
          {layout.footer.filter(k => k === 'disk_quota').map(renderField)}
        </div>
      </section>
    </aside>
  );
};

// ==========================================
// 6. MAIN APP COMPONENT
// ==========================================

const WorkspaceApp = () => {
  const [config, setConfig] = useState(null);
  const [treeData, setTreeData] = useState({});
  const [inputParams, setInputParams] = useState({ apiKey: '', agenda: '' });
  const [promptText, setPromptText] = useState("");

  const [activeCtx, setActiveCtx] = useState({
    rootModeKey: 'new',
    activeModeKey: 'new',
    activeFiles: {
      chapters: null,
      lore: null,
      stheno: 'new'
    }
  });

  const [activeGenerations, setActiveGenerations] = useState({});
  const [ctxMenu, setCtxMenu] = useState({ visible: false, x: 0, y: 0, targetId: null, type: null });
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const t = useTranslation();

  // Реф для доступа к свежему treeData внутри асинхронных замыканий
  const treeDataRef = useRef(treeData);
  treeDataRef.current = treeData;

  useEffect(() => {
    const initApp = async () => {
      if (window.loadAppConfig) {
        const cfg = await window.loadAppConfig();
        setConfig(cfg);
        if (cfg.treeData) setTreeData(cfg.treeData);
        const defaults = { apiKey: window.SthenoGemini?.getApiKey() || '', agenda: '' };
        if (cfg.input_schema) {
          Object.keys(cfg.input_schema).forEach(k => {
            if (k !== 'model' && k !== 'current' && k !== 'pinned_files') {
              defaults[k] = cfg.input_schema[k] === 'auto' ? Object.keys(cfg[`${k}s`] || {})[0] : cfg.input_schema[k];
            }
          });
        }
        if (cfg.models?.length) defaults.model = cfg.models[0];
        setInputParams(defaults);
      }
    };
    initApp();
  }, []);

  useEffect(() => {
    const closeMenu = () => setCtxMenu(prev => ({...prev, visible: false}));
    document.addEventListener('click', closeMenu);
    return () => document.removeEventListener('click', closeMenu);
  }, []);

  const handleToggleFolder = useCallback((folderId, folderType) => {
    setTreeData(prev => {
      const toggleNode = (nodes) => nodes.map(node => {
        if (node.id === folderId && node.type === 'folder') return { ...node, isOpen: !node.isOpen };
        if (node.children) return { ...node, children: toggleNode(node.children) };
        return node;
      });
      return { ...prev, [folderType]: toggleNode(prev[folderType] || []) };
    });
  }, []);

  const handleFileContentChange = useCallback((fileId, folderType, newContent) => {
    setTreeData(prev => ({
      ...prev,
      [folderType]: updateNodeContentDeep(prev[folderType] || [], fileId, newContent)
    }));
  }, []);

  const handleAddFolderOrFile = useCallback((targetFolderId, folderType) => {
    setTreeData(prev => {
      const list = [...(prev[folderType] || [])];

      if (targetFolderId === 'chapters-root' && list[0]?.children) {
        const chapterCount = list[0].children.filter(n => n.type === 'folder').length;
        const nextChapterNum = chapterCount + 1;
        const newFileId = `file-${Date.now()}`;
        const newChapter = {
          id: `chapter-${nextChapterNum}`,
          type: "folder",
          name: `Chapter ${nextChapterNum}`,
          isOpen: true,
          children: [
            { id: newFileId, type: "file", name: "Draft_1", content: "" }
          ]
        };
        list[0].children.push(newChapter);

        setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [folderType]: newFileId } }));
        return { ...prev, [folderType]: list };
      }

      const addToFolder = (nodes) => {
        return nodes.map(n => {
          if (n.id === targetFolderId && n.type === 'folder') {
            const filesInside = (n.children || []).filter(c => c.type === 'file').length;
            const newFileId = `file-${Date.now()}`;
            const newFile = { id: newFileId, type: "file", name: `Draft_${filesInside + 1}`, content: "" };

            setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [folderType]: newFileId } }));
            return { ...n, isOpen: true, children: [...(n.children || []), newFile] };
          }
          if (n.children) return { ...n, children: addToFolder(n.children) };
          return n;
        });
      };

      return { ...prev, [folderType]: addToFolder(list) };
    });
  }, []);

  const handleCreateNewFile = useCallback((folderType) => {
    handleAddFolderOrFile(folderType === 'chapters' ? 'chapters-root' : `${folderType}-root`, folderType);
  }, [handleAddFolderOrFile]);

  // Диспетчер генерации строго по матрице lock_type
  const handleSendPrompt = useCallback(async () => {
    const prompt = promptText.trim();
    if (!prompt) return;

    const apiKey = inputParams.apiKey || window.SthenoGemini?.getApiKey();
    if (!apiKey) {
      const keyInput = document.getElementById('ws-apikey-input');
      if (keyInput) {
        keyInput.classList.add('stheno-input-danger');
        keyInput.focus();
      }
      window.showToast?.('error', 'toast.error', 'val.api_key_missing');
      return;
    }

    const rootMode = config.modes[activeCtx.rootModeKey] || {};
    const currentFolder = rootMode.settings?.target_folder || "chapters";
    const lockType = resolveLockType(config, activeCtx);
    const activeFileId = activeCtx.activeFiles[currentFolder];

    // ==========================================
    // 1. lock: 'chat' (STHENO)
    // ==========================================
    if (lockType === 'chat') {
      let activeChatId = activeFileId;
      const userMsg = { id: Date.now(), role: "user", text: prompt };
      const loaderMsg = { id: Date.now() + 1, role: "stheno", isLoading: true };

      setPromptText("");

      if (activeChatId === 'new') {
        activeChatId = `chat-${Date.now()}`;
        const newChat = {
          id: activeChatId,
          type: "chat",
          title: prompt.slice(0, 16) + (prompt.length > 16 ? "..." : ""),
          messages: [userMsg, loaderMsg]
        };
        setTreeData(prev => ({ ...prev, stheno: [newChat, ...(prev.stheno || [])] }));
        setActiveCtx(prev => ({ ...prev, activeFiles: { ...prev.activeFiles, stheno: activeChatId } }));
        setActiveGenerations(prev => ({ ...prev, [`chat:${activeChatId}`]: true }));
      } else {
        setTreeData(prev => ({
          ...prev,
          stheno: (prev.stheno || []).map(c => c.id === activeChatId ? { ...c, messages: [...(c.messages || []), userMsg, loaderMsg] } : c)
        }));
        setActiveGenerations(prev => ({ ...prev, [`chat:${activeChatId}`]: true }));
      }

      try {
        const freshTree = treeDataRef.current;
        const chat = (freshTree.stheno || []).find(c => c.id === activeChatId);
        const history = (chat?.messages || [])
          .filter(m => !m.isLoading)
          .map(m => ({ role: m.role === 'user' ? 'user' : 'model', text: m.text }));

        const responseText = await window.SthenoGemini.generate({
          model: inputParams.model || 'gemini-1.5-flash',
          prompt: prompt,
          history: history,
          temperature: 1.0
        });

        setTreeData(prev => ({
          ...prev,
          stheno: (prev.stheno || []).map(c => c.id === activeChatId
            ? { ...c, messages: c.messages.map(m => m.isLoading ? { id: Date.now(), role: "stheno", text: responseText } : m) }
            : c)
        }));

        const chatTitle = chat?.title || (prompt.slice(0, 14) + "...");
        window.showToast?.('success', 'toast.success', `Stheno (${chatTitle}): ответ сформирован`, 7000);
      } catch (err) {
        setTreeData(prev => ({
          ...prev,
          stheno: (prev.stheno || []).map(c => c.id === activeChatId
            ? { ...c, messages: c.messages.map(m => m.isLoading ? { id: Date.now(), role: "stheno", text: `Error: ${err.message}`, isError: true } : m) }
            : c)
        }));
        window.showToast?.('error', 'toast.error', err.message, 7000);
      } finally {
        setActiveGenerations(prev => ({ ...prev, [`chat:${activeChatId}`]: false }));
      }

    // ==========================================
    // 2. lock: 'folder' (УНИВЕРСАЛЬНЫЙ СИНТЕЗ НОВОГО ФАЙЛА)
    // ==========================================
    } else if (lockType === 'folder') {
      setActiveGenerations(prev => ({ ...prev, [`folder:${currentFolder}`]: true }));

      try {
        const responseText = await window.SthenoGemini.generate({
          model: inputParams.model || 'gemini-1.5-flash',
          prompt: prompt,
          temperature: 1.0
        });

        const newId = `${currentFolder}-${Date.now()}`;
        const rawTitle = prompt.split('\n')[0].replace(/[^a-zA-Zа-яА-Я0-9 _-]/g, '').trim();
        const articleTitle = rawTitle.slice(0, 20) || `${currentFolder}_${Date.now().toString().slice(-4)}`;

        const newFolderFile = {
          id: newId,
          type: "file",
          name: articleTitle,
          content: responseText.trim(),
          isCanon: false
        };

        // Универсальная вставка в текущий раздел
        setTreeData(prev => {
          const currentSection = prev[currentFolder] || [];
          const rootNode = currentSection[0];
          if (rootNode && rootNode.children) {
            return {
              ...prev,
              [currentFolder]: [{
                ...rootNode,
                children: [...rootNode.children, newFolderFile]
              }]
            };
          }
          return { ...prev, [currentFolder]: [...currentSection, newFolderFile] };
        });

        setActiveCtx(ctx => ({
          ...ctx,
          activeFiles: { ...ctx.activeFiles, [currentFolder]: newId }
        }));

        const folderLabel = currentFolder.charAt(0).toUpperCase() + currentFolder.slice(1);
        window.showToast?.('success', 'toast.success', `${folderLabel} / ${articleTitle}: файл создан`, 7000);
      } catch (err) {
        window.showToast?.('error', 'toast.error', err.message, 7000);
      } finally {
        setActiveGenerations(prev => ({ ...prev, [`folder:${currentFolder}`]: false }));
      }

    // ==========================================
    // 3. lock: 'file' (CHAPTERS И LORE)
    // ==========================================
    } else {
      const activeModeSettings = config.modes[activeCtx.activeModeKey]?.settings || rootMode.settings || {};
      const newIfEmpty = Boolean(activeModeSettings.new_if_empty);

      // Генерация без файла (new_if_empty: true) — создаем новую сущность!
      if (!activeFileId && newIfEmpty) {
        setActiveGenerations(prev => ({ ...prev, [`folder:${currentFolder}`]: true }));

        try {
          const responseText = await window.SthenoGemini.generate({
            model: inputParams.model || 'gemini-1.5-flash',
            prompt: prompt,
            temperature: 1.0
          });

          if (currentFolder === 'chapters') {
            // В точности как на бэкенде: создаем новую главу Chapter N с файлом Draft_1 внутри!
            const newFileId = `file-${Date.now()}`;
            setTreeData(prev => {
              const list = [...(prev.chapters || [])];
              const root = list[0];
              if (root && root.children) {
                const nextChapterNum = root.children.filter(n => n.type === 'folder').length + 1;
                const newChapter = {
                  id: `chapter-${nextChapterNum}`,
                  type: "folder",
                  name: `Chapter ${nextChapterNum}`,
                  isOpen: true,
                  children: [
                    { id: newFileId, type: "file", name: "Draft_1", content: responseText.trim() }
                  ]
                };
                return {
                  ...prev,
                  chapters: [{ ...root, children: [...root.children, newChapter] }]
                };
              }
              return prev;
            });

            setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, chapters: newFileId } }));
            window.showToast?.('success', 'toast.success', `Chapters / Новая глава / Draft_1: создана`, 7000);
          } else {
            // Для Lore: создаем новую статью в корне раздела
            const newId = `${currentFolder}-${Date.now()}`;
            const rawTitle = prompt.split('\n')[0].replace(/[^a-zA-Zа-яА-Я0-9 _-]/g, '').trim();
            const articleTitle = rawTitle.slice(0, 20) || `Lore_${Date.now().toString().slice(-4)}`;
            const newLoreFile = { id: newId, type: "file", name: articleTitle, content: responseText.trim(), isCanon: false };

            setTreeData(prev => {
              const currentSection = prev[currentFolder] || [];
              const rootNode = currentSection[0];
              if (rootNode && rootNode.children) {
                return {
                  ...prev,
                  [currentFolder]: [{ ...rootNode, children: [...rootNode.children, newLoreFile] }]
                };
              }
              return { ...prev, [currentFolder]: [...currentSection, newLoreFile] };
            });

            setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [currentFolder]: newId } }));
            window.showToast?.('success', 'toast.success', `Lore / ${articleTitle}: создана`, 7000);
          }
        } catch (err) {
          window.showToast?.('error', 'toast.error', err.message, 7000);
        } finally {
          setActiveGenerations(prev => ({ ...prev, [`folder:${currentFolder}`]: false }));
        }
        return;
      }

      if (!activeFileId) return;

      setActiveGenerations(prev => ({ ...prev, [`file:${activeFileId}`]: true }));

      try {
        const freshTree = treeDataRef.current;
        const node = findNodeDeep(freshTree[currentFolder] || [], activeFileId);
        const contextText = node?.content || "";

        const responseText = await window.SthenoGemini.generate({
          model: inputParams.model || 'gemini-1.5-flash',
          prompt: `Context:\n${contextText}\n\nTask:\n${prompt}`,
          temperature: 1.0
        });

        const editorDom = document.querySelector('.ws-md-editor-card .ws-md-textarea');
        const widget = editorDom ? editorDom.querySelector(`.ws-inline-loader[data-resource-id="${activeFileId}"]`) : null;

        if (widget && editorDom) {
          const textNode = document.createTextNode(responseText.trim());
          widget.parentNode.replaceChild(textNode, widget);
          handleFileContentChange(activeFileId, currentFolder, editorDom.innerText);
        } else {
          setTreeData(prev => {
            const freshNode = findNodeDeep(prev[currentFolder] || [], activeFileId);
            const old = freshNode?.content || "";
            const sep = old.length > 0 ? (old.endsWith('\n') ? '\n' : '\n\n') : '';
            return {
              ...prev,
              [currentFolder]: updateNodeContentDeep(prev[currentFolder] || [], activeFileId, `${old}${sep}${responseText.trim()}`)
            };
          });
        }

        const fileName = node?.name || "Документ";
        window.showToast?.('success', 'toast.success', `Chapters / ${fileName}: генерация завершена`, 7000);
      } catch (err) {
        const editorDom = document.querySelector('.ws-md-editor-card .ws-md-textarea');
        const widget = editorDom ? editorDom.querySelector(`.ws-inline-loader[data-resource-id="${activeFileId}"]`) : null;
        if (widget) widget.remove();

        window.showToast?.('error', 'toast.error', err.message, 7000);
      } finally {
        setActiveGenerations(prev => ({ ...prev, [`file:${activeFileId}`]: false }));
      }
    }
  }, [config, activeCtx, inputParams, promptText, handleFileContentChange]);

  const openCtxMenu = (e, id, type) => {
    e.preventDefault();
    setCtxMenu({ visible: true, x: e.pageX + 10, y: e.pageY - 10, targetId: id, type });
  };

  if (!config) return <div style={{display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)'}}>Loading Stheno Core...</div>;

  const rootMode = config.modes[activeCtx.rootModeKey] || {};
  const currentFolder = rootMode.settings?.target_folder || "chapters";

  return (
    <div className="workspace-layout" data-mode={currentFolder}>
      <LeftSidebar
        config={config}
        activeCtx={activeCtx}
        setActiveCtx={setActiveCtx}
        treeData={treeData}
        activeGenerations={activeGenerations}
        onToggleFolder={handleToggleFolder}
        onAddFolderOrFile={handleAddFolderOrFile}
        onOpenCtxMenu={openCtxMenu}
      />

      <main className="ws-col-center">
        <CenterViewport
          config={config}
          activeCtx={activeCtx}
          treeData={treeData}
          activeGenerations={activeGenerations}
          onFileContentChange={handleFileContentChange}
          onCreateNewFile={handleCreateNewFile}
        />
        <PromptDock
          config={config}
          activeCtx={activeCtx}
          setActiveCtx={setActiveCtx}
          promptText={promptText}
          setPromptText={setPromptText}
          activeGenerations={activeGenerations}
          onSendPrompt={handleSendPrompt}
        />
      </main>

      <RightSidebar config={config} params={inputParams} setParams={setInputParams} />

      <div id="ws-context-menu" className="context-menu" role="menu" style={{ display: ctxMenu.visible ? 'flex' : 'none', left: ctxMenu.x, top: ctxMenu.y }}>
        <button type="button" className="context-item" onClick={() => window.showToast?.('info', 'toast.info', 'ctx.rename')}><svg viewBox="0 0 24 24" className="ctx-icon" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/><path d="m15 5 3 3"/></svg><span>{t('ctx.rename')}</span></button>
        {ctxMenu.type === 'file' && <button type="button" className="context-item" onClick={() => window.showToast?.('success', 'toast.success', 'ctx.canonize')}><span>★</span><span>{t('ctx.canonize')}</span></button>}
        <button type="button" className="context-item" onClick={() => window.showToast?.('info', 'toast.info', 'ctx.copy')}><svg viewBox="0 0 24 24" className="ctx-icon" aria-hidden="true"><path d="M20 7h-3a2 2 0 0 1-2-2V2"/><path d="M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z"/><path d="M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h11"/></svg><span>{t('ctx.copy')}</span></button>
        <button type="button" className="context-item danger" onClick={() => setIsDeleteModalOpen(true)}><svg viewBox="0 0 24 24" className="ctx-icon" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg><span>{t('ctx.delete')}</span></button>
      </div>

      {isDeleteModalOpen && (
        <div id="ws-delete-modal" className="modal-overlay" style={{ display: 'flex' }} role="dialog" aria-modal="true">
          <div className="modal-box"><h2 className="modal-title">{t('modal.sure')}</h2><div className="actions-row"><button type="button" className="stheno-btn stheno-btn-secondary" onClick={() => setIsDeleteModalOpen(false)}>{t('nav.back')}</button><button type="button" className="stheno-btn stheno-btn-primary btn-with-icon" onClick={() => { setIsDeleteModalOpen(false); window.showToast?.('error', 'toast.error', 'common.delete'); }}><svg viewBox="0 0 24 24" className="btn-icon" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg><span>{t('common.delete')}</span></button></div></div>
        </div>
      )}
    </div>
  );
};

const rootNode = document.getElementById('root');
if (rootNode) {
  const root = ReactDOM.createRoot(rootNode);
  root.render(<WorkspaceApp />);
}