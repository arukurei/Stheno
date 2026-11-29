import React, { useEffect } from 'react';
import { SthenoIcon } from './SthenoIcon';

/**
 * Модальное окно подтверждения деструктивного действия (удаления).
 */
export const ConfirmModal = ({
  isOpen,
  title,
  cancelLabel,
  confirmLabel,
  onClose,
  onConfirm,
}) => {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleConfirm = async () => {
    const fn = onConfirm;
    onClose?.();
    if (fn) await fn();
  };

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      style={{ display: 'flex' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div className="modal-box">
        <h2 className="modal-title">{title}</h2>
        <div className="actions-row">
          <button type="button" className="stheno-btn stheno-btn-secondary" onClick={onClose}>
            {cancelLabel}
          </button>
          <button type="button" className="stheno-btn stheno-btn-primary btn-with-icon" onClick={handleConfirm}>
            <SthenoIcon name="trash" className="btn-icon" />
            <span className="confirm-label">{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default ConfirmModal;