# core/dialogue/blocks.py
import re
from typing import Optional, Dict


def find_dialogue_block(text: str, n: int) -> Optional[Dict[str, str]]:
    """
    Ищет блок ДИАЛОГ #N в тексте главы (как dialogue-draft, так и dialogue-done).
    Извлекает участников и подтекст.
    """
    # ФИКС: Убрана метка ?: у статуса, чтобы group(2) корректно считывал "dialogue-draft" или "dialogue-done"
    pattern = rf"(?:^|\n)([ \t]*>[ \t]*\[!(dialogue-draft|dialogue-done)\]\s*ДИАЛОГ\s*#{n}\b.*?(?=\n[ \t]*[^> \t]|\n\s*\n|$))"
    match = re.search(pattern, text, re.IGNORECASE | re.DOTALL)
    if match:
        full_block = match.group(1).strip()
        participants = []
        subtext = ""
        lines = full_block.splitlines()
        for line in lines:
            clean_line = re.sub(r"^[ \t]*>[ \t]*", "", line).strip()
            if clean_line.lower().startswith("участники:"):
                participants = [p.strip() for p in clean_line[10:].split(",")]
            elif clean_line.lower().startswith("подтекст:"):
                subtext = clean_line[9:].strip()
        return {
            "raw": full_block,
            "status": match.group(2).lower(),
            "participants": ", ".join(participants),
            "subtext": subtext,
            "lines": full_block
        }
    return None


def replace_dialogue_block(text: str, n: int, dialog_content: str) -> str:
    """
    Заменяет блок ДИАЛОГ #N (draft или done) на обновлённый готовый диалог со статусом [!dialogue-done].
    Сохраняет Участников и Подтекст, чтобы контекст не терялся при повторном редактировании.
    """
    existing = find_dialogue_block(text, n)
    participants = existing["participants"] if existing else ""
    subtext = existing["subtext"] if existing else ""

    pattern = rf"([ \t]*>[ \t]*\[!(?:dialogue-draft|dialogue-done)\]\s*ДИАЛОГ\s*#{n}\b.*?(?=\n[ \t]*[^> \t]|\n\s*\n|$))"

    formatted_lines = [f"> [!dialogue-done] ДИАЛОГ #{n}"]
    if participants:
        formatted_lines.append(f"> Участники: {participants}")
    if subtext:
        formatted_lines.append(f"> Подтекст: {subtext}")

    for line in dialog_content.strip().splitlines():
        cleaned = re.sub(r"^[ \t]*>[ \t]*", "", line).strip()
        if cleaned.lower().startswith("участники:") or cleaned.lower().startswith("подтекст:"):
            continue
        if cleaned:
            formatted_lines.append(f"> {cleaned}")

    new_block = "\n".join(formatted_lines)
    replaced, count = re.subn(pattern, new_block, text, flags=re.IGNORECASE | re.DOTALL)
    if count == 0:
        raise ValueError(f"Диалоговый блок #{n} не найден для замены.")
    return replaced


def split_dialogue_lines(raw_block: str) -> list[str]:
    """
    Разбирает блок готового диалога на отдельные строки реплик/ремарок,
    пропуская заголовок блока и служебные мета-строки.
    """
    lines = raw_block.splitlines()
    content = []
    for line in lines[1:]:
        clean = re.sub(r"^[ \t]*>[ \t]?", "", line).strip()
        if clean.lower().startswith("участники:") or clean.lower().startswith("подтекст:"):
            continue
        if clean:
            content.append(clean)
    return content