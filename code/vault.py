import re
import json
from pathlib import Path
from datetime import datetime
import yaml

import settings
import prompts
from errors import PathTraversalSecurityError, InvalidFrontmatterError


#region Regex & Constants
WIKILINK_RE = re.compile(r"\[\[(.*?)(?:\|.*?)?\]\]")
DRAFT_FILENAME_RE = re.compile(r"^draft_(\d+)\.md$")
FORBIDDEN_NAME_CHARS_RE = re.compile(r'[\\/*?:"<>|#^\[\]]')

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf"}

def sanitize_item_name(raw_name: str, max_len: int = 100) -> str: return FORBIDDEN_NAME_CHARS_RE.sub("", str(raw_name or "")).strip(" .")[:max_len].strip(" .")
#endregion


class VaultContext:
    def __init__(self, vault_path: Path | str) -> None:
        self.vault_path = Path(vault_path).expanduser().resolve()

        self.input_files: dict[int, Path] = {1: self.vault_path / "input_1.md",
                                             2: self.vault_path / "input_2.md",
                                             3: self.vault_path / "input_3.md"}
        self.active_model: str = "" # Локальный кэш модели для этого контекста

        self.stheno_dir = self.vault_path / "stheno"
        self.config_file = self.vault_path / "config.md"

        self.lore_dir = self.vault_path / "lore"
        self.chapters_dir = self.vault_path / "chapters"
        self.refs_dir = self.vault_path / "refs"
        self.logs_dir = self.vault_path / "logs"
        self.required_dirs = (self.lore_dir, self.chapters_dir, self.refs_dir, self.logs_dir, self.stheno_dir)

    def get_input_file(self, slot_num: int = 1) -> Path:
        return self.input_files.get(slot_num, self.input_files[1])

    def is_inside_vault(self, target_path: Path) -> bool:
        try: target_path.resolve().relative_to(self.vault_path); return True
        except (ValueError, RuntimeError): return False

def is_vault_ready(ctx: VaultContext) -> bool:
    inputs_ready = all(f.exists() for f in ctx.input_files.values())
    core_dirs = (ctx.chapters_dir, ctx.lore_dir, ctx.stheno_dir)
    return inputs_ready and ctx.config_file.exists() and all(d.exists() for d in core_dirs)


#region blue Vault State & Setup
def run_setup(ctx: VaultContext) -> list[str]:
    created = []
    ctx.vault_path.mkdir(parents=True, exist_ok=True)

    for d in ctx.required_dirs:
        was_missing = not d.exists()
        d.mkdir(parents=True, exist_ok=True)
        if was_missing: created.append(str(d.relative_to(ctx.vault_path)) + "/")

    default_schema = get_default_input_schema()
    for input_path in ctx.input_files.values():
        if not input_path.exists():
            write_with_frontmatter(input_path, default_schema, "")
            created.append(input_path.name)

    if not ctx.config_file.exists():
        sync_vault_config(ctx)
        created.append(ctx.config_file.name)

    return created


def sync_vault_config(ctx: VaultContext) -> None:
    cached_models = prompts.get_base_models()
    if ctx.config_file.exists():
        existing_meta, _ = read_frontmatter(ctx.config_file)
        if "_yaml_error" not in existing_meta and isinstance(existing_meta.get("model"), list) and existing_meta["model"]: cached_models = existing_meta["model"]

    meta = {"mode": prompts.get_available_options("mode")}
    for param_key in prompts.get_params_config():
        meta[param_key] = prompts.get_available_options(param_key)
    meta["model"] = cached_models

    body = "# Справочник настроек\nОбновляется скриптом автоматически при запуске."
    write_with_frontmatter(ctx.config_file, meta, body)
#endregion blue


# region peach Frontmatter & Serialization
def read_frontmatter(path: Path) -> tuple[dict, str]:
    try: text = path.read_text(encoding="utf-8").lstrip("\ufeff")
    except Exception: return {}, ""
    return prompts.parse_frontmatter(text)


