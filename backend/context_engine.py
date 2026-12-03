import json
import math
import threading
from pathlib import Path
from typing import Any

import prompts
import vault
from errors import UnknownModeError

RESERVED_CONTEXT_KEYS = {"current", "focus", "history", "pinned"}
_MAX_CACHE_ENTRIES = 2048

_CACHE_LOCK = threading.Lock()
# Кэш канонических файлов: (abs_path, mtime_ns, size) -> (is_canon, utf8_byte_len)
_FILE_CANON_CACHE: dict[tuple[str, int, int], tuple[bool, int]] = {}
# Кэш оценки медиафайлов: (abs_path, mtime_ns, size, model) -> tokens
_MEDIA_TOKEN_CACHE: dict[tuple[str, int, int, str], int] = {}


def invalidate_vault_cache(vault_path: Path | str | None = None) -> None:
    """Сбрасывает кэш файлов конкретного волта (или весь кэш, если путь не передан)."""
    prefix = str(Path(vault_path).resolve()) if vault_path else None
    with _CACHE_LOCK:
        if not prefix:
            _FILE_CANON_CACHE.clear()
            _MEDIA_TOKEN_CACHE.clear()
            return
        for k in [key for key in _FILE_CANON_CACHE if key[0].startswith(prefix)]:  del _FILE_CANON_CACHE[k]
        for k in [key for key in _MEDIA_TOKEN_CACHE if key[0].startswith(prefix)]: del _MEDIA_TOKEN_CACHE[k]


def estimate_text_tokens(text: str) -> int:
    """
    Калиброванная оценка токенов по длине UTF-8 байт (учитывает и латиницу, и кириллицу/UTF-8).
    Единая формула для бэкенда и клиента, чтобы дельта при вводе текста совпадала без скачков.
    """
    if not text: return 0
    return max(1, math.ceil(len(text.encode("utf-8")) / 3.7))


def estimate_media_tokens(path: Path, model: str = "") -> int:
    """
    Оценивает стоимость прикреплённого медиафайла/PDF с кэшированием по (mtime_ns, size, model).
    Фундамент под будущий вызов Gemini count_tokens для бинарных вложений.
    """
    try:
        resolved = path.resolve()
        st = resolved.stat()
    except OSError: return 0

    cache_key = (str(resolved), st.st_mtime_ns, st.st_size, model or "")
    with _CACHE_LOCK:
        if cache_key in _MEDIA_TOKEN_CACHE: return _MEDIA_TOKEN_CACHE[cache_key]

    ext = path.suffix.lower()
    if ext == ".pdf":
        # Грубая оценка PDF без парсинга страниц (~1 токен на 60 байт файла, минимум 258)
        tokens = max(258, math.ceil(st.st_size / 60))
    else:
        # Базовая стоимость одного изображения в Gemini (стандартный тайл)
        tokens = 258

    with _CACHE_LOCK:
        if len(_MEDIA_TOKEN_CACHE) >= _MAX_CACHE_ENTRIES: _MEDIA_TOKEN_CACHE.clear()
        _MEDIA_TOKEN_CACHE[cache_key] = tokens
    return tokens


def load_chat_history(chat_path: Path | None) -> list[dict]:
    """Читает нативный список ходов [{role, text}] из файла чата."""
    if not chat_path or not chat_path.exists(): return []
    raw = chat_path.read_text(encoding="utf-8").strip()
    if not raw: return []
    try:
        data = json.loads(raw)
        if not isinstance(data, list): return []
        return [
            {"role": m["role"], "text": str(m.get("text") or "")}
            for m in data
            if isinstance(m, dict) and m.get("role") in ("user", "model")
            ]
    except json.JSONDecodeError: return []


def _iter_canon_candidates(ctx: vault.VaultContext, folder: Path, exts: tuple[str, ...] = (".md",)) -> list[Path]:
    """Возвращает отсортированный список файлов-кандидатов по правилам раздела (sequence или wiki)."""
    if not folder.exists(): return []
    exts_lower = {e.lower() for e in exts}

    if vault.get_structure_for_path(ctx, folder) == "sequence":
        chapter_dirs: list[tuple[int, Path]] = []
        for entry in folder.iterdir():
            if not entry.is_dir() or entry.name.startswith("."): continue
            num = vault.parse_sequence_dir_name(entry.name)
            if num is not None: chapter_dirs.append((num, entry))
        chapter_dirs.sort(key=lambda pair: (pair[0], pair[1].name))

        candidates: list[Path] = []
        for _, ch_dir in chapter_dirs:
            direct_files = [
                p for p in ch_dir.iterdir()
                if vault.is_visible_file(ctx, p) and p.suffix.lower() in exts_lower
                ]
            candidates.extend(sorted(direct_files, key=lambda p: vault.natural_key(p, ch_dir)))
        return candidates

    return [
        p for p in sorted(folder.rglob("*"), key=lambda p: vault.natural_key(p, folder))
        if vault.is_visible_file(ctx, p) and p.suffix.lower() in exts_lower
        ]


