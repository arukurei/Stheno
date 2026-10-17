/** !!! СДЕЛАТЬ С ВОРКСПЕЙСОМ !!! */
window.STHENO_CONFIG = window.STHENO_CONFIG || {};

// Динамическое состояние аккаунта и квота (в будущем приходит из БД / профиля пользователя)
window.STHENO_CONFIG.diskQuota = { usedMB: 330, totalMB: 1024 };

// 3. ФАЙЛОВЫЕ ДЕРЕВЬЯ И СЕССИИ (При старте все файлы без активного фокуса)
window.STHENO_CONFIG.treeData = {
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
};

// Для обратной совместимости, пока старый код ссылается на STHENO_TREE_DATA
window.STHENO_TREE_DATA = window.STHENO_CONFIG.treeData;