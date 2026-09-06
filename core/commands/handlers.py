# core/commands/handlers.py
import re
from datetime import datetime, timezone
import rich.box as box
from rich.table import Table
from rich.panel import Panel
from rich.prompt import Prompt

from .registry import register, AppContext, NavigationWarning
from core.documents.models import DraftStack
from core.ui.page import wait_input
from core.documents.segments import segment_document, get_segments_range, replace_segments
from core.agents import gemini_client


def current_document_text(ctx) -> str | None:
    if not ctx.current_kind or ctx.current_identifier is None:
        return None
    if ctx.viewing_version == 0:
        return ctx.draft_stack.current()
    return ctx.store.get_version_text(ctx.current_kind, ctx.current_identifier, ctx.viewing_version)


CATEGORY_LABELS = {
    "characters": "Персонажи",
    "locations": "Локации",
    "events": "События",
    "rules": "Правила мира",
    "items": "Предметы",
    "uncategorized": "Без категории",
}


def category_label(raw: str) -> str:
    return CATEGORY_LABELS.get(raw, raw.capitalize())


def slugify(text: str) -> str:
    cyrillic_translit = {
        'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'yo',
        'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
        'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
        'ф': 'f', 'х': 'kh', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'shch',
        'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya'
    }
    text = text.lower().strip()
    chars = [cyrillic_translit.get(c, c) for c in text]
    slug = re.sub(r'[\s\-_]+', '_', "".join(chars))
    return re.sub(r'[^a-z0-9_\-]', '', slug).strip('_')


def build_bible_context(store) -> str:
    lore_items = store.get_all_lore()
    parts = []
    for item in lore_items:
        text = store.get_version_text("lore", item.id, item.current_version) or ""
        parts.append(f"## {item.id} ({item.category or 'uncategorized'}):\n{text}")
    return "\n\n".join(parts)


def remove_meta(text: str) -> str:
    if not text: return ""
    match = re.search(r'(?:^|\n)[ \t]*>[ \t]*\[!analysis\].*', text, re.IGNORECASE | re.DOTALL)
    if match:
        return text[:match.start()].strip()
    return text.strip()


SCREENWRITER_META_DELIM = "===РАЗБОР==="


def split_screenwriter_response(response: str) -> tuple[str, str]:
    if SCREENWRITER_META_DELIM in response:
        story, _, meta = response.partition(SCREENWRITER_META_DELIM)
        clean_meta = re.sub(r'^[ \t]*>[ \t]*', '', meta.strip(), flags=re.MULTILINE)
        return story.strip(), clean_meta.strip()
    return response.strip(), ""


def get_all_available_chapter_numbers(ctx: AppContext) -> list[int]:
    """Сканирует и диск, и несохраненные черновики в памяти."""
    numbers = set()
    for ch in ctx.store.get_all_chapters():
        numbers.add(ch.number)
    for key in ctx.draft_stacks.keys():
        kind, _, ident = key.partition(":")
        if kind == "chapter" and ident.isdigit():
            numbers.add(int(ident))
    return sorted(list(numbers))


@register("back")
def handler_back(ctx: AppContext, parsed):
    if not ctx.focus_stack:
        raise ValueError("Вы уже на уровне всего документа — возвращаться некуда.")
    ctx.focus_stack.pop()


@register("name")
def handler_name(ctx: AppContext, parsed):
    if not ctx.current_kind or ctx.current_identifier is None:
        raise ValueError("Сначала откройте документ.")

    new_name = " ".join(parsed.positional).strip()
    if not new_name:
        new_name = input("Введите новое имя файла > ").strip()
        if not new_name: return

    ctx.store.rename_document_file(ctx.current_kind, ctx.current_identifier, new_name)
    ctx.console.print(f"[green]✔ Файл успешно переименован на диске: '{new_name}.md'[/green]")


@register("next")
@register("up")
def handler_next(ctx: AppContext, parsed):
    if not ctx.current_kind or ctx.current_identifier is None:
        raise ValueError("Нет открытого документа.")

    meta = ctx.store.find_doc_by_id(ctx.current_kind, ctx.current_identifier)
    max_v = meta.max_version if meta else 0

    if ctx.viewing_version > 0:
        if ctx.viewing_version < max_v:
            ctx.viewing_version += 1
        else:
            if ctx.draft_stack.drafts:
                ctx.viewing_version = 0
                ctx.draft_stack.pointer = 0
            else:
                if ctx.current_kind == "chapter":
                    _switch_to_next_chapter(ctx)
                else:
                    raise NavigationWarning("Вы на последней сохранённой версии этого лор-документа.")
    else:
        if ctx.draft_stack.pointer < len(ctx.draft_stack.drafts) - 1:
            ctx.draft_stack.pointer += 1
        else:
            if ctx.current_kind == "chapter":
                _switch_to_next_chapter(ctx)
            else:
                raise NavigationWarning("Вы на самом новом черновике этого лор-документа.")


def _switch_to_next_chapter(ctx: AppContext):
    chapter_numbers = get_all_available_chapter_numbers(ctx)
    current_num = int(ctx.current_identifier)
    next_num = next((num for num in chapter_numbers if num > current_num), None)

    if next_num:
        ctx.current_kind = "chapter"
        ctx.current_identifier = next_num
        doc = ctx.store.find_doc_by_id("chapter", next_num)
        if ctx.draft_stack.drafts:
            ctx.viewing_version = 0
        else:
            ctx.viewing_version = doc.current_version if doc else 0
        ctx.discussion.clear()
        ctx.focus_stack = []
        ctx.console.print(f"[green]▶ Авто-переход к Главе {next_num}[/green]")
    else:
        raise NavigationWarning("Вы на последней версии последней главы проекта.")


