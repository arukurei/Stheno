# Гранулярное редактирование документов (`/edit`, `/segments`, `/continue`)

## Зачем это нужно

Сейчас единственный способ поправить главу или лор-документ — это `/rewrite` /
`/relore`, которые пересылают модели **весь текст документа** и получают
обратно **весь текст документа заново**. Это дорого по токенам и рискованно:
модель может незаметно поменять то, что менять не просили.

Цель фичи: дать возможность адресно редактировать один абзац/несколько
абзацев, при этом гарантируя (не только промптом, а **кодом**), что весь
остальной текст документа остаётся побайтово нетронутым.

Хранение документов (`DocumentStore`, версии на диске, `DraftStack` в памяти)
**не меняется**. Меняется только способ получения нового полного текста —
через точечный запрос к ИИ + точечную замену куска строки на своей стороне.

---

## Шаг 1 — Модуль сегментации: `core/documents/segments.py`

Новый файл. Отвечает за разбиение текста документа на пронумерованные,
адресуемые куски и за их точечную замену.

### Класс `Segment`

```python
from dataclasses import dataclass

@dataclass
class Segment:
    index: int        # 1, 2, 3, ... — порядковый номер для юзера
    text: str          # исходный текст сегмента "как есть" в документе
    kind: str          # "paragraph" | "callout"
    start: int         # индекс начала сегмента в исходной строке text
    end: int           # индекс конца сегмента (exclusive)
```

### Функция `segment_document(text: str) -> list[Segment]`

Правила разбиения:

1. Callout-блоки (`> [!...]  ...` — диалоговые блоки `dialogue-draft`/
   `dialogue-done`, а также `info`/`warning`/`paradox` и любые другие `> [!x]`)
   — **не разбиваются**, идут одним неделимым сегментом `kind="callout"`.
   Переиспользовать логику определения границ callout-блока из
   `core/rendering/md_renderer.parse_blocks` (там уже есть парсинг `>` строк
   и `[!type]` заголовков) — не писать регэксп заново, а либо импортировать
   вспомогательную функцию оттуда, либо вынести общую логику в отдельную
   функцию, которой пользуются оба модуля.
2. Всё остальное — обычный markdown-текст — режется по двойному переносу
   строки (`\n\n`), каждый непустой кусок — один сегмент `kind="paragraph"`.
3. Пустые сегменты (только пробелы/переносы) — пропускаются, в нумерации не
   участвуют.
4. `start`/`end` — обязательно точные индексы символов в исходной строке
   `text` (через `str.find` с продолжением поиска с предыдущей позиции, либо
   аккуратный проход по строке с отслеживанием текущего смещения). Это нужно
   для 100%-но точной последующей замены.

### Функция `get_segments_range(segments: list[Segment], ref: str) -> list[Segment]`

Разбирает пользовательскую ссылку на сегмент(ы):

- `"3"` → один сегмент с `index == 3`
- `"2-4"` → сегменты с `index` от 2 до 4 включительно
- `"2,5"` → сегменты 2 и 5 (не обязательно подряд — но для замены см. ниже,
  такие "дырявые" диапазоны замены лучше не поддерживать в MVP, см. секцию
  "Ограничения MVP")

Если `ref` не парсится, либо индекс вне диапазона существующих сегментов —
кидать `ValueError` с понятным текстом, например:
`f"Сегмент {ref} не найден. Всего сегментов в документе: {len(segments)}. Используйте /segments чтобы посмотреть нумерацию."`

### Функция `replace_segments(text: str, target_segments: list[Segment], new_text: str) -> str`

```python
def replace_segments(text: str, target_segments: list[Segment], new_text: str) -> str:
    start = target_segments[0].start
    end = target_segments[-1].end
    return text[:start] + new_text.strip() + text[end:]
```

**Критично**: `text[:start]` и `text[end:]` должны остаться абсолютно
идентичны исходной строке. Не пересобирать документ через join сегментов —
только срез оригинальной строки по индексам. Это и есть гарантия того, что
ИИ физически не может незаметно поменять текст за пределами указанного
диапазона.

### Ограничения MVP

