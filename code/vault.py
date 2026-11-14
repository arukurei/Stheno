import re
import json
from pathlib import Path
from datetime import datetime
import yaml

import settings
from errors import PathTraversalSecurityError, InvalidFrontmatterError


# region blue Regex & Constants
FRONTMATTER_RE = re.compile(r"^---\s*\n(.*?\n)---\s*\n?(.*)$", re.DOTALL)
FOCUS_TEXT_RE = re.compile(r"==(.*?)==", re.DOTALL)
FOCUS_CALLOUT_RE = re.compile(r'(> \[!FOCUS\](?:[^\n]*)\n(?:>.*(?:\n|$))*)', re.MULTILINE)
WIKILINK_RE = re.compile(r"\[\[(.*?)(?:\|.*?)?\]\]")
EMBED_RE = re.compile(r"!\[\[(.*?)\]\]")
CALLOUT_RE = re.compile(r'(> \[!([A-Za-z0-9_-]+)\][^\n]*\n(?:>.*(?:\n|$))*)', re.MULTILINE)
DRAFT_FILENAME_RE = re.compile(r"^draft_(\d+)\.md$")
TITLE_H1_RE = re.compile(r"^#\s+(.+)$", re.MULTILINE)
PROMPT_VERSION_RE = re.compile(r"^<!--\s*prompt_version:\s*(\S+)\s*-->\n?")
FORBIDDEN_NAME_CHARS_RE = re.compile(r'[\\/*?:"<>|#^\[\]]')


def sanitize_item_name(raw_name: str, max_len: int = 100) -> str:
    """Очищает имя файла или папки от запрещенных символов и ограничивает длину под лимит ФС."""
    return FORBIDDEN_NAME_CHARS_RE.sub("", str(raw_name or "")).strip(" .")[:max_len].strip(" .")

