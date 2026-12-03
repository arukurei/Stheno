import React from 'react';
import { useI18n } from '../../hooks/useI18n';

/**
 * Отображает счётчик токенов текущего контекста и квадратную кнопку канонизации открытого файла.
 */
export const ContextStatusWidget = ({
  tokens = 0,
  showCanonStar = false,
  isCanon = false,
  isLocked = false,
  onToggleCanon,
}) => {
  const { t } = useI18n();
  const formattedTokens = new Intl.NumberFormat('en-US').format(Math.max(0, Math.round(tokens || 0)));
  const starTitle = isLocked
    ? t('err.1005')
    : t(isCanon ? 'ctx.uncanonize' : 'ctx.canonize');

  return (
    <div className="ws-context-anchor">
      <div className="ws-context-widget">
        <span className="ws-context-tokens">{formattedTokens} tokens</span>
        {showCanonStar && (
          <button
            type="button"
            className={`ws-context-star-btn ${isCanon ? 'is-canon' : ''} ${isLocked ? 'is-locked' : ''}`}
            title={starTitle}
            aria-label={starTitle}
            aria-pressed={isCanon}
            onClick={onToggleCanon}
          >
            ★
          </button>
        )}
      </div>
    </div>
  );
};

export default ContextStatusWidget;