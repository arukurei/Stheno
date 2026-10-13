/**
 * STHENO DATA & CONFIG REGISTRY
 * Централизованный источник данных приложения.
 * Управляет дисковой квотой, опциями генерации и файловым деревом.
 * В Лабе №4 этот объект будет наполняться ответом с сервера через fetch('/api/config').
 */
window.STHENO_CONFIG = {
  // 1. КВОТА ДИСКА АККАУНТА (Меняй цифры здесь — интерфейс обновится сам)
  diskQuota: {
    usedMB: 330,
    totalMB: 1024 // 1024 MB = 1 GB
  },

  // РЕЖИМЫ И ПРАВИЛА БЛОКИРОВКИ (Из YAML-манифеста modes)
  // lock_type: "file"   -> ввод ждет открытый файл
  // lock_type: "folder" / "chat" -> ввод активен всегда, создаёт сущность в папке/чате
  modes: {
    chapters: {
      yamlKey: "new",
      settings: {
        new_if_empty: true,
        target_folder: "chapters",
        lock_type: "file"
      }
    },
    lore: {
      yamlKey: "lore",
      settings: {
        new_if_empty: true,
        target_folder: "lore",
        lock_type: "folder"
      }
    },
    stheno: {
      yamlKey: "stheno",
      settings: {
        new_if_empty: true,
        target_folder: "stheno",
        lock_type: "chat"
      }
    }
  },

  // 2. РЕЕСТР ОПЦИЙ И СЛОВАРЕЙ (Синхронизировано с YAML-конфигом)
  models: [
    "gemini-1.5-flash",
    "gemini-1.5-pro",
    "gemini-2.0-flash-exp"
  ],

  languages: {
    ru: "ru.md",
    en: "en.md"
  },

  styles: {
    default: "default.md",
    academic: "academic.md",
    creative: "creative.md"
  },

  tones: ["default", "neutral", "dramatic", "satirical", "dark"],
  views: ["default", "first-person", "third-person", "omniscient"],

  // СХЕМА АКТИВНЫХ ВХОДНЫХ ПАРАМЕТРОВ (input_schema из YAML)
  // Управляющий список: если поле есть здесь — селектор появится в UI.
  // Если убрать поле отсюда — селектор исчезнет из интерфейса автоматически.
  input_schema: {
    model: "gemini-1.5-flash",
    lang: "en",
    style: "default",
    tone: "default",
    view: "default"
  },

  // 3. ФАЙЛОВЫЕ ДЕРЕВЬЯ И СЕССИИ (При старте все файлы без активного фокуса)
  treeData: {
    chapters: [
      {
        id: "chapters-root",
        type: "folder",
        name: "ChaptersFolder",
        isOpen: true,
        children: [
          {
            id: "chapter-1",
            type: "folder",
            name: "Chapter 1",
            isOpen: true,
            children: [
              { id: "file-draft-1", type: "file", name: "Draft_1", isCanon: false, isActive: false },
              { id: "file-current", type: "file", name: "CurrentFile", isCanon: true, isActive: false },
              { id: "file-last-ver", type: "file", name: "LastVer", isCanon: false, isActive: false }
            ]
          },
          {
            id: "chapter-prologue",
            type: "folder",
            name: 'Chapter "Prologue"',
            isOpen: false,
            children: []
          }
        ]
      }
    ],

    lore: [
      {
        id: "lore-root",
        type: "folder",
        name: "LoreFolder",
        isOpen: true,
        children: [
          { id: "lore-1", type: "file", name: "LoreFile", isActive: false },
          { id: "lore-2", type: "file", name: "NoCanonLore", isActive: false },
          { id: "lore-3", type: "file", name: "LoreFile", isActive: false }
        ]
      }
    ],

    stheno: [
      { id: "chat-1", type: "chat", title: "03.10.2026", isActive: false },
      { id: "chat-2", type: "chat", title: '"Remember this"', isActive: false }
    ]
  }
};

// Для обратной совместимости, пока старый код ссылается на STHENO_TREE_DATA
window.STHENO_TREE_DATA = window.STHENO_CONFIG.treeData;

/**
 * РЕЕСТР СЛОВАРЕЙ ЛОКАЛИЗАЦИИ (i18n Engine)
 */
