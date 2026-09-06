# prompts/loader.py
import os
import re

def extract_prompt_version(raw_text: str) -> tuple[str, str]:
    """
    Извлекает версию промпта из служебного комментария <!-- prompt_version: ... -->.
    Возвращает кортеж (версия, очищенный_текст).
    """
    match = re.match(r"<!--\s*prompt_version:\s*(\S+)\s*-->\n?", raw_text)
    if match:
        return match.group(1), raw_text[match.end():]
    return "unversioned", raw_text


def get_prompt(
        agent_key: str,
        panel: dict = None,
        bible_context: str = "",
        chars_in_scene: list = None,
        subtext: str = "",
        tone: str = "",
        ready_dialogue: str = ""
) -> str:
    """
    Читает текстовый файл шаблона из prompts/templates/<agent_key>.txt,
    вырезает версию промпта и подставляет переменные.
    """
    panel = panel or {}

    current_dir = os.path.dirname(__file__)
    template_path = os.path.join(current_dir, "templates", f"{agent_key}.txt")

    if not os.path.exists(template_path):
        raise FileNotFoundError(f"Template for agent '{agent_key}' not found at {template_path}")

    with open(template_path, "r", encoding="utf-8") as f:
        raw_text = f.read()

    # Вырезаем технический комментарий с версией
    _, text = extract_prompt_version(raw_text)

    # 1. Подставляем значения из конфигурационной панели (настройки температуры/стиля)
    for k, v in panel.items():
        text = text.replace(f"{{{k}}}", str(v))

    # 2. Подставляем базовые текстовые переменные
    text = text.replace("{bible_context}", bible_context)
    text = text.replace("{subtext}", subtext)
    text = text.replace("{tone}", tone)

    # 3. Встраиваемый Диалог (для Сценариста)
    if ready_dialogue:
        inject_block = (
            "# ВАЖНО: Встраиваемый Диалог\n"
            "Ты обязан дословно встроить в прозу следующий заготовленный диалог без изменений реплик:\n"
            "```\n"
            f"{ready_dialogue}\n"
            "```\n"
        )
        text = text.replace("{ready_dialogue_block}", inject_block)
    else:
        text = text.replace("{ready_dialogue_block}", "")

    # 4. Список персонажей (для Диалогового мастера)
    if chars_in_scene:
        chars_str = "\n".join([f"- {c['name']} (Голос/Речь: {c['voice']})" for c in chars_in_scene])
        text = text.replace("{characters_block}", chars_str)
    else:
        text = text.replace("{characters_block}", "")

    return text


def get_prompt_version_only(agent_key: str) -> str:
    """Вспомогательная функция для быстрого извлечения версии без форматирования."""
    current_dir = os.path.dirname(__file__)
    template_path = os.path.join(current_dir, "templates", f"{agent_key}.txt")
    if not os.path.exists(template_path):
        return "unknown"
    try:
        with open(template_path, "r", encoding="utf-8") as f:
            first_line = f.readline()
        match = re.match(r"<!--\s*prompt_version:\s*(\S+)\s*-->", first_line)
        if match:
            return match.group(1)
    except Exception:
        pass
    return "unversioned"