# main.py
import os
from app import config, theme
from app.menu import UniversalApp
from app.settings_screen import SettingsScreen
from wizards.wizard_lore import run_lore_wizard
from wizards.wizard_agent_panels import run_agent_panels_wizard


def action_router(app, selected_option):
    action = selected_option.get("action")

    if action == "quit":
        app.should_exit_program = True
        app.exit()
    elif action == "settings":
        app.push_screen(SettingsScreen())
    elif action == "workspace":
        with app.suspend():
            try:
                run_lore_wizard()
            except (KeyboardInterrupt, EOFError):
                pass
            except Exception as e:
                print(f"\n[Ошибка Кабинета]: {e}")
                input("Нажмите Enter для возврата в меню...")
        app.exit()  # Безопасно завершаем текущий экземпляр TUI для чистого перезапуска меню
    elif action == "agent_panels":
        with app.suspend():
            try:
                run_agent_panels_wizard()
            except (KeyboardInterrupt, EOFError):
                pass
        app.exit()


if __name__ == "__main__":
    while True:
        app = UniversalApp(
            logo=theme.ASCII_LOGO,
            options=theme.MENU_OPTIONS,
            version=config.VERSION,
            theme=theme.THEME,
            on_select=action_router
        )
        app.should_exit_program = False
        app.run()

        if getattr(app, "should_exit_program", False):
            break

    os.system('clear' if os.name == 'posix' else 'cls')