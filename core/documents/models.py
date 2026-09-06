# core/documents/models.py
from dataclasses import dataclass, field
from typing import List, Optional, Any

@dataclass
class VersionItem:
    n: int
    saved: str

@dataclass
class DocumentMeta:
    kind: str  # "chapter" or "lore"
    created: str
    versions: List[VersionItem] = field(default_factory=list)
    current_version: int = 0
    # Specific to Chapter
    number: Optional[int] = None
    title: Optional[str] = None
    # Specific to Lore
    id: Optional[str] = None
    category: Optional[str] = None
    aliases: List[str] = field(default_factory=list)

@dataclass
class DraftStack:
    drafts: List[str] = field(default_factory=list)
    pointer: int = -1  # Pointer to level A draft. -1 means viewing level B (saved)

    def push(self, text: str):
        self.drafts.append(text)
        self.pointer = len(self.drafts) - 1

    def current(self) -> Optional[str]:
        if 0 <= self.pointer < len(self.drafts):
            return self.drafts[self.pointer]
        return None

    def up(self) -> bool:
        if self.pointer < len(self.drafts) - 1:
            self.pointer += 1
            return True
        return False

    def down(self) -> bool:
        if self.pointer > 0:
            self.pointer -= 1
            return True
        return False

    def clear(self):
        self.drafts.clear()
        self.pointer = -1