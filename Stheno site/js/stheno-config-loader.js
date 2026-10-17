/**
 * STHENO CONFIG LOADER (Schema Engine)
 * Загружает и нормализует конфигурацию из YAML-манифеста в объект window.STHENO_CONFIG.
 * Предоставляет фасад для прозрачного переключения на REST API (/api/config) в будущем.
 */
(() => {
  /**
   * Легковесный надежный парсер YAML под структуру манифеста prompts.yaml.
   * Обрабатывает вложенные словари, списки и скалярные типы без внешних библиотек.
   */
  const parseYamlText = (yamlText) => {
    const lines = yamlText.split(/\r?\n/);
    const root = {};
    const stack = [{ indent: -1, obj: root, key: null, parent: null }];

    for (let rawLine of lines) {
      // Игнорируем комментарии и пустые строки
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;

      const indent = rawLine.search(/\S/);
      const isListItem = trimmed.startsWith('-');

      // Возврат по стеку отступов
      while (stack.length > 1 && indent <= stack[stack.length - 1].indent) {
        stack.pop();
      }
      const currentContext = stack[stack.length - 1];

      if (isListItem) {
        const itemContent = trimmed.slice(1).trim();

        // Если текущий контекст был создан как пустой словарь, но под ним пошел список —
        // заменяем ссылку в родительском объекте на настоящий массив Array
        if (!Array.isArray(currentContext.obj)) {
          const arr = [];
          if (currentContext.parent && currentContext.key !== null) {
            currentContext.parent[currentContext.key] = arr;
          }
          currentContext.obj = arr;
        }

        if (itemContent === '') {
          const newObj = {};
          currentContext.obj.push(newObj);
          stack.push({ indent, obj: newObj, key: currentContext.obj.length - 1, parent: currentContext.obj });
        } else {
          currentContext.obj.push(parseScalar(itemContent));
        }
      } else {
        const colonIdx = trimmed.indexOf(':');
        if (colonIdx === -1) continue;

        const key = trimmed.slice(0, colonIdx).trim();
        const valueRaw = trimmed.slice(colonIdx + 1).trim();

        if (valueRaw === '') {
          // Сохраняем ссылку на родителя и ключ, чтобы при встрече списка корректно заменить {} на []
          const newObj = {};
          currentContext.obj[key] = newObj;
          stack.push({ indent, obj: newObj, key: key, parent: currentContext.obj });
        } else {
          currentContext.obj[key] = parseScalar(valueRaw);
        }
      }
    }
    return root;
  };

  const parseScalar = (val) => {
    if (val === 'true') return true;
    if (val === 'false') return false;
    if (val === 'null' || val === '~') return null;
    if (!isNaN(val) && val !== '') return Number(val);
    // Снятие внешних кавычек
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      return val.slice(1, -1);
    }
    return val;
  };

  /**
   * Точка входа: загружает манифест и наполняет window.STHENO_CONFIG
   */
  // Явная константа пути к манифесту (относительно HTML-страницы)
  const CONFIG_FILE_PATH = '../prompts/prompts.yaml';

  // Дефолтный кодовый фолбек оформления (Catppuccin Mauve)
  const SYSTEM_FALLBACK_UI = {
    accent_color: 'var(--accent-1, #8a5cf5)',
    accent_bg: 'var(--accent-1-soft, rgba(138, 92, 245, 0.18))'
  };

  window.loadAppConfig = async () => {
    try {
      // В будущем при запуске сервера: fetch('/api/config')
      const response = await fetch(CONFIG_FILE_PATH);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      const parsed = parseYamlText(text);

      window.STHENO_CONFIG = window.STHENO_CONFIG || {};

      // Подтягиваем дефолтный UI из YAML либо используем системный фолбек
      window.STHENO_CONFIG.default_ui = parsed.default_ui || SYSTEM_FALLBACK_UI;

      // Сливаем статический конфиг манифеста
      window.STHENO_CONFIG.modes = parsed.modes || {};
      window.STHENO_CONFIG.models = parsed.models || [];
      window.STHENO_CONFIG.styles = parsed.styles || {};
      window.STHENO_CONFIG.languages = parsed.languages || {};
      window.STHENO_CONFIG.tones = parsed.tones || [];
      window.STHENO_CONFIG.views = parsed.views || [];
      window.STHENO_CONFIG.input_schema = parsed.input_schema || {};

      document.dispatchEvent(new CustomEvent('stheno:config-ready', { detail: window.STHENO_CONFIG }));
      return window.STHENO_CONFIG;
    } catch (err) {
      console.warn('[Stheno Config Loader] Не удалось загрузить prompts.yaml, используем fallback:', err);
      return window.STHENO_CONFIG;
    }
  };
})();