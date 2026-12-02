import re
import math
from typing import Any
from pathlib import Path
from functools import lru_cache
import yaml


#region blue Regex & Constants
FRONTMATTER_RE = re.compile(r"^---\s*\n((?:.*?\n)?)---\s*\n?(.*)$", re.DOTALL)
FOCUS_TEXT_RE = re.compile(r"==(.*?)==", re.DOTALL)
FOCUS_CALLOUT_RE = re.compile(r'(> \[!FOCUS\][^\n]*(?:\n|$)(?:>.*(?:\n|$))*)', re.MULTILINE)
SCRATCHPAD_TAGS = ("analysis", "thought", "scratchpad", "think", "reasoning")
CLEAN_SCRATCHPAD_RE = re.compile(rf"<({'|'.join(SCRATCHPAD_TAGS)})>.*?</\1>", re.DOTALL | re.IGNORECASE)
SLOT_UNPACK_RE = re.compile(r"<<<SLOT_(\d+)>>>(.*?)<<<END_SLOT_\1>>>", re.DOTALL)

PROMPTS_DIR = Path(__file__).resolve().parent.parent / "prompts"
PROMPTS_YAML_FILE = PROMPTS_DIR / "prompts.yaml"
#endregion blue


#region peach Frontmatter
def parse_frontmatter(text: str) -> tuple[dict, str]:
    m = FRONTMATTER_RE.match(text)
    if not m: return {}, text
    meta_raw, body = m.groups()

    try:
        meta = yaml.safe_load(meta_raw)
        if not isinstance(meta, dict): meta = {}
    except yaml.YAMLError as err: meta = {"_yaml_error": str(err)}

    return meta, body.strip("\n")


def fm_str(val: Any, default: str = "") -> str:
    """Адаптирует любое валидное YAML-значение к строке (из списка берёт первый непустой элемент)."""
    if val is None or isinstance(val, (bool, dict)): return default
    if isinstance(val, list):
        for item in val:
            s = fm_str(item)
            if s: return s
        return default
    return str(val).strip() or default


def fm_list(val: Any) -> list[str]:
    """Адаптирует любое валидное YAML-значение (список или одиночную строку) к списку непустых строк."""
    if isinstance(val, list):
        out = []
        for item in val:
            s = fm_str(item)
            if s: out.append(s)
        return out
    s = fm_str(val)
    return [s] if s else []


def fm_float(val: Any, default: float) -> float:
    """Адаптирует YAML-значение (число, строку с точкой/запятой, список) к float с безопасным фолбэком."""
    s = fm_str(val).replace(",", ".", 1)
    if not s: return default
    try:
        num = float(s)
        return num if math.isfinite(num) else default
    except ValueError:
        return default
#endregion peach


#region blue Prompts Management
@lru_cache(maxsize=1)
def read_prompts_registry() -> dict:
    """Читаем prompts.yaml. Кэшируется в памяти через lru_cache."""
    if not PROMPTS_YAML_FILE.exists(): raise FileNotFoundError(f"Критический конфигурационный файл не найден: {PROMPTS_YAML_FILE}")
    data = yaml.safe_load(PROMPTS_YAML_FILE.read_text(encoding="utf-8"))
    if not isinstance(data, dict): raise ValueError(f"Некорректная структура файла {PROMPTS_YAML_FILE}: ожидался словарь (YAML mapping)")
    return data


def get_params_config() -> dict:
    """Возвращает декларацию всех параметров из секции params в prompts.yaml."""
    params = read_prompts_registry().get("params")
    return params if isinstance(params, dict) else {}


def get_base_models() -> list[str]:
    raw = read_prompts_registry().get("models")
    if isinstance(raw, list): return [str(m).strip() for m in raw if str(m).strip()]
    return []

def get_default_model() -> str:
    models = get_base_models()
    return models[0] if models else ""

def get_default_temperature(fallback: float = 1.0) -> float:
    schema = read_prompts_registry().get("input_schema")
    if isinstance(schema, dict) and schema.get("temperature") is not None:
        try: return float(schema["temperature"])
        except (TypeError, ValueError): pass
    return fallback


@lru_cache(maxsize=1)
def get_thinking_levels() -> list[str]:
    """Читает доступные уровни ThinkingLevel из google-genai SDK (+ 'default')."""
    from google.genai import types as genai_types

    levels = ["default"]
    thinking_enum = getattr(genai_types, "ThinkingLevel", None)
    if thinking_enum:
        for member in thinking_enum:
            if "UNSPECIFIED" not in member.name: levels.append(member.name.lower())
    return levels


def get_available_options(param_key: str) -> list[str]:
    """Возвращает доступные значения для 'mode', 'model' или параметра из params строго по prompts.yaml."""
    reg = read_prompts_registry()
    if param_key == "mode":
        modes = reg.get("modes")
        return list(modes.keys()) if isinstance(modes, dict) else []
    if param_key == "model":
        return get_base_models()

    cfg = get_params_config().get(param_key)
    if not isinstance(cfg, dict): return []

    opts = cfg.get("options")
    if isinstance(opts, dict): return list(opts.keys())
    if isinstance(opts, list): return [str(x).strip() for x in opts if str(x).strip()]

    folder_name = str(cfg.get("dir") or "").strip()
    if folder_name:
        folder = PROMPTS_DIR / folder_name
        if folder.is_dir(): return [p.stem for p in sorted(folder.iterdir()) if p.is_file() and p.suffix.lower() == ".md"]
    return []


def _get_file_path(filename: str | None, base_dir: Path) -> Path | None:
    if not filename: return None
    target_path = base_dir / Path(str(filename)).name
    return target_path if target_path.is_file() else None


