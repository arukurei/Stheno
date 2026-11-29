import React from 'react';

/**
 * Кнопка с тремя вертикальными точками для вызова контекстного меню элемента.
 * Останавливает pointerdown/keydown, чтобы не триггерить Drag & Drop.
 */
export const DotsButton = ({ onClick, ariaLabel, className = 'ws-item-dots-btn' }) => (
  <button
    type="button"
    className={className}
    aria-label={ariaLabel}
    onPointerDown={(e) => e.stopPropagation()}
    onKeyDown={(e) => e.stopPropagation()}
    onClick={onClick}
    dangerouslySetInnerHTML={{ __html: window.SthenoUI?.ICONS?.dots || '' }}
  />
);

export default DotsButton;