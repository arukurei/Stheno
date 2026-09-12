from pathlib import Path

DEFAULT_VAULT_PATH = r"/home/alkrei/Документы/Обсидиан/Stheno"
DEFAULT_TEMPERATURE = 1.0
FALLBACK_MODEL = "gemini-2.5-flash"

ALWAYS_ALLOWED = {"/setup", "/key", "/help", "/?", "/exit"}


def resolve_vault_path(argv) -> Path:
    if len(argv) > 1:
        return Path(argv[1]).expanduser().resolve()
    return Path(DEFAULT_VAULT_PATH).expanduser().resolve()


COLORS = {
    "mauve": "#cba6f7",
    "green": "#a6e3a1",
    "red": "#f38ba8",
    "peach": "#fab387",
    "yellow": "#f9e2af",
    "teal": "#94e2d5",
    "blue": "#89b4fa",
    "subtext": "#a6adc8",
    "muted": "#6c7086",
    "surface": "#313244",
}