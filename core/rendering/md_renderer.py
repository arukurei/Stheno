# core/rendering/md_renderer.py
import os
import re
from rich.console import Console, Group
from rich.panel import Panel
from rich.table import Table
from rich.markdown import Markdown
from rich.prompt import Prompt
import rich.box as box

try:
    import copykitten
except ImportError:
    copykitten = None

CALLOUT_STYLES = {
    "info": {"color": "blue", "title": "ℹ Info", "box": box.SIMPLE},
    "note": {"color": "cyan", "title": "📝 Note", "box": box.SIMPLE},
    "tip": {"color": "green", "title": "💡 Tip", "box": box.SIMPLE},
    "warning": {"color": "yellow", "title": "⚠️ Warning", "box": box.SIMPLE},
    "attention": {"color": "yellow", "title": "⚠️ Attention", "box": box.SIMPLE},
    "error": {"color": "red", "title": "❌ Error", "box": box.SIMPLE},
    "danger": {"color": "red", "title": "🔥 Danger", "box": box.SIMPLE},
    "success": {"color": "green", "title": "✔ Success", "box": box.SIMPLE},
    "quote": {"color": "magenta", "title": "💬 Quote", "box": box.SIMPLE},
    "dialogue-draft": {"color": "#cdd6f4", "title": "💬 ДИАЛОГ (ЧЕРНОВИК)", "box": box.ROUNDED},
    "dialogue-done": {"color": "#89b4fa", "title": "💬 ДИАЛОГ (ГОТОВО)", "box": box.ROUNDED},
    "analysis": {"color": "#7f849c", "title": "📊 РАЗБОР И ЛОР", "box": box.ROUNDED},
    "paradox": {"color": "magenta", "title": "🌀 Paradox", "box": box.DOUBLE},
}


def render_status_header(console: Console, ctx):
    if not ctx.current_kind or not ctx.current_identifier:
        return

    doc = ctx.store.find_doc_by_id(ctx.current_kind, ctx.current_identifier)

    max_v = doc.max_version if doc else 0
    canon_v = doc.current_version if doc else 0
    num_drafts = len(ctx.draft_stack.drafts)

    timeline_parts = []
    for v in range(1, max_v + 1):
        if ctx.viewing_version == v:
            if v == canon_v:
                timeline_parts.append(f"[bold #89b4fa]v{v}[/bold #89b4fa]")
            else:
                timeline_parts.append(f"[bold #a6e3a1]v{v}[/bold #a6e3a1]")
        else:
            timeline_parts.append(f"[dim]v{v}[/dim]")

    for d_idx in range(num_drafts):
        if ctx.viewing_version == 0 and ctx.draft_stack.pointer == d_idx:
            timeline_parts.append(f"[bold #cdd6f4]черновик_{d_idx + 1}[/bold #cdd6f4]")
        else:
            timeline_parts.append(f"[dim]черновик_{d_idx + 1}[/dim]")

    timeline_str = " -> ".join(timeline_parts) if timeline_parts else "[dim]Пусто[/dim]"

    table = Table(box=None, show_header=False, padding=(0, 2))
    table.add_column(justify="right", style="bold #7f849c")
    table.add_column(justify="left", style="white")

    display_name = doc.display_name if doc else str(ctx.current_identifier)
    if ctx.current_kind == "chapter":
        table.add_row("Документ:", display_name)
    else:
        cat = doc.category if (doc and doc.category) else "lore"
        table.add_row("Документ:", f"{display_name} ({cat})")

    table.add_row("Таймлайн:", timeline_str)

    file_signature = f"chapters/{str(ctx.current_identifier).zfill(3)}" if ctx.current_kind == "chapter" else f"lore/{ctx.current_identifier}"

    from core.checks.tasks import TaskManager
    tm = TaskManager(ctx.project_path)
    task_data = tm.load_tasks()
    last_checked = task_data.get("last_checked", "")
    matching_tasks = sum(1 for task in task_data.get("items", []) if file_signature in task.get("files", []))

    check_date = last_checked[:10] if last_checked else "—"

    if not last_checked:
        table.add_row("Аудит лора:", "❔ ещё не проверялось (новый файл)")
    elif matching_tasks > 0:
        table.add_row("Аудит лора:",
                      f"[yellow]⚠ {matching_tasks} нестыковок[/yellow] [dim](проверено {check_date})[/dim]")
    else:
        table.add_row("Аудит лора:", f"[green]✅ синхронизирован[/green] [dim](проверено {check_date})[/dim]")

    usage_limits = ctx.cfg.get("usage_limits", {})
    if any(usage_limits.get(k) for k in ("rpm", "tpm", "rpd")):
        from core.logging.usage_tracker import estimate_usage
        usage = estimate_usage(ctx.project_path)

        parts = []
        if usage_limits.get("rpm"):
            parts.append(f"RPM {usage['rpm_used']}/{usage_limits['rpm']}")
        if usage_limits.get("tpm"):
            parts.append(f"TPM {usage['tpm_used'] // 1000}K/{usage_limits['tpm'] // 1000}K")
        if usage_limits.get("rpd"):
            parts.append(f"RPD {usage['rpd_used']}/{usage_limits['rpd']}")

        style = "#585b70"
        if usage_limits.get("rpd") and usage["rpd_used"] / usage_limits["rpd"] >= 0.8:
            style = "#f9e2af"

        table.add_row("Лимиты API:", f"[{style}]{' · '.join(parts)}[/{style}]")

    console.print(
        Panel(table, border_style="#a6e3a1", box=box.ROUNDED, title="[bold #a6e3a1]Статус Документа[/bold #a6e3a1]"))


