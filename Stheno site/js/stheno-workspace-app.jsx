/**
 * STHENO WORKSPACE APP (React 18 SPA) - CLEAN ARCHITECTURE
 * - Чистый нативный редактор без contentEditable и DOM-мутаций.
 * - Единый резолвер контекста режимов (targetFolder, structure, newIfEmpty).
 * - Строгая реализация 4 правил блокировок и состояний current.
 * - Полная готовность к подключению реального REST API.
 */
const { useState, useEffect, useRef, useCallback, useMemo } = React;

// ==========================================
// 1. БАЗОВЫЕ СТИЛИ ЛОАДЕРОВ
// ==========================================
if (!document.getElementById('stheno-injected-styles')) {
  const style = document.createElement('style');
  style.id = 'stheno-injected-styles';
  style.textContent = `
    .ws-inline-loader { display: inline-flex; align-items: center; gap: 5px; user-select: none; }
    .ws-inline-loader .loader-dot { width: 7px; height: 7px; border-radius: 50%; animation: dotPulse 1.4s infinite ease-in-out both; }
    .ws-tree-generating-dot { width: 7px; height: 7px; border-radius: 50%; background-color: var(--heading-1); margin-left: auto; flex-shrink: 0; animation: dotPulse 1.2s infinite ease-in-out; }
    .ws-prompt-dock-loader { display: flex; align-items: center; margin-left: auto; padding-right: 6px; }
  `;
  document.head.appendChild(style);
}

