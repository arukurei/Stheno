import re
import json
from pathlib import Path
from datetime import datetime
import yaml

import prompts
from errors import PathTraversalSecurityError, InvalidFrontmatterError


#region green Regex & Constants
WIKILINK_RE =             re.compile(r"\[\[(.*?)(?:\|.*?)?\]\]")
DRAFT_FILENAME_RE =       re.compile(r"^draft_(\d+)\.md$")
FORBIDDEN_NAME_CHARS_RE = re.compile(r'[\\/*?:"<>|#^\[\]]')

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf"}
KNOWN_REF_EXTS = IMAGE_EXTS | {".md", ".txt"}

def sanitize_item_name(raw_name: str, max_len: int = 100) -> str: return FORBIDDEN_NAME_CHARS_RE.sub("", str(raw_name or "")).strip(" .")[:max_len].strip(" .")
#endregion green


class VaultContext:
    def __init__(self, vault_path: Path | str) -> None:
        self.vault_path = Path(vault_path).expanduser().resolve()

        self.input_files: dict[int, Path] = {1: self.vault_path / "input_1.md",
                                             2: self.vault_path / "input_2.md",
                                             3: self.vault_path / "input_3.md"}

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

def is_vault_ready(ctx: VaultContext, require_cli_files: bool = True) -> bool:
    core_dirs = (ctx.chapters_dir, ctx.lore_dir, ctx.stheno_dir, ctx.refs_dir)
    if not all(d.exists() for d in core_dirs): return False
    if not require_cli_files: return True
    inputs_ready = all(f.exists() for f in ctx.input_files.values())
    return inputs_ready and ctx.config_file.exists()


#region blue Vault State & Setup
def run_setup(ctx: VaultContext, include_cli_files: bool = True) -> list[str]:
    created = []
    ctx.vault_path.mkdir(parents=True, exist_ok=True)

    for d in ctx.required_dirs:
        was_missing = not d.exists()
        d.mkdir(parents=True, exist_ok=True)
        if was_missing: created.append(str(d.relative_to(ctx.vault_path)) + "/")

    if include_cli_files:
        default_schema = get_default_input_schema()
        for input_path in ctx.input_files.values():
            if not input_path.exists():
                write_with_frontmatter(input_path, default_schema, "")
                created.append(input_path.name)

        sync_input_files(ctx)

        if not ctx.config_file.exists():
            sync_vault_config(ctx)
            created.append(ctx.config_file.name)

    return created

def get_default_input_schema() -> dict:
    """Собирает input_N.md напрямую из input_schema и params в prompts.yaml."""
    reg = prompts.read_prompts_registry()
    yaml_schema = reg.get("input_schema")
    schema = dict(yaml_schema) if isinstance(yaml_schema, dict) else {}

    for param_key, cfg in prompts.get_params_config().items():
        if param_key not in schema and isinstance(cfg, dict): schema[param_key] = cfg.get("default", "")

    for key, val in list(schema.items()):
        if val == "auto":
            opts = prompts.get_available_options(key)
            if opts: schema[key] = opts[0]

    return schema

def sync_input_files(ctx: VaultContext) -> list[str]:
    """
    Синхронизирует набор полей в input_1..3.md со схемой:
    добавляет новые поля с дефолтными значениями, удаляет удаленные из схемы и сохраняет значения пользователя.
    """
    default_schema = get_default_input_schema()
    allowed_keys = list(default_schema.keys())
    allowed_set = set(allowed_keys)
    optional_keys = {"api_key"}  # сохраняем, если пользователь явно задал свой ключ в конкретном слоте
    updated = []

    for slot_path in ctx.input_files.values():
        if not slot_path.exists(): continue
        meta, body = read_frontmatter(slot_path)
        if "_yaml_error" in meta: continue

        new_meta = {}
        changed = False

        # 1. Проверяем наличие удаленных из схемы полей
        for k in meta:
            if k not in allowed_set and k not in optional_keys: changed = True

        # 2. Переносим разрешенные поля в порядке схемы, отсутствующие — инициализируем дефолтом
        for k, default_val in default_schema.items():
            if k in meta:
                new_meta[k] = meta[k]
            else:
                new_meta[k] = default_val
                changed = True

        # Сохраняем опциональный api_key, если он был задан
        if "api_key" in meta and "api_key" not in new_meta: new_meta["api_key"] = meta["api_key"]

        if changed or list(meta.keys()) != list(new_meta.keys()):
            write_with_frontmatter(slot_path, new_meta, body)
            updated.append(slot_path.name)

    return updated


def sync_vault_config(ctx: VaultContext) -> None:
    import gemini  # локальный импорт разрывает цикл gemini <-> vault

    meta = {"mode": prompts.get_available_options("mode")}
    for param_key in prompts.get_params_config():
        meta[param_key] = prompts.get_available_options(param_key)
    meta["thinking"] = gemini.get_thinking_levels()
    meta["model"] = prompts.get_base_models()
    write_with_frontmatter(ctx.config_file, meta, "")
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


# region blue Reading
def is_canon(meta: dict) -> bool:
    val = meta.get("canon")
    return val is True or (isinstance(val, str) and val.strip().lower() == "true")


def natural_key(path: Path, base: Path):
    rel_str = path.relative_to(base).as_posix()
    return [(0, int(part)) if part.isdigit() else (1, part.lower()) for part in re.split(r"(\d+)", rel_str)]


