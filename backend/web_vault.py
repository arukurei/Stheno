import os
import re
import json
import base64
import binascii
import shutil
from pathlib import Path

import settings
import prompts
import vault
from errors import StorageLimitExceededError, ValidationError, NameCollisionError, ItemNotFoundError


def sanitize_vault_name(raw_name: str, fallback: str = "Vault_1") -> str:
    raw = str(raw_name or fallback).strip().strip("\"'")
    return re.sub(r'[\\/*?:"<>|]', "_", raw).strip(". ") or fallback


def get_user_vaults_root(user_id: int | None = None) -> Path:
    base = settings.WEB_VAULTS_DIR.resolve()
    if user_id is None: return base
    user_dir = (base / f"u_{int(user_id)}").resolve()
    user_dir.mkdir(parents=True, exist_ok=True)
    return user_dir


def resolve_web_vault(vault_name: str, user_id: int | None = None, create: bool = False) -> vault.VaultContext:
    """
    Возвращает VaultContext внутри папки пользователя web_vaults/u_<user_id>/.
    Защищает от path traversal, отклоняет пустые после санитизации имена,
    при create=True создаёт структуру волта, а при create=False требует существования папки.
    """
    base_dir = get_user_vaults_root(user_id)
    safe_name = sanitize_vault_name(vault_name, fallback="")
    if not safe_name: raise ValidationError("Имя волта не может быть пустым.", code=1007)
    target_path = vault.resolve_inside_dir(base_dir, safe_name)

    ctx = vault.VaultContext(target_path)
    if create:
        if not vault.is_vault_ready(ctx): vault.run_setup(ctx)
    elif not ctx.vault_path.is_dir():
        raise ItemNotFoundError(safe_name)
    return ctx


def get_user_used_bytes(user_id: int) -> int:
    """Суммирует вес файлов по всем волтам пользователя."""
    user_root = get_user_vaults_root(user_id)
    total = 0
    for entry in user_root.iterdir():
        if entry.is_dir() and not entry.name.startswith("."): total += get_vault_size_bytes(vault.VaultContext(entry))
    return total


def _scan_vault_stats(vault_dir: Path) -> tuple[int, int, float | None]:
    """Итеративно обходит волт через os.scandir без переходов по симлинкам и без сканирования logs/."""
    files_count = 0
    size_bytes = 0
    last_mtime: float | None = None
    stack: list[tuple[str, bool, int]] = [(str(vault_dir), False, 0)]

    while stack:
        cur_dir, in_hidden, depth = stack.pop()
        try:
            with os.scandir(cur_dir) as it:
                for de in it:
                    # Симлинки игнорируем полностью, чтобы не выйти за пределы волта и не делать лишних resolve()
                    if de.is_symlink(): continue
                    if depth == 0 and de.name == vault.SYSTEM_LOGS_FOLDER: continue
                    child_hidden = in_hidden or de.name.startswith(".")
                    if de.is_dir(follow_symlinks=False): stack.append((de.path, child_hidden, depth + 1))
                    elif de.is_file(follow_symlinks=False):
                        st = de.stat(follow_symlinks=False)
                        size_bytes += st.st_size
                        if not child_hidden:
                            files_count += 1
                            if last_mtime is None or st.st_mtime > last_mtime: last_mtime = st.st_mtime
        except OSError: continue
    return files_count, size_bytes, last_mtime


def list_user_vaults(user_id: int) -> list[dict]:
    """Возвращает список волтов пользователя с количеством видимых файлов, общим размером и датой."""
    user_root = get_user_vaults_root(user_id)
    vaults_info = []
    for entry in sorted(user_root.iterdir(), key=lambda p: p.name.lower()):
        if not entry.is_dir() or entry.name.startswith(".") or entry.is_symlink(): continue
        files_count, size_bytes, last_mtime = _scan_vault_stats(entry)
        vaults_info.append({
            "name": entry.name,
            "files": files_count,
            "sizeBytes": size_bytes,
            "sizeMB": round(size_bytes / (1024 * 1024), 2),
            "modified": int(entry.stat().st_mtime if last_mtime is None else last_mtime),
            })
    return vaults_info


