# tests/test_sentences.py
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from core.documents.sentences import (
    split_all_sentences,
    get_sentence_by_global,
    get_sentence_in_paragraph,
    replace_sentence
)


def test_sentences_all_cases():
    sample_text = (
        "Первое предложение первого абзаца. Второе предложение первого абзаца!\n\n"
        "> [!dialogue-draft] ДИАЛОГ #1\n"
        "> Участники: А, Б\n\n"
        "Первое предложение второго абзаца. Второе предложение второго абзаца?"
    )

    # 1. Проверка разбиения (callout блоки игнорируются)
    sentences = split_all_sentences(sample_text)
    assert len(sentences) == 4

    # Сквозной глобальный индекс
    assert sentences[0].global_index == 1
    assert sentences[1].global_index == 2
    assert sentences[2].global_index == 3
    assert sentences[3].global_index == 4

    # Локальные индексы внутри абзацев
    assert sentences[0].local_index == 1
    assert sentences[1].local_index == 2
    assert sentences[2].local_index == 1  # Сброс локального индекса во 2-м абзаце
    assert sentences[3].local_index == 2

    # 2. Получение предложений
    s_global = get_sentence_by_global(sentences, 3)
    assert s_global.text == "Первое предложение второго абзаца."

    s_local = get_sentence_in_paragraph(sentences, paragraph_index=3, local_n=2)
    assert s_local.text == "Второе предложение второго абзаца?"

    # 3. Замена предложения
    new_text = replace_sentence(sample_text, s_global, "Измененное предложение.")
    assert "Измененное предложение." in new_text
    assert "Первое предложение второго абзаца." not in new_text
    assert new_text.startswith("Первое предложение первого абзаца.")

    # 4. Ошибки при поиске несуществующих номеров
    try:
        get_sentence_by_global(sentences, 99)
        assert False, "Должен быть ValueError"
    except ValueError as e:
        assert "Предложение #99 не найдено" in str(e)

    print("test_sentences.py: PASSED")


if __name__ == "__main__":
    test_sentences_all_cases()