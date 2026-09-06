# tests/test_document_store.py
import os
import shutil
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from core.documents.store import DocumentStore
from core.documents.models import DraftStack


def test_document_store_and_versions():
    temp_dir = "./temp_test_project"
    if os.path.exists(temp_dir):
        shutil.rmtree(temp_dir)

    os.makedirs(temp_dir, exist_ok=True)
    store = DocumentStore(temp_dir)

    # 1. Тест создания главы и сохранения версий (Level B)
    chapter_text_v1 = "Текст первой главы, версия 1."
    v_num = store.save_new_version("chapter", 1, chapter_text_v1)
    assert v_num == 1

    meta = store.load_meta(store.get_chapter_path(1))
    assert meta.current_version == 1
    assert meta.kind == "chapter"
    assert meta.number == 1

    # Сохранение второй версии
    chapter_text_v2 = "Текст первой главы, версия 2."
    v_num_2 = store.save_new_version("chapter", 1, chapter_text_v2)
    assert v_num_2 == 2

    # Проверка чтения конкретной версии
    loaded_v1 = store.get_version_text("chapter", 1, 1)
    assert loaded_v1 == chapter_text_v1

    # 2. Тест лор-документа и парсинга frontmatter при сохранении
    lore_content = """---
id: marta
category: characters
aliases: [Марта, М.]
---
Марта — главная героиня."""

    store.save_new_version("lore", "marta", lore_content)
    lore_meta = store.load_meta(store.get_lore_path("marta"))
    assert lore_meta.id == "marta"
    assert lore_meta.category == "characters"
    assert "М." in lore_meta.aliases

    # 3. Тест стека черновиков в памяти (Level A)
    stack = DraftStack()
    stack.push("Черновик 1")
    stack.push("Черновик 2")
    stack.push("Черновик 3")

    assert stack.current() == "Черновик 3"
    assert stack.pointer == 2

    assert stack.down() is True
    assert stack.current() == "Черновик 2"

    assert stack.up() is True
    assert stack.current() == "Черновик 3"

    stack.clear()
    assert stack.pointer == -1
    assert stack.current() is None

    # Очистка
    shutil.rmtree(temp_dir)
    print("test_document_store.py: PASSED")


if __name__ == "__main__":
    test_document_store_and_versions()