window.STHENO_I18N = {
  en: {
    // Lore Toolbar
    'lore.new_file': 'Create new lore file',
    'lore.new_folder': 'Create new folder',
    'lore.toggle_all': 'Collapse / expand',
    // Stheno Chats
    'stheno.new_chat': 'Start new chat',
    'stheno.history_title': 'History',
    'stheno.history_aria': 'Chat history',
    // Tree
    'tree.add_chapter_file': 'Create chapter file',
    // Navigation & Bottom bar
    'nav.main_menu': 'Main Menu',
    'nav.exit_vault': 'Exit vault',
    'nav.logout': 'Log out',
    'nav.settings': 'Settings',
    'nav.export': 'Export',
    // Empty states
    'empty.chapters_title': 'Create New File',
    'empty.chapters_btn': 'Create new file',
    'empty.lore_btn': 'Create manually',
    'empty.lore_text': 'Create Manually',
    // Prompt dock
    'prompt.change_mode': 'Change mode',
    'prompt.placeholder': 'Start typing a prompt...',
    // Params
    'params.apikey_placeholder': 'API key',
    'params.agenda_placeholder': 'Agenda',
    // Storage table modal
    'storage.disk_tooltip': 'View storage breakdown',
    'storage.title': 'Storage Breakdown',
    'storage.th_vault': 'Vault',
    'storage.th_files': 'Files',
    'storage.th_size': 'Size',
    'storage.th_modified': 'Modified',
    'storage.close': 'Close',
    // Account deletion
    'account.delete_hint': 'Type "delete" to confirm account deletion',
    'account.delete_placeholder': 'Type "delete"',
    'account.delete_title': 'You must type "delete" to proceed',
    'account.rule_1': 'All chapters, lore files, and chat history will be permanently wiped.',
    'account.rule_2': 'Access to all local vaults and custom configurations will be revoked.',
    'account.rule_3': 'This action is irreversible and cannot be recovered.'
  },
  ua: {
    'lore.new_file': 'Створити новий файл лору',
    'lore.new_folder': 'Створити нову папку',
    'lore.toggle_all': 'Згорнути / розгорнути',
    'stheno.new_chat': 'Почати новий чат',
    'stheno.history_title': 'Історія',
    'stheno.history_aria': 'Історія чатів',
    'tree.add_chapter_file': 'Створити новий файл глави',
    'nav.main_menu': 'Головне меню',
    'nav.exit_vault': 'Вийти з vault',
    'nav.logout': 'Вийти з профілю',
    'nav.settings': 'Налаштування',
    'nav.export': 'Експорт',
    'empty.chapters_title': 'Створіть Новий Файл',
    'empty.chapters_btn': 'Створити новий файл',
    'empty.lore_btn': 'Створити власноруч',
    'empty.lore_text': 'Створити власноруч',
    'prompt.change_mode': 'Змінити режим',
    'prompt.placeholder': 'Почніть вводити промпт...',
    'params.apikey_placeholder': 'API ключ',
    'params.agenda_placeholder': 'Agenda',
    // Storage table modal
    'storage.disk_tooltip': 'Переглянути статистику диска',
    'storage.title': 'Статистика сховищ',
    'storage.th_vault': 'Сховище',
    'storage.th_files': 'Файлів',
    'storage.th_size': 'Розмір',
    'storage.th_modified': 'Змінено',
    'storage.close': 'Закрити',
    // Account deletion
    'account.delete_hint': 'Введіть "delete" для підтвердження видалення',
    'account.delete_placeholder': 'Введіть "delete"',
    'account.delete_title': 'Необхідно ввести "delete" для продовження',
    'account.rule_1': 'Усі глави, файли лору та історія чатів будуть видалені назавжди.',
    'account.rule_2': 'Доступ до локальних сховищ та налаштувань буде анульовано.',
    'account.rule_3': 'Ця дія незворотна і не може бути скасована.'
  }
};

/**
 * Переключает язык интерфейса по переданному коду ('en', 'ua' и т.д.)
 */
window.setAppLanguage = (langCode) => {
  const dict = window.STHENO_I18N?.[langCode] || window.STHENO_I18N?.en;
  if (!dict) return;

  try {
    localStorage.setItem('stheno_lang', langCode);
  } catch (_) {}

  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    if (dict[key]) el.textContent = dict[key];
  });

  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    const key = el.getAttribute('data-i18n-title');
    if (dict[key]) el.setAttribute('title', dict[key]);
  });

  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
    const key = el.getAttribute('data-i18n-placeholder');
    if (dict[key]) el.setAttribute('placeholder', dict[key]);
  });

  document.querySelectorAll('[data-i18n-aria]').forEach(el => {
    const key = el.getAttribute('data-i18n-aria');
    if (dict[key]) el.setAttribute('aria-label', dict[key]);
  });
};

// При инициализации применяем сохраненный язык (по умолчанию 'en')
document.addEventListener('DOMContentLoaded', () => {
  const savedLang = localStorage.getItem('stheno_lang') || 'en';
  window.setAppLanguage(savedLang);
});