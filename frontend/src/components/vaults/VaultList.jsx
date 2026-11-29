import React from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../../hooks/useI18n';
import { useScrollFade } from '../../hooks/useScrollFade';
import { DotsButton } from '../common/DotsButton';

/**
 * Карточка прокручиваемого списка волтов пользователя.
 */
export const VaultList = ({ vaults, onOpenContextMenu }) => {
  const { t } = useI18n();
  const listRef = useScrollFade([vaults]);

  return (
    <div className="vault-list-card hatched-card">
      <ul className="vault-list-scroll scroll-fade" id="vault-list" ref={listRef}>
        {!vaults.length ? (
          <li style={{ color: 'var(--text-muted)', textAlign: 'center', margin: 'auto', fontWeight: 600 }}>
            {t('vaults.empty')}
          </li>
        ) : (
          vaults.map((v) => (
            <li key={v.name} className="vault-item">
              <Link className="vault-link" to={`/workspace/${encodeURIComponent(v.name)}`}>
                {v.name}
              </Link>
              <DotsButton
                className="vault-dots-btn"
                ariaLabel="Vault options"
                onClick={(e) => onOpenContextMenu(e, v.name)}
              />
            </li>
          ))
        )}
      </ul>
    </div>
  );
};

export default VaultList;