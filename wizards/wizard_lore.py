# wizards/wizard_lore.py
from rich.console import Console

import app.config as config
from core.documents.store import DocumentStore
from core.commands import parser, registry
from core.commands.handlers import remove_meta
from core.ui.page import render_focused_view, call_with_progress, clear_screen, wait_input
from core.ui.input_history import prompt_with_history, push_history

console = Console()


def run_lore_wizard():
    cfg = config.load_config()
    project_path = cfg.get("project_path")

    if not cfg.get("gemini_api_key") and not cfg.get("mock_mode"):
        console.print("[red]Error: Gemini API Key is missing![/red]")
        wait_input()
        return

    store = DocumentStore(project_path)
    store.cleanup_empty_documents()

    ctx = registry.AppContext(console=console, cfg=cfg, project_path=project_path, store=store)

    chapters = store.get_all_chapters()
    if chapters:
        last_ch = chapters[-1]
        ctx.current_kind = "chapter"
        ctx.current_identifier = last_ch.number
        ctx.viewing_version = last_ch.current_version

    render_focused_view(ctx)

    while True:
        console.print()
        command_line = prompt_with_history("Command", ctx.command_history)
        push_history(ctx.command_history, command_line)

        if not command_line:
            render_focused_view(ctx)
            continue

        if command_line in ("/n", "right", "\x1b[C"):
            command_line = "/next"
        elif command_line in ("/p", "left", "\x1b[D"):
            command_line = "/prev"

        if command_line.lower() == "/exit":
            if ctx.has_any_unsaved_drafts():
                unsaved = ctx.list_unsaved_drafts()
                from rich.panel import Panel
                import rich.box as box

                lines = ["[yellow]Обнаружены несохранённые черновики в следующих файлах:[/yellow]\n"]
                for kind, ident, count in unsaved:
                    label = f"Глава {ident}" if kind == "chapter" else f"Лор: {ident}"
                    lines.append(f"  • [bold #a6e3a1]{label}[/bold #a6e3a1] ({count} черн.)")
                lines.append("\n  [1] Сохранить все черновики на диск")
                lines.append("  [2] Выйти без сохранения")
                lines.append("  [0] Отмена (остаться в Кабинете)\n")

                console.print(Panel("\n".join(lines), border_style="yellow", box=box.ROUNDED))

                try:
                    choice = input("Ваш выбор > ").strip()  # Чистый Ваш выбор > без [0-2]
                except (KeyboardInterrupt, EOFError):
                    break

                if choice == "1":
                    for doc_key, stack in list(ctx.draft_stacks.items()):
                        if stack.drafts:
                            kind, _, ident = doc_key.partition(":")
                            clean_text = remove_meta(stack.current())
                            new_v = store.save_new_version(kind, ident, clean_text)
                            console.print(f"[green]✔ {kind} '{ident}' сохранён как v{new_v}[/green]")
                    break
                elif choice == "2":
                    break
                else:
                    render_focused_view(ctx)
                    continue
            break

        if command_line.startswith("/help") or command_line == "/?":
            clear_screen()
            registry.dispatch(ctx, parser.parse("/help"))
            wait_input()
            render_focused_view(ctx)
            continue

        if command_line.startswith("/tasks"):
            clear_screen()
            registry.dispatch(ctx, parser.parse("/tasks"))
            wait_input()
            render_focused_view(ctx)
            continue

        if command_line.startswith("/files"):
            clear_screen()
            registry.dispatch(ctx, parser.parse(command_line))
            wait_input()
            render_focused_view(ctx)
            continue

        if command_line.startswith("/"):
            try:
                parsed_cmd = parser.parse(command_line)
                cmd_name = parsed_cmd.name
                registry.dispatch(ctx, parsed_cmd)

                if cmd_name in ("check", "fix", "chapter"):
                    wait_input()

                render_focused_view(ctx)
            except registry.NavigationWarning as e:
                from rich.panel import Panel
                import rich.box as box
                console.print(Panel(
                    f"[yellow]{e}[/yellow]",
                    border_style="yellow",
                    box=box.ROUNDED,
                    title="[bold #f9e2af]Предупреждение[/bold #f9e2af]"
                ))
                wait_input()
                render_focused_view(ctx)
            except Exception as e:
                from rich.panel import Panel
                import rich.box as box
                console.print(Panel(
                    f"[red]Ошибка выполнения команды: {e}[/red]",
                    border_style="red",
                    box=box.ROUNDED
                ))
                wait_input()
                render_focused_view(ctx)
            continue

        if ctx.focus_stack:
            from rich.panel import Panel
            import rich.box as box
            console.print(Panel(
                "[yellow]Обсуждение доступно только на уровне всего документа. "
                "Используйте /back, чтобы вернуться на уровень главы.[/yellow]",
                border_style="yellow",
                box=box.ROUNDED
            ))
            wait_input()
            render_focused_view(ctx)
            continue

        if ctx.current_kind not in ("chapter", "lore"):
            from rich.panel import Panel
            import rich.box as box
            console.print(Panel(
                "[yellow]Сначала откройте документ с помощью команды [bold]/new[/bold] или [bold]/lore[/bold].[/yellow]",
                border_style="yellow",
                box=box.ROUNDED
            ))
            wait_input()
            render_focused_view(ctx)
            continue

        agent_key = "screenwriter" if ctx.current_kind == "chapter" else "lore"
        session = ctx.sessions.get(agent_key)
        if session is None:
            from prompts import loader
            from core.agents.session import AgentSession
            from core.commands.handlers import build_bible_context

            panel = cfg["panels"][agent_key]
            bible_ctx = build_bible_context(ctx.store)
            system_instructions = loader.get_prompt(agent_key, panel=panel, bible_context=bible_ctx)

            session = AgentSession(agent_key, system_instructions, project_path)
            ctx.sessions[agent_key] = session

        try:
            label = "Сценарист размышляет..." if agent_key == "screenwriter" else "Лоровед размышляет..."
            response = call_with_progress(
                console, label, session.send, command_line,
                api_key=cfg.get("gemini_api_key"),
                model_path=cfg.get("gemini_model", ""),
                temperature=cfg["agent_temperature"][agent_key],
                top_p=cfg["agent_top_p"][agent_key],
                settings_snapshot=cfg["panels"][agent_key],
                mock_mode=cfg.get("mock_mode", False)
            )
            ctx.discussion.append({"role": "user", "text": command_line})
            ctx.discussion.append({"role": "model", "text": response})
            render_focused_view(ctx)
        except Exception as e:
            from rich.panel import Panel
            import rich.box as box
            console.print(Panel(
                f"[red]Ошибка обсуждения: {e}[/red]",
                border_style="red",
                box=box.ROUNDED
            ))
            wait_input()
            render_focused_view(ctx)