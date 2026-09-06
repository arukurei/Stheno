# core/ui/page.py
import os
import sys
import getpass
import threading
from rich.progress import Progress, SpinnerColumn, TextColumn
from rich.prompt import Prompt
from rich.panel import Panel
from rich.table import Table
from rich.markdown import Markdown
from rich.align import Align
from rich.console import Group
import rich.box as box
from core.rendering import md_renderer


def clear_screen():
    os.system('clear' if os.name == 'posix' else 'cls')


def wait_input():
    getpass.getpass("\n\033[5mPress Enter to continue \033[0m")
    clear_screen()


def current_document_text(ctx) -> str | None:
    if not ctx.current_kind or ctx.current_identifier is None:
        return None
    if ctx.viewing_version == 0:
        return ctx.draft_stack.current()
    return ctx.store.get_version_text(ctx.current_kind, ctx.current_identifier, ctx.viewing_version)


def doc_title(ctx) -> str:
    if not ctx.current_kind or ctx.current_identifier is None:
        return "Writers' Room"

    doc = ctx.store.find_doc_by_id(ctx.current_kind, ctx.current_identifier)
    if not doc:
        return f"{ctx.current_kind}: {ctx.current_identifier}"

    if ctx.current_kind == "chapter":
        ch_num = str(doc.number).zfill(3) if doc.number is not None else str(doc.id).zfill(3)
        raw_name = doc.display_name
        # Если имя имеет вид "002 - Бам бам" -> превращаем в "Бам бам (глава 002)"
        if " - " in raw_name:
            _, _, custom_title = raw_name.partition(" - ")
            return f"{custom_title} (глава {ch_num})"
        elif raw_name == ch_num or raw_name == str(doc.number):
            return f"Глава {ch_num}"
        else:
            return f"{raw_name} (глава {ch_num})"

    if ctx.current_kind == "lore":
        return f"{doc.display_name} [id: /{doc.id}]"

    return "Writers' Room"


def render_discussion_thread(console, discussion: list[dict]):
    if not discussion:
        return

    bubbles = []
    for turn in discussion:
        if turn["role"] == "user":
            bubble = Panel(
                Markdown(turn["text"]),
                border_style="#89b4fa",
                box=box.ROUNDED,
                title="[bold #89b4fa]Вы[/bold #89b4fa]",
                title_align="right",
                expand=False
            )
            bubbles.append(Align.right(bubble))
        else:
            bubble = Panel(
                Markdown(turn["text"]),
                border_style="#a6e3a1",
                box=box.ROUNDED,
                title="[bold #a6e3a1]ИИ[/bold #a6e3a1]",
                title_align="left",
                expand=False
            )
            bubbles.append(Align.left(bubble))

    main_panel = Panel(
        Group(*bubbles),
        title="[bold #cba6f7]💬 Обсуждение (сбросится при изменении документа)[/bold #cba6f7]",
        border_style="#45475a",
        box=box.ROUNDED,
        expand=True
    )
    console.print(main_panel)


def render_command_legend(console, current_kind: str | None):
    table = Table(box=None, show_header=False, padding=(0, 2))

    for _ in range(4):
        table.add_column(justify="left")

    sep = "[#45475a]│[/]"

    if current_kind == "chapter":
        table.add_row("[#9399b2]/rewrite <правки>[/]", f"{sep} [#9399b2]/next /prev[/]", f"{sep} [#9399b2]/save[/]", f"{sep} [#9399b2]/dialog <N>[/]")
        table.add_row("[#585b70]/paragraph <N>[/]", f"{sep} [#585b70]/sentence <N>[/]", f"{sep} [#585b70]/files[/]", f"{sep} [#585b70]/continue[/]")
        table.add_row("[#585b70]/delete[/]", f"{sep} [#585b70]/name <имя>[/]", f"{sep} [#585b70]/choose[/]", f"{sep} [#585b70]/help[/]")
        table.add_row("[#585b70]/check   /tasks[/]", f"{sep} [#585b70]/fix <id>[/]", f"{sep} [#585b70]/back[/]", "")
    elif current_kind == "lore":
        table.add_row("[#9399b2]/rewrite <правки>[/]", f"{sep} [#9399b2]/next /prev[/]", f"{sep} [#9399b2]/save[/]", f"{sep} [#9399b2]/lore <мысль>[/]")
        table.add_row("[#585b70]/paragraph <N>[/]", f"{sep} [#585b70]/sentence <N>[/]", f"{sep} [#585b70]/files[/]", f"{sep} [#585b70]/continue[/]")
        table.add_row("[#585b70]/delete[/]", f"{sep} [#585b70]/name <имя>[/]", f"{sep} [#585b70]/tasks[/]", f"{sep} [#585b70]/choose[/]")
        table.add_row("[#585b70]/fix <id>[/]", f"{sep} [#585b70]/back[/]", f"{sep} [#585b70]/help[/]", "")
    else:
        table.add_row("[#9399b2]/new <бриф>[/]", f"{sep} [#9399b2]/lore <мысль>[/]", f"{sep} [#9399b2]/<id_файла>[/]", f"{sep} [#9399b2]/files[/]")
        table.add_row("[#585b70]/check   /tasks[/]", f"{sep} [#585b70]/fix <id>[/]", f"{sep} [#585b70]/help[/]", "")

    panel = Panel(
        table,
        border_style="#313244",
        box=box.ROUNDED,
        title="[#585b70] Команды Управления [/#585b70]",
        title_align="left"
    )
    console.print(panel)


