import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { SthenoIcon } from './SthenoIcon';

/**
 * Выпадающий список параметра с порталом в document.body и автовыбором направления открытия.
 */
export const DropdownField = ({ label, items, value, onChange }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const btnRef = useRef(null);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return undefined;

    const updatePos = () => {
      if (!btnRef.current) return;
      const rect = btnRef.current.getBoundingClientRect();
      const spaceBelow = window.innerHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;

      setMenuStyle({
        position: 'fixed',
        left: rect.left,
        width: rect.width,
        top: openUp ? 'auto' : rect.bottom + 5,
        bottom: openUp ? window.innerHeight - rect.top + 5 : 'auto',
        maxHeight: Math.min(220, Math.max(80, openUp ? spaceAbove : spaceBelow)),
        display: 'block',
        zIndex: 400,
      });
    };

    updatePos();

    const onMouseDown = (e) => {
      if (btnRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      setIsOpen(false);
    };

    const onOuterScroll = (e) => {
      if (e.target === menuRef.current) return;
      setIsOpen(false);
    };

    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('scroll', onOuterScroll, true);
    window.addEventListener('resize', updatePos);

    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('scroll', onOuterScroll, true);
      window.removeEventListener('resize', updatePos);
    };
  }, [isOpen]);

  return (
    <div className="ws-field-group">
      <label className="ws-field-label">{label}</label>
      <div className={`ws-dropdown-wrapper ${isOpen ? 'is-open' : ''}`}>
        <button
          ref={btnRef}
          type="button"
          className="ws-select-pill-btn"
          onClick={() => setIsOpen((o) => !o)}
          aria-expanded={isOpen}
        >
          <span className="ws-select-value">{value}</span>
          <SthenoIcon name="chevron" className="ws-pill-chevron" />
        </button>

        {isOpen && menuStyle && createPortal(
          <div ref={menuRef} className="stheno-dropdown-menu ws-dropdown-menu" role="listbox" style={menuStyle}>
            {items.map((item) => (
              <button
                key={item}
                type="button"
                className={`stheno-dropdown-item ws-dropdown-item ${item === value ? 'is-selected' : ''}`}
                onClick={() => {
                  onChange(item);
                  setIsOpen(false);
                }}
              >
                {item}
              </button>
            ))}
          </div>,
          document.body
        )}
      </div>
    </div>
  );
};

export default DropdownField;