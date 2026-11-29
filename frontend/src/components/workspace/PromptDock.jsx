import React, { useState } from 'react';
import { useI18n } from '../../hooks/useI18n';
import { useClickOutside } from '../../hooks/useClickOutside';
import { useScrollFade } from '../../hooks/useScrollFade';
import { resolveModeContext } from '../../utils/workspaceUtils';

/**
 * Нижний док ввода промпта с деревом выбора режима, индикатором отмены генерации и кнопкой отправки.
 */
export const PromptDock = ({
  config,
  activeCtx,
  promptText,
  setPromptText,
  activeGenerations,
  pendingJobs,
  optimisticChat,
  onSelectMode,
  onSendPrompt,
  onStopGeneration,
}) => {
  const { t } = useI18n();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuRef = useClickOutside(() => setIsMenuOpen(false));

  const modes = config.modes || {};
  const { targetFolder, structure, newIfEmpty, ui, activeFileId } = resolveModeContext(config, activeCtx);

  const rootModes = Object.keys(modes).filter((key) => !modes[key].parent);
  const childModes = Object.keys(modes).filter((key) => modes[key].parent?.includes(activeCtx.rootModeKey));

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
    onSelectMode(key, isRoot);
    setIsMenuOpen(false);
  };

  return (
    <div className="ws-prompt-dock">
      <div className={`ws-prompt-bar ${hasFile ? 'has-file' : ''}`} style={barStyle}>
        <div className="ws-prompt-top-row">
          <div className={`ws-mode-selector-wrap ${isMenuOpen ? 'is-open' : ''}`} ref={menuRef}>
            <button type="button" className="ws-mode-pill-btn" onClick={() => setIsMenuOpen((o) => !o)}>
              {ui.label}
            </button>
            <div className="ws-mode-menu-up" role="menu">
              {rootModes.map((rk) => (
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
                      {childModes.map((ck) => (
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
                  <span className="loader-dot" style={{ backgroundColor: ui.accent_color }} />
                  <span className="loader-dot" style={{ backgroundColor: ui.accent_color }} />
                  <span className="loader-dot" style={{ backgroundColor: ui.accent_color }} />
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

export default PromptDock;