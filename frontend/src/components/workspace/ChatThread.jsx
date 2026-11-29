import React, { useState, useEffect, useRef } from 'react';
import { useI18n } from '../../hooks/useI18n';
import { useScrollFade } from '../../hooks/useScrollFade';
import { SthenoIcon } from '../common/SthenoIcon';

const resizeEditArea = (el) => {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 4}px`;
};

/**
 * Поток сообщений чата с поддержкой inline-редактирования, копирования, удаления и перегенерации.
 */
export const ChatThread = ({
  activeFileId,
  targetFolder,
  baseMessages,
  chatMessages,
  isChatBusy,
  scrollToBottom,
  onSaveChatMessages,
  onRegenerateMessage,
}) => {
  const { t } = useI18n();
  const chatScrollRef = useRef(null);
  const editAreaRef = useRef(null);
  const copyTimerRef = useRef(null);

  const [editingIdx, setEditingIdx] = useState(null);
  const [editingText, setEditingText] = useState('');
  const [copiedIdx, setCopiedIdx] = useState(null);

  useScrollFade([activeFileId, chatMessages.length], chatScrollRef);

  useEffect(() => {
    setEditingIdx(null);
    setEditingText('');
    setCopiedIdx(null);
  }, [activeFileId]);

  useEffect(() => () => clearTimeout(copyTimerRef.current), []);

  useEffect(() => {
    if (editingIdx !== null && editAreaRef.current) {
      resizeEditArea(editAreaRef.current);
    }
  }, [editingIdx]);

  useEffect(() => {
    if (!scrollToBottom || !chatScrollRef.current) return;
    const el = chatScrollRef.current;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [activeFileId, chatMessages.length, scrollToBottom]);

  const handleCopyBubble = (idx, text) => {
    navigator.clipboard?.writeText(text || '');
    setCopiedIdx(idx);
    clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopiedIdx((cur) => (cur === idx ? null : cur));
    }, 1200);
  };

  const handleSaveEdit = async (idx) => {
    const nextText = editingText.trim();
    if (!nextText) return;
    const nextMsgs = baseMessages.map((msg, i) => (i === idx ? { ...msg, text: nextText } : msg));
    try {
      await onSaveChatMessages(activeFileId, targetFolder, nextMsgs);
      setEditingIdx(null);
    } catch {
      // Ошибка уже отображена toast'ом в обработчике сохранения
    }
  };

  const handleDeleteBubble = async (idx) => {
    const nextMsgs = baseMessages.filter((_, i) => i !== idx);
    try {
      await onSaveChatMessages(activeFileId, targetFolder, nextMsgs);
    } catch {
      // Ошибка уже отображена toast'ом
    }
  };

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
                    <div className="loader-dot" />
                    <div className="loader-dot" />
                    <div className="loader-dot" />
                  </div>
                </div>
              );
            }

            const isEditing = editingIdx === idx;
            const canRegen = m.role === 'model' && idx > 0 && baseMessages[idx - 1]?.role === 'user';

            return (
              <div
                key={bubbleKey}
                className={`chat-bubble ${m.role === 'user' ? 'chat-bubble-user' : 'chat-bubble-stheno'} ${isEditing ? 'is-editing' : ''}`}
              >
                {!isChatBusy && !isEditing && activeFileId !== 'new' && (
                  <div className="chat-bubble-actions">
                    <button
                      type="button"
                      className="bubble-tool-btn"
                      title={t('ctx.edit')}
                      onClick={() => { setEditingIdx(idx); setEditingText(m.text); }}
                    >
                      <SthenoIcon name="edit" />
                    </button>
                    {canRegen && (
                      <button
                        type="button"
                        className="bubble-tool-btn"
                        title={t('ctx.regenerate')}
                        onClick={() => onRegenerateMessage(activeFileId, targetFolder, baseMessages, idx)}
                      >
                        <SthenoIcon name="regen" />
                      </button>
                    )}
                    <button
                      type="button"
                      className="bubble-tool-btn"
                      title={t('ctx.copy')}
                      onClick={() => handleCopyBubble(idx, m.text)}
                    >
                      <SthenoIcon name={copiedIdx === idx ? 'check' : 'copy'} />
                    </button>
                    <button
                      type="button"
                      className="bubble-tool-btn btn-trash"
                      title={t('ctx.delete')}
                      onClick={() => handleDeleteBubble(idx)}
                    >
                      <SthenoIcon name="trash" />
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
                      <button
                        type="button"
                        className="stheno-btn stheno-btn-secondary"
                        style={{ height: 30, padding: '0 10px', fontSize: '0.82rem' }}
                        onClick={() => setEditingIdx(null)}
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        className="stheno-btn stheno-btn-primary"
                        style={{ height: 30, padding: '0 10px', fontSize: '0.82rem' }}
                        onClick={() => handleSaveEdit(idx)}
                      >
                        {t('common.save')}
                      </button>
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
};

export default ChatThread;