import time
import threading
from datetime import datetime
from concurrent.futures import ThreadPoolExecutor
from rich.markup import escape
from rich.table import Table

import ui
import vault
import gemini
import settings
import locks
from settings import COLORS
from errors import ResourceLockedError


# region blue Slot Execution & Progress Stack
class SlotState:
    """Состояние отдельного слота инпута."""

    def __init__(self, slot_id: int) -> None:
        self.slot_id = slot_id
        self.is_active: bool = False  # Физический признак живого потока (иммунен к текстам статусов)
        self.status: str = "IDLE"     # IDLE, RUNNING, SUCCESS, ERROR
        self.message: str = ""
        self.transient_warning: str = ""  # Предупреждение о повторном клике без сброса флага is_active
        self.start_time: float | None = None


class SlotExecutionManager:
    """Менеджер асинхронного выполнения задач генерации по слотам 1..3."""

    def __init__(self, max_workers: int = 3) -> None:
        self._lock = threading.Lock()
        self.slots: dict[int, SlotState] = {
            1: SlotState(1),
            2: SlotState(2),
            3: SlotState(3)
        }
        self.executor = ThreadPoolExecutor(max_workers=max_workers, thread_name_prefix="stheno_slot")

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
                state.start_time = time.time()

    def set_warning_notice(self, slot_num: int, warning_text: str) -> None:
        """Выставляет временную плашку предупреждения, НЕ сбрасывая флаг is_active!"""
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

            for s in sorted(self.slots.values(), key=lambda x: x.slot_id):
                if s.status == "IDLE": continue

                if s.is_active:
                    slot_tag = f"[{COLORS['mauve']}][{s.slot_id}][/{COLORS['mauve']}]"
                    if s.transient_warning:
                        text = f"[{COLORS['mauve']}]⏳ {s.message}[/{COLORS['mauve']}] [{COLORS['yellow']}][⚠ {s.transient_warning}][/{COLORS['yellow']}]"
                    else:
                        text = f"[{COLORS['mauve']}]⏳ {s.message}[/{COLORS['mauve']}]"
                elif s.status == "SUCCESS":
                    slot_tag = f"[{COLORS['green']}][{s.slot_id}][/{COLORS['green']}]"
                    text = f"[{COLORS['green']}]{s.message}[/{COLORS['green']}]"
                else:  # ERROR
                    slot_tag = f"[{COLORS['red']}][{s.slot_id}][/{COLORS['red']}]"
                    text = f"[{COLORS['red']}]{s.message}[/{COLORS['red']}]"

                table.add_row(slot_tag, text)

            return ui.draw_box(table, border_color=COLORS["peach"], title=f"[bold {COLORS['peach']}]Стек задач[/bold {COLORS['peach']}]")

    def shutdown(self) -> None:
        self.executor.shutdown(wait=False, cancel_futures=True)


TASK_MANAGER = SlotExecutionManager(max_workers=3)
# endregion blue


from errors import (
    SthenoError,
    ApiKeyMissingError,
    EmptyUserTextError,
    CurrentRequiredError,
    FocusMarkersNotFoundError,
    UnknownModeError,
    GeminiFatalError,
    )


