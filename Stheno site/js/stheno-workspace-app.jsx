/**
 * STHENO WORKSPACE APP (React 18 SPA) - REST API CONNECTED
 */
(() => {
  const { useState, useEffect, useRef, useCallback } = React;
  const API_KEY_STORAGE = 'stheno_gemini_api_key';

  // ==========================================
  // 1. HELPERS
  // ==========================================
  /** Translates UI keys via global i18n dictionary */
  const t = (key) => (window.t ? window.t(key) : key);

  /** Handles outside click events to close dropdowns and menus */
  const useClickOutside = (handler) => {
    const ref = useRef(null);
    useEffect(() => {
      const listener = (e) => { if (ref.current && !ref.current.contains(e.target)) handler(e); };
      document.addEventListener('mousedown', listener);
      return () => document.removeEventListener('mousedown', listener);
    }, [handler]);
    return ref;
  };

  /** React wrapper around the shared SthenoNav.bindScrollFade helper */
  const useScrollFade = (deps = [], externalRef = null, mountKey = null) => {
    const internalRef = useRef(null);
    const ref = externalRef || internalRef;
    const ctrlRef = useRef(null);

    useEffect(() => {
      const el = ref.current;
      if (!el || !window.SthenoNav?.bindScrollFade) return;
      const ctrl = window.SthenoNav.bindScrollFade(el);
      ctrlRef.current = ctrl;
      return () => {
        ctrl.destroy();
        if (ctrlRef.current === ctrl) ctrlRef.current = null;
      };
    }, [ref, mountKey]);

    useEffect(() => { ctrlRef.current?.sync(); }, deps);

    return ref;
  };

  /** Resolves error toast text by numeric error_id: dictionary translation or "#id" code */
  const formatApiError = (errObj, fallbackStatus) => {
    const errId = errObj?.error_id ?? errObj?.errorId;
    if (errId !== null && errId !== undefined) {
      const key = `err.${errId}`;
      const translated = t(key);
      return translated !== key ? translated : `Error #${errId}`;
    }
    return errObj?.message || (fallbackStatus ? `HTTP ${fallbackStatus}` : t('err.generation_failed'));
  };

  const WARNING_ERROR_IDS = new Set([1001, 1002, 1003, 1005]);

  /** Shows orange warning toast for soft user/lock notices or red error toast for failures */
  const showErrorToast = (errObj) => {
    const errId = errObj?.error_id ?? errObj?.errorId;
    const isWarn = WARNING_ERROR_IDS.has(errId);
    window.showToast?.(isWarn ? 'warning' : 'error', isWarn ? 'toast.warning' : 'toast.error', formatApiError(errObj));
  };

  /** Executes JSON fetch against Stheno FastAPI backend with unified error extraction */
  const apiRequest = async (url, options = {}) => {
    const res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && data.error_type === 'NotAuthenticatedError') {
      location.href = 'login.html';
      throw new Error('Unauthorized');
    }
    if (!res.ok) {
      const err = new Error(formatApiError(data, res.status));
      err.status = res.status;
      err.errorType = data.error_type;
      err.errorId = data.error_id;
      throw err;
    }
    return data;
  };

  /** Recursively locates a tree node by ID */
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

  /** Resets stale activeFiles entries that no longer exist in treeData */
  const sanitizeActiveFiles = (cfg, activeFiles, tree) => {
    const next = { ...(activeFiles || {}) };
    Object.values(cfg?.modes || {}).forEach(m => {
      if (!m || m.parent || !m.target_folder) return;
      const folder = m.target_folder;
      const structure = m.structure || 'sequence';
      const curId = next[folder];
      if (!curId) return;

      const nodes = tree?.[folder] || [];
      if (structure === 'chat') {
        if (curId !== 'new' && !nodes.some(c => c.id === curId)) next[folder] = 'new';
      } else {
        const found = findNodeDeep(nodes, curId);
        if (!found || found.type !== 'file') next[folder] = null;
      }
    });
    return next;
  };

  /** Recursively updates file content immutably by ID */
  const updateNodeContentDeep = (nodes, id, newContent) =>
    nodes.map(n => {
      if (n.id === id) return { ...n, content: newContent };
      if (n.children) return { ...n, children: updateNodeContentDeep(n.children, id, newContent) };
      return n;
    });

  /** Recursively toggles open/collapsed state of all folder nodes */
  const toggleAllFoldersDeep = (nodes, openState) =>
    nodes.map(n => {
      if (n.type === 'folder') {
        return { ...n, isOpen: openState, children: n.children ? toggleAllFoldersDeep(n.children, openState) : [] };
      }
      return n;
    });

  /** Preserves folder collapsed/expanded states across server tree reloads, expanding path to revealFileId */
  const mergeTreeOpenState = (prevTree, nextTree, revealFileId = null) => {
    const collectOpenMap = (nodes, map = {}) => {
      (nodes || []).forEach(n => {
        if (n.type === 'folder') {
          map[n.id] = n.isOpen;
          if (n.children) collectOpenMap(n.children, map);
        }
      });
      return map;
    };
    const applyOpenMap = (nodes, map, section, shouldRevealSection) =>
      (nodes || []).map(n => {
        if (n.type !== 'folder') return n;
        const onRevealPath = shouldRevealSection && (n.id === `${section}-root` || revealFileId.startsWith(`${n.id}/`));
        const isOpen = onRevealPath ? true : (n.id in map ? map[n.id] : n.isOpen);
        return { ...n, isOpen, children: n.children ? applyOpenMap(n.children, map, section, shouldRevealSection) : [] };
      });

    const result = {};
    Object.entries(nextTree || {}).forEach(([section, nodes]) => {
      const prevNodes = prevTree?.[section];
      const shouldRevealSection = Boolean(revealFileId && revealFileId.startsWith(`${section}/`));
      result[section] = Array.isArray(nodes) && prevNodes
        ? applyOpenMap(nodes, collectOpenMap(prevNodes), section, shouldRevealSection)
        : nodes;
    });
    return result;
  };

  /** Collects IDs of all collapsed folders and applies them back on initial load */
  const getCollapsedFolders = (tree) => {
    const ids = [];
    const walk = (nodes) => (nodes || []).forEach(n => {
      if (n.type === 'folder') {
        if (!n.isOpen) ids.push(n.id);
        if (n.children) walk(n.children);
      }
    });
    Object.values(tree || {}).forEach(nodes => { if (Array.isArray(nodes)) walk(nodes); });
    return ids;
  };

  const applyCollapsedFolders = (tree, collapsedIds) => {
    if (!Array.isArray(collapsedIds) || !collapsedIds.length) return tree;
    const collapsedSet = new Set(collapsedIds);
    const apply = (nodes) => (nodes || []).map(n => (
      n.type === 'folder'
        ? { ...n, isOpen: !collapsedSet.has(n.id), children: apply(n.children) }
        : n
    ));
    const result = {};
    Object.entries(tree || {}).forEach(([section, nodes]) => {
      result[section] = Array.isArray(nodes) ? apply(nodes) : nodes;
    });
    return result;
  };

  /** Resolves option lists directly from config.params (or config.models for API models) */
  const resolveOptionsList = (cfg, key) => {
    if (!cfg) return [];
    if (key === 'model') return Array.isArray(cfg.models) ? cfg.models : [];
    if (key === 'thinking') return Array.isArray(cfg.thinking_levels) ? cfg.thinking_levels : ['default'];
    const raw = cfg.params?.[key]?.options;
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'object') return Object.keys(raw);
    return [];
  };

  /** Serializes chat messages as native JSON array [{role, text}] */
  const serializeChatMessages = (msgs) =>
    JSON.stringify(msgs.map(({ role, text }) => ({ role, text })), null, 2) + '\n';

  /** Resolves active mode settings, structure, UI theme, and fallback values */
  const resolveModeContext = (config, activeCtx) => {
    const modes = config?.modes || {};
    const rootMode = modes[activeCtx.rootModeKey] || {};
    const activeMode = modes[activeCtx.activeModeKey] || rootMode;

    const targetFolder = rootMode.target_folder || "chapters";
    const structure = rootMode.structure || "sequence";
    const newIfEmpty = Boolean(activeMode.settings?.new_if_empty ?? rootMode.settings?.new_if_empty);
    const scrollToBottom = Boolean(activeMode.settings?.scroll_to_bottom ?? rootMode.settings?.scroll_to_bottom ?? true);

    const defaultUi = config?.default_ui || { accent_color: "var(--accent-1)", accent_bg: "var(--accent-1-soft)" };
    const rawUi = activeMode.ui || {};
    const ui = {
      label: rawUi.label || activeCtx.activeModeKey,
      accent_color: rawUi.accent_color || defaultUi.accent_color,
      accent_bg: rawUi.accent_bg || defaultUi.accent_bg
    };

    const rawActive = activeCtx.activeFiles[targetFolder];
    const activeFileId = structure === 'chat' ? (rawActive || 'new') : (rawActive || null);

    return { rootMode, activeMode, targetFolder, structure, newIfEmpty, scrollToBottom, ui, activeFileId };
  };

  // ==========================================
  // 2. UI COMPONENTS
  // ==========================================
  /** Renders a custom styled dropdown parameter selector */
  const DropdownField = ({ label, items, value, onChange }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [menuStyle, setMenuStyle] = useState(null);
    const btnRef = useRef(null);
    const menuRef = useRef(null);

    useEffect(() => {
      if (!isOpen) return;

      const updatePos = () => {
        if (!btnRef.current) return;
        const rect = btnRef.current.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom - 12;
        const spaceAbove = rect.top - 12;
        const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;

        setMenuStyle({
          position: 'fixed',
          left: rect.left,
          width: rect.width,
          top: openUp ? 'auto' : rect.bottom + 5,
          bottom: openUp ? window.innerHeight - rect.top + 5 : 'auto',
          maxHeight: Math.min(220, Math.max(80, openUp ? spaceAbove : spaceBelow)),
          display: 'block',
          zIndex: 400
        });
      };

      updatePos();
      const onMouseDown = (e) => {
        if (btnRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
        setIsOpen(false);
      };
      const onOuterScroll = (e) => {
        if (e.target === menuRef.current) return;
        setIsOpen(false);
      };

      document.addEventListener('mousedown', onMouseDown);
      window.addEventListener('scroll', onOuterScroll, true);
      window.addEventListener('resize', updatePos);
      return () => {
        document.removeEventListener('mousedown', onMouseDown);
        window.removeEventListener('scroll', onOuterScroll, true);
        window.removeEventListener('resize', updatePos);
      };
    }, [isOpen]);

    return (
      <div className="ws-field-group">
        <label className="ws-field-label">{label}</label>
        <div className={`ws-dropdown-wrapper ${isOpen ? 'is-open' : ''}`}>
          <button ref={btnRef} type="button" className="ws-select-pill-btn" onClick={() => setIsOpen(o => !o)} aria-expanded={isOpen}>
            <span className="ws-select-value">{value}</span>
            <svg className="ws-pill-chevron" viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
          </button>
          {isOpen && menuStyle && ReactDOM.createPortal(
            <div ref={menuRef} className="ws-dropdown-menu" role="listbox" style={menuStyle}>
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
            </div>,
            document.body
          )}
        </div>
      </div>
    );
  };

  const SHOW_TREE_DOTS = false;

  /** Renders the shared 3-dot SVG menu button */
  const DotsButton = ({ onClick }) => (
    <button
      type="button"
      className="ws-item-dots-btn"
      aria-label={t('nav.tools')}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={onClick}
      dangerouslySetInnerHTML={{ __html: window.SthenoNav?.DOTS_ICON_SVG || '' }}
    />
  );

  /** Recursively renders file tree folders and document pills */
  const FileTreeNodes = ({ nodes, depth = 0, activeFileId, targetFolder, structure, activeGenerations, dnd, onSelect, onToggleFolder, onAddFile, onContextMenu }) => {
    const canDrag = structure === 'wiki';

    return nodes.map(node => {
      if (node.type === 'folder') {
        const isRootFolder = node.id.endsWith('-root');
        const isFolderLocked = isRootFolder && structure !== 'sequence' && Boolean(activeGenerations[`folder:${targetFolder}`]);
        const buttonTitle = structure === 'sequence' && isRootFolder ? t('tree.add_chapter') : t('tree.add_chapter_file');
        const isDragging = canDrag && dnd?.dragState?.id === node.id;
        const isDropTarget = canDrag && !isRootFolder && dnd?.dragState?.dropTargetId === node.id;

        return (
          <React.Fragment key={node.id}>
            <div
              className={`ws-folder-pill ${node.isOpen ? '' : 'is-collapsed'} ${isDragging ? 'is-dragging-source' : ''} ${isDropTarget ? 'is-drop-target' : ''}`}
              data-drop-folder={canDrag && !isRootFolder ? node.id : undefined}
              onPointerDown={canDrag && !isRootFolder ? (e) => dnd?.startDrag(e, node) : undefined}
              onContextMenu={(e) => { if (!isRootFolder) onContextMenu(e, node.id, 'folder', node.name); }}
            >
              <button
                type="button"
                className="ws-folder-toggle-btn"
                aria-expanded={node.isOpen}
                onClick={() => { if (!dnd?.shouldSuppressClick()) onToggleFolder(node.id, targetFolder); }}
              >
                <svg className="ws-folder-chevron" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
                <span>{node.name}</span>
              </button>
              {isFolderLocked && <span className="ws-tree-generating-dot" title={t('status.generating')}/>}
              {structure === 'sequence' && (
                <button
                  type="button"
                  className="ws-add-file-btn"
                  title={buttonTitle}
                  onClick={(e) => { e.stopPropagation(); onAddFile(node.id, targetFolder, structure); }}
                >
                  <svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                </button>
              )}
              {SHOW_TREE_DOTS && !isRootFolder && structure !== 'sequence' && (
                <DotsButton onClick={(e) => onContextMenu(e, node.id, 'folder', node.name)} />
              )}
            </div>
            {node.isOpen && node.children && (
              <div className="ws-tree-branch">
                <FileTreeNodes
                  nodes={node.children}
                  depth={depth + 1}
                  activeFileId={activeFileId}
                  targetFolder={targetFolder}
                  structure={structure}
                  activeGenerations={activeGenerations}
                  dnd={dnd}
                  onSelect={onSelect}
                  onToggleFolder={onToggleFolder}
                  onAddFile={onAddFile}
                  onContextMenu={onContextMenu}
                />
              </div>
            )}
          </React.Fragment>
        );
      }

      const isActive = node.id === activeFileId;
      const isFileLocked = Boolean(activeGenerations[`file:${node.id}`]);
      const activeClass = isActive ? (structure === 'sequence' ? 'is-canon-active' : 'is-lore-active') : '';
      const isDragging = canDrag && dnd?.dragState?.id === node.id;

      return (
        <div
          key={node.id}
          className={`ws-file-pill ${activeClass} ${isDragging ? 'is-dragging-source' : ''}`}
          style={{ '--depth': depth }}
          onPointerDown={canDrag ? (e) => dnd?.startDrag(e, node) : undefined}
          onClick={() => { if (!dnd?.shouldSuppressClick()) onSelect(node.id); }}
          onContextMenu={(e) => onContextMenu(e, node.id, 'file', node.name)}
        >
          <span className="ws-file-name">{node.name}</span>
          {isFileLocked && <span className="ws-tree-generating-dot" title={t('status.generating')}/>}
          {node.isCanon && !isFileLocked && <span className="ws-canon-star">★</span>}
          {SHOW_TREE_DOTS && <DotsButton onClick={(e) => onContextMenu(e, node.id, 'file', node.name)} />}
        </div>
      );
    });
  };

  // ==========================================
  // 3. MARKDOWN EDITOR
  // ==========================================
  /** Renders controlled markdown textarea locked as readOnly during generation */
  const MarkdownContentEditor = ({ fileId, fileContent, isEditorBlocked, scrollToBottom, onContentChange }) => {
    const textareaRef = useRef(null);
    useScrollFade([fileContent], textareaRef, fileId);

    useEffect(() => {
      if (!scrollToBottom || !textareaRef.current) return;
      const el = textareaRef.current;
      requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
    }, [fileId, scrollToBottom]);

    return (
      <div className="ws-md-editor-card">
        <textarea
          ref={textareaRef}
          className="ws-md-textarea scroll-fade"
          value={fileContent}
          readOnly={isEditorBlocked}
          onChange={(e) => onContentChange(e.target.value)}
          placeholder="# Markdown..."
        />
      </div>
    );
  };

  // ==========================================
  // 4. WORKSPACE PANELS
  // ==========================================
  /** Renders left navigation sidebar with file tree, chat history, and action bar */
  const LeftSidebar = ({ config, activeCtx, setActiveCtx, treeData, activeGenerations, dnd, onToggleFolder, onToggleAllFolders, onAddFile, onOpenNewFolderModal, onOpenCtxMenu, onBeforeNavigate }) => {
    const { targetFolder, structure, activeFileId } = resolveModeContext(config, activeCtx);
    const treeRef = useScrollFade([treeData, targetFolder, structure]);
    const settingsHref = window.SthenoNav ? window.SthenoNav.buildSettingsUrl() : 'settings.html?from=workspace';
    const isDropRoot = structure === 'wiki' && dnd?.dragState?.dropTargetId === '';

    const handleLinkNavigate = async (e, url) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      if (onBeforeNavigate) await onBeforeNavigate();
      location.href = url;
    };

    const defocus = () => setActiveCtx(prev => ({
      ...prev,
      activeFiles: { ...prev.activeFiles, [targetFolder]: structure === 'chat' ? 'new' : null }
    }));

    const handleSelect = (id) => setActiveCtx(prev => ({
      ...prev,
      activeFiles: { ...prev.activeFiles, [targetFolder]: id }
    }));

    return (
      <aside className="ws-col-left" aria-label={t('nav.explorer')}>
        <div className="ws-file-panel hatched-card">
          <div className="ws-logo-header">
            <img src="workspace_logo.jpg" alt="Stheno" useMap="#ws-logo-map" className="ws-tree-logo" />
            <map name="ws-logo-map" id="ws-logo-map">
              <area shape="default" href="#" onClick={(e) => { e.preventDefault(); defocus(); }} alt={t('tree.deselect')} title={t('tree.deselect')} />
            </map>
          </div>
          <hr className="stheno-divider" />

          {structure === 'wiki' && (
            <div className="ws-lore-toolbar">
              <button type="button" className="ws-lore-tool-btn" title={t('lore.new_file')} onClick={() => onAddFile(`${targetFolder}-root`, targetFolder, structure)}>
                <svg viewBox="0 0 24 24"><path d="M12 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.375 2.625a2.121 2.121 0 1 1 3 3L12 15l-4 1 1-4Z"/></svg>
              </button>
              <button type="button" className="ws-lore-tool-btn" title={t('lore.new_folder')} onClick={() => onOpenNewFolderModal(targetFolder)}>
                <svg viewBox="0 0 24 24"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>
              </button>
              <button type="button" className="ws-lore-tool-btn" title={t('lore.toggle_all')} onClick={() => onToggleAllFolders(targetFolder)}>
                <svg viewBox="0 0 24 24"><polyline points="7 15 12 20 17 15"/><polyline points="7 9 12 4 17 9"/></svg>
              </button>
            </div>
          )}

          {structure === 'chat' && (
            <>
              <button type="button" className={`ws-stheno-new-btn ${activeFileId === 'new' ? 'is-active' : ''}`} onClick={() => handleSelect('new')}>
                {t('stheno.new_chat')}
              </button>
              <span className="ws-history-section-title">{t('stheno.history_title')}</span>
            </>
          )}

          <div
            className={`ws-tree-drop-zone ${isDropRoot ? 'is-drop-root-target' : ''}`}
            data-drop-root={structure === 'wiki' ? targetFolder : undefined}
          >
            <div ref={treeRef} className="ws-tree-container scroll-fade">
              {structure !== 'chat' ? (
                <div className={`ws-mode-view ws-mode-view-${targetFolder}`} data-structure={structure}>
                  <FileTreeNodes
                    nodes={treeData[targetFolder] || []}
                    activeFileId={activeFileId}
                    targetFolder={targetFolder}
                    structure={structure}
                    activeGenerations={activeGenerations}
                    dnd={dnd}
                    onSelect={handleSelect}
                    onToggleFolder={onToggleFolder}
                    onAddFile={onAddFile}
                    onContextMenu={onOpenCtxMenu}
                  />
                </div>
              ) : (
                <div className="ws-mode-view ws-mode-view-stheno" data-structure="chat">
                  <ul className="ws-chat-history-list" aria-label={t('stheno.history_aria')}>
                    {(treeData[targetFolder] || []).map(chat => (
                      <li key={chat.id}>
                        <div
                          className={`ws-chat-item-btn ${activeFileId === chat.id ? 'is-active' : ''}`}
                          onClick={() => handleSelect(chat.id)}
                          onContextMenu={(e) => onOpenCtxMenu(e, chat.id, 'chat', chat.title)}
                        >
                          <span className="ws-chat-title">{chat.title}</span>
                          {(Boolean(activeGenerations[`file:${chat.id}`]) || Boolean(activeGenerations[`chat:${chat.id}`])) && <span className="ws-tree-generating-dot" title={t('status.generating')}/>}
                          <DotsButton onClick={(e) => onOpenCtxMenu(e, chat.id, 'chat', chat.title)} />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>

        <footer className="ws-bottom-bar hatched-card">
          <a href="vaults.html" className="ws-circle-btn btn-ws-logout" title={t('nav.exit_vault')} onClick={(e) => handleLinkNavigate(e, 'vaults.html')}>
            <svg viewBox="0 0 100 100" strokeWidth="8.5" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor"><rect x="20" y="24" width="28" height="52" rx="4"/><line x1="24" y1="42" x2="38" y2="28" strokeWidth="7"/><line x1="24" y1="60" x2="44" y2="40" strokeWidth="7"/><line x1="30" y1="72" x2="44" y2="58" strokeWidth="7"/><polygon points="48,16 76,26 76,74 48,84"/><path d="M 76 36 L 84 36"/><path d="M 76 64 L 84 64"/></svg>
          </a>
          <a href={settingsHref} className="ws-circle-btn btn-ws-settings" title={t('nav.settings')} onClick={(e) => handleLinkNavigate(e, settingsHref)}>
            <svg viewBox="0 0 24 24"><path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/></svg>
          </a>
          <button
            type="button"
            className="ws-circle-btn btn-ws-export"
            title={t('nav.export')}
            onClick={async () => {
              if (onBeforeNavigate) await onBeforeNavigate();
              location.href = `/api/vaults/export?vault_name=${encodeURIComponent(window.SthenoNav ? window.SthenoNav.getVaultName() : 'Vault_1')}`;
            }}
          >
            <svg viewBox="0 0 24 24" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor"><path d="M12 3v13"/><polyline points="7 11 12 16 17 11"/><line x1="5" y1="20" x2="19" y2="20"/></svg>
          </button>
        </footer>
      </aside>
    );
  };

  /** Renders center workspace area: chat thread, empty state, or markdown editor */
  const CenterViewport = ({ config, activeCtx, treeData, optimisticChat, activeGenerations, onFileContentChange, onCreateNewFile, onSaveChatMessages, onRegenerateMessage }) => {
    const { targetFolder, structure, scrollToBottom, activeFileId } = resolveModeContext(config, activeCtx);
    const isGeneratingInThisFile = Boolean(activeGenerations[`file:${activeFileId}`]);
    const chatScrollRef = useRef(null);
    const editAreaRef = useRef(null);
    const [editingIdx, setEditingIdx] = useState(null);
    const [editingText, setEditingText] = useState('');
    const [copiedIdx, setCopiedIdx] = useState(null);

    const resizeEditArea = (el) => {
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight + 4}px`;
    };

    const currentChat = structure === 'chat' ? (treeData[targetFolder] || []).find(c => c.id === activeFileId) : null;
    const baseMessages = currentChat?.messages || [];
    const showOptimistic = optimisticChat && (optimisticChat.chatId === activeFileId);
    const chatMessages = showOptimistic ? [...baseMessages, ...optimisticChat.messages] : baseMessages;
    const isChatBusy = isGeneratingInThisFile || Boolean(activeGenerations[`chat:${activeFileId}`]) || Boolean(showOptimistic);
    useScrollFade([structure, activeFileId, chatMessages.length], chatScrollRef);

    useEffect(() => {
      setEditingIdx(null);
      setEditingText('');
      setCopiedIdx(null);
    }, [activeFileId]);

    useEffect(() => {
      if (editingIdx !== null && editAreaRef.current) {
        resizeEditArea(editAreaRef.current);
      }
    }, [editingIdx]);

    useEffect(() => {
      if (structure !== 'chat' || !scrollToBottom || !chatScrollRef.current) return;
      const el = chatScrollRef.current;
      requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
    }, [structure, activeFileId, chatMessages.length, scrollToBottom]);

    const handleCopyBubble = (idx, text) => {
      navigator.clipboard?.writeText(text || '');
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(cur => (cur === idx ? null : cur)), 1200);
    };

    const handleSaveEdit = async (idx) => {
      const nextText = editingText.trim();
      if (!nextText) return;
      const nextMsgs = baseMessages.map((msg, i) => (i === idx ? { ...msg, text: nextText } : msg));
      setEditingIdx(null);
      await onSaveChatMessages(activeFileId, targetFolder, nextMsgs);
    };

    const handleDeleteBubble = async (idx) => {
      const nextMsgs = baseMessages.filter((_, i) => i !== idx);
      await onSaveChatMessages(activeFileId, targetFolder, nextMsgs);
    };

    if (structure === 'chat') {
      return (
        <div className="ws-editor-viewport has-file-open">
          <div className="ws-active-document-view" style={{display: 'flex'}}>
            <div className="ws-chat-thread-card scroll-fade" ref={chatScrollRef}>
              {chatMessages.map((m, idx) => {
                const bubbleKey = m.id ?? idx;
                if (m.isLoading) {
                  return (
                    <div key={bubbleKey} className="chat-bubble chat-bubble-stheno">
                      <span className="bubble-sender-name">Stheno</span>
                      <div className="chat-bubble-loader">
                        <span>{t('chat.thinking')}</span>
                        <div className="loader-dot"/><div className="loader-dot"/><div className="loader-dot"/>
                      </div>
                    </div>
                  );
                }

                const isEditing = editingIdx === idx;
                const canRegen = m.role === 'model' && idx > 0 && baseMessages[idx - 1]?.role === 'user';

                return (
                  <div key={bubbleKey} className={`chat-bubble ${m.role === 'user' ? 'chat-bubble-user' : 'chat-bubble-stheno'} ${isEditing ? 'is-editing' : ''}`}>
                    {!isChatBusy && !isEditing && activeFileId !== 'new' && (
                      <div className="chat-bubble-actions">
                        <button type="button" className="bubble-tool-btn" title={t('ctx.edit')} onClick={() => { setEditingIdx(idx); setEditingText(m.text); }}>
                          <svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                        </button>
                        {canRegen && (
                          <button type="button" className="bubble-tool-btn" title={t('ctx.regenerate')} onClick={() => onRegenerateMessage(activeFileId, targetFolder, baseMessages, idx)}>
                            <svg viewBox="0 0 24 24"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/></svg>
                          </button>
                        )}
                        <button type="button" className="bubble-tool-btn" title={t('ctx.copy')} onClick={() => handleCopyBubble(idx, m.text)}>
                          {copiedIdx === idx ? (
                            <svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
                          ) : (
                            <svg viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                          )}
                        </button>
                        <button type="button" className="bubble-tool-btn btn-trash" title={t('ctx.delete')} onClick={() => handleDeleteBubble(idx)}>
                          <svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
                        </button>
                      </div>
                    )}

                    <span className="bubble-sender-name">{m.role === 'user' ? t('chat.you') : 'Stheno'}</span>

                    {isEditing ? (
                      <>
                        <textarea
                          ref={editAreaRef}
                          className="bubble-edit-area"
                          value={editingText}
                          onChange={(e) => { setEditingText(e.target.value); resizeEditArea(e.target); }}
                          autoFocus
                        />
                        <div className="bubble-edit-actions">
                          <button type="button" className="stheno-btn stheno-btn-secondary" style={{height: 30, padding: '0 10px', fontSize: '0.82rem'}} onClick={() => setEditingIdx(null)}>{t('common.cancel')}</button>
                          <button type="button" className="stheno-btn stheno-btn-primary" style={{height: 30, padding: '0 10px', fontSize: '0.82rem'}} onClick={() => handleSaveEdit(idx)}>{t('common.save')}</button>
                        </div>
                      </>
                    ) : m.text}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      );
    }

    if (!activeFileId) {
      return (
        <div className="ws-editor-viewport">
          <div className="ws-empty-state-card">
            {structure === 'wiki' ? (
              <div className="ws-lore-manual-row">
                <button
                  type="button"
                  className="ws-lore-pencil-btn"
                  title={t('empty.lore_btn')}
                  aria-label={t('empty.lore_btn')}
                  onClick={() => onCreateNewFile(targetFolder, structure)}
                >
                  <svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/><path d="m15 5 3 3"/></svg>
                </button>
                <span className="ws-lore-manual-text">{t('empty.lore_text')}</span>
              </div>
            ) : (
              <>
                <span className="ws-empty-state-title">{t('empty.chapters_title')}</span>
                <button type="button" className="ws-empty-add-btn" title={t('empty.chapters_btn')} onClick={() => onCreateNewFile(targetFolder, structure)}>
                  <svg viewBox="0 0 24 24"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                </button>
              </>
            )}
          </div>
        </div>
      );
    }

    const activeNode = findNodeDeep(treeData[targetFolder] || [], activeFileId);
    return (
      <div className="ws-editor-viewport has-file-open">
        <div className="ws-active-document-view" style={{display: 'flex'}}>
          <MarkdownContentEditor
            fileId={activeFileId}
            fileContent={activeNode?.content || ""}
            isEditorBlocked={isGeneratingInThisFile}
            scrollToBottom={scrollToBottom}
            onContentChange={(val) => onFileContentChange(activeFileId, targetFolder, val)}
          />
        </div>
      </div>
    );
  };

  /** Renders bottom prompt dock with nested mode selector, lock-aware input area, and hidden stop pill */
  const PromptDock = ({ config, activeCtx, setActiveCtx, promptText, setPromptText, activeGenerations, pendingJobs, optimisticChat, onSendPrompt, onStopGeneration }) => {
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const menuRef = useClickOutside(() => setIsMenuOpen(false));

    const modes = config.modes || {};
    const { targetFolder, structure, newIfEmpty, ui, activeFileId } = resolveModeContext(config, activeCtx);

    const rootModes = Object.keys(modes).filter(key => !modes[key].parent);
    const childModes = Object.keys(modes).filter(key => modes[key].parent?.includes(activeCtx.rootModeKey));

    const folderLockKey = `folder:${targetFolder}`;
    const fileLockKey = activeFileId ? `file:${activeFileId}` : '';
    const chatLockKey = activeFileId ? `chat:${activeFileId}` : '';

    const isFolderLocked = Boolean(activeGenerations[folderLockKey]);
    const isFileLocked = Boolean(fileLockKey && activeGenerations[fileLockKey]);
    const isChatLocked = isFileLocked
      || Boolean(chatLockKey && activeGenerations[chatLockKey])
      || (optimisticChat && optimisticChat.chatId === activeFileId);
    const isSectionLocked = structure === 'chat' ? isChatLocked : (isFolderLocked || isFileLocked);

    let activeLockKey = '';
    if (isFileLocked) activeLockKey = fileLockKey;
    else if (structure !== 'chat' && isFolderLocked) activeLockKey = folderLockKey;
    else if (structure === 'chat' && chatLockKey && activeGenerations[chatLockKey]) activeLockKey = chatLockKey;

    const lockJobVal = activeLockKey ? activeGenerations[activeLockKey] : null;
    let activeJobId = typeof lockJobVal === 'string' ? lockJobVal : '';
    if (!activeJobId) {
      const matched = Object.entries(pendingJobs || {}).find(([, info]) => (
        info.targetFolder === targetFolder && (structure !== 'chat' || info.chatId === activeFileId)
      ));
      if (matched) activeJobId = matched[0];
    }

    const isInputAllowed = structure === 'chat' || Boolean(activeFileId) || newIfEmpty;
    const hasFile = isInputAllowed && !isSectionLocked;
    const canSend = promptText.trim().length > 0 && !isSectionLocked;
    const promptRef = useScrollFade([promptText], null, hasFile);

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
                {ui.label}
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

            {isSectionLocked && (
              <div className="ws-prompt-dock-loader">
                <button
                  type="button"
                  className="ws-stop-pill-btn"
                  title={t('status.stop')}
                  aria-label={t('status.stop')}
                  onClick={() => onStopGeneration({ jobId: activeJobId, lockKey: activeLockKey, structure, chatId: activeFileId })}
                >
                  <span className="ws-inline-loader">
                    <span className="loader-dot" style={{ backgroundColor: ui.accent_color }}/>
                    <span className="loader-dot" style={{ backgroundColor: ui.accent_color }}/>
                    <span className="loader-dot" style={{ backgroundColor: ui.accent_color }}/>
                  </span>
                </button>
              </div>
            )}
          </div>

          {hasFile && (
            <>
              <div className="ws-prompt-input-box" style={{display: 'block'}}>
                <textarea
                  ref={promptRef}
                  className="ws-prompt-textarea scroll-fade"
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

  /** Renders right parameters sidebar dynamically driven by sidebar_layout */
  const RightSidebar = ({ config, diskQuota, params, setParams, isApiKeyError, rememberKey, onToggleRememberKey, onApiKeyChange, onApiKeyCommit }) => {
    const layout = config.sidebar_layout || { top: [], params: [], footer: [] };
    const paramsRef = useScrollFade([config, params.model]);
    const diskRef = useRef(null);

    useEffect(() => {
      diskRef.current?.setData?.(diskQuota, null);
    }, [diskQuota, config]);
    const updateParam = (key, val) => setParams(prev => {
      const next = { ...prev, [key]: val };
      if (key === 'model' && Array.isArray(config.thinking_models) && !config.thinking_models.includes(val)) {
        next.thinking = 'default';
      }
      return next;
    });

    const getFieldLabel = (key) => {
      const i18nKey = `param.${key}`;
      const translated = t(i18nKey);
      return translated !== i18nKey ? translated : (key.charAt(0).toUpperCase() + key.slice(1));
    };

    const renderField = (key) => {
      if (key === 'model') {
        const models = resolveOptionsList(config, 'model');
        return <DropdownField key={key} label={getFieldLabel('model')} items={models} value={params.model || '—'} onChange={(val) => updateParam('model', val)} />;
      }
      if (key === 'thinking') {
        const levels = resolveOptionsList(config, 'thinking');
        if (levels.length <= 1) return null;
        const supportsThinking = !Array.isArray(config.thinking_models) || config.thinking_models.includes(params.model);
        if (!supportsThinking) return null;
        return <DropdownField key={key} label={getFieldLabel('thinking')} items={levels} value={params.thinking || levels[0]} onChange={(val) => updateParam('thinking', val)} />;
      }
      if (key === 'temperature') {
        const tempVal = Number.isFinite(Number(params.temperature)) ? Number(params.temperature) : (config.default_temperature ?? 1.0);
        const displayVal = Number.isInteger(tempVal) ? tempVal.toFixed(0) : tempVal.toFixed(1);
        return (
          <div key={key} className="ws-field-group">
            <label className="ws-field-label" htmlFor="ws-temp-slider">{getFieldLabel('temperature')}</label>
            <div className="ws-slider-row">
              <input
                id="ws-temp-slider"
                type="range"
                className="ws-range-slider"
                min="0"
                max="2"
                step="0.1"
                value={tempVal}
                onChange={(e) => updateParam('temperature', parseFloat(e.target.value))}
              />
              <span className="ws-slider-badge">{displayVal}</span>
            </div>
          </div>
        );
      }
      if (key === 'api_key') {
        return (
          <div key={key} className="ws-apikey-row">
            <input
              type="password"
              id="ws-apikey-input"
              className={`stheno-input ws-apikey-input ${isApiKeyError ? 'stheno-input-danger' : ''}`}
              placeholder={t('params.apikey_placeholder')}
              data-lpignore="true"
              value={params.apiKey}
              onChange={(e) => onApiKeyChange(e.target.value)}
              onBlur={(e) => onApiKeyCommit(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') onApiKeyCommit(e.currentTarget.value); }}
            />
            <label className="ws-remember-key" title={t('params.remember_key')}>
              <input
                type="checkbox"
                checked={rememberKey}
                aria-label={t('params.remember_key')}
                onChange={(e) => onToggleRememberKey(e.target.checked)}
              />
            </label>
          </div>
        );
      }
      if (key === 'agenda') {
        return <input key={key} type="text" id="ws-agenda-input" className="stheno-input ws-agenda-input" placeholder={t('params.agenda_placeholder')} value={params.agenda} onChange={(e) => updateParam('agenda', e.target.value)} />;
      }
      if (key === 'disk_quota') {
        return <stheno-disk key={key} id="workspace-disk-status" ref={diskRef}></stheno-disk>;
      }

      const items = resolveOptionsList(config, key);
      if (items.length > 0) {
        return <DropdownField key={key} label={getFieldLabel(key)} items={items} value={params[key] || items[0]} onChange={(val) => updateParam(key, val)} />;
      }
      return null;
    };

    return (
      <aside className="ws-col-right" aria-label={t('nav.tools')}>
        <section className="ws-model-card hatched-card">{layout.top.map(renderField)}</section>
        <section className="ws-params-card hatched-card">
          <div ref={paramsRef} className="ws-params-group scroll-fade">{layout.params.map(renderField)}</div>
          <div className="ws-params-footer">
            {layout.footer.filter(k => k === 'agenda').map(renderField)}
            <hr className="stheno-divider" />
            {layout.footer.filter(k => k === 'disk_quota').map(renderField)}
          </div>
        </section>
      </aside>
    );
  };

  // ==========================================
  // 5. ROOT WORKSPACE APP
  // ==========================================
  /** Main workspace container connected to Python FastAPI backend */
  const WorkspaceApp = () => {
    const [config, setConfig] = useState(null);
    const [treeData, setTreeData] = useState({});
    const [diskQuota, setDiskQuota] = useState({ usedMB: 0, totalMB: 10 });
    const [inputParams, setInputParams] = useState({ apiKey: '', agenda: '' });
    const [promptText, setPromptText] = useState("");
    const [, setLangTick] = useState(0);

    const [activeCtx, setActiveCtx] = useState({
      rootModeKey: 'new',
      activeModeKey: 'new',
      activeFiles: { chapters: null, lore: null, stheno: 'new' }
    });

    const [activeGenerations, setActiveGenerations] = useState({});
    const [pendingJobs, setPendingJobs] = useState({});
    const pendingJobsRef = useRef({});
    const [optimisticChat, setOptimisticChat] = useState(null);
    const [userId, setUserId] = useState(null);
    const [rememberKey, setRememberKey] = useState(false);
    const [isApiKeyError, setIsApiKeyError] = useState(false);
    const [ctxMenu, setCtxMenu] = useState({ visible: false, x: 0, y: 0, targetId: null, type: null, label: '' });
    const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
    const [nameModal, setNameModal] = useState({ open: false, mode: '', targetId: '', targetFolder: '', value: '' });

    const vaultName = window.SthenoNav ? window.SthenoNav.getVaultName() : 'Vault_1';
    const saveTimerRef = useRef(null);
    const pendingSaveRef = useRef(null);
    const settingsSaveTimerRef = useRef(null);
    const lastSavedSettingsRef = useRef('');

    const updatePendingJobs = useCallback((updater) => {
      const next = typeof updater === 'function' ? updater(pendingJobsRef.current) : updater;
      pendingJobsRef.current = next;
      setPendingJobs(next);
    }, []);
    const getApiKeyStorageName = useCallback((uid) => (uid ? `stheno_key_u${uid}_${vaultName}` : API_KEY_STORAGE), [vaultName]);

    const persistApiKey = useCallback((uid, val, shouldRemember) => {
      const storageKey = getApiKeyStorageName(uid);
      const trimmed = (val || '').trim();
      localStorage.removeItem(storageKey);
      sessionStorage.removeItem(storageKey);
      if (!trimmed) return;
      (shouldRemember ? localStorage : sessionStorage).setItem(storageKey, trimmed);
    }, [getApiKeyStorageName]);
    const keyDebounceRef = useRef(null);
    const lastCheckedKeyRef = useRef('');
    const apiKeyRef = useRef('');
    apiKeyRef.current = inputParams.apiKey || '';
    const configRef = useRef(null);
    configRef.current = config;
    const baseModelsRef = useRef([]);
    const foldersCollapsedRef = useRef(false);
    const activeFolderRef = useRef('');
    if (config) activeFolderRef.current = resolveModeContext(config, activeCtx).targetFolder;

    /** Синхронизирует список моделей и валидирует текущую модель при смене/проверке ключа */
    const verifyAndSyncModels = useCallback(async (rawKey) => {
      const trimmed = (rawKey || '').trim();
      const baseModels = baseModelsRef.current;
      const baseDefault = baseModels[0] || '';

      const rollbackToBase = () => {
        setConfig(prev => (prev ? { ...prev, models: baseModels, thinking_models: null } : prev));
        setInputParams(prev => ((!prev.model || !baseModels.includes(prev.model)) ? { ...prev, model: baseDefault } : prev));
      };

      if (!trimmed) {
        lastCheckedKeyRef.current = '';
        setIsApiKeyError(false);
        rollbackToBase();
        return;
      }

      if (trimmed === lastCheckedKeyRef.current) return;
      lastCheckedKeyRef.current = trimmed;

      try {
        const res = await apiRequest('/api/models', {
          method: 'POST',
          body: JSON.stringify({ api_key: trimmed })
        });
        const models = Array.isArray(res.models) ? res.models : baseModels;
        const resolvedDefault = res.default_model || models[0] || '';
        const thinkingModels = Array.isArray(res.thinking_models) ? res.thinking_models : null;

        setIsApiKeyError(false);
        setConfig(prev => (prev ? { ...prev, models, thinking_models: thinkingModels } : prev));
        setInputParams(prev => {
          const nextModel = (!prev.model || !models.includes(prev.model)) ? resolvedDefault : prev.model;
          const nextThinking = (thinkingModels && !thinkingModels.includes(nextModel)) ? 'default' : prev.thinking;
          if (nextModel === prev.model && nextThinking === prev.thinking) return prev;
          return { ...prev, model: nextModel, thinking: nextThinking };
        });
      } catch (err) {
        setIsApiKeyError(true);
        rollbackToBase();
        showErrorToast(err);
      }
    }, []);

    const handleApiKeyChange = useCallback((val) => {
      const trimmed = val.trim();
      setIsApiKeyError(false);
      setInputParams(prev => ({ ...prev, apiKey: val }));
      persistApiKey(userId, val, rememberKey);

      clearTimeout(keyDebounceRef.current);
      if (!trimmed) {
        verifyAndSyncModels('');
        return;
      }
      keyDebounceRef.current = setTimeout(() => verifyAndSyncModels(trimmed), 700);
    }, [verifyAndSyncModels, persistApiKey, userId, rememberKey]);

    const handleToggleRememberKey = useCallback((checked) => {
      setRememberKey(checked);
      persistApiKey(userId, inputParams.apiKey, checked);
    }, [persistApiKey, userId, inputParams.apiKey]);

    const handleApiKeyCommit = useCallback((val) => {
      clearTimeout(keyDebounceRef.current);
      verifyAndSyncModels(val);
    }, [verifyAndSyncModels]);

    useEffect(() => {
      const onLang = () => setLangTick(tick => tick + 1);
      document.addEventListener('stheno:lang-changed', onLang);
      return () => document.removeEventListener('stheno:lang-changed', onLang);
    }, []);

    /** Fetches current file tree and disk quota from backend */
    const refreshTreeFromServer = useCallback(async (revealFileId = null) => {
      try {
        const res = await apiRequest(`/api/vault/tree?vault_name=${encodeURIComponent(vaultName)}`);
        const nextTree = res.treeData || {};
        setTreeData(prev => mergeTreeOpenState(prev, nextTree, revealFileId));
        if (configRef.current) {
          setActiveCtx(prev => ({
            ...prev,
            activeFiles: sanitizeActiveFiles(configRef.current, prev.activeFiles, nextTree)
          }));
        }
        if (res.diskQuota) setDiskQuota(res.diskQuota);
      } catch (err) {
        showErrorToast(err);
      }
    }, [vaultName]);

    /** Fetches active locks and running/finished jobs from backend */
    const syncStatusFromServer = useCallback(async () => {
      try {
        const res = await apiRequest(`/api/status?vault_name=${encodeURIComponent(vaultName)}`);
        const nextLocks = {};
        (res.active_locks || []).forEach(l => { nextLocks[l.target_key] = l.job_id || true; });
        setActiveGenerations(nextLocks);

        const serverJobs = res.jobs || {};
        const prevJobs = pendingJobsRef.current;
        const remaining = {};
        let shouldRefreshTree = false;
        let revealedPath = null;
        let jobsChanged = false;

        Object.entries(prevJobs).forEach(([jid, localInfo]) => {
          const sj = serverJobs[jid];
          if (!sj) {
            if (Object.keys(nextLocks).length > 0) {
              remaining[jid] = localInfo;
            } else {
              jobsChanged = true;
              if (localInfo.structure === 'chat') setOptimisticChat(null);
            }
            return;
          }
          if (sj.status === 'running') {
            remaining[jid] = localInfo;
            return;
          }

          jobsChanged = true;
          if (sj.status === 'cancelled') {
            if (localInfo.structure === 'chat') setOptimisticChat(null);
            return;
          }

          shouldRefreshTree = true;
          if (sj.status === 'success') {
            if (localInfo.structure === 'chat') setOptimisticChat(null);
            if (sj.output_path) {
              revealedPath = sj.output_path;
              setActiveCtx(ctx => ({
                ...ctx,
                activeFiles: { ...ctx.activeFiles, [localInfo.targetFolder]: sj.output_path }
              }));
            }
            const isChatActive = (sj.output_type === 'chat') && (activeFolderRef.current === localInfo.targetFolder);
            if (!isChatActive) {
              const msgKey = (sj.output_type !== 'chat' && localInfo.hadCurrent) ? 'toast.file_updated' : 'toast.gen_complete';
              window.showToast?.('success', 'toast.success', msgKey);
            }
          } else if (sj.status === 'error') {
            if (localInfo.structure === 'chat') setOptimisticChat(null);
            if (localInfo.prompt) setPromptText(cur => (cur.trim() ? cur : localInfo.prompt));
            if (sj.error?.error_id === 1004) setIsApiKeyError(true);
            if (sj.error?.error_id === 1017 && apiKeyRef.current.trim()) {
              lastCheckedKeyRef.current = '';
              verifyAndSyncModels(apiKeyRef.current);
            }
            showErrorToast(sj.error);
          }
        });

        if (jobsChanged) updatePendingJobs(remaining);
        if (shouldRefreshTree) refreshTreeFromServer(revealedPath);

        return Object.keys(nextLocks).length > 0;
      } catch {
        return false;
      }
    }, [vaultName, refreshTreeFromServer, updatePendingJobs, verifyAndSyncModels]);

    useEffect(() => {
      const init = async () => {
        try {
          const [cfg, treeRes] = await Promise.all([
            apiRequest('/api/config'),
            apiRequest(`/api/vault/tree?vault_name=${encodeURIComponent(vaultName)}`)
          ]);

          const savedState = treeRes.vaultSettings || {};
          const loadedTree = applyCollapsedFolders(treeRes.treeData || {}, savedState.collapsedFolders);
          setTreeData(loadedTree);
          if (treeRes.diskQuota) setDiskQuota(treeRes.diskQuota);

          const uid = treeRes.user?.id || null;
          setUserId(uid);
          if (savedState?.activeCtx && cfg.modes?.[savedState.activeCtx.rootModeKey]) {
            setActiveCtx({
              ...savedState.activeCtx,
              activeFiles: sanitizeActiveFiles(cfg, savedState.activeCtx.activeFiles, loadedTree)
            });
          } else {
            const firstRoot = Object.keys(cfg.modes || {}).find(k => !cfg.modes[k].parent) || 'new';
            setActiveCtx(prev => ({
              ...prev,
              rootModeKey: firstRoot,
              activeModeKey: firstRoot,
              activeFiles: sanitizeActiveFiles(cfg, prev.activeFiles, loadedTree)
            }));
          }

          const baseModels = resolveOptionsList(cfg, 'model');
          baseModelsRef.current = baseModels;

          const storageKey = uid ? `stheno_key_u${uid}_${vaultName}` : API_KEY_STORAGE;
          const localKey = localStorage.getItem(storageKey) || '';
          const sessKey = sessionStorage.getItem(storageKey) || '';
          const storedKey = localKey || sessKey;
          setRememberKey(Boolean(localKey));

          const defaults = { apiKey: storedKey, agenda: '' };
          if (cfg.params) {
            Object.entries(cfg.params).forEach(([k, pCfg]) => {
              const val = pCfg?.default ?? '';
              defaults[k] = val === 'auto' ? (resolveOptionsList(cfg, k)[0] || '') : val;
            });
          }
          defaults.model = cfg.default_model || baseModels[0] || '';
          defaults.temperature = cfg.default_temperature ?? 1.0;
          defaults.thinking = (cfg.thinking_levels && cfg.thinking_levels[0]) || 'default';

          const mergedParams = { ...defaults, ...(savedState?.inputParams || {}), apiKey: storedKey };
          if (!storedKey && mergedParams.model && !baseModels.includes(mergedParams.model)) {
            mergedParams.model = defaults.model;
          }
          if (cfg.thinking_levels && !cfg.thinking_levels.includes(mergedParams.thinking)) {
            mergedParams.thinking = defaults.thinking;
          }

          lastCheckedKeyRef.current = '';
          setInputParams(mergedParams);
          setConfig(cfg);

          if (storedKey) { await verifyAndSyncModels(storedKey); }
          await syncStatusFromServer();
        } catch (err) {
          showErrorToast(err);
        }
      };
      init();
    }, [vaultName, syncStatusFromServer, verifyAndSyncModels]);

    const { apiKey: _ignoredKey, ...safeInputParams } = inputParams;
    const collapsedFolders = getCollapsedFolders(treeData);
    const settingsPayloadStr = JSON.stringify({ activeCtx, inputParams: safeInputParams, collapsedFolders });

    // Сохраняем выбранные параметры и открытые вкладки волта в SQLite (только при реальных изменениях)
    useEffect(() => {
      if (!config || !userId) return;
      if (lastSavedSettingsRef.current === '') {
        lastSavedSettingsRef.current = settingsPayloadStr;
        return;
      }
      if (lastSavedSettingsRef.current === settingsPayloadStr) return;

      clearTimeout(settingsSaveTimerRef.current);
      settingsSaveTimerRef.current = setTimeout(() => {
        lastSavedSettingsRef.current = settingsPayloadStr;
        apiRequest('/api/vault/settings', {
          method: 'PUT',
          body: JSON.stringify({ vault: vaultName, settings: JSON.parse(settingsPayloadStr) })
        }).catch(() => {});
      }, 500);

      return () => clearTimeout(settingsSaveTimerRef.current);
    }, [config, userId, settingsPayloadStr, vaultName]);

    // Полінг активних блокувань і фонових завдань кожну секунду
    const prevLocksCountRef = useRef(0);
    useEffect(() => {
      if (!config) return;
      const locksCount = Object.values(activeGenerations).filter(Boolean).length;
      const jobsCount = Object.keys(pendingJobs).length;

      // Якщо після F5 лок був і раптом зник — підтягуємо свіжі файли з диска
      if (prevLocksCountRef.current > 0 && locksCount === 0 && jobsCount === 0) {
        refreshTreeFromServer();
      }
      prevLocksCountRef.current = locksCount;

      if (locksCount === 0 && jobsCount === 0) return;
      const timer = setInterval(syncStatusFromServer, 1000);
      return () => clearInterval(timer);
    }, [config, activeGenerations, pendingJobs, syncStatusFromServer, refreshTreeFromServer]);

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

    const handleToggleAllFolders = useCallback((targetFolder) => {
      foldersCollapsedRef.current = !foldersCollapsedRef.current;
      const nextState = !foldersCollapsedRef.current;
      setTreeData(prev => ({
        ...prev,
        [targetFolder]: toggleAllFoldersDeep(prev[targetFolder] || [], nextState)
      }));
    }, []);

    const flushPendingSave = useCallback(async () => {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      const pending = pendingSaveRef.current;
      if (!pending) return;
      pendingSaveRef.current = null;

      try {
        const res = await apiRequest('/api/vault/file', {
          method: 'PUT',
          body: JSON.stringify({ vault: pending.vaultName, id: pending.fileId, content: pending.content })
        });
        if (res.diskQuota) setDiskQuota(res.diskQuota);
      } catch (err) {
        showErrorToast(err);
      }
    }, []);

    useEffect(() => {
      const flushOnLeave = () => {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        const pending = pendingSaveRef.current;
        if (!pending) return;
        pendingSaveRef.current = null;

        const payload = JSON.stringify({ vault: pending.vaultName, id: pending.fileId, content: pending.content });
        const useKeepalive = new Blob([payload]).size <= 60000;
        fetch('/api/vault/file', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: useKeepalive
        }).catch(() => {});
      };
      window.addEventListener('pagehide', flushOnLeave);
      return () => window.removeEventListener('pagehide', flushOnLeave);
    }, []);

    /** Optimistically updates UI and debounces PUT /api/vault/file to disk */
    const handleFileContentChange = useCallback((fileId, targetFolder, newContent) => {
      setTreeData(prev => ({ ...prev, [targetFolder]: updateNodeContentDeep(prev[targetFolder] || [], fileId, newContent) }));
      if (pendingSaveRef.current && pendingSaveRef.current.fileId !== fileId) {
        flushPendingSave();
      }
      clearTimeout(saveTimerRef.current);
      pendingSaveRef.current = { vaultName, fileId, content: newContent };
      saveTimerRef.current = setTimeout(() => { flushPendingSave(); }, 500);
    }, [vaultName, flushPendingSave]);

    /** Creates an empty file on server via POST /api/vault/file */
    const handleAddFile = useCallback(async (parentId, targetFolder, structure) => {
      try {
        const res = await apiRequest('/api/vault/file', {
          method: 'POST',
          body: JSON.stringify({ vault: vaultName, parent_id: parentId, target_folder: targetFolder, structure })
        });
        setTreeData(prev => mergeTreeOpenState(prev, res.treeData || {}, res.id));
        if (res.diskQuota) setDiskQuota(res.diskQuota);
        setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [targetFolder]: res.id } }));
      } catch (err) {
        showErrorToast(err);
      }
    }, [vaultName]);

    /** Handles Rename and New Folder modal submission */
    const handleNameModalSubmit = async (e) => {
      e.preventDefault();
      const val = nameModal.value.trim();
      if (!val) return;

      try {
        if (nameModal.mode === 'rename') await flushPendingSave();
        if (nameModal.mode === 'folder') {
          const res = await apiRequest('/api/vault/folder', {
            method: 'POST',
            body: JSON.stringify({ vault: vaultName, parent_id: `${nameModal.targetFolder}-root`, target_folder: nameModal.targetFolder, name: val })
          });
          setTreeData(prev => mergeTreeOpenState(prev, res.treeData || {}));
          window.showToast?.('success', 'toast.success', 'toast.created');
        } else if (nameModal.mode === 'rename') {
          const res = await apiRequest('/api/vault/rename', {
            method: 'PATCH',
            body: JSON.stringify({ vault: vaultName, id: nameModal.targetId, new_name: val })
          });
          setTreeData(prev => mergeTreeOpenState(prev, res.treeData || {}));
          const { targetFolder, activeFileId } = resolveModeContext(config, activeCtx);
          if (activeFileId === nameModal.targetId && res.new_id) {
            setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [targetFolder]: res.new_id } }));
          }
          window.showToast?.('success', 'toast.success', 'toast.renamed');
        }
        setNameModal({ open: false, mode: '', targetId: '', targetFolder: '', value: '' });
      } catch (err) {
        showErrorToast(err);
      }
    };

    const handleCopyItem = async () => {
      try {
        await flushPendingSave();
        const res = await apiRequest('/api/vault/copy', {
          method: 'POST',
          body: JSON.stringify({ vault: vaultName, id: ctxMenu.targetId })
        });
        setTreeData(prev => mergeTreeOpenState(prev, res.treeData || {}));
        if (res.diskQuota) setDiskQuota(res.diskQuota);
        window.showToast?.('success', 'toast.success', 'toast.copied');
      } catch (err) {
        showErrorToast(err);
      }
    };

    const handleCanonizeItem = async () => {
      try {
        await flushPendingSave();
        const res = await apiRequest('/api/vault/canonize', {
          method: 'POST',
          body: JSON.stringify({ vault: vaultName, id: ctxMenu.targetId })
        });
        setTreeData(prev => mergeTreeOpenState(prev, res.treeData || {}));
        if (res.diskQuota) setDiskQuota(res.diskQuota);
        const { targetFolder } = resolveModeContext(config, activeCtx);
        if (res.new_id) {
          setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [targetFolder]: res.new_id } }));
        }
        window.showToast?.('success', 'toast.success', 'toast.canonized');
      } catch (err) {
        showErrorToast(err);
      }
    };

    const handleConfirmDelete = async () => {
      setIsDeleteModalOpen(false);
      try {
        const pId = pendingSaveRef.current?.fileId;
        if (pId && (pId === ctxMenu.targetId || pId.startsWith(`${ctxMenu.targetId}/`))) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
          pendingSaveRef.current = null;
        }
        const res = await apiRequest('/api/vault/item', {
          method: 'DELETE',
          body: JSON.stringify({ vault: vaultName, id: ctxMenu.targetId })
        });
        setTreeData(prev => mergeTreeOpenState(prev, res.treeData || {}));
        if (res.diskQuota) setDiskQuota(res.diskQuota);

        const { targetFolder, structure, activeFileId } = resolveModeContext(config, activeCtx);
        if (activeFileId === ctxMenu.targetId || (activeFileId && activeFileId.startsWith(`${ctxMenu.targetId}/`))) {
          setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [targetFolder]: structure === 'chat' ? 'new' : null } }));
        }
        window.showToast?.('success', 'toast.success', 'toast.deleted');
      } catch (err) {
        showErrorToast(err);
      }
    };

    /** Updates chat messages locally and persists them to disk */
    const handleSaveChatMessages = useCallback(async (chatId, targetFolder, nextMessages) => {
      setTreeData(prev => ({
        ...prev,
        [targetFolder]: (prev[targetFolder] || []).map(c => (c.id === chatId ? { ...c, messages: nextMessages } : c))
      }));
      try {
        const res = await apiRequest('/api/vault/file', {
          method: 'PUT',
          body: JSON.stringify({ vault: vaultName, id: chatId, content: serializeChatMessages(nextMessages) })
        });
        if (res.diskQuota) setDiskQuota(res.diskQuota);
      } catch (err) {
        showErrorToast(err);
      }
    }, [vaultName]);

    /** Dispatches generation job for a prompt string */
    const dispatchPrompt = useCallback(async (rawText, restoreInputOnError = true) => {
      const prompt = rawText.trim();
      if (!prompt) return;
      if (!inputParams.model) {
        showErrorToast({ error_id: 1019 });
        return;
      }

      const { targetFolder, structure, activeFileId } = resolveModeContext(config, activeCtx);
      const currentParam = (structure === 'chat' && activeFileId === 'new') ? '' : (activeFileId || '');

      const dynamicParams = {};
      Object.keys(config.params || {}).forEach(k => {if (inputParams[k] !== undefined) dynamicParams[k] = inputParams[k];});
      const supportsThinking = !Array.isArray(config.thinking_models) || config.thinking_models.includes(inputParams.model);

      try {
        await flushPendingSave();
        const res = await apiRequest('/api/generate', {
          method: 'POST',
          body: JSON.stringify({
            vault: vaultName,
            mode: activeCtx.activeModeKey,
            prompt,
            current: currentParam,
            api_key: inputParams.apiKey || '',
            model: inputParams.model || '',
            agenda: inputParams.agenda || '',
            temperature: Number(inputParams.temperature ?? config.default_temperature ?? 1.0),
            thinking: supportsThinking ? (inputParams.thinking || 'default') : 'default',
            params: dynamicParams
          })
        });

        if (restoreInputOnError) setPromptText("");
        if (structure === 'chat') {
          setOptimisticChat({
            chatId: activeFileId,
            messages: [
              { id: 'opt-u', role: 'user', text: prompt },
              { id: 'opt-ai', role: 'model', isLoading: true }
            ]
          });
        }
        if (res.lock_key) { setActiveGenerations(prev => ({ ...prev, [res.lock_key]: res.job_id || true })); }
        updatePendingJobs(prev => ({
          ...prev,
          [res.job_id]: {
            targetFolder,
            structure,
            chatId: activeFileId,
            hadCurrent: Boolean(currentParam),
            prompt: restoreInputOnError ? rawText : ''
          }
        }));
      } catch (err) {
        if (err.errorType === 'ApiKeyMissingError' || err.errorType === 'ApiKeyInvalidError') {
          setIsApiKeyError(true);
          document.getElementById('ws-apikey-input')?.focus();
        }
        showErrorToast(err);
      }
    }, [config, activeCtx, vaultName, inputParams, flushPendingSave, updatePendingJobs]);

    const handleSendPrompt = useCallback(() => dispatchPrompt(promptText, true), [dispatchPrompt, promptText]);

    /** Cancels active generation job on the server and unlocks the UI immediately */
    const handleStopGeneration = useCallback(async ({ jobId, lockKey, structure, chatId }) => {
      if (!jobId && !lockKey) return;
      try {
        await apiRequest('/api/generate/cancel', {
          method: 'POST',
          body: JSON.stringify({ vault: vaultName, job_id: jobId || '', lock_key: lockKey || '' })
        });
        if (lockKey) {
          setActiveGenerations(prev => {
            const next = { ...prev };
            delete next[lockKey];
            return next;
          });
        }
        if (jobId) {
          updatePendingJobs(prev => {
            if (!prev[jobId]) return prev;
            const next = { ...prev };
            delete next[jobId];
            return next;
          });
        }
        if (structure === 'chat') {
          setOptimisticChat(cur => (cur && cur.chatId === chatId ? null : cur));
        }
        window.showToast?.('info', 'toast.info', 'toast.gen_stopped');
      } catch (err) {
        showErrorToast(err);
      }
    }, [vaultName, updatePendingJobs]);

    /** Truncates chat from the regenerated turn onward and re-runs generation */
    const handleRegenerateMessage = useCallback(async (chatId, targetFolder, messages, sthenoIdx) => {
      const userPrompt = messages[sthenoIdx - 1]?.text;
      if (!userPrompt) return;
      const truncated = messages.slice(0, sthenoIdx - 1);
      await handleSaveChatMessages(chatId, targetFolder, truncated);
      await dispatchPrompt(userPrompt, false);
    }, [handleSaveChatMessages, dispatchPrompt]);

    /** Moves a wiki file or folder to another folder/root via POST /api/vault/move */
    const handleMoveItem = useCallback(async (sourceId, targetParentId) => {
      try {
        await flushPendingSave();
        const res = await apiRequest('/api/vault/move', {
          method: 'POST',
          body: JSON.stringify({ vault: vaultName, id: sourceId, target_parent_id: targetParentId })
        });
        setTreeData(prev => mergeTreeOpenState(prev, res.treeData || {}, res.new_id));

        if (config && res.new_id) {
          const { targetFolder, activeFileId } = resolveModeContext(config, activeCtx);
          if (activeFileId === sourceId) {
            setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [targetFolder]: res.new_id } }));
          } else if (activeFileId && activeFileId.startsWith(`${sourceId}/`)) {
            const updatedId = res.new_id + activeFileId.slice(sourceId.length);
            setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [targetFolder]: updatedId } }));
          }
        }
      } catch (err) {
        showErrorToast(err);
      }
    }, [vaultName, config, activeCtx, flushPendingSave]);

    const currentStructure = config ? resolveModeContext(config, activeCtx).structure : null;
    const dnd = window.SthenoTreeDnd?.useTreeDragAndDrop({
      enabled: currentStructure === 'wiki',
      onMove: handleMoveItem
    });

    const openCtxMenu = (e, id, type, label = '') => {
      e.preventDefault();
      e.stopPropagation();
      const menuW = 185;
      const menuH = 165;
      const rect = e.currentTarget?.getBoundingClientRect();
      const clientX = e.clientX || rect?.right || 100;
      const clientY = e.clientY || rect?.top || 100;
      const x = Math.max(8, Math.min(clientX + 10, window.innerWidth - menuW - 12)) + window.scrollX;
      const y = Math.max(8, Math.min(clientY - 10, window.innerHeight - menuH - 12)) + window.scrollY;
      setCtxMenu({ visible: true, x, y, targetId: id, type, label });
    };

    if (!config) return <div style={{display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)'}}>{t('status.loading')}</div>;

    const { targetFolder } = resolveModeContext(config, activeCtx);

    return (
      <div className="workspace-layout" data-mode={targetFolder}>
        <LeftSidebar
          config={config}
          activeCtx={activeCtx}
          setActiveCtx={setActiveCtx}
          treeData={treeData}
          activeGenerations={activeGenerations}
          dnd={dnd}
          onToggleFolder={handleToggleFolder}
          onToggleAllFolders={handleToggleAllFolders}
          onAddFile={handleAddFile}
          onOpenNewFolderModal={(tf) => setNameModal({ open: true, mode: 'folder', targetId: '', targetFolder: tf, value: '' })}
          onOpenCtxMenu={openCtxMenu}
          onBeforeNavigate={flushPendingSave}
        />
        <main className="ws-col-center">
          <CenterViewport
            config={config}
            activeCtx={activeCtx}
            treeData={treeData}
            optimisticChat={optimisticChat}
            activeGenerations={activeGenerations}
            onFileContentChange={handleFileContentChange}
            onCreateNewFile={(tf, st) => handleAddFile('', tf, st)}
            onSaveChatMessages={handleSaveChatMessages}
            onRegenerateMessage={handleRegenerateMessage}
          />
          <PromptDock
            config={config}
            activeCtx={activeCtx}
            setActiveCtx={setActiveCtx}
            promptText={promptText}
            setPromptText={setPromptText}
            activeGenerations={activeGenerations}
            pendingJobs={pendingJobs}
            optimisticChat={optimisticChat}
            onSendPrompt={handleSendPrompt}
            onStopGeneration={handleStopGeneration}
          />
        </main>
        <RightSidebar
          config={config}
          diskQuota={diskQuota}
          params={inputParams}
          setParams={setInputParams}
          isApiKeyError={isApiKeyError}
          rememberKey={rememberKey}
          onToggleRememberKey={handleToggleRememberKey}
          onApiKeyChange={handleApiKeyChange}
          onApiKeyCommit={handleApiKeyCommit}
        />

        {/* Context Menu */}
        <div id="ws-context-menu" className="context-menu" role="menu" style={{ display: ctxMenu.visible ? 'flex' : 'none', left: ctxMenu.x, top: ctxMenu.y }}>
          <button type="button" className="context-item" onClick={() => setNameModal({ open: true, mode: 'rename', targetId: ctxMenu.targetId, targetFolder, value: ctxMenu.label })}><svg viewBox="0 0 24 24" className="ctx-icon" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/><path d="m15 5 3 3"/></svg><span>{t('ctx.rename')}</span></button>
          {ctxMenu.type === 'file' && <button type="button" className="context-item" onClick={handleCanonizeItem}><span>★</span><span>{t('ctx.canonize')}</span></button>}
          {ctxMenu.type !== 'folder' && <button type="button" className="context-item" onClick={handleCopyItem}><svg viewBox="0 0 24 24" className="ctx-icon" aria-hidden="true"><path d="M20 7h-3a2 2 0 0 1-2-2V2"/><path d="M9 18a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h7l4 4v10a2 2 0 0 1-2 2Z"/><path d="M3 7.6v12.8A1.6 1.6 0 0 0 4.6 22h11"/></svg><span>{t('ctx.copy')}</span></button>}
          <button type="button" className="context-item danger" onClick={() => setIsDeleteModalOpen(true)}><svg viewBox="0 0 24 24" className="ctx-icon" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg><span>{t('ctx.delete')}</span></button>
        </div>

        {/* Name Input Modal (Rename / New Folder) */}
        {nameModal.open && (
          <div
            className="modal-overlay"
            style={{ display: 'flex' }}
            role="dialog"
            aria-modal="true"
            onClick={(e) => { if (e.target === e.currentTarget) setNameModal({ open: false, mode: '', targetId: '', targetFolder: '', value: '' }); }}
          >
            <form className="modal-box" onSubmit={handleNameModalSubmit}>
              <h2 className="modal-title">{t(nameModal.mode === 'folder' ? 'modal.new_folder_title' : 'modal.rename_title')}</h2>
              <input
                type="text"
                className="stheno-input"
                placeholder={t('modal.name_placeholder')}
                value={nameModal.value}
                autoFocus
                onChange={(e) => setNameModal(prev => ({ ...prev, value: e.target.value }))}
              />
              <div className="actions-row">
                <button type="button" className="stheno-btn stheno-btn-secondary" onClick={() => setNameModal({ open: false, mode: '', targetId: '', targetFolder: '', value: '' })}>{t('common.cancel')}</button>
                <button type="submit" className="stheno-btn stheno-btn-primary">{t('common.save')}</button>
              </div>
            </form>
          </div>
        )}

        {/* Delete Confirmation Modal */}
        {isDeleteModalOpen && (
          <div
            id="ws-delete-modal"
            className="modal-overlay"
            style={{ display: 'flex' }}
            role="dialog"
            aria-modal="true"
            onClick={(e) => { if (e.target === e.currentTarget) setIsDeleteModalOpen(false); }}
          >
            <div className="modal-box">
              <h2 className="modal-title">{t('modal.sure')}</h2>
              <div className="actions-row">
                <button type="button" className="stheno-btn stheno-btn-secondary" onClick={() => setIsDeleteModalOpen(false)}>{t('nav.back')}</button>
                <button type="button" className="stheno-btn stheno-btn-primary btn-with-icon" onClick={handleConfirmDelete}>
                  <svg viewBox="0 0 24 24" className="btn-icon" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>
                  <span>{t('common.delete')}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Floating Drag Ghost */}
        {dnd?.dragState && (
          <div
            className="ws-drag-ghost"
            style={{ transform: `translate3d(${dnd.dragState.x + 12}px, ${dnd.dragState.y + 12}px, 0)` }}
          >
            {dnd.dragState.name}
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
})();