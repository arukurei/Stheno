# core/commands/registry.py
from dataclasses import dataclass, field
from typing import Optional, Any, Dict
from core.documents.models import DraftStack

_COMMANDS: dict = {}


def register(name: str):
    def decorator(fn):
        _COMMANDS[name] = fn
        return fn
    return decorator


class CommandNotFound(Exception):
    def __init__(self, name: str):
        super().__init__(f"Неизвестная команда или документ не найден: /{name}")


class NavigationWarning(Exception):
    """Информационное предупреждение о границе навигации."""
    pass


@dataclass
class FocusFrame:
    kind: str  # "paragraph" | "sentence" | "dialogue" | "dialogue_line"
    paragraph_index: Optional[int] = None
    sentence_index: Optional[int] = None
    dialogue_number: Optional[int] = None
    dialogue_line_index: Optional[int] = None


@dataclass
class AppContext:
    console: Any
    cfg: dict
    project_path: str
    store: Any  # DocumentStore instance
    sessions: Dict[str, Any] = field(default_factory=dict)
    current_kind: Optional[str] = None  # "chapter" or "lore"
    current_identifier: Optional[Any] = None  # int or str
    draft_stacks: Dict[str, DraftStack] = field(default_factory=dict)  # "chapter:1", "lore:marta"
    viewing_version: int = 0
    discussion: list = field(default_factory=list)
    focus_stack: list[FocusFrame] = field(default_factory=list)
    command_history: list[str] = field(default_factory=list)

    @property
    def current_doc_key(self) -> Optional[str]:
        if self.current_kind and self.current_identifier is not None:
            return f"{self.current_kind}:{self.current_identifier}"
        return None

    @property
    def draft_stack(self) -> DraftStack:
        key = self.current_doc_key
        if not key:
            return DraftStack()
        if key not in self.draft_stacks:
            self.draft_stacks[key] = DraftStack()
        return self.draft_stacks[key]

    def has_any_unsaved_drafts(self) -> bool:
        for stack in self.draft_stacks.values():
            if stack.drafts:
                return True
        return False

    def list_unsaved_drafts(self) -> list[tuple[str, str, int]]:
        results = []
        for key, stack in self.draft_stacks.items():
            if stack.drafts:
                kind, _, ident = key.partition(":")
                results.append((kind, ident, len(stack.drafts)))
        return results


def dispatch(ctx: AppContext, parsed: Any):
    handler = _COMMANDS.get(parsed.name)
    if handler is None:
        if _try_open_by_id(ctx, parsed.name):
            return
        raise CommandNotFound(parsed.name)
    return handler(ctx, parsed)


def _try_open_by_id(ctx: AppContext, target_id: str) -> bool:
    import os
    target_id = target_id.strip().lower()

    # 1. Проверяем, это номер главы?
    if target_id.isdigit():
        ch_num = int(target_id)
        path = ctx.store.get_chapter_path(ch_num)
        doc = ctx.store.find_doc_by_id("chapter", ch_num)
        if doc or os.path.exists(path):
            ctx.current_kind = "chapter"
            ctx.current_identifier = ch_num
            ctx.draft_stack.clear()
            ctx.viewing_version = doc.current_version if (doc and doc.max_version > 0) else 0
            ctx.discussion.clear()
            ctx.focus_stack = []
            ctx.sessions = {}
            ctx.console.print(f"[green]✔ Глава {ch_num} открыта.[/green]")
            return True

    # 2. Проверяем, это ID лор-файла?
    path = ctx.store.get_lore_path(target_id)
    doc = ctx.store.find_doc_by_id("lore", target_id)
    if doc or os.path.exists(path):
        ctx.current_kind = "lore"
        ctx.current_identifier = target_id
        ctx.draft_stack.clear()
        ctx.viewing_version = doc.current_version if (doc and doc.max_version > 0) else 0
        ctx.discussion.clear()
        ctx.focus_stack = []
        ctx.sessions = {}
        ctx.console.print(f"[green]✔ Лор-документ '{target_id}' открыт.[/green]")
        return True

    return False