@register("prev")
@register("down")
def handler_prev(ctx: AppContext, parsed):
    if not ctx.current_kind or ctx.current_identifier is None:
        raise ValueError("Нет открытого документа.")

    meta = ctx.store.find_doc_by_id(ctx.current_kind, ctx.current_identifier)
    max_v = meta.max_version if meta else 0

    if ctx.viewing_version == 0:
        if ctx.draft_stack.pointer > 0:
            ctx.draft_stack.pointer -= 1
        else:
            if max_v > 0:
                ctx.viewing_version = max_v
            else:
                if ctx.current_kind == "chapter":
                    _switch_to_prev_chapter(ctx)
                else:
                    raise NavigationWarning("Это самый первый черновик, сохранённых версий нет.")
    else:
        if ctx.viewing_version > 1:
            ctx.viewing_version -= 1
        else:
            if ctx.current_kind == "chapter":
                _switch_to_prev_chapter(ctx)
            else:
                raise NavigationWarning("Вы на самой первой версии этого лор-документа (v1).")


def _switch_to_prev_chapter(ctx: AppContext):
    chapter_numbers = get_all_available_chapter_numbers(ctx)
    current_num = int(ctx.current_identifier)
    prev_num = None
    for num in chapter_numbers:
        if num < current_num:
            prev_num = num
        else:
            break

    if prev_num:
        ctx.current_kind = "chapter"
        ctx.current_identifier = prev_num
        doc = ctx.store.find_doc_by_id("chapter", prev_num)
        if ctx.draft_stack.drafts:
            ctx.viewing_version = 0
        else:
            ctx.viewing_version = doc.current_version if doc else 0
        ctx.discussion.clear()
        ctx.focus_stack = []
        ctx.console.print(f"[green]◀ Авто-переход к Главе {prev_num}[/green]")
    else:
        raise NavigationWarning("Вы на первой версии первой главы проекта.")


@register("delete")
def handler_delete(ctx: AppContext, parsed):
    if ctx.current_kind not in ("chapter", "lore"):
        raise ValueError("Нет открытого документа.")
    if ctx.focus_stack:
        raise ValueError("Сначала вернитесь на уровень документа (/back).")

    # 1. Удаление всего файла целиком
    if parsed.positional and parsed.positional[0].lower() == "document":
        doc_ref = f"{'главу' if ctx.current_kind == 'chapter' else 'лор-документ'} '{ctx.current_identifier}'"
        lines = [
            f"[red]Удалить {doc_ref} целиком безвозвратно (ВСЕ версии и файл)?[/red]\n",
            "  [1] Удалить",
            "  [0] Отмена\n"
        ]
        ctx.console.print(Panel("\n".join(lines), border_style="red", box=box.ROUNDED))

        try:
            confirm = input("Ваш выбор > ").strip()
        except (KeyboardInterrupt, EOFError):
            return

        if confirm == "1":
            ctx.store.delete_document(ctx.current_kind, ctx.current_identifier)
            ctx.current_kind = None
            ctx.current_identifier = None
            ctx.draft_stack.clear()
            ctx.discussion.clear()
            ctx.viewing_version = 0
            ctx.console.print("[green]✔ Документ удалён.[/green]")
        return

    # 2. Удаление черновика в памяти
    if ctx.viewing_version == 0:
        if not ctx.draft_stack.drafts:
            raise ValueError("Нет черновика для удаления.")
        idx = ctx.draft_stack.pointer
        del ctx.draft_stack.drafts[idx]

        if ctx.draft_stack.drafts:
            ctx.draft_stack.pointer = min(idx, len(ctx.draft_stack.drafts) - 1)
            ctx.console.print("[green]✔ Черновик удалён из памяти.[/green]")
        else:
            ctx.draft_stack.pointer = -1
            doc = ctx.store.find_doc_by_id(ctx.current_kind, ctx.current_identifier)
            if doc and doc.max_version > 0:
                ctx.viewing_version = doc.current_version
                ctx.console.print("[green]✔ Черновик удалён. Переключено на сохранённую версию.[/green]")
            else:
                ctx.current_kind = None
                ctx.current_identifier = None
                ctx.draft_stack.clear()
                ctx.discussion.clear()
                ctx.viewing_version = 0
                ctx.console.print("[green]✔ Черновик удалён. Документ был пуст.[/green]")
        return

    # 3. Удаление сохранённой версии (Жёлтая рамочка, весь текст жёлтый, "Ваш выбор >")
    else:
        v_to_delete = ctx.viewing_version
        lines = [
            f"[yellow]Удалить сохранённую версию {v_to_delete}?[/yellow]\n",
            "  [yellow][1] Удалить версию[/yellow]",
            "  [yellow][0] Отмена[/yellow]\n"
        ]
        ctx.console.print(Panel("\n".join(lines), border_style="yellow", box=box.ROUNDED))

        try:
            confirm = input("Ваш выбор > ").strip()
        except (KeyboardInterrupt, EOFError):
            return

        if confirm != "1":
            return

        ctx.store.delete_version(ctx.current_kind, ctx.current_identifier, v_to_delete)
        doc = ctx.store.find_doc_by_id(ctx.current_kind, ctx.current_identifier)
        if doc:
            ctx.viewing_version = min(v_to_delete, doc.max_version)
            ctx.console.print(f"[green]✔ Версия {v_to_delete} удалена.[/green]")
        else:
            if ctx.draft_stack.drafts:
                ctx.viewing_version = 0
                ctx.console.print(f"[green]✔ Версия {v_to_delete} удалена с диска. Переключено на черновик.[/green]")
            else:
                ctx.current_kind = None
                ctx.current_identifier = None
                ctx.draft_stack.clear()
                ctx.discussion.clear()
                ctx.viewing_version = 0
                ctx.console.print(f"[green]✔ Версия {v_to_delete} удалена. Файл очищен.[/green]")


