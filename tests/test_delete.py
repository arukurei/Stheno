# tests/test_delete.py
import os
import sys
import shutil

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from core.documents.store import DocumentStore

def test_deletion_and_renumbering():
    temp_dir = "./temp_test_delete"
    if os.path.exists(temp_dir):
        shutil.rmtree(temp_dir)

    os.makedirs(temp_dir, exist_ok=True)
    store = DocumentStore(temp_dir)

    # 1. Создаем 3 версии одной главы
    store.save_new_version("chapter", 1, "Версия 1")
    store.save_new_version("chapter", 1, "Версия 2")
    store.save_new_version("chapter", 1, "Версия 3")

    meta = store.load_meta(store.get_chapter_path(1))
    assert len(meta.versions) == 3
    assert store.get_version_text("chapter", 1, 3) == "Версия 3"

    # 2. Удаляем версию 2 (бывшая v3 должна переименоваться в v2)
    store.delete_version("chapter", 1, 2)
    meta_updated = store.load_meta(store.get_chapter_path(1))

    assert len(meta_updated.versions) == 2
    assert store.get_version_text("chapter", 1, 1) == "Версия 1"
    assert store.get_version_text("chapter", 1, 2) == "Версия 3"  # Бывшая Версия 3 встала на место v2!

    # 3. Удаление документа целиком
    store.delete_document("chapter", 1)
    assert not os.path.exists(store.get_chapter_path(1))

    shutil.rmtree(temp_dir)
    print("test_delete.py: PASSED")

if __name__ == "__main__":
    test_deletion_and_renumbering()