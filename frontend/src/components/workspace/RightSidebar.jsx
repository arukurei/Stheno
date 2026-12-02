import React, { useEffect, useRef } from 'react';
import { useI18n } from '../../hooks/useI18n';
import { useScrollFade } from '../../hooks/useScrollFade';
import { resolveOptionsList } from '../../utils/workspaceUtils.js';
import { DropdownField } from '../common/DropdownField';

/**
 * Правая панель параметров генерации, управляемая по sidebar_layout из prompts.yaml.
 */
export const RightSidebar = ({
  config,
  diskQuota,
  params,
  setParams,
  isApiKeyError,
  rememberKey,
  onToggleRememberKey,
  onApiKeyChange,
  onApiKeyCommit,
}) => {
  const { t } = useI18n();
  const layout = config.sidebar_layout || { top: [], params: [], footer: [] };
  const paramsRef = useScrollFade([config, params.model]);
  const diskRef = useRef(null);

  useEffect(() => {
    diskRef.current?.setData?.(diskQuota, null);
  }, [diskQuota, config]);

  const updateParam = (key, val) => setParams((prev) => {
    const next = { ...prev, [key]: val };
    if (key === 'model' && Array.isArray(config.thinking_models) && !config.thinking_models.includes(val)) {
      next.thinking = 'default';
    }
    return next;
  });

  const getFieldLabel = (key) => {
    const i18nKey = `param.${key}`;
    const translated = t(i18nKey);
    return translated !== i18nKey ? translated : (key.charAt(0).toUpperCase() + key.slice(1));
  };

  const renderField = (key) => {
    if (key === 'model') {
      const models = resolveOptionsList(config, 'model');
      return (
        <DropdownField
          key={key}
          label={getFieldLabel('model')}
          items={models}
          value={params.model || '—'}
          onChange={(val) => updateParam('model', val)}
        />
      );
    }

    if (key === 'thinking') {
      const levels = resolveOptionsList(config, 'thinking');
      if (levels.length <= 1) return null;
      const supportsThinking = !Array.isArray(config.thinking_models) || config.thinking_models.includes(params.model);
      if (!supportsThinking) return null;
      return (
        <DropdownField
          key={key}
          label={getFieldLabel('thinking')}
          items={levels}
          value={params.thinking || levels[0]}
          onChange={(val) => updateParam('thinking', val)}
        />
      );
    }

    if (key === 'temperature') {
      const tempVal = Number.isFinite(Number(params.temperature))
        ? Number(params.temperature)
        : (config.default_temperature ?? 1.0);
      const displayVal = Number.isInteger(tempVal) ? tempVal.toFixed(0) : tempVal.toFixed(1);
      return (
        <div key={key} className="ws-field-group">
          <label className="ws-field-label" htmlFor="ws-temp-slider">{getFieldLabel('temperature')}</label>
          <div className="ws-slider-row">
            <input
              id="ws-temp-slider"
              type="range"
              className="ws-range-slider"
              min="0"
              max="2"
              step="0.1"
              value={tempVal}
              onChange={(e) => updateParam('temperature', parseFloat(e.target.value))}
            />
            <span className="ws-slider-badge">{displayVal}</span>
          </div>
        </div>
      );
    }

    if (key === 'api_key') {
      return (
        <div key={key} className="ws-apikey-row">
          <input
            type="password"
            id="ws-apikey-input"
            className={`stheno-input ws-apikey-input ${isApiKeyError ? 'stheno-input-danger' : ''}`}
            placeholder={t('params.apikey_placeholder')}
            data-lpignore="true"
            value={params.apiKey}
            onChange={(e) => onApiKeyChange(e.target.value)}
            onBlur={(e) => onApiKeyCommit(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') onApiKeyCommit(e.currentTarget.value); }}
          />
          <label className="ws-remember-key" title={t('params.remember_key')}>
            <input
              type="checkbox"
              checked={rememberKey}
              aria-label={t('params.remember_key')}
              onChange={(e) => onToggleRememberKey(e.target.checked)}
            />
          </label>
        </div>
      );
    }

    if (key === 'agenda') {
      return (
        <input
          key={key}
          type="text"
          id="ws-agenda-input"
          className="stheno-input ws-agenda-input"
          placeholder={t('params.agenda_placeholder')}
          value={params.agenda}
          onChange={(e) => updateParam('agenda', e.target.value)}
        />
      );
    }

    if (key === 'disk_quota') {
      return <stheno-disk key={key} id="workspace-disk-status" ref={diskRef}></stheno-disk>;
    }

    const items = resolveOptionsList(config, key);
    if (items.length > 0) {
      return (
        <DropdownField
          key={key}
          label={getFieldLabel(key)}
          items={items}
          value={params[key] || items[0]}
          onChange={(val) => updateParam(key, val)}
        />
      );
    }
    return null;
  };

  return (
    <aside className="ws-col-right" aria-label={t('nav.tools')}>
      <section className="ws-model-card hatched-card">{layout.top.map(renderField)}</section>
      <section className="ws-params-card hatched-card">
        <div ref={paramsRef} className="ws-params-group scroll-fade">{layout.params.map(renderField)}</div>
        <div className="ws-params-footer">
          {layout.footer.filter((k) => k === 'agenda').map(renderField)}
          <hr className="stheno-divider" />
          {layout.footer.filter((k) => k === 'disk_quota').map(renderField)}
        </div>
      </section>
    </aside>
  );
};

export default RightSidebar;