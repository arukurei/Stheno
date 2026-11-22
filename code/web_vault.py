import re
import json
import base64
import shutil
from pathlib import Path

import settings
import prompts
import vault
from errors import PathTraversalSecurityError, StorageLimitExceededError, ValidationError, NameCollisionError, ItemNotFoundError


def sanitize_vault_name(raw_name: str, fallback: str = "Vault_1") -> str:
    raw = str(raw_name or fallback).strip().strip("\"'")
    return re.sub(r'[\\/*?:"<>|]', "_", raw).strip(". ") or fallback


def get_user_vaults_root(user_id: int | None = None) -> Path:
    base = settings.WEB_VAULTS_DIR.resolve()
    if user_id is None: return base
    user_dir = (base / f"u_{int(user_id)}").resolve()
    user_dir.mkdir(parents=True, exist_ok=True)
    return user_dir


def resolve_web_vault(vault_name: str, user_id: int | None = None, create: bool = True) -> vault.VaultContext:
    """
    Возвращает VaultContext внутри папки пользователя web_vaults/u_<user_id>/.
    Защищает от path traversal и при create=True автоматически инициализирует волт.
    """
    base_dir = get_user_vaults_root(user_id)
    safe_name = sanitize_vault_name(vault_name)
    target_path = (base_dir / safe_name).resolve()

    if base_dir not in target_path.parents: raise PathTraversalSecurityError(vault_name)

    ctx = vault.VaultContext(target_path)
    if create and not vault.is_vault_ready(ctx, require_cli_files=False): vault.run_setup(ctx, include_cli_files=False)
    return ctx


def get_user_used_bytes(user_id: int) -> int:
    """Суммирует вес файлов по всем волтам пользователя."""
    user_root = get_user_vaults_root(user_id)
    total = 0
    for entry in user_root.iterdir():
        if entry.is_dir() and not entry.name.startswith("."): total += get_vault_size_bytes(vault.VaultContext(entry))
    return total


def list_user_vaults(user_id: int) -> list[dict]:
    """Возвращает список волтов пользователя с количеством видимых файлов, общим размером и датой."""
    user_root = get_user_vaults_root(user_id)
    vaults_info = []
    for entry in sorted(user_root.iterdir(), key=lambda p: p.name.lower()):
        if not entry.is_dir() or entry.name.startswith("."): continue
        vctx = vault.VaultContext(entry)
        visible_files = [p for p in entry.rglob("*") if vault.is_visible_file(vctx, p)]
        size_bytes = get_vault_size_bytes(vctx)
        last_mtime = max((p.stat().st_mtime for p in visible_files), default=entry.stat().st_mtime)
        vaults_info.append({
            "name": entry.name,
            "files": len(visible_files),
            "sizeBytes": size_bytes,
            "sizeMB": round(size_bytes / (1024 * 1024), 2),
            "modified": int(last_mtime),
            })
    return vaults_info


def import_user_vault(user_id: int, vault_name: str, files: list[dict]) -> tuple[str, list[dict]]:
    """Импортирует локальную папку как новый волт пользователя, сохраняя структуру как есть."""
    safe_name = sanitize_vault_name(vault_name, fallback="Imported_Vault")
    user_root = get_user_vaults_root(user_id)
    target_path = (user_root / safe_name).resolve()
    if user_root not in target_path.parents: raise PathTraversalSecurityError(vault_name)
    if target_path.exists(): raise NameCollisionError(safe_name, safe_name)

    decoded_files: list[tuple[str, bytes]] = []
    total_import_bytes = 0
    for item in files:
        raw_rel = str(item.get("path") or "").replace("\\", "/").strip().lstrip("/")
        if not raw_rel: continue
        rel_parts = Path(raw_rel).parts
        if not rel_parts or any(part in ("", ".", "..") for part in rel_parts): raise PathTraversalSecurityError(raw_rel)
        if rel_parts[0] == "logs": continue

        raw_bytes = base64.b64decode(item.get("content_b64") or "")
        total_import_bytes += len(raw_bytes)
        decoded_files.append((raw_rel, raw_bytes))

    used_bytes = get_user_used_bytes(user_id)
    limit_bytes = settings.WEB_STORAGE_LIMIT_MB * 1024 * 1024
    if used_bytes + total_import_bytes > limit_bytes: raise StorageLimitExceededError(used_bytes, limit_bytes)

    ctx = vault.VaultContext(target_path)
    try:
        for rel_str, raw_bytes in decoded_files:
            dest = (target_path / rel_str).resolve()
            if not ctx.is_inside_vault(dest): raise PathTraversalSecurityError(rel_str)
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(raw_bytes)

        vault.run_setup(ctx, include_cli_files=False)
    except Exception:
        if target_path.exists(): shutil.rmtree(target_path, ignore_errors=True)
        raise

    return safe_name, list_user_vaults(user_id)


