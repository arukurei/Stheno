import re
import json
import threading
from typing import Any
from pathlib import Path
from datetime import datetime
import yaml

import prompts
from errors import PathTraversalSecurityError, InvalidFrontmatterError


#region green Regex & Constants
SYSTEM_LOGS_FOLDER =      "logs"
RESERVED_REFS_FOLDER =    "refs"
DRAFT_FILENAME_RE =       re.compile(r"^draft_(\d+)\.md$")
FORBIDDEN_NAME_CHARS_RE = re.compile(r'[\\/*?:"<>|#^\[\]]')

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf"}

def sanitize_item_name(raw_name: str, max_len: int = 100) -> str: return FORBIDDEN_NAME_CHARS_RE.sub("", str(raw_name or "")).strip(" .")[:max_len].strip(" .")


def is_hidden_or_system_parts(rel_parts: tuple[str, ...]) -> bool:
    """Возвращает True для системной папки logs/ и любых скрытых файлов/папок (с ведущей точкой)."""
    return not rel_parts or rel_parts[0] == SYSTEM_LOGS_FOLDER or any(part.startswith(".") for part in rel_parts)


def is_markdown_file(path: Path) -> bool:
    """Проверяет, что путь — видимый .md-файл (без ведущей точки)."""
    return path.is_file() and path.suffix.lower() == ".md" and not path.name.startswith(".")


def resolve_inside_dir(base_dir: Path, rel_path: Any, *, allow_base: bool = False) -> Path:
    """Единая проверка границ: резолвит относительный путь внутри base_dir и запрещает выход наружу."""
    base = base_dir.resolve()
    clean_rel = str(rel_path or "").strip().lstrip("/\\")
    if not clean_rel:
        if allow_base: return base
        raise PathTraversalSecurityError(str(rel_path or ""))

    candidate = (base / clean_rel).resolve()
    try:
        candidate.relative_to(base)
    except (ValueError, RuntimeError) as exc:
        raise PathTraversalSecurityError(clean_rel) from exc

    if not allow_base and candidate == base:
        raise PathTraversalSecurityError(clean_rel)
    return candidate
#endregion green


class VaultContext:
    def __init__(self, vault_path: Path | str) -> None:
        self.vault_path = Path(vault_path).expanduser().resolve()
        self.refs_dir = self.vault_path / RESERVED_REFS_FOLDER
        self.logs_dir = self.vault_path / SYSTEM_LOGS_FOLDER

    def is_inside_vault(self, target_path: Path) -> bool:
        try: target_path.resolve().relative_to(self.vault_path); return True
        except (ValueError, RuntimeError): return False

    def resolve_subpath(self, rel_path: Any, *, allow_root: bool = False) -> Path:
        """Безопасно резолвит относительный путь внутри волта."""
        return resolve_inside_dir(self.vault_path, rel_path, allow_base=allow_root)


def _get_vault_dirs(ctx: VaultContext, *, include_logs: bool = False) -> list[Path]:
    """Собирает обязательные папки волта: разделы из prompts.yaml + refs (+ logs при создании)."""
    dirs = [ctx.vault_path / folder for folder in prompts.get_section_folders()]
    if ctx.refs_dir not in dirs: dirs.append(ctx.refs_dir)
    if include_logs and ctx.logs_dir not in dirs: dirs.append(ctx.logs_dir)
    return dirs


def is_vault_ready(ctx: VaultContext) -> bool:
    return all(d.exists() for d in _get_vault_dirs(ctx))


def run_setup(ctx: VaultContext) -> list[str]:
    created = []
    ctx.vault_path.mkdir(parents=True, exist_ok=True)

    for d in _get_vault_dirs(ctx, include_logs=True):
        was_missing = not d.exists()
        d.mkdir(parents=True, exist_ok=True)
        if was_missing: created.append(str(d.relative_to(ctx.vault_path)) + "/")

    return created