def _get_cached_canon_bytes(ctx: vault.VaultContext, path: Path) -> tuple[bool, int]:
    """Возвращает (is_canon, utf8_byte_len тега <file>) из кэша по (mtime_ns, size)."""
    try:
        resolved = path.resolve()
        st = resolved.stat()
    except OSError:
        return False, 0

    cache_key = (str(resolved), st.st_mtime_ns, st.st_size)
    with _CACHE_LOCK:
        cached = _FILE_CANON_CACHE.get(cache_key)
    if cached is not None: return cached

    meta, body = vault.read_frontmatter(path)
    canon_flag = vault.is_canon(meta)
    byte_len = 0
    if canon_flag:
        rel = path.relative_to(ctx.vault_path).as_posix()
        byte_len = len(f'<file path="{rel}">\n{body}\n</file>'.encode("utf-8"))

    with _CACHE_LOCK:
        if len(_FILE_CANON_CACHE) >= _MAX_CACHE_ENTRIES: _FILE_CANON_CACHE.clear()
        _FILE_CANON_CACHE[cache_key] = (canon_flag, byte_len)
    return canon_flag, byte_len


def _estimate_folder_canon_bytes(ctx: vault.VaultContext, folder: Path, exclude_path: Path | None = None) -> int:
    """Подсчитывает итоговый UTF-8 размер канона папки с обёрточным тегом (без чтения неизменённых файлов)."""
    resolved_exclude = exclude_path.resolve() if exclude_path else None
    total_bytes = 0
    count = 0
    for p in _iter_canon_candidates(ctx, folder):
        if resolved_exclude and p.resolve() == resolved_exclude: continue
        is_c, b_len = _get_cached_canon_bytes(ctx, p)
        if not is_c: continue
        total_bytes += b_len
        count += 1
    if count > 1: total_bytes += 2 * (count - 1)  # Разделитель "\n\n" между <file> блоками
    return total_bytes


def build_generation_contexts(ctx: vault.VaultContext, plan: dict) -> tuple[str, str, list[Path], list[dict]]:
    """Собирает пассивный фон, активный контекст задачи, список медиафайлов и нативную историю чата."""
    required_context = plan["required_context"]
    current_path = plan["current_path"]
    exclude_cur = current_path if ("current" in required_context or "history" in required_context) else None

    bg_blocks = []
    for ctx_key in required_context:
        if ctx_key in RESERVED_CONTEXT_KEYS: continue
        folder_path = ctx.resolve_subpath(ctx_key)
        folder_text = vault.read_folder_canon(ctx, folder_path, exclude_path=exclude_cur).strip()
        if folder_text: bg_blocks.append(f"<canonical_{ctx_key}>\n{folder_text}\n</canonical_{ctx_key}>")

    history_messages = load_chat_history(current_path) if "history" in required_context else []
    if plan.get("truncate_from") is not None: history_messages = history_messages[:plan["truncate_from"]]

    active_blocks = []
    if "current" in required_context and plan.get("current_text"):
        label = current_path.relative_to(ctx.vault_path).as_posix() if current_path else "current"
        active_blocks.append(f'<current_scene path="{label}">\n{plan["current_text"]}\n</current_scene>')

    if plan.get("agenda"): active_blocks.append(f"<agenda>\n{plan['agenda']}\n</agenda>")
    if plan.get("focus_slots"): active_blocks.append(f"<target_fragments>\n{prompts.pack_slots_for_llm(plan['focus_slots'])}\n</target_fragments>")

    media_paths: list[Path] = []
    if "pinned" in required_context:
        for p in vault.gather_pinned_files(ctx, {"pinned_files": plan.get("pinned_files", [])}):
            if p.suffix.lower() in vault.IMAGE_EXTS and p not in media_paths:
                media_paths.append(p)
            elif p.suffix.lower() in (".md", ".txt"):
                _, p_body = vault.read_frontmatter(p)
                rel = p.relative_to(ctx.vault_path).as_posix()
                active_blocks.append(f'<pinned_file path="{rel}">\n{p_body}\n</pinned_file>')

    return "\n\n".join(bg_blocks), "\n\n".join(active_blocks), media_paths, history_messages


