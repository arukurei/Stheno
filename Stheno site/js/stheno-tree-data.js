/**
 * STHENO MOCK DATA REGISTRY
 * In Labs #5-6, this payload is provided dynamically by the Python REST API
 */
window.STHENO_CONFIG = window.STHENO_CONFIG || {};

// Account disk quota
window.STHENO_CONFIG.diskQuota = { usedMB: 330, totalMB: 1024 };

// File tree and session hierarchy
window.STHENO_CONFIG.treeData = {
  chapters: [
    {
      id: "chapters-root", type: "folder", name: "ChaptersFolder", isOpen: true,
      children: [
        {
          id: "chapter-1", type: "folder", name: "Chapter 1", isOpen: true,
          children: [
            { id: "file-draft-1", type: "file", name: "Draft_1" },
            { id: "file-current", type: "file", name: "CurrentFile", isCanon: true },
            { id: "file-last-ver", type: "file", name: "LastVer" }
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
        { id: "lore-1", type: "file", name: "LoreFile", isCanon: true },
        { id: "lore-2", type: "file", name: "NoCanonLore" },
        { id: "lore-3", type: "file", name: "LoreFile" }
      ]
    }
  ],

  stheno: [
    { id: "chat-1", type: "chat", title: "03.10.2026" },
    { id: "chat-2", type: "chat", title: '"Remember this"' }
  ]
};

window.STHENO_TREE_DATA = window.STHENO_CONFIG.treeData;