def render_focus_legend(console, focus_kind: str, back_target: str):
    table = Table(box=None, show_header=False, padding=(0, 2))
    for _ in range(3):
        table.add_column(justify="left")
    sep = "[#45475a]│[/]"

    if focus_kind in ("paragraph", "dialogue"):
        table.add_row("[#9399b2]/rewrite <правки>[/]", f"{sep} [#9399b2]/sentence <N>[/]", f"{sep} [#9399b2]/back[/]")
        # ФИКС: Замена на hex-цвет #585b70 для стабильной серости на macOS/Linux
        table.add_row("[#585b70]переписать блок[/#585b70]", f"{sep} [#585b70]открыть строку[/#585b70]", f"{sep} [#585b70]назад {back_target}[/#585b70]")
    else:
        table.add_row("[#9399b2]/rewrite <правки>[/]", f"{sep} [#9399b2]/back[/]", "")
        table.add_row("[#585b70]переписать строку[/#585b70]", f"{sep} [#585b70]назад {back_target}[/#585b70]", "")

    panel = Panel(
        table,
        border_style="#313244",
        box=box.ROUNDED,
        title="[#585b70] Управление Фокусом [/#585b70]",
        title_align="left"
    )
    console.print(panel)


def render_page(ctx):
    clear_screen()
    text = current_document_text(ctx) if (ctx.current_kind and ctx.current_identifier is not None) else None

    if text:
        doc = ctx.store.find_doc_by_id(ctx.current_kind, ctx.current_identifier)
        canon_v = doc.current_version if doc else 1

        if ctx.viewing_version == 0:
            border_color = "#cdd6f4"
        elif ctx.viewing_version == canon_v:
            border_color = "#89b4fa"
        else:
            border_color = "#a6e3a1"

        md_renderer.render_obsidian_markdown(
            ctx.console, text, project_path=ctx.project_path,
            title=doc_title(ctx),
            border_style=border_color, box_style=box.ROUNDED
        )

        if ctx.discussion:
            ctx.console.print()
            render_discussion_thread(ctx.console, ctx.discussion)

        ctx.console.print()
        md_renderer.render_status_header(ctx.console, ctx)
    else:
        ctx.current_kind = None
        ctx.current_identifier = None
        ctx.draft_stack.clear()
        ctx.discussion.clear()

        ctx.console.print(Panel(
            "[bold #a6e3a1]Welcome to the Workspace![/bold #a6e3a1]\n"
            "Чтобы начать работу, откройте или создайте документ:",
            border_style="#a6e3a1",
            box=box.ROUNDED
        ))

    ctx.console.print()
    render_command_legend(ctx.console, ctx.current_kind)


