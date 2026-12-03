/**
 * Чистые утилиты для работы с деревом файлов, режимами prompts.yaml и параметрами воркспейса.
 */

/** Строит начальную карту activeFiles по корневым режимам из конфига. */
export const buildDefaultActiveFiles = (cfg) => {
  const map = {};
  Object.values(cfg?.modes || {}).forEach((m) => {
    if (!m || m.parent || !m.target_folder) return;
    map[m.target_folder] = m.structure === 'chat' ? 'new' : null;
  });
  return map;
};

/** Рекурсивно ищет узел дерева по ID. */
export const findNodeDeep = (nodes, id) => {
  for (const n of nodes || []) {
    if (n.id === id) return n;
    if (n.children) {
      const found = findNodeDeep(n.children, id);
      if (found) return found;
    }
  }
  return null;
};

/** Сбрасывает устаревшие ссылки activeFiles, которых больше нет в treeData. */
export const sanitizeActiveFiles = (cfg, activeFiles, tree) => {
  const next = { ...(activeFiles || {}) };
  Object.values(cfg?.modes || {}).forEach((m) => {
    if (!m || m.parent || !m.target_folder) return;
    const folder = m.target_folder;
    const structure = m.structure || 'sequence';
    const curId = next[folder];
    if (!curId) return;

    const nodes = tree?.[folder] || [];
    if (structure === 'chat') {
      if (curId !== 'new' && !nodes.some((c) => c.id === curId)) next[folder] = 'new';
    } else {
      const found = findNodeDeep(nodes, curId);
      if (!found || found.type !== 'file') next[folder] = null;
    }
  });
  return next;
};

/** Иммутабельно обновляет текст файла по ID в дереве узлов. */
export const updateNodeContentDeep = (nodes, id, newContent) =>
  (nodes || []).map((n) => {
    if (n.id === id) return { ...n, content: newContent };
    if (n.children) return { ...n, children: updateNodeContentDeep(n.children, id, newContent) };
    return n;
  });

/** Собирает ID всех папок в ветке раздела. */
export const collectFolderIds = (nodes, out = []) => {
  (nodes || []).forEach((n) => {
    if (n.type === 'folder') {
      out.push(n.id);
      if (n.children) collectFolderIds(n.children, out);
    }
  });
  return out;
};

/** Возвращает список доступных опций для параметра из prompts.yaml или реестра моделей. */
export const resolveOptionsList = (cfg, key) => {
  if (!cfg) return [];
  if (key === 'model') return Array.isArray(cfg.models) ? cfg.models : [];
  if (key === 'thinking') return Array.isArray(cfg.thinking_levels) ? cfg.thinking_levels : ['default'];
  const raw = cfg.params?.[key]?.options;
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'object') return Object.keys(raw);
  return [];
};

const UTF8_ENCODER = new TextEncoder();

/**
 * Оценивает количество токенов в тексте по длине UTF-8 байт (синхронно с context_engine.py).
 * @param {string} text
 * @returns {number}
 */
export const estimateTextTokens = (text) => {
  if (!text) return 0;
  return Math.max(1, Math.ceil(UTF8_ENCODER.encode(text).length / 3.7));
};

/** Сериализует сообщения чата в JSON-строку для сохранения на диск. */
export const serializeChatMessages = (msgs) =>
  `${JSON.stringify(msgs.map(({ role, text }) => ({ role, text })), null, 2)}\n`;

/** Находит ключ корневого режима по параметру URL (:section), поддерживая как key режима, так и target_folder. */
export const resolveRootModeFromSection = (cfg, section) => {
  const modes = cfg?.modes || {};
  if (!section) return '';
  if (modes[section] && !modes[section].parent) return section;
  const byFolder = Object.entries(modes).find(
    ([, m]) => m && !m.parent && m.target_folder === section
  );
  return byFolder ? byFolder[0] : '';
};

/** Вычисляет параметры активного режима, структуру, UI-цвета и текущий открытый файл. */
export const resolveModeContext = (config, activeCtx) => {
  const modes = config?.modes || {};
  const rootMode = modes[activeCtx.rootModeKey] || {};
  const activeMode = modes[activeCtx.activeModeKey] || rootMode;

  const targetFolder = rootMode.target_folder || '';
  const structure = rootMode.structure || 'sequence';
  const newIfEmpty = Boolean(activeMode.settings?.new_if_empty ?? rootMode.settings?.new_if_empty);
  const scrollToBottom = Boolean(activeMode.settings?.scroll_to_bottom ?? rootMode.settings?.scroll_to_bottom ?? true);

  const defaultUi = config?.default_ui || { accent_color: 'var(--accent-1)', accent_bg: 'var(--accent-1-soft)' };
  const rawRootUi = rootMode.ui || {};
  const rootUi = {
    label: rawRootUi.label || activeCtx.rootModeKey,
    accent_color: rawRootUi.accent_color || defaultUi.accent_color,
    accent_bg: rawRootUi.accent_bg || defaultUi.accent_bg,
  };
  const rawUi = activeMode.ui || {};
  const ui = {
    label: rawUi.label || activeCtx.activeModeKey,
    accent_color: rawUi.accent_color || defaultUi.accent_color,
    accent_bg: rawUi.accent_bg || defaultUi.accent_bg,
  };

  const rawActive = activeCtx.activeFiles?.[targetFolder];
  const activeFileId = structure === 'chat' ? (rawActive || 'new') : (rawActive || null);

  return { rootMode, activeMode, targetFolder, structure, newIfEmpty, scrollToBottom, ui, rootUi, activeFileId };
};