@register("new")
def handler_new(ctx: AppContext, parsed):
    brief = " ".join(parsed.positional).strip()
    if not brief:
        brief = input("Опишите бриф для новой главы > ").strip()
        if not brief:
            return

    next_num = ctx.store.get_next_chapter_number()
    ctx.current_kind = "chapter"
    ctx.current_identifier = next_num
    ctx.discussion.clear()
    ctx.focus_stack = []

    from prompts import loader
    prompt_ver = loader.get_prompt_version_only("screenwriter")
    bible_ctx = build_bible_context(ctx.store)
    sw_panel = ctx.cfg["panels"]["screenwriter"]
    system_instructions = loader.get_prompt("screenwriter", panel=sw_panel, bible_context=bible_ctx)

    from core.agents.session import AgentSession
    session = AgentSession("screenwriter", system_instructions, ctx.project_path)
    ctx.sessions["screenwriter"] = session

    from core.ui.page import call_with_progress
    try:
        response = call_with_progress(
            ctx.console, "Сценарист пишет главу...",
            session.send, brief,
            api_key=ctx.cfg.get("gemini_api_key"),
            model_path=ctx.cfg.get("gemini_model", ""),
            temperature=ctx.cfg["agent_temperature"]["screenwriter"],
            top_p=ctx.cfg["agent_top_p"]["screenwriter"],
            settings_snapshot={**sw_panel, "_mode": "full_generate", "_prompt_version": prompt_ver},
            mock_mode=ctx.cfg.get("mock_mode", False)
        )

        story_text, meta_text = split_screenwriter_response(response)

        ctx.draft_stack.clear()
        ctx.draft_stack.push(story_text)
        ctx.viewing_version = 0

        if meta_text:
            ctx.discussion.append({"role": "model", "text": meta_text})

    except Exception as e:
        raise ValueError(f"Ошибка генерации: {e}")


@register("lore")
def handler_lore(ctx: AppContext, parsed):
    thought = " ".join(parsed.positional).strip()
    if not thought:
        thought = input("Введите мысль / указание для Лороведа > ").strip()
        if not thought: return

    lore_list_summary = []
    for item in ctx.store.get_all_lore():
        lore_list_summary.append(f"- id: {item.id}, category: {item.category}, aliases: {item.aliases}")
    lore_summary_str = "\n".join(lore_list_summary) if lore_list_summary else "нет разделов лора"

    from prompts import loader
    prompt_ver = loader.get_prompt_version_only("lore")
    lore_panel = ctx.cfg["panels"]["lore"]
    system_instructions = loader.get_prompt("lore", panel=lore_panel, bible_context=build_bible_context(ctx.store))

    from core.agents.session import AgentSession
    session = AgentSession("lore", system_instructions, ctx.project_path)
    ctx.sessions["lore"] = session

    user_msg = (
        f"Указание/Мысль пользователя: {thought}\n\n"
        f"Текущие существующие разделы лора:\n{lore_summary_str}\n\n"
        "Инструкция: Сгенерируй/модифицируй лор-документ свободным текстом. Обязательно начни с YAML frontmatter "
        "(id, category, aliases) заключенного в ---. "
        "Если ты дополняешь существующий - используй его id в frontmatter. Если создаешь новый - придумай новый уникальный id."
    )

    from core.ui.page import call_with_progress
    try:
        response = call_with_progress(
            ctx.console, "Лоровед анализирует запрос...",
            session.send, user_msg,
            api_key=ctx.cfg.get("gemini_api_key"),
            model_path=ctx.cfg.get("gemini_model", ""),
            temperature=ctx.cfg["agent_temperature"]["lore"],
            top_p=ctx.cfg["agent_top_p"]["lore"],
            settings_snapshot={**lore_panel, "_mode": "full_generate", "_prompt_version": prompt_ver},
            mock_mode=ctx.cfg.get("mock_mode", False)
        )

        from core.documents.frontmatter import parse_frontmatter
        fm, _ = parse_frontmatter(response)
        lore_id = fm.get("id")

        if not lore_id:
            lore_id = slugify(thought[:15]) or "lore_doc"

        ctx.current_kind = "lore"
        ctx.current_identifier = lore_id
        ctx.draft_stack.clear()
        ctx.draft_stack.push(response)
        ctx.viewing_version = 0
        ctx.discussion.clear()
        ctx.focus_stack = []
    except Exception as e:
        raise ValueError(f"Ошибка вызова Лороведа: {e}")