def render_paragraph_view(ctx):
    clear_screen()
    from core.documents.segments import segment_document
    from core.documents.sentences import split_all_sentences

    text = current_document_text(ctx)
    if not text:
        raise ValueError("Документ пуст.")

    focus = ctx.focus_stack[-1]
    segments = segment_document(text)
    paragraph = next((s for s in segments if s.index == focus.paragraph_index), None)

    if not paragraph:
        raise ValueError(f"Абзац #{focus.paragraph_index} не найден.")

    # ФИКС: Единая цепочка хлебных крошек
    doc_name = doc_title(ctx).replace("📖 ", "").replace("📚 ", "")
    ctx.console.print(Panel(
        f"[bold #a6e3a1]{doc_name} -> Абзац #{focus.paragraph_index}[/bold #a6e3a1]",
        border_style="#a6e3a1", box=box.ROUNDED
    ))
    ctx.console.print()

    sentences = [s for s in split_all_sentences(text) if s.paragraph_index == focus.paragraph_index]

    if not sentences:
        content = f"[dim]{paragraph.text}[/dim]"
    else:
        rendered_lines = []
        for s in sentences:
            rendered_lines.append(f"[bold #89b4fa]{s.local_index}.[/bold #89b4fa] {s.text}")
        content = "\n\n".join(rendered_lines)

    ctx.console.print(Panel(
        content,
        title="[bold #cba6f7]Предложения абзаца[/bold #cba6f7]",
        border_style="#45475a",
        box=box.ROUNDED
    ))

    ctx.console.print()
    render_focus_legend(ctx.console, "paragraph", "к главе")


def render_sentence_view(ctx):
    clear_screen()
    from core.documents.sentences import split_all_sentences, get_sentence_in_paragraph, get_sentence_by_global

    text = current_document_text(ctx)
    if not text:
        raise ValueError("Документ пуст.")

    focus = ctx.focus_stack[-1]
    sentences = split_all_sentences(text)

    try:
        if focus.paragraph_index is not None:
            target = get_sentence_in_paragraph(sentences, focus.paragraph_index, focus.sentence_index)
        else:
            target = get_sentence_by_global(sentences, focus.sentence_index)
    except ValueError as e:
        ctx.console.print(f"[red]{e}[/red]")
        return

    same_paragraph = [s for s in sentences if s.paragraph_index == target.paragraph_index]
    pos = same_paragraph.index(target)

    # ФИКС: Единая цепочка хлебных крошек
    doc_name = doc_title(ctx).replace("📖 ", "").replace("📚 ", "")
    if focus.paragraph_index is not None:
        breadcrumb = f"{doc_name} -> Абзац #{focus.paragraph_index} -> Предложение #{focus.sentence_index}"
    else:
        breadcrumb = f"{doc_name} -> Предложение #{focus.sentence_index}"

    ctx.console.print(Panel(
        f"[bold #a6e3a1]{breadcrumb}[/bold #a6e3a1]",
        border_style="#a6e3a1", box=box.ROUNDED
    ))
    ctx.console.print()

    card_parts = []
    if pos > 0:
        card_parts.append(f"[dim #7f849c]▲ Контекст до:\n{same_paragraph[pos - 1].text}[/dim #7f849c]")

    card_parts.append(f"[bold #a6e3a1]▶ Редактируемое предложение:\n{target.text}[/bold #a6e3a1]")

    if pos < len(same_paragraph) - 1:
        card_parts.append(f"[dim #7f849c]▼ Контекст после:\n{same_paragraph[pos + 1].text}[/dim #7f849c]")

    ctx.console.print(Panel(
        "\n\n".join(card_parts),
        title="[bold #a6e3a1]Фрагмент текста[/bold #a6e3a1]",
        border_style="#a6e3a1",
        box=box.ROUNDED
    ))

    ctx.console.print()
    back_target = "к абзацу" if focus.paragraph_index is not None else "к главе"
    render_focus_legend(ctx.console, "sentence", back_target)


