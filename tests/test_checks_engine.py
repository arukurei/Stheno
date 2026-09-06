import os
import sys
import shutil

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from core.checks.engine import parse_tasks_response
from core.checks.tasks import TaskManager, generate_task_id

def test_checks_engine():
    raw_response = """
Here are conflicts found:
```tasks
- type: conflict
  entity: Марта Иванова
  files: [chapters/004, lore/marta]
  description: Цвет глаз отличается в разных версиях
- type: missing
  entity: Старый маяк
  files: [chapters/007]
  description: Локация упомянута, но её лор-карточка отсутствует
```
"""
    # 1. Проверка парсинга блока tasks
    parsed = parse_tasks_response(raw_response)
    assert len(parsed) == 2
    assert parsed[0]["entity"] == "Марта Иванова"
    assert parsed[1]["type"] == "missing"

    # 2. Проверка генерации уникальных ID задач
    existing = ["c-marta-01"]
    new_id = generate_task_id("conflict", "Марта", existing)
    assert new_id == "c-marta-02"

    # 3. Проверка работы с файлом активных задач (TaskManager)
    temp_dir = "./temp_test_checks"
    if os.path.exists(temp_dir):
        shutil.rmtree(temp_dir)

    tm = TaskManager(temp_dir)
    current_data = tm.load_tasks()
    assert len(current_data["items"]) == 0

    current_data["items"].append({
        "id": "c-marta-01",
        "type": "conflict",
        "description": "test",
        "files": ["chapters/004"],
        "found": "2026-07-16"
    })
    tm.save_tasks(current_data)

    # Проверка удаления задачи
    assert tm.remove_task("c-marta-01") is True
    assert len(tm.load_tasks()["items"]) == 0

    shutil.rmtree(temp_dir)
    print("test_checks_engine.py: PASSED")

if __name__ == "__main__":
    test_checks_engine()