def prepare_generation_plan(ctx: vault.VaultContext, meta: dict, user_text: str) -> dict:
    """
    Валидирует параметры генерации, загружает промпт-рецепт и вычисляет ключ блокировки
    до старта фонового потока (используется и в CLI, и в FastAPI).
    """
    settings_dict = gemini.read_settings(meta, ctx=ctx)
    if not settings_dict["api_key"]: raise ApiKeyMissingError()

    mode = str(meta.get("mode") or "new").strip()
    style_key = str(meta.get("style") or "default").strip()
    lang = str(meta.get("lang") or "ru").strip()
    tone_key = str(meta.get("tone") or "").strip()

    try:
        prompt_meta, system_instruction, prompt_version = vault.load_prompt_recipe(
            mode=mode,
            style_key=style_key,
            lang=lang,
            tone_key=tone_key
            )
    except FileNotFoundError as e:
        raise UnknownModeError(mode) from e

    mode_settings = dict(prompt_meta.get("settings", {}))
    structure = prompt_meta.get("structure", "sequence")
    target_folder = prompt_meta.get("target_folder", "")
    new_if_empty = mode_settings.get("new_if_empty", False)

    clean_user_text = (user_text or "").strip()
    if not clean_user_text and not mode_settings.get("user_text_optional", False): raise EmptyUserTextError()

    current_path = vault.resolve_current_path(ctx, meta)
    if not new_if_empty and (not current_path or not current_path.exists()): raise CurrentRequiredError(mode)

    required_context = prompt_meta.get("context", [])
    cur_raw = vault.resolve_current_text(ctx, meta)
    cur_expanded, auto_media = vault.expand_embeds_and_gather_media(ctx, cur_raw)

    focus_slots = []
    clean_template = cur_expanded
    has_focus_context = "focus" in required_context
    focus_type = mode_settings.get("focus_type", "text")

    if has_focus_context:
        if not current_path or not current_path.exists(): raise CurrentRequiredError(mode)
        clean_template, focus_slots = vault.extract_focus_slots(cur_expanded, focus_type=focus_type)
        if not focus_slots:
            marker = "==фокус==" if focus_type == "text" else "> [!FOCUS]"
            raise FocusMarkersNotFoundError(current_path.name, marker)

    mode_settings["target_folder"] = target_folder
    target_key, lock_type = locks.resolve_lock_target(
        ctx=ctx,
        mode=mode,
        current_path=current_path,
        mode_settings=mode_settings
        )

    return {
        "settings_dict": settings_dict,
        "mode": mode,
        "style_key": style_key,
        "lang": lang,
        "prompt_meta": prompt_meta,
        "prompt_version": prompt_version,
        "system_instruction": system_instruction,
        "mode_settings": mode_settings,
        "structure": structure,
        "target_folder": target_folder,
        "new_if_empty": new_if_empty,
        "user_text": clean_user_text,
        "current_path": current_path,
        "cur_raw": cur_raw,
        "clean_template": clean_template,
        "auto_media": auto_media,
        "focus_slots": focus_slots,
        "has_focus_context": has_focus_context,
        "required_context": required_context,
        "target_key": target_key,
        "lock_type": lock_type,
        "agenda": str(meta.get("agenda") or "").strip(),
    }