- Разрывный диапазон (`"2,5"` без соседних 3,4) в первой версии **не
  поддерживать** для `/edit` (замена куска строки в этом случае неоднозначна
  — что делать с текстом между 2 и 5?). Разрешить только непрерывные
  диапазоны: одиночный индекс или `"N-M"`. Явно писать в `ValueError`, если
  юзер передал через запятую несмежные номера.
- `/edit` работает только для `chapter` и `lore` (уже открытый документ,
  `ctx.current_kind` в одном из этих значений). Диалоговые блоки внутри
  главы `/edit` не трогает — если юзер указал ref, попавший на сегмент
  `kind == "callout"`, вывести подсказку использовать `/dialog <N>` вместо
  этого.

---

## Шаг 2 — Команда просмотра нумерации: `/segments`

В `core/commands/handlers.py`:

```python
@register("segments")
def handler_segments(ctx: AppContext, parsed):
    """Показать текущий документ с номерами сегментов для точечного /edit."""
    if not ctx.current_kind or not ctx.current_identifier:
        ctx.console.print("[red]Нет открытого документа.[/red]")
        return

    text = current_document_text(ctx)  # уже есть в core/ui/page.py
    if not text:
        ctx.console.print("[yellow]Документ пуст.[/yellow]")
        return

    from core.documents.segments import segment_document
    segments = segment_document(text)

    for seg in segments:
        marker = f"[bold #89b4fa]¶{seg.index}[/bold #89b4fa]" if seg.kind == "paragraph" else f"[bold #f9e2af]¶{seg.index} (диалог/callout)[/bold #f9e2af]"
        ctx.console.print(marker)
        ctx.console.print(seg.text)
        ctx.console.print("[#45475a]" + "─" * 40 + "[/#45475a]")
```

Импортировать `current_document_text` из `core.ui.page` (функция уже
существует и достаёт текст с учётом `viewing_version`).

Это команда без вызова ИИ — чисто локальный рендер.

---

## Шаг 3 — Команда точечного редактирования: `/edit <ref> <инструкция>`

В `core/commands/handlers.py`, использовать существующие паттерны из
`handler_rewrite`/`handler_relore` (получение текущего текста, выбор
сессии агента по `ctx.current_kind`, вызов через `call_with_progress`).

```python
@register("edit")
def handler_edit(ctx: AppContext, parsed):
    """Точечно отредактировать один или несколько соседних сегментов документа."""
    if ctx.current_kind not in ("chapter", "lore"):
        ctx.console.print("[red]Сначала откройте документ.[/red]")
        return
    if not parsed.positional:
        ctx.console.print("[red]Формат: /edit <номер или диапазон> <инструкция>. Пример: /edit 3 сократи вдвое[/red]")
        return

    ref = parsed.positional[0]
    instruction = " ".join(parsed.positional[1:]).strip()
    if not instruction:
        instruction = Prompt.ask("Инструкция для правки фрагмента").strip()
        if not instruction:
            return

    current_text = (
        ctx.draft_stack.current() if ctx.viewing_version == 0
        else ctx.store.get_version_text(ctx.current_kind, ctx.current_identifier, ctx.viewing_version)
    )
    if not current_text:
        ctx.console.print("[red]Текст документа не найден.[/red]")
        return

    from core.documents.segments import segment_document, get_segments_range, replace_segments
    segments = segment_document(current_text)

    try:
        target = get_segments_range(segments, ref)
    except ValueError as e:
        ctx.console.print(f"[red]{e}[/red]")
        return

    if any(s.kind == "callout" for s in target):
        ctx.console.print("[yellow]Указанный фрагмент — диалоговый блок. Используйте /dialog <N> для его редактирования.[/yellow]")
        return

    idx_before = target[0].index - 1
    idx_after = target[-1].index + 1
    context_before = next((s.text for s in segments if s.index == idx_before), "")
    context_after = next((s.text for s in segments if s.index == idx_after), "")
    target_text = "\n\n".join(s.text for s in target)

    agent_key = "screenwriter" if ctx.current_kind == "chapter" else "lore"
    panel = ctx.cfg["panels"][agent_key]

    from prompts import loader
    bible_ctx = build_bible_context(ctx.store) if ctx.current_kind == "chapter" else ""
    system_instructions = loader.get_prompt(agent_key, panel=panel, bible_context=bible_ctx)

    from core.agents.session import AgentSession
    session = ctx.sessions.get(agent_key) or AgentSession(agent_key, system_instructions, ctx.project_path)
    ctx.sessions[agent_key] = session

    user_msg = (
        "РЕЖИМ: точечное редактирование фрагмента документа.\n"
        f"Инструкция автора: {instruction}\n\n"
        f"[Контекст ДО, только для связности, НЕ переписывать]:\n{context_before}\n\n"
        f"[РЕДАКТИРУЕМЫЙ ФРАГМЕНТ]:\n{target_text}\n\n"
        f"[Контекст ПОСЛЕ, только для связности, НЕ переписывать]:\n{context_after}\n\n"
        "Верни ТОЛЬКО новый текст для [РЕДАКТИРУЕМЫЙ ФРАГМЕНТ]. Без заголовков, "
        "без разбора, без \"КАНДИДАТЫ НА ЛОР\", без markdown-обвязки, без повторения контекста."
    )

    from core.ui.page import call_with_progress
    try:
        response = call_with_progress(
            ctx.console, "Правка фрагмента...",
            session.send, user_msg,
            api_key=ctx.cfg.get("gemini_api_key"),
            model_path=ctx.cfg.get("gemini_model", "models/gemini-1.5-flash"),
            temperature=ctx.cfg["agent_temperature"][agent_key],
            top_p=ctx.cfg["agent_top_p"][agent_key],
            settings_snapshot={**panel, "_mode": "point_edit", "_segment_ref": ref},
            mock_mode=ctx.cfg.get("mock_mode", False)
        )
        new_full_text = replace_segments(current_text, target, response)
        if ctx.viewing_version != 0:
            ctx.draft_stack.clear()
        ctx.draft_stack.push(new_full_text)
        ctx.viewing_version = 0
    except Exception as e:
        ctx.console.print(f"[red]Ошибка точечной правки: {e}[/red]")
```

