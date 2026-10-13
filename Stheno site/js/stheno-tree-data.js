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

  // 2. ДОСТУПНЫЕ ПАРАМЕТРЫ ДЛЯ СЕЛЕКТОРОВ ПРАВОЙ ПАНЕЛИ
  generationOptions: {
    languages: ["English", "Українська", "Deutsch", "Français", "Español", "Polski"],
    styles: ["default", "academic", "creative", "journalistic", "minimal", "poetic"],
    tones: ["default", "neutral", "dramatic", "satirical", "dark", "lighthearted"],
    views: ["default", "first-person", "third-person", "omniscient", "second-person"]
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