def execute_generation(ctx: vault.VaultContext, plan: dict) -> dict:
    """
    Чистый универсальный конвейер генерации без привязки к CLI.
    Выполняет блокировку, обращение к Gemini, запись результата и логирование.
    """
    settings_dict = plan["settings_dict"]
    mode = plan["mode"]
    prompt_meta = plan["prompt_meta"]
    required_context = plan["required_context"]
    current_path = plan["current_path"]
    target_folder = plan["target_folder"]
    structure = plan["structure"]
    new_if_empty = plan["new_if_empty"]
    user_text = plan["user_text"]
    clean_template = plan["clean_template"]
    focus_slots = plan["focus_slots"]

    gemini.ensure_models_synced(settings_dict, ctx=ctx)

    bg_blocks = []
    if "vault" in required_context:
        bg_blocks.append(f"### ВСЕ МАТЕРИАЛЫ ПРОЕКТА:\n{vault.read_entire_vault(ctx)}")
    else:
        if "chapters" in required_context:
            bg_blocks.append(f"### КАНОНИЧЕСКИЕ ГЛАВЫ:\n{vault.read_canon_folder_as_text(ctx, ctx.chapters_dir)}")
        if "lore" in required_context:
            bg_blocks.append(f"### КАНОНИЧЕСКИЙ ЛОР:\n{vault.read_canon_folder_as_text(ctx, ctx.lore_dir)}")

    history_text = current_path.read_text(encoding="utf-8") if ("history" in required_context and current_path and current_path.exists()) else None
    background_context_str = "\n\n".join(bg_blocks)

    active_blocks = []
    if "current" in required_context and clean_template:
        label = str(current_path.relative_to(ctx.vault_path)) if current_path else "current"
        active_blocks.append(f"### ОКРУЖЕНИЕ СЦЕНЫ ({label}):\n{clean_template}")

    if plan["agenda"]:  active_blocks.append(f"### ПОДТЕКСТ И ЦЕЛИ (AGENDA):\n{plan['agenda']}")
    if focus_slots:     active_blocks.append(f"### ЦЕЛЕВЫЕ ФРАГМЕНТЫ:\n{vault.pack_slots_for_llm(focus_slots)}")

    media_paths = list(plan["auto_media"])
    if "pinned" in required_context:
        for p in vault.gather_pinned_files(ctx, {"pinned_files": plan.get("pinned_files", [])}):
            if p.suffix.lower() in vault.IMAGE_EXTS and p not in media_paths:
                media_paths.append(p)
            elif p.suffix in (".md", ".txt"):
                _, p_body = vault.read_frontmatter(p)
                active_blocks.append(f"### Файл: {p.relative_to(ctx.vault_path)}\n{p_body}")

    active_context_str = "\n\n".join(active_blocks)
    output_type = prompt_meta.get("output", "draft")
    output_path_str = None
    cli_message = ""
    draft_id = None
    ai_out = None
    latency_ms = 0
    err_str = None

    with locks.acquire_generation_lock(str(ctx.vault_path), plan["target_key"], plan["lock_type"]):
        try:
            ai_out, latency_ms = gemini.call_gemini(
                ctx=ctx,
                settings_dict=settings_dict,
                system_instruction=plan["system_instruction"],
                background_context=background_context_str,
                active_context=active_context_str,
                user_text=user_text,
                media_paths=media_paths,
                history_text=history_text
                )
        except SthenoError as e:
            err_str = e.message
            raise
        except Exception as e:
            err_str = str(e)
            raise GeminiFatalError(err_str) from e
        finally:
            if err_str:
                vault.log_generation(ctx, {
                    "timestamp": datetime.now().isoformat(timespec="seconds"),
                    "mode": mode, "style": plan["style_key"], "lang": plan["lang"],
                    "prompt_version": plan["prompt_version"], "model": settings_dict["model"],
                    "temperature": settings_dict["temperature"], "user_text": user_text,
                    "latency_ms": latency_ms, "error": err_str, "output_type": output_type
                    })

        ai_text = ai_out or ""
        if output_type == "chat":
            ts = datetime.now().strftime("%Y-%m-%d %H:%M")
            you_block = vault.to_callout("YOU", f"Вы ({ts})", user_text)
            stheno_block = vault.to_callout("STHENO", "Сфено", ai_text)

            if current_path and current_path.exists():
                chat_file = current_path
                is_brand_new = False
            else:
                chat_file = vault.resolve_next_chat_path(ctx, target_folder or "stheno")
                is_brand_new = True

            chat_file.parent.mkdir(parents=True, exist_ok=True)
            with open(chat_file, "a", encoding="utf-8") as f:
                if is_brand_new: f.write(f"# Диалог со Сфено ({chat_file.stem})\n\n")
                f.write(f"{you_block}\n\n{stheno_block}\n\n")

            output_path_str = chat_file.relative_to(ctx.vault_path).as_posix()
            cli_message = f"✔ Ответ: {output_path_str}"
        elif output_type == "audit":
            ctx.logs_dir.mkdir(exist_ok=True)
            report_file = ctx.logs_dir / f"AUDIT_{datetime.now().strftime('%Y%m%d_%H%M%S')}.md"
            report_file.write_text(f"# Отчет аудита ({datetime.now().strftime('%Y-%m-%d %H:%M')})\n\n{ai_text}", encoding="utf-8")
            output_path_str = report_file.relative_to(ctx.vault_path).as_posix()
            cli_message = f"✔ Отчет сформирован: {output_path_str}"
        else:
            target_dir = vault.determine_draft_target_dir(
                ctx=ctx,
                structure=structure,
                target_folder=target_folder,
                new_if_empty=new_if_empty,
                current_path=current_path
                )
            if plan["has_focus_context"] and focus_slots: final_text = vault.unpack_slots_and_patch(clean_template, ai_text, focus_slots)
            elif new_if_empty and current_path:           final_text = f"{plan['cur_raw'].strip()}\n\n{ai_text.strip()}"
            else:                                         final_text = ai_text.strip()

            draft_path = vault.write_in_place_draft(ctx, target_dir, final_text, mode, structure=structure)
            output_path_str = draft_path.relative_to(ctx.vault_path).as_posix()
            draft_id = draft_path.stem.split("_")[-1]
            cli_message = f"✔ Черновик: {output_path_str} (/save {draft_id})"

    vault.log_generation(ctx, {
        "timestamp": datetime.now().isoformat(timespec="seconds"),
        "mode": mode,
        "style": plan["style_key"],
        "lang": plan["lang"],
        "prompt_version": plan["prompt_version"],
        "model": settings_dict["model"],
        "temperature": settings_dict["temperature"],
        "system_instruction": plan["system_instruction"],
        "background_context": background_context_str,
        "active_context": active_context_str,
        "user_text": user_text,
        "media_paths": [str(p) for p in (media_paths or [])],
        "raw_response_text": ai_out,
        "latency_ms": latency_ms,
        "error": None,
        "output_type": output_type,
        "output_path": output_path_str
    })

    return {"output_type": output_type,
            "output_path": output_path_str,
            "draft_id": draft_id,
            "cli_message": cli_message}