def import_user_vault(user_id: int, vault_name: str, files: list[dict]) -> tuple[str, list[dict]]:
    """Импортирует локальную папку как новый волт пользователя, сохраняя структуру как есть."""
    safe_name = sanitize_vault_name(vault_name, fallback="Imported_Vault")
    user_root = get_user_vaults_root(user_id)
    target_path = vault.resolve_inside_dir(user_root, safe_name)
    if target_path.exists(): raise NameCollisionError(safe_name, safe_name)

    used_bytes = get_user_used_bytes(user_id)
    limit_bytes = settings.WEB_STORAGE_LIMIT_MB * 1024 * 1024
    decoded_files: list[tuple[Path, bytes]] = []
    total_import_bytes = 0
    ctx = vault.VaultContext(target_path)

    for item in files:
        raw_rel = str(item.get("path") or "").replace("\\", "/").strip().lstrip("/")
        if not raw_rel: continue
        dest = ctx.resolve_subpath(raw_rel)
        if dest.relative_to(ctx.vault_path).parts[0] == vault.SYSTEM_LOGS_FOLDER: continue

        try:
            raw_bytes = base64.b64decode(item.get("content_b64") or "", validate=True)
        except (ValueError, binascii.Error) as exc:
            raise ValidationError("Некорректная строка Base64 при импорте файла.", code=1013) from exc
        total_import_bytes += len(raw_bytes)
        if used_bytes + total_import_bytes > limit_bytes: raise StorageLimitExceededError(used_bytes, limit_bytes)
        decoded_files.append((dest, raw_bytes))

    try:
        for dest, raw_bytes in decoded_files:
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(raw_bytes)

        vault.run_setup(ctx)
        for mode_cfg in prompts.get_root_modes().values():
            if mode_cfg.get("structure") == "sequence" and mode_cfg.get("target_folder"): vault.sync_sequence_section(ctx, ctx.vault_path / mode_cfg["target_folder"])
    except Exception:
        if target_path.exists(): shutil.rmtree(target_path, ignore_errors=True)
        raise

    return safe_name, list_user_vaults(user_id)


def get_vault_size_bytes(ctx: vault.VaultContext) -> int:
    """Подсчитывает вес всех файлов волта в байтах (включая скрытые файлы/папки), кроме logs/."""
    if not ctx.vault_path.is_dir(): return 0
    _, size_bytes, _ = _scan_vault_stats(ctx.vault_path)
    return size_bytes


def build_quota_payload(ctx: vault.VaultContext | None = None, user_id: int | None = None, used_bytes: int | None = None) -> dict:
    """Формирует единый словарь квоты диска (usedMB / totalMB) для ответов API."""
    if used_bytes is None:
        if user_id is not None: used_bytes = get_user_used_bytes(user_id)
        elif ctx is not None:   used_bytes = get_vault_size_bytes(ctx)
        else:                   used_bytes = 0
    return {"usedMB": round(used_bytes / (1024 * 1024), 2), "totalMB": settings.WEB_STORAGE_LIMIT_MB}


def ensure_storage_quota(ctx: vault.VaultContext, user_id: int | None = None, extra_bytes: int = 0) -> int:
    """Проверяет квоту аккаунта (по всем волтам пользователя, если передан user_id) и возвращает текущий объём в байтах."""
    limit_bytes = settings.WEB_STORAGE_LIMIT_MB * 1024 * 1024
    current_bytes = get_user_used_bytes(user_id) if user_id is not None else get_vault_size_bytes(ctx)
    if current_bytes + max(0, extra_bytes) > limit_bytes: raise StorageLimitExceededError(current_bytes, limit_bytes)
    return current_bytes


def parse_chat_messages(raw_text: str) -> list[dict]:
    """Читает нативный массив сообщений [{role, text}] из файла чата."""
    raw = (raw_text or "").strip()
    if not raw: return []
    try:
        data = json.loads(raw)
        if not isinstance(data, list): return []
        return [
            {"id": idx, "role": m["role"], "text": m.get("text", "")}
            for idx, m in enumerate(data, start=1)
            if isinstance(m, dict) and m.get("role") in ("user", "model")
            ]
    except json.JSONDecodeError: return []


