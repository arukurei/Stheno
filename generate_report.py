# tools/generate_report.py
import os
import sys

# Добавляем корень проекта в пути, чтобы импорты работали корректно
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app import config
from core.logging.generation_log import export_readable_report


def main():
    cfg = config.load_config()
    project_path = cfg.get("project_path")

    if not project_path or not os.path.exists(project_path):
        print("Ошибка: Путь к проекту не настроен или не существует.")
        print("Зайдите в Settings в главном меню Writers' Room и укажите Project Folder Path.")
        return

    logs_dir = os.path.join(project_path, "logs")
    log_file = os.path.join(logs_dir, "generation_log.jsonl")

    if not os.path.exists(log_file):
        print(f"Файл логов не найден: {log_file}")
        print("Сделайте хотя бы одну генерацию (например, /write) в программе.")
        return

    try:
        # Генерируем красивый Markdown отчет
        out_path = export_readable_report(project_path)
        print(f"✅ Готово! Красивый отчет для аналитика успешно создан.")
        print(f"📂 Ищите его здесь: {out_path}")
    except Exception as e:
        print(f"❌ Ошибка при создании отчета: {e}")


if __name__ == "__main__":
    main()