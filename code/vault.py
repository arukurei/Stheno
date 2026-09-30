import sys
import re
import json
from pathlib import Path
from datetime import datetime
import yaml

import settings

# region Regex & Constants
FRONTMATTER_RE = re.compile(r"^---\s*\n(.*?\n)---\s*\n?(.*)$", re.DOTALL)
FOCUS_TEXT_RE = re.compile(r"==(.*?)==", re.DOTALL)
FOCUS_CALLOUT_RE = re.compile(r'(> \[!FOCUS\](?:[^\n]*)\n(?:>.*(?:\n|$))*)', re.MULTILINE)
WIKILINK_RE = re.compile(r"\[\[(.*?)(?:\|.*?)?\]\]")
EMBED_RE = re.compile(r"!\[\[(.*?)\]\]")
CALLOUT_RE = re.compile(r'(> \[!([A-Za-z0-9_-]+)\][^\n]*\n(?:>.*(?:\n|$))*)', re.MULTILINE)
DRAFT_FILENAME_RE = re.compile(r"^draft_(\d+)\.md$")
TITLE_H1_RE = re.compile(r"^#\s+(.+)$", re.MULTILINE)
PROMPT_VERSION_RE = re.compile(r"^<!--\s*prompt_version:\s*(\S+)\s*-->\n?")

PROTECTED_CALLOUT_TAGS = {"DIALOGUE", "DRAFT", "DIALOGUE-DRAFT", "NOTE", "TODO", "WARNING", "INFO", "FIXME"}
IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf"}

PROMPTS_DIR = Path(__file__).resolve().parent.parent / "prompts"
PROMPTS_YAML_FILE = PROMPTS_DIR / "prompts.yaml"
STYLES_DIR = PROMPTS_DIR / "styles"
LANGS_DIR = PROMPTS_DIR / "lang"
TONES_DIR = PROMPTS_DIR / "tones"
# endregion


# region Vault Paths
VAULT = settings.resolve_vault_path(sys.argv)
INPUT_FILE = VAULT / "input.md"
STHENO_FILE = VAULT / "stheno.md"
CONFIG_REF_FILE = VAULT / "config.md"
LORE_DIR = VAULT / "lore"
CHAPTERS_DIR = VAULT / "chapters"
REFS_DIR = VAULT / "refs"
LOGS_DIR = VAULT / "logs"

REQUIRED_DIRS = (LORE_DIR, CHAPTERS_DIR, REFS_DIR, LOGS_DIR)
REQUIRED_FILES = (INPUT_FILE, STHENO_FILE, CONFIG_REF_FILE)
# endregion