def render_dialogue_view(ctx):
    clear_screen()
    from core.dialogue.blocks import find_dialogue_block, split_dialogue_lines

    text = current_document_text(ctx)
    focus = ctx.focus_stack[-1]
    block = find_dialogue_block(text, focus.dialogue_number)

    if not block:
        raise ValueError(f"Диалоговый блок #{focus.dialogue_number} не найден.")

    is_draft = (block["status"] == "dialogue-draft")
    border_color = "#cdd6f4" if is_draft else "#89b4fa"
    status_label = "ЧЕРНОВИК" if is_draft else "ГОТОВО"

    # ФИКС: Очищен заголовок диалога
    doc_name = doc_title(ctx).replace("📖 ", "").replace("📚 ", "")
    header_text = f"[bold {border_color}]{doc_name} -> Диалог #{focus.dialogue_number} ({status_label})[/bold {border_color}]\n"
    header_text += f"[dim]Участники: {block['participants'] or '—'}\nПодтекст: {block['subtext'] or '—'}[/dim]"

    ctx.console.print(Panel(header_text, border_style=border_color, box=box.ROUNDED))
    ctx.console.print()

    lines = split_dialogue_lines(block["raw"])
    if not lines:
        content = "[dim]Диалог абсолютно пуст. Наберите /rewrite, чтобы создать первую версию.[/dim]"
    else:
        rendered_lines = []
        for i, line in enumerate(lines, 1):
            rendered_lines.append(f"[bold #89b4fa]{i}.[/bold #89b4fa] {line}")
        content = "\n\n".join(rendered_lines)

    ctx.console.print(Panel(
        content,
        title=f"[bold {border_color}]Реплики сцены[/bold {border_color}]",
        border_style=border_color,
        box=box.ROUNDED
    ))

    ctx.console.print()
    render_focus_legend(ctx.console, "dialogue", "к главе")


def render_dialogue_line_view(ctx):
    clear_screen()
    from core.dialogue.blocks import find_dialogue_block, split_dialogue_lines

    text = current_document_text(ctx)
    focus = ctx.focus_stack[-1]
    block = find_dialogue_block(text, focus.dialogue_number)

    if not block or block["status"] != "dialogue-done":
        raise ValueError(f"Диалог #{focus.dialogue_number} не найден или ещё не сгенерирован.")

    lines = split_dialogue_lines(block["raw"])
    idx = focus.dialogue_line_index
    if not (1 <= idx <= len(lines)):
        raise ValueError(f"Реплика #{idx} не найдена в диалоге #{focus.dialogue_number}.")

    target = lines[idx - 1]

    # ФИКС: Единая цепочка хлебных крошек
    doc_name = doc_title(ctx).replace("📖 ", "").replace("📚 ", "")
    ctx.console.print(Panel(
        f"[bold #a6e3a1]{doc_name} -> Диалог #{focus.dialogue_number} -> Реплика #{idx}[/bold #a6e3a1]",
        border_style="#a6e3a1", box=box.ROUNDED
    ))
    ctx.console.print()

    card_parts = []
    if idx > 1:
        card_parts.append(f"[dim #7f849c]▲ Контекст до:\n{lines[idx - 2]}[/dim #7f849c]")

    card_parts.append(f"[bold #a6e3a1]▶ Редактируемая реплика:\n{target}[/bold #a6e3a1]")

    if idx < len(lines):
        card_parts.append(f"[dim #7f849c]▼ Контекст после:\n{lines[idx]}[/dim #7f849c]")

    ctx.console.print(Panel(
        "\n\n".join(card_parts),
        title="[bold #a6e3a1]Реплика в контексте[/bold #a6e3a1]",
        border_style="#a6e3a1",
        box=box.ROUNDED
    ))

    ctx.console.print()
    render_focus_legend(ctx.console, "dialogue_line", f"к диалогу #{focus.dialogue_number}")


def render_focused_view(ctx):
    if not ctx.focus_stack:
        render_page(ctx)
        return
    top = ctx.focus_stack[-1]
    if top.kind == "paragraph":
        render_paragraph_view(ctx)
    elif top.kind == "sentence":
        render_sentence_view(ctx)
    elif top.kind == "dialogue":
        render_dialogue_view(ctx)
    elif top.kind == "dialogue_line":
        render_dialogue_line_view(ctx)


def call_with_progress(console, description: str, fn, *args, **kwargs):
    box_data: dict = {}

    def target():
        try:
            if "console" not in kwargs:
                kwargs["console"] = console
            box_data["result"] = fn(*args, **kwargs)
        except Exception as e:
            box_data["error"] = e

    t = threading.Thread(target=target)
    with Progress(
            SpinnerColumn(), TextColumn("[progress.description]{task.description}"),
            console=console, transient=True
    ) as progress:
        progress.add_task(description, total=None)
        t.start()
        while t.is_alive():
            t.join(timeout=0.1)

    if "error" in box_data:
        raise box_data["error"]
    return box_data["result"]


def confirm_switch_away(ctx) -> str:
    return "proceed"