def resolve_transclusions(text: str, project_path: str, depth: int = 0) -> str:
    if depth > 3 or not project_path: return text
    pattern = r"!\[\[([^\]#]+)(?:#[^\]]*)?\]\]"

    def replace_match(match):
        filename = match.group(1).strip()
        if not filename.endswith(".md"): filename += ".md"
        full_path = os.path.join(project_path, filename)
        if os.path.exists(full_path):
            try:
                with open(full_path, "r", encoding="utf-8") as f:
                    content = f.read()
                return resolve_transclusions(content, project_path, depth + 1)
            except Exception:
                return f"*[Error loading embed: {filename}]*"
        return f"*[Embed not found: {filename}]*"

    return re.sub(pattern, replace_match, text)


def preprocess_markdown(text: str) -> str:
    text = re.sub(r"\[\[([^\]|]+)\|([^\]]+)\]\]", r"**\2** (*\1*)", text)
    text = re.sub(r"\[\[([^\]]+)\]\]", r"**\1**", text)
    text = re.sub(r"==([^=]+)==", r"**[HL: \1]**", text)
    lines = []
    for line in text.splitlines():
        if re.match(r"^\s*-\s*\[\s*\]", line):
            line = re.sub(r"^\s*-\s*\[\s*\]", "▢ ", line)
        elif re.match(r"^\s*-\s*\[[xX]\]", line):
            line = re.sub(r"^\s*-\s*\[[xX]\]", "🗹 ", line)
        lines.append(line)
    return "\n".join(lines)