def calculate_context_tokens(ctx: vault.VaultContext, meta: dict[str, Any], user_text: str = "") -> dict[str, Any]:
    """
    Вычисляет оценку токенов контекста для текущего состояния редактора/режима.
    Возвращает раздельную базу для мгновенного локального пересчёта дельты на фронтенде.
    """
    mode = prompts.fm_str(meta.get("mode"), prompts.get_default_mode())
    active_params = {k: prompts.fm_str(meta.get(k)) for k in prompts.get_params_config()}
    try:
        prompt_meta, system_instruction = prompts.load_prompt_recipe(mode=mode, params=active_params)
    except FileNotFoundError as e:
        raise UnknownModeError(mode) from e

    mode_settings = dict(prompt_meta.get("settings", {}))
    output_type = prompt_meta.get("output", "draft")
    new_if_empty = mode_settings.get("new_if_empty", False)
    required_context = prompt_meta.get("context", [])
    has_focus_context = "focus" in required_context
    focus_type = mode_settings.get("focus_type", "text")
    model = prompts.fm_str(meta.get("model"))

    current_path = vault.resolve_file_from_ref(ctx, meta.get("current"))
    raw_current_body = ""
    current_text = ""
    focus_slots: list[dict] = []

    needs_cur = bool(
        current_path
        and current_path.exists()
        and current_path.suffix.lower() == ".md"
        and ("current" in required_context or has_focus_context or (new_if_empty and output_type != "chat"))
        )
    if needs_cur:
        _, raw_current_body = vault.read_frontmatter(current_path)
        current_text = raw_current_body
        if has_focus_context and current_text: current_text, focus_slots = prompts.extract_focus_slots(current_text, focus_type=focus_type)

    exclude_cur = current_path if ("current" in required_context or "history" in required_context) else None

    bg_bytes = 0
    bg_block_count = 0
    for ctx_key in required_context:
        if ctx_key in RESERVED_CONTEXT_KEYS: continue
        folder_path = ctx.resolve_subpath(ctx_key)
        inner_bytes = _estimate_folder_canon_bytes(ctx, folder_path, exclude_path=exclude_cur)
        if inner_bytes > 0:
            wrapper_len = len(f"<canonical_{ctx_key}>\n\n</canonical_{ctx_key}>".encode("utf-8"))
            bg_bytes += inner_bytes + wrapper_len
            bg_block_count += 1
    if bg_block_count > 1: bg_bytes += 2 * (bg_block_count - 1)

    bg_tokens = math.ceil(bg_bytes / 3.7) if bg_bytes > 0 else 0
    if bg_tokens > 0:
        ack_text = prompts.get_ack_message(active_params.get("lang", ""))
        bg_tokens += estimate_text_tokens(ack_text)

    raw_truncate = meta.get("truncate_from")
    try:
        truncate_from = int(raw_truncate) if raw_truncate is not None and int(raw_truncate) >= 0 else None
    except (TypeError, ValueError):
        truncate_from = None

    history_messages = load_chat_history(current_path) if "history" in required_context else []
    if truncate_from is not None: history_messages = history_messages[:truncate_from]
    history_tokens = sum(estimate_text_tokens(m["text"]) + 4 for m in history_messages)

    pinned_text_blocks: list[str] = []
    media_paths: list[Path] = []
    if "pinned" in required_context:
        for p in vault.gather_pinned_files(ctx, {"pinned_files": prompts.fm_list(meta.get("pinned_files"))}):
            if p.suffix.lower() in vault.IMAGE_EXTS and p not in media_paths:
                media_paths.append(p)
            elif p.suffix.lower() in (".md", ".txt"):
                _, p_body = vault.read_frontmatter(p)
                rel = p.relative_to(ctx.vault_path).as_posix()
                pinned_text_blocks.append(f'<pinned_file path="{rel}">\n{p_body}\n</pinned_file>')

    pinned_text_tokens = estimate_text_tokens("\n\n".join(pinned_text_blocks)) if pinned_text_blocks else 0
    pinned_media_tokens = sum(estimate_media_tokens(p, model) for p in media_paths)

    current_parts: list[str] = []
    if "current" in required_context and current_text:
        label = current_path.relative_to(ctx.vault_path).as_posix() if current_path else "current"
        current_parts.append(f'<current_scene path="{label}">\n{current_text}\n</current_scene>')
    if focus_slots: current_parts.append(f"<target_fragments>\n{prompts.pack_slots_for_llm(focus_slots)}\n</target_fragments>")
    current_file_tokens = estimate_text_tokens("\n\n".join(current_parts)) if current_parts else 0
    current_raw_tokens = estimate_text_tokens(raw_current_body) if current_file_tokens > 0 else 0

    system_tokens = estimate_text_tokens(system_instruction)
    static_tokens = system_tokens + bg_tokens + history_tokens + pinned_text_tokens + pinned_media_tokens

    agenda = prompts.fm_str(meta.get("agenda"))
    agenda_tokens = estimate_text_tokens(f"<agenda>\n{agenda}\n</agenda>") if agenda else 0
    has_active_context = bool(current_parts or pinned_text_blocks)

    clean_user = (user_text or "").strip()
    if clean_user:
        prompt_payload = f"<task>\n{clean_user}\n</task>" if (has_active_context or agenda_tokens > 0) else clean_user
        prompt_tokens = estimate_text_tokens(prompt_payload)
    else:
        prompt_tokens = 0

    total_tokens = static_tokens + current_file_tokens + agenda_tokens + prompt_tokens
    return {
        "total_tokens": total_tokens,
        "static_tokens": static_tokens,
        "current_file_tokens": current_file_tokens,
        "current_raw_tokens": current_raw_tokens,
        "has_active_context": has_active_context,
        "uses_current": "current" in required_context,
        "uses_focus": has_focus_context,
        "breakdown": {
            "system": system_tokens,
            "background": bg_tokens,
            "history": history_tokens,
            "current": current_file_tokens,
            "pinned_text": pinned_text_tokens,
            "pinned_media": pinned_media_tokens,
            "agenda": agenda_tokens,
            "prompt": prompt_tokens,
        },
    }