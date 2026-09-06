# core/commands/parser.py
import shlex
import re
from dataclasses import dataclass, field

# Карта быстрых синонимов-хоткеев команд
ALIAS_MAP = {
    "rew": "rewrite",
    "del": "delete",
    "par": "paragraph",
    "snt": "sentence",
    "cnt": "continue",
    "up": "next",
    "n": "next",
    "down": "prev",
    "p": "prev"
}


@dataclass
class ParsedCommand:
    name: str
    positional: list[str] = field(default_factory=list)
    kwargs: dict[str, str] = field(default_factory=dict)
    raw: str = ""


def parse(line: str) -> ParsedCommand:
    stripped = line.strip()
    if not stripped.startswith("/"): raise ValueError("Команда должна начинаться с '/'")
    command_body = stripped[1:]
    if not command_body.strip(): raise ValueError("Команда не может состоять только из '/'")

    try:
        tokens = shlex.split(command_body, posix=True)
    except Exception as e:
        raise ValueError(f"Ошибка токенизации аргументов: {e}")

    if not tokens: raise ValueError("Пустая команда")

    raw_name = tokens[0].lower()

    # Автоматически преобразуем хоткеи в каноничные команды на лету
    name = ALIAS_MAP.get(raw_name, raw_name)

    positional = []
    kwargs = {}

    for token in tokens[1:]:
        if "=" in token:
            parts = token.split("=", 1)
            key = parts[0].strip()
            val = parts[1].strip()
            if re.match(r"^[a-zA-Zа-яА-ЯёЁ_][a-zA-Zа-яА-ЯёЁ0-9_.]*$", key):
                kwargs[key] = val
            else:
                positional.append(token)
        else:
            positional.append(token)

    return ParsedCommand(name=name, positional=positional, kwargs=kwargs, raw=line)