import re
import json
import uuid
import shutil
import threading
from typing import Any
from pathlib import Path
from datetime import datetime
import yaml

import prompts
from errors import (
    PathTraversalSecurityError,
    InvalidFrontmatterError,
    ItemNotFoundError,
    NameCollisionError,
    ValidationError,
)


#region green Regex & Constants
SYSTEM_LOGS_FOLDER =      "logs"
RESERVED_REFS_FOLDER =    "refs"
SEQUENCE_CONFIG_FILE =    "sequence.json"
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

    for mode_cfg in prompts.get_root_modes().values():
        if mode_cfg.get("structure") == "sequence" and mode_cfg.get("target_folder"):
            seq_dir = ctx.vault_path / mode_cfg["target_folder"]
            cfg_file = seq_dir / SEQUENCE_CONFIG_FILE
            if not cfg_file.exists(): write_sequence_config(seq_dir, {})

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
    pattern = re.compile(rf"^({re.escape(field)}[ \t]*:[ \t]*).*$", re.MULTILINE)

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
    """Считывает канонические файлы (canon: true) в XML-тегах <file> (для sequence — только из числовых глав)."""
    if not folder.exists(): return ""
    resolved_exclude = exclude_path.resolve() if exclude_path else None
    exts_lower = {e.lower() for e in exts}

    if get_structure_for_path(ctx, folder) == "sequence":
        chapter_dirs: list[tuple[int, Path]] = []
        for entry in folder.iterdir():
            if not entry.is_dir() or entry.name.startswith("."): continue
            num = parse_sequence_dir_name(entry.name)
            if num is not None: chapter_dirs.append((num, entry))
        chapter_dirs.sort(key=lambda pair: (pair[0], pair[1].name))

        candidates: list[Path] = []
        for _, ch_dir in chapter_dirs:
            direct_files = [
                p for p in ch_dir.iterdir()
                if is_visible_file(ctx, p) and p.suffix.lower() in exts_lower
                ]
            candidates.extend(sorted(direct_files, key=lambda p: natural_key(p, ch_dir)))
    else:
        candidates = [
            p for p in sorted(folder.rglob("*"), key=lambda p: natural_key(p, folder))
            if is_visible_file(ctx, p) and p.suffix.lower() in exts_lower
            ]

    chunks = []
    for p in candidates:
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
_DRAFT_VAULT_LOCKS: dict[Path, threading.RLock] = {}


def _get_draft_lock(vault_path: Path) -> threading.RLock:
    with _DRAFT_LOCKS_GUARD: return _DRAFT_VAULT_LOCKS.setdefault(vault_path, threading.RLock())


def create_sequence_chapter_dir(ctx: VaultContext, base_dir: Path) -> Path:
    """Атомарно создаёт следующую главу-папку N+1 внутри sequence-раздела."""
    with _get_draft_lock(ctx.vault_path):
        nums = [
            num for d in base_dir.iterdir()
            if d.is_dir() and (num := parse_sequence_dir_name(d.name)) is not None
            ]
        next_num = max(nums, default=0) + 1
        target_dir = base_dir / str(next_num)
        target_dir.mkdir(parents=True, exist_ok=True)
        return target_dir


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
    structure = get_structure_for_path(ctx, target_path)
    if structure == "chat": raise ValidationError("Файлы чата нельзя добавлять в канон.", code=1013)

    meta, body = read_frontmatter(target_path)
    if "_yaml_error" in meta: raise InvalidFrontmatterError(target_path.name, str(meta["_yaml_error"]))

    next_canon = (not is_canon(meta)) if toggle else True
    if not next_canon:
        update_yaml_field(target_path, "canon", False)
        return target_path

    parent = target_path.parent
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


# region blue Sequence Order & Labels (sequence.json)
def parse_sequence_dir_name(raw_name: str) -> int | None:
    """Парсит имя папки как положительный индекс главы ('1', '01', ' 1 ')."""
    cleaned = str(raw_name or "").strip()
    if not cleaned or not cleaned.isascii() or not cleaned.isdigit(): return None
    val = int(cleaned)
    return val if val >= 1 else None


def read_sequence_config(section_dir: Path) -> dict[int, str]:
    """Читает {индекс: бирка} из sequence.json, отбрасывая битые и пустые записи."""
    cfg_path = section_dir / SEQUENCE_CONFIG_FILE
    if not cfg_path.is_file(): return {}
    try: raw = json.loads(cfg_path.read_text(encoding="utf-8"))
    except Exception: return {}
    if not isinstance(raw, dict): return {}

    out: dict[int, str] = {}
    for k, v in raw.items():
        idx = parse_sequence_dir_name(str(k))
        label = sanitize_item_name(str(v or ""))
        if idx is None or not label: continue
        # При дублировании ключей (например '01' и '1') приоритет у канонического ключа без ведущих нулей
        if idx not in out or str(k).strip() == str(idx): out[idx] = label
    return out


