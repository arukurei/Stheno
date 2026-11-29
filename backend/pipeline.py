import json
import asyncio
from pathlib import Path
from datetime import datetime

import vault
import prompts
import gemini
import locks
from errors import (
    SthenoError,
    ApiKeyMissingError,
    ModelMissingError,
    EmptyUserTextError,
    CurrentRequiredError,
    FocusMarkersNotFoundError,
    UnknownModeError,
    GeminiFatalError,
    )


#region mauve Core Generation Pipeline (CLI + Web)
def prepare_generation_plan(ctx: vault.VaultContext, meta: dict, user_text: str) -> dict:
    """
    Валидирует параметры генерации, загружает промпт-рецепт и вычисляет ключ блокировки
    до старта фонового потока.
    """
    settings_dict = gemini.read_settings(meta)
    if not settings_dict["api_key"]: raise ApiKeyMissingError()
    if not settings_dict["model"]:   raise ModelMissingError()

    mode = prompts.fm_str(meta.get("mode"), prompts.get_default_mode())
    active_params = {k: prompts.fm_str(meta.get(k)) for k in prompts.get_params_config()}

    try: prompt_meta, system_instruction = prompts.load_prompt_recipe(mode=mode, params=active_params)
    except FileNotFoundError as e: raise UnknownModeError(mode) from e

    mode_settings = dict(prompt_meta.get("settings", {}))
    structure = prompt_meta.get("structure", "sequence")
    target_folder = prompt_meta.get("target_folder", "")
    new_if_empty = mode_settings.get("new_if_empty", False)
    output_type = prompt_meta.get("output", "draft")

    clean_user_text = (user_text or "").strip()
    if not clean_user_text and not mode_settings.get("user_text_optional", False): raise EmptyUserTextError()

    required_context = prompt_meta.get("context", [])
    has_focus_context = "focus" in required_context
    current_path = vault.resolve_file_from_ref(ctx, meta.get("current"))

    if (not new_if_empty or has_focus_context) and (not current_path or not current_path.exists()): raise CurrentRequiredError(mode)

    is_new_chat = False
    if output_type == "chat" and (not current_path or not current_path.exists()):
        current_path = vault.resolve_next_chat_path(ctx, target_folder)
        is_new_chat = True

    raw_truncate = meta.get("truncate_from")
    try:
        truncate_from = int(raw_truncate) if raw_truncate is not None and int(raw_truncate) >= 0 else None
    except (TypeError, ValueError):
        truncate_from = None

    current_text = ""
    focus_slots = []
    focus_type = mode_settings.get("focus_type", "text")

    needs_cur = bool(current_path and current_path.exists() and current_path.suffix.lower() == ".md" and ("current" in required_context or has_focus_context or (new_if_empty and output_type != "chat")))
    if needs_cur: _, current_text = vault.read_frontmatter(current_path)

    if has_focus_context:
        current_text, focus_slots = prompts.extract_focus_slots(current_text, focus_type=focus_type)
        if not focus_slots:
            marker = "==фокус==" if focus_type == "text" else "> [!FOCUS]"
            raise FocusMarkersNotFoundError(current_path.name, marker)

    mode_settings["target_folder"] = target_folder
    target_key, lock_type = locks.resolve_lock_target(ctx=ctx, mode=mode, current_path=current_path, mode_settings=mode_settings)

    return {
        "settings_dict": settings_dict,
        "mode": mode,
        "params": active_params,
        "output_type": output_type,
        "keep_analysis": bool(mode_settings.get("analysis", False)),
        "system_instruction": system_instruction,
        "structure": structure,
        "target_folder": target_folder,
        "new_if_empty": new_if_empty,
        "user_text": clean_user_text,
        "current_path": current_path,
        "current_text": current_text,
        "focus_slots": focus_slots,
        "required_context": required_context,
        "target_key": target_key,
        "lock_type": lock_type,
        "is_new_chat": is_new_chat,
        "truncate_from": truncate_from,
        "pinned_files": prompts.fm_list(meta.get("pinned_files")),
        "agenda": prompts.fm_str(meta.get("agenda")),
        }