@register("rewrite")
def handler_rewrite(ctx: AppContext, parsed):
    if ctx.current_kind not in ("chapter", "lore"):
        raise ValueError("Нет открытого документа.")

    instruction = " ".join(parsed.positional).strip()
    if not instruction:
        instruction = input("Укажите правки > ").strip()
        if not instruction: return

    current_text = current_document_text(ctx)
    if not current_text:
        raise ValueError("Текст документа не найден.")

    from prompts import loader
    from core.agents.session import AgentSession
    from core.ui.page import call_with_progress

    focus = ctx.focus_stack[-1] if ctx.focus_stack else None

    if focus is None:
        agent_key = "screenwriter" if ctx.current_kind == "chapter" else "lore"
        panel = ctx.cfg["panels"][agent_key]
        prompt_ver = loader.get_prompt_version_only(agent_key)
        bible_ctx = build_bible_context(ctx.store)
        system_instructions = loader.get_prompt(agent_key, panel=panel, bible_context=bible_ctx)
        session = ctx.sessions.get(agent_key) or AgentSession(agent_key, system_instructions, ctx.project_path)
        ctx.sessions[agent_key] = session

        clean_text = remove_meta(current_text)
        if ctx.current_kind == "chapter":
            user_msg = f"Отредактируй текущий текст главы согласно этим указаниям: {instruction}\n\nИсходный текст главы:\n{clean_text}"
        else:
            user_msg = (
                f"Отредактируй текущий лор-документ (id: {ctx.current_identifier}) согласно указаниям: {instruction}\n"
                "Пиши только текущий документ с его YAML frontmatter.\n\n"
                f"Исходный текст:\n{clean_text}"
            )

        response = call_with_progress(
            ctx.console, "Переписываю документ...", session.send, user_msg,
            api_key=ctx.cfg.get("gemini_api_key"),
            model_path=ctx.cfg.get("gemini_model", ""),
            temperature=ctx.cfg["agent_temperature"][agent_key],
            top_p=ctx.cfg["agent_top_p"][agent_key],
            settings_snapshot={**panel, "_mode": "full_rewrite", "_prompt_version": prompt_ver},
            mock_mode=ctx.cfg.get("mock_mode", False)
        )

        if ctx.current_kind == "chapter":
            story_text, meta_text = split_screenwriter_response(response)
        else:
            story_text, meta_text = response.strip(), ""

        new_full_text = story_text
        if meta_text:
            ctx.discussion.append({"role": "model", "text": f"**Мой анализ:**\n\n{meta_text}"})

    elif focus.kind == "paragraph":
        agent_key = "screenwriter_point_edit" if ctx.current_kind == "chapter" else "lore_point_edit"
        base_key = "screenwriter" if ctx.current_kind == "chapter" else "lore"
        panel = ctx.cfg["panels"][base_key]
        prompt_ver = loader.get_prompt_version_only(agent_key)
        bible_ctx = build_bible_context(ctx.store)
        system_instructions = loader.get_prompt(agent_key, panel=panel, bible_context=bible_ctx)

        clean_text = remove_meta(current_text)
        segments = segment_document(clean_text)
        target = [s for s in segments if s.index == focus.paragraph_index]
        if not target:
            ctx.focus_stack = []
            raise ValueError("Абзац больше не найден. Возврат к главе.")
        idx_before, idx_after = focus.paragraph_index - 1, focus.paragraph_index + 1
        context_before = next((s.text for s in segments if s.index == idx_before), "")
        context_after = next((s.text for s in segments if s.index == idx_after), "")
        user_msg = (
            f"Инструкция автора: {instruction}\n\n"
            f"[Контекст ДО, только для связности, НЕ переписывать]:\n{context_before}\n\n"
            f"[РЕДАКТИРУЕМЫЙ ФРАГМЕНТ]:\n{target[0].text}\n\n"
            f"[Контекст ПОСЛЕ, только для связности, НЕ переписывать]:\n{context_after}\n\n"
            "Верни ТОЛЬКО новый текст для [РЕДАКТИРУЕМЫЙ ФРАГМЕНТ]."
        )
        response = call_with_progress(
            ctx.console, "Переписываю абрац...", gemini_client.call_agent,
            agent_key, system_instructions, user_msg,
            api_key=ctx.cfg.get("gemini_api_key"),
            model_path=ctx.cfg.get("gemini_model", ""),
            project_path=ctx.project_path,
            temperature=ctx.cfg["agent_temperature"][base_key],
            top_p=ctx.cfg["agent_top_p"][base_key],
            settings_snapshot={**panel, "_mode": "paragraph_rewrite", "_prompt_version": prompt_ver},
            mock_mode=ctx.cfg.get("mock_mode", False),
            history_turns=None
        )
        new_full_text = replace_segments(current_text, target, response)

    elif focus.kind == "sentence":
        agent_key = "screenwriter_point_edit" if ctx.current_kind == "chapter" else "lore_point_edit"
        base_key = "screenwriter" if ctx.current_kind == "chapter" else "lore"
        panel = ctx.cfg["panels"][base_key]
        prompt_ver = loader.get_prompt_version_only(agent_key)
        bible_ctx = build_bible_context(ctx.store)
        system_instructions = loader.get_prompt(agent_key, panel=panel, bible_context=bible_ctx)

        clean_text = remove_meta(current_text)
        from core.documents.sentences import split_all_sentences, get_sentence_in_paragraph, get_sentence_by_global, \
            replace_sentence
        sentences = split_all_sentences(clean_text)
        try:
            if focus.paragraph_index is not None:
                target_sentence = get_sentence_in_paragraph(sentences, focus.paragraph_index, focus.sentence_index)
            else:
                target_sentence = get_sentence_by_global(sentences, focus.sentence_index)
        except ValueError as e:
            ctx.focus_stack.pop()
            raise ValueError(f"{e} Возврат назад.")

        same_paragraph = [s for s in sentences if s.paragraph_index == target_sentence.paragraph_index]
        pos = same_paragraph.index(target_sentence)
        context_before = same_paragraph[pos - 1].text if pos > 0 else ""
        context_after = same_paragraph[pos + 1].text if pos < len(same_paragraph) - 1 else ""

        user_msg = (
            f"Инструкция автора: {instruction}\n\n"
            f"[Контекст ДО, только для связности, НЕ переписывать]:\n{context_before}\n\n"
            f"[РЕДАКТИРУЕМОЕ ПРЕДЛОЖЕНИЕ]:\n{target_sentence.text}\n\n"
            f"[Контекст ПОСЛЕ, только для связности, НЕ переписывать]:\n{context_after}\n\n"
            "Верни ТОЛЬКО новый текст для [РЕДАКТИРУЕМОЕ ПРЕДЛОЖЕНИЕ]."
        )
        response = call_with_progress(
            ctx.console, "Переписываю предложение...", gemini_client.call_agent,
            agent_key, system_instructions, user_msg,
            api_key=ctx.cfg.get("gemini_api_key"),
            model_path=ctx.cfg.get("gemini_model", ""),
            project_path=ctx.project_path,
            temperature=ctx.cfg["agent_temperature"][base_key],
            top_p=ctx.cfg["agent_top_p"][base_key],
            settings_snapshot={**panel, "_mode": "sentence_rewrite", "_prompt_version": prompt_ver},
            mock_mode=ctx.cfg.get("mock_mode", False),
            history_turns=None
        )
        new_full_text = replace_sentence(current_text, target_sentence, response)

    elif focus.kind == "dialogue":
        from core.dialogue.blocks import find_dialogue_block, replace_dialogue_block
        block = find_dialogue_block(current_text, focus.dialogue_number)
        if not block:
            raise ValueError(f"Диалоговый блок #{focus.dialogue_number} больше не найден.")

        participants_list = [p.strip() for p in block["participants"].split(",") if p.strip()]
        dialogue_panel = ctx.cfg["panels"]["dialogue"]
        dlg_system_instructions = loader.get_prompt(
            "dialogue", panel=dialogue_panel, bible_context="",
            chars_in_scene=[{"name": p, "voice": "auto"} for p in participants_list],
            subtext=block["subtext"], tone="tense"
        )
        session_key = f"dialogue:{focus.dialogue_number}"
        dlg_session = ctx.sessions.get(session_key) or AgentSession("dialogue", dlg_system_instructions,
                                                                    ctx.project_path)
        ctx.sessions[session_key] = dlg_session

        prompt_ver = loader.get_prompt_version_only("dialogue")
        response = call_with_progress(
            ctx.console, "Диалоговый мастер переписывает диалог...",
            dlg_session.send, instruction,
            api_key=ctx.cfg.get("gemini_api_key"),
            model_path=ctx.cfg.get("gemini_model", ""),
            temperature=ctx.cfg["agent_temperature"]["dialogue"],
            top_p=ctx.cfg["agent_top_p"]["dialogue"],
            settings_snapshot={**dialogue_panel, "_mode": "dialogue_rewrite", "_prompt_version": prompt_ver},
            mock_mode=ctx.cfg.get("mock_mode", False)
        )
        new_full_text = replace_dialogue_block(current_text, focus.dialogue_number, response)

    else:
        from core.dialogue.blocks import find_dialogue_block, split_dialogue_lines, replace_dialogue_block
        block = find_dialogue_block(current_text, focus.dialogue_number)
        if not block or block["status"] != "dialogue-done":
            raise ValueError("Диалог не найден или ещё не сгенерирован.")
        lines = split_dialogue_lines(block["raw"])
        idx = focus.dialogue_line_index
        if not (1 <= idx <= len(lines)):
            raise ValueError(f"Реплика #{idx} больше не найдена (диалог изменился).")

        participants_list = [p.strip() for p in block["participants"].split(",") if p.strip()]
        dialogue_panel = ctx.cfg["panels"]["dialogue"]
        dlg_system_instructions = loader.get_prompt(
            "dialogue_point_edit", panel=dialogue_panel, bible_context="",
            chars_in_scene=[{"name": p, "voice": "auto"} for p in participants_list],
            subtext=block["subtext"], tone="tense"
        )

        context_before = lines[idx - 2] if idx > 1 else ""
        context_after = lines[idx] if idx < len(lines) else ""
        dlg_user_msg = (
            f"Инструкция автора: {instruction}\n\n"
            f"[Контекст ДО, не переписывать]:\n{context_before}\n\n"
            f"[РЕДАКТИРУЕМАЯ РЕПЛИКА]:\n{lines[idx - 1]}\n\n"
            f"[Контекст ПОСЛЕ, не переписывать]:\n{context_after}\n\n"
            "Верни ТОЛЬКО новую версию этой реплики (формат ИМЯ: текст) одной строкой."
        )
        prompt_ver = loader.get_prompt_version_only("dialogue_point_edit")
        response = call_with_progress(
            ctx.console, "Переписываю реплику...", gemini_client.call_agent,
            "dialogue_point_edit", dlg_system_instructions, dlg_user_msg,
            api_key=ctx.cfg.get("gemini_api_key"),
            model_path=ctx.cfg.get("gemini_model", ""),
            project_path=ctx.project_path,
            temperature=ctx.cfg["agent_temperature"]["dialogue"],
            top_p=ctx.cfg["agent_top_p"]["dialogue"],
            settings_snapshot={**dialogue_panel, "_mode": "dialogue_line_rewrite", "_prompt_version": prompt_ver},
            mock_mode=ctx.cfg.get("mock_mode", False),
            history_turns=None
        )
        new_lines = lines.copy()
        new_lines[idx - 1] = response.strip()
        new_full_text = replace_dialogue_block(current_text, focus.dialogue_number, "\n".join(new_lines))

    ctx.draft_stack.push(new_full_text)
    ctx.viewing_version = 0


