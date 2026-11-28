/**
 * STHENO WORKSPACE APP (React 18 SPA) - REST API CONNECTED
 */
(() => {
  const { useState, useEffect, useRef, useCallback } = React;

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

  /** Builds initial activeFiles map dynamically from root modes in prompts.yaml */
  const buildDefaultActiveFiles = (cfg) => {
    const map = {};
    Object.values(cfg?.modes || {}).forEach(m => {
      if (!m || m.parent || !m.target_folder) return;
      map[m.target_folder] = m.structure === 'chat' ? 'new' : null;
    });
    return map;
  };

  /** Renders an inline SVG icon from the shared SthenoUI.ICONS registry */
  const SthenoIcon = ({ name, className = '' }) => {
    const raw = window.SthenoUI?.ICONS?.[name] || '';
    const html = className
      ? (/\bclass="/.test(raw)
        ? raw.replace(/class="([^"]*)"/, `class="$1 ${className}"`)
        : raw.replace('<svg ', `<svg class="${className}" `))
      : raw;
    return <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: html }} />;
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

  /** Collects all folder IDs inside a section tree */
  const collectFolderIds = (nodes, out = []) => {
    (nodes || []).forEach(n => {
      if (n.type === 'folder') {
        out.push(n.id);
        if (n.children) collectFolderIds(n.children, out);
      }
    });
    return out;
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

    const targetFolder = rootMode.target_folder || "";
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
            <SthenoIcon name="chevron" className="ws-pill-chevron" />
          </button>
          {isOpen && menuStyle && ReactDOM.createPortal(
            <div ref={menuRef} className="stheno-dropdown-menu ws-dropdown-menu" role="listbox" style={menuStyle}>
              {items.map(item => (
                <button
                  key={item}
                  type="button"
                  className={`stheno-dropdown-item ws-dropdown-item ${item === value ? 'is-selected' : ''}`}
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
      dangerouslySetInnerHTML={{ __html: window.SthenoUI?.ICONS?.dots || '' }}
    />
  );

  /** Recursively renders file tree folders and document pills */
  const FileTreeNodes = ({ nodes, depth = 0, activeFileId, collapsedSet, targetFolder, structure, activeGenerations, dnd, onSelect, onToggleFolder, onAddFile, onContextMenu }) => {
    const canDrag = structure === 'wiki';

    return nodes.map(node => {
      if (node.type === 'folder') {
        const isOpen = !collapsedSet.has(node.id);
        const isRootFolder = node.id.endsWith('-root');
        const isFolderLocked = isRootFolder && structure !== 'sequence' && Boolean(activeGenerations[`folder:${targetFolder}`]);
        const buttonTitle = structure === 'sequence' && isRootFolder ? t('tree.add_chapter') : t('tree.add_chapter_file');
        const isDragging = canDrag && dnd?.dragState?.id === node.id;
        const isDropTarget = canDrag && !isRootFolder && dnd?.dragState?.dropTargetId === node.id;

        return (
          <React.Fragment key={node.id}>
            <div
              className={`ws-folder-pill ${isOpen ? '' : 'is-collapsed'} ${isDragging ? 'is-dragging-source' : ''} ${isDropTarget ? 'is-drop-target' : ''}`}
              data-drop-folder={canDrag && !isRootFolder ? node.id : undefined}
              onPointerDown={canDrag && !isRootFolder ? (e) => dnd?.startDrag(e, node) : undefined}
              onContextMenu={(e) => { if (!isRootFolder) onContextMenu(e, node.id, 'folder', node.name); }}
            >
              <button
                type="button"
                className="ws-folder-toggle-btn"
                aria-expanded={isOpen}
                onClick={() => { if (!dnd?.shouldSuppressClick()) onToggleFolder(node.id); }}
              >
                <SthenoIcon name="chevron" className="ws-folder-chevron" />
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
                  <SthenoIcon name="plus" />
                </button>
              )}
              {SHOW_TREE_DOTS && !isRootFolder && structure !== 'sequence' && (
                <DotsButton onClick={(e) => onContextMenu(e, node.id, 'folder', node.name)} />
              )}
            </div>
            {isOpen && node.children && (
              <div className="ws-tree-branch">
                <FileTreeNodes
                  nodes={node.children}
                  depth={depth + 1}
                  activeFileId={activeFileId}
                  collapsedSet={collapsedSet}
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
    const [localText, setLocalText] = useState(fileContent);
    const latestLocalRef = useRef(fileContent);
    const dirtyRef = useRef(false);

    useScrollFade([localText], textareaRef, fileId);

    useEffect(() => {
      if (fileContent === latestLocalRef.current) {
        dirtyRef.current = false;
        return;
      }
      if (!dirtyRef.current) {
        latestLocalRef.current = fileContent;
        setLocalText(fileContent);
      }
    }, [fileContent]);

    useEffect(() => {
      if (!scrollToBottom || !textareaRef.current) return;
      const el = textareaRef.current;
      requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
    }, [fileId, scrollToBottom]);

    const handleChange = (e) => {
      const val = e.target.value;
      dirtyRef.current = true;
      latestLocalRef.current = val;
      setLocalText(val);
      onContentChange(val);
    };

    return (
      <div className="ws-md-editor-card">
        <textarea
          ref={textareaRef}
          className="ws-md-textarea scroll-fade"
          value={localText}
          readOnly={isEditorBlocked}
          onChange={handleChange}
          placeholder="# Markdown..."
        />
      </div>
    );
  };

  // ==========================================
  // 4. WORKSPACE PANELS
  // ==========================================
  /** Renders left navigation sidebar with file tree, chat history, and action bar */
  const LeftSidebar = ({ config, activeCtx, setActiveCtx, treeData, collapsedSet, activeGenerations, dnd, onToggleFolder, onToggleAllFolders, onAddFile, onOpenNewFolderModal, onOpenCtxMenu, onBeforeNavigate }) => {
    const { targetFolder, structure, activeFileId } = resolveModeContext(config, activeCtx);
    const treeRef = useScrollFade([treeData, collapsedSet, targetFolder, structure]);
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
                <SthenoIcon name="fileEdit" />
              </button>
              <button type="button" className="ws-lore-tool-btn" title={t('lore.new_folder')} onClick={() => onOpenNewFolderModal(targetFolder)}>
                <SthenoIcon name="folder" />
              </button>
              <button type="button" className="ws-lore-tool-btn" title={t('lore.toggle_all')} onClick={() => onToggleAllFolders(targetFolder)}>
                <SthenoIcon name="sortArrows" />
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
                    collapsedSet={collapsedSet}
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
                <div className={`ws-mode-view ws-mode-view-${targetFolder}`} data-structure="chat">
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
          <a href="vaults.html" className="stheno-circle-btn stheno-circle-logout" title={t('nav.exit_vault')} onClick={(e) => handleLinkNavigate(e, 'vaults.html')}>
            <SthenoIcon name="door" />
          </a>
          <a href={settingsHref} className="stheno-circle-btn stheno-circle-settings" title={t('nav.settings')} onClick={(e) => handleLinkNavigate(e, settingsHref)}>
            <SthenoIcon name="settings" />
          </a>
          <button
            type="button"
            className="stheno-circle-btn stheno-circle-export"
            title={t('nav.export')}
            onClick={async () => {
              if (onBeforeNavigate) await onBeforeNavigate();
              location.href = `/api/vaults/export?vault_name=${encodeURIComponent(window.SthenoNav ? window.SthenoNav.getVaultName() : 'Vault_1')}`;
            }}
          >
            <SthenoIcon name="export" />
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
    const visibleBase = (showOptimistic && Number.isInteger(optimisticChat.truncateFrom))
      ? baseMessages.slice(0, optimisticChat.truncateFrom)
      : baseMessages;
    const chatMessages = showOptimistic ? [...visibleBase, ...optimisticChat.messages] : baseMessages;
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
      try {
        await onSaveChatMessages(activeFileId, targetFolder, nextMsgs);
        setEditingIdx(null);
      } catch (_) {}
    };

    const handleDeleteBubble = async (idx) => {
      const nextMsgs = baseMessages.filter((_, i) => i !== idx);
      try { await onSaveChatMessages(activeFileId, targetFolder, nextMsgs); } catch (_) {}
    };

    if (structure === 'chat') {
      return (
        <div className="ws-editor-viewport has-file-open">
          <div className="ws-active-document-view">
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
                            <SthenoIcon name="regen" />
                          </button>
                        )}
                        <button type="button" className="bubble-tool-btn" title={t('ctx.copy')} onClick={() => handleCopyBubble(idx, m.text)}>
                          {copiedIdx === idx ? (
                              <SthenoIcon name="check" />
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
                  <SthenoIcon name="plus" />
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
        <div className="ws-active-document-view">
          <MarkdownContentEditor
            key={activeFileId}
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
              <div className="ws-prompt-input-box">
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
    const [collapsedFolders, setCollapsedFolders] = useState([]);
    const collapsedSet = React.useMemo(() => new Set(collapsedFolders), [collapsedFolders]);

    const revealInFolders = useCallback((fileId) => {
      if (!fileId) return;
      const section = fileId.split('/')[0];
      setCollapsedFolders(prev => prev.filter(folderId => (
        folderId !== `${section}-root` && !fileId.startsWith(`${folderId}/`)
      )));
    }, []);
    const [diskQuota, setDiskQuota] = useState({ usedMB: 0, totalMB: 10 });
    const [inputParams, setInputParams] = useState({ apiKey: '', agenda: '' });
    const [promptText, setPromptText] = useState("");
    const [, setLangTick] = useState(0);

    const [activeCtx, setActiveCtx] = useState({
      rootModeKey: '',
      activeModeKey: '',
      activeFiles: {}
    });

    const vaultName = window.SthenoNav ? window.SthenoNav.getVaultName() : 'Vault_1';
    const jobsStorageKey = `stheno_jobs_${vaultName}`;
    const initialPendingJobs = React.useMemo(() => {
      try {
        const raw = sessionStorage.getItem(jobsStorageKey);
        const parsed = raw ? JSON.parse(raw) : {};
        return (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
      } catch (_) { return {}; }
    }, [jobsStorageKey]);

    const [activeGenerations, setActiveGenerations] = useState({});
    const [pendingJobs, setPendingJobs] = useState(initialPendingJobs);
    const pendingJobsRef = useRef(initialPendingJobs);
    const [optimisticChat, setOptimisticChat] = useState(null);
    const [userId, setUserId] = useState(null);
    const [rememberKey, setRememberKey] = useState(false);
    const [isApiKeyError, setIsApiKeyError] = useState(false);
    const [ctxMenu, setCtxMenu] = useState({ visible: false, x: 0, y: 0, targetId: null, type: null, label: '' });

    const saveTimerRef = useRef(null);
    const pendingSaveRef = useRef(null);
    const settingsSaveTimerRef = useRef(null);
    const lastSavedSettingsRef = useRef('');

    const updatePendingJobs = useCallback((updater) => {
      const next = typeof updater === 'function' ? updater(pendingJobsRef.current) : updater;
      pendingJobsRef.current = next;
      setPendingJobs(next);
      try {
        if (Object.keys(next).length > 0) sessionStorage.setItem(jobsStorageKey, JSON.stringify(next));
        else sessionStorage.removeItem(jobsStorageKey);
      } catch (_) {}
    }, [jobsStorageKey]);
    const getApiKeyStorageName = useCallback((uid) => (uid ? `stheno_key_u${uid}_${vaultName}` : null), [vaultName]);

    const persistApiKey = useCallback((uid, val, shouldRemember) => {
      const storageKey = getApiKeyStorageName(uid);
      if (!storageKey) return;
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
        const res = await window.SthenoNav.apiRequest('/api/models', {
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
        window.SthenoNav.showErrorToast(err);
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
        const res = await window.SthenoNav.apiRequest(`/api/vault/tree?vault_name=${encodeURIComponent(vaultName)}`);
        const nextTree = res.treeData || {};
        setTreeData(nextTree);
        if (revealFileId) revealInFolders(revealFileId);
        if (configRef.current) {
          setActiveCtx(prev => ({
            ...prev,
            activeFiles: sanitizeActiveFiles(configRef.current, prev.activeFiles, nextTree)
          }));
        }
        if (res.diskQuota) setDiskQuota(res.diskQuota);
      } catch (err) {
        window.SthenoNav.showErrorToast(err);
      }
    }, [vaultName]);

    /** Fetches active locks and running/finished jobs from backend */
    const syncStatusFromServer = useCallback(async () => {
      try {
        const res = await window.SthenoNav.apiRequest(`/api/status?vault_name=${encodeURIComponent(vaultName)}`);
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
            if (localInfo.wasNewChat) shouldRefreshTree = true;
            if (localInfo.prompt) setPromptText(cur => (cur.trim() ? cur : localInfo.prompt));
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
            if (localInfo.wasNewChat) shouldRefreshTree = true;
            if (localInfo.prompt) setPromptText(cur => (cur.trim() ? cur : localInfo.prompt));
            if (sj.error?.error_id === 1004) setIsApiKeyError(true);
            if (sj.error?.error_id === 1017 && apiKeyRef.current.trim()) {
              lastCheckedKeyRef.current = '';
              verifyAndSyncModels(apiKeyRef.current);
            }
            window.SthenoNav.showErrorToast(sj.error);
          }
        });

        if (jobsChanged) updatePendingJobs(remaining);
        if (shouldRefreshTree) refreshTreeFromServer(revealedPath);
      } catch {}
    }, [vaultName, refreshTreeFromServer, updatePendingJobs, verifyAndSyncModels]);

    useEffect(() => {
      const init = async () => {
        try {
          const [cfg, treeRes] = await Promise.all([
            window.SthenoNav.apiRequest('/api/config'),
            window.SthenoNav.apiRequest(`/api/vault/tree?vault_name=${encodeURIComponent(vaultName)}`)
          ]);

          const savedState = treeRes.vaultSettings || {};
          const loadedTree = treeRes.treeData || {};
          setTreeData(loadedTree);
          if (Array.isArray(savedState.collapsedFolders)) setCollapsedFolders(savedState.collapsedFolders);
          if (treeRes.diskQuota) setDiskQuota(treeRes.diskQuota);

          const uid = treeRes.user?.id || null;
          setUserId(uid);
          const defaultFiles = buildDefaultActiveFiles(cfg);
          if (savedState?.activeCtx && cfg.modes?.[savedState.activeCtx.rootModeKey]) {
            setActiveCtx({
              ...savedState.activeCtx,
              activeFiles: sanitizeActiveFiles(cfg, { ...defaultFiles, ...(savedState.activeCtx.activeFiles || {}) }, loadedTree)
            });
          } else {
            const firstRoot = Object.keys(cfg.modes || {}).find(k => !cfg.modes[k].parent) || '';
            setActiveCtx({
              rootModeKey: firstRoot,
              activeModeKey: firstRoot,
              activeFiles: sanitizeActiveFiles(cfg, defaultFiles, loadedTree)
            });
          }

          const baseModels = resolveOptionsList(cfg, 'model');
          baseModelsRef.current = baseModels;

          const storageKey = uid ? `stheno_key_u${uid}_${vaultName}` : null;
          const localKey = storageKey ? (localStorage.getItem(storageKey) || '') : '';
          const sessKey = storageKey ? (sessionStorage.getItem(storageKey) || '') : '';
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
          window.SthenoNav.showErrorToast(err);
        }
      };
      init();
    }, [vaultName, syncStatusFromServer, verifyAndSyncModels]);

    const { apiKey: _ignoredKey, ...safeInputParams } = inputParams;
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
        window.SthenoNav.apiRequest('/api/vault/settings', {
          method: 'PUT',
          body: JSON.stringify({ vault: vaultName, settings: JSON.parse(settingsPayloadStr) })
        }).catch(() => {});
      }, 500);

      return () => clearTimeout(settingsSaveTimerRef.current);
    }, [config, userId, settingsPayloadStr, vaultName]);

    useEffect(() => {
      if (!config || !userId) return;
      const flushSettingsOnLeave = () => {
        if (lastSavedSettingsRef.current === settingsPayloadStr) return;
        clearTimeout(settingsSaveTimerRef.current);
        lastSavedSettingsRef.current = settingsPayloadStr;
        fetch('/api/vault/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ vault: vaultName, settings: JSON.parse(settingsPayloadStr) }),
          keepalive: true
        }).catch(() => {});
      };
      window.addEventListener('pagehide', flushSettingsOnLeave);
      return () => window.removeEventListener('pagehide', flushSettingsOnLeave);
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

    const handleToggleFolder = useCallback((folderId) => {
      setCollapsedFolders(prev => (
        prev.includes(folderId) ? prev.filter(id => id !== folderId) : [...prev, folderId]
      ));
    }, []);

    const handleToggleAllFolders = useCallback((targetFolder) => {
      foldersCollapsedRef.current = !foldersCollapsedRef.current;
      const sectionIds = collectFolderIds(treeData[targetFolder]);
      const sectionSet = new Set(sectionIds);
      setCollapsedFolders(prev => {
        const rest = prev.filter(id => !sectionSet.has(id));
        return foldersCollapsedRef.current ? [...rest, ...sectionIds] : rest;
      });
    }, [treeData]);

    const flushPendingSave = useCallback(async () => {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      const pending = pendingSaveRef.current;
      if (!pending) return;
      pendingSaveRef.current = null;

      try {
        const res = await window.SthenoNav.apiRequest('/api/vault/file', {
          method: 'PUT',
          body: JSON.stringify({ vault: pending.vaultName, id: pending.fileId, content: pending.content })
        });
        setTreeData(prev => ({
          ...prev,
          [pending.targetFolder]: updateNodeContentDeep(prev[pending.targetFolder] || [], pending.fileId, pending.content)
        }));
        if (res.diskQuota) setDiskQuota(res.diskQuota);
      } catch (err) {
        if (!pendingSaveRef.current) pendingSaveRef.current = pending;
        window.SthenoNav.showErrorToast(err);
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

    /** Debounces PUT /api/vault/file without re-rendering the whole workspace on every keystroke */
    const handleFileContentChange = useCallback((fileId, targetFolder, newContent) => {
      if (pendingSaveRef.current && pendingSaveRef.current.fileId !== fileId) {
        flushPendingSave();
      }
      clearTimeout(saveTimerRef.current);
      pendingSaveRef.current = { vaultName, fileId, targetFolder, content: newContent };
      saveTimerRef.current = setTimeout(() => { flushPendingSave(); }, 500);
    }, [vaultName, flushPendingSave]);

    const activeFileForFlush = config ? resolveModeContext(config, activeCtx).activeFileId : null;
    useEffect(() => {
      if (pendingSaveRef.current && pendingSaveRef.current.fileId !== activeFileForFlush) {
        flushPendingSave();
      }
    }, [activeFileForFlush, flushPendingSave]);

    /** Creates an empty file on server via POST /api/vault/file */
    const handleAddFile = useCallback(async (parentId, targetFolder, structure) => {
      try {
        const res = await window.SthenoNav.apiRequest('/api/vault/file', {
          method: 'POST',
          body: JSON.stringify({ vault: vaultName, parent_id: parentId, target_folder: targetFolder, structure })
        });
        setTreeData(res.treeData || {});
        if (res.id) revealInFolders(res.id);
        if (res.diskQuota) setDiskQuota(res.diskQuota);
        setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [targetFolder]: res.id } }));
      } catch (err) {
        window.SthenoNav.showErrorToast(err);
      }
    }, [vaultName]);

    /** Opens shared name modal for creating a folder or renaming a vault item */
    const openItemNameModal = (mode, targetId = '', tf = '', initialValue = '') => {
      window.SthenoUI.openNameModal({
        titleKey: mode === 'folder' ? 'modal.new_folder_title' : 'modal.rename_title',
        initialValue,
        onSubmit: async (val) => {
          try {
            if (mode === 'rename') await flushPendingSave();
            if (mode === 'folder') {
              const res = await window.SthenoNav.apiRequest('/api/vault/folder', {
                method: 'POST',
                body: JSON.stringify({ vault: vaultName, parent_id: `${tf}-root`, target_folder: tf, name: val })
              });
              setTreeData(res.treeData || {});
              window.showToast?.('success', 'toast.success', 'toast.created');
            } else {
              const res = await window.SthenoNav.apiRequest('/api/vault/rename', {
                method: 'PATCH',
                body: JSON.stringify({ vault: vaultName, id: targetId, new_name: val })
              });
              setTreeData(res.treeData || {});
              const { targetFolder: curFolder, activeFileId } = resolveModeContext(config, activeCtx);
              if (res.new_id) {
                if (activeFileId === targetId) {
                  setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [curFolder]: res.new_id } }));
                } else if (activeFileId && activeFileId.startsWith(`${targetId}/`)) {
                  const updatedId = res.new_id + activeFileId.slice(targetId.length);
                  setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [curFolder]: updatedId } }));
                }
              }
              window.showToast?.('success', 'toast.success', 'toast.renamed');
            }
            return true;
          } catch (err) {
            window.SthenoNav.showErrorToast(err);
            return false;
          }
        }
      });
    };

    const handleCopyItem = async () => {
      try {
        await flushPendingSave();
        const res = await window.SthenoNav.apiRequest('/api/vault/copy', {
          method: 'POST',
          body: JSON.stringify({ vault: vaultName, id: ctxMenu.targetId })
        });
        setTreeData(res.treeData || {});
        if (res.diskQuota) setDiskQuota(res.diskQuota);
        window.showToast?.('success', 'toast.success', 'toast.copied');
      } catch (err) {
        window.SthenoNav.showErrorToast(err);
      }
    };

    const handleCanonizeItem = async () => {
      try {
        await flushPendingSave();
        const res = await window.SthenoNav.apiRequest('/api/vault/canonize', {
          method: 'POST',
          body: JSON.stringify({ vault: vaultName, id: ctxMenu.targetId })
        });
        setTreeData(res.treeData || {});
        if (res.diskQuota) setDiskQuota(res.diskQuota);
        const { targetFolder } = resolveModeContext(config, activeCtx);
        if (res.new_id) {
          setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [targetFolder]: res.new_id } }));
        }
        window.showToast?.('success', 'toast.success', 'toast.canonized');
      } catch (err) {
        window.SthenoNav.showErrorToast(err);
      }
    };

    const openDeleteConfirmModal = (targetId) => {
      window.SthenoUI.openConfirmModal({
        onConfirm: async () => {
          try {
            const pId = pendingSaveRef.current?.fileId;
            if (pId && (pId === targetId || pId.startsWith(`${targetId}/`))) {
              clearTimeout(saveTimerRef.current);
              saveTimerRef.current = null;
              pendingSaveRef.current = null;
            }
            const res = await window.SthenoNav.apiRequest('/api/vault/item', {
              method: 'DELETE',
              body: JSON.stringify({ vault: vaultName, id: targetId })
            });
            setTreeData(res.treeData || {});
            if (res.diskQuota) setDiskQuota(res.diskQuota);

            const { targetFolder: curFolder, structure, activeFileId } = resolveModeContext(config, activeCtx);
            if (activeFileId === targetId || (activeFileId && activeFileId.startsWith(`${targetId}/`))) {
              setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [curFolder]: structure === 'chat' ? 'new' : null } }));
            }
            window.showToast?.('success', 'toast.success', 'toast.deleted');
          } catch (err) {
            window.SthenoNav.showErrorToast(err);
          }
        }
      });
    };

    /** Updates chat messages on disk first, then updates local treeData */
    const handleSaveChatMessages = useCallback(async (chatId, targetFolder, nextMessages) => {
      try {
        const res = await window.SthenoNav.apiRequest('/api/vault/file', {
          method: 'PUT',
          body: JSON.stringify({ vault: vaultName, id: chatId, content: serializeChatMessages(nextMessages) })
        });
        setTreeData(prev => ({
          ...prev,
          [targetFolder]: (prev[targetFolder] || []).map(c => (c.id === chatId ? { ...c, messages: nextMessages } : c))
        }));
        if (res.diskQuota) setDiskQuota(res.diskQuota);
      } catch (err) {
        window.SthenoNav.showErrorToast(err);
        throw err;
      }
    }, [vaultName]);

    /** Dispatches generation job for a prompt string */
    const dispatchPrompt = useCallback(async (rawText, restoreInputOnError = true, extraOpts = {}) => {
      const prompt = rawText.trim();
      if (!prompt) return;
      if (!inputParams.model) {
        window.SthenoNav.showErrorToast({ error_id: 1019 });
        return;
      }

      const { targetFolder, structure, activeFileId } = resolveModeContext(config, activeCtx);
      const currentParam = (structure === 'chat' && activeFileId === 'new') ? '' : (activeFileId || '');
      const truncateFrom = Number.isInteger(extraOpts.truncateFrom) ? extraOpts.truncateFrom : null;

      const dynamicParams = {};
      Object.keys(config.params || {}).forEach(k => {if (inputParams[k] !== undefined) dynamicParams[k] = inputParams[k];});
      const supportsThinking = !Array.isArray(config.thinking_models) || config.thinking_models.includes(inputParams.model);

      try {
        await flushPendingSave();
        const res = await window.SthenoNav.apiRequest('/api/generate', {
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
            truncate_from: truncateFrom,
            params: dynamicParams
          })
        });

        const resolvedChatId = (structure === 'chat' && res.chat_id) ? res.chat_id : activeFileId;
        const wasNewChat = (structure === 'chat' && !currentParam && Boolean(res.chat_id));

        if (restoreInputOnError) setPromptText("");
        if (wasNewChat) {
          setActiveCtx(ctx => ({ ...ctx, activeFiles: { ...ctx.activeFiles, [targetFolder]: resolvedChatId } }));
          refreshTreeFromServer();
        }
        if (structure === 'chat') {
          setOptimisticChat({
            chatId: resolvedChatId,
            truncateFrom,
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
            chatId: resolvedChatId,
            wasNewChat,
            hadCurrent: Boolean(currentParam),
            prompt: restoreInputOnError ? rawText : ''
          }
        }));
      } catch (err) {
        if (err.errorType === 'ApiKeyMissingError' || err.errorType === 'ApiKeyInvalidError') {
          setIsApiKeyError(true);
          document.getElementById('ws-apikey-input')?.focus();
        }
        window.SthenoNav.showErrorToast(err);
      }
    }, [config, activeCtx, vaultName, inputParams, flushPendingSave, updatePendingJobs, refreshTreeFromServer]);

    const handleSendPrompt = useCallback(() => dispatchPrompt(promptText, true), [dispatchPrompt, promptText]);

    /** Cancels active generation job on the server and reconciles final job state */
    const handleStopGeneration = useCallback(async ({ jobId, lockKey, structure, chatId }) => {
      if (!jobId && !lockKey) return;
      try {
        const res = await window.SthenoNav.apiRequest('/api/generate/cancel', {
          method: 'POST',
          body: JSON.stringify({ vault: vaultName, job_id: jobId || '', lock_key: lockKey || '' })
        });
        if (res.status === 'success') {
          await syncStatusFromServer();
          return;
        }
        const jobInfo = jobId ? pendingJobsRef.current[jobId] : null;
        if (lockKey) {
          setActiveGenerations(prev => {
            const next = { ...prev };
            delete next[lockKey];
            return next;
          });
        }
        if (jobId) {
          const savedPrompt = jobInfo?.prompt;
          if (savedPrompt) setPromptText(cur => (cur.trim() ? cur : savedPrompt));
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
        if (jobInfo?.wasNewChat) await refreshTreeFromServer();
        window.showToast?.('info', 'toast.info', 'toast.gen_stopped');
      } catch (err) {
        window.SthenoNav.showErrorToast(err);
      }
    }, [vaultName, updatePendingJobs, syncStatusFromServer, refreshTreeFromServer]);

    /** Re-runs generation from sthenoIdx - 1; disk history is truncated only upon model success */
    const handleRegenerateMessage = useCallback(async (chatId, targetFolder, messages, sthenoIdx) => {
      const userPrompt = messages[sthenoIdx - 1]?.text;
      if (!userPrompt) return;
      await dispatchPrompt(userPrompt, false, { truncateFrom: sthenoIdx - 1 });
    }, [dispatchPrompt]);

    /** Moves a wiki file or folder to another folder/root via POST /api/vault/move */
    const handleMoveItem = useCallback(async (sourceId, targetParentId) => {
      try {
        await flushPendingSave();
        const res = await window.SthenoNav.apiRequest('/api/vault/move', {
          method: 'POST',
          body: JSON.stringify({ vault: vaultName, id: sourceId, target_parent_id: targetParentId })
        });
        setTreeData(res.treeData || {});
        if (res.new_id) revealInFolders(res.new_id);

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
        window.SthenoNav.showErrorToast(err);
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
      const { x, y } = window.SthenoUI.computeContextMenuPos(e, 185, 165);
      setCtxMenu({ visible: true, x, y, targetId: id, type, label });
    };

    if (!config) return <div style={{display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)'}}>{t('status.loading')}</div>;

    const { targetFolder } = resolveModeContext(config, activeCtx);

    return (
      <div className="workspace-layout">
        <LeftSidebar
          config={config}
          activeCtx={activeCtx}
          setActiveCtx={setActiveCtx}
          treeData={treeData}
          collapsedSet={collapsedSet}
          activeGenerations={activeGenerations}
          dnd={dnd}
          onToggleFolder={handleToggleFolder}
          onToggleAllFolders={handleToggleAllFolders}
          onAddFile={handleAddFile}
          onOpenNewFolderModal={(tf) => openItemNameModal('folder', '', tf, '')}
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
          <button type="button" className="context-item" onClick={() => openItemNameModal('rename', ctxMenu.targetId, targetFolder, ctxMenu.label)}><SthenoIcon name="edit" className="ctx-icon" /><span>{t('ctx.rename')}</span></button>
          {ctxMenu.type === 'file' && <button type="button" className="context-item" onClick={handleCanonizeItem}><span>★</span><span>{t('ctx.canonize')}</span></button>}
          {ctxMenu.type !== 'folder' && <button type="button" className="context-item" onClick={handleCopyItem}><SthenoIcon name="copy" className="ctx-icon" /><span>{t('ctx.copy')}</span></button>}
          <button type="button" className="context-item danger" onClick={() => openDeleteConfirmModal(ctxMenu.targetId)}><SthenoIcon name="trash" className="ctx-icon" /><span>{t('ctx.delete')}</span></button>
        </div>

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