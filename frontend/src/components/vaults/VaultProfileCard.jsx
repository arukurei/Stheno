import React, { useEffect, useRef } from 'react';
import { useI18n } from '../../hooks/useI18n';
import { SthenoIcon } from '../common/SthenoIcon';

/**
 * Нижняя карточка профиля: выход из аккаунта, переход в настройки и виджет квоты диска.
 */
export const VaultProfileCard = ({ diskQuota, vaults, onLogout }) => {
  const { t } = useI18n();
  const diskRef = useRef(null);

  useEffect(() => {
    diskRef.current?.setData?.(diskQuota, vaults);
  }, [diskQuota, vaults]);

  return (
    <footer className="vault-profile-card hatched-card">
      <div className="profile-left-actions">
        <button
          type="button"
          className="stheno-circle-btn stheno-circle-logout"
          onClick={onLogout}
          title={t('nav.logout')}
        >
          <SthenoIcon name="door" />
        </button>
        <a
          href="settings.html?from=vaults"
          className="stheno-circle-btn stheno-circle-settings"
          title={t('nav.settings')}
        >
          <SthenoIcon name="settings" />
        </a>
      </div>

      <stheno-disk id="vault-disk-status" ref={diskRef}></stheno-disk>
    </footer>
  );
};

export default VaultProfileCard;