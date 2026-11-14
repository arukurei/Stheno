from pathlib import Path

DEFAULT_VAULT_PATH = r"/home/alkrei/Документы/Обсидиан/Stheno"
DEFAULT_TEMPERATURE = 1.0
FALLBACK_MODEL = ""

TTL_STATUS_BLOCK = 10.0 # Время жизни служебных системных плашек (/setup, /key, /star) в секундах

import os

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = PROJECT_ROOT / ".env"
WEB_VAULTS_DIR = PROJECT_ROOT / "web_vaults"

ALWAYS_ALLOWED = {"/setup", "/key", "/help", "/?", "/exit"}


def load_env_api_key() -> str:
    """Считывает GEMINI_API_KEY из окружения либо из локального файла .env."""
    if "GEMINI_API_KEY" in os.environ and os.environ["GEMINI_API_KEY"].strip(): return os.environ["GEMINI_API_KEY"].strip()
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line.startswith("GEMINI_API_KEY="):
                val = line.split("=", 1)[1].strip().strip("\"'")
                if val: return val
    return ""


def save_env_api_key(key: str) -> None:
    """Сохраняет API-ключ в локальный файл .env проекта (вне заметок Obsidian)."""
    lines = []
    if ENV_FILE.exists():
        lines = [line for line in ENV_FILE.read_text(encoding="utf-8").splitlines() if not line.strip().startswith("GEMINI_API_KEY=")]
    lines.append(f"GEMINI_API_KEY={key.strip()}")
    ENV_FILE.write_text("\n".join(lines) + "\n", encoding="utf-8")


def resolve_vault_path(argv) -> Path:
    if len(argv) > 1: return Path(argv[1]).expanduser().resolve()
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