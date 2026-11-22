import json
import threading
from pathlib import Path
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor
from rich.markup import escape
from rich.table import Table

import ui
import vault
import prompts
import gemini
import locks
from settings import COLORS
from errors import (
    SthenoError,
    ResourceLockedError,
    ApiKeyMissingError,
    ModelMissingError,
    EmptyUserTextError,
    CurrentRequiredError,
    FocusMarkersNotFoundError,
    UnknownModeError,
    GeminiFatalError,
)


#region blue CLI Slot Execution & Progress Stack
class SlotState:
    def __init__(self, slot_id: int) -> None:
        self.slot_id = slot_id
        self.is_active: bool = False
        self.status: str = "IDLE" # IDLE, RUNNING, SUCCESS, ERROR
        self.message: str = ""
        self.transient_warning: str = ""  # Предупреждение о повторном клике без сброса флага is_active


class SlotExecutionManager:
    """Менеджер асинхронного выполнения задач генерации по слотам 1..3 (только для CLI)."""
    def __init__(self, max_workers: int = 3) -> None:
        self._lock = threading.Lock()
        self._max_workers = max_workers
        self._executor: ThreadPoolExecutor | None = None
        self.slots: dict[int, SlotState] = {i: SlotState(i) for i in (1, 2, 3)}

    def submit(self, fn, *args) -> None:
        with self._lock:
            if self._executor is None: self._executor = ThreadPoolExecutor(max_workers=self._max_workers, thread_name_prefix="stheno_slot")
            self._executor.submit(fn, *args)

    def is_running(self, slot_num: int) -> bool:
        """Проверяет строго физическую активность потока, исключая race condition."""
        with self._lock:
            state = self.slots.get(slot_num)
            return state.is_active if state else False

    def mark_running(self, slot_num: int, message: str) -> None:
        with self._lock:
            state = self.slots.get(slot_num)
            if state:
                state.is_active = True
                state.status = "RUNNING"
                state.message = message
                state.transient_warning = ""

    def set_warning_notice(self, slot_num: int, warning_text: str) -> None:
        """Выставляет временную плашку предупреждения, НЕ сбрасывая флаг is_active."""
        with self._lock:
            state = self.slots.get(slot_num)
            if state: state.transient_warning = warning_text

    def mark_finished(self, slot_num: int, status: str, message: str) -> None:
        """Атомарно переводит слот в финальное состояние и освобождает его."""
        with self._lock:
            state = self.slots.get(slot_num)
            if state:
                state.is_active = False
                state.status = status
                state.message = message
                state.transient_warning = ""

    def render_stack(self):
        """Отрисовывает компактный стек сообщений по всем активным слотам."""
        with self._lock:
            active_slots = [s for s in self.slots.values() if s.status != "IDLE"]
            if not active_slots: return None

            table = Table(box=None, pad_edge=False, show_header=False)
            table.add_column("Слот", style="bold", width=6)
            table.add_column("Сообщение", style="subtext")

            for s in active_slots:
                if s.is_active:
                    color = COLORS["mauve"]
                    msg = f"⏳ {s.message}"
                    warn = f" [{COLORS['yellow']}][⚠ {s.transient_warning}][/{COLORS['yellow']}]" if s.transient_warning else ""
                else:
                    color = COLORS["green"] if s.status == "SUCCESS" else COLORS["red"]
                    msg, warn = s.message, ""
                table.add_row(f"[{color}][{s.slot_id}][/{color}]", f"[{color}]{msg}[/{color}]{warn}")

            return ui.draw_box(table, border_color=COLORS["peach"], title=f"[bold {COLORS['peach']}]Стек задач[/bold {COLORS['peach']}]")

    def shutdown(self) -> None:
        with self._lock:
            if self._executor is not None: self._executor.shutdown(wait=False, cancel_futures=True)


TASK_MANAGER = SlotExecutionManager(max_workers=3)
#endregion blue


#region mauve Core Generation Pipeline (CLI + Web)
def prepare_generation_plan(ctx: vault.VaultContext, meta: dict, user_text: str, allow_env: bool = False) -> dict:
    """
    Валидирует параметры генерации, загружает промпт-рецепт и вычисляет ключ блокировки
    до старта фонового потока (используется и в CLI, и в FastAPI).
    """
    settings_dict = gemini.read_settings(meta, ctx=ctx, allow_env=allow_env)
    if not settings_dict["api_key"]: raise ApiKeyMissingError()
    if not settings_dict["model"]:   raise ModelMissingError()

    mode = prompts.fm_str(meta.get("mode"), "new")
    active_params = {k: prompts.fm_str(meta.get(k)) for k in prompts.get_params_config()}

    try:
        prompt_meta, system_instruction = prompts.load_prompt_recipe(mode=mode, params=active_params)
    except FileNotFoundError as e:
        raise UnknownModeError(mode) from e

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