# region Templates
INPUT_TEMPLATE = f"""---
mode: "new"
style: "default"
lang: "ru"
current: ""
tone: ""
agenda: ""
pinned_files:
  -
api_key: ""
model: ""
temperature: {settings.DEFAULT_TEMPERATURE}
---

# Запрос:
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
# endregion


def read_prompts_registry() -> dict:
    """Читает реестр промптов и стилей с защитой от синтаксических ошибок."""
    if not PROMPTS_YAML_FILE.exists():
        return {"modes": {}, "styles": {}}
    try:
        data = yaml.safe_load(PROMPTS_YAML_FILE.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return {"modes": {}, "styles": {}}
        return data
    except Exception:
        return {"modes": {}, "styles": {}}


def get_available_modes() -> list[str]:
    """Возвращает список зарегистрированных режимов (первый — дефолтный)."""
    reg = read_prompts_registry()
    modes = list(reg.get("modes", {}).keys())
    return modes if modes else ["new"]


def get_available_styles() -> list[str]:
    """Возвращает список зарегистрированных стилей (первый — дефолтный)."""
    reg = read_prompts_registry()
    styles = list(reg.get("styles", {}).keys())
    return styles if styles else ["default"]


def get_available_tones() -> list[str]:
    """
    Возвращает список зарегистрированных тонов.
    Берет секцию tones из prompts.yaml, либо сканирует prompts/tones/*.md.
    """
    reg = read_prompts_registry()
    tones = list(reg.get("tones", {}).keys())
    if tones:
        return tones
    if TONES_DIR.exists():
        found = [p.stem for p in sorted(TONES_DIR.glob("*.md"))]
        if found:
            return found
    return []


def get_available_languages() -> list[str]:
    """
    Возвращает список зарегистрированных языков.
    Берет секцию languages из prompts.yaml, либо сканирует prompts/lang/*.md.
    """
    reg = read_prompts_registry()
    raw_langs = reg.get("languages") or reg.get("langs")
    if isinstance(raw_langs, dict):
        return list(raw_langs.keys())
    elif isinstance(raw_langs, list) and raw_langs:
        return [str(l).strip() for l in raw_langs if str(l).strip()]

    if LANGS_DIR.exists():
        found = [p.stem for p in sorted(LANGS_DIR.glob("*.md"))]
        if found:
            return found

    return ["ru"]


def is_vault_ready() -> bool:
    return all(f.exists() for f in REQUIRED_FILES) and all(d.exists() for d in REQUIRED_DIRS)


def run_setup():
    """Инициализирует структуру ТОЛЬКО внутри хранилища Obsidian."""
    created = []
    VAULT.mkdir(parents=True, exist_ok=True)

    for d in REQUIRED_DIRS:
        was_missing = not d.exists()
        d.mkdir(parents=True, exist_ok=True)
        if not any(d.iterdir()):
            (d / ".gitkeep").touch()
        if was_missing:
            created.append(str(d.relative_to(VAULT)) + "/")

    if not INPUT_FILE.exists():
        INPUT_FILE.write_text(INPUT_TEMPLATE, encoding="utf-8")
        created.append(INPUT_FILE.name)

    if not STHENO_FILE.exists():
        STHENO_FILE.write_text(STHENO_TEMPLATE, encoding="utf-8")
        created.append(STHENO_FILE.name)

    if not CONFIG_REF_FILE.exists():
        mode_yaml = "\n".join(f"  - {m}" for m in get_available_modes())
        style_yaml = "\n".join(f"  - {s}" for s in get_available_styles())
        tone_yaml = "\n".join(f"  - {t}" for t in get_available_tones())
        lang_yaml = "\n".join(f"  - {l}" for l in get_available_languages())
        CONFIG_REF_FILE.write_text(
            CONFIG_REF_TEMPLATE.format(
                mode=mode_yaml,
                style=style_yaml,
                tone=tone_yaml,
                lang=lang_yaml
            ),
            encoding="utf-8"
        )
        created.append(CONFIG_REF_FILE.name)

    return created


def read_frontmatter(path: Path) -> tuple[dict, str]:
    """Безопасно читает Frontmatter, защищая процесс от сбоев невалидного YAML."""
    try:
        text = path.read_text(encoding="utf-8")
    except Exception:
        return {}, ""

    m = FRONTMATTER_RE.match(text)
    if not m:
        return {}, text
    meta_raw, body = m.groups()
    try:
        meta = yaml.safe_load(meta_raw)
        if not isinstance(meta, dict):
            meta = {}
    except yaml.YAMLError as err:
        # Помещаем причину ошибки внутрь словаря, предотвращая краш приложения
        meta = {"_yaml_error": str(err)}
    return meta, body.strip("\n")


def write_with_frontmatter(path: Path, meta: dict, body: str):
    path.parent.mkdir(parents=True, exist_ok=True)
    fm_str = yaml.safe_dump(meta, allow_unicode=True, sort_keys=False).strip()
    new_text = f"---\n{fm_str}\n---\n\n{body.strip()}\n"
    path.write_text(new_text, encoding="utf-8")


def update_yaml_field(path: Path, field: str, value):
    text = path.read_text(encoding="utf-8")
    pattern = re.compile(rf"^([ \t]*{re.escape(field)}[ \t]*:[ \t]*).*$", re.MULTILINE)
    safe_value = json.dumps(value, ensure_ascii=False)
    if pattern.search(text):
        text = pattern.sub(lambda m: m.group(1) + safe_value, text, count=1)
    else:
        text = text.replace("---\n", f"---\n{field}: {safe_value}\n", 1)
    path.write_text(text, encoding="utf-8")


def update_config_models(model_names: list[str]) -> None:
    if not CONFIG_REF_FILE.exists():
        run_setup()
    meta, body = read_frontmatter(CONFIG_REF_FILE)
    if "_yaml_error" not in meta:
        meta["model"] = model_names
        write_with_frontmatter(CONFIG_REF_FILE, meta, body)


def sync_vault_config() -> None:
    """
    Синхронизирует актуальные mode, style, tone и lang в config.md.
    Использует строго единственное число (1-в-1 со схемой input.md)
    и подчищает устаревшие ключи во множественном числе из старых хранилищ.
    """
    if not CONFIG_REF_FILE.exists():
        return
    meta, body = read_frontmatter(CONFIG_REF_FILE)
    if "_yaml_error" in meta:
        return

    # Записываем актуальные списки под именами в единственном числе
    meta["mode"] = get_available_modes()
    meta["style"] = get_available_styles()
    meta["tone"] = get_available_tones()
    meta["lang"] = get_available_languages()
    if "model" not in meta:
        meta["model"] = []

    # Автоматический прунинг: удаляем старые свойства во множественном числе
    for legacy_key in ("modes", "styles", "tones", "languages"):
        meta.pop(legacy_key, None)

    write_with_frontmatter(CONFIG_REF_FILE, meta, body)


def get_default_input_schema() -> dict:
    """
    Считывает эталонную схему полей input.md прямо из prompts.yaml (секция input_schema).
    Значения 'auto' автоматически заменяются на первые элементы из списков modes, styles, lang.
    """
    reg = read_prompts_registry()
    yaml_schema = reg.get("input_schema")

    # Базовый резервный минимум: pacing удален, tone и agenda сохранены
    schema: dict = {
        "mode": "auto",
        "style": "auto",
        "lang": "auto",
        "current": "",
        "tone": "",
        "agenda": "",
        "pinned_files": [],
        "api_key": "",
        "model": "",
        "temperature": settings.DEFAULT_TEMPERATURE,
    }

    if isinstance(yaml_schema, dict):
        schema.update(yaml_schema)

    # Динамически разрешаем маркеры 'auto' в первые доступные элементы
    if schema.get("mode") == "auto":
        schema["mode"] = get_available_modes()[0]
    if schema.get("style") == "auto":
        schema["style"] = get_available_styles()[0]
    if schema.get("lang") == "auto":
        schema["lang"] = get_available_languages()[0]

    return schema


def migrate_and_sanitize_input(available_models: list[str] | None = None) -> list[str]:
    """
    Двусторонняя миграция и санитизация схемы input.md:
    1. Инжектирует любые новые поля схемы, отсутствующие в файле.
    2. Очищает устаревшие поля (например, pacing), которых больше нет в схеме.
    3. Проверяет валидность значений (mode, style, lang, model) и сбрасывает на дефолт при сбое.
    4. Сохраняет тело файла (body) и пользовательские данные в неприкосновенности.
    """
    if not INPUT_FILE.exists():
        return []

    meta, body = read_frontmatter(INPUT_FILE)
    if "_yaml_error" in meta:
        return []

    changes = []
    schema = get_default_input_schema()

    # Шаг 1: Автомиграция — добавляем недостающие поля
    for key, default_value in schema.items():
        if key not in meta:
            meta[key] = default_value
            changes.append(f"+ поле '{key}'")

    # Шаг 2: Прунинг — удаляем устаревшие поля, которых больше нет в схеме (исключая служебные с '_')
    obsolete_keys = [k for k in list(meta.keys()) if k not in schema and not k.startswith("_")]
    for key in obsolete_keys:
        del meta[key]
        changes.append(f"- удалено устаревшее поле '{key}'")

    # Шаг 3: Валидация существующих значений со сбросом на первые элементы списков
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
    if not models_pool and CONFIG_REF_FILE.exists():
        cfg_meta, _ = read_frontmatter(CONFIG_REF_FILE)
        raw_models = cfg_meta.get("model")
        if isinstance(raw_models, list) and raw_models and raw_models[0]:
            models_pool = [m for m in raw_models if m]

    if models_pool:
        current_model = str(meta.get("model") or "").strip()
        if current_model not in models_pool:
            meta["model"] = models_pool[0]
            changes.append(f"model: '{current_model}' -> '{models_pool[0]}'")

    if changes:
        write_with_frontmatter(INPUT_FILE, meta, body)

    return changes


# Алиас для сохранения обратной совместимости вызовов
sanitize_input_frontmatter = migrate_and_sanitize_input


def read_canon_folder_as_text(folder: Path, exts=(".md",)):
    chunks = []
    for p in sorted(folder.rglob("*")):
        if not p.is_file() or p.suffix not in exts or p.name == ".gitkeep" or p.name.startswith("draft_"):
            continue
        try:
            meta, body = read_frontmatter(p)
        except Exception:
            continue

        if meta.get("canon") is False or meta.get("draft") is True:
            continue

        rel = p.relative_to(VAULT)
        chunks.append(f"--- Файл [{rel}] ---\n{body}\n")
    return "\n".join(chunks)


def read_all_vault_for_stheno(exts=(".md",)) -> str:
    """
    Тотальное считывание хранилища для Сфено (Omnipresence).
    Читает весь лор, все версии глав (включая неканонические) и референсы.
    """
    chunks = []
    scan_dirs = (LORE_DIR, CHAPTERS_DIR, REFS_DIR)
    for base_dir in scan_dirs:
        if not base_dir.exists():
            continue
        for p in sorted(base_dir.rglob("*")):
            if not p.is_file() or p.suffix not in exts or p.name == ".gitkeep" or p.name.startswith("draft_"):
                continue
            try:
                _, body = read_frontmatter(p)
                rel = p.relative_to(VAULT)
                chunks.append(f"--- [{rel}] ---\n{body}\n")
            except Exception:
                continue
    return "\n".join(chunks)


def extract_focus_slots(raw_text: str, mode: str = "edit") -> tuple[str, list[dict]]:
    """
    Находит ВСЕ целевые фрагменты в документе и заменяет их временными метками.
    Возвращает шаблон текста с метками и список слотов с оригинальным содержимым.
    """
    # Поддерживаем и базовые режимы, и deep-модификации (edit, edit-deep, dialog, dialog-deep)
    pattern = FOCUS_TEXT_RE if mode.startswith("edit") else FOCUS_CALLOUT_RE
    slots = []
    template_parts = []
    last_idx = 0
    slot_id = 1

    for match in pattern.finditer(raw_text):
        full_match = match.group(0)
        # Для regex ==(.*?)== берем group(1), для callout — весь блок
        content = match.group(1) if mode == "edit" else full_match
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
    """Упаковывает список слотов в строгий протокол для LLM."""
    blocks = []
    for s in slots:
        blocks.append(f"<<<SLOT_{s['id']}>>>\n{s['content']}\n<<<END_SLOT_{s['id']}>>>")
    return "\n\n".join(blocks)


CLEAN_SCRATCHPAD_RE = re.compile(r"<(analysis|thought|scratchpad)>.*?</\1>", re.DOTALL | re.IGNORECASE)


def unpack_slots_and_patch(clean_template: str, llm_response: str, slots: list[dict]) -> str:
    """
    Парсит ответ LLM по тегам <<<SLOT_N>>>, вырезает служебные теги рассуждений
    (<analysis>, <thought>) и вставляет чистый текст обратно в документ.
    """
    slot_pattern = re.compile(r"<<<SLOT_(\d+)>>>(.*?)<<<END_SLOT_\1>>>", re.DOTALL)
    replacements = {}

    for match in slot_pattern.finditer(llm_response):
        s_id = int(match.group(1))
        raw_content = match.group(2)
        # Отрезаем служебный блок рассуждений модели, оставляя чистую прозу
        clean_content = CLEAN_SCRATCHPAD_RE.sub("", raw_content).strip()
        replacements[s_id] = clean_content

    # Fallback: если был 1 слот и модель не вернула теги слота
    if not replacements and len(slots) == 1:
        replacements[slots[0]["id"]] = CLEAN_SCRATCHPAD_RE.sub("", llm_response).strip()

    result_text = clean_template
    for s in slots:
        new_val = replacements.get(s["id"], s["content"])
        result_text = result_text.replace(s["placeholder"], new_val, 1)

    return result_text


def resolve_file_from_ref(ref_str: str) -> Path | None:
    """
    Строгий резолвер целевого документа:
    - Число N: строго последний канонический файл (canon: true) в папке chapters/N/.
    - [[файл]] или [[путь/файл]]: конкретный файл в хранилище (игнорируя директории).
    """
    raw = str(ref_str or "").strip()
    if not raw:
        return None

    # 1. Если передано число — ищем последний канон в папке соответствующей главы
    if raw.isdigit():
        chapter_dir = CHAPTERS_DIR / raw
        if chapter_dir.is_dir():
            canon_files = []
            for p in sorted(chapter_dir.glob("v*.md")):
                try:
                    meta, _ = read_frontmatter(p)
                    if meta.get("canon") is True:
                        canon_files.append(p)
                except Exception:
                    continue
            if canon_files:
                return canon_files[-1]
        return None

    # 2. Если передана вики-ссылка [[...]] или прямой путь
    m = WIKILINK_RE.search(raw)
    clean = m.group(1).strip() if m else raw.strip("\"' ")
    if not clean:
        return None

    candidate = VAULT / clean
    if candidate.is_file():
        return candidate
    if candidate.with_suffix(".md").is_file():
        return candidate.with_suffix(".md")

    target_name = Path(clean).name
    if not target_name.endswith(".md"):
        target_name += ".md"

    # Ищем строго среди файлов, исключая случайное попадание в директории
    for p in VAULT.rglob(target_name):
        if p.is_file():
            return p

    return None


def resolve_current_path(meta: dict) -> Path | None:
    return resolve_file_from_ref(meta.get("current"))


def resolve_current_text(meta: dict) -> str:
    path = resolve_current_path(meta)
    if path and path.exists() and path.suffix == ".md":
        _, body = read_frontmatter(path)
        return body
    return ""


def gather_pinned_files(meta: dict):
    pinned = meta.get("pinned_files") or []
    paths = []
    for rel in pinned:
        p = resolve_file_from_ref(rel)
        if p and p.exists():
            paths.append(p)
    return paths


def expand_embeds_and_gather_media(raw_text: str):
    discovered_media = []

    def _embed_replacer(match):
        inner = match.group(1).split("|")[0].strip()
        p = resolve_file_from_ref(inner)
        if p and p.exists():
            if p.suffix.lower() in IMAGE_EXTS:
                if p not in discovered_media:
                    discovered_media.append(p)
                return match.group(0)
            elif p.suffix.lower() == ".md":
                _, body = read_frontmatter(p)
                return f"\n--- [Вставка: {inner}] ---\n{body}\n--- [Конец вставки] ---\n"
        return match.group(0)

    expanded_text = EMBED_RE.sub(_embed_replacer, raw_text)
    return expanded_text, discovered_media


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


# region In-Place Draft Management & Routing
def get_all_drafts() -> list[Path]:
    """Находит все драфты по всему хранилищу."""
    drafts = []
    for p in VAULT.rglob("draft_*.md"):
        if DRAFT_FILENAME_RE.match(p.name):
            drafts.append(p)
    return sorted(drafts, key=lambda p: int(DRAFT_FILENAME_RE.match(p.name).group(1)))


def get_next_global_draft_num() -> int:
    """Определяет следующий сквозной номер черновика по всему хранилищу."""
    drafts = get_all_drafts()
    if not drafts:
        return 1
    max_num = max(int(DRAFT_FILENAME_RE.match(p.name).group(1)) for p in drafts)
    return max_num + 1


def get_chapter_canon_text(chapter_dir: Path) -> str:
    """Возвращает текст канонической версии главы (если в папке есть файл с canon: true)."""
    if not chapter_dir.exists() or not chapter_dir.is_dir():
        return ""
    for p in sorted(chapter_dir.glob("v*.md")):
        try:
            meta, body = read_frontmatter(p)
            if meta.get("canon") is True:
                return body
        except Exception:
            continue
    return ""


def resolve_next_chapter_dir() -> Path:
    """
    Находит номер следующей главы, опираясь строго на наличие канона.
    Пустые папки и папки только с черновиками игнорируются.
    """
    if not CHAPTERS_DIR.exists():
        CHAPTERS_DIR.mkdir(parents=True, exist_ok=True)
        return CHAPTERS_DIR / "1"

    canon_chapter_nums = []
    for d in CHAPTERS_DIR.iterdir():
        if not d.is_dir():
            continue
        m = re.search(r"(\d+)", d.name)
        if m and get_chapter_canon_text(d):
            canon_chapter_nums.append(int(m.group(1)))

    next_num = (max(canon_chapter_nums) + 1) if canon_chapter_nums else 1
    target = CHAPTERS_DIR / str(next_num)
    target.mkdir(parents=True, exist_ok=True)
    return target


def determine_draft_target_dir(mode: str, current_path: Path | None) -> Path:
    """
    Определяет целевую директорию для сохранения черновика:
    - new без current: новая папка главы (chapters/<next>/)
    - new с current: папка целевой главы
    - lore: всегда папка lore/
    - edit / dialog: папка целевого файла
    """
    if mode == "new":
        if current_path and current_path.exists():
            return current_path.parent
        return resolve_next_chapter_dir()
    elif mode == "lore":
        return LORE_DIR
    elif current_path and current_path.exists():
        return current_path.parent
    return CHAPTERS_DIR / "misc"


def write_in_place_draft(target_dir: Path, text: str, mode: str) -> Path:
    """Создает черновик прямо в целевой папке со сквозным номером."""
    target_dir.mkdir(parents=True, exist_ok=True)
    draft_num = get_next_global_draft_num()
    draft_path = target_dir / f"draft_{draft_num}.md"

    meta = {
        "draft_id": draft_num,
        "mode": mode,
        "generated_at": datetime.now().isoformat(timespec="seconds")
    }
    write_with_frontmatter(draft_path, meta, text.strip())
    return draft_path


def find_draft_by_id(draft_id: int) -> Path | None:
    target_name = f"draft_{draft_id}.md"
    for p in VAULT.rglob(target_name):
        if p.is_file():
            return p
    return None


def save_draft_to_canon(draft_path: Path) -> Path:
    """
    Сохраняет черновик в канон на основе его местоположения.
    НЕ трогает input.md.
    """
    meta, body = read_frontmatter(draft_path)
    parent = draft_path.parent

    # 1. Если черновик внутри lore/ — создаем или обновляем атомарную заметку
    if LORE_DIR in parent.parents or parent == LORE_DIR:
        title_match = TITLE_H1_RE.search(body)
        if title_match:
            raw_title = title_match.group(1).strip()
            # Убираем спецсимволы, недопустимые в именах файлов
            safe_title = re.sub(r'[\\/*?:"<>|]', "", raw_title)
            final_file = parent / f"{safe_title}.md"
        else:
            final_file = parent / f"lore_entry_{datetime.now().strftime('%Y%m%d_%H%M%S')}.md"

        final_meta = {
            "canon": True,
            "updated_at": datetime.now().isoformat(timespec="seconds")
        }
        write_with_frontmatter(final_file, final_meta, body)
        draft_path.unlink(missing_ok=True)
        return final_file

    # 2. Если черновик внутри главы (chapters/) — используем каноническое версионирование vN
    existing_versions = sorted(
        parent.glob("v*.md"),
        key=lambda p: int(p.stem[1:]) if p.stem[1:].isdigit() else 0
    )

    next_v = 1
    if existing_versions:
        last_v_num = existing_versions[-1].stem[1:]
        if last_v_num.isdigit():
            next_v = int(last_v_num) + 1

        # Снимаем canon со всех предыдущих версий в этой папке
        for old_file in existing_versions:
            try:
                m_old, b_old = read_frontmatter(old_file)
                if m_old.get("canon") is True:
                    m_old["canon"] = False
                    write_with_frontmatter(old_file, m_old, b_old)
            except Exception:
                pass

    final_file = parent / f"v{next_v}.md"
    final_meta = {
        "canon": True,
        "created_at": datetime.now().isoformat(timespec="seconds"),
        "version": next_v
    }
    write_with_frontmatter(final_file, final_meta, body)
    draft_path.unlink(missing_ok=True)
    return final_file
# endregion


def to_callout(tag: str, title: str, text: str) -> str:
    lines = [f"> [!{tag.upper()}] {title}".rstrip()]
    for line in text.strip().splitlines():
        lines.append(f"> {line}" if line else ">")
    return "\n".join(lines)


def parse_focus_and_text(raw_text: str):
    m_dialog = FOCUS_CALLOUT_RE.search(raw_text)
    if m_dialog:
        target = m_dialog.group(1)
        return raw_text, target, target

    m_text = FOCUS_TEXT_RE.search(raw_text)
    if m_text:
        target_with_markers = m_text.group(0)
        focus_snippet = m_text.group(1)
        clean_text = raw_text.replace(target_with_markers, focus_snippet, 1)
        return clean_text, focus_snippet, target_with_markers

    return raw_text, raw_text, raw_text


def _resolve_localized_path(
    entry: str | dict | None,
    lang: str,
    base_dir: Path,
    default_lang: str = "ru"
) -> Path | None:
    """
    Универсальный резолвер путей к файлам с поддержкой мультиязычности.
    Принимает либо строку с именем файла, либо словарь вида {'ru': 'file_ru.md', 'en': 'file_en.md'}.
    При отсутствии целевого языка откатывается на default_lang или первый доступный вариант.
    """
    if not entry:
        return None

    filename = None
    if isinstance(entry, str):
        filename = entry
    elif isinstance(entry, dict):
        filename = entry.get(lang) or entry.get(default_lang) or next(iter(entry.values()), None)

    if not filename:
        return None

    target_path = base_dir / Path(filename).name
    return target_path if target_path.exists() else None


def _resolve_localized_path(
    entry: str | dict | None,
    lang: str,
    base_dir: Path,
    default_lang: str = "ru"
) -> Path | None:
    """
    Универсальный резолвер путей к файлам промптов, стилей и тонов с поддержкой мультиязычности.
    Принимает либо строку с именем файла, либо словарь вида {'ru': 'file_ru.md', 'en': 'file_en.md'}.
    При отсутствии целевого языка откатывается на default_lang или первый доступный вариант в словаре.
    """
    if not entry:
        return None

    filename = None
    if isinstance(entry, str):
        filename = entry
    elif isinstance(entry, dict):
        filename = entry.get(lang) or entry.get(default_lang) or next(iter(entry.values()), None)

    if not filename:
        return None

    target_path = base_dir / Path(filename).name
    return target_path if target_path.exists() else None


def load_prompt_recipe(mode: str, style_key: str = "default", lang: str = "ru", tone_key: str = ""):
    """
    Загружает и собирает рецепт промпта строго по декларативным плейсхолдерам:
    1. Находит файл режима через универсальный резолвер.
    2. {{STYLE_RULES}} -> содержимое выбранного стиля (или чистая строка).
    3. {{TONE_RULES}}  -> содержимое выбранного тона (или чистая строка).
    4. {{LANG_RULES}}  -> содержимое правил языка (или чистая строка).
    Система не генерирует заголовки в коде и ничего не дописывает в конец промпта.
    """
    registry = read_prompts_registry()
    default_lang = get_available_languages()[0]

    # 1. Разрешение файла режима
    mode_entry = registry.get("modes", {}).get(mode)
    if not mode_entry:
        raise FileNotFoundError(f"Режим '{mode}' не зарегистрирован в prompts.yaml")

    prompt_file = _resolve_localized_path(mode_entry, lang, PROMPTS_DIR, default_lang)
    if not prompt_file:
        raise FileNotFoundError(f"Файл промпта для режима '{mode}' (язык: '{lang}') не найден на диске")

    meta, system_instruction = read_frontmatter(prompt_file)

    version_match = PROMPT_VERSION_RE.match(system_instruction)
    prompt_version = version_match.group(1) if version_match else "unversioned"
    if version_match:
        system_instruction = system_instruction[version_match.end():]

    # 2. Декларативная замена {{STYLE_RULES}}
    if "{{STYLE_RULES}}" in system_instruction:
        style_entry = registry.get("styles", {}).get(style_key)
        if not style_entry and style_key != "default":
            style_entry = registry.get("styles", {}).get("default")

        style_file = _resolve_localized_path(style_entry, lang, STYLES_DIR, default_lang)
        style_text = style_file.read_text(encoding="utf-8").strip() if style_file else ""
        system_instruction = system_instruction.replace("{{STYLE_RULES}}", style_text)

    # 3. Декларативная замена {{TONE_RULES}}
    if "{{TONE_RULES}}" in system_instruction:
        clean_tone = str(tone_key or "").strip()
        tone_text = ""
        if clean_tone:
            tone_entry = registry.get("tones", {}).get(clean_tone) or f"{clean_tone}.md"
            tone_file = _resolve_localized_path(tone_entry, lang, TONES_DIR, default_lang)
            tone_text = tone_file.read_text(encoding="utf-8").strip() if tone_file else ""

        system_instruction = system_instruction.replace("{{TONE_RULES}}", tone_text)

    # 4. Декларативная замена {{LANG_RULES}}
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


def log_generation(log_data: dict) -> None:
    try:
        LOGS_DIR.mkdir(parents=True, exist_ok=True)
        log_file = LOGS_DIR / "generation_log.jsonl"
        with open(log_file, "a", encoding="utf-8") as f:
            f.write(json.dumps(log_data, ensure_ascii=False) + "\n")
    except Exception:
        pass  # Ошибка записи в лог не должна останавливать основную работу