Важные детали:
- `settings_snapshot={**panel, "_mode": "point_edit", "_segment_ref": ref}` —
  это специально для логирования (см. `PROMPT_IMPROVEMENT_WORKFLOW.md`),
  чтобы потом можно было отличить точечные правки от полной генерации в
  логах без парсинга текста запроса.
- `ctx.discussion` **не очищается** — в отличие от `/rewrite`, точечная
  правка не считается "новым документом", обсуждение должно сохраняться.
- Для `lore` документов `bible_context` можно передавать пустым, как это
  уже делает `handler_relore`.

---

## Шаг 4 — `/continue` (дописывание без переписывания)

```python
@register("continue")
def handler_continue(ctx: AppContext, parsed):
    """Дописать документ дальше текущего конца, не трогая существующий текст."""
    if ctx.current_kind not in ("chapter", "lore"):
        ctx.console.print("[red]Сначала откройте документ.[/red]")
        return

    instruction = " ".join(parsed.positional).strip() or "Продолжи повествование дальше, логично из текущей точки."

    current_text = (
        ctx.draft_stack.current() if ctx.viewing_version == 0
        else ctx.store.get_version_text(ctx.current_kind, ctx.current_identifier, ctx.viewing_version)
    )
    if not current_text:
        ctx.console.print("[red]Текст документа не найден.[/red]")
        return

    agent_key = "screenwriter" if ctx.current_kind == "chapter" else "lore"
    panel = ctx.cfg["panels"][agent_key]

    from prompts import loader
    bible_ctx = build_bible_context(ctx.store) if ctx.current_kind == "chapter" else ""
    system_instructions = loader.get_prompt(agent_key, panel=panel, bible_context=bible_ctx)

    from core.agents.session import AgentSession
    session = ctx.sessions.get(agent_key) or AgentSession(agent_key, system_instructions, ctx.project_path)
    ctx.sessions[agent_key] = session

    user_msg = (
        "РЕЖИМ: продолжение документа.\n"
        f"Инструкция автора: {instruction}\n\n"
        f"[Текст документа до текущего момента, НЕ переписывать]:\n{current_text}\n\n"
        "Верни ТОЛЬКО продолжение — новый текст, который будет приписан в конец документа. "
        "Не повторяй уже написанное, не пиши заголовки/разборы, если явно не попросили."
    )

    from core.ui.page import call_with_progress
    try:
        response = call_with_progress(
            ctx.console, "Дописываю документ...",
            session.send, user_msg,
            api_key=ctx.cfg.get("gemini_api_key"),
            model_path=ctx.cfg.get("gemini_model", "models/gemini-1.5-flash"),
            temperature=ctx.cfg["agent_temperature"][agent_key],
            top_p=ctx.cfg["agent_top_p"][agent_key],
            settings_snapshot={**panel, "_mode": "continue"},
            mock_mode=ctx.cfg.get("mock_mode", False)
        )
        new_full_text = current_text.rstrip() + "\n\n" + response.strip()
        if ctx.viewing_version != 0:
            ctx.draft_stack.clear()
        ctx.draft_stack.push(new_full_text)
        ctx.viewing_version = 0
    except Exception as e:
        ctx.console.print(f"[red]Ошибка продолжения: {e}[/red]")
```