def _run_slot_pipeline(ctx: vault.VaultContext, slot_num: int):
    """CLI-адаптер: читает слот input_N.md и передает управление общему движку execute_generation."""
    input_file = ctx.get_input_file(slot_num)
    meta, body = vault.read_frontmatter(input_file)

    if "_yaml_error" in meta:
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"Ошибка YAML в {input_file.name}: {escape(str(meta['_yaml_error']))}")
        return

    try:
        plan = prepare_generation_plan(ctx, meta, body)
        plan["pinned_files"] = meta.get("pinned_files") or []
        result = execute_generation(ctx, plan)
        TASK_MANAGER.mark_finished(slot_num, "SUCCESS", result["cli_message"])
    except ResourceLockedError as e:
        locked_target = e.details.get("target_key", "целевой ресурс")
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"⚠ Ресурс заблокирован другим процессом ({locked_target})")
    except SthenoError as e:
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"✖ {escape(e.message)}")
    except Exception as e:
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"✖ Ошибка API: {escape(str(e))}")


def _execute_generation_worker(ctx: vault.VaultContext, slot_num: int):
    """Фоновый воркер генерации: обновляет состояние в памяти без вмешательства в поток ввода."""
    try:
        _run_slot_pipeline(ctx, slot_num)
    except Exception as e:
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"Неожиданный сбой: {escape(str(e))}")


def run_slot_task(ctx: vault.VaultContext, slot_num: int) -> bool:
    """Запускает один слот в пуле потоков. Возвращает False, если слот уже занят."""
    if TASK_MANAGER.is_running(slot_num):
        TASK_MANAGER.set_warning_notice(slot_num, "генерация всё еще выполняется")
        return False

    input_file = ctx.get_input_file(slot_num)
    meta, _ = vault.read_frontmatter(input_file)
    mode = str(meta.get("mode") or "new").strip()
    model = str(meta.get("model") or settings.FALLBACK_MODEL).strip()

    TASK_MANAGER.mark_running(slot_num, f"Генерация ({mode} | {model})")
    TASK_MANAGER.executor.submit(_execute_generation_worker, ctx, slot_num)
    return True
