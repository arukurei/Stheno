/** !!! ВИДАЛИ ЙОГО ПОТІМ - ЦЕ ТИМЧАСОВИЙ ПАСРЕР-ЗВЯЗОК !!! */
(() => {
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
    return val.replace(/^["']|["']$/g, '');
  };

  // Путь к манифесту (в Лабе №5 заменяется на REST API endpoint '/api/config')
  const CONFIG_ENDPOINT = '../prompts/prompts.yaml';

  const DEFAULT_FALLBACK_UI = {
    accent_color: 'var(--accent-1, #8a5cf5)',
    accent_bg: 'var(--accent-1-soft, rgba(138, 92, 245, 0.18))'
  };

  /**
   * Точка входа: загружает и нормализует конфигурацию приложения
   */
  window.loadAppConfig = async () => {
    window.STHENO_CONFIG = window.STHENO_CONFIG || {};

    try {
      const response = await fetch(CONFIG_ENDPOINT);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const text = await response.text();
      const parsed = parseYamlText(text);

      // Сливаем спарсенный конфиг в глобальный объект одной операцией
      Object.assign(window.STHENO_CONFIG, parsed);
      window.STHENO_CONFIG.default_ui = parsed.default_ui || DEFAULT_FALLBACK_UI;

      document.dispatchEvent(new CustomEvent('stheno:config-ready', { detail: window.STHENO_CONFIG }));
      return window.STHENO_CONFIG;
    } catch (err) {
      console.warn('[Stheno Config Loader] prompts.yaml недоступен (CORS/404), включен fallback:', err);
      window.STHENO_CONFIG.default_ui = DEFAULT_FALLBACK_UI;
      return window.STHENO_CONFIG;
    }
  };
})();