---

## Шаг 5 — Обновить промпты (см. `prompts/screenwriter.txt` и `prompts/lore.txt`)

Оба системных промпта уже переписаны (отдельные файлы в этой поставке) и
содержат раздел **"РЕЖИМЫ РАБОТЫ"**, который объясняет модели три сценария:
полная генерация, точечное редактирование фрагмента, продолжение. Просто
положить новые версии файлов в `prompts/templates/` вместо старых. Ничего
менять в `prompts/loader.py` не нужно — новые файлы используют те же самые
плейсхолдеры плюс общий текст, специфичных под режим переменных loader не
требует (модель определяет режим по тексту `user_msg`, начинающемуся с
`"РЕЖИМ: ..."`).

---

## Шаг 6 — Тесты: `tests/test_segments.py`

Обязательные кейсы:

1. `segment_document` на простом тексте из 3 абзацев → 3 сегмента с верными
   `index`, `start`, `end`.
2. Документ с одним callout-блоком (`> [!dialogue-draft] ДИАЛОГ #1 ...`)
   внутри обычного текста → callout не разбивается на части, идёт одним
   сегментом `kind="callout"`.
3. `replace_segments`: для сегмента в середине документа — `text[:start]`
   исходного и результата совпадают побайтово, аналогично `text[end:]`.
4. `get_segments_range(segments, "2-4")` — возвращает три сегмента подряд.
5. `get_segments_range(segments, "99")` при 5 сегментах — кидает `ValueError`
   с текстом, содержащим `"Сегмент"` и `"/segments"`.
6. `get_segments_range(segments, "abc")` — кидает `ValueError`, а не
   падает необработанным исключением (`int()` внутри должен быть в
   `try/except`).

Использовать существующий стиль тестов проекта (см. `tests/test_dialogue_blocks.py`)
— обычные `assert`, функция `test_...`, `if __name__ == "__main__":` в конце
с print "PASSED".

---

## Шаг 7 — UI-мелочи

- `core/commands/handlers.py`, `handler_help`: добавить три строки в таблицу
  — `/edit <N|N-M> <правки>`, `/segments`, `/continue <бриф>`.
- `core/ui/page.py`, `render_command_legend`: добавить `/edit`, `/segments`
  в легенду для веток `chapter` и `lore` (по аналогии с уже существующими
  `/rewrite`, `/relore`).
- `wizards/wizard_lore.py`: команда `/continue` не требует особого случая
  в цикле REPL (как `/help`/`/tasks`) — обычный `registry.dispatch` +
  `render_page`, как большинство команд.

---

## Итоговый чек-лист для коммита

- [ ] `core/documents/segments.py` создан, три функции + класс `Segment`
- [ ] `tests/test_segments.py` — все 6 кейсов проходят
- [ ] `handler_segments`, `handler_edit`, `handler_continue` добавлены в
      `core/commands/handlers.py`
- [ ] `handler_help` и `render_command_legend` обновлены
- [ ] `prompts/templates/screenwriter.txt` и `prompts/templates/lore.txt`
      заменены на новые версии
- [ ] Ручная проверка: `/write` → `/segments` → `/edit 2 "сократи"` →
      убедиться, что текст до и после сегмента 2 не изменился ни на символ