def resolve_safe_vault_subpath(ctx: vault.VaultContext, rel_path: str) -> Path:
    """Преобразует относительный путь в абсолютный с жесткой проверкой границ хранилища."""
    clean_rel = str(rel_path or "").strip().lstrip("/\\")
    if not clean_rel: raise PathTraversalSecurityError(rel_path)

    candidate = (ctx.vault_path / clean_rel).resolve()
    if not ctx.is_inside_vault(candidate) or candidate == ctx.vault_path: raise PathTraversalSecurityError(clean_rel)
    return candidate


def _is_quota_counted_file(ctx: vault.VaultContext, path: Path) -> bool:
    """Учитывает в квоте все реальные файлы волта (включая скрытые .obsidian и т.п.), кроме системной папки logs/."""
    if not path.is_file() or path.is_symlink() or not ctx.is_inside_vault(path): return False
    rel_parts = path.relative_to(ctx.vault_path).parts
    return bool(rel_parts) and rel_parts[0] != "logs"


def get_vault_size_bytes(ctx: vault.VaultContext) -> int:
    """Подсчитывает вес всех файлов волта в байтах (включая скрытые файлы/папки), кроме logs/."""
    if not ctx.vault_path.exists(): return 0
    return sum(p.stat().st_size for p in ctx.vault_path.rglob("*") if _is_quota_counted_file(ctx, p))


def ensure_storage_quota(ctx: vault.VaultContext, extra_bytes: int = 0) -> None:
    """Проверяет квоту аккаунта (по всем волтам пользователя, если волт внутри u_<id>)."""
    limit_bytes = settings.WEB_STORAGE_LIMIT_MB * 1024 * 1024
    parent = ctx.vault_path.parent
    if parent.name.startswith("u_") and parent.name[2:].isdigit(): current_bytes = get_user_used_bytes(int(parent.name[2:]))
    else: current_bytes = get_vault_size_bytes(ctx)
    if current_bytes + max(0, extra_bytes) > limit_bytes: raise StorageLimitExceededError(current_bytes, limit_bytes)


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
        elif entry.is_file() and entry.suffix.lower() == ".md":
            meta, body = vault.read_frontmatter(entry)
            nodes.append({
                "id": rel_id,
                "type": "file",
                "name": entry.stem,
                "isCanon": vault.is_canon(meta),
                "content": body
                })
    return nodes


def build_vault_tree(ctx: vault.VaultContext) -> dict[str, list[dict]]:
    """Формирует словарь treeData по всем корневым режимам из prompts.yaml."""
    registry = prompts.read_prompts_registry()
    modes = registry.get("modes", {})
    tree: dict[str, list[dict]] = {}

    for mode_cfg in modes.values():
        if not isinstance(mode_cfg, dict) or mode_cfg.get("parent"): continue

        target_folder = mode_cfg.get("target_folder")
        if not target_folder or target_folder in tree: continue

        structure = mode_cfg.get("structure", "sequence")
        base_dir = ctx.vault_path / target_folder
        base_dir.mkdir(parents=True, exist_ok=True)

        if structure == "chat":
            chats = []
            chat_files = [
                p for p in base_dir.iterdir()
                if p.is_file() and p.suffix.lower() == ".md" and not p.name.startswith(".")
                ]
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
                "children": _scan_dir_nodes(ctx, base_dir)
                }]
    return tree


