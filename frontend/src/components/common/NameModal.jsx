import React, { useState, useEffect, useRef } from 'react';

/**
 * Модальное окно ввода имени (создание волта/папки или переименование).
 * Остаётся открытым, если onSubmit вернул false.
 */
export const NameModal = ({
  isOpen,
  title,
  placeholder,
  initialValue = '',
  allowEmpty = false,
  cancelLabel,
  saveLabel,
  onClose,
  onSubmit,
}) => {
  const [value, setValue] = useState(initialValue);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    setValue(initialValue);
    setIsSubmitting(false);

    const rafId = requestAnimationFrame(() => {
      inputRef.current?.focus();
    });

    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, initialValue, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = value.trim();
    if ((!trimmed && !allowEmpty) || isSubmitting || !onSubmit) return;

    setIsSubmitting(true);
    try {
      const ok = await onSubmit(trimmed);
      if (ok !== false) onClose?.();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      style={{ display: 'flex' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <form className="modal-box" onSubmit={handleSubmit}>
        <h2 className="modal-title">{title}</h2>
        <input
          ref={inputRef}
          type="text"
          className="stheno-input"
          placeholder={placeholder}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          required={!allowEmpty}
        />
        <div className="actions-row">
          <button type="button" className="stheno-btn stheno-btn-secondary" onClick={onClose}>
            {cancelLabel}
          </button>
          <button type="submit" className="stheno-btn stheno-btn-primary" disabled={isSubmitting}>
            {saveLabel}
          </button>
        </div>
      </form>
    </div>
  );
};

export default NameModal;