def _read_rule(filename: str | None, base_dir: Path) -> str:
    file_path = _get_file_path(filename, base_dir)
    return file_path.read_text(encoding="utf-8").strip() if file_path else ""


def load_prompt_recipe(mode: str, params: dict | None = None):
    """Собирает системную инструкцию режима строго по секциям modes и params из prompts.yaml."""
    registry = read_prompts_registry()

    mode_entry = registry.get("modes", {}).get(mode)
    if not mode_entry: raise FileNotFoundError(f"Режим '{mode}' не зарегистрирован в prompts.yaml")
    if not isinstance(mode_entry, dict) or "file" not in mode_entry: raise ValueError(f"Режим '{mode}' в prompts.yaml некорректен: отсутствует обязательное поле 'file'")

    prompt_file = _get_file_path(mode_entry["file"], PROMPTS_DIR)
    if not prompt_file: raise FileNotFoundError(f"Файл промпта для режима '{mode}' не найден на диске ({mode_entry['file']})")

    instruction = prompt_file.read_text(encoding="utf-8").lstrip("\ufeff").strip()

    active_params = params or {}
    for param_key, cfg in get_params_config().items():
        if not isinstance(cfg, dict): continue
        placeholder = cfg.get("placeholder")
        if not placeholder or placeholder not in instruction: continue

        selected = resolve_param_value(param_key, active_params.get(param_key, ""))

        snippet = ""
        folder_name = str(cfg.get("dir") or "").strip()
        if selected and folder_name:
            opts_map = cfg.get("options")
            filename = opts_map.get(selected) if isinstance(opts_map, dict) else f"{selected}.md"
            if not filename: filename = f"{selected}.md"
            snippet = _read_rule(filename, PROMPTS_DIR / folder_name)

        instruction = instruction.replace(placeholder, snippet)

    meta = {k: v for k, v in mode_entry.items() if k != "file"}
    return meta, instruction.strip()


def get_root_modes() -> dict[str, dict]:
    """Возвращает корневые режимы (без parent) строго по prompts.yaml."""
    modes = read_prompts_registry().get("modes", {})
    if not isinstance(modes, dict): return {}
    return {k: v for k, v in modes.items() if isinstance(v, dict) and not v.get("parent")}


def get_section_folders() -> list[str]:
    """Возвращает уникальный список папок разделов (target_folder) из корневых режимов."""
    folders: list[str] = []
    for mode_cfg in get_root_modes().values():
        tf = str(mode_cfg.get("target_folder") or "").strip()
        if tf and tf not in folders: folders.append(tf)
    return folders


def get_default_mode() -> str:
    """Возвращает первый корневой режим из prompts.yaml."""
    root_modes = get_root_modes()
    if root_modes: return next(iter(root_modes))
    modes = read_prompts_registry().get("modes", {})
    return next(iter(modes), "") if isinstance(modes, dict) else ""
# endregion blue


#region peach Focus & Slots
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

        slots.append({"id": slot_id, "placeholder": placeholder, "content": content.strip()})
        last_idx = end
        slot_id += 1

    template_parts.append(raw_text[last_idx:])
    clean_template = "".join(template_parts)
    return clean_template, slots


def pack_slots_for_llm(slots: list[dict]) -> str:
    blocks = []
    for s in slots: blocks.append(f"<<<SLOT_{s['id']}>>>\n{s['content']}\n<<<END_SLOT_{s['id']}>>>")
    return "\n\n".join(blocks)


def strip_scratchpad(text: str, leading_only: bool = False) -> str:
    """Удаляет блоки размышлений (SCRATCHPAD_TAGS) по всему тексту или только подряд в самом начале."""
    if not leading_only: return CLEAN_SCRATCHPAD_RE.sub("", text).strip()

    cleaned = text.lstrip()
    while m := CLEAN_SCRATCHPAD_RE.match(cleaned): cleaned = cleaned[m.end():].lstrip()
    return cleaned.strip()


def unpack_slots_and_patch(clean_template: str, llm_response: str, slots: list[dict], keep_analysis: bool = False) -> str:
    replacements = {}

    for match in SLOT_UNPACK_RE.finditer(llm_response):
        s_id = int(match.group(1))
        raw_content = match.group(2)
        clean_content = raw_content.strip() if keep_analysis else strip_scratchpad(raw_content)
        replacements[s_id] = clean_content

    if not replacements and len(slots) == 1: replacements[slots[0]["id"]] = llm_response.strip() if keep_analysis else strip_scratchpad(llm_response)

    result_text = clean_template
    for s in slots:
        new_val = replacements.get(s["id"], s["content"])
        result_text = result_text.replace(s["placeholder"], new_val, 1)

    return result_text
#endregion peach


#region green Context Labels (LLM i18n)
ACK_MESSAGES: dict[str, str] = {
    "en": "Reference materials and context reviewed. Ready for the task.",
    "ru": "Справочные материалы и контекст изучены. Жду задачу.",
    "ua": "Довідкові матеріали та контекст вивчено. Чекаю на завдання.",
    }


def resolve_param_value(param_key: str, raw_value: Any = "") -> str:
    """Возвращает переданное значение параметра или разрешает его дефолт (включая 'auto') из prompts.yaml."""
    val = fm_str(raw_value)
    if val: return val
    cfg = get_params_config().get(param_key)
    if not isinstance(cfg, dict): return ""
    default_val = str(cfg.get("default") or "").strip()
    if default_val == "auto":
        opts = get_available_options(param_key)
        return opts[0] if opts else ""
    return default_val


def get_ack_message(lang: str = "") -> str:
    """Возвращает симулированное подтверждение модели под выбранный язык генерации."""
    resolved = resolve_param_value("lang", lang).lower()
    return ACK_MESSAGES.get(resolved, ACK_MESSAGES["en"])
#endregion green