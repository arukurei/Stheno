/**
 * STHENO WORKSPACE TREE DATA REGISTRY
 * Универсальный источник данных файлового проводника и чатов.
 * В будущем этот объект наполняется парсером YAML или REST API.
 */
window.STHENO_TREE_DATA = {
  // 1. РЕЖИМ CHAPTERS (Главы, версии, каноны)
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
            { id: "file-draft-1", type: "file", name: "Draft_1", isCanon: false, isActive: true },
            { id: "file-current", type: "file", name: "CurrentFile", isCanon: true, isActive: false },
            { id: "file-last-ver", type: "file", name: "LastVer", isCanon: false }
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

  // 2. РЕЖИМ LORE (Лор-файлы и папки сеттинга)
  lore: [
    {
      id: "lore-root",
      type: "folder",
      name: "LoreFolder",
      isOpen: true,
      children: [
        { id: "lore-1", type: "file", name: "LoreFile", isActive: true },
        { id: "lore-2", type: "file", name: "NoCanonLore", isActive: false },
        { id: "lore-3", type: "file", name: "LoreFile", isActive: false }
      ]
    }
  ],

  // 3. РЕЖИМ STHENO (История чат-сессий)
  stheno: [
    { id: "chat-1", type: "chat", title: "03.10.2026", isActive: false },
    { id: "chat-2", type: "chat", title: '"Remember this"', isActive: false }
  ]
};