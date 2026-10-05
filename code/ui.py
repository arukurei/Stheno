import os
from pathlib import Path
from rich.console import Console
from rich.table import Table
from rich.panel import Panel
from rich import box
from rich.theme import Theme
from settings import COLORS

console = Console(theme=Theme(COLORS))


def clear_screen():
    os.system("cls" if os.name == "nt" else "clear")


def draw_box(content, border_color=COLORS["mauve"], title=""):
    return Panel(
        content,
        box=box.ROUNDED,
        border_style=border_color,
        title=title,
        title_align="left",
        expand=False,
    )


def render_header(vault_path, current_model=""):
    header_text = (
        f"[bold mauve]🐍 Stheno[/bold mauve] [subtext]| AI Co-writer[/subtext]\n"
        f"[subtext]Хранилище:[/subtext] [teal]{vault_path}[/teal]"
    )
    console.print(draw_box(header_text, border_color=COLORS["mauve"]))


def render_help():
    table = Table(box=None, header_style=f"bold {COLORS['mauve']}", pad_edge=False)
    table.add_column("Команда", style=f"bold {COLORS['teal']}", width=22)
    table.add_column("Описание", style=COLORS["subtext"])

    table.add_row("/run [1|2|3]", "Выполнить задачу из слота input_N.md (по умолчанию 1)")
    table.add_row("/save <ID>", "Принять черновик в канон по месту нахождения")
    table.add_row("/status", "Показать активные черновики во всех папках")
    table.add_row("/check [scope]", "Аудит канона на противоречия (all|lore|chapters)")
    table.add_row("/key [ключ]", "Установить и проверить API-ключ")
    table.add_row("/setup", "Инициализировать структуру хранилища")
    table.add_row("/exit", "Выйти из программы (черновики сохраняются)")

    console.print(draw_box(table, border_color=COLORS["blue"], title=f"[bold {COLORS['blue']}]Команды[/bold {COLORS['blue']}]"))


def render_drafts_table(drafts: list[Path], vault_path: Path):
    if not drafts:
        return "[subtext]Черновиков пока нет[/subtext]"
    table = Table(box=None, header_style=f"bold {COLORS['mauve']}", pad_edge=False)
    table.add_column("ID", style=f"bold {COLORS['peach']}", justify="right", width=4)
    table.add_column("Файл", style=COLORS["teal"], width=16)
    table.add_column("Папка / Назначение", style=COLORS["subtext"], width=28)
    table.add_column("Размер", style=COLORS["muted"], justify="right")

    for d in drafts:
        raw_num = d.stem.split("_")[-1]
        idx = int(raw_num) if raw_num.isdigit() else d.stem
        rel_folder = str(d.parent.relative_to(vault_path))
        size_kb = f"{d.stat().st_size / 1024:.1f} KB"
        table.add_row(str(idx), d.name, rel_folder, size_kb)

    return draw_box(table, border_color=COLORS["peach"], title=f"[bold {COLORS['peach']}]Активные черновики[/bold {COLORS['peach']}]")