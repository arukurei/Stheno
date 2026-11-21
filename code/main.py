import sys
from rich.markup import escape

import ui
import vault
import prompts
import gemini
import settings
from settings import COLORS, ALWAYS_ALLOWED
from pipeline import TASK_MANAGER, run_slot_task
from vault import is_vault_ready


LAST_MESSAGE = None # RichPanel
def set_message(text: str, border_color=COLORS["mauve"], title=""):
    global LAST_MESSAGE
    LAST_MESSAGE = ui.draw_box(text, border_color=border_color, title=title)


def refresh_dashboard(ctx: vault.VaultContext):
    global LAST_MESSAGE
    ui.clear_screen()
    ui.render_header(ctx.vault_path)

    stack_box = TASK_MANAGER.render_stack()
    if stack_box:    print(); ui.console.print(stack_box)
    if LAST_MESSAGE: print(); ui.console.print(LAST_MESSAGE); LAST_MESSAGE = None

    print(); ui.render_help(); print()


#region mauve Commands
def cmd_key(ctx: vault.VaultContext, args: list[str]):
    if not is_vault_ready(ctx): set_message("Сначала выполни /setup", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]"); return

    key = args[0].strip() if args else ui.console.input("[subtext]Введи Gemini API-ключ:[/subtext] ").strip()
    if not key: set_message("Ключ не может быть пустым", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]"); return

    with ui.console.status("[mauve]Проверка ключа...[/mauve]", spinner="dots"):
        try: names = gemini.refresh_models(key, ctx=ctx)
        except Exception as e: set_message(f"Ключ не прошел валидацию\n[#6c7086]└─ Детали: {escape(str(e))}[/#6c7086]", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]"); return

    settings.save_env_api_key(key)
    status_text = (f"[green]✔ Ключ проверен и сохранен[/green]\n"
                   f"[muted]└─ Доступно моделей: {len(names)}[/muted]")
    set_message(status_text, border_color=COLORS["green"], title="[bold green]Настройка API[/bold green]")


def cmd_star(ctx: vault.VaultContext, args: list[str]):
    if not args: set_message("Формат: /star <ID>", border_color=COLORS["yellow"], title="[bold yellow]» Формат[/bold yellow]"); return

    try: draft_id = int(args[0])
    except ValueError: set_message("ID черновика должен быть числом", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]"); return

    draft_path = vault.find_draft_by_id(ctx, draft_id)
    if not draft_path or not draft_path.exists(): set_message(f"Черновик draft_{draft_id}.md не найден", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]"); return

    try: saved_file = vault.canonize_file(ctx, draft_path, toggle=False)
    except Exception as e: set_message(f"Ошибка сохранения:\n[muted]└─ {escape(str(e))}[/muted]", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]"); return
    rel_saved = saved_file.relative_to(ctx.vault_path)

    msg = (f"[green]✔ Сохранено в канон:[/green] [teal]{rel_saved}[/teal]\n"
           f"[muted]└─ Черновик draft_{draft_id}.md удален[/muted]")
    set_message(msg, border_color=COLORS["green"], title="[bold green]Канон обновлен[/bold green]")


def cmd_status(ctx: vault.VaultContext):
    drafts = vault.get_all_drafts(ctx)
    if not drafts: set_message("Активных черновиков в хранилище нет", border_color=COLORS["surface"], title="Статус"); return
    global LAST_MESSAGE
    LAST_MESSAGE = ui.render_drafts_table(drafts, ctx.vault_path)


def cmd_setup(ctx: vault.VaultContext):
    created = vault.run_setup(ctx)
    vault.sync_vault_config(ctx)
    vault.sync_input_files(ctx)
    if created: msg = f"[green]✔ Созданы недостающие элементы:[/green]\n[#6c7086]└─ {', '.join(created)}[/#6c7086]"
    else:       msg = "[green]✔ Все элементы хранилища уже на месте[/green]"
    set_message(msg, border_color=COLORS["green"], title="[bold green]Setup[/bold green]")

    s = gemini.read_settings(ctx=ctx, allow_env=True)
    if s["api_key"]:
        try: gemini.refresh_models(s["api_key"], ctx=ctx)
        except Exception: gemini.reset_to_base_models(ctx)
    else:
        gemini.reset_to_base_models(ctx)


def cmd_run_async(ctx: vault.VaultContext, slot_nums: list[int]):
    for slot_num in slot_nums:
        if slot_num not in (1, 2, 3): set_message("Допустимы только слоты 1, 2 или 3", border_color=COLORS["yellow"], title="[bold yellow]» Ошибка[/bold yellow]"); continue
        run_slot_task(ctx, slot_num)


def cmd_exit() -> bool:
    TASK_MANAGER.shutdown()
    ui.clear_screen()
    return True
#endregion mauve


def main():
    vault_path = settings.resolve_vault_path(sys.argv)
    ctx = vault.VaultContext(vault_path)

    if vault.is_vault_ready(ctx):
        vault.sync_vault_config(ctx)
        vault.sync_input_files(ctx)
        s = gemini.read_settings(ctx=ctx, allow_env=True)
        if s["api_key"]:
            try:
                gemini.refresh_models(s["api_key"], ctx=ctx)
            except Exception as e:
                gemini.reset_to_base_models(ctx)
                set_message(f"API-ключ в .env не прошел проверку: {escape(str(e))}", border_color=COLORS["red"], title="[bold red]✖ Ошибка ключа[/bold red]")
        else:
            gemini.reset_to_base_models(ctx)
    else:
        set_message("Хранилище не инициализировано. Запусти /setup", border_color=COLORS["red"], title="[bold red]✖ Внимание[/bold red]")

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

        if cmd not in ALWAYS_ALLOWED and not vault.is_vault_ready(ctx): set_message("Сначала выполни команду /setup", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]"); continue

        if cmd == "/setup":          cmd_setup(ctx)
        elif cmd == "/key":          cmd_key(ctx, tokens[1:])
        elif cmd == "/star":         cmd_star(ctx, tokens[1:])
        elif cmd == "/status":       cmd_status(ctx)
        # elif cmd in ("/help", "/?"): set_status("Справка отображена в основном окне", border_color=COLORS["mauve"], title="Помощь")
        elif cmd == "/exit" and cmd_exit(): break
        elif cmd == "/run":
            args = tokens[1:]
            if not args:                                      target_slots = [1]
            elif len(args) == 1 and args[0].lower() == "all": target_slots = [1, 2, 3]
            elif all(a in ("1", "2", "3") for a in args):     target_slots = list(dict.fromkeys(int(a) for a in args))  # убирает дубли типа /run 1 1
            else:                                             set_message("Формат: /run [1|2|3|all]", border_color=COLORS["yellow"], title="[bold yellow]» Ошибка[/bold yellow]"); continue
            cmd_run_async(ctx, target_slots)
        else: set_message(f"Неизвестная команда: {escape(cmd)}", border_color=COLORS["yellow"], title="[bold yellow]» Ошибка[/bold yellow]")

if __name__ == "__main__": main()