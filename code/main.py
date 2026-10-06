import sys
from rich.markup import escape

import ui
import vault
import gemini
import settings
from settings import COLORS, ALWAYS_ALLOWED
from pipeline import TASK_MANAGER, run_slot_task, set_on_complete_callback


LAST_STATUS_BLOCK = None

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


#region mauve Commands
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
    if not meta.get("model"): vault.update_yaml_field(input_1, "model", best_model)

    status_text = (
        f"[green]✔ Ключ проверен и сохранен[/green]\n"
        f"[muted]├─ Моделей доступно: {len(names)}[/muted]\n"
        f"[muted]└─ Выбрана: {best_model}[/muted]"
    )
    set_status(status_text, border_color=COLORS["green"], title="[bold green]Настройка API[/bold green]")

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

def cmd_run_async(ctx: vault.VaultContext, slot_nums: list[int]):
    """Запускает один или несколько слотов через движок pipeline."""
    for slot_num in slot_nums:
        if slot_num not in (1, 2, 3):
            set_status("Допустимы только слоты 1, 2 или 3", border_color=COLORS["yellow"], title="[bold yellow]» Ошибка[/bold yellow]")
            continue
        run_slot_task(ctx, slot_num)

def cmd_exit() -> bool:
    TASK_MANAGER.shutdown()
    ui.clear_screen()
    return True
#endregion mauve


def main():
    # Регистрируем моментальную перерисовку дашборда при завершении любого фонового потока
    set_on_complete_callback(lambda ctx: (refresh_dashboard(ctx), ui.console.print(f"[{COLORS['mauve']}]›[/{COLORS['mauve']}] ", end="", flush=True)))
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

        if cmd == "/setup":
            cmd_setup(ctx)
        elif cmd == "/key":
            cmd_key(ctx, tokens[1:])
        elif cmd == "/save":
            cmd_save(ctx, tokens[1:])
        elif cmd == "/status":
            cmd_status(ctx)
        elif cmd in ("/help", "/?"):
            set_status("Справка отображена в основном окне", border_color=COLORS["mauve"], title="Помощь")
        elif cmd == "/exit" and cmd_exit():
            break
        elif cmd == "/run":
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