@register("paragraph")
def handler_paragraph(ctx: AppContext, parsed):
    if ctx.current_kind not in ("chapter", "lore"):
        raise ValueError("Нет открытого документа.")
    if not parsed.positional:
        raise ValueError("Укажите номер абзаца: /paragraph <N>")
    try:
        n = int(parsed.positional[0])
    except ValueError:
        raise ValueError("Номер абзаца должен быть числом.")

    text = current_document_text(ctx)
    if not text:
        raise ValueError("Документ пуст.")

    clean_text = remove_meta(text)
    segments = segment_document(clean_text)
    match = [s for s in segments if s.index == n]
    if not match:
        total = len([s for s in segments if s.kind == "paragraph"])
        raise ValueError(f"Абзац #{n} не найден. Всего абзацев в документе: {total}.")

    from core.commands.registry import FocusFrame
    ctx.focus_stack = [FocusFrame(kind="paragraph", paragraph_index=n)]


@register("sentence")
def handler_sentence(ctx: AppContext, parsed):
    if ctx.current_kind not in ("chapter", "lore"):
        raise ValueError("Нет открытого документа.")
    if not parsed.positional:
        raise ValueError("Укажите номер предложения: /sentence <N>")
    try:
        n = int(parsed.positional[0])
    except ValueError:
        raise ValueError("Номер предложения должен быть числом.")

    text = current_document_text(ctx)
    if not text:
        raise ValueError("Документ пуст.")

    current_focus = ctx.focus_stack[-1] if ctx.focus_stack else None

    if current_focus and current_focus.kind == "dialogue":
        from core.dialogue.blocks import find_dialogue_block, split_dialogue_lines
        block = find_dialogue_block(text, current_focus.dialogue_number)
        if not block or block["status"] == "dialogue-draft":
            raise ValueError("Диалог ещё не сгенерирован — сначала используйте /rewrite.")
        lines = split_dialogue_lines(block["raw"])
        if not (1 <= n <= len(lines)):
            raise ValueError(f"Реплика #{n} не найдена. Всего реплик в диалоге: {len(lines)}.")
        from core.commands.registry import FocusFrame
        ctx.focus_stack.append(
            FocusFrame(kind="dialogue_line", dialogue_number=current_focus.dialogue_number, dialogue_line_index=n))
        return

    clean_text = remove_meta(text)
    from core.documents.sentences import split_all_sentences, get_sentence_in_paragraph, get_sentence_by_global
    from core.commands.registry import FocusFrame

    sentences = split_all_sentences(clean_text)

    if current_focus and current_focus.kind == "paragraph":
        get_sentence_in_paragraph(sentences, current_focus.paragraph_index, n)
        ctx.focus_stack.append(
            FocusFrame(kind="sentence", paragraph_index=current_focus.paragraph_index, sentence_index=n))
    else:
        get_sentence_by_global(sentences, n)
        ctx.focus_stack = [FocusFrame(kind="sentence", paragraph_index=None, sentence_index=n)]


