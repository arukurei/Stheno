import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../../hooks/useI18n';
import { useScrollFade } from '../../hooks/useScrollFade';
import { resolveModeContext } from '../../utils/workspaceUtils.js';
import { SthenoIcon } from '../common/SthenoIcon';
import { FileTreeNodes } from './FileTreeNodes';
import { ChatHistoryList } from './ChatHistoryList';

/**
 * Левая навигационная панель: логотип, дерево файлов / история чатов, кнопки выхода и экспорта.
 */
export const LeftSidebar = ({
  vaultName,
  config,
  activeCtx,
  treeData,
  collapsedSet,
  activeGenerations,
  generatingFileId,
  dnd,
  onSelectFile,
  onToggleFolder,
  onToggleAllFolders,
  onAddFile,
  onOpenNewFolderModal,
  onOpenCtxMenu,
  onBeforeNavigate,
}) => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { targetFolder, structure, activeFileId } = resolveModeContext(config, activeCtx);
  const treeRef = useScrollFade([treeData, collapsedSet, targetFolder, structure]);
  const isDropRoot = structure === 'wiki' && dnd?.dragState?.dropTargetId === '';

  const settingsHref = `settings.html?from=workspace&vault=${encodeURIComponent(vaultName)}`;

  const handleLinkNavigate = async (e, url) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    if (onBeforeNavigate) await onBeforeNavigate();
    location.href = url;
  };

  const handleExitVault = async (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    if (onBeforeNavigate) await onBeforeNavigate();
    navigate('/vaults');
  };

  const defocus = () => onSelectFile(targetFolder, structure === 'chat' ? 'new' : null);

  return (
    <aside className="ws-col-left" aria-label={t('nav.explorer')}>
      <div className="ws-file-panel hatched-card">
        <div className="ws-logo-header">
          <img src="/resources/workspace_logo_dark.png" alt="Stheno" useMap="#ws-logo-map" className="ws-tree-logo theme-img-dark" />
          <img src="/resources/workspace_logo_light.png" alt="Stheno" useMap="#ws-logo-map" className="ws-tree-logo theme-img-light" />
          <map name="ws-logo-map" id="ws-logo-map">
            <area
              shape="default"
              href="#"
              onClick={(e) => { e.preventDefault(); defocus(); }}
              alt={t('tree.deselect')}
              title={t('tree.deselect')}
            />
          </map>
        </div>

        <hr className="stheno-divider" />

        {structure === 'wiki' && (
          <div className="ws-lore-toolbar">
            <button
              type="button"
              className="ws-lore-tool-btn"
              title={t('lore.new_file')}
              onClick={() => onAddFile(`${targetFolder}-root`, targetFolder, structure)}
            >
              <SthenoIcon name="fileEdit" />
            </button>
            <button
              type="button"
              className="ws-lore-tool-btn"
              title={t('lore.new_folder')}
              onClick={() => onOpenNewFolderModal(targetFolder)}
            >
              <SthenoIcon name="folder" />
            </button>
            <button
              type="button"
              className="ws-lore-tool-btn"
              title={t('lore.toggle_all')}
              onClick={() => onToggleAllFolders(targetFolder)}
            >
              <SthenoIcon name="sortArrows" />
            </button>
          </div>
        )}

        {structure === 'chat' && (
          <>
            <button
              type="button"
              className={`ws-stheno-new-btn ${activeFileId === 'new' ? 'is-active' : ''}`}
              onClick={() => onSelectFile(targetFolder, 'new')}
            >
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
                  generatingFileId={generatingFileId}
                  dnd={dnd}
                  onSelect={(id) => onSelectFile(targetFolder, id)}
                  onToggleFolder={onToggleFolder}
                  onAddFile={onAddFile}
                  onContextMenu={onOpenCtxMenu}
                />
              </div>
            ) : (
              <div className={`ws-mode-view ws-mode-view-${targetFolder}`} data-structure="chat">
                <ChatHistoryList
                  chats={treeData[targetFolder] || []}
                  activeFileId={activeFileId}
                  activeGenerations={activeGenerations}
                  onSelect={(id) => onSelectFile(targetFolder, id)}
                  onContextMenu={onOpenCtxMenu}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <footer className="ws-bottom-bar hatched-card">
        <a
          href="app.html#/vaults"
          className="stheno-circle-btn stheno-circle-logout"
          title={t('nav.exit_vault')}
          onClick={handleExitVault}
        >
          <SthenoIcon name="door" />
        </a>
        <a
          href={settingsHref}
          className="stheno-circle-btn stheno-circle-settings"
          title={t('nav.settings')}
          onClick={(e) => handleLinkNavigate(e, settingsHref)}
        >
          <SthenoIcon name="settings" />
        </a>
        <button
          type="button"
          className="stheno-circle-btn stheno-circle-export"
          title={t('nav.export')}
          onClick={async () => {
            if (onBeforeNavigate) await onBeforeNavigate();
            location.href = `/api/vaults/export?vault_name=${encodeURIComponent(vaultName)}`;
          }}
        >
          <SthenoIcon name="export" />
        </button>
        <button
          type="button"
          className="stheno-circle-btn stheno-circle-help"
          title={t('common.help')}
          aria-label={t('common.help')}
        >
          ?
        </button>
      </footer>
    </aside>
  );
};

export default LeftSidebar;