def _scan_dir_nodes(ctx: vault.VaultContext, folder: Path) -> list[dict]:
    """Рекурсивно строит список узлов папок и .md файлов для дерева фронтенда."""
    if not folder.exists(): return []

    nodes = []
    for entry in sorted(folder.iterdir(), key=lambda p: (p.is_file(), vault.natural_key(p, folder))):
        if entry.name.startswith("."): continue

        rel_id = entry.relative_to(ctx.vault_path).as_posix()
        if entry.is_dir():
            nodes.append({
                "id": rel_id,
                "type": "folder",
                "name": entry.name,
                "isOpen": True,
                "children": _scan_dir_nodes(ctx, entry)
                })
        elif vault.is_markdown_file(entry):
            meta, body = vault.read_frontmatter(entry)
            nodes.append({
                "id": rel_id,
                "type": "file",
                "name": entry.stem,
                "isCanon": vault.is_canon(meta),
                "content": body
            })
    return nodes


def _scan_sequence_nodes(ctx: vault.VaultContext, base_dir: Path) -> list[dict]:
    """Строит узлы глав-папок sequence по индексам и биркам из sequence.json (игнорируя нечисловые и вложенные папки)."""
    if not base_dir.exists(): return []
    labels = vault.read_sequence_config(base_dir)

    chapter_dirs: list[tuple[int, Path]] = []
    for entry in base_dir.iterdir():
        if not entry.is_dir() or entry.name.startswith("."): continue
        num = vault.parse_sequence_dir_name(entry.name)
        if num is not None: chapter_dirs.append((num, entry))
    chapter_dirs.sort(key=lambda pair: (pair[0], pair[1].name))

    nodes: list[dict] = []
    for num, ch_dir in chapter_dirs:
        rel_id = ch_dir.relative_to(ctx.vault_path).as_posix()
        label = labels.get(num, "")
        children: list[dict] = []
        direct_md = [p for p in ch_dir.iterdir() if vault.is_markdown_file(p)]
        for p in sorted(direct_md, key=lambda p: vault.natural_key(p, ch_dir)):
            meta, body = vault.read_frontmatter(p)
            children.append({
                "id": p.relative_to(ctx.vault_path).as_posix(),
                "type": "file",
                "name": p.stem,
                "isCanon": vault.is_canon(meta),
                "content": body,
                })

        nodes.append({
            "id": rel_id,
            "type": "folder",
            "name": label or str(num),
            "index": num,
            "label": label,
            "isOpen": True,
            "children": children,
            })
    return nodes


def build_vault_tree(ctx: vault.VaultContext) -> dict[str, list[dict]]:
    """Формирует словарь treeData по всем корневым режимам из prompts.yaml."""
    tree: dict[str, list[dict]] = {}

    for mode_cfg in prompts.get_root_modes().values():
        target_folder = mode_cfg.get("target_folder")
        if not target_folder or target_folder in tree: continue

        structure = mode_cfg.get("structure", "sequence")
        base_dir = ctx.vault_path / target_folder
        base_dir.mkdir(parents=True, exist_ok=True)

        if structure == "chat":
            chats = []
            chat_files = [p for p in base_dir.iterdir() if vault.is_markdown_file(p)]
            for p in sorted(chat_files, key=lambda p: p.stat().st_mtime, reverse=True):
                chats.append({
                    "id": p.relative_to(ctx.vault_path).as_posix(),
                    "type": "chat",
                    "title": p.stem,
                    "messages": parse_chat_messages(p.read_text(encoding="utf-8"))
                    })
            tree[target_folder] = chats
        elif structure == "wiki":
            tree[target_folder] = _scan_dir_nodes(ctx, base_dir)
        else:
            tree[target_folder] = [{
                "id": f"{target_folder}-root",
                "type": "folder",
                "name": target_folder.capitalize(),
                "isOpen": True,
                "children": _scan_sequence_nodes(ctx, base_dir)
                }]
    return tree


def resolve_editable_item(ctx: vault.VaultContext, rel_path: str) -> Path:
    """Резолвит путь элемента внутри раздела волта, запрещая корневые, скрытые, системные пути и sequence.json."""
    target = ctx.resolve_subpath(rel_path)
    rel_parts = target.relative_to(ctx.vault_path).parts
    if len(rel_parts) < 2 or vault.is_hidden_or_system_parts(rel_parts): raise ValidationError("Доступ к корневому разделу или системным путям запрещён.", code=1014)

    if vault.get_structure_for_path(ctx, target) == "sequence":
        if rel_parts[1] == vault.SEQUENCE_CONFIG_FILE: raise ValidationError("Изменение системного файла sequence.json запрещено.", code=1014)
        if vault.parse_sequence_dir_name(rel_parts[1]) is None: raise ValidationError("Доступ к неиндексированным путям раздела sequence запрещён.", code=1014)
        if len(rel_parts) > 3 or (len(rel_parts) == 3 and target.is_dir()): raise ValidationError("Доступ к вложенным папкам внутри глав запрещён.", code=1014)
    return target


