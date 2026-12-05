const CALLOUT_HEADER_RE = /^\[!([a-zA-Z0-9_-]+)(?:\|([^\]]*))?\]([+-])?(?:\s+(.*))?$/;

const ICONS = {
  pencil:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>',
  info:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
  tip:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/></svg>',
  check:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  warning:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  danger:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
};

const PALETTES = {
  blue: {
    colorKey: 'blue',
    accentVar: 'var(--callout-blue-accent)',
    bgVar: 'var(--callout-blue-bg)',
  },
  green: {
    colorKey: 'green',
    accentVar: 'var(--callout-green-accent)',
    bgVar: 'var(--callout-green-bg)',
  },
  orange: {
    colorKey: 'orange',
    accentVar: 'var(--callout-orange-accent)',
    bgVar: 'var(--callout-orange-bg)',
  },
  red: {
    colorKey: 'red',
    accentVar: 'var(--callout-red-accent)',
    bgVar: 'var(--callout-red-bg)',
  },
  purple: {
    colorKey: 'purple',
    accentVar: 'var(--callout-purple-accent)',
    bgVar: 'var(--callout-purple-bg)',
  },
};

const TYPE_MAP = {
  NOTE: { palette: 'blue', icon: 'pencil' },
  INFO: { palette: 'blue', icon: 'info' },
  ABSTRACT: { palette: 'blue', icon: 'info' },
  SUMMARY: { palette: 'blue', icon: 'info' },
  TODO: { palette: 'blue', icon: 'check' },
  TIP: { palette: 'green', icon: 'tip' },
  HINT: { palette: 'green', icon: 'tip' },
  IMPORTANT: { palette: 'green', icon: 'tip' },
  SUCCESS: { palette: 'green', icon: 'check' },
  CHECK: { palette: 'green', icon: 'check' },
  DONE: { palette: 'green', icon: 'check' },
  WARNING: { palette: 'orange', icon: 'warning' },
  CAUTION: { palette: 'orange', icon: 'warning' },
  ATTENTION: { palette: 'orange', icon: 'warning' },
  QUESTION: { palette: 'orange', icon: 'info' },
  DANGER: { palette: 'red', icon: 'danger' },
  ERROR: { palette: 'red', icon: 'danger' },
  FAIL: { palette: 'red', icon: 'danger' },
  FAILURE: { palette: 'red', icon: 'danger' },
  BUG: { palette: 'red', icon: 'danger' },
  // Спецблоки Stheno пока наследуют базовый синий вид NOTE (как в Obsidian)
  DRAFT: { palette: 'blue', icon: 'pencil' },
  DIALOG: { palette: 'purple', icon: 'pencil' },
  FOCUS: { palette: 'blue', icon: 'pencil' },
};

/**
 * Разбирает шапку коллаута из текста строки (уже очищенной от ведущих префиксов `>`).
 * @param {string} lineText
 * @returns {{ type: string, metadata: string, fold: string, title: string } | null}
 */
export const parseCalloutHeader = (lineText) => {
  const m = CALLOUT_HEADER_RE.exec((lineText || '').trimStart());
  if (!m) return null;
  const type = m[1].toUpperCase();
  const metadata = (m[2] || '').trim();
  const fold = m[3] || '';
  const title = (m[4] || '').trim();
  return { type, metadata, fold, title };
};

/**
 * Формирует отображаемый заголовок коллаута, если явный заголовок не задан.
 * @param {string} rawType
 * @returns {string}
 */
export const formatDefaultCalloutTitle = (rawType) => {
  const clean = String(rawType || 'Note').trim();
  return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
};

/**
 * Возвращает визуальную конфигурацию коллаута по его типу (неизвестные типы -> синий NOTE).
 * @param {string} rawType
 * @returns {{ type: string, colorKey: string, accentVar: string, bgVar: string, iconSvg: string }}
 */
export const getCalloutConfig = (rawType) => {
  const type = String(rawType || 'NOTE').trim().toUpperCase();
  const entry = TYPE_MAP[type] || { palette: 'blue', icon: 'pencil' };
  const palette = PALETTES[entry.palette] || PALETTES.blue;
  return {
    type,
    ...palette,
    iconSvg: ICONS[entry.icon] || ICONS.pencil,
  };
};