def is_visible_file(ctx: VaultContext, path: Path) -> bool:
    if not path.is_file() or not ctx.is_inside_vault(path): return False
    rel_parts = path.relative_to(ctx.vault_path).parts
    return bool(rel_parts) and rel_parts[0] != "logs" and not any(part.startswith(".") for part in rel_parts)


def _find_canon_in_dir(folder: Path) -> Path | None:
    """
    Возвращает канонический .md файл в указанной папке (если их несколько — последний по имени).
    current: 2 — она ищет канонический файл внутри chapters/2/.
    Когда new создаёт новую главу — она проверяет, есть ли уже канон в chapters/1/, chapters/2/ и т.д., чтобы понять следующий номер.
    """
    if not folder.is_dir(): return None
    candidates = [p for p in folder.iterdir()
                  if p.is_file() and p.suffix.lower() == ".md" and not p.name.startswith(".")]
    for p in sorted(candidates, key=lambda p: natural_key(p, folder), reverse=True):
        meta, _ = read_frontmatter(p)
        if is_canon(meta): return p
    return None


def read_folder_canon(ctx: VaultContext, folder: Path, exts=(".md",), exclude_path: Path | None = None) -> str:
    """Считывает канонические файлы (canon: true) из папки и всех её подпапок."""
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
        chunks.append(f"--- Файл [{rel}] ---\n{body}\n")
    return "\n".join(chunks)


def resolve_file_from_ref(ctx: VaultContext, ref_str: str) -> Path | None:
    raw = str(ref_str or "").strip()
    if not raw: return None

    # 1. Если передано число N — ищем канонический файл в chapters/N/
    if raw.isdigit(): return _find_canon_in_dir(ctx.chapters_dir / raw)

    # 2. Вики-ссылка [[...]] или путь
    m = WIKILINK_RE.search(raw)
    clean = (m.group(1).strip() if m else raw.strip("\"' ")).lstrip("/\\")
    if not clean or clean in (".", ".."): return None

    candidate = ctx.vault_path / clean
    if not ctx.is_inside_vault(candidate): raise PathTraversalSecurityError(clean)

    if candidate.is_file(): return candidate

    if candidate.suffix.lower() not in KNOWN_REF_EXTS:
        md_candidate = Path(f"{candidate}.md")
        if ctx.is_inside_vault(md_candidate) and md_candidate.is_file(): return md_candidate

    target_name = Path(clean).name
    if not target_name or target_name in (".", ".."): return None

    wanted_names = {target_name.lower()}
    if Path(target_name).suffix.lower() not in KNOWN_REF_EXTS:
        wanted_names.add(f"{target_name}.md".lower())

    for p in sorted(ctx.vault_path.rglob("*")):
        if is_visible_file(ctx, p) and p.name.lower() in wanted_names: return p

    return None


def gather_pinned_files(ctx: VaultContext, meta: dict) -> list[Path]:
    raw_pinned = meta.get("pinned_files") or []
    if isinstance(raw_pinned, str): raw_pinned = [raw_pinned]
    elif not isinstance(raw_pinned, list): return []

    paths = []
    for rel in raw_pinned:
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


def resolve_next_chat_path(ctx: VaultContext, target_folder: str = "stheno") -> Path:
    chat_dir = (ctx.vault_path / target_folder) if target_folder else ctx.stheno_dir
    chat_dir.mkdir(parents=True, exist_ok=True)
    return _next_dated_path(chat_dir)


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

    registry = prompts.read_prompts_registry()
    for mode_key, mode_cfg in registry.get("modes", {}).items():
        if not isinstance(mode_cfg, dict) or mode_cfg.get("parent"): continue
        tf = mode_cfg.get("target_folder") or (mode_cfg.get("settings") or {}).get("target_folder")
        if tf == root_folder: return mode_cfg.get("structure") or ("chat" if mode_key == "stheno" else "sequence")

    return "wiki" if root_folder == "lore" else "sequence"


def write_in_place_draft(ctx: VaultContext, target_dir: Path, text: str, mode: str) -> Path:
    """Записывает черновик с canon: false для последующей проверки и /star."""
    target_dir.mkdir(parents=True, exist_ok=True)
    draft_num = max((int(DRAFT_FILENAME_RE.match(p.name).group(1)) for p in get_all_drafts(ctx)), default=0) + 1
    draft_path = target_dir / f"draft_{draft_num}.md"

    meta = {"draft_id": draft_num,"mode": mode,"canon": False,"generated_at": datetime.now().isoformat(timespec="seconds")}
    write_with_frontmatter(draft_path, meta, text.strip())
    return draft_path


def find_draft_by_id(ctx: VaultContext, draft_id: int) -> Path | None:
    for p in ctx.vault_path.rglob(f"draft_{draft_id}.md"):
        if is_visible_file(ctx, p): return p
    return None


def _disable_canon(path: Path) -> None:
    """Снимает флаг canon: true с файла, если он активен и frontmatter валиден."""
    meta, body = read_frontmatter(path)
    if "_yaml_error" not in meta and is_canon(meta):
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

    next_canon = (not is_canon(meta)) if toggle else True
    if not next_canon:
        meta["canon"] = False
        write_with_frontmatter(target_path, meta, body)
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
        meta["canon"] = True
        write_with_frontmatter(target_path, meta, body)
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