def write_sequence_config(section_dir: Path, labels: dict[int, str]) -> None:
    """Записывает отсортированный по числовому индексу словарь бирок в sequence.json."""
    section_dir.mkdir(parents=True, exist_ok=True)
    payload = {str(idx): labels[idx] for idx in sorted(labels) if labels[idx]}
    (section_dir / SEQUENCE_CONFIG_FILE).write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _list_sequence_chapter_dirs(section_dir: Path) -> list[tuple[int, Path]]:
    """Возвращает отсортированный список числовых папок-глав в корне sequence-раздела."""
    if not section_dir.is_dir(): return []
    items: list[tuple[int, Path]] = []
    for entry in section_dir.iterdir():
        if not entry.is_dir() or entry.name.startswith("."): continue
        num = parse_sequence_dir_name(entry.name)
        if num is not None: items.append((num, entry))
    items.sort(key=lambda pair: (pair[0], pair[1].name))
    return items


def _unique_dest_path(dst_dir: Path, name: str) -> Path:
    """Подбирает свободное имя файла/папки внутри dst_dir при слиянии дубликатов ('01' + '1')."""
    candidate = dst_dir / name
    if not candidate.exists(): return candidate
    p = Path(name)
    idx = 1
    while True:
        alt = dst_dir / f"{p.stem} ({idx}){p.suffix}"
        if not alt.exists(): return alt
        idx += 1


def _merge_dir_contents(src_dir: Path, dst_dir: Path) -> None:
    """Вливает содержимое src_dir в dst_dir, сохраняя единственность canon: true и избегая коллизий."""
    dst_has_canon = _find_canon_in_dir(dst_dir) is not None
    for item in list(src_dir.iterdir()):
        if item.is_file() and is_markdown_file(item):
            meta, _ = read_frontmatter(item)
            if is_canon(meta):
                if dst_has_canon: _disable_canon(item)
                else:             dst_has_canon = True

        target = dst_dir / item.name
        if item.is_dir() and target.is_dir():
            _merge_dir_contents(item, target)
            continue

        dest = _unique_dest_path(dst_dir, item.name)
        shutil.move(str(item), str(dest))

    shutil.rmtree(src_dir, ignore_errors=True)


def _apply_index_mapping(ctx: VaultContext, section_dir: Path, mapping: list[tuple[Path, int]]) -> dict[str, str]:
    """Двухфазно переименовывает папки на диске к целевым индексам и возвращает карту old_rel -> new_rel."""
    to_move = [(src, new_idx) for src, new_idx in mapping if src.name != str(new_idx)]
    if not to_move: return {}

    reindexed_map: dict[str, str] = {}
    staged: list[tuple[Path, Path, int]] = []
    for src, new_idx in to_move:
        tmp_dir = section_dir / f"__stheno_reidx_{uuid.uuid4().hex}"
        src.rename(tmp_dir)
        staged.append((src, tmp_dir, new_idx))

    for old_src, tmp_dir, new_idx in staged:
        final_dir = section_dir / str(new_idx)
        tmp_dir.rename(final_dir)
        old_rel = old_src.relative_to(ctx.vault_path).as_posix()
        new_rel = final_dir.relative_to(ctx.vault_path).as_posix()
        reindexed_map[old_rel] = new_rel

    return reindexed_map


def sync_sequence_section(ctx: VaultContext, section_dir: Path) -> dict[str, str]:
    """
    Синхронизирует и нормализует sequence-раздел (используется при импорте):
    - объединяет папки с одинаковым числом ('01', ' 1 ', '1');
    - устраняет дыры в индексации и стандартизирует имена к '1'..'N';
    - переносит бирки в sequence.json, удаляя пустые/несуществующие ключи и дубли;
    - нечисловые папки оставляет на диске нетронутыми.
    """
    with _get_draft_lock(ctx.vault_path):
        section_dir.mkdir(parents=True, exist_ok=True)
        raw_labels = read_sequence_config(section_dir)
        raw_dirs = _list_sequence_chapter_dirs(section_dir)

        grouped: dict[int, list[Path]] = {}
        for num, d in raw_dirs: grouped.setdefault(num, []).append(d)

        merged_list: list[tuple[int, Path]] = []
        for num in sorted(grouped):
            candidates = grouped[num]
            # Предпочитаем точную папку без ведущих нулей/пробелов в роли базовой
            candidates.sort(key=lambda d: (0 if d.name == str(num) else 1, d.name))
            primary = candidates[0]
            for dup_dir in candidates[1:]: _merge_dir_contents(dup_dir, primary)
            merged_list.append((num, primary))

        mapping = [(d, pos + 1) for pos, (_, d) in enumerate(merged_list)]
        reindexed_map = _apply_index_mapping(ctx, section_dir, mapping)

        total_count = len(merged_list)
        used_labels: set[str] = set()
        next_labels: dict[int, str] = {}
        for pos, (old_num, _) in enumerate(merged_list):
            new_idx = pos + 1
            label = raw_labels.get(old_num, "")
            if not label: continue
            # Не допускаем коллизии с индексами 1..N и дубликаты бирок
            if label.isascii() and label.isdigit() and 1 <= int(label) <= total_count: continue
            if label.lower() in used_labels: continue
            used_labels.add(label.lower())
            next_labels[new_idx] = label

        write_sequence_config(section_dir, next_labels)
        return reindexed_map