def parse_blocks(text: str) -> list:
    lines = text.splitlines()
    blocks = []
    current_block = []
    in_callout = False
    callout_type = ""
    callout_title = ""

    def flush():
        nonlocal in_callout, callout_type, callout_title
        if not current_block: return
        if in_callout:
            filtered_lines = []
            for line in current_block:
                stripped = line.strip()
                if callout_type in ("dialogue-draft", "dialogue-done") and (
                        stripped.lower().startswith("участники:") or stripped.lower().startswith("подтекст:")):
                    continue
                if stripped:
                    filtered_lines.append(stripped)

            content_formatted = "\n\n".join(filtered_lines)
            blocks.append(
                {"type": "callout", "callout_type": callout_type, "title": callout_title, "content": content_formatted})
        else:
            content = "\n".join(current_block)
            blocks.append({"type": "markdown", "content": content})
        current_block.clear()

    for line in lines:
        stripped = line.strip()
        if stripped.startswith(">"):
            content_line = stripped[1:].strip()
            match = re.match(r"^\[!([a-zA-Z0-9_-]+)\](?:\s*(.*))?$", content_line)
            if match:
                flush()
                in_callout = True
                callout_type = match.group(1).lower()
                callout_title = match.group(2).strip() if match.group(2) else callout_type.capitalize()
            else:
                if in_callout:
                    current_block.append(content_line)
                else:
                    flush(); current_block.append(line)
        else:
            if in_callout: flush(); in_callout = False
            current_block.append(line)

    flush()
    return blocks


def render_obsidian_markdown(console: Console, raw_text: str, project_path: str = None, title: str = None,
                             border_style: str = "#cdd6f4", box_style=None):
    # Отрезаем YAML-шапку перед отрисовкой в интерфейсе (защита от вывода каши)
    from core.documents.frontmatter import parse_frontmatter
    _, clean_text = parse_frontmatter(raw_text)

    text = resolve_transclusions(clean_text, project_path)
    text = preprocess_markdown(text)
    blocks = parse_blocks(text)
    renderables = []

    for b in blocks:
        if b["type"] == "markdown":
            if b["content"].strip(): renderables.append(Markdown(b["content"]))
        elif b["type"] == "callout":
            c_type = b["callout_type"]
            style_config = CALLOUT_STYLES.get(c_type, {"color": "#7f849c", "title": c_type.capitalize()})
            c_title = b["title"] if b["title"] else style_config["title"]
            inner_md = Markdown(b["content"])
            panel = Panel(
                inner_md,
                title=f"[bold {style_config['color']}]{c_title}[/bold {style_config['color']}]",
                border_style=style_config["color"],
                box=style_config.get("box", box.ROUNDED),
                expand=False
            )
            renderables.append(panel)

    group = Group(*renderables)
    if title:
        panel_kwargs = {"title": title, "border_style": border_style}
        if box_style is not None:
            panel_kwargs["box"] = box_style
        console.print(Panel(group, **panel_kwargs))
    else:
        console.print(group)
    handle_code_block_copy(console, raw_text)


def handle_code_block_copy(console: Console, text: str):
    blocks = re.findall(r"```(?!tasks\b)(?!canon-patch\b)[a-zA-Z0-9_-]*\n(.*?)\n```", text, re.DOTALL)
    blocks = [b.strip() for b in blocks if b.strip()]
    if not blocks: return
    console.print("\n[bold #a6e3a1]📋 Detected code blocks inside output:[/bold #a6e3a1]")
    for idx, block in enumerate(blocks, 1):
        preview = block.splitlines()[0] if block.splitlines() else ""
        if len(preview) > 50: preview = preview[:47] + "..."
        console.print(f"  [{idx}] Copy block (Preview: [italic #7f849c]{preview}[/italic #7f849c])")
    console.print("  [0] Skip copying\n")
    try:
        copy_choice = input("Select block to copy [0-N] > ").strip()
    except (KeyboardInterrupt, EOFError):
        copy_choice = "0"
    if copy_choice and copy_choice != "0" and copy_choice.isdigit():
        idx_val = int(copy_choice)
        if 1 <= idx_val <= len(blocks):
            try:
                if copykitten:
                    copykitten.copy(blocks[idx_val - 1])
                    console.print("[green]✔ Block copied to clipboard successfully![/green]")
                else:
                    console.print("[red]Clipboard helper (copykitten) is not available.[/red]")
            except Exception as e:
                console.print(f"[red]Copy failed: {e}[/red]")