@register("dialog")
def handler_dialog(ctx: AppContext, parsed):
    if ctx.current_kind != "chapter":
        raise ValueError("Диалоговые блоки поддерживаются только в главах.")
    if not parsed.positional:
        raise ValueError("Укажите номер диалогового блока: /dialog <N>")
    try:
        dialog_n = int(parsed.positional[0])
    except ValueError:
        raise ValueError("Номер диалога должен быть числом.")

    text = current_document_text(ctx)
    if not text:
        raise ValueError("Текст главы пуст или отсутствует.")

    from core.dialogue.blocks import find_dialogue_block
    block = find_dialogue_block(text, dialog_n)
    if not block:
        raise ValueError(f"Диалоговый блок #{dialog_n} не найден в текущем тексте главы.")

    from core.commands.registry import FocusFrame
    ctx.focus_stack = [FocusFrame(kind="dialogue", dialogue_number=dialog_n)]


@register("files")
def handler_files(ctx: AppContext, parsed):
    from collections import defaultdict

    chapters = ctx.store.get_all_chapters()
    lore_items = ctx.store.get_all_lore()

    filter_arg = parsed.positional[0].lower() if parsed.positional else None

    # Главная шапка
    ctx.console.print(Panel(
        "[bold #a6e3a1]Files[/bold #a6e3a1]\nВсе сохраненные файлы проекта, сгруппированные по типу",
        border_style="#a6e3a1", box=box.ROUNDED
    ))
    ctx.console.print()

    # Секция Сюжета (Главы)
    if not filter_arg or filter_arg in ("chapter", "chapters", "сюжет", "глава", "главы"):
        if not chapters:
            ctx.console.print("[dim]Глав пока нет. Используйте /new[/dim]")
        else:
            table = Table(box=box.ROUNDED, expand=True, show_lines=True)
            table.add_column("[bold #cba6f7]Сюжет[/bold #cba6f7]", style="cyan", width=12)
            table.add_column("[bold #cba6f7]Название[/bold #cba6f7]", style="green", ratio=1)
            table.add_column("[bold #cba6f7]Канон[/bold #cba6f7]", style="bold #89b4fa", justify="center", width=10)
            table.add_column("[bold #cba6f7]Макс[/bold #cba6f7]", style="bold #a6e3a1", justify="center", width=10)

            for ch in chapters:
                canon_str = f"v{ch.current_version}"
                max_str = f"v{ch.max_version}"
                table.add_row(
                    f"/{ch.id}",
                    ch.display_name,
                    f"[bold #89b4fa]{canon_str}[/bold #89b4fa]",
                    f"[bold #a6e3a1]{max_str}[/bold #a6e3a1]"
                )
            ctx.console.print(table)
        ctx.console.print()

    # Группировка лора по категориям
    by_category = defaultdict(list)
    for item in lore_items:
        by_category[item.category or "uncategorized"].append(item)

    if not lore_items:
        if not filter_arg:
            ctx.console.print("[dim]Лор-документов пока нет. Используйте /lore[/dim]")
        return

    # Разделы Лора
    for category, items in sorted(by_category.items(), key=lambda kv: kv[0]):
        if filter_arg and filter_arg not in (category.lower(), category_label(category).lower()):
            continue

        table = Table(box=box.ROUNDED, expand=True, show_lines=True)
        table.add_column(f"[bold #cba6f7]{category_label(category)}[/bold #cba6f7]", style="cyan", width=18)
        table.add_column("[bold #cba6f7]Название[/bold #cba6f7]", style="green", ratio=1)
        table.add_column("[bold #cba6f7]Алиасы[/bold #cba6f7]", style="yellow", ratio=1)
        table.add_column("[bold #cba6f7]Канон[/bold #cba6f7]", style="bold #89b4fa", justify="center", width=10)
        table.add_column("[bold #cba6f7]Макс[/bold #cba6f7]", style="bold #a6e3a1", justify="center", width=10)

        for it in sorted(items, key=lambda x: x.id or ""):
            canon_str = f"v{it.current_version}"
            max_str = f"v{it.max_version}"

            # Красивый вывод алиасов с готовым слэш-префиксом
            if it.aliases:
                aliases_list = []
                for alias in it.aliases:
                    slug = slugify(alias)
                    aliases_list.append(f"[bold cyan]/{slug}[/bold cyan] [dim]({alias})[/dim]")
                aliases_str = ", ".join(aliases_list)
            else:
                aliases_str = "—"

            table.add_row(
                f"/{it.id}",
                it.display_name,
                aliases_str,
                f"[bold #89b4fa]{canon_str}[/bold #89b4fa]",
                f"[bold #a6e3a1]{max_str}[/bold #a6e3a1]"
            )

        ctx.console.print(table)
        ctx.console.print()


