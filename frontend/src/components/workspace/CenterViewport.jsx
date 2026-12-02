import React from 'react';
import { useI18n } from '../../hooks/useI18n';
import { findNodeDeep, resolveModeContext } from '../../utils/workspaceUtils.js';
import { SthenoIcon } from '../common/SthenoIcon';
import { MarkdownContentEditor } from './MarkdownContentEditor';
import { ChatThread } from './ChatThread';

/**
 * Центральная рабочая область: поток чата, пустое состояние создания файла или Markdown-редактор.
 */
export const CenterViewport = ({
  config,
  activeCtx,
  treeData,
  optimisticChats,
  activeGenerations,
  onFileContentChange,
  onCreateNewFile,
  onSaveChatMessages,
  onRegenerateMessage,
}) => {
  const { t } = useI18n();
  const { targetFolder, structure, scrollToBottom, activeFileId } = resolveModeContext(config, activeCtx);
  const isWorkspaceLocked = structure !== 'chat' && Boolean(activeGenerations.workspace);
  const isGeneratingInThisFile = Boolean(activeFileId && activeGenerations[`file:${activeFileId}`]);

  if (structure === 'chat') {
    const currentChat = (treeData[targetFolder] || []).find((c) => c.id === activeFileId);
    const baseMessages = currentChat?.messages || [];
    const optimisticForChat = activeFileId ? optimisticChats?.[activeFileId] : null;
    const visibleBase = (optimisticForChat && Number.isInteger(optimisticForChat.truncateFrom))
      ? baseMessages.slice(0, optimisticForChat.truncateFrom)
      : baseMessages;
    const chatMessages = optimisticForChat ? [...visibleBase, ...optimisticForChat.messages] : baseMessages;
    const isChatBusy = isGeneratingInThisFile || Boolean(optimisticForChat);

    return (
      <ChatThread
        activeFileId={activeFileId}
        targetFolder={targetFolder}
        baseMessages={baseMessages}
        chatMessages={chatMessages}
        isChatBusy={isChatBusy}
        scrollToBottom={scrollToBottom}
        onSaveChatMessages={onSaveChatMessages}
        onRegenerateMessage={onRegenerateMessage}
      />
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
                <SthenoIcon name="edit" />
              </button>
              <span className="ws-lore-manual-text">{t('empty.lore_text')}</span>
            </div>
          ) : (
            <>
              <span className="ws-empty-state-title">{t('empty.chapters_title')}</span>
              <button
                type="button"
                className="ws-empty-add-btn"
                title={t('empty.chapters_btn')}
                onClick={() => onCreateNewFile(targetFolder, structure)}
              >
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
          fileContent={activeNode?.content || ''}
          isEditorBlocked={isWorkspaceLocked}
          scrollToBottom={scrollToBottom}
          onContentChange={(val) => onFileContentChange(activeFileId, targetFolder, val)}
        />
      </div>
    </div>
  );
};

export default CenterViewport;