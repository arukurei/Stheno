import React, { useEffect, useRef } from 'react';
import { useI18n } from '../../hooks/useI18n';

/**
 * Карточка действий над волтами: создание нового волта, импорт локальной папки и футер выбора языка.
 */
export const VaultActionsCard = ({ onCreateClick, onImportFiles }) => {
  const { t } = useI18n();
  const fileInputRef = useRef(null);
  const footerRef = useRef(null);

  // Проставляем нестандартные атрибуты выбора папки через DOM-свойства без предупреждений React
  useEffect(() => {
    const input = fileInputRef.current;
    if (!input) return;
    input.webkitdirectory = true;
    input.directory = true;
  }, []);

  // Custom element <stheno-footer> монтируется после DOMContentLoaded, поэтому синхронизируем help-подсказку вручную
  useEffect(() => {
    const helpBtn = footerRef.current?.querySelector('.footer-help-btn');
    if (!helpBtn) return;
    const label = t('common.help');
    helpBtn.setAttribute('title', label);
    helpBtn.setAttribute('aria-label', label);
  }, [t]);

  const handleOpenClick = () => {
    const input = fileInputRef.current;
    if (!input) return;
    input.value = '';
    input.click();
  };

  const handleFileChange = (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length) onImportFiles(files);
  };

  return (
    <div className="vault-actions-card">
      <div className="obsidian-row">
        <div className="obsidian-text-group">
          <span className="obsidian-title">{t('vaults.create_title')}</span>
          <span className="obsidian-desc">{t('vaults.create_desc')}</span>
        </div>
        <button type="button" className="obsidian-btn btn-create-pink" onClick={onCreateClick}>
          {t('vaults.create_btn')}
        </button>
      </div>

      <hr className="stheno-divider" />

      <div className="obsidian-row">
        <div className="obsidian-text-group">
          <span className="obsidian-title">{t('vaults.open_title')}</span>
          <span className="obsidian-desc">{t('vaults.open_desc')}</span>
        </div>
        <button type="button" className="obsidian-btn btn-open-grey" onClick={handleOpenClick}>
          {t('vaults.open_btn')}
        </button>
        <input ref={fileInputRef} type="file" id="vault-import-input" multiple hidden onChange={handleFileChange} />
      </div>

      <hr className="stheno-divider" />

      <stheno-footer ref={footerRef}></stheno-footer>
    </div>
  );
};

export default VaultActionsCard;