@register("save")
def handler_save(ctx: AppContext, parsed):
    if ctx.viewing_version != 0:
        raise ValueError("Вы просматриваете сохранённую версию. Сохранить можно только черновик.")

    current_text = ctx.draft_stack.current()
    if current_text is None:
        raise ValueError("Нет активного черновика для сохранения.")

    clean_text = remove_meta(current_text)
    new_v = ctx.store.save_new_version(ctx.current_kind, ctx.current_identifier, clean_text)

    idx = ctx.draft_stack.pointer
    del ctx.draft_stack.drafts[idx]

    if ctx.draft_stack.drafts:
        ctx.draft_stack.pointer = min(idx, len(ctx.draft_stack.drafts) - 1)
    else:
        ctx.draft_stack.pointer = -1

    ctx.viewing_version = new_v
    ctx.console.print(f"[green]✔ Черновик сохранён в YAML-историю файла как версия v{new_v}.[/green]")


@register("choose")
def handler_choose(ctx: AppContext, parsed):
    if ctx.viewing_version == 0:
        raise ValueError("Нельзя выбрать несохранённый черновик. Сначала сохраните его через /save.")

    ctx.store.set_canon_version(ctx.current_kind, ctx.current_identifier, ctx.viewing_version)
    ctx.console.print(f"[green]✔ Версия v{ctx.viewing_version} зафиксирована как текущий канон файла.[/green]")


@register("last")
def handler_last(ctx: AppContext, parsed):
    chapters = ctx.store.get_all_chapters()
    if not chapters:
        raise ValueError("Глав пока нет. Используйте /new")
    last_ch = chapters[-1]
    ctx.current_kind = "chapter"
    ctx.current_identifier = last_ch.number

    if ctx.draft_stack.drafts:
        ctx.viewing_version = 0
    else:
        ctx.viewing_version = last_ch.current_version
    ctx.discussion.clear()
    ctx.focus_stack = []


@register("delete")
def handler_delete(ctx: AppContext, parsed):
    if ctx.current_kind not in ("chapter", "lore"):
        raise ValueError("Нет открытого документа.")
    if ctx.focus_stack:
        raise ValueError("Сначала вернитесь на уровень документа (/back).")

    # 1. Удаление всего документа целиком (Красная рамочка)
    if parsed.positional and parsed.positional[0].lower() == "document":
        doc_ref = f"{'главу' if ctx.current_kind == 'chapter' else 'лор-документ'} '{ctx.current_identifier}'"
        lines = [
            f"[red]Удалить {doc_ref} целиком безвозвратно (ВСЕ версии и файл)?[/red]\n",
            "  [1] Удалить",
            "  [0] Отмена\n"
        ]
        ctx.console.print(Panel("\n".join(lines), border_style="red", box=box.ROUNDED))

        try:
            confirm = input("Ваш выбор > ").strip()
        except (KeyboardInterrupt, EOFError):
            return

        if confirm == "1":
            ctx.store.delete_document(ctx.current_kind, ctx.current_identifier)
            ctx.current_kind = None
            ctx.current_identifier = None
            ctx.draft_stack.clear()
            ctx.discussion.clear()
            ctx.viewing_version = 0
            ctx.console.print("[green]✔ Документ удалён.[/green]")
        return

    # 2. Удаление несохранённого черновика
    if ctx.viewing_version == 0:
        if not ctx.draft_stack.drafts:
            raise ValueError("Нет черновика для удаления.")
        idx = ctx.draft_stack.pointer
        del ctx.draft_stack.drafts[idx]

        if ctx.draft_stack.drafts:
            ctx.draft_stack.pointer = min(idx, len(ctx.draft_stack.drafts) - 1)
            ctx.console.print("[green]✔ Черновик удалён из памяти.[/green]")
        else:
            ctx.draft_stack.pointer = -1
            doc = ctx.store.find_doc_by_id(ctx.current_kind, ctx.current_identifier)
            if doc and doc.max_version > 0:
                ctx.viewing_version = doc.current_version
                ctx.console.print("[green]✔ Черновик удалён. Переключено на сохранённую версию.[/green]")
            else:
                ctx.current_kind = None
                ctx.current_identifier = None
                ctx.draft_stack.clear()
                ctx.discussion.clear()
                ctx.viewing_version = 0
                ctx.console.print("[green]✔ Черновик удалён. Документ был пуст.[/green]")
        return

    # 3. Удаление сохранённой версии (Жёлтая рамочка, весь текст жёлтый, "Ваш выбор >")
    else:
        v_to_delete = ctx.viewing_version
        lines = [
            f"[yellow]Удалить сохранённую версию {v_to_delete}?[/yellow]\n",
            "  [yellow][1] Удалить версию[/yellow]",
            "  [yellow][0] Отмена[/yellow]\n"
        ]
        ctx.console.print(Panel("\n".join(lines), border_style="yellow", box=box.ROUNDED))

        try:
            confirm = input("Ваш выбор > ").strip()
        except (KeyboardInterrupt, EOFError):
            return

        if confirm != "1":
            return

        ctx.store.delete_version(ctx.current_kind, ctx.current_identifier, v_to_delete)
        doc = ctx.store.find_doc_by_id(ctx.current_kind, ctx.current_identifier)
        if doc:
            ctx.viewing_version = min(v_to_delete, doc.max_version)
            ctx.console.print(f"[green]✔ Версия {v_to_delete} удалена.[/green]")
        else:
            if ctx.draft_stack.drafts:
                ctx.viewing_version = 0
                ctx.console.print(f"[green]✔ Версия {v_to_delete} удалена с диска. Переключено на черновик.[/green]")
            else:
                ctx.current_kind = None
                ctx.current_identifier = None
                ctx.draft_stack.clear()
                ctx.discussion.clear()
                ctx.viewing_version = 0
                ctx.console.print(f"[green]✔ Версия {v_to_delete} удалена. Файл очищен.[/green]")


