from pathlib import Path
import os
from dotenv import load_dotenv, set_key

DEFAULT_VAULT_PATH = r"/home/alkrei/Документы/Обсидиан/Stheno"

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ENV_FILE = PROJECT_ROOT / ".env"
WEB_VAULTS_DIR = PROJECT_ROOT / "web_vaults"
WEB_STORAGE_LIMIT_MB = 10

ALWAYS_ALLOWED = {"/setup", "/key", "/help", "/?", "/exit"}


def load_env_api_key() -> str:
    load_dotenv(ENV_FILE, override=True)
    return os.getenv("GEMINI_API_KEY", "").strip()


def save_env_api_key(key: str) -> None:
    ENV_FILE.touch(exist_ok=True)
    set_key(ENV_FILE, "GEMINI_API_KEY", key.strip())


def resolve_vault_path(argv) -> Path:
    if len(argv) > 1: return Path(argv[1]).expanduser().resolve()
    return Path(DEFAULT_VAULT_PATH).expanduser().resolve()


COLORS = {"mauve": "#cba6f7",
          "green": "#a6e3a1",
          "red": "#f38ba8",
          "peach": "#fab387",
          "yellow": "#f9e2af",
          "teal": "#94e2d5",
          "blue": "#89b4fa",
          "subtext": "#a6adc8",
          "muted": "#6c7086",
          "surface": "#313244"}