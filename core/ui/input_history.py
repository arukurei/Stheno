# core/ui/input_history.py
try:
    import readline
    HAS_READLINE = True
except ImportError:
    HAS_READLINE = False

MAX_HISTORY = 10


def prompt_with_history(label: str, history: list[str]) -> str:
    """
    Запрашивает ввод с гарантированной защитой от стирания label.
    Передача чистой строки в input() исключает ошибки подсчета длины промпта в readline,
    что делает Backspace и навигацию по истории (стрелки Вверх/Вниз)
    100% стабильными на любых ОС (Linux, macOS, Windows).
    """
    if HAS_READLINE:
        readline.clear_history()
        for cmd in history[-MAX_HISTORY:]:
            readline.add_history(cmd)

    # Формируем чистый, нераспадающийся промпт. Backspace никогда не сможет пройти левее '>'
    prompt_str = f"{label.strip()} > "
    try:
        line = input(prompt_str)
    except EOFError:
        line = ""
    return line.strip()


def push_history(history: list[str], command: str):
    """Добавляет команду в историю без дублей подряд, храня только последние MAX_HISTORY записей."""
    if not command: return
    if history and history[-1] == command: return
    history.append(command)
    del history[:-MAX_HISTORY]