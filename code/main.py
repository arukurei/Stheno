from datetime import datetime
from pathlib import Path

import ui
import vault
import gemini
from settings import COLORS, ALWAYS_ALLOWED

LAST_STATUS_BLOCK = None


def set_status(text: str, border_color=COLORS["mauve"], title=""):
    global LAST_STATUS_BLOCK
    LAST_STATUS_BLOCK = ui.draw_box(text, border_color=border_color, title=title)


def refresh_dashboard():
    ui.clear_screen()
    active_model = gemini.CACHED_LATEST_MODEL or ""
    ui.render_header(vault.VAULT, active_model)

    if LAST_STATUS_BLOCK:
        print()
        ui.console.print(LAST_STATUS_BLOCK)

    print()
    ui.render_help()
    print()


def cmd_key(args):
    if not vault.is_vault_ready():
        set_status("Сначала выполни /setup", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
        return

    key = args[0].strip() if args else ui.console.input("[subtext]Введи Gemini API-ключ:[/subtext] ").strip()
    if not key:
        set_status("Ключ не может быть пустым", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
        return

    with ui.console.status("[mauve]Проверка ключа...[/mauve]", spinner="dots"):
        try:
            client = gemini.get_client(key)
            names = [m.name.replace("models/", "") for m in client.models.list()]
        except Exception as e:
            err_msg = f"Ключ не прошел валидацию\n[#6c7086]└─ Детали: {e}[/#6c7086]"
            set_status(err_msg, border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
            return

    vault.update_yaml_field(vault.INPUT_FILE, "api_key", key)
    best_model = gemini.detect_best_model(names)
    gemini.CACHED_LATEST_MODEL = best_model
    gemini.MODELS_SYNCED = True
    vault.update_config_models(names)

    meta, _ = vault.read_frontmatter(vault.INPUT_FILE)
    if not meta.get("model"):
        vault.update_yaml_field(vault.INPUT_FILE, "model", best_model)

    status_text = (
        f"[green]✔ Ключ проверен и сохранен[/green]\n"
        f"[muted]├─ Моделей доступно: {len(names)}[/muted]\n"
        f"[muted]└─ Выбрана: {best_model}[/muted]"
    )
    set_status(status_text, border_color=COLORS["green"], title="[bold green]Настройка API[/bold green]")


def cmd_run():
    meta, body = vault.read_frontmatter(vault.INPUT_FILE)
    if "_yaml_error" in meta:
        set_status(
            f"Синтаксическая ошибка YAML в input.md:\n[#6c7086]└─ {meta['_yaml_error']}[/#6c7086]",
            border_color=COLORS["red"],
            title="[bold red]✖ Ошибка YAML[/bold red]"
        )
        return

    settings_dict = gemini.read_settings(meta)

    if not settings_dict["api_key"]:
        set_status("API-ключ не задан (/key)", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
        return

    gemini.ensure_models_synced(settings_dict)
    user_text = body.strip()
    if not user_text:
        set_status("Задача в input.md пуста", border_color=COLORS["yellow"], title="[bold yellow]» Предупреждение[/bold yellow]")
        return

    mode = str(meta.get("mode") or "new").strip()
    style_key = str(meta.get("style") or "default").strip()
    lang = str(meta.get("lang") or "ru").strip()

    try:
        prompt_meta, system_instruction, prompt_version = vault.load_prompt_recipe(mode, style_key, lang)
    except FileNotFoundError as e:
        set_status(str(e), border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
        return

    # 1. Проверка и резолв current
    current_path = vault.resolve_current_path(meta)
    cur_raw = vault.resolve_current_text(meta)
    cur_expanded, auto_media = vault.expand_embeds_and_gather_media(cur_raw)

    # Жесткие предусловия для режимов точечной правки (включая deep-версии)
    focus_slots = []
    clean_template = cur_expanded
    is_patch_mode = mode.startswith(("edit", "dialog"))

    if is_patch_mode:
        if not current_path or not current_path.exists():
            set_status(f"Для режима [{mode}] укажи файл в current (например, [[v1]] или номер главы)",
                       border_color=COLORS["red"], title="[bold red]✖ Нет целевого файла[/bold red]")
            return

        clean_template, focus_slots = vault.extract_focus_slots(cur_expanded, mode=mode)
        if not focus_slots:
            marker = "==фокус==" if mode.startswith("edit") else "> [!FOCUS]"
            set_status(f"В файле [{current_path.name}] не найдены маркеры {marker}",
                       border_color=COLORS["yellow"], title="[bold yellow]» Фокус не найден[/bold yellow]")
            return

    # 2. Формирование пассивного фона (Background Context)
    bg_blocks = []
    required_context = prompt_meta.get("context", [])

    if mode == "stheno":
        # Сфено получает всё хранилище целиком
        bg_blocks.append(f"### ВСЕ МАТЕРИАЛЫ ПРОЕКТА (ЛОP, ГЛАВЫ, ЧЕРНОВИКИ):\n{vault.read_all_vault_for_stheno()}")
    else:
        if "chapters" in required_context:
            bg_blocks.append(f"### КАНОНИЧЕСКИЕ ГЛАВЫ:\n{vault.read_canon_folder_as_text(vault.CHAPTERS_DIR)}")
        if "lore" in required_context:
            bg_blocks.append(f"### КАНОНИЧЕСКИЙ ЛОР:\n{vault.read_canon_folder_as_text(vault.LORE_DIR)}")

    history_text = None
    if "history" in required_context and vault.STHENO_FILE.exists():
        history_text = vault.STHENO_FILE.read_text(encoding="utf-8")

    background_context_str = "\n\n".join(bg_blocks)

    # 3. Формирование активного контекста (Active Task Context)
    active_blocks = []
    if "current" in required_context and clean_template:
        label = str(current_path.relative_to(vault.VAULT)) if current_path else "current"
        active_blocks.append(f"### ОКРУЖЕНИЕ СЦЕНЫ ({label}):\n{clean_template}")

    # Драматургический профиль сцены из frontmatter (Вариант 3)
    scene_directives = []
    if meta.get("tone"):
        scene_directives.append(f"- Атмосфера / Тон: {str(meta['tone']).strip()}")
    if meta.get("pacing"):
        scene_directives.append(f"- Темп / Ритм: {str(meta['pacing']).strip()}")
    if meta.get("agenda"):
        scene_directives.append(f"- Скрытые цели / Подтекст: {str(meta['agenda']).strip()}")

    if scene_directives:
        active_blocks.append(f"### ДРАМАТУРГИЧЕСКИЙ ПРОФИЛЬ СЦЕНЫ:\n" + "\n".join(scene_directives))

    if focus_slots:
        active_blocks.append(f"### ЦЕЛЕВЫЕ ФРАГМЕНТЫ ДЛЯ ОБРАБОТКИ:\n{vault.pack_slots_for_llm(focus_slots)}")

    media_paths = list(auto_media)
    if "pinned" in required_context:
        for p in vault.gather_pinned_files(meta):
            if p.suffix.lower() in vault.IMAGE_EXTS and p not in media_paths:
                media_paths.append(p)
            elif p.suffix in (".md", ".txt"):
                _, p_body = vault.read_frontmatter(p)
                active_blocks.append(f"### Файл: {p.relative_to(vault.VAULT)}\n{p_body}")

    active_context_str = "\n\n".join(active_blocks)

    # 4. Генерация с ролевым разделением
    latency_ms = 0
    ai_out = None
    err_str = None

    with ui.console.status(f"[mauve]Генерация[/mauve] [subtext]({mode} | {settings_dict['model']})...[/subtext]",
                           spinner="dots"):
        try:
            ai_out, latency_ms = gemini.call_gemini(
                settings_dict=settings_dict,
                system_instruction=system_instruction,
                background_context=background_context_str,
                active_context=active_context_str,
                user_text=user_text,
                media_paths=media_paths,
                history_text=history_text
            )
        except Exception as e:
            err_str = str(e)

    # 5. Сборка результата
    output_type = prompt_meta.get("output", "draft")
    output_path_str = None

    if not err_str:
        if output_type == "chat":
            ts = datetime.now().strftime("%Y-%m-%d %H:%M")
            you_block = vault.to_callout("YOU", f"Вы ({ts})", user_text)
            stheno_block = vault.to_callout("STHENO", "Сфено", ai_out)

            with open(vault.STHENO_FILE, "a", encoding="utf-8") as f:
                f.write(f"\n\n{you_block}\n\n{stheno_block}\n")

            output_path_str = "stheno.md"
            set_status("[green]✔ Ответ записан в stheno.md[/green]", border_color=COLORS["green"],
                       title="[bold green]Диалог[/bold green]")

        else:
            target_dir = vault.determine_draft_target_dir(mode, current_path)

            if is_patch_mode:
                # Восстанавливаем слоты и вырезаем <analysis> обратно в шаблон документа
                final_text = vault.unpack_slots_and_patch(clean_template, ai_out, focus_slots)
            elif mode == "new":
                if current_path:
                    # Режим дописывания: склеиваем исходный файл + продолжение
                    final_text = f"{cur_raw.strip()}\n\n{ai_out.strip()}"
                else:
                    # Режим новой главы с нуля: чистый ответ ИИ без склейки
                    final_text = ai_out.strip()
            else:
                final_text = ai_out.strip()

            draft_path = vault.write_in_place_draft(target_dir, final_text, mode)
            rel_path = draft_path.relative_to(vault.VAULT)
            output_path_str = str(rel_path)
            set_status(
                f"[green]✔ Черновик создан:[/green] [teal]{rel_path}[/teal]\n"
                f"[muted]└─ Принять в канон: /save {draft_path.stem.split('_')[-1]}[/muted]",
                border_color=COLORS["green"],
                title="[bold green]Успех[/bold green]"
            )
    else:
        set_status(f"Ошибка вызова: {err_str}", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")

    vault.log_generation({
        "timestamp": datetime.now().isoformat(timespec="seconds"),
        "mode": mode,
        "style": style_key,
        "lang": lang,
        "prompt_version": prompt_version,
        "model": settings_dict["model"],
        "temperature": settings_dict["temperature"],
        "system_instruction": system_instruction,
        "background_context": background_context_str,
        "active_context": active_context_str,
        "user_text": user_text,
        "media_paths": [str(p) for p in (media_paths or [])],
        "raw_response_text": ai_out,
        "latency_ms": latency_ms,
        "error": err_str,
        "output_type": output_type,
        "output_path": output_path_str
    })


def cmd_save(args):
    if not args:
        set_status("Формат: /save <ID>", border_color=COLORS["yellow"], title="[bold yellow]» Формат[/bold yellow]")
        return

    try:
        draft_id = int(args[0])
    except ValueError:
        set_status("ID черновика должен быть числом", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
        return

    draft_path = vault.find_draft_by_id(draft_id)
    if not draft_path or not draft_path.exists():
        set_status(f"Черновик draft_{draft_id}.md не найден", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
        return

    # Сохранение в канон по правилам папки (input.md НЕ трогаем!)
    saved_file = vault.save_draft_to_canon(draft_path)
    rel_saved = saved_file.relative_to(vault.VAULT)

    msg = (
        f"[green]✔ Сохранено в канон:[/green] [teal]{rel_saved}[/teal]\n"
        f"[muted]└─ Черновик draft_{draft_id}.md удален[/muted]"
    )
    set_status(msg, border_color=COLORS["green"], title="[bold green]Канон обновлен[/bold green]")


def cmd_status():
    drafts = vault.get_all_drafts()
    if not drafts:
        set_status("Активных черновиков в хранилище нет", border_color=COLORS["surface"], title="Статус")
        return
    global LAST_STATUS_BLOCK
    LAST_STATUS_BLOCK = ui.render_drafts_table(drafts, vault.VAULT)


def cmd_check(args):
    settings_dict = gemini.read_settings()
    if not settings_dict["api_key"]:
        set_status("API-ключ не задан. Используй /key", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
        return

    try:
        _, system_instruction, prompt_version = vault.load_prompt_recipe("audit")
    except FileNotFoundError:
        set_status("Промпт prompts/audit.md не найден", border_color=COLORS["red"],
                   title="[bold red]✖ Ошибка[/bold red]")
        return

    scope = args[0] if args else "all"
    parts = []
    if scope in ("lore", "all"):
        parts.append(f"### КАНОНИЧЕСКИЙ ЛОР\n{vault.read_canon_folder_as_text(vault.LORE_DIR)}")
    if scope in ("chapters", "plot", "all"):
        parts.append(f"### КАНОНИЧЕСКИЕ ГЛАВЫ\n{vault.read_canon_folder_as_text(vault.CHAPTERS_DIR)}")

    context_text = "\n\n".join(parts)
    user_text = "Найди противоречия и ошибки."
    latency_ms = 0
    res = None
    err_str = None

    with ui.console.status("[mauve]Аудит канона на противоречия...[/mauve]", spinner="dots"):
        try:
            res, latency_ms = gemini.call_gemini(settings_dict, system_instruction, context_text, user_text)
        except Exception as e:
            err_str = str(e)

    output_path_str = None
    if not err_str:
        vault.LOGS_DIR.mkdir(exist_ok=True)
        report = vault.LOGS_DIR / f"AUDIT_{datetime.now().strftime('%Y%m%d_%H%M%S')}.md"
        report.write_text(f"# Отчет аудита ({datetime.now().strftime('%Y-%m-%d %H:%M')})\n\n{res}", encoding="utf-8")
        output_path_str = str(report.relative_to(vault.VAULT))
        set_status(f"[green]✔ Отчет сформирован:[/green] [teal]{output_path_str}[/teal]", border_color=COLORS["green"],
                   title="[bold green]Аудит[/bold green]")
    else:
        set_status(f"Ошибка аудита: {err_str}", border_color=COLORS["red"], title="[bold red]✖ Сбой[/bold red]")

    vault.log_generation({
        "timestamp": datetime.now().isoformat(timespec="seconds"),
        "mode": "audit",
        "prompt_version": prompt_version,
        "model": settings_dict["model"],
        "temperature": settings_dict["temperature"],
        "system_instruction": system_instruction,
        "context_text": context_text,
        "user_text": user_text,
        "media_paths": [],
        "raw_response_text": res,
        "latency_ms": latency_ms,
        "error": err_str,
        "output_type": "audit",
        "output_path": output_path_str
    })


def cmd_setup():
    created = vault.run_setup()
    if created:
        msg = f"[green]✔ Созданы недостающие элементы:[/green]\n[#6c7086]└─ {', '.join(created)}[/#6c7086]"
    else:
        msg = "[green]✔ Все элементы хранилища уже на месте[/green]"
    set_status(msg, border_color=COLORS["green"], title="[bold green]Setup[/bold green]")

    settings_dict = gemini.read_settings()
    if settings_dict["api_key"]:
        gemini.ensure_models_synced(settings_dict)


def cmd_exit() -> bool:
    ui.clear_screen()
    return True


def main():
    if vault.is_vault_ready():
        # 1. Синхронизируем режимы, стили и языки из prompts.yaml в config.md
        vault.sync_vault_config()

        # 2. Синхронизируем список доступных моделей через API
        s = gemini.read_settings()
        discovered_models = None
        if s["api_key"]:
            discovered_models = gemini.refresh_models(s["api_key"])

        # 3. Миграция схемы и санитизация: дописываем новые поля в старый input.md
        migrations = vault.migrate_and_sanitize_input(available_models=discovered_models)
        if any(item.startswith("+ поле") for item in migrations):
            added_fields = [item.replace("+ поле ", "") for item in migrations if item.startswith("+ поле")]
            set_status(
                f"[green]✔ Схема input.md обновлена[/green]\n[#6c7086]└─ Добавлены параметры: {', '.join(added_fields)}[/#6c7086]",
                border_color=COLORS["green"],
                title="[bold green]Миграция схемы[/bold green]"
            )
    else:
        set_status("Хранилище не инициализировано. Запусти /setup", border_color=COLORS["red"], title="[bold red]✖ Внимание[/bold red]")

    while True:
        refresh_dashboard()
        try:
            raw = ui.console.input("[mauve]›[/mauve] ").strip()
        except (KeyboardInterrupt, EOFError):
            if cmd_exit(): break
            continue

        if not raw: continue

        cmd = raw.split()[0]
        if cmd not in ALWAYS_ALLOWED and not vault.is_vault_ready():
            set_status("Сначала выполни команду /setup", border_color=COLORS["red"], title="[bold red]✖ Ошибка[/bold red]")
            continue

        if raw == "/setup":
            cmd_setup()
        elif raw.startswith("/key"):
            cmd_key(raw.split()[1:])
        elif raw == "/run":
            cmd_run()
        elif raw.startswith("/save"):
            cmd_save(raw.split()[1:])
        elif raw == "/status":
            cmd_status()
        elif raw.startswith("/check"):
            cmd_check(raw.split()[1:])
        elif raw in ("/help", "/?"):
            set_status("Справка отображена в основном окне", border_color=COLORS["mauve"], title="Помощь")
        elif raw == "/exit":
            if cmd_exit(): break


if __name__ == "__main__":
    main()