def write_with_frontmatter(path: Path, meta: dict, body: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fm_str = yaml.safe_dump(meta, allow_unicode=True, sort_keys=False).strip()
    new_text = f"---\n{fm_str}\n---\n\n{body.strip()}\n"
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

    if pattern.search(meta_raw):
        new_meta_raw = pattern.sub(lambda match: match.group(1) + safe_value, meta_raw, count=1)
    else:
        prefix = meta_raw.rstrip("\r\n")
        new_meta_raw = f"{prefix}\n{field}: {safe_value}\n" if prefix else f"{field}: {safe_value}\n"

    # Подменяем только срез шапки, оставляя всё тело заметки побайтово нетронутым
    new_text = text[:m.start(1)] + new_meta_raw + text[m.end(1):]
    path.write_text(new_text, encoding="utf-8")


def update_config_models(ctx: VaultContext, model_names: list[str]) -> None:
    if not ctx.config_file.exists(): run_setup(ctx)

    meta, body = read_frontmatter(ctx.config_file)
    if "_yaml_error" not in meta: meta["model"] = model_names; write_with_frontmatter(ctx.config_file, meta, body)
# endregion peach


# region green Migration & Schema
def get_default_input_schema() -> dict:
    """Собирает эталонную схему input_N.md напрямую из input_schema и params в prompts.yaml."""
    reg = prompts.read_prompts_registry()
    yaml_schema = reg.get("input_schema")
    schema = dict(yaml_schema) if isinstance(yaml_schema, dict) else {}

    for param_key, cfg in prompts.get_params_config().items():
        if param_key not in schema and isinstance(cfg, dict):
            schema[param_key] = cfg.get("default", "")

    for key, val in list(schema.items()):
        if val == "auto":
            opts = prompts.get_available_options(key)
            if opts: schema[key] = opts[0]

    return schema
# endregion green


# region blue Canon Reading & Traversal Security
def _find_canon_in_dir(folder: Path) -> Path | None:
    """Возвращает канонический .md файл в указанной папке (если их несколько — последний по имени)."""
    if not folder.is_dir(): return None
    canon_files = []
    for p in sorted(folder.glob("*.md")):
        if p.name.startswith("draft_"): continue
        meta, _ = read_frontmatter(p)
        if meta.get("canon") is True: canon_files.append(p)
    return canon_files[-1] if canon_files else None


def read_canon_folder_as_text(ctx: VaultContext, folder: Path, exts=(".md",), only_canon: bool = True, exclude_path: Path | None = None) -> str:
    """Считывает файлы из папки (по умолчанию только с canon: true и без draft_*)."""
    if not folder.exists(): return ""
    resolved_exclude = exclude_path.resolve() if exclude_path else None
    chunks = []
    for p in sorted(folder.rglob("*")):
        if not p.is_file() or p.suffix not in exts or p.name == ".gitkeep": continue
        if resolved_exclude and p.resolve() == resolved_exclude: continue
        if only_canon and p.name.startswith("draft_"): continue

        meta, body = read_frontmatter(p)
        if only_canon and meta.get("canon") is not True: continue

        rel = p.relative_to(ctx.vault_path)
        chunks.append(f"--- Файл [{rel}] ---\n{body}\n")
    return "\n".join(chunks)


def resolve_file_from_ref(ctx: VaultContext, ref_str: str) -> Path | None:
    raw = str(ref_str or "").strip()
    if not raw: return None

    # 1. Если передано число N — ищем канонический файл в chapters/N/
    if raw.isdigit(): return _find_canon_in_dir(ctx.chapters_dir / raw)

    # 2. Вики-ссылка [[...]] или путь
    m = WIKILINK_RE.search(raw)
    clean = m.group(1).strip() if m else raw.strip("\"' ")
    if not clean: return None

    candidate = ctx.vault_path / clean.lstrip("/\\")
    if not ctx.is_inside_vault(candidate): raise PathTraversalSecurityError(clean)

    if candidate.is_file(): return candidate
    if candidate.with_suffix(".md").is_file(): return candidate.with_suffix(".md")

    target_name = Path(clean).name
    if not target_name.endswith(".md"): target_name += ".md"

    for p in ctx.vault_path.rglob(target_name):
        if p.is_file() and ctx.is_inside_vault(p): return p

    return None


def resolve_current_path(ctx: VaultContext, meta: dict) -> Path | None: return resolve_file_from_ref(ctx, meta.get("current"))


def gather_pinned_files(ctx: VaultContext, meta: dict) -> list[Path]:
    pinned = meta.get("pinned_files") or []
    paths = []
    for rel in pinned:
        p = resolve_file_from_ref(ctx, rel)
        if p and p.exists(): paths.append(p)
    return paths
# endregion blue


# region mauve Draft Management & Routing
def _get_next_sequence_id(paths: list[Path], pattern: re.Pattern) -> int:
    """Универсальный вычислитель следующего ID (max + 1) по регулярному выражению."""
    nums = []
    for p in paths:
        m = pattern.match(p.name)
        if m: nums.append(int(m.group(1)))
    return max(nums) + 1 if nums else 1


def _next_dated_path(target_dir: Path) -> Path:
    """Формирует имя файла по дате DD.MM.YYYY.md (при повторах — DD.MM.YYYY (1).md, (2)...)."""
    base_date = datetime.now().strftime("%d.%m.%Y")
    candidate = target_dir / f"{base_date}.md"
    idx = 1
    while candidate.exists():
        candidate = target_dir / f"{base_date} ({idx}).md"
        idx += 1
    return candidate


def resolve_next_chat_path(ctx: VaultContext, target_folder: str = "stheno") -> Path:
    """Вычисляет путь к новому файлу диалога по дате в целевой чат-папке."""
    chat_dir = (ctx.vault_path / target_folder) if target_folder else ctx.stheno_dir
    chat_dir.mkdir(parents=True, exist_ok=True)
    return _next_dated_path(chat_dir)


def get_all_drafts(ctx: VaultContext) -> list[Path]:
    drafts = [p for p in ctx.vault_path.rglob("draft_*.md") if DRAFT_FILENAME_RE.match(p.name) and ctx.is_inside_vault(p)]
    return sorted(drafts, key=lambda p: int(DRAFT_FILENAME_RE.match(p.name).group(1)))


def get_next_global_draft_num(ctx: VaultContext) -> int: return _get_next_sequence_id(get_all_drafts(ctx), DRAFT_FILENAME_RE)


def resolve_next_sequence_dir(base_dir: Path) -> Path:
    """Вычисляет следующую нумерованную папку в структуре sequence (1, 2, 3...)."""
    base_dir.mkdir(parents=True, exist_ok=True)
    valid_dirs = [d for d in base_dir.iterdir() if d.is_dir() and _find_canon_in_dir(d) is not None]
    next_num = _get_next_sequence_id(valid_dirs, re.compile(r"^(\d+)$"))
    target = base_dir / str(next_num)
    target.mkdir(parents=True, exist_ok=True)
    return target


def determine_draft_target_dir(ctx: VaultContext, structure: str, target_folder: str, new_if_empty: bool, current_path: Path | None) -> Path:
    """Определяет путь для сохранения черновика на основе абстрактной структуры хранения."""
    if current_path and current_path.exists(): return current_path.parent

    base_dir = (ctx.vault_path / target_folder) if target_folder else (ctx.vault_path / "misc")

    if structure == "sequence":
        return resolve_next_sequence_dir(base_dir) if new_if_empty else base_dir
    elif structure in ("wiki", "chat"):
        base_dir.mkdir(parents=True, exist_ok=True)
        return base_dir

    return base_dir


def get_structure_for_path(ctx: VaultContext, target_path: Path) -> str:
    try:
        rel_parts = target_path.resolve().relative_to(ctx.vault_path).parts
    except (ValueError, RuntimeError):
        return "sequence"

    if not rel_parts: return "sequence"
    root_folder = rel_parts[0]

    registry = prompts.read_prompts_registry()
    for mode_key, mode_cfg in registry.get("modes", {}).items():
        if not isinstance(mode_cfg, dict) or mode_cfg.get("parent"): continue
        tf = mode_cfg.get("target_folder") or mode_cfg.get("settings", {}).get("target_folder")
        if tf == root_folder: return mode_cfg.get("structure") or ("chat" if mode_key == "stheno" else "sequence")

    return "wiki" if root_folder == "lore" else "sequence"


def write_in_place_draft(ctx: VaultContext, target_dir: Path, text: str, mode: str) -> Path:
    """Записывает черновик с canon: false для последующей проверки и /star."""
    target_dir.mkdir(parents=True, exist_ok=True)
    draft_num = get_next_global_draft_num(ctx)
    draft_path = target_dir / f"draft_{draft_num}.md"

    meta = {
        "draft_id": draft_num,
        "mode": mode,
        "canon": False,
        "generated_at": datetime.now().isoformat(timespec="seconds")
        }
    write_with_frontmatter(draft_path, meta, text.strip())
    return draft_path


def find_draft_by_id(ctx: VaultContext, draft_id: int) -> Path | None:
    target_name = f"draft_{draft_id}.md"
    for p in ctx.vault_path.rglob(target_name):
        if p.is_file() and ctx.is_inside_vault(p): return p
    return None


def _disable_canon(path: Path) -> None:
    """Снимает флаг canon: true с файла, если он активен и frontmatter валиден."""
    meta, body = read_frontmatter(path)
    if "_yaml_error" not in meta and meta.get("canon") is True:
        meta["canon"] = False
        write_with_frontmatter(path, meta, body)


def canonize_file(ctx: VaultContext, target_path: Path, toggle: bool = True) -> Path:
    """
    Переключает флаг canon на файле (true <-> false).
    - Дефолтный черновик draft_N.md при канонизации переименовывается по правилам раздела.
    - Переименованный пользователем файл сохраняет свое имя.
    - В разделе sequence в одной папке может быть только один canon: true.
    """
    meta, body = read_frontmatter(target_path)
    if "_yaml_error" in meta: raise InvalidFrontmatterError(target_path.name, str(meta["_yaml_error"]))

    next_canon = (meta.get("canon") is not True) if toggle else True
    if not next_canon:
        meta["canon"] = False
        write_with_frontmatter(target_path, meta, body)
        return target_path

    parent = target_path.parent
    structure = get_structure_for_path(ctx, target_path)

    # В главах (sequence) гасим канон на всех остальных файлах этой папки
    if structure == "sequence":
        for old_file in parent.glob("*.md"):
            if old_file != target_path: _disable_canon(old_file)

    # Переименовываем только нетронутые системные файлы draft_N.md
    if not DRAFT_FILENAME_RE.match(target_path.name):
        meta["canon"] = True
        write_with_frontmatter(target_path, meta, body)
        return target_path

    if structure == "wiki":
        final_file = _next_dated_path(parent)
        final_meta = {"canon": True, "updated_at": datetime.now().isoformat(timespec="seconds")}
    else:
        # Структура SEQUENCE: вычисляем следующую версию строго по файлам v<число>.md
        version_nums = [int(p.stem[1:]) for p in parent.glob("v*.md") if p.stem[1:].isdigit()]
        next_v = max(version_nums) + 1 if version_nums else 1
        final_file = parent / f"v{next_v}.md"
        final_meta = {"canon": True, "created_at": datetime.now().isoformat(timespec="seconds"), "version": next_v}

    write_with_frontmatter(final_file, final_meta, body)
    target_path.unlink(missing_ok=True)
    return final_file


def save_draft_to_canon(ctx: VaultContext, draft_path: Path) -> Path: return canonize_file(ctx, draft_path, toggle=False)


def log_generation(ctx: VaultContext, log_data: dict) -> None:
    try:
        ctx.logs_dir.mkdir(parents=True, exist_ok=True)
        log_file = ctx.logs_dir / "generation_log.jsonl"
        with open(log_file, "a", encoding="utf-8") as f:
            f.write(json.dumps(log_data, ensure_ascii=False) + "\n")
    except Exception:
        pass
# endregion mauve