# region peach Frontmatter & Serialization
def read_frontmatter(path: Path) -> tuple[dict, str]:
    try: text = path.read_text(encoding="utf-8").lstrip("\ufeff")
    except Exception: return {}, ""
    return prompts.parse_frontmatter(text)


def write_with_frontmatter(path: Path, meta: dict, body: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fm_str = yaml.safe_dump(meta, allow_unicode=True, sort_keys=False).strip()
    clean_body = body.strip()
    new_text = f"---\n{fm_str}\n---\n\n{clean_body}\n" if clean_body else f"---\n{fm_str}\n---\n"
    path.write_text(new_text, encoding="utf-8")


def update_yaml_field(path: Path, field: str, value) -> None:
    text = path.read_text(encoding="utf-8").lstrip("\ufeff")
    safe_value = json.dumps(value, ensure_ascii=False)
    m = prompts.FRONTMATTER_RE.match(text)

    if not m:  # Если шапки frontmatter ещё нет - создаём её сверху
        body_part = f"\n{text.lstrip()}" if text.strip() else ""
        path.write_text(f"---\n{field}: {safe_value}\n---\n{body_part}", encoding="utf-8")
        return

    meta_raw = m.group(1)
    pattern = re.compile(rf"^([ \t]*{re.escape(field)}[ \t]*:[ \t]*).*$", re.MULTILINE)

    if match := pattern.search(meta_raw):
        after_colon = meta_raw[match.end(1):match.end()].strip()
        if not after_colon or after_colon.startswith(("#", "|", ">", "[", "{")):
            meta, body = prompts.parse_frontmatter(text)
            if "_yaml_error" not in meta:
                meta[field] = value
                write_with_frontmatter(path, meta, body)
                return
        new_meta_raw = pattern.sub(lambda mm: mm.group(1) + safe_value, meta_raw, count=1)
    else:
        prefix = meta_raw.rstrip("\r\n")
        new_meta_raw = f"{prefix}\n{field}: {safe_value}\n" if prefix else f"{field}: {safe_value}\n"

    # Подменяем только срез шапки, оставляя всё тело заметки побайтово нетронутым
    new_text = text[:m.start(1)] + new_meta_raw + text[m.end(1):]
    path.write_text(new_text, encoding="utf-8")
# endregion peach


# region blue Reading
def is_canon(meta: dict) -> bool:
    val = meta.get("canon")
    if isinstance(val, list): val = val[0] if val else None
    return val is True or (isinstance(val, str) and val.strip().lower() == "true")


def natural_key(path: Path, base: Path):
    rel_str = path.relative_to(base).as_posix()
    return [(0, int(part)) if part.isdigit() else (1, part.lower()) for part in re.split(r"(\d+)", rel_str)]


def is_visible_file(ctx: VaultContext, path: Path) -> bool:
    if not path.is_file() or not ctx.is_inside_vault(path): return False
    return not is_hidden_or_system_parts(path.relative_to(ctx.vault_path).parts)


def _find_canon_in_dir(folder: Path) -> Path | None:
    """Возвращает канонический .md-файл в указанной папке (если их несколько — последний по имени)."""
    if not folder.is_dir(): return None
    candidates = [p for p in folder.iterdir() if is_markdown_file(p)]
    for p in sorted(candidates, key=lambda p: natural_key(p, folder), reverse=True):
        meta, _ = read_frontmatter(p)
        if is_canon(meta): return p
    return None


def read_folder_canon(ctx: VaultContext, folder: Path, exts=(".md",), exclude_path: Path | None = None) -> str:
    """Считывает канонические файлы (canon: true) из папки и всех её подпапок в XML-тегах <file>."""
    if not folder.exists(): return ""
    resolved_exclude = exclude_path.resolve() if exclude_path else None
    exts_lower = {e.lower() for e in exts}

    chunks = []
    for p in sorted(folder.rglob("*"), key=lambda p: natural_key(p, folder)):
        if not is_visible_file(ctx, p) or p.suffix.lower() not in exts_lower: continue
        if resolved_exclude and p.resolve() == resolved_exclude: continue

        meta, body = read_frontmatter(p)
        if not is_canon(meta): continue

        rel = p.relative_to(ctx.vault_path).as_posix()
        chunks.append(f'<file path="{rel}">\n{body}\n</file>')
    return "\n\n".join(chunks)


def resolve_file_from_ref(ctx: VaultContext, ref_str: Any) -> Path | None:
    """Преобразует строковый относительный путь к файлу внутри волта в Path или None."""
    raw = prompts.fm_str(ref_str)
    if not raw: return None

    candidate = ctx.resolve_subpath(raw)
    return candidate if candidate.is_file() else None


def gather_pinned_files(ctx: VaultContext, meta: dict) -> list[Path]:
    paths = []
    for rel in prompts.fm_list(meta.get("pinned_files")):
        p = resolve_file_from_ref(ctx, rel)
        if p and p not in paths: paths.append(p)
    return paths
# endregion blue


# region mauve Draft Management & Routing
def _next_dated_path(target_dir: Path) -> Path:
    """Формирует имя файла по дате DD.MM.YYYY.md (при повторах — DD.MM.YYYY (1).md, (2)...)."""
    base_date = datetime.now().strftime("%d.%m.%Y")
    candidate = target_dir / f"{base_date}.md"
    idx = 1
    while candidate.exists():
        candidate = target_dir / f"{base_date} ({idx}).md"
        idx += 1
    return candidate


def resolve_next_chat_path(ctx: VaultContext, target_folder: str) -> Path:
    chat_dir = ctx.resolve_subpath(target_folder)
    chat_dir.mkdir(parents=True, exist_ok=True)
    with _get_draft_lock(ctx.vault_path):
        chat_file = _next_dated_path(chat_dir)
        chat_file.write_text("[]\n", encoding="utf-8")
        return chat_file


def get_all_drafts(ctx: VaultContext) -> list[Path]:
    drafts = [p for p in ctx.vault_path.rglob("draft_*.md") if DRAFT_FILENAME_RE.match(p.name) and is_visible_file(ctx, p)]
    return sorted(drafts, key=lambda p: int(DRAFT_FILENAME_RE.match(p.name).group(1)))


def resolve_next_sequence_dir(base_dir: Path) -> Path:
    """Вычисляет следующую нумерованную папку в структуре sequence (1, 2, 3...)."""
    base_dir.mkdir(parents=True, exist_ok=True)
    valid_dirs = [d for d in base_dir.iterdir() if d.is_dir() and d.name.isascii() and d.name.isdigit() and _find_canon_in_dir(d) is not None]
    next_num = max((int(d.name) for d in valid_dirs), default=0) + 1
    target = base_dir / str(next_num)
    target.mkdir(parents=True, exist_ok=True)
    return target


def determine_draft_target_dir(ctx: VaultContext, structure: str, target_folder: str, new_if_empty: bool, current_path: Path | None) -> Path:
    """Определяет путь для сохранения черновика на основе абстрактной структуры хранения."""
    if current_path and current_path.exists(): return current_path.parent

    base_dir = (ctx.vault_path / target_folder) if target_folder else (ctx.vault_path / "misc")
    if structure == "sequence" and new_if_empty: return resolve_next_sequence_dir(base_dir)

    base_dir.mkdir(parents=True, exist_ok=True)
    return base_dir


def get_structure_for_path(ctx: VaultContext, target_path: Path) -> str:
    try: rel_parts = target_path.resolve().relative_to(ctx.vault_path).parts
    except (ValueError, RuntimeError): return "sequence"

    if not rel_parts: return "sequence"
    root_folder = rel_parts[0]

    for mode_cfg in prompts.get_root_modes().values():
        tf = mode_cfg.get("target_folder")
        if tf == root_folder: return mode_cfg.get("structure") or "sequence"

    return "sequence"


_DRAFT_LOCKS_GUARD = threading.Lock()
_DRAFT_VAULT_LOCKS: dict[Path, threading.Lock] = {}


def _get_draft_lock(vault_path: Path) -> threading.Lock:
    with _DRAFT_LOCKS_GUARD: return _DRAFT_VAULT_LOCKS.setdefault(vault_path, threading.Lock())


def write_in_place_draft(ctx: VaultContext, target_dir: Path, text: str, mode: str) -> Path:
    """Записывает черновик с canon: false для последующей проверки и /star."""
    target_dir.mkdir(parents=True, exist_ok=True)
    # Сериализуем выбор номера и создание файла, чтобы параллельные ветки (chapters + lore) не получили один draft_N
    with _get_draft_lock(ctx.vault_path):
        draft_num = max((int(DRAFT_FILENAME_RE.match(p.name).group(1)) for p in get_all_drafts(ctx)), default=0) + 1
        draft_path = target_dir / f"draft_{draft_num}.md"

        meta = {"draft_id": draft_num, "mode": mode, "canon": False, "generated_at": datetime.now().isoformat(timespec="seconds")}
        write_with_frontmatter(draft_path, meta, text.strip())
    return draft_path


def _disable_canon(path: Path) -> None:
    """Снимает флаг canon: true с файла, если он активен и frontmatter валиден."""
    meta, _ = read_frontmatter(path)
    if "_yaml_error" not in meta and is_canon(meta): update_yaml_field(path, "canon", False)


def canonize_file(ctx: VaultContext, target_path: Path, toggle: bool = True) -> Path:
    """
    Переключает флаг canon на файле (true <-> false).
    - Дефолтный черновик draft_N.md при канонизации переименовывается по правилам раздела.
    - Переименованный пользователем файл сохраняет свое имя.
    - В разделе sequence в одной папке может быть только один canon: true.
    """
    meta, body = read_frontmatter(target_path)
    if "_yaml_error" in meta: raise InvalidFrontmatterError(target_path.name, str(meta["_yaml_error"]))

    next_canon = (not is_canon(meta)) if toggle else True
    if not next_canon:
        update_yaml_field(target_path, "canon", False)
        return target_path

    parent = target_path.parent
    structure = get_structure_for_path(ctx, target_path)
    md_files = [p for p in parent.iterdir() if p.is_file() and p.suffix.lower() == ".md"]

    # В главах (sequence) гасим канон на всех остальных файлах этой папки
    if structure == "sequence":
        for old_file in md_files:
            if old_file != target_path: _disable_canon(old_file)

    # Переименовываем только нетронутые системные файлы draft_N.md
    if not DRAFT_FILENAME_RE.match(target_path.name):
        update_yaml_field(target_path, "canon", True)
        return target_path

    if structure == "wiki":
        final_file = _next_dated_path(parent)
        final_meta = {"canon": True, "updated_at": datetime.now().isoformat(timespec="seconds")}
    else:
        # Структура SEQUENCE: вычисляем следующую версию строго по файлам v<число>.md
        version_nums = [
            int(p.stem[1:]) for p in md_files
            if p.stem.startswith("v") and p.stem[1:].isascii() and p.stem[1:].isdigit()
            ]
        next_v = max(version_nums) + 1 if version_nums else 1
        final_file = parent / f"v{next_v}.md"
        final_meta = {"canon": True, "created_at": datetime.now().isoformat(timespec="seconds"), "version": next_v}

    write_with_frontmatter(final_file, final_meta, body)
    target_path.unlink(missing_ok=True)
    return final_file


def log_generation(ctx: VaultContext, log_data: dict) -> None:
    try:
        ctx.logs_dir.mkdir(parents=True, exist_ok=True)
        log_file = ctx.logs_dir / "generation_log.jsonl"
        with open(log_file, "a", encoding="utf-8") as f:
            f.write(json.dumps(log_data, ensure_ascii=False) + "\n")
    except Exception: pass
# endregion mauve