def _load_chat_history(chat_path: Path | None) -> list[dict]:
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


RESERVED_CONTEXT_KEYS = {"current", "focus", "history", "pinned"}


def _build_contexts(ctx: vault.VaultContext, plan: dict) -> tuple[str, str, list, list[dict]]:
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

    history_messages = _load_chat_history(current_path) if "history" in required_context else []
    if plan.get("truncate_from") is not None: history_messages = history_messages[:plan["truncate_from"]]

    active_blocks = []
    if "current" in required_context and plan["current_text"]:
        label = current_path.relative_to(ctx.vault_path).as_posix() if current_path else "current"
        active_blocks.append(f'<current_scene path="{label}">\n{plan["current_text"]}\n</current_scene>')

    if plan["agenda"]: active_blocks.append(f"<agenda>\n{plan['agenda']}\n</agenda>")
    if plan["focus_slots"]: active_blocks.append(f"<target_fragments>\n{prompts.pack_slots_for_llm(plan['focus_slots'])}\n</target_fragments>")

    media_paths = []
    if "pinned" in required_context:
        for p in vault.gather_pinned_files(ctx, {"pinned_files": plan["pinned_files"]}):
            if p.suffix.lower() in vault.IMAGE_EXTS and p not in media_paths:
                media_paths.append(p)
            elif p.suffix.lower() in (".md", ".txt"):
                _, p_body = vault.read_frontmatter(p)
                rel = p.relative_to(ctx.vault_path).as_posix()
                active_blocks.append(f'<pinned_file path="{rel}">\n{p_body}\n</pinned_file>')

    return "\n\n".join(bg_blocks), "\n\n".join(active_blocks), media_paths, history_messages


