import React from 'react';
import { useI18n } from '../../hooks/useI18n';
import { DotsButton } from '../common/DotsButton';

/**
 * Список истории диалогов в боковой панели режима Chat.
 */
export const ChatHistoryList = ({ chats, activeFileId, activeGenerations, onSelect, onContextMenu }) => {
  const { t } = useI18n();

  return (
    <ul className="ws-chat-history-list" aria-label={t('stheno.history_aria')}>
      {(chats || []).map((chat) => {
        const isGenerating = Boolean(activeGenerations[`file:${chat.id}`]);
        return (
          <li key={chat.id}>
            <div
              className={`ws-chat-item-btn ${activeFileId === chat.id ? 'is-active' : ''}`}
              onClick={() => onSelect(chat.id)}
              onContextMenu={(e) => onContextMenu(e, chat.id, 'chat', chat.title)}
            >
              <span
                className={`ws-tree-generating-dot ${isGenerating ? '' : 'is-hidden'}`}
                title={isGenerating ? t('status.generating') : undefined}
              />
              <span className="ws-chat-title">{chat.title}</span>
              <DotsButton ariaLabel={t('nav.tools')} onClick={(e) => onContextMenu(e, chat.id, 'chat', chat.title)} />
            </div>
          </li>
        );
      })}
    </ul>
  );
};

export default ChatHistoryList;