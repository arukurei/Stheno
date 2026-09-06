# tests/test_dialogue_blocks.py
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from core.dialogue.blocks import find_dialogue_block, replace_dialogue_block


def test_dialogue_parsing_and_replacements():
    sample_text = """
Начало сцены в кузнице.
> [!dialogue-draft] ДИАЛОГ #2
> Участники: Марта, Отец
> Подтекст: Секретное письмо

Некоторый промежуточный текст описания.
"""
    # 1. Тест поиска и парсинга блока черновика
    block = find_dialogue_block(sample_text, 2)
    assert block is not None
    assert block["status"] == "dialogue-draft"
    assert "Марта" in block["participants"]
    assert "Отец" in block["participants"]
    assert block["subtext"] == "Секретное письмо"

    # 2. Тест замены блока черновика на готовый текст диалога
    dialog_content = "МАРТА: Привет\nОТЕЦ: Здравствуй"
    replaced = replace_dialogue_block(sample_text, 2, dialog_content)

    assert "[!dialogue-done]" in replaced
    assert "МАРТА: Привет" in replaced
    assert "ОТЕЦ: Здравствуй" in replaced
    assert "Подтекст:" not in replaced  # Черновик уступил место готовым репликам


if __name__ == "__main__":
    test_dialogue_parsing_and_replacements()
    print("test_dialogue_blocks.py: PASSED")