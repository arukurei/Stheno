# wizards/wizard_agent_panels.py
import os
import getpass
from rich.console import Console
from rich.panel import Panel
from rich.prompt import Prompt

import app.config as config

console = Console()
AGENT_LABELS = {"lore": "Лоровед", "dialogue": "Диалоговый мастер", "screenwriter": "Сценарист"}


def _clear_screen():
    os.system('clear' if os.name == 'posix' else 'cls')


def _wait_input():
    getpass.getpass("\n\033[5mPress Enter to continue \033[0m")
    _clear_screen()


def _edit_panel(agent_key: str, cfg: dict):
    panel = cfg["panels"][agent_key]
    while True:
        _clear_screen()
        console.print(
            Panel(f"[bold #a6e3a1]Панель настроек: {AGENT_LABELS[agent_key]}[/bold #a6e3a1]", border_style="#a6e3a1"))
        keys = list(panel.keys())
        for idx, key in enumerate(keys, 1):
            console.print(f" [{idx}] {key} = [#a9b2d3]{panel[key]}[/#a9b2d3]")
        console.print(
            f"\nTemperature: [#a9b2d3]{cfg['agent_temperature'][agent_key]}[/#a9b2d3]   Top-P: [#a9b2d3]{cfg['agent_top_p'][agent_key]}[/#a9b2d3]")
        console.print(f" [{len(keys) + 1}] Изменить Temperature\n [{len(keys) + 2}] Изменить Top-P\n [0] Назад\n")

        choice = Prompt.ask("[#a9b2d3]Выберите пункт для изменения[/#a9b2d3]",
                            choices=[str(i) for i in range(len(keys) + 3)], default="0")
        if choice == "0": return
        choice_i = int(choice)

        if choice_i == len(keys) + 1:
            try:
                cfg["agent_temperature"][agent_key] = float(Prompt.ask("Новое значение Temperature (0.0-2.0)"))
            except ValueError:
                console.print("[red]Некорректное число.[/red]"); _wait_input()
        elif choice_i == len(keys) + 2:
            try:
                cfg["agent_top_p"][agent_key] = float(Prompt.ask("Новое значение Top-P (0.0-1.0)"))
            except ValueError:
                console.print("[red]Некорректное число.[/red]"); _wait_input()
        else:
            key = keys[choice_i - 1]
            new_val = Prompt.ask(f"Новое значение для {key} (пусто = auto)", default="auto")
            panel[key] = new_val.strip() if new_val.strip() else "auto"
        config.save_config(cfg)


def run_agent_panels_wizard():
    cfg = config.load_config()
    while True:
        _clear_screen()
        console.print(Panel("[bold #a6e3a1]Настройки агентов[/bold #a6e3a1]\nВыберите агента.", border_style="#a6e3a1"))
        console.print(" [1] Лоровед\n [2] Диалоговый мастер\n [3] Сценарист")
        console.print(f" [4] Переключить mock-режим (сейчас: {'ВКЛЮЧЁН' if cfg.get('mock_mode') else 'выключен'})")
        console.print(" [0] Назад в главное меню\n")

        choice = Prompt.ask("[#a9b2d3]Выбор[/#a9b2d3]", choices=["0", "1", "2", "3", "4"], default="0")
        if choice == "0":
            return
        elif choice == "1":
            _edit_panel("lore", cfg)
        elif choice == "2":
            _edit_panel("dialogue", cfg)
        elif choice == "3":
            _edit_panel("screenwriter", cfg)
        elif choice == "4":
            cfg["mock_mode"] = not cfg.get("mock_mode", False)
            config.save_config(cfg)