# tests/test_renderer.py
import os
import sys
import shutil
from rich.console import Console

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from core.rendering import md_renderer
from core.commands.registry import AppContext
from core.documents.store import DocumentStore
from core.documents.models import DraftStack


def test_renderer_output():
    console = Console()
    temp_dir = "./temp_test_renderer"
    if os.path.exists(temp_dir):
        shutil.rmtree(temp_dir)

    os.makedirs(temp_dir, exist_ok=True)

    # 1. Создаем файлы для трансклюзии (импорта)
    with open(os.path.join(temp_dir, "marta_profile.md"), "w", encoding="utf-8") as f:
        f.write("# Профиль: Марта\n- Возраст: 24 года\n- Статус: [[otec|Дочь кузнеца]]\n- Локация: [[old_house]]")

    # 2. Инициализируем фейковый контекст
    store = DocumentStore(temp_dir)
    ctx = AppContext(
        console=console,
        cfg={
            "panels": {
                "lore": {},
                "dialogue": {},
                "screenwriter": {}
            },
            "project_path": temp_dir
        },
        project_path=temp_dir,
        store=store,
        draft_stack=DraftStack()
    )

    ctx.current_kind = "chapter"
    ctx.current_identifier = 1
    ctx.draft_stack.push("Тестовый черновик.")

    # 3. Сложный тестовый текст, включающий ВСЕ возможности парсера
    demo_markdown = """
# 📖 Демонстрационный рендеринг функционала Obsidian Markdown

Это демонстрационный файл, проверяющий корректность рендеринга сложной разметки.

## 1. Ссылки и подсветка текста
- Ссылка на файл: [[marta_profile]]
- Ссылка с алиасом: [[marta_profile|Досье Марты]]
- Намеренное выделение текста: ==Джаксен скрывает старую карту==

## 2. Чек-листы (Задачи)
- [ ] Невыполненная задача
- [x] Выполненная задача по спасению Вериного корабля

## 3. Трансклюзия (Внедрение содержимого других файлов)
Ниже должно быть внедрено содержимое файла `marta_profile.md`:
![[marta_profile]]

## 4. Специфические выносные блоки (Callouts)

> [!info] Системная информация
> Это стандартный блок описания контекста.

> [!dialogue-draft] ДИАЛОГ #1 (Черновик)
> Участники: Джаксен, Вера
> Подтекст: Вера набивает цену, Джаксен сомневается.

> [!dialogue-done] ДИАЛОГ #2 (Готовый реплики)
> ДЖАКСЕН: Ты безумна, если хочешь лететь через Кальдеру.
> ВЕРА: Безумна или богата. Выбирай сам.

> [!paradox] Осознанное противоречие
> Вера одновременно находится в баре и летит на корабле. Это намеренный сюжетный парадокс. Не фиксировать как ошибку канона!

## 5. Исключение копирования для служебных блоков
_Блок ниже содержит отчет об ошибках. При рендере программа НЕ должна предлагать скопировать его в буфер обмена._
```tasks
- type: conflict
  entity: Марта
  files: [chapters/004]
  description: Ошибка цвета глаз
```
"""

    console.print("\n[bold yellow]--- ОТРИСОВКА ШАПКИ СТАТУСА ---[/bold yellow]")
    md_renderer.render_status_header(console, ctx)

    console.print("\n[bold yellow]--- ОТРИСОВКА ОБРАБОТАННОГО MARKDOWN ---[/bold yellow]")
    md_renderer.render_obsidian_markdown(
        console,
        demo_markdown,
        project_path=temp_dir,
        title="Тест возможностей md_renderer"
    )

    shutil.rmtree(temp_dir)
    console.print("\n[green]test_renderer.py: VISUAL VERIFICATION READY[/green]")


if __name__ == "__main__":
    test_renderer_output()