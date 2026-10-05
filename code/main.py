import sys
import time
import threading
from datetime import datetime
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from rich.markup import escape
from rich.table import Table

import ui
import vault
import gemini
import settings
import locks
from settings import COLORS, ALWAYS_ALLOWED
from errors import ResourceLockedError

LAST_STATUS_BLOCK = None


# region Slot Execution & Progress Stack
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
# endregion


def set_status(text: str, border_color=COLORS["mauve"], title=""):
    global LAST_STATUS_BLOCK
    LAST_STATUS_BLOCK = ui.draw_box(text, border_color=border_color, title=title)


def refresh_dashboard(ctx: vault.VaultContext):
    ui.clear_screen()
    active_model = ctx.active_model or gemini.CACHED_LATEST_MODEL or ""
    ui.render_header(ctx.vault_path, active_model)

    # 1. Постоянный стек задач генерации (Progress Stack)
    stack_box = TASK_MANAGER.render_stack()
    if stack_box:
        print()
        ui.console.print(stack_box)

    # 2. Одноразовый системный статус команд
    if LAST_STATUS_BLOCK:
        print()
        ui.console.print(LAST_STATUS_BLOCK)

    print()
    ui.render_help()
    print()


def cmd_key(ctx: vault.VaultContext, args: list[str]):
    if not vault.is_vault_ready(ctx):
        set_status("Сначала выполни /setup", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
        return

    key = args[0].strip() if args else ui.console.input("[subtext]Введи Gemini API-ключ:[/subtext] ").strip()
    if not key:
        set_status("Ключ не может быть пустым", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
        return

    with ui.console.status("[mauve]Проверка ключа...[/mauve]", spinner="dots"):
        try:
            client = gemini.get_client(key)
            names = [m.name.replace("models/", "") for m in client.models.list()]
        except Exception as e:
            err_msg = f"Ключ не прошел валидацию\n[#6c7086]└─ Детали: {escape(str(e))}[/#6c7086]"
            set_status(err_msg, border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
            return

    settings.save_env_api_key(key)
    best_model = gemini.detect_best_model(names)
    ctx.active_model = best_model
    gemini.CACHED_LATEST_MODEL = best_model
    gemini.MODELS_SYNCED = True
    vault.update_config_models(ctx, names)

    # Обновляем модель в первом слоте, если была пустой
    input_1 = ctx.get_input_file(1)
    meta, _ = vault.read_frontmatter(input_1)
    if not meta.get("model"):
        vault.update_yaml_field(input_1, "model", best_model)

    status_text = (
        f"[green]✔ Ключ проверен и сохранен[/green]\n"
        f"[muted]├─ Моделей доступно: {len(names)}[/muted]\n"
        f"[muted]└─ Выбрана: {best_model}[/muted]"
    )
    set_status(status_text, border_color=COLORS["green"], title="[bold green]Настройка API[/bold green]")


def _execute_generation_worker(ctx: vault.VaultContext, slot_num: int):
    """Фоновый воркер генерации: по завершении автоматически перерисовывает экран."""
    try:
        _run_slot_pipeline(ctx, slot_num)
    except Exception as e:
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"Неожиданный сбой: {escape(str(e))}")
    finally:
        # Автоматически перерисовываем весь интерфейс: стек обновляется на месте!
        refresh_dashboard(ctx)
        ui.console.print(f"[{COLORS['mauve']}]›[/{COLORS['mauve']}] ", end="", flush=True)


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

    gemini.ensure_models_synced(settings_dict, ctx=ctx)
    user_text = body.strip()

    # Если юзер ничего не написал, но для режима это нормально (например, Аудит)
    if not user_text and not mode_settings.get("user_text_optional", False):
        TASK_MANAGER.mark_finished(slot_num, "ERROR", f"Задача в {input_file.name} пуста")
        return

    required_context = prompt_meta.get("context", [])

    current_path = vault.resolve_current_path(ctx, meta)
    cur_raw = vault.resolve_current_text(ctx, meta)
    cur_expanded, auto_media = vault.expand_embeds_and_gather_media(ctx, cur_raw)

    # 1. Декларативная обработка слотов фокуса
    focus_slots = []
    clean_template = cur_expanded
    has_focus_context = "focus" in required_context
    focus_type = mode_settings.get("focus_type", "text")

    if has_focus_context:
        if not current_path or not current_path.exists():
            TASK_MANAGER.mark_finished(slot_num, "ERROR", f"Режим [{mode}] требует файл в current")
            return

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

    # 4. Декларативное вычисление блокировки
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

            output_type = prompt_meta.get("output", "draft")
            output_path_str = None

            if not err_str:
                if output_type == "chat":
                    ts = datetime.now().strftime("%Y-%m-%d %H:%M")
                    you_block = vault.to_callout("YOU", f"Вы ({ts})", user_text)
                    stheno_block = vault.to_callout("STHENO", "Сфено", ai_out)

                    # Выбор цели: существующий чат из current либо новый chat_N.md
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
                    report_file.write_text(f"# Отчет аудита ({datetime.now().strftime('%Y-%m-%d %H:%M')})\n\n{ai_out}", encoding="utf-8")

                    rel_path = report_file.relative_to(ctx.vault_path)
                    output_path_str = str(rel_path)
                    TASK_MANAGER.mark_finished(slot_num, "SUCCESS", f"✔ Отчет сформирован: {rel_path}")

                else:
                    target_folder = mode_settings.get("target_folder", "chapters")
                    new_if_empty = mode_settings.get("new_if_empty", False)
                    target_dir = vault.determine_draft_target_dir(ctx, target_folder, new_if_empty, current_path)

                    if has_focus_context and focus_slots:
                        final_text = vault.unpack_slots_and_patch(clean_template, ai_out, focus_slots)
                    elif new_if_empty and current_path:
                        # Режим продолжения существующего файла (дописывание в конец)
                        final_text = f"{cur_raw.strip()}\n\n{ai_out.strip()}"
                    else:
                        final_text = ai_out.strip()

                    draft_path = vault.write_in_place_draft(ctx, target_dir, final_text, mode)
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


def cmd_run_async(ctx: vault.VaultContext, slot_nums: list[int]):
    """Запускает один или несколько слотов в неблокирующем режиме."""
    for slot_num in slot_nums:
        if slot_num not in (1, 2, 3):
            set_status("Допустимы только слоты 1, 2 или 3", border_color=COLORS["yellow"], title="[bold yellow]» Ошибка[/bold yellow]")
            continue

        # Проверка повторного запуска: выставляем предупреждение без сброса флага is_active
        if TASK_MANAGER.is_running(slot_num):
            TASK_MANAGER.set_warning_notice(slot_num, "генерация всё еще выполняется")
            continue

        input_file = ctx.get_input_file(slot_num)
        meta, _ = vault.read_frontmatter(input_file)
        mode = str(meta.get("mode") or "new").strip()
        model = str(meta.get("model") or settings.FALLBACK_MODEL).strip()

        TASK_MANAGER.mark_running(slot_num, f"Генерація триває… ({mode} | {model})")
        TASK_MANAGER.executor.submit(_execute_generation_worker, ctx, slot_num)


def cmd_save(ctx: vault.VaultContext, args: list[str]):
    if not args:
        set_status("Формат: /save <ID>", border_color=COLORS["yellow"], title="[bold yellow]» Формат[/bold yellow]")
        return

    try:
        draft_id = int(args[0])
    except ValueError:
        set_status("ID черновика должен быть числом", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
        return

    draft_path = vault.find_draft_by_id(ctx, draft_id)
    if not draft_path or not draft_path.exists():
        set_status(f"Черновик draft_{draft_id}.md не найден", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
        return

    saved_file = vault.save_draft_to_canon(ctx, draft_path)
    rel_saved = saved_file.relative_to(ctx.vault_path)

    msg = (
        f"[green]✔ Сохранено в канон:[/green] [teal]{rel_saved}[/teal]\n"
        f"[muted]└─ Черновик draft_{draft_id}.md удален[/muted]"
    )
    set_status(msg, border_color=COLORS["green"], title="[bold green]Канон обновлен[/bold green]")


def cmd_status(ctx: vault.VaultContext):
    drafts = vault.get_all_drafts(ctx)
    if not drafts:
        set_status("Активных черновиков в хранилище нет", border_color=COLORS["surface"], title="Статус")
        return
    global LAST_STATUS_BLOCK
    LAST_STATUS_BLOCK = ui.render_drafts_table(drafts, ctx.vault_path)





def cmd_setup(ctx: vault.VaultContext):
    created = vault.run_setup(ctx)
    if created: msg = f"[green]✔ Созданы недостающие элементы:[/green]\n[#6c7086]└─ {', '.join(created)}[/#6c7086]"
    else:       msg = "[green]✔ Все элементы хранилища уже на месте[/green]"
    set_status(msg, border_color=COLORS["green"], title="[bold green]Setup[/bold green]")

    settings_dict = gemini.read_settings(ctx=ctx)
    if settings_dict["api_key"]: gemini.ensure_models_synced(settings_dict, ctx=ctx)


def cmd_exit() -> bool:
    TASK_MANAGER.shutdown()
    ui.clear_screen()
    return True


def main():
    vault_path = settings.resolve_vault_path(sys.argv)
    ctx = vault.VaultContext(vault_path)

    if vault.is_vault_ready(ctx):
        vault.sync_vault_config(ctx)
        s = gemini.read_settings(ctx=ctx)
        discovered_models = None
        if s["api_key"]: discovered_models = gemini.refresh_models(s["api_key"], ctx=ctx)

        for slot_i in (1, 2, 3):
            vault.migrate_and_sanitize_input(ctx, slot_num=slot_i, available_models=discovered_models)
    else:
        set_status("Хранилище не инициализировано. Запусти /setup", border_color=COLORS["red"], title="[bold red]✖ Внимание[/bold red]")

    while True:
        refresh_dashboard(ctx)
        try:
            raw = ui.console.input("[mauve]›[/mauve] ").strip()
        except (KeyboardInterrupt, EOFError):
            if cmd_exit(): break
            continue

        if not raw: continue

        tokens = raw.split()
        cmd = tokens[0]

        if cmd not in ALWAYS_ALLOWED and not vault.is_vault_ready(ctx):
            set_status("Сначала выполни команду /setup", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
            continue

        if cmd == "/setup": cmd_setup(ctx)
        elif cmd == "/key": cmd_key(ctx, tokens[1:])
        elif cmd == "/save": cmd_save(ctx, tokens[1:])
        elif cmd == "/status": cmd_status(ctx)
        elif cmd in ("/help", "/?"): set_status("Справка отображена в основном окне", border_color=COLORS["mauve"], title="Помощь")
        elif cmd == "/exit" and cmd_exit(): break
        elif cmd == "/run":
            # Поддержка /run (слот 1), /run 2, /run 1 2 3, /run all
            args = tokens[1:]
            if not args:
                target_slots = [1]
            elif args[0].lower() == "all":
                target_slots = [1, 2, 3]
            else:
                target_slots = [int(a) for a in args if a.isdigit()]
                if not target_slots: target_slots = [1]
            cmd_run_async(ctx, target_slots)


if __name__ == "__main__":
    main()