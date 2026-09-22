"""
Демонстрация единого стиля оформления (PyCharm + Godot 4).
Все стили сбалансированы под тему Catppuccin Frappé.
"""

from pathlib import Path


# ─────────────────────────────────────────────────────────────────────────────
# ###### ПРОЕКТ STHENO: АРХИТЕКТУРА И СТИЛИ
# ─────────────────────────────────────────────────────────────────────────────

# - [x] Настроить чистые регионы без скобок
# - [x] Запустить 6-цветную радугу
# - [] Подключить автопроверку канона в CI/CD


#region blue Интерфейс и консоль терминала
# note: Синий регион для компонентов UI и Rich Console
# tip: Нажми стрелочку слева от строки, чтобы свернуть регион в аккуратную карточку
def render_header(title: str, version: str = "1.0.0") -> None:
    print(f"=== {title} [v{version}] ===")


def draw_status_box(message: str, is_error: bool = False) -> None:
    border_color = "red" if is_error else "teal"
    print(f"[{border_color}] {message}")
#endregion blue


#region green Сетевой конвейер и генерация Gemini
# tip: Зеленый регион для вызовов API, токенов и сетевой логики
# warn: Не вызывать генерацию при пустом ключе в input.md

## 1. Подготовка сетевого клиента
def init_gemini_client(api_key: str) -> bool:
    if not api_key:
        # error: Отсутствие ключа блокирует весь запуск
        return False
    return True


## 2. Вызов модели с быстрым ретраем
def call_generation_with_retry(prompt: str, retries: int = 2) -> str:
    ### Шаг 1: Валидация входных данных
    if not prompt.strip():
        return ""

    ### Шаг 2: Выполнение запроса
    #### Деталь: при коде 503 даём 1 попытку с задержкой 1.5 сек
    return f"Сгенерированный текст: {prompt}"
#endregion green


#region mauve Хранилище Obsidian и версионирование
# note: Лавандовый регион для канона глав, лора и черновиков
def save_chapter_version(chapter_id: int, content: str) -> Path:
    # note: Автоматически снимает canon: true с v1 и ставит на v2
    chapter_dir = Path(f"chapters/{chapter_id:02d}")
    chapter_dir.mkdir(parents=True, exist_ok=True)
    return chapter_dir / "v2.md"


def read_canonical_lore(entity_name: str) -> str:
    # tip: Файлы с canon: false игнорируются при считке
    return f"Канонические свойства: {entity_name}"
#endregion mauve


#region peach Парсинг и обработка слоев текста
# note: Персиковый регион для утилит, регулярок и изоляции Callouts
def extract_wikilinks(markdown_text: str) -> list[str]:
    # tip: Извлекает сущности формата [[Имя]] без повреждения скобок
    return ["Медный Остров", "Сфено", "Шлюз"]


def mask_dialogue_callouts(text: str) -> str:
    #### Деталь: изолирует блоки > [!DIALOGUE], чтобы редактор прозы не стёр реплики
    return text.replace("> [!DIALOGUE]", "<!-- PROTECTED -->")
#endregion peach


# region red Опасные деструктивные операции
# warn: Красный регион для зон риска и удаления файлов
# error: Все файлы draft_*.md будут безвозвратно удалены!
def purge_session_drafts(drafts_dir: Path) -> int:
    deleted_count = 0
    for draft_file in drafts_dir.glob("draft_*.md"):
        draft_file.unlink(missing_ok=True)
        deleted_count += 1
    return deleted_count
# endregion red