def save_manual_file_content(ctx: vault.VaultContext, rel_path: str, new_body: str) -> None:
    """Сохраняет отредактированный текст из браузера на диск, сохраняя YAML frontmatter."""
    target_path = resolve_safe_vault_subpath(ctx, rel_path)
    if not target_path.exists() or not target_path.is_file(): raise ItemNotFoundError(rel_path)

    # Проверяем квоту только на прирост размера, чтобы пользователь мог сокращать или очищать файл при лимите
    delta_bytes = max(0, len(new_body.encode("utf-8")) - target_path.stat().st_size)
    if delta_bytes > 0: ensure_storage_quota(ctx, extra_bytes=delta_bytes)

    meta, _ = vault.read_frontmatter(target_path)
    if meta and "_yaml_error" not in meta: vault.write_with_frontmatter(target_path, meta, new_body)
    else:                                  target_path.write_text(new_body, encoding="utf-8")


def create_manual_file(ctx: vault.VaultContext, parent_id: str, target_folder: str, structure: str) -> Path:
    """Создает пустой черновик вручную (новую главу в sequence или заметку в wiki)."""
    base_dir = ctx.vault_path / target_folder
    base_dir.mkdir(parents=True, exist_ok=True)

    if structure == "sequence" and parent_id == f"{target_folder}-root":
        nums = [int(d.name) for d in base_dir.iterdir() if d.is_dir() and d.name.isascii() and d.name.isdigit()]
        next_num = max(nums, default=0) + 1
        target_dir = base_dir / str(next_num)
        target_dir.mkdir(parents=True, exist_ok=True)
    elif structure == "sequence" and not parent_id:
        target_dir = vault.resolve_next_sequence_dir(base_dir)
    elif not parent_id or parent_id == f"{target_folder}-root":
        target_dir = base_dir
    else:
        target_dir = resolve_safe_vault_subpath(ctx, parent_id)
        if target_dir.is_file(): target_dir = target_dir.parent

    return vault.write_in_place_draft(ctx, target_dir, "", mode="manual")


def move_vault_item(ctx: vault.VaultContext, source_rel: str, target_parent_rel: str = "") -> Path:
    """
    Перемещает файл или папку в другую директорию того же корневого раздела.
    Защищает от path traversal, циклов (папка в саму себя) и коллизий имён.
    """
    source = resolve_safe_vault_subpath(ctx, source_rel)
    if not source.exists(): raise ItemNotFoundError(source_rel)

    rel_parts = source.relative_to(ctx.vault_path).parts
    if len(rel_parts) < 2: raise ValidationError("Нельзя перемещать корневой раздел хранилища.", code=1011)
    root_folder = rel_parts[0]
    section_root = (ctx.vault_path / root_folder).resolve()

    clean_target = str(target_parent_rel or "").strip()
    if not clean_target or clean_target == f"{root_folder}-root":
        dest_dir = section_root
    else:
        dest_candidate = resolve_safe_vault_subpath(ctx, clean_target)
        if not dest_candidate.exists(): raise ItemNotFoundError(clean_target)
        dest_dir = dest_candidate if dest_candidate.is_dir() else dest_candidate.parent

    if dest_dir != section_root and section_root not in dest_dir.parents: raise ValidationError("Перемещение между разными разделами запрещено.", code=1011)

    if source.is_dir() and (dest_dir == source or source in dest_dir.parents): raise ValidationError("Нельзя переместить папку внутрь самой себя.", code=1011)
    if source.parent == dest_dir: return source

    dest_path = dest_dir / source.name
    if dest_path.exists(): raise NameCollisionError(source.name, dest_path.relative_to(ctx.vault_path).as_posix())

    source.rename(dest_path)
    return dest_path