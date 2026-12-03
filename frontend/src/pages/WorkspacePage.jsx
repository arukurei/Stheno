import React, { useState, useEffect, useCallback } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { showErrorToast } from '../api/client';
import { useI18n } from '../hooks/useI18n';
import { useTreeDragAndDrop } from '../hooks/useTreeDragAndDrop';
import { useWorkspaceSync } from '../hooks/useWorkspaceSync.js';
import { findNodeDeep, resolveModeContext } from '../utils/workspaceUtils.js';
import { LeftSidebar } from '../components/workspace/LeftSidebar';
import { ContextStatusWidget } from '../components/workspace/ContextStatusWidget';
import { CenterViewport } from '../components/workspace/CenterViewport';
import { PromptDock } from '../components/workspace/PromptDock';
import { RightSidebar } from '../components/workspace/RightSidebar';
import { ContextMenu } from '../components/common/ContextMenu';
import { NameModal } from '../components/common/NameModal';
import { ConfirmModal } from '../components/common/ConfirmModal';

const WorkspaceContent = ({ vaultName }) => {
  const { t } = useI18n();
  const { section } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const urlFile = searchParams.get('file') || '';

  const handleRouteSync = useCallback((nextSection, nextFile, { replace = false } = {}) => {
    const base = `/workspace/${encodeURIComponent(vaultName)}/${encodeURIComponent(nextSection)}`;
    const nextUrl = nextFile ? `${base}?file=${encodeURIComponent(nextFile)}` : base;
    const curBase = `/workspace/${encodeURIComponent(vaultName)}${section ? `/${encodeURIComponent(section)}` : ''}`;
    const curUrl = urlFile ? `${curBase}?file=${encodeURIComponent(urlFile)}` : curBase;
    if (nextUrl !== curUrl) {
      navigate(nextUrl, { replace });
    }
  }, [vaultName, section, urlFile, navigate]);

  const ws = useWorkspaceSync({
    vaultName,
    urlSection: section || '',
    urlFile,
    onRouteSync: handleRouteSync,
  });

  const [ctxMenu, setCtxMenu] = useState({ visible: false, x: 0, y: 0, targetId: null, type: null, label: '' });
  const [nameModal, setNameModal] = useState({ isOpen: false, mode: 'rename', targetId: '', targetFolder: '', initialValue: '', allowEmpty: false });
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [isCanonizing, setIsCanonizing] = useState(false);

  const modeContext = ws.config ? resolveModeContext(ws.config, ws.activeCtx) : null;
  const currentStructure = modeContext ? modeContext.structure : null;
  const isWorkspaceLocked = Boolean(ws.activeGenerations?.workspace);
  const dnd = useTreeDragAndDrop({
    enabled: (currentStructure === 'wiki' || currentStructure === 'sequence') && !isWorkspaceLocked,
    mode: currentStructure === 'sequence' ? 'sequence' : 'wiki',
    onMove: ws.handleMoveItem,
    onReorder: ws.handleReorderChapter,
  });

  const openCtxMenu = useCallback((e, id, type, label = '') => {
    e.preventDefault();
    e.stopPropagation();
    const pos = window.SthenoUI?.computeContextMenuPos(e, 185, 165) || { x: e.clientX, y: e.clientY };
    setCtxMenu({ visible: true, x: pos.x, y: pos.y, targetId: id, type, label });
  }, []);

  const closeCtxMenu = useCallback(() => {
    setCtxMenu((prev) => (prev.visible ? { ...prev, visible: false } : prev));
  }, []);

  if (!ws.config) {
    return (
      <div style={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
        {t('status.loading')}
      </div>
    );
  }

  const { targetFolder, activeFileId } = resolveModeContext(ws.config, ws.activeCtx);
  const activeFileNode = currentStructure !== 'chat' && activeFileId
    ? findNodeDeep(ws.treeData[targetFolder] || [], activeFileId)
    : null;
  const showCanonStar = currentStructure !== 'chat' && Boolean(activeFileNode && activeFileNode.type === 'file');

  const handleToggleCanon = async () => {
    if (!showCanonStar || isCanonizing) return;
    if (isWorkspaceLocked) {
      showErrorToast({ error_id: 1005 });
      return;
    }
    setIsCanonizing(true);
    try {
      await ws.handleCanonizeItem(activeFileId);
    } finally {
      setIsCanonizing(false);
    }
  };

  const isTargetLocked = (id, type) => (
    type === 'chat'
      ? Boolean(ws.activeGenerations[`file:${id}`] || ws.optimisticChats?.[id])
      : Boolean(ws.activeGenerations.workspace)
  );

  const ctxItems = [
    {
      key: 'rename',
      icon: 'edit',
      label: t('ctx.rename'),
      onClick: () => {
        if (isTargetLocked(ctxMenu.targetId, ctxMenu.type)) {
          showErrorToast({ error_id: 1005 });
          return;
        }
        setNameModal({
          isOpen: true,
          mode: 'rename',
          targetId: ctxMenu.targetId,
          targetFolder,
          initialValue: ctxMenu.label,
          allowEmpty: currentStructure === 'sequence' && ctxMenu.type === 'folder',
        });
      },
    },
    ...(ctxMenu.type === 'file' ? [{
      key: 'canonize',
      iconText: '★',
      label: t('ctx.canonize'),
      onClick: () => ws.handleCanonizeItem(ctxMenu.targetId),
    }] : []),
    ...(ctxMenu.type !== 'folder' ? [{
      key: 'copy',
      icon: 'copy',
      label: t('ctx.copy'),
      onClick: () => ws.handleCopyItem(ctxMenu.targetId),
    }] : []),
    {
      key: 'delete',
      icon: 'trash',
      label: t('ctx.delete'),
      danger: true,
      onClick: () => {
        if (isTargetLocked(ctxMenu.targetId, ctxMenu.type)) {
          showErrorToast({ error_id: 1005 });
          return;
        }
        setConfirmDeleteId(ctxMenu.targetId);
      },
    },
  ];

  const handleNameSubmit = async (val) => {
    if (nameModal.mode === 'folder') {
      return ws.handleCreateFolder(nameModal.targetFolder, val);
    }
    return ws.handleRenameItem(nameModal.targetId, val);
  };

  return (
    <>
      <div
        className="workspace-layout"
        style={{
          '--section-accent': modeContext?.rootUi?.accent_color,
          '--section-accent-bg': modeContext?.rootUi?.accent_bg,
        }}
      >
        <LeftSidebar
          vaultName={vaultName}
          config={ws.config}
          activeCtx={ws.activeCtx}
          treeData={ws.treeData}
          collapsedSet={ws.collapsedSet}
          activeGenerations={ws.activeGenerations}
          generatingFileId={ws.generatingFileId}
          dnd={dnd}
          onSelectFile={ws.handleSelectFile}
          onToggleFolder={ws.handleToggleFolder}
          onToggleAllFolders={ws.handleToggleAllFolders}
          onAddFile={ws.handleAddFile}
          onOpenNewFolderModal={(tf) => {
            if (ws.activeGenerations.workspace) {
              showErrorToast({ error_id: 1005 });
              return;
            }
            setNameModal({
              isOpen: true,
              mode: 'folder',
              targetId: '',
              targetFolder: tf,
              initialValue: '',
              allowEmpty: false,
            });
          }}
          onOpenCtxMenu={openCtxMenu}
          onBeforeNavigate={ws.flushPendingSave}
        />

        <main className="ws-col-center">
          <ContextStatusWidget
            tokens={ws.contextTokens}
            showCanonStar={showCanonStar}
            isCanon={Boolean(activeFileNode?.isCanon)}
            isLocked={isWorkspaceLocked}
            onToggleCanon={handleToggleCanon}
          />
          <CenterViewport
            config={ws.config}
            activeCtx={ws.activeCtx}
            treeData={ws.treeData}
            optimisticChats={ws.optimisticChats}
            activeGenerations={ws.activeGenerations}
            onFileContentChange={ws.handleFileContentChange}
            onCreateNewFile={(tf, st) => ws.handleAddFile('', tf, st)}
            onSaveChatMessages={ws.handleSaveChatMessages}
            onRegenerateMessage={ws.handleRegenerateMessage}
          />
          <PromptDock
            config={ws.config}
            activeCtx={ws.activeCtx}
            promptText={ws.promptText}
            setPromptText={ws.setPromptText}
            activeGenerations={ws.activeGenerations}
            pendingJobs={ws.pendingJobs}
            optimisticChats={ws.optimisticChats}
            onSelectMode={ws.handleSelectMode}
            onSendPrompt={ws.handleSendPrompt}
            onStopGeneration={ws.handleStopGeneration}
          />
        </main>

        <RightSidebar
          config={ws.config}
          diskQuota={ws.diskQuota}
          params={ws.inputParams}
          setParams={ws.setInputParams}
          isApiKeyError={ws.isApiKeyError}
          rememberKey={ws.rememberKey}
          onToggleRememberKey={ws.handleToggleRememberKey}
          onApiKeyChange={ws.handleApiKeyChange}
          onApiKeyCommit={ws.handleApiKeyCommit}
        />

        <ContextMenu
          id="ws-context-menu"
          visible={ctxMenu.visible}
          x={ctxMenu.x}
          y={ctxMenu.y}
          items={ctxItems}
          onClose={closeCtxMenu}
        />

        {dnd?.dragState && (
          <div
            className="ws-drag-ghost"
            style={{ transform: `translate3d(${dnd.dragState.x + 12}px, ${dnd.dragState.y + 12}px, 0)` }}
          >
            {dnd.dragState.name}
          </div>
        )}
      </div>

      <NameModal
        isOpen={nameModal.isOpen}
        title={t(nameModal.mode === 'folder' ? 'modal.new_folder_title' : 'modal.rename_title')}
        placeholder={t('modal.name_placeholder')}
        initialValue={nameModal.initialValue}
        allowEmpty={nameModal.allowEmpty}
        cancelLabel={t('common.cancel')}
        saveLabel={t('common.save')}
        onClose={() => setNameModal((prev) => ({ ...prev, isOpen: false }))}
        onSubmit={handleNameSubmit}
      />

      <ConfirmModal
        isOpen={Boolean(confirmDeleteId)}
        title={t('modal.sure')}
        cancelLabel={t('nav.back')}
        confirmLabel={t('common.delete')}
        onClose={() => setConfirmDeleteId('')}
        onConfirm={() => ws.handleDeleteItem(confirmDeleteId)}
      />
    </>
  );
};

/**
 * Обёртка страницы воркспейса: скоупит класс body.page-workspace и сбрасывает состояние при смене волта.
 */
export const WorkspacePage = () => {
  const { vaultName } = useParams();
  const resolvedVault = vaultName ? decodeURIComponent(vaultName) : 'Vault_1';

  useEffect(() => {
    document.body.classList.add('page-workspace');
    return () => document.body.classList.remove('page-workspace');
  }, []);

  return <WorkspaceContent key={resolvedVault} vaultName={resolvedVault} />;
};

export default WorkspacePage;