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