PROTECTED_CALLOUT_TAGS = {"DIALOGUE", "DRAFT", "DIALOGUE-DRAFT", "NOTE", "TODO", "WARNING", "INFO", "FIXME"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf"}

PROMPTS_DIR = Path(__file__).resolve().parent.parent / "prompts"
PROMPTS_YAML_FILE = PROMPTS_DIR / "prompts.yaml"
STYLES_DIR = PROMPTS_DIR / "styles"
LANGS_DIR = PROMPTS_DIR / "lang"
TONES_DIR = PROMPTS_DIR / "tones"
# endregion blue


# region green Templates
INPUT_TEMPLATE = f"""---
mode: "new"
style: "default"
lang: "ru"
current: ""
tone: ""
agenda: ""
pinned_files:
  -
model: ""
temperature: {settings.DEFAULT_TEMPERATURE}
---

"""

STHENO_TEMPLATE = "# Разговор со Сфено\n\n"

CONFIG_REF_TEMPLATE = """---
mode:
{mode}
style:
{style}
tone:
{tone}
lang:
{lang}
model:
  -
---

# Справочник настроек
Обновляется скриптом автоматически при запуске.
"""
# endregion green


class VaultContext:
    """Инкапсулирует пути и файловую структуру конкретного хранилища Obsidian"""

    def __init__(self, vault_path: Path | str) -> None:
        self.vault_path = Path(vault_path).expanduser().resolve()

        # 3 слота инпутов CLI
        self.input_files: dict[int, Path] = {
            1: self.vault_path / "input_1.md",
            2: self.vault_path / "input_2.md",
            3: self.vault_path / "input_3.md",
        }

        self.stheno_dir = self.vault_path / "stheno"
        self.config_ref_file = self.vault_path / "config.md"

        self.lore_dir = self.vault_path / "lore"
        self.chapters_dir = self.vault_path / "chapters"
        self.refs_dir = self.vault_path / "refs"
        self.logs_dir = self.vault_path / "logs"

        self.required_dirs = (self.lore_dir, self.chapters_dir, self.refs_dir, self.logs_dir, self.stheno_dir)
        self.required_files = (self.config_ref_file,)

        self.active_model: str = "" # Локальный кэш модели для этого контекста

    def get_input_file(self, slot_num: int = 1) -> Path:
        """Возвращает путь к указанному слоту инпута (1, 2 или 3)."""
        return self.input_files.get(slot_num, self.input_files[1])

    def is_inside_vault(self, target_path: Path) -> bool:
        """Проверяет, что путь физически находится внутри vault_path (защита от traversal)"""
        try:
            target_path.resolve().relative_to(self.vault_path)
            return True
        except (ValueError, RuntimeError):
            return False


# region green Prompts Registry & Resolution
def read_prompts_registry() -> dict:
    """Читает реестр промптов и настроек режимов из prompts.yaml"""
    if not PROMPTS_YAML_FILE.exists(): return {"modes": {}, "styles": {}}
    try:
        data = yaml.safe_load(PROMPTS_YAML_FILE.read_text(encoding="utf-8"))
        if not isinstance(data, dict): return {"modes": {}, "styles": {}}
        return data
    except Exception:
        return {"modes": {}, "styles": {}}


def get_available_modes() -> list[str]:
    reg = read_prompts_registry()
    modes = list(reg.get("modes", {}).keys())
    return modes if modes else ["new"]


def get_available_styles() -> list[str]:
    reg = read_prompts_registry()
    styles = list(reg.get("styles", {}).keys())
    return styles if styles else ["default"]


def get_available_tones() -> list[str]:
    reg = read_prompts_registry()
    tones = list(reg.get("tones", {}).keys())
    if tones: return tones
    if TONES_DIR.exists():
        found = [p.stem for p in sorted(TONES_DIR.glob("*.md"))]
        if found: return found
    return []


def get_available_languages() -> list[str]:
    reg = read_prompts_registry()
    raw_langs = reg.get("languages") or reg.get("langs")
    if isinstance(raw_langs, dict):                 return list(raw_langs.keys())
    elif isinstance(raw_langs, list) and raw_langs: return [str(l).strip() for l in raw_langs if str(l).strip()]

    if LANGS_DIR.exists():
        found = [p.stem for p in sorted(LANGS_DIR.glob("*.md"))]
        if found: return found

    return ["ru"]


def _resolve_localized_path(entry: str | dict | None, lang: str, base_dir: Path, default_lang: str = "ru") -> Path | None:
    if not entry: return None

    filename = None
    if isinstance(entry, str):    filename = entry
    elif isinstance(entry, dict): filename = entry.get(lang) or entry.get(default_lang) or next(iter(entry.values()), None)

    if not filename: return None

    target_path = base_dir / Path(filename).name
    return target_path if target_path.exists() else None


def load_prompt_recipe(mode: str, style_key: str = "default", lang: str = "ru", tone_key: str = ""):
    registry = read_prompts_registry()
    default_lang = get_available_languages()[0]

    mode_entry = registry.get("modes", {}).get(mode)
    if not mode_entry: raise FileNotFoundError(f"Режим '{mode}' не зарегистрирован в prompts.yaml")

    if not isinstance(mode_entry, dict) or "file" not in mode_entry: raise ValueError(f"Режим '{mode}' в prompts.yaml некорректен: отсутствует обязательное поле 'file'")

    prompt_file = _resolve_localized_path(mode_entry["file"], lang, PROMPTS_DIR, default_lang)
    if not prompt_file: raise FileNotFoundError(f"Файл промпта для режима '{mode}' (язык: '{lang}') не найден на диске")

    meta = {k: v for k, v in mode_entry.items() if k != "file"}
    system_instruction = prompt_file.read_text(encoding="utf-8")

    version_match = PROMPT_VERSION_RE.match(system_instruction)
    prompt_version = version_match.group(1) if version_match else "unversioned"
    if version_match: system_instruction = system_instruction[version_match.end():]

    if "{{STYLE_RULES}}" in system_instruction:
        style_entry = registry.get("styles", {}).get(style_key)
        if not style_entry and style_key != "default": style_entry = registry.get("styles", {}).get("default")

        style_file = _resolve_localized_path(style_entry, lang, STYLES_DIR, default_lang)
        style_text = style_file.read_text(encoding="utf-8").strip() if style_file else ""
        system_instruction = system_instruction.replace("{{STYLE_RULES}}", style_text)

    if "{{TONE_RULES}}" in system_instruction:
        clean_tone = str(tone_key or "").strip()
        tone_text = ""
        if clean_tone:
            tone_entry = registry.get("tones", {}).get(clean_tone) or f"{clean_tone}.md"
            tone_file = _resolve_localized_path(tone_entry, lang, TONES_DIR, default_lang)
            tone_text = tone_file.read_text(encoding="utf-8").strip() if tone_file else ""

        system_instruction = system_instruction.replace("{{TONE_RULES}}", tone_text)

    if "{{LANG_RULES}}" in system_instruction:
        raw_lang_entry = registry.get("languages", {}).get(lang) if isinstance(registry.get("languages"), dict) else None
        target_filename = Path(raw_lang_entry).name if raw_lang_entry else f"{lang}.md"
        lang_file = LANGS_DIR / target_filename

        if not lang_file.exists():
            raw_default = registry.get("languages", {}).get(default_lang) if isinstance(registry.get("languages"), dict) else None
            fallback_filename = Path(raw_default).name if raw_default else f"{default_lang}.md"
            lang_file = LANGS_DIR / fallback_filename

        lang_text = lang_file.read_text(encoding="utf-8").strip() if lang_file.exists() else ""
        system_instruction = system_instruction.replace("{{LANG_RULES}}", lang_text)

    return meta, system_instruction.strip(), prompt_version
# endregion green


# region blue Vault State & Setup
def is_vault_ready(ctx: VaultContext) -> bool:
    inputs_ready = all(f.exists() for f in ctx.input_files.values())
    return inputs_ready and all(f.exists() for f in ctx.required_files) and all(d.exists() for d in ctx.required_dirs)


def run_setup(ctx: VaultContext) -> list[str]:
    created = []
    ctx.vault_path.mkdir(parents=True, exist_ok=True)

    for d in ctx.required_dirs:
        was_missing = not d.exists()
        d.mkdir(parents=True, exist_ok=True)
        if not any(d.iterdir()): (d / ".gitkeep").touch()
        if was_missing: created.append(str(d.relative_to(ctx.vault_path)) + "/")

    # Инициализация 3 слотов инпутов
    for input_path in ctx.input_files.values():
        if not input_path.exists():
            input_path.write_text(INPUT_TEMPLATE, encoding="utf-8")
            created.append(input_path.name)

    if not ctx.config_ref_file.exists():
        sync_vault_config(ctx)
        created.append(ctx.config_ref_file.name)

    return created


def sync_vault_config(ctx: VaultContext) -> None:
    mode_yaml = "\n".join(f"  - {m}" for m in get_available_modes())
    style_yaml = "\n".join(f"  - {s}" for s in get_available_styles())
    tone_yaml = "\n".join(f"  - {t}" for t in get_available_tones())
    lang_yaml = "\n".join(f"  - {l}" for l in get_available_languages())

    content = CONFIG_REF_TEMPLATE.format(
        mode=mode_yaml,
        style=style_yaml,
        tone=tone_yaml,
        lang=lang_yaml
    )
    ctx.config_ref_file.parent.mkdir(parents=True, exist_ok=True)
    ctx.config_ref_file.write_text(content, encoding="utf-8")
# endregion blue


# region green Frontmatter & Serialization
def read_frontmatter(path: Path) -> tuple[dict, str]:
    try:
        text = path.read_text(encoding="utf-8")
    except Exception:
        return {}, ""

    m = FRONTMATTER_RE.match(text)
    if not m: return {}, text
    meta_raw, body = m.groups()

    try:
        meta = yaml.safe_load(meta_raw)
        if not isinstance(meta, dict): meta = {}
    except yaml.YAMLError as err:
        meta = {"_yaml_error": str(err)}

    return meta, body.strip("\n")


def write_with_frontmatter(path: Path, meta: dict, body: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fm_str = yaml.safe_dump(meta, allow_unicode=True, sort_keys=False).strip()
    new_text = f"---\n{fm_str}\n---\n\n{body.strip()}\n"
    path.write_text(new_text, encoding="utf-8")


def update_yaml_field(path: Path, field: str, value) -> None:
    text = path.read_text(encoding="utf-8")
    pattern = re.compile(rf"^([ \t]*{re.escape(field)}[ \t]*:[ \t]*).*$", re.MULTILINE)
    safe_value = json.dumps(value, ensure_ascii=False)
    if pattern.search(text): text = pattern.sub(lambda m: m.group(1) + safe_value, text, count=1)
    else:                    text = text.replace("---\n", f"---\n{field}: {safe_value}\n", 1)
    path.write_text(text, encoding="utf-8")


def update_config_models(ctx: VaultContext, model_names: list[str]) -> None:
    if not ctx.config_ref_file.exists(): run_setup(ctx)
    meta, body = read_frontmatter(ctx.config_ref_file)
    if "_yaml_error" not in meta:
        meta["model"] = model_names
        write_with_frontmatter(ctx.config_ref_file, meta, body)
# endregion green


# region green Migration & Schema
def get_default_input_schema() -> dict:
    reg = read_prompts_registry()
    yaml_schema = reg.get("input_schema")
    schema: dict = {
        "mode": "auto",
        "style": "auto",
        "lang": "auto",
        "current": "",
        "tone": "",
        "agenda": "",
        "pinned_files": [],
        "model": "",
        "temperature": settings.DEFAULT_TEMPERATURE,
    }
    if isinstance(yaml_schema, dict): schema.update(yaml_schema)

    if schema.get("mode") == "auto":  schema["mode"] = get_available_modes()[0]
    if schema.get("style") == "auto": schema["style"] = get_available_styles()[0]
    if schema.get("lang") == "auto":  schema["lang"] = get_available_languages()[0]

    return schema


def migrate_and_sanitize_input(ctx: VaultContext, slot_num: int = 1, available_models: list[str] | None = None) -> list[str]:
    target_file = ctx.get_input_file(slot_num)
    if not target_file.exists(): return []

    meta, body = read_frontmatter(target_file)
    if "_yaml_error" in meta: return []

    changes = []
    schema = get_default_input_schema()

    for key, default_value in schema.items():
        if key not in meta:
            meta[key] = default_value
            changes.append(f"+ поле '{key}'")

    obsolete_keys = [k for k in list(meta.keys()) if k not in schema and not k.startswith("_")]
    for key in obsolete_keys:
        del meta[key]
        changes.append(f"- удалено устаревшее поле '{key}'")

    modes = get_available_modes()
    styles = get_available_styles()
    languages = get_available_languages()

    current_mode = str(meta.get("mode") or "").strip()
    if current_mode not in modes:
        meta["mode"] = modes[0]
        changes.append(f"mode: '{current_mode}' -> '{modes[0]}'")

    current_style = str(meta.get("style") or "").strip()
    if current_style not in styles:
        meta["style"] = styles[0]
        changes.append(f"style: '{current_style}' -> '{styles[0]}'")

    current_lang = str(meta.get("lang") or "").strip()
    if current_lang not in languages:
        meta["lang"] = languages[0]
        changes.append(f"lang: '{current_lang}' -> '{languages[0]}'")

    models_pool = available_models
    if not models_pool and ctx.config_ref_file.exists():
        cfg_meta, _ = read_frontmatter(ctx.config_ref_file)
        raw_models = cfg_meta.get("model")
        if isinstance(raw_models, list) and raw_models and raw_models[0]: models_pool = [m for m in raw_models if m]

    if models_pool:
        current_model = str(meta.get("model") or "").strip()
        if current_model not in models_pool:
            meta["model"] = models_pool[0]
            changes.append(f"model: '{current_model}' -> '{models_pool[0]}'")

    if changes: write_with_frontmatter(target_file, meta, body)

    return changes
# endregion green


# region blue Canon Reading & Traversal Security
'''Этот блок отвечает за сборку контекста для нейросети и безопасность путей'''
def read_canon_folder_as_text(ctx: VaultContext, folder: Path, exts=(".md",)) -> str:
    """Считывает только канонические (canon: true) файлы из указанной папки."""
    chunks = []
    if not folder.exists(): return ""
    for p in sorted(folder.rglob("*")):
        if not p.is_file() or p.suffix not in exts or p.name == ".gitkeep" or p.name.startswith("draft_"): continue

        try:
            meta, body = read_frontmatter(p)
        except Exception:
            continue

        if meta.get("canon") is not True: continue

        rel = p.relative_to(ctx.vault_path)
        chunks.append(f"--- Файл [{rel}] ---\n{body}\n")
    return "\n".join(chunks)


def read_entire_vault(ctx: VaultContext, exts=(".md",)) -> str:
    """Считывает канон (canon: true) из lore/chapters и все материалы без ограничений из refs."""
    chunks = []
    scan_dirs = (ctx.lore_dir, ctx.chapters_dir, ctx.refs_dir)
    for base_dir in scan_dirs:
        if not base_dir.exists(): continue
        is_refs = (base_dir == ctx.refs_dir)

        for p in sorted(base_dir.rglob("*")):
            if not p.is_file() or p.suffix not in exts or p.name == ".gitkeep": continue
            if not is_refs and p.name.startswith("draft_"): continue

            try:
                meta, body = read_frontmatter(p)
                if not is_refs and meta.get("canon") is not True: continue
                rel = p.relative_to(ctx.vault_path)
                chunks.append(f"--- [{rel}] ---\n{body}\n")
            except Exception:
                continue
    return "\n".join(chunks)


def resolve_file_from_ref(ctx: VaultContext, ref_str: str) -> Path | None:
    raw = str(ref_str or "").strip()
    if not raw: return None

    # 1. Если передано число N — ищем канонический файл в chapters/N/ (независимо от имени)
    if raw.isdigit():
        chapter_dir = ctx.chapters_dir / raw
        if chapter_dir.is_dir():
            canon_files = []
            for p in sorted(chapter_dir.glob("*.md")):
                if p.name.startswith("draft_"): continue
                try:
                    meta, _ = read_frontmatter(p)
                    if meta.get("canon") is True: canon_files.append(p)
                except Exception:
                    continue
            if canon_files: return canon_files[-1]
        return None

    # 2. Если вики-ссылка [[...]] или путь
    m = WIKILINK_RE.search(raw)
    clean = m.group(1).strip() if m else raw.strip("\"' ")
    if not clean: return None

    # Защита от path traversal
    clean_rel = clean.lstrip("/\\")
    candidate = ctx.vault_path / clean_rel

    if not ctx.is_inside_vault(candidate): raise PathTraversalSecurityError(clean)

    if candidate.is_file(): return candidate
    if candidate.with_suffix(".md").is_file(): return candidate.with_suffix(".md")

    target_name = Path(clean).name
    if not target_name.endswith(".md"):
        target_name += ".md"

    for p in ctx.vault_path.rglob(target_name):
        if p.is_file() and ctx.is_inside_vault(p): return p

    return None


def resolve_current_path(ctx: VaultContext, meta: dict) -> Path | None:
    return resolve_file_from_ref(ctx, meta.get("current"))


def resolve_current_text(ctx: VaultContext, meta: dict) -> str:
    path = resolve_current_path(ctx, meta)
    if path and path.exists() and path.suffix == ".md":
        _, body = read_frontmatter(path)
        return body
    return ""


def gather_pinned_files(ctx: VaultContext, meta: dict) -> list[Path]:
    pinned = meta.get("pinned_files") or []
    paths = []
    for rel in pinned:
        p = resolve_file_from_ref(ctx, rel)
        if p and p.exists(): paths.append(p)
    return paths


def expand_embeds_and_gather_media(ctx: VaultContext, raw_text: str):
    discovered_media = []

    def _embed_replacer(match):
        inner = match.group(1).split("|")[0].strip()
        p = resolve_file_from_ref(ctx, inner)
        if p and p.exists():
            if p.suffix.lower() in IMAGE_EXTS:
                if p not in discovered_media: discovered_media.append(p)
                return match.group(0)
            elif p.suffix.lower() == ".md":
                _, body = read_frontmatter(p)
                return f"\n--- [Вставка: {inner}] ---\n{body}\n--- [Конец вставки] ---\n"
        return match.group(0)

    expanded_text = EMBED_RE.sub(_embed_replacer, raw_text)
    return expanded_text, discovered_media
# endregion blue


# region peach Focus & Slots
def extract_focus_slots(raw_text: str, focus_type: str = "text") -> tuple[str, list[dict]]:
    is_text_focus = (focus_type == "text")
    pattern = FOCUS_TEXT_RE if is_text_focus else FOCUS_CALLOUT_RE
    slots = []
    template_parts = []
    last_idx = 0
    slot_id = 1

    for match in pattern.finditer(raw_text):
        full_match = match.group(0)
        content = match.group(1) if is_text_focus else full_match
        start, end = match.span()

        template_parts.append(raw_text[last_idx:start])
        placeholder = f"__STHENO_SLOT_{slot_id}__"
        template_parts.append(placeholder)

        slots.append({
            "id": slot_id,
            "placeholder": placeholder,
            "original_full": full_match,
            "content": content.strip()
        })
        last_idx = end
        slot_id += 1

    template_parts.append(raw_text[last_idx:])
    clean_template = "".join(template_parts)
    return clean_template, slots


def pack_slots_for_llm(slots: list[dict]) -> str:
    blocks = []
    for s in slots:
        blocks.append(f"<<<SLOT_{s['id']}>>>\n{s['content']}\n<<<END_SLOT_{s['id']}>>>")
    return "\n\n".join(blocks)


CLEAN_SCRATCHPAD_RE = re.compile(r"<(analysis|thought|scratchpad)>.*?</\1>", re.DOTALL | re.IGNORECASE)


def unpack_slots_and_patch(clean_template: str, llm_response: str, slots: list[dict]) -> str:
    slot_pattern = re.compile(r"<<<SLOT_(\d+)>>>(.*?)<<<END_SLOT_\1>>>", re.DOTALL)
    replacements = {}

    for match in slot_pattern.finditer(llm_response):
        s_id = int(match.group(1))
        raw_content = match.group(2)
        clean_content = CLEAN_SCRATCHPAD_RE.sub("", raw_content).strip()
        replacements[s_id] = clean_content

    if not replacements and len(slots) == 1: replacements[slots[0]["id"]] = CLEAN_SCRATCHPAD_RE.sub("", llm_response).strip()

    result_text = clean_template
    for s in slots:
        new_val = replacements.get(s["id"], s["content"])
        result_text = result_text.replace(s["placeholder"], new_val, 1)

    return result_text


def to_callout(tag: str, title: str, text: str) -> str:
    lines = [f"> [!{tag.upper()}] {title}".rstrip()]
    for line in text.strip().splitlines():
        lines.append(f"> {line}" if line else ">")
    return "\n".join(lines)


def mask_protected_callouts(text: str):
    stash = {}
    counter = 0

    def _masker(match):
        nonlocal counter
        full_block = match.group(1)
        tag = match.group(2).upper()
        if tag in PROTECTED_CALLOUT_TAGS:
            counter += 1
            key = f"<!-- STHENO_PROTECTED_CALLOUT_{counter} -->"
            stash[key] = full_block
            return f"\n{key}\n"
        return full_block

    masked_text = CALLOUT_RE.sub(_masker, text)
    return masked_text, stash


def unmask_protected_callouts(text: str, stash: dict):
    restored = text
    for key, original_block in stash.items():
        restored = restored.replace(key, original_block)
    return restored
# endregion peach


# region mauve Draft Management & Routing
CHAT_FILENAME_RE = re.compile(r"^chat_(\d+)\.md$")


def _get_next_sequence_id(paths: list[Path], pattern: re.Pattern) -> int:
    """Универсальный вычислитель следующего ID (max + 1) по регулярному выражению."""
    nums = []
    for p in paths:
        m = pattern.match(p.name)
        if m: nums.append(int(m.group(1)))
    return max(nums) + 1 if nums else 1


def resolve_next_chat_path(ctx: VaultContext, target_folder: str = "stheno") -> Path:
    """Вычисляет путь к новому файлу диалога в целевой чат-папке."""
    chat_dir = (ctx.vault_path / target_folder) if target_folder else ctx.stheno_dir
    chat_dir.mkdir(parents=True, exist_ok=True)
    next_num = _get_next_sequence_id(list(chat_dir.glob("chat_*.md")), CHAT_FILENAME_RE)
    return chat_dir / f"chat_{next_num}.md"


def get_all_drafts(ctx: VaultContext) -> list[Path]:
    drafts = [p for p in ctx.vault_path.rglob("draft_*.md") if DRAFT_FILENAME_RE.match(p.name) and ctx.is_inside_vault(p)]
    return sorted(drafts, key=lambda p: int(DRAFT_FILENAME_RE.match(p.name).group(1)))


def get_next_global_draft_num(ctx: VaultContext) -> int:
    return _get_next_sequence_id(get_all_drafts(ctx), DRAFT_FILENAME_RE)


def get_chapter_canon_text(chapter_dir: Path) -> str:
    """Возвращает текст канонического файла главы (независимо от имени файла)."""
    if not chapter_dir.exists() or not chapter_dir.is_dir(): return ""
    for p in sorted(chapter_dir.glob("*.md")):
        if p.name.startswith("draft_"): continue
        try:
            meta, body = read_frontmatter(p)
            if meta.get("canon") is True: return body
        except Exception:
            continue
    return ""


def resolve_next_sequence_dir(base_dir: Path) -> Path:
    """Вычисляет следующую нумерованную папку в структуре sequence (1, 2, 3...)."""
    base_dir.mkdir(parents=True, exist_ok=True)
    valid_dirs = [d for d in base_dir.iterdir() if d.is_dir() and get_chapter_canon_text(d)]
    next_num = _get_next_sequence_id(valid_dirs, re.compile(r"^(\d+)$"))
    target = base_dir / str(next_num)
    target.mkdir(parents=True, exist_ok=True)
    return target


def determine_draft_target_dir(
    ctx: VaultContext,
    structure: str,
    target_folder: str,
    new_if_empty: bool,
    current_path: Path | None
) -> Path:
    """Определяет путь для сохранения черновика на основе абстрактной структуры хранения."""
    # Если передан существующий current — черновик всегда сохраняется в его директорию
    if current_path and current_path.exists():
        return current_path.parent

    base_dir = (ctx.vault_path / target_folder) if target_folder else (ctx.vault_path / "misc")

    if structure == "sequence":
        return resolve_next_sequence_dir(base_dir) if new_if_empty else base_dir
    elif structure in ("wiki", "chat"):
        base_dir.mkdir(parents=True, exist_ok=True)
        return base_dir

    return base_dir


def get_structure_for_path(ctx: VaultContext, target_path: Path) -> str:
    """Определяет структуру раздела (sequence/wiki/chat) по корневой папке пути через prompts.yaml."""
    try:
        rel_parts = target_path.resolve().relative_to(ctx.vault_path).parts
    except (ValueError, RuntimeError):
        return "sequence"

    if not rel_parts: return "sequence"
    root_folder = rel_parts[0]

    registry = read_prompts_registry()
    for mode_key, mode_cfg in registry.get("modes", {}).items():
        if not isinstance(mode_cfg, dict) or mode_cfg.get("parent"): continue
        tf = mode_cfg.get("target_folder") or mode_cfg.get("settings", {}).get("target_folder")
        if tf == root_folder:
            return mode_cfg.get("structure") or ("chat" if mode_key == "stheno" else "sequence")

    return "wiki" if root_folder == "lore" else "sequence"


def write_in_place_draft(
    ctx: VaultContext,
    target_dir: Path,
    text: str,
    mode: str,
    structure: str = "sequence"
) -> Path:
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


def canonize_file(ctx: VaultContext, target_path: Path, toggle: bool = True) -> Path:
    """
    Переключает флаг canon на файле (true <-> false).
    - Дефолтный черновик draft_N.md при канонизации переименовывается по правилам раздела.
    - Переименованный пользователем файл сохраняет свое имя.
    - В разделе sequence в одной папке может быть только один canon: true.
    """
    meta, body = read_frontmatter(target_path)
    if "_yaml_error" in meta: raise InvalidFrontmatterError(target_path.name, str(meta["_yaml_error"]))

    is_currently_canon = (meta.get("canon") is True)
    next_canon = (not is_currently_canon) if toggle else True

    if not next_canon:
        meta["canon"] = False
        write_with_frontmatter(target_path, meta, body)
        return target_path

    parent = target_path.parent
    structure = get_structure_for_path(ctx, target_path)

    # В главах (sequence) сначала гасим канон на всех остальных файлах этой папки независимо от имени
    if structure == "sequence":
        for old_file in parent.glob("*.md"):
            if old_file == target_path: continue
            try:
                m_old, b_old = read_frontmatter(old_file)
                if m_old.get("canon") is True:
                    m_old["canon"] = False
                    write_with_frontmatter(old_file, m_old, b_old)
            except Exception:
                pass

    # Переименовываем только нетронутые системные файлы draft_N.md
    if not DRAFT_FILENAME_RE.match(target_path.name):
        meta["canon"] = True
        write_with_frontmatter(target_path, meta, body)
        return target_path

    if structure == "wiki":
        title_match = TITLE_H1_RE.search(body)
        safe_title = sanitize_item_name(title_match.group(1)) if title_match else ""

        if safe_title:
            final_file = parent / f"{safe_title}.md"
            if final_file.exists():
                backup_path = parent / f"{final_file.stem}_bak_{datetime.now().strftime('%Y%m%d_%H%M%S')}.md"
                final_file.rename(backup_path)
                # Бэкап старой статьи не должен оставаться активным каноном
                b_meta, b_body = read_frontmatter(backup_path)
                if "_yaml_error" not in b_meta and b_meta.get("canon") is True:
                    b_meta["canon"] = False
                    write_with_frontmatter(backup_path, b_meta, b_body)
        else:
            # Безымянные заметки датируем как DD.MM.YYYY без затирания предыдущих заметок за тот же день
            base_date = datetime.now().strftime("%d.%m.%Y")
            final_file = parent / f"{base_date}.md"
            idx = 2
            while final_file.exists():
                final_file = parent / f"{base_date} ({idx}).md"
                idx += 1

        final_meta = {
            "canon": True,
            "updated_at": datetime.now().isoformat(timespec="seconds")
            }
        write_with_frontmatter(final_file, final_meta, body)
        target_path.unlink(missing_ok=True)
        return final_file

    # Структура SEQUENCE: вычисляем следующую версию строго по файлам v<число>.md
    version_nums = [int(p.stem[1:]) for p in parent.glob("v*.md") if p.stem[1:].isdigit()]
    next_v = max(version_nums) + 1 if version_nums else 1

    final_file = parent / f"v{next_v}.md"
    final_meta = {
        "canon": True,
        "created_at": datetime.now().isoformat(timespec="seconds"),
        "version": next_v
        }
    write_with_frontmatter(final_file, final_meta, body)
    target_path.unlink(missing_ok=True)
    return final_file


def save_draft_to_canon(ctx: VaultContext, draft_path: Path) -> Path:
    """Принимает черновик в канон (обертка для CLI /star)."""
    return canonize_file(ctx, draft_path, toggle=False)


def log_generation(ctx: VaultContext, log_data: dict) -> None:
    try:
        ctx.logs_dir.mkdir(parents=True, exist_ok=True)
        log_file = ctx.logs_dir / "generation_log.jsonl"
        with open(log_file, "a", encoding="utf-8") as f:
            f.write(json.dumps(log_data, ensure_ascii=False) + "\n")
    except Exception:
        pass
# endregion mauve


# region blue Web API Helpers & Tree Serialization
def resolve_web_vault(vault_name: str) -> VaultContext:
    """
    Возвращает VaultContext для тестовой веб-песочницы web_vaults/.
    Защищает от path traversal и автоматически инициализирует структуру волта.
    """
    raw = str(vault_name or "Vault_1").strip().strip("\"'")
    safe_name = re.sub(r'[\\/*?:"<>|]', "_", raw).strip(". ") or "Vault_1"
    target_path = (settings.WEB_VAULTS_DIR / safe_name).resolve()

    if settings.WEB_VAULTS_DIR.resolve() not in target_path.parents: raise PathTraversalSecurityError(raw)

    ctx = VaultContext(target_path)
    if not is_vault_ready(ctx):
        run_setup(ctx)
        sync_vault_config(ctx)
    return ctx


def resolve_safe_vault_subpath(ctx: VaultContext, rel_path: str) -> Path:
    """Преобразует относительный путь в абсолютный с жесткой проверкой границ хранилища"""
    clean_rel = str(rel_path or "").strip().lstrip("/\\")
    if not clean_rel: raise PathTraversalSecurityError(rel_path)

    candidate = (ctx.vault_path / clean_rel).resolve()
    if not ctx.is_inside_vault(candidate) or candidate == ctx.vault_path: raise PathTraversalSecurityError(clean_rel)
    return candidate


STORAGE_LIMIT_BYTES = 10 * 1024 * 1024


def get_vault_size_bytes(ctx: VaultContext) -> int:
    """Подсчитывает суммарный вес всех файлов волта в байтах"""
    if not ctx.vault_path.exists(): return 0
    return sum(p.stat().st_size for p in ctx.vault_path.rglob("*") if p.is_file())


def ensure_storage_quota(ctx: VaultContext, extra_bytes: int = 0) -> None:
    """Проверяет квоту хранилища (10 МБ) и выбрасывает StorageLimitExceededError при превышении."""
    from errors import StorageLimitExceededError

    current_bytes = get_vault_size_bytes(ctx)
    if current_bytes + max(0, extra_bytes) > STORAGE_LIMIT_BYTES: raise StorageLimitExceededError(current_bytes, STORAGE_LIMIT_BYTES)


def parse_chat_messages(md_text: str) -> list[dict]:
    """Разбирает Markdown-коллауты > [!YOU] и > [!STHENO] в массив сообщений для React"""
    messages = []
    for idx, match in enumerate(CALLOUT_RE.finditer(md_text), start=1):
        full_block = match.group(1)
        tag = match.group(2).upper()
        if tag not in ("YOU", "STHENO"): continue

        lines = full_block.splitlines()[1:]  # Отбрасываем заголовок > [!TAG]
        cleaned_lines = [line[2:] if line.startswith("> ") else ("" if line == ">" else line.lstrip(">")) for line in lines]
        text = "\n".join(cleaned_lines).strip()
        messages.append({
            "id": idx,
            "role": "user" if tag == "YOU" else "stheno",
            "text": text
            })
    return messages


def _scan_dir_nodes(ctx: VaultContext, folder: Path) -> list[dict]:
    """Рекурсивно строит список узлов папок и .md файлов для дерева фронтенда"""
    if not folder.exists(): return []

    def _sort_key(p: Path):
        is_file = p.is_file()
        # Числовые папки глав сортируем численно, остальные по алфавиту
        num_val = int(p.stem) if p.is_dir() and p.stem.isdigit() else 10**9
        return (is_file, num_val, p.name.lower())

    nodes = []
    for entry in sorted(folder.iterdir(), key=_sort_key):
        if entry.name.startswith("."): continue

        rel_id = entry.relative_to(ctx.vault_path).as_posix()
        if entry.is_dir():
            nodes.append({
                "id": rel_id,
                "type": "folder",
                "name": entry.name,
                "isOpen": True,
                "children": _scan_dir_nodes(ctx, entry)
                })
        elif entry.is_file() and entry.suffix.lower() == ".md":
            meta, body = read_frontmatter(entry)
            nodes.append({
                "id": rel_id,
                "type": "file",
                "name": entry.stem,
                "isCanon": bool(meta.get("canon") is True),
                "content": body
                })
    return nodes


def build_vault_tree(ctx: VaultContext) -> dict[str, list[dict]]:
    """Формирует словарь treeData по всем корневым режимам из prompts.yaml"""
    registry = read_prompts_registry()
    modes = registry.get("modes", {})
    tree: dict[str, list[dict]] = {}

    for mode_key, mode_cfg in modes.items():
        if not isinstance(mode_cfg, dict) or mode_cfg.get("parent"): continue

        target_folder = mode_cfg.get("target_folder") or mode_cfg.get("settings", {}).get("target_folder")
        if not target_folder or target_folder in tree: continue

        structure = mode_cfg.get("structure") or ("chat" if mode_key == "stheno" else "sequence")
        base_dir = ctx.vault_path / target_folder
        base_dir.mkdir(parents=True, exist_ok=True)

        if structure == "chat":
            chats = []
            chat_files = sorted(base_dir.glob("*.md"), key=lambda p: p.stat().st_mtime, reverse=True)
            for p in chat_files:
                if p.name.startswith("."): continue
                _, body = read_frontmatter(p)
                title_m = TITLE_H1_RE.search(body)
                title = title_m.group(1).strip() if title_m else p.stem
                chats.append({
                    "id": p.relative_to(ctx.vault_path).as_posix(),
                    "type": "chat",
                    "title": title,
                    "messages": parse_chat_messages(body)
                    })
            tree[target_folder] = chats
        elif structure == "wiki":
            tree[target_folder] = _scan_dir_nodes(ctx, base_dir)
        else:
            tree[target_folder] = [{
                "id": f"{target_folder}-root",
                "type": "folder",
                "name": target_folder.capitalize(),
                "isOpen": True,
                "children": _scan_dir_nodes(ctx, base_dir)
                }]
    return tree


def save_manual_file_content(ctx: VaultContext, rel_path: str, new_body: str) -> None:
    """Сохраняет отредактированный текст из браузера на диск, сохраняя YAML frontmatter"""
    from errors import ValidationError

    target_path = resolve_safe_vault_subpath(ctx, rel_path)
    if not target_path.exists() or not target_path.is_file(): raise ValidationError(f"Файл '{rel_path}' не найден", code=1010)

    # Проверяем квоту только на прирост размера, чтобы пользователь мог сокращать или очищать файл при лимите
    delta_bytes = max(0, len(new_body.encode("utf-8")) - target_path.stat().st_size)
    if delta_bytes > 0: ensure_storage_quota(ctx, extra_bytes=delta_bytes)

    meta, _ = read_frontmatter(target_path)
    if meta and "_yaml_error" not in meta: write_with_frontmatter(target_path, meta, new_body)
    else: target_path.write_text(new_body, encoding="utf-8")


def create_manual_file(ctx: VaultContext, parent_id: str, target_folder: str, structure: str) -> Path:
    """Создает пустой файл вручную (новую главу в sequence или черновик/заметку)"""
    base_dir = ctx.vault_path / target_folder
    base_dir.mkdir(parents=True, exist_ok=True)

    is_root = (not parent_id) or (parent_id == f"{target_folder}-root")
    if structure == "sequence" and is_root:
        existing_nums = [d for d in base_dir.iterdir() if d.is_dir() and re.match(r"^\d+$", d.name)]
        next_num = _get_next_sequence_id(existing_nums, re.compile(r"^(\d+)$"))
        target_dir = base_dir / str(next_num)
        target_dir.mkdir(parents=True, exist_ok=True)
    elif is_root:
        target_dir = base_dir
    else:
        target_dir = resolve_safe_vault_subpath(ctx, parent_id)
        if target_dir.is_file(): target_dir = target_dir.parent

    draft_num = get_next_global_draft_num(ctx)
    file_path = target_dir / f"draft_{draft_num}.md"
    write_with_frontmatter(file_path, {"draft_id": draft_num, "mode": "manual", "canon": False}, "")
    return file_path


def move_vault_item(ctx: VaultContext, source_rel: str, target_parent_rel: str = "") -> Path:
    """
    Перемещает файл или папку в другую директорию того же корневого раздела.
    Защищает от path traversal, циклов (папка в саму себя) и коллизий имён.
    """
    from errors import ValidationError, NameCollisionError

    source = resolve_safe_vault_subpath(ctx, source_rel)
    if not source.exists(): raise ValidationError("Исходный файл или папка не найдены.", code=1010)

    rel_parts = source.relative_to(ctx.vault_path).parts
    if len(rel_parts) < 2: raise ValidationError("Нельзя перемещать корневой раздел хранилища.", code=1011)
    root_folder = rel_parts[0]
    section_root = (ctx.vault_path / root_folder).resolve()

    clean_target = str(target_parent_rel or "").strip()
    if not clean_target or clean_target == f"{root_folder}-root":
        dest_dir = section_root
    else:
        dest_candidate = resolve_safe_vault_subpath(ctx, clean_target)
        dest_dir = dest_candidate if dest_candidate.is_dir() else dest_candidate.parent

    if dest_dir != section_root and section_root not in dest_dir.parents: raise ValidationError("Перемещение между разными разделами запрещено.", code=1011)

    if source.is_dir() and (dest_dir == source or source in dest_dir.parents): raise ValidationError("Нельзя переместить папку внутрь самой себя.", code=1011)
    if source.parent == dest_dir: return source

    dest_path = dest_dir / source.name
    if dest_path.exists(): raise NameCollisionError(source.name, dest_path.relative_to(ctx.vault_path).as_posix())

    source.rename(dest_path)
    return dest_path
# endregion blue