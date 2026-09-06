# app/config.py
import os
import json
import copy

VERSION = "v2.0.0"
CONFIG_PATH = os.path.expanduser("~/.writers_room_config.json")

DEFAULT_CONFIG = {
    "gemini_api_key": "",
    "gemini_model": "",
    "project_path": os.path.expanduser("~/WritersRoomProject"),
    "mock_mode": False,
    "agent_temperature": {
        "lore": 0.3,
        "dialogue": 1.0,
        "screenwriter": 0.8
    },
    "agent_top_p": {
        "lore": 0.8,
        "dialogue": 0.95,
        "screenwriter": 0.9
    },
    "panels": {
        "lore": {
            "DETAIL_LEVEL": "auto",
            "CONSISTENCY_STRICTNESS": "auto",
            "GENRE_LOGIC": "auto",
            "NAMING_CONVENTION": "auto",
            "PROACTIVITY": "auto"
        },
        "dialogue": {
            "SUBTEXT_DENSITY": "auto",
            "PROFANITY": "auto",
            "DIALECT_ACCENT": "auto",
            "BANTER_VS_TENSION": "auto",
            "MONOLOGUE_TOLERANCE": "auto",
            "ERA_REGISTER": "auto"
        },
        "screenwriter": {
            "STYLE_REFERENCE": "auto",
            "LANGUAGE_REGISTER": "auto",
            "SENTENCE_RHYTHM": "auto",
            "DESCRIPTIVENESS": "auto",
            "METAPHOR_DENSITY": "auto",
            "TONE": "auto",
            "HUMOR_LEVEL": "auto",
            "SENTIMENT_RESTRAINT": "auto",
            "FORMAT": "рассказ",
            "POV": "auto",
            "PACING": "auto",
            "CHAPTER_LENGTH": "auto",
            "TIME_STRUCTURE": "auto",
            "DARKNESS_LEVEL": "5",
            "VIOLENCE_EXPLICITNESS": "auto",
            "ROMANCE_EXPLICITNESS": "auto",
            "PROFANITY": "auto",
            "LENGTH_PER_RESPONSE": "auto",
            "CREATIVE_FREEDOM": "auto",
            "ENDING_STYLE": "auto"
        }
    }
}


def _deep_fill_defaults(cfg: dict, defaults: dict) -> dict:
    for key, default_value in defaults.items():
        if key not in cfg:
            cfg[key] = copy.deepcopy(default_value)
        elif isinstance(default_value, dict) and isinstance(cfg.get(key), dict):
            _deep_fill_defaults(cfg[key], default_value)
    return cfg


def load_config() -> dict:
    if os.path.exists(CONFIG_PATH):
        try:
            with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                cfg = json.load(f)
                cfg = _deep_fill_defaults(cfg, DEFAULT_CONFIG)
                return cfg
        except Exception:
            pass
    return copy.deepcopy(DEFAULT_CONFIG)


def save_config(cfg: dict):
    with open(CONFIG_PATH, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)