def rename_sequence_chapter(ctx: VaultContext, chapter_dir: Path, raw_name: str) -> None:
    """Задаёт или сбрасывает (при пустой строке) пользовательскую бирку главы в sequence.json."""
    with _get_draft_lock(ctx.vault_path):
        if not chapter_dir.is_dir(): raise ItemNotFoundError(chapter_dir.name)
        cur_idx = parse_sequence_dir_name(chapter_dir.name)
        if cur_idx is None: raise ItemNotFoundError(chapter_dir.name)

        section_dir = chapter_dir.parent
        chapters = _list_sequence_chapter_dirs(section_dir)
        existing_indices = {num for num, _ in chapters}
        labels = {k: v for k, v in read_sequence_config(section_dir).items() if k in existing_indices}

        clean_name = sanitize_item_name(raw_name)
        if not clean_name or clean_name == str(cur_idx):
            labels.pop(cur_idx, None)
            write_sequence_config(section_dir, labels)
            return

        # Запрещаем брать чужой индекс существующей главы (чтобы сброс бирки не порождал дубль)
        if clean_name.isascii() and clean_name.isdigit() and int(clean_name) in existing_indices: raise NameCollisionError(clean_name, clean_name)

        clean_lower = clean_name.lower()
        for other_idx in existing_indices:
            if other_idx == cur_idx: continue
            other_display = labels.get(other_idx) or str(other_idx)
            if other_display.lower() == clean_lower: raise NameCollisionError(clean_name, other_display)

        labels[cur_idx] = clean_name
        write_sequence_config(section_dir, labels)


def move_sequence_chapter(ctx: VaultContext, chapter_dir: Path, target_index: int) -> tuple[Path, dict[str, str]]:
    """Перемещает главу-папку на целевой индекс 1..N с пересчётом индексов на диске и в sequence.json."""
    with _get_draft_lock(ctx.vault_path):
        if not chapter_dir.is_dir(): raise ItemNotFoundError(chapter_dir.name)
        old_idx = parse_sequence_dir_name(chapter_dir.name)
        if old_idx is None: raise ItemNotFoundError(chapter_dir.name)

        section_dir = chapter_dir.parent
        chapters = _list_sequence_chapter_dirs(section_dir)
        if not chapters: raise ItemNotFoundError(chapter_dir.name)
        if not isinstance(target_index, int) or target_index < 1 or target_index > len(chapters): raise ValidationError("Некорректная позиция главы.", code=1011)

        src_pos = next((i for i, (num, d) in enumerate(chapters) if d == chapter_dir), None)
        if src_pos is None: raise ItemNotFoundError(chapter_dir.name)
        target_pos = target_index - 1
        if src_pos == target_pos: return chapter_dir, {}

        labels = read_sequence_config(section_dir)
        moved_item = chapters.pop(src_pos)
        chapters.insert(target_pos, moved_item)

        mapping = [(d, pos + 1) for pos, (_, d) in enumerate(chapters)]
        reindexed_map = _apply_index_mapping(ctx, section_dir, mapping)

        new_labels: dict[int, str] = {}
        for pos, (prev_num, _) in enumerate(chapters):
            if prev_num in labels: new_labels[pos + 1] = labels[prev_num]
        write_sequence_config(section_dir, new_labels)

        return section_dir / str(target_index), reindexed_map


def delete_sequence_chapter(ctx: VaultContext, chapter_dir: Path) -> dict[str, str]:
    """Удаляет главу-папку, сдвигает последующие индексы без дыр и обновляет sequence.json."""
    with _get_draft_lock(ctx.vault_path):
        if not chapter_dir.is_dir(): raise ItemNotFoundError(chapter_dir.name)
        section_dir = chapter_dir.parent
        labels = read_sequence_config(section_dir)

        shutil.rmtree(chapter_dir)
        remaining = _list_sequence_chapter_dirs(section_dir)
        mapping = [(d, pos + 1) for pos, (_, d) in enumerate(remaining)]
        reindexed_map = _apply_index_mapping(ctx, section_dir, mapping)

        new_labels: dict[int, str] = {}
        for pos, (prev_num, _) in enumerate(remaining):
            if prev_num in labels: new_labels[pos + 1] = labels[prev_num]
        write_sequence_config(section_dir, new_labels)
        return reindexed_map
# endregion blue

# endregion mauve