@register("help")
def handler_help(ctx: AppContext, parsed):
    ctx.console.print(Panel(
        "[bold #a6e3a1]Help[/bold #a6e3a1]\nСписок всех доступных команд и инструментов управления",
        border_style="#a6e3a1",
        box=box.ROUNDED
    ))
    ctx.console.print()

    sections = [
        ("Основные операции", [
            ("/new <бриф>", "Создать новую главу по брифу"),
            ("/lore <мысль>", "Создать или дополнить лор-документ"),
            ("/<id_файла>", "Открыть файл по его ID или Алиасу (например: /001 или /marta)"),
            ("/name <название>", "Переименовать открытый файл на диске"),
            ("/files (категория)", "Показать список всех файлов проекта"),
            ("/save", "Записать текущий черновик в сохранённую версию файла"),
            ("/delete (document)", "Удалить открытый черновик/версию или файл целиком"),
        ]),
        ("Навигация и Таймлайн", [
            ("/next, /prev (синонимы: /n, /p)", "Движение по версиям/черновикам (авто-переход между главами)"),
            ("/choose", "Зафиксировать просматриваемую версию как канон"),
            ("/back", "Вернуться на уровень выше в навигации"),
            ("/last", "Переключиться на самую последнюю главу"),
        ]),
        ("Точечное редактирование", [
            ("/rewrite <правки> (/rew)", "Переписать документ, открытый абзац, предложение или диалог"),
            ("/paragraph <N> (/par)", "Открыть абзац N с нумерацией предложений"),
            ("/sentence <N> (/snt)", "Открыть предложение N"),
            ("/dialog <N>", "Открыть диалоговый блок N"),
            ("/continue <инструкция> (/cnt)", "Дописать документ дальше конца"),
        ]),
        ("Аудит и Выход", [
            ("/check", "Запустить полный аудит проекта на противоречия"),
            ("/tasks", "Показать текущий список задач аудита"),
            ("/fix <id>", "Отметить задачу решённой"),
            ("/exit", "Выйти из Кабинета"),
        ]),
    ]

    for title, rows in sections:
        table = Table(box=box.ROUNDED)
        table.add_column(f"[bold #cba6f7]{title}[/bold #cba6f7]", style="cyan", width=38)
        table.add_column("[bold #cba6f7]Описание[/bold #cba6f7]", style="green", width=72)

        for cmd, desc in rows:
            table.add_row(cmd, desc)

        ctx.console.print(table)


@register("continue")
def handler_continue(ctx: AppContext, parsed):
    if ctx.current_kind not in ("chapter", "lore"):
        raise ValueError("Сначала откройте документ.")
    instruction = " ".join(parsed.positional).strip() or "Продолжи повествование дальше, логично из текущей точки."

    current_text = current_document_text(ctx)
    if not current_text:
        raise ValueError("Текст документа не найден.")

    agent_key = "screenwriter_continue" if ctx.current_kind == "chapter" else "lore"
    base_key = "screenwriter" if ctx.current_kind == "chapter" else "lore"
    panel = ctx.cfg["panels"][base_key]

    from prompts import loader
    prompt_ver = loader.get_prompt_version_only(agent_key)
    bible_ctx = build_bible_context(ctx.store)
    system_instructions = loader.get_prompt(agent_key, panel=panel, bible_context=bible_ctx)

    user_msg = (
        f"Инструкция автора: {instruction}\n\n"
        f"[Текст документа до текущего момента, НЕ переписывать]:\n{current_text}\n\n"
        "Верни ТОЛЬКО продолжение — новый текст, который будет приписан в конец документа."
    )

    from core.ui.page import call_with_progress
    try:
        response = call_with_progress(
            ctx.console, "Дописываю документ...", gemini_client.call_agent,
            agent_key, system_instructions, user_msg,
            api_key=ctx.cfg.get("gemini_api_key"),
            model_path=ctx.cfg.get("gemini_model", ""),
            project_path=ctx.project_path,
            temperature=ctx.cfg["agent_temperature"][base_key],
            top_p=ctx.cfg["agent_top_p"][base_key],
            settings_snapshot={**panel, "_prompt_version": prompt_ver},
            mock_mode=ctx.cfg.get("mock_mode", False),
            history_turns=None
        )

        new_full_text = current_text.rstrip() + "\n\n" + response.strip()

        ctx.draft_stack.push(new_full_text)
        ctx.viewing_version = 0
    except Exception as e:
        raise ValueError(f"Ошибка продолжения: {e}")