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


def _run_slot_pipeline(ctx: vault.VaultContext, slot_num: int):
    """Внутренний конвейер подготовки и выполнения задачи слота."""
    input_file = ctx.get_input_file(slot_num)
    meta, body = vault.read_frontmatter(input_file)

    if "_yaml_error" in meta:
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"Ошибка YAML в {input_file.name}: {escape(str(meta['_yaml_error']))}")
        return

    settings_dict = gemini.read_settings(meta, ctx=ctx, slot_num=slot_num)
    if not settings_dict["api_key"]:
        TASK_MANAGER.mark_finished(slot_num, "ERROR", "API-ключ не задан (/key)")
        return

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
    except Exception as e:
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"Ошибка промпта: {escape(str(e))}")
        return

    mode_settings = prompt_meta.get("settings", {})
    structure = prompt_meta.get("structure", "sequence")
    target_folder = prompt_meta.get("target_folder", "")
    new_if_empty = mode_settings.get("new_if_empty", False)

    gemini.ensure_models_synced(settings_dict, ctx=ctx)
    user_text = body.strip()

    # Если юзер ничего не написал, но для режима это нормально (например, Аудит)
    if not user_text and not mode_settings.get("user_text_optional", False):
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"Задача в {input_file.name} пуста")
        return

    current_path = vault.resolve_current_path(ctx, meta)

    # Валидация: если режим запрещает создание без current (new_if_empty: false)
    if not new_if_empty and (not current_path or not current_path.exists()):
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"Режим [{mode}] требует обязательного указания файла в current")
        return

    required_context = prompt_meta.get("context", [])
    cur_raw = vault.resolve_current_text(ctx, meta)
    cur_expanded, auto_media = vault.expand_embeds_and_gather_media(ctx, cur_raw)

    # 1. Декларативная обработка слотов фокуса
    focus_slots = []
    clean_template = cur_expanded
    has_focus_context = "focus" in required_context
    focus_type = mode_settings.get("focus_type", "text")

    if has_focus_context:
        clean_template, focus_slots = vault.extract_focus_slots(cur_expanded, focus_type=focus_type)
        if not focus_slots:
            marker = "==фокус==" if focus_type == "text" else "> [!FOCUS]"
            TASK_MANAGER.mark_finished(slot_num, "ERROR", f"В [{current_path.name}] не найдены маркеры {marker}")
            return

    # 2. Декларативная сборка пассивного фона
    bg_blocks = []
    if "vault" in required_context:
        bg_blocks.append(f"### ВСЕ МАТЕРИАЛЫ ПРОЕКТА:\n{vault.read_entire_vault(ctx)}")
    else:
        if "chapters" in required_context:
            bg_blocks.append(f"### КАНОНИЧЕСКИЕ ГЛАВЫ:\n{vault.read_canon_folder_as_text(ctx, ctx.chapters_dir)}")
        if "lore" in required_context:
            bg_blocks.append(f"### КАНОНИЧЕСКИЙ ЛОР:\n{vault.read_canon_folder_as_text(ctx, ctx.lore_dir)}")

    history_text = None
    if "history" in required_context and current_path and current_path.exists(): history_text = current_path.read_text(encoding="utf-8")

    background_context_str = "\n\n".join(bg_blocks)

    # 3. Формирование активного контекста
    active_blocks = []
    if "current" in required_context and clean_template:
        label = str(current_path.relative_to(ctx.vault_path)) if current_path else "current"
        active_blocks.append(f"### ОКРУЖЕНИЕ СЦЕНЫ ({label}):\n{clean_template}")

    agenda_text = str(meta.get("agenda") or "").strip()
    if agenda_text:
        active_blocks.append(f"### ПОДТЕКСТ И ЦЕЛИ (AGENDA):\n{agenda_text}")
    if focus_slots:
        active_blocks.append(f"### ЦЕЛЕВЫЕ ФРАГМЕНТЫ:\n{vault.pack_slots_for_llm(focus_slots)}")

    media_paths = list(auto_media)
    if "pinned" in required_context:
        for p in vault.gather_pinned_files(ctx, meta):
            if p.suffix.lower() in vault.IMAGE_EXTS and p not in media_paths:
                media_paths.append(p)
            elif p.suffix in (".md", ".txt"):
                _, p_body = vault.read_frontmatter(p)
                active_blocks.append(f"### Файл: {p.relative_to(ctx.vault_path)}\n{p_body}")

    active_context_str = "\n\n".join(active_blocks)

    output_type = prompt_meta.get("output", "draft")

    # Передаем target_folder внутрь settings для вычисления лока папки
    mode_settings["target_folder"] = target_folder

    # 4. Вычисление блокировки по стандартным mode_settings
    target_key, lock_type = locks.resolve_lock_target(
        ctx=ctx,
        mode=mode,
        current_path=current_path,
        mode_settings=mode_settings
    )

    try:
        with locks.acquire_generation_lock(str(ctx.vault_path), target_key, lock_type):
            latency_ms = 0
            ai_out = None
            err_str = None

            try:
                ai_out, latency_ms = gemini.call_gemini(
                    ctx=ctx,
                    settings_dict=settings_dict,
                    system_instruction=system_instruction,
                    background_context=background_context_str,
                    active_context=active_context_str,
                    user_text=user_text,
                    media_paths=media_paths,
                    history_text=history_text
                )
            except Exception as e:
                err_str = str(e)

            output_path_str = None

            if not err_str:
                ai_text = ai_out or ""
                if output_type == "chat":
                    ts = datetime.now().strftime("%Y-%m-%d %H:%M")
                    you_block = vault.to_callout("YOU", f"Вы ({ts})", user_text)
                    stheno_block = vault.to_callout("STHENO", "Сфено", ai_text)

                    if current_path and current_path.exists():
                        chat_file = current_path
                        is_brand_new = False
                    else:
                        chat_file = vault.resolve_next_chat_path(ctx)
                        is_brand_new = True

                    chat_file.parent.mkdir(parents=True, exist_ok=True)
                    with open(chat_file, "a", encoding="utf-8") as f:
                        if is_brand_new: f.write(f"# Диалог со Сфено ({chat_file.stem})\n\n")
                        f.write(f"{you_block}\n\n{stheno_block}\n\n")

                    rel_path = chat_file.relative_to(ctx.vault_path)
                    output_path_str = str(rel_path)
                    TASK_MANAGER.mark_finished(slot_num, "SUCCESS", f"✔ Ответ: {rel_path}")

                elif output_type == "audit":
                    ctx.logs_dir.mkdir(exist_ok=True)
                    report_file = ctx.logs_dir / f"AUDIT_{datetime.now().strftime('%Y%m%d_%H%M%S')}.md"
                    report_file.write_text(f"# Отчет аудита ({datetime.now().strftime('%Y-%m-%d %H:%M')})\n\n{ai_text}",
                                           encoding="utf-8")

                    rel_path = report_file.relative_to(ctx.vault_path)
                    output_path_str = str(rel_path)
                    TASK_MANAGER.mark_finished(slot_num, "SUCCESS", f"✔ Отчет сформирован: {rel_path}")
                else:
                    target_dir = vault.determine_draft_target_dir(
                        ctx=ctx,
                        structure=structure,
                        target_folder=target_folder,
                        new_if_empty=new_if_empty,
                        current_path=current_path
                    )
                    if has_focus_context and focus_slots:
                        final_text = vault.unpack_slots_and_patch(clean_template, ai_text, focus_slots)
                    elif new_if_empty and current_path:
                        final_text = f"{cur_raw.strip()}\n\n{ai_text.strip()}"
                    else:
                        final_text = ai_text.strip()

                    draft_path = vault.write_in_place_draft(ctx, target_dir, final_text, mode, structure=structure)
                    rel_path = draft_path.relative_to(ctx.vault_path)
                    output_path_str = str(rel_path)
                    draft_id = draft_path.stem.split("_")[-1]
                    TASK_MANAGER.mark_finished(slot_num, "SUCCESS", f"✔ Черновик: {rel_path} (/save {draft_id})")
            else:
                TASK_MANAGER.mark_finished(slot_num, "ERROR", f"✖ Ошибка API: {escape(str(err_str))}")

    except ResourceLockedError as e:
        locked_target = e.details.get("target_key", "целевой ресурс")
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"⚠ Ресурс заблокирован другим процессом ({locked_target})")
        return

    vault.log_generation(ctx, {
        "timestamp": datetime.now().isoformat(timespec="seconds"),
        "mode": mode,
        "style": style_key,
        "lang": lang,
        "prompt_version": prompt_version,
        "model": settings_dict["model"],
        "temperature": settings_dict["temperature"],
        "system_instruction": system_instruction,
        "background_context": background_context_str,
        "active_context": active_context_str,
        "user_text": user_text,
        "media_paths": [str(p) for p in (media_paths or [])],
        "raw_response_text": ai_out,
        "latency_ms": latency_ms,
        "error": err_str,
        "output_type": output_type,
        "output_path": output_path_str
    })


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
