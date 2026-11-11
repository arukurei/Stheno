/**
 * STHENO MOCK DATA REGISTRY
 * In Labs #5-6, this payload is provided dynamically by the Python REST API
 */
window.STHENO_CONFIG = window.STHENO_CONFIG || {};

// Account disk quota
window.STHENO_CONFIG.diskQuota = { usedMB: 330, totalMB: 1024 };

// File tree and session hierarchy (готов под формат будущей отдачи REST API Лаб №5-6)
window.STHENO_CONFIG.treeData = {
  chapters: [
    {
      id: "chapters-root", type: "folder", name: "ChaptersFolder", isOpen: true,
      children: [
        {
          id: "chapter-1", type: "folder", name: "Chapter 1", isOpen: true,
          children: [
            {
              id: "file-draft-1", type: "file", name: "Draft_1",
              content: "Черновик первой сцены: тяжелый туман стелился над Медным Островом..."
            },
            {
              id: "file-current", type: "file", name: "CurrentFile", isCanon: true,
              content: "Канонический текст: Шлюз открылся со скрежетом, выпустив клубы пара в холодное утро."
            },
            {
              id: "file-last-ver", type: "file", name: "LastVer",
              content: "Архивная версия главы 1 до правок редактора."
            }
          ]
        },
        { id: "chapter-prologue", type: "folder", name: 'Chapter "Prologue"', isOpen: false, children: [] }
      ]
    }
  ],

  lore: [
    {
      id: "lore-root", type: "folder", name: "LoreFolder", isOpen: true,
      children: [
        {
          id: "lore-1", type: "file", name: "Медный Остров", isCanon: true,
          content: "Каноническая статья: Медный Остров — изолированный архипелаг автоматонов."
        },
        {
          id: "lore-2", type: "file", name: "Секретный Протокол",
          content: "Неканоничный черновик: описание аварийного протокола эвакуации."
        },
        {
          id: "lore-3", type: "file", name: "Хроники Шлюза",
          content: "Историческая справка: даты постройки внешнего шлюзового кольца."
        }
      ]
    }
  ],

  stheno: [
    {
      id: "chat-1", type: "chat", title: "03.10.2026",
      messages: [
        { id: 1, role: "user", text: "Сфено, напомни ключевые свойства Медного Острова." },
        { id: 2, role: "stheno", text: "Медный Остров — это замкнутая экосистема паровых механизмов и канонический центр сюжета." }
      ]
    },
    {
      id: "chat-2", type: "chat", title: '"Remember this"',
      messages: [
        { id: 1, role: "user", text: "Запомни: доступ к архиву открывается только при давлении 4 атм." },
        { id: 2, role: "stheno", text: "Зафиксировано в контексте: порог давления для доступа к архиву равен 4 атмосферам." }
      ]
    }
  ]
};

window.STHENO_TREE_DATA = window.STHENO_CONFIG.treeData;