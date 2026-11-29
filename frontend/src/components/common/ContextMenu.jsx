import React, { useEffect, useRef } from 'react';
import { SthenoIcon } from './SthenoIcon';

/**
 * Всплывающее контекстное меню для волтов, файлов, папок и чатов.
 */
export const ContextMenu = ({ id, visible, x, y, items = [], onClose }) => {
  const menuRef = useRef(null);

  useEffect(() => {
    if (!visible) return undefined;

    const handleDocClick = (e) => {
      if (menuRef.current && menuRef.current.contains(e.target)) return;
      onClose?.();
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };

    document.addEventListener('click', handleDocClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', handleDocClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [visible, onClose]);

  return (
    <div
      ref={menuRef}
      id={id}
      className="context-menu"
      role="menu"
      style={{ display: visible ? 'flex' : 'none', left: x, top: y }}
    >
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          className={`context-item ${item.danger ? 'danger' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            onClose?.();
            item.onClick?.();
          }}
        >
          {item.icon ? (
            <SthenoIcon name={item.icon} className="ctx-icon" />
          ) : (
            item.iconText ? <span>{item.iconText}</span> : null
          )}
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
};

export default ContextMenu;