// ==========================================
// 2. ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ
// ==========================================
// Защита от рекурсии: вызываем window.t только если это внешняя функция словаря
const t = (key) => {
  if (typeof window.t === 'function' && window.t !== t) {
    return window.t(key);
  }
  return key;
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

const updateNodeContentDeep = (nodes, id, newContent) =>
  nodes.map(n => {
    if (n.id === id) return { ...n, content: newContent };
    if (n.children) return { ...n, children: updateNodeContentDeep(n.children, id, newContent) };
    return n;
  });

/** Единый резолвер контекста режима: исключает дублирование в сайдбарах и доке */
const resolveModeContext = (config, activeCtx) => {
  const modes = config?.modes || {};
  const rootMode = modes[activeCtx.rootModeKey] || {};
  const activeMode = modes[activeCtx.activeModeKey] || rootMode;

  const targetFolder = rootMode.target_folder || rootMode.settings?.target_folder || "chapters";
  const structure = rootMode.structure || (activeCtx.rootModeKey === 'stheno' ? 'chat' : 'sequence');
  const newIfEmpty = Boolean(activeMode.settings?.new_if_empty ?? rootMode.settings?.new_if_empty);
  const ui = activeMode.ui || config?.default_ui || {};

  return { rootMode, activeMode, targetFolder, structure, newIfEmpty, ui };
};

// ==========================================
// 3. UI-КОМПОНЕНТЫ
// ==========================================
const DropdownField = ({ label, items, value, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useClickOutside(() => setIsOpen(false));

  return (
    <div className="ws-field-group" ref={ref}>
      <label className="ws-field-label">{t(label) || label}</label>
      <div className={`ws-dropdown-wrapper ${isOpen ? 'is-open' : ''}`}>
        <button type="button" className="ws-select-pill-btn" onClick={() => setIsOpen(!isOpen)} aria-expanded={isOpen}>
          <span className="ws-select-value">{value}</span>
          <svg className="ws-pill-chevron" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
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

const FileTreeNodes = ({ nodes, activeFileId, targetFolder, structure, activeGenerations, onSelect, onToggleFolder, onAddFolderOrFile, onContextMenu }) => {
  return nodes.map(node => {
    if (node.type === 'folder') {
      const isRootFolder = node.id.endsWith('-root');
      // ПРАВИЛО 3: Красная точка у папки горит ТОЛЬКО для wiki (для sequence отключена)
      const isFolderLocked = isRootFolder && structure !== 'sequence' && Boolean(activeGenerations[`folder:${targetFolder}`]);
      const buttonTitle = structure === 'sequence' && isRootFolder
        ? (t('tree.add_chapter') || 'Create new chapter')
        : (t('tree.add_chapter_file') || 'Create file');

      return (
        <React.Fragment key={node.id}>
          <div className={`ws-folder-pill ${node.isOpen ? '' : 'is-collapsed'}`} onContextMenu={(e) => onContextMenu(e, node.id, 'folder')}>
            <button type="button" className="ws-folder-toggle-btn" aria-expanded={node.isOpen} onClick={() => onToggleFolder(node.id, targetFolder)}>
              <svg className="ws-folder-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
              <span>{node.name}</span>
            </button>
            {isFolderLocked && <span className="ws-tree-generating-dot" title="Generating..."/>}
            {structure === 'sequence' && (
              <button
                type="button"
                className="ws-add-file-btn"
                title={buttonTitle}
                onClick={(e) => { e.stopPropagation(); onAddFolderOrFile(node.id, targetFolder); }}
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
                targetFolder={targetFolder}
                structure={structure}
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
    // ПРАВИЛО 4: Красная точка ТОЛЬКО у блокированного файла
    const isFileLocked = Boolean(activeGenerations[`file:${node.id}`]);
    const activeClass = isActive ? (structure === 'sequence' ? 'is-canon-active' : 'is-lore-active') : '';

    return (
      <div key={node.id} className={`ws-file-pill ${activeClass}`} onClick={() => onSelect(node.id)} onContextMenu={(e) => onContextMenu(e, node.id, 'file')}>
        <span className="ws-file-name">{node.name}</span>
        {isFileLocked && <span className="ws-tree-generating-dot" title="Generating..."/>}
        {node.isCanon && !isFileLocked && <span className="ws-canon-star">★</span>}
      </div>
    );
  });
};

// ==========================================
// 4. НАДЕЖНЫЙ МАРКДАУН-РЕДАКТОР (TEXTAREA)
// ==========================================
const MarkdownContentEditor = ({ fileContent, isEditorBlocked, onContentChange }) => (
  <div className="ws-md-editor-card">
    <textarea
      className="ws-md-textarea"
      value={fileContent}
      disabled={isEditorBlocked}
      onChange={(e) => onContentChange(e.target.value)}
      placeholder="# Markdown..."
      style={{
        outline: 'none',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        overflowY: 'auto',
        height: '100%',
        cursor: isEditorBlocked ? 'not-allowed' : 'text'
      }}
    />
  </div>
);

// ==========================================
// 5. ОСНОВНЫЕ ПАНЕЛИ
// ==========================================
const LeftSidebar = ({ config, activeCtx, setActiveCtx, treeData, activeGenerations, onToggleFolder, onAddFolderOrFile, onOpenCtxMenu }) => {
  const { targetFolder, structure } = resolveModeContext(config, activeCtx);
  const activeFileId = activeCtx.activeFiles[targetFolder];

  const defocus = () => setActiveCtx(prev => ({
    ...prev,
    activeFiles: { ...prev.activeFiles, [targetFolder]: structure === 'chat' ? 'new' : null }
  }));

  const handleSelect = (id) => setActiveCtx(prev => ({
    ...prev,
    activeFiles: { ...prev.activeFiles, [targetFolder]: id }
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
          {structure !== 'chat' ? (
            <div className={`ws-mode-view ws-mode-view-${targetFolder}`} style={{display: 'flex'}}>
              {structure === 'wiki' && (
                <div className="ws-lore-toolbar">
                  <button type="button" className="ws-lore-tool-btn" title={t('lore.new_file')} onClick={() => onAddFolderOrFile(`${targetFolder}-root`, targetFolder)}>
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
                nodes={treeData[targetFolder] || []}
                activeFileId={activeFileId}
                targetFolder={targetFolder}
                structure={structure}
                activeGenerations={activeGenerations}
                onSelect={handleSelect}
                onToggleFolder={onToggleFolder}
                onAddFolderOrFile={onAddFolderOrFile}
                onContextMenu={onOpenCtxMenu}
              />
            </div>
          ) : (
            <div className="ws-mode-view ws-mode-view-stheno" style={{display: 'flex'}}>
              <button type="button" className={`ws-stheno-new-btn ${activeFileId === 'new' ? 'is-active' : ''}`} onClick={() => handleSelect('new')}>
                {t('stheno.new_chat')}
              </button>
              <span className="ws-history-section-title">{t('stheno.history_title')}</span>
              <ul className="ws-chat-history-list">
                {(treeData[targetFolder] || []).map(chat => (
                  <li key={chat.id}>
                    <button type="button" className={`ws-chat-item-btn ${activeFileId === chat.id ? 'is-active' : ''}`} onClick={() => handleSelect(chat.id)} onContextMenu={(e) => onOpenCtxMenu(e, chat.id, 'chat')}>
                      <span>{chat.title}</span>
                      {Boolean(activeGenerations[`chat:${chat.id}`]) && <span className="ws-tree-generating-dot" title="Generating..."/>}
                    </button>
                  </li>
                ))}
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
  const { targetFolder, structure } = resolveModeContext(config, activeCtx);
  const activeFileId = activeCtx.activeFiles[targetFolder];
  const isGeneratingInThisFile = Boolean(activeGenerations[`file:${activeFileId}`]);

  // 1. CHAT VIEW
  if (structure === 'chat') {
    const currentChat = (treeData[targetFolder] || []).find(c => c.id === activeFileId);
    const messages = currentChat?.messages || [];

    return (
      <div className="ws-editor-viewport has-file-open">
        <div className="ws-active-document-view" style={{display: 'flex'}}>
          <div className="ws-chat-thread-card">
            {messages.map((m, idx) => (
              m.isLoading ? (
                <div key={idx} className="chat-bubble chat-bubble-stheno">
                  <span className="bubble-sender-name">Stheno</span>
                  <div className="chat-bubble-loader">
                    <span>{t('chat.thinking') || 'Thinking'}</span>
                    <div className="loader-dot"/><div className="loader-dot"/><div className="loader-dot"/>
                  </div>
                </div>
              ) : (
                <div key={idx} className={`chat-bubble ${m.role === 'user' ? 'chat-bubble-user' : 'chat-bubble-stheno'}`}>
                  <span className="bubble-sender-name">{m.role === 'user' ? 'You' : 'Stheno'}</span>
                  {m.text}
                </div>
              )
            ))}
          </div>
        </div>
      </div>
    );
  }

  // 2. EMPTY STATE
  if (!activeFileId) {
    return (
      <div className="ws-editor-viewport">
        <div className="ws-empty-state-card">
          {structure === 'wiki' ? (
            <div className="ws-lore-manual-row">
              <button type="button" className="ws-lore-pencil-btn" onClick={() => onCreateNewFile(targetFolder)}>
                <svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/><path d="m15 5 3 3"/></svg>
              </button>
              <span className="ws-lore-manual-text">{t('empty.lore_text') || 'Create Manually'}</span>
            </div>
          ) : (
            <>
              <span className="ws-empty-state-title">{t('empty.chapters_title')}</span>
              <button type="button" className="ws-empty-add-btn" title={t('empty.chapters_btn')} onClick={() => onCreateNewFile(targetFolder)}>
                <svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  // 3. DOCUMENT VIEW
  const activeNode = findNodeDeep(treeData[targetFolder] || [], activeFileId);
  return (
    <div className="ws-editor-viewport has-file-open">
      <div className="ws-active-document-view" style={{display: 'flex'}}>
        <MarkdownContentEditor
          fileContent={activeNode?.content || ""}
          isEditorBlocked={isGeneratingInThisFile}
          onContentChange={(val) => onFileContentChange(activeFileId, targetFolder, val)}
        />
      </div>
    </div>
  );
};

const PromptDock = ({ config, activeCtx, setActiveCtx, promptText, setPromptText, activeGenerations, onSendPrompt }) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useClickOutside(() => setIsMenuOpen(false));

  const modes = config.modes || {};
  const { activeMode, targetFolder, structure, newIfEmpty, ui } = resolveModeContext(config, activeCtx);
  const activeFileId = activeCtx.activeFiles[targetFolder];

  const rootModes = Object.keys(modes).filter(key => !modes[key].parent);
  // Подрежимы корректно фильтруются по родителю
  const childModes = Object.keys(modes).filter(key => modes[key].parent?.includes(activeCtx.rootModeKey));

  const isFolderLocked = Boolean(activeGenerations[`folder:${targetFolder}`]);
  const isFileLocked = Boolean(activeGenerations[`file:${activeFileId}`]);
  const isChatLocked = Boolean(activeGenerations[`chat:${activeFileId}`]);
  const isSectionLocked = structure === 'chat' ? isChatLocked : (isFolderLocked || isFileLocked);

  // ПРАВИЛО 1 и 2: newIfEmpty открывает ввод без файла
  const isInputAllowed = structure === 'chat' || Boolean(activeFileId) || newIfEmpty;
  // ПРАВИЛО 3 и 4: при любой блокировке плашка сворачивается
  const hasFile = isInputAllowed && !isSectionLocked;
  const canSend = promptText.trim().length > 0 && !isSectionLocked;

  const barStyle = { '--bar-accent': ui.accent_color, '--bar-accent-bg': ui.accent_bg };

  const handleModeSelect = (key, isRoot) => {
    setActiveCtx(prev => ({ ...prev, activeModeKey: key, rootModeKey: isRoot ? key : prev.rootModeKey }));
    setIsMenuOpen(false);
  };

  return (
    <div className="ws-prompt-dock">
      <div className={`ws-prompt-bar ${hasFile ? 'has-file' : ''}`} style={barStyle}>
        <div className="ws-prompt-top-row">
          <div className={`ws-mode-selector-wrap ${isMenuOpen ? 'is-open' : ''}`} ref={menuRef}>
            <button type="button" className="ws-mode-pill-btn" onClick={() => setIsMenuOpen(!isMenuOpen)}>
              {ui.label || activeCtx.activeModeKey}
            </button>
            <div className="ws-mode-menu-up" role="menu">
              {rootModes.map(rk => (
                <React.Fragment key={rk}>
                  <button
                    type="button"
                    className={`ws-mode-menu-item ${activeCtx.activeModeKey === rk ? 'is-active' : ''}`}
                    style={activeCtx.activeModeKey === rk ? { backgroundColor: modes[rk].ui?.accent_bg, color: modes[rk].ui?.accent_color } : {}}
                    onClick={() => handleModeSelect(rk, true)}
                  >
                    {modes[rk].ui?.label || rk}
                  </button>
                  {activeCtx.rootModeKey === rk && childModes.length > 0 && (
                    <div className="ws-mode-tree-branch">
                      {childModes.map(ck => (
                        <button
                          key={ck}
                          type="button"
                          className={`ws-mode-menu-item ${activeCtx.activeModeKey === ck ? 'is-active' : ''}`}
                          style={activeCtx.activeModeKey === ck ? { backgroundColor: modes[ck].ui?.accent_bg, color: modes[ck].ui?.accent_color } : {}}
                          onClick={() => handleModeSelect(ck, false)}
                        >
                          {modes[ck].ui?.label || ck}
                        </button>
                      ))}
                    </div>
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>

          {/* Единый лоадер в свернутом доке (горит при любой блокировке текущего раздела) */}
          {(isFolderLocked || isFileLocked) && (
            <div className="ws-prompt-dock-loader">
              <span className="ws-inline-loader">
                <span className="loader-dot" style={{ backgroundColor: ui.accent_color }}/>
                <span className="loader-dot" style={{ backgroundColor: ui.accent_color }}/>
                <span className="loader-dot" style={{ backgroundColor: ui.accent_color }}/>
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
                onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') onSendPrompt(); }}
              />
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
  const layout = config.sidebar_layout || { top: [], params: [], footer: [] };
  const updateParam = (key, val) => setParams(prev => ({ ...prev, [key]: val }));

  const getDynamicOptions = (key) => {
    if (config[key]) return config[key];
    if (config[`${key}s`]) return config[`${key}s`];
    if (key === 'lang' && config.languages) return config.languages;
    return null;
  };

  const renderField = (key) => {
    if (key === 'model') {
      return <DropdownField key={key} label="Model" items={config.models || []} value={params.model || config.models?.[0] || '—'} onChange={(val) => updateParam('model', val)} />;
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
          onChange={(e) => {
            updateParam('apiKey', e.target.value);
            e.target.classList.remove('stheno-input-danger');
            if (window.SthenoGemini) window.SthenoGemini.setApiKey(e.target.value);
          }}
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
// 6. КОРНЕВОЙ КОМПОНЕНТ APP
// ==========================================
const WorkspaceApp = () => {
  const [config, setConfig] = useState(null);
  const [treeData, setTreeData] = useState({});
  const [inputParams, setInputParams] = useState({ apiKey: '', agenda: '' });
  const [promptText, setPromptText] = useState("");
  const [, setLangTick] = useState(0);

  const [activeCtx, setActiveCtx] = useState({
    rootModeKey: 'new',
    activeModeKey: 'new',
    activeFiles: { chapters: null, lore: null, stheno: 'new' }
  });

  const [activeGenerations, setActiveGenerations] = useState({});
  const [ctxMenu, setCtxMenu] = useState({ visible: false, x: 0, y: 0, targetId: null, type: null });
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  // Единая подписка на смену языка в корне приложения
  useEffect(() => {
    const onLang = () => setLangTick(t => t + 1);
    document.addEventListener('stheno:lang-changed', onLang);
    return () => document.removeEventListener('stheno:lang-changed', onLang);
  }, []);

  useEffect(() => {
    const init = async () => {
      if (window.loadAppConfig) {
        const cfg = await window.loadAppConfig();
        setConfig(cfg);
        if (cfg.treeData) setTreeData(cfg.treeData);

        const defaults = { apiKey: window.SthenoGemini?.getApiKey() || '', agenda: '' };
        if (cfg.input_schema) {
          Object.keys(cfg.input_schema).forEach(k => {
            if (!['model', 'current', 'pinned_files'].includes(k)) {
              defaults[k] = cfg.input_schema[k] === 'auto' ? Object.keys(cfg[`${k}s`] || {})[0] : cfg.input_schema[k];
            }
          });
        }
        if (cfg.models?.length) defaults.model = cfg.models[0];
        setInputParams(defaults);
      }
    };
    init();
  }, []);

  useEffect(() => {
    const close = () => setCtxMenu(prev => ({ ...prev, visible: false }));
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);

  const handleToggleFolder = useCallback((folderId, targetFolder) => {
    setTreeData(prev => {
      const toggle = (nodes) => nodes.map(n => n.id === folderId && n.type === 'folder' ? { ...n, isOpen: !n.isOpen } : (n.children ? { ...n, children: toggle(n.children) } : n));
      return { ...prev, [targetFolder]: toggle(prev[targetFolder] || []) };
    });
  }, []);

  const handleFileContentChange = useCallback((fileId, targetFolder, newContent) => {
    setTreeData(prev => ({ ...prev, [targetFolder]: updateNodeContentDeep(prev[targetFolder] || [], fileId, newContent) }));
  }, []);

  const handleAddFolderOrFile = useCallback((targetFolderId, targetFolder) => {
    setTreeData(prev => {
      const list = [...(prev[targetFolder] || [])];
      const newFileId = `file-${Date.now()}`;
      const newFile = { id: newFileId, type: "file", name: "Draft_New", content: "" };

      const add = (nodes) => nodes.map(n => n.id === targetFolderId && n.type === 'folder'
        ? { ...n, isOpen: true, children: [...(n.children || []), newFile] }
        : (n.children ? { ...n, children: add(n.children) } : n));

      setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [targetFolder]: newFileId } }));
      return { ...prev, [targetFolder]: add(list) };
    });
  }, []);

  // Лаконичный конвейер генерации
  const handleSendPrompt = useCallback(async () => {
    const prompt = promptText.trim();
    if (!prompt) return;

    const { targetFolder, structure } = resolveModeContext(config, activeCtx);
    const activeFileId = activeCtx.activeFiles[targetFolder];
    setPromptText("");

    // 1. CHAT
    if (structure === 'chat') {
      let chatId = activeFileId;
      const userMsg = { id: Date.now(), role: "user", text: prompt };
      const loaderMsg = { id: Date.now() + 1, role: "stheno", isLoading: true };

      if (chatId === 'new') {
        chatId = `chat-${Date.now()}`;
        const newChat = { id: chatId, type: "chat", title: prompt.slice(0, 16) + "...", messages: [userMsg, loaderMsg] };
        setTreeData(prev => ({ ...prev, [targetFolder]: [newChat, ...(prev[targetFolder] || [])] }));
        setActiveCtx(prev => ({ ...prev, activeFiles: { ...prev.activeFiles, [targetFolder]: chatId } }));
      } else {
        setTreeData(prev => ({
          ...prev,
          [targetFolder]: (prev[targetFolder] || []).map(c => c.id === chatId ? { ...c, messages: [...(c.messages || []), userMsg, loaderMsg] } : c)
        }));
      }

      setActiveGenerations(prev => ({ ...prev, [`chat:${chatId}`]: true }));

      setTimeout(() => {
        setTreeData(prev => ({
          ...prev,
          [targetFolder]: (prev[targetFolder] || []).map(c => c.id === chatId
            ? { ...c, messages: c.messages.map(m => m.isLoading ? { id: Date.now(), role: "stheno", text: `Ответ Сфено на: "${prompt}"` } : m) }
            : c)
        }));
        setActiveGenerations(prev => ({ ...prev, [`chat:${chatId}`]: false }));
      }, 1500);

      return;
    }

    // 2. SEQUENCE И WIKI (БЕЗ CURRENT ИЛИ С CURRENT)
    const lockKey = activeFileId ? `file:${activeFileId}` : `folder:${targetFolder}`;
    setActiveGenerations(prev => ({ ...prev, [lockKey]: true }));

    setTimeout(() => {
      setTreeData(prev => {
        if (!activeFileId) {
          const newId = `file-${Date.now()}`;
          const newDoc = { id: newId, type: "file", name: structure === 'sequence' ? "Draft_New" : "New Entry", content: `# Generated\n\n${prompt}` };
          const list = [...(prev[targetFolder] || [])];
          setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [targetFolder]: newId } }));
          return { ...prev, [targetFolder]: list[0]?.children ? [{ ...list[0], children: [...list[0].children, newDoc] }] : [...list, newDoc] };
        }

        const node = findNodeDeep(prev[targetFolder] || [], activeFileId);
        return {
          ...prev,
          [targetFolder]: updateNodeContentDeep(prev[targetFolder] || [], activeFileId, `${(node?.content || "").trim()}\n\n${prompt}`)
        };
      });

      setActiveGenerations(prev => ({ ...prev, [lockKey]: false }));
      window.showToast?.('success', 'toast.success', activeFileId ? 'toast.file_updated' : 'toast.gen_complete');
    }, 3200);

  }, [config, activeCtx, promptText]);

  const openCtxMenu = (e, id, type) => {
    e.preventDefault();
    setCtxMenu({ visible: true, x: e.pageX + 10, y: e.pageY - 10, targetId: id, type });
  };

  if (!config) return <div style={{display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)'}}>Loading Stheno Core...</div>;

  const { targetFolder } = resolveModeContext(config, activeCtx);

  return (
    <div className="workspace-layout" data-mode={targetFolder}>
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
          onCreateNewFile={(folder) => handleAddFolderOrFile(`${folder}-root`, folder)}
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

      {/* Контекстное меню */}
      <div id="ws-context-menu" className="context-menu" role="menu" style={{ display: ctxMenu.visible ? 'flex' : 'none', left: ctxMenu.x, top: ctxMenu.y }}>
        <button type="button" className="context-item" onClick={() => window.showToast?.('info', 'toast.info', 'ctx.rename')}><svg viewBox="0 0 24 24" className="ctx-icon" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/><path d="m15 5 3 3"/></svg><span>{t('ctx.rename')}</span></button>
        {ctxMenu.type === 'file' && <button type="button" className="context-item" onClick={() => window.showToast?.('success', 'toast.success', 'ctx.canonize')}><span>★</span><span>{t('ctx.canonize')}</span></button>}
        <button type="button" className="context-item" onClick={() => window.showToast?.('info', 'toast.info', 'ctx.copy')}><svg viewBox="0 0 24 24" className="ctx-icon" aria-hidden="true"><path d="M20 7h-3a2 2 0 0 1-2-2V2"/><path d="M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z"/><path d="M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h11"/></svg><span>{t('ctx.copy')}</span></button>
        <button type="button" className="context-item danger" onClick={() => setIsDeleteModalOpen(true)}><svg viewBox="0 0 24 24" className="ctx-icon" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg><span>{t('ctx.delete')}</span></button>
      </div>

      {/* Модалка подтверждения удаления */}
      {isDeleteModalOpen && (
        <div id="ws-delete-modal" className="modal-overlay" style={{ display: 'flex' }} role="dialog" aria-modal="true">
          <div className="modal-box">
            <h2 className="modal-title">{t('modal.sure')}</h2>
            <div className="actions-row">
              <button type="button" className="stheno-btn stheno-btn-secondary" onClick={() => setIsDeleteModalOpen(false)}>{t('nav.back')}</button>
              <button type="button" className="stheno-btn stheno-btn-primary btn-with-icon" onClick={() => { setIsDeleteModalOpen(false); window.showToast?.('error', 'toast.error', 'common.delete'); }}>
                <svg viewBox="0 0 24 24" className="btn-icon" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>
                <span>{t('common.delete')}</span>
              </button>
            </div>
          </div>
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