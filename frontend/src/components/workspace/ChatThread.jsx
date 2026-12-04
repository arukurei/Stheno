import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../hooks/useI18n';
import { useScrollFade } from '../../hooks/useScrollFade';
import { SthenoIcon } from '../common/SthenoIcon';
import { ContextMenu } from '../common/ContextMenu';
import { ChatMarkdown } from './ChatMarkdown';

const resizeEditArea = (el) => {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 4}px`;
};

/**
 * Поток сообщений чата с поддержкой редактирования, перегенерации (★) и меню действий (⋮).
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

  const [editingIdx, setEditingIdx] = useState(null);
  const [editingText, setEditingText] = useState('');
  const [bubbleMenu, setBubbleMenu] = useState({ visible: false, x: 0, y: 0, idx: null, text: '' });

  useScrollFade([activeFileId, chatMessages.length], chatScrollRef);

  useEffect(() => {
    setEditingIdx(null);
    setEditingText('');
    setBubbleMenu((prev) => (prev.visible ? { ...prev, visible: false } : prev));
  }, [activeFileId]);

  useEffect(() => {
    if (isChatBusy) {
      setBubbleMenu((prev) => (prev.visible ? { ...prev, visible: false } : prev));
    }
  }, [isChatBusy]);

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

  let lastUserIdx = -1;
  let lastModelIdx = -1;
  baseMessages.forEach((msg, i) => {
    if (msg.role === 'user') lastUserIdx = i;
    else if (msg.role === 'model') lastModelIdx = i;
  });

  const menuItems = [
    {
      key: 'copy',
      icon: 'copy',
      label: t('ctx.copy'),
      onClick: () => navigator.clipboard?.writeText(bubbleMenu.text || ''),
    },
    {
      key: 'delete',
      icon: 'trash',
      label: t('ctx.delete'),
      danger: true,
      onClick: () => handleDeleteBubble(bubbleMenu.idx),
    },
  ];

  return (
    <div className="ws-editor-viewport has-file-open">
      <div className="ws-active-document-view">
        <div
          className="ws-chat-thread-card scroll-fade"
          ref={chatScrollRef}
          onScroll={() => {
            if (bubbleMenu.visible) setBubbleMenu((prev) => ({ ...prev, visible: false }));
          }}
        >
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
            const isMenuOpen = bubbleMenu.visible && bubbleMenu.idx === idx;
            const promptIdx = m.role === 'user'
              ? (idx === lastUserIdx ? idx : -1)
              : (idx === lastModelIdx && idx > 0 && baseMessages[idx - 1]?.role === 'user' ? idx - 1 : -1);
            const canRegen = promptIdx >= 0;

            return (
              <div
                key={bubbleKey}
                className={`chat-bubble ${m.role === 'user' ? 'chat-bubble-user' : 'chat-bubble-stheno'} ${isEditing ? 'is-editing' : ''} ${isMenuOpen ? 'is-menu-open' : ''}`}
              >
                {!isChatBusy && !isEditing && activeFileId !== 'new' && (
                  <div className="chat-bubble-actions">
                    <button
                      type="button"
                      className="bubble-tool-btn"
                      title={t('ctx.edit')}
                      onClick={() => {
                        setBubbleMenu((prev) => (prev.visible ? { ...prev, visible: false } : prev));
                        setEditingIdx(idx);
                        setEditingText(m.text);
                      }}
                    >
                      <SthenoIcon name="edit" />
                    </button>
                    {canRegen && (
                      <button
                        type="button"
                        className="bubble-tool-btn"
                        title={t('ctx.regenerate')}
                        onClick={() => onRegenerateMessage(activeFileId, targetFolder, baseMessages, promptIdx)}
                      >
                        <span className="bubble-star-icon">★</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="bubble-tool-btn"
                      title={t('nav.tools')}
                      aria-label={t('nav.tools')}
                      onClick={(e) => {
                        e.stopPropagation();
                        const pos = window.SthenoUI?.computeContextMenuPos(e, 160, 95) || { x: e.clientX, y: e.clientY };
                        setBubbleMenu({ visible: true, x: pos.x, y: pos.y, idx, text: m.text });
                      }}
                    >
                      <SthenoIcon name="dots" />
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
                ) : <ChatMarkdown text={m.text} />}
              </div>
            );
          })}
        </div>
      </div>
      {createPortal(
        <ContextMenu
          visible={bubbleMenu.visible}
          x={bubbleMenu.x}
          y={bubbleMenu.y}
          items={menuItems}
          onClose={() => setBubbleMenu((prev) => (prev.visible ? { ...prev, visible: false } : prev))}
        />,
        document.body
      )}
    </div>
  );
};

export default ChatThread;