def _build_contexts(ctx: vault.VaultContext, plan: dict) -> tuple[str, str, list, list[dict]]:
    """Собирает пассивный фон, активный контекст задачи, список медиафайлов и нативную историю чата."""
    required_context = plan["required_context"]
    current_path = plan["current_path"]

    exclude_cur = current_path if ("current" in required_context or "history" in required_context) else None

    bg_blocks = []
    if "chapters" in required_context:
        chapters_text = vault.read_folder_canon(ctx, ctx.chapters_dir, exclude_path=exclude_cur).strip()
        if chapters_text: bg_blocks.append(f"<canonical_chapters>\n{chapters_text}\n</canonical_chapters>")
    if "lore" in required_context:
        lore_text = vault.read_folder_canon(ctx, ctx.lore_dir, exclude_path=exclude_cur).strip()
        if lore_text: bg_blocks.append(f"<canonical_lore>\n{lore_text}\n</canonical_lore>")

    history_messages = _load_chat_history(current_path) if "history" in required_context else []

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
        chat_file = current_path if (current_path and current_path.exists()) else vault.resolve_next_chat_path(ctx, target_folder or "stheno")
        chat_file.parent.mkdir(parents=True, exist_ok=True)

        messages = _load_chat_history(chat_file)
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
        if plan["focus_slots"]
        else clean_ai
        )

    draft_path = vault.write_in_place_draft(ctx, target_dir, final_text, plan["mode"])
    return draft_path.relative_to(ctx.vault_path).as_posix(), draft_path.stem.split("_")[-1]


def execute_generation(ctx: vault.VaultContext, plan: dict, lock_owner_id: str | None = None, lock_preacquired: bool = False) -> dict:
    """
    Чистый универсальный конвейер генерации без привязки к CLI.
    Выполняет блокировку, обращение к Gemini, запись результата и логирование.
    """
    settings_dict = plan["settings_dict"]
    output_type = plan["output_type"]
    ack_text = prompts.get_ack_message(plan["params"].get("lang", ""))
    bg_ctx, active_ctx, media_paths, history_messages = _build_contexts(ctx, plan)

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

    with locks.acquire_generation_lock(str(ctx.vault_path), plan["target_key"], plan["lock_type"], owner_id=lock_owner_id, preacquired=lock_preacquired,):
        try:
            ai_out, latency_ms = gemini.call_gemini(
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

            output_path_str, draft_id = _save_generation_output(ctx, plan, ai_out or "")
            log_entry["output_path"] = output_path_str
        except SthenoError as e:
            log_entry["error"] = e.message
            raise
        except Exception as e:
            log_entry["error"] = str(e)
            raise GeminiFatalError(str(e)) from e
        finally:
            vault.log_generation(ctx, log_entry)
            gemini.dump_output_snapshot(
                ctx=ctx,
                settings_dict=settings_dict,
                raw_text=log_entry["raw_response_text"],
                latency_ms=log_entry["latency_ms"],
                output_path=log_entry["output_path"],
                error=log_entry["error"],
                mode=plan["mode"],
                )

    return {"output_type": output_type, "output_path": output_path_str, "draft_id": draft_id}
#endregion mauve


#region green CLI Worker
def _run_slot_worker(ctx: vault.VaultContext, slot_num: int, meta: dict, body: str) -> None:
    """Фоновый CLI-воркер: запускает пайплайн для слота input_N.md и обновляет стек задач."""
    try:
        plan = prepare_generation_plan(ctx, meta, body, allow_env=True)
        res = execute_generation(ctx, plan)

        if res["output_type"] == "chat": msg = f"✔ Ответ: {res['output_path']}"
        elif res["draft_id"]:            msg = f"✔ Черновик: {res['output_path']} (/star {res['draft_id']})"
        else:                            msg = f"✔ Обновлено: {res['output_path']}"

        TASK_MANAGER.mark_finished(slot_num, "SUCCESS", msg)
    except ResourceLockedError as e:
        locked_target = e.details.get("target_key", "целевой ресурс")
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"⚠ Ресурс заблокирован другим процессом ({locked_target})")
    except SthenoError as e:
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"✖ {escape(e.message)}")
    except Exception as e:
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"✖ Ошибка API: {escape(str(e))}")


def run_slot_task(ctx: vault.VaultContext, slot_num: int) -> bool:
    """Запускает один слот в пуле потоков. Возвращает False, если слот уже занят."""
    if TASK_MANAGER.is_running(slot_num): TASK_MANAGER.set_warning_notice(slot_num, "генерация всё еще выполняется"); return False

    input_file = ctx.get_input_file(slot_num)
    meta, body = vault.read_frontmatter(input_file)
    if "_yaml_error" in meta: TASK_MANAGER.mark_finished(slot_num, "ERROR", f"Ошибка YAML в {input_file.name}: {escape(str(meta['_yaml_error']))}"); return False

    mode = prompts.fm_str(meta.get("mode"), "new")
    model = prompts.fm_str(meta.get("model"), "не задана")

    TASK_MANAGER.mark_running(slot_num, f"Генерация ({mode} | {model})")
    TASK_MANAGER.submit(_run_slot_worker, ctx, slot_num, meta, body)
    return True
#endregion green