def _save_generation_output(ctx: vault.VaultContext, plan: dict, ai_text: str) -> tuple[str, str | None]:
    """Сохраняет результат генерации в чат, в текущий файл или новый черновик и возвращает (output_path, draft_id)."""
    output_type = plan["output_type"]
    current_path = plan["current_path"]
    target_folder = plan["target_folder"]
    keep_analysis = plan.get("keep_analysis", False)
    clean_ai = ai_text.strip() if keep_analysis else prompts.strip_scratchpad(ai_text, leading_only=True)

    if output_type == "chat":
        chat_file = current_path if (current_path and current_path.exists()) else vault.resolve_next_chat_path(ctx, target_folder)
        chat_file.parent.mkdir(parents=True, exist_ok=True)

        messages = _load_chat_history(chat_file)
        if plan.get("truncate_from") is not None: messages = messages[:plan["truncate_from"]]
        messages.append({"role": "user", "text": plan["user_text"]})
        messages.append({"role": "model", "text": clean_ai})
        chat_file.write_text(json.dumps(messages, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

        return chat_file.relative_to(ctx.vault_path).as_posix(), None

    if plan["new_if_empty"] and current_path and current_path.exists() and not plan["focus_slots"]:
        cur_meta, cur_body = vault.read_frontmatter(current_path)
        updated_text = f"{cur_body.strip()}\n\n{clean_ai}" if cur_body.strip() else clean_ai
        if cur_meta and "_yaml_error" not in cur_meta: vault.write_with_frontmatter(current_path, cur_meta, updated_text)
        else:                                          current_path.write_text(updated_text, encoding="utf-8")
        return current_path.relative_to(ctx.vault_path).as_posix(), None

    target_dir = vault.determine_draft_target_dir(
        ctx=ctx,
        structure=plan["structure"],
        target_folder=target_folder,
        new_if_empty=plan["new_if_empty"],
        current_path=current_path
        )
    final_text = (
        prompts.unpack_slots_and_patch(plan["current_text"], ai_text, plan["focus_slots"], keep_analysis=keep_analysis)
        if plan["focus_slots"] else clean_ai)

    draft_path = vault.write_in_place_draft(ctx, target_dir, final_text, plan["mode"])
    return draft_path.relative_to(ctx.vault_path).as_posix(), draft_path.stem.split("_")[-1]


def _persist_generation_logs(ctx: vault.VaultContext, settings_dict: dict, log_entry: dict, mode: str) -> None:
    """Синхронно сохраняет запись в generation_log.jsonl и снимок output.md."""
    vault.log_generation(ctx, log_entry)
    gemini.dump_output_snapshot(
        ctx=ctx,
        settings_dict=settings_dict,
        raw_text=log_entry["raw_response_text"],
        latency_ms=log_entry["latency_ms"],
        output_path=log_entry["output_path"],
        error=log_entry["error"],
        mode=mode,
        )


async def execute_generation(ctx: vault.VaultContext, plan: dict, lock_owner_id: str | None = None) -> dict:
    """
    Асинхронный конвейер генерации: неблокирующее чтение контекста,
    await к Gemini, запись результата, логирование и гарантированное снятие блокировки.
    """
    settings_dict = plan["settings_dict"]
    output_type = plan["output_type"]
    ack_text = prompts.get_ack_message(plan["params"].get("lang", ""))

    try:
        bg_ctx, active_ctx, media_paths, history_messages = await asyncio.to_thread(_build_contexts, ctx, plan)

        log_entry = {
            "timestamp": datetime.now().isoformat(timespec="seconds"),
            "mode": plan["mode"],
            "params": plan["params"],
            "model": settings_dict["model"],
            "temperature": settings_dict["temperature"],
            "system_instruction": plan["system_instruction"],
            "background_context": bg_ctx,
            "active_context": active_ctx,
            "user_text": plan["user_text"],
            "media_paths": [str(p) for p in media_paths],
            "raw_response_text": None,
            "latency_ms": 0,
            "error": None,
            "output_type": output_type,
            "output_path": None,
            }

        try:
            ai_out, latency_ms = await gemini.call_gemini(
                ctx=ctx,
                settings_dict=settings_dict,
                system_instruction=plan["system_instruction"],
                background_context=bg_ctx,
                active_context=active_ctx,
                user_text=plan["user_text"],
                media_paths=media_paths,
                history_messages=history_messages,
                mode=plan["mode"],
                ack_text=ack_text,
                )
            log_entry["raw_response_text"] = ai_out
            log_entry["latency_ms"] = latency_ms

            save_future = asyncio.ensure_future(asyncio.to_thread(_save_generation_output, ctx, plan, ai_out or ""))
            while not save_future.done():
                try: await asyncio.shield(save_future)
                except asyncio.CancelledError: pass
            output_path_str, draft_id = save_future.result()
            log_entry["output_path"] = output_path_str
        except asyncio.CancelledError:
            log_entry["error"] = "Cancelled by user"
            if plan.get("is_new_chat") and plan.get("current_path"): plan["current_path"].unlink(missing_ok=True)
            raise
        except SthenoError as e:
            log_entry["error"] = e.message
            if plan.get("is_new_chat") and plan.get("current_path"): plan["current_path"].unlink(missing_ok=True)
            raise
        except Exception as e:
            log_entry["error"] = str(e)
            if plan.get("is_new_chat") and plan.get("current_path"): plan["current_path"].unlink(missing_ok=True)
            raise GeminiFatalError(str(e)) from e
        finally:
            await asyncio.shield(asyncio.to_thread(_persist_generation_logs, ctx, settings_dict, log_entry, plan["mode"]))
    finally:
        locks.release_lock(str(ctx.vault_path), plan["target_key"], lock_owner_id)

    return {"output_type": output_type, "output_path": output_path_str, "draft_id": draft_id}
#endregion mauve