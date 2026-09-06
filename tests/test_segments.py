# tests/test_segments.py
import os
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from core.documents.segments import segment_document, get_segments_range, replace_segments, Segment


def test_segments_all_cases():
    # Тест 1: Разбиение на обычные абзацы
    simple_text = "Абзац один.\n\nАбзац два.\n\nАбзац три."
    segs = segment_document(simple_text)
    assert len(segs) == 3
    assert segs[0].index == 1
    assert segs[0].kind == "paragraph"
    assert segs[0].text == "Абзац один."
    assert segs[1].text == "Абзац два."
    assert segs[2].text == "Абзац три."

    # Тест 2: Документ с callout-блоком
    complex_text = "Начало.\n\n> [!dialogue-draft] ДИАЛОГ #1\n> М: Привет\n> О: Здравствуй\n\nКонец повествования."
    segs_complex = segment_document(complex_text)
    assert len(segs_complex) == 3
    assert segs_complex[1].kind == "callout"
    assert "dialogue-draft" in segs_complex[1].text

    # Тест 3: Замена сегментов (побайтовая точность)
    original_text = "Перед заменой.\n\nМеняем этот абзац.\n\nПосле замены."
    segs_to_replace = segment_document(original_text)
    target = get_segments_range(segs_to_replace, "2")

    result = replace_segments(original_text, target, "Новое содержимое!")
    assert result.startswith("Перед заменой.")
    assert result.endswith("После замены.")
    assert "Новое содержимое!" in result
    assert "Меняем этот абзац." not in result

    # Тест 4: Получение непрерывного диапазона
    range_segs = get_segments_range(segs, "1-3")
    assert len(range_segs) == 3
    assert [s.index for s in range_segs] == [1, 2, 3]

    # Тест 5: Обработка ошибок при некорректном или отсутствующем номере
    try:
        get_segments_range(segs, "99")
        assert False, "Должен был выбросить ValueError"
    except ValueError as e:
        assert "Сегмент" in str(e)
        assert "/segments" in str(e)

    # Тест 6: Ошибочный формат (нечисловой ввод)
    try:
        get_segments_range(segs, "abc")
        assert False, "Должен был выбросить ValueError"
    except ValueError as e:
        assert "Номер должен быть целым числом" in str(e)

    print("test_segments.py: PASSED")


if __name__ == "__main__":
    test_segments_all_cases()