def save_manual_file_content(ctx: vault.VaultContext, rel_path: str, new_body: str, user_id: int | None = None) -> int:
    """Сохраняет отредактированный текст на диск с сохранением frontmatter и возвращает итоговый размер хранилища."""
    target_path = resolve_editable_item(ctx, rel_path)
    if not target_path.exists() or not target_path.is_file(): raise ItemNotFoundError(rel_path)

    existing_text = target_path.read_text(encoding="utf-8").lstrip("\ufeff")
    m = prompts.FRONTMATTER_RE.match(existing_text)
    if m:
        fm_block = existing_text[:m.end(1)] + "---"
        clean_body = new_body.strip("\n")
        final_text = f"{fm_block}\n\n{clean_body}\n" if clean_body else f"{fm_block}\n"
    else:
        final_text = new_body

    # Проверяем квоту только на прирост размера, чтобы пользователь мог сокращать или очищать файл при лимите
    delta_bytes = len(final_text.encode("utf-8")) - target_path.stat().st_size
    used_before: int | None = None
    if delta_bytes > 0: used_before = ensure_storage_quota(ctx, user_id=user_id, extra_bytes=delta_bytes)

    target_path.write_text(final_text, encoding="utf-8")
    if used_before is not None: return used_before + delta_bytes
    return get_user_used_bytes(user_id) if user_id is not None else get_vault_size_bytes(ctx)


def create_manual_file(ctx: vault.VaultContext, parent_id: str, target_folder: str, structure: str) -> Path:
    """Создает пустой черновик вручную (новую главу в sequence или заметку в wiki)."""
    base_dir = ctx.vault_path / target_folder
    base_dir.mkdir(parents=True, exist_ok=True)

    if structure == "sequence" and parent_id == f"{target_folder}-root":
        with vault._get_draft_lock(ctx.vault_path):
            target_dir = vault.create_sequence_chapter_dir(ctx, base_dir)
            return vault.write_in_place_draft(ctx, target_dir, "", mode="manual")
    elif structure == "sequence" and not parent_id:
        target_dir = vault.resolve_next_sequence_dir(base_dir)
    elif not parent_id or parent_id == f"{target_folder}-root":
        target_dir = base_dir
    else:
        target_dir = ctx.resolve_subpath(parent_id)
        if target_dir.is_file(): target_dir = target_dir.parent

    return vault.write_in_place_draft(ctx, target_dir, "", mode="manual")


def move_vault_item(ctx: vault.VaultContext, source_rel: str, target_parent_rel: str = "") -> Path:
    """
    Перемещает файл или папку в другую директорию того же корневого раздела.
    Защищает от path traversal, циклов (папка в саму себя) и коллизий имён.
    """
    source = resolve_editable_item(ctx, source_rel)
    if not source.exists(): raise ItemNotFoundError(source_rel)

    rel_parts = source.relative_to(ctx.vault_path).parts
    root_folder = rel_parts[0]
    section_root = (ctx.vault_path / root_folder).resolve()

    clean_target = str(target_parent_rel or "").strip()
    if not clean_target or clean_target == f"{root_folder}-root":
        dest_dir = section_root
    else:
        dest_candidate = ctx.resolve_subpath(clean_target)
        if not dest_candidate.exists(): raise ItemNotFoundError(clean_target)
        dest_dir = dest_candidate if dest_candidate.is_dir() else dest_candidate.parent
        if vault.is_hidden_or_system_parts(dest_dir.relative_to(ctx.vault_path).parts): raise ValidationError("Перемещение в скрытую или системную папку запрещено.", code=1011)

    if dest_dir != section_root and section_root not in dest_dir.parents: raise ValidationError("Перемещение между разными разделами запрещено.", code=1011)

    if source.is_dir() and (dest_dir == source or source in dest_dir.parents): raise ValidationError("Нельзя переместить папку внутрь самой себя.", code=1011)
    if source.parent == dest_dir: return source

    dest_path = dest_dir / source.name
    if dest_path.exists(): raise NameCollisionError(source.name, dest_path.relative_to(ctx.vault_path).as_posix())

    source.rename(dest_path)
    return dest_path