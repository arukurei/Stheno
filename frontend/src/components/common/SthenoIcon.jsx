import React from 'react';

/**
 * Рендерит SVG-иконку из общего реестра window.SthenoUI.ICONS.
 * @param {{ name: string, className?: string }} props
 */
export const SthenoIcon = ({ name, className = '' }) => {
  const raw = window.SthenoUI?.ICONS?.[name] || '';
  if (!raw) return null;

  const html = className
    ? (/\bclass="/.test(raw)
      ? raw.replace(/class="([^"]*)"/, `class="$1 ${className}"`)
      : raw.replace('<svg ', `<svg class="${className}" `))
    : raw;

  return <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: html }} />;
};

export default SthenoIcon;