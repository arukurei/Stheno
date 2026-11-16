import re
from pathlib import Path

import settings
import prompts
import vault
from errors import PathTraversalSecurityError, StorageLimitExceededError, ValidationError, NameCollisionError, ItemNotFoundError


STORAGE_LIMIT_MB = 10
STORAGE_LIMIT_BYTES = STORAGE_LIMIT_MB * 1024 * 1024


def resolve_web_vault(vault_name: str) -> vault.VaultContext:
    """
    Возвращает VaultContext для тестовой веб-песочницы web_vaults/.
    Защищает от path traversal и автоматически инициализирует структуру волта.
    """
    raw = str(vault_name or "Vault_1").strip().strip("\"'")
    safe_name = re.sub(r'[\\/*?:"<>|]', "_", raw).strip(". ") or "Vault_1"
    target_path = (settings.WEB_VAULTS_DIR / safe_name).resolve()

    if settings.WEB_VAULTS_DIR.resolve() not in target_path.parents: raise PathTraversalSecurityError(raw)

    ctx = vault.VaultContext(target_path)
    if not vault.is_vault_ready(ctx): vault.run_setup(ctx)
    return ctx


def resolve_safe_vault_subpath(ctx: vault.VaultContext, rel_path: str) -> Path:
    """Преобразует относительный путь в абсолютный с жесткой проверкой границ хранилища."""
    clean_rel = str(rel_path or "").strip().lstrip("/\\")
    if not clean_rel: raise PathTraversalSecurityError(rel_path)

    candidate = (ctx.vault_path / clean_rel).resolve()
    if not ctx.is_inside_vault(candidate) or candidate == ctx.vault_path: raise PathTraversalSecurityError(clean_rel)
    return candidate


def get_vault_size_bytes(ctx: vault.VaultContext) -> int:
    """Подсчитывает вес файлов пользователя в байтах (не учитывая системные логи logs/ и скрытые файлы)."""
    if not ctx.vault_path.exists(): return 0
    total = 0
    for p in ctx.vault_path.rglob("*"):
        if not p.is_file() or p.name.startswith("."): continue
        if ctx.logs_dir in p.parents: continue
        total += p.stat().st_size
    return total


def ensure_storage_quota(ctx: vault.VaultContext, extra_bytes: int = 0) -> None:
    """Проверяет квоту хранилища и выбрасывает StorageLimitExceededError при превышении."""
    current_bytes = get_vault_size_bytes(ctx)
    if current_bytes + max(0, extra_bytes) > STORAGE_LIMIT_BYTES: raise StorageLimitExceededError(current_bytes, STORAGE_LIMIT_BYTES)


def parse_chat_messages(md_text: str) -> list[dict]:
    """Разбирает Markdown-коллауты > [!YOU] и > [!STHENO] в массив сообщений для React."""
    messages = []
    for idx, match in enumerate(prompts.CALLOUT_RE.finditer(md_text), start=1):
        full_block = match.group(1)
        tag = match.group(2).upper()
        if tag not in ("YOU", "STHENO"): continue

        lines = full_block.splitlines()[1:]  # Отбрасываем заголовок > [!TAG]
        cleaned_lines = [line[2:] if line.startswith("> ") else ("" if line == ">" else line.lstrip(">")) for line in lines]
        text = "\n".join(cleaned_lines).strip()
        messages.append({
            "id": idx,
            "role": "user" if tag == "YOU" else "stheno",
            "text": text
            })
    return messages


def _scan_dir_nodes(ctx: vault.VaultContext, folder: Path) -> list[dict]:
    """Рекурсивно строит список узлов папок и .md файлов для дерева фронтенда."""
    if not folder.exists(): return []

    def _sort_key(p: Path):
        is_file = p.is_file()
        # Числовые папки глав сортируем численно, остальные по алфавиту
        num_val = int(p.stem) if p.is_dir() and p.stem.isdigit() else 10**9
        return (is_file, num_val, p.name.lower())

    nodes = []
    for entry in sorted(folder.iterdir(), key=_sort_key):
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
                "isCanon": bool(meta.get("canon") is True),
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
            chat_files = sorted(base_dir.glob("*.md"), key=lambda p: p.stat().st_mtime, reverse=True)
            for p in chat_files:
                if p.name.startswith("."): continue
                _, body = vault.read_frontmatter(p)
                chats.append({
                    "id": p.relative_to(ctx.vault_path).as_posix(),
                    "type": "chat",
                    "title": p.stem,
                    "messages": parse_chat_messages(body)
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

    is_root = (not parent_id) or (parent_id == f"{target_folder}-root")
    if structure == "sequence" and is_root:
        nums = [int(d.name) for d in base_dir.iterdir() if d.is_dir() and d.name.isdigit()]
        next_num = max(nums, default=0) + 1
        target_dir = base_dir / str(next_num)
        target_dir.mkdir(parents=True, exist_ok=True)
    elif is_root:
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
        dest_dir = dest_candidate if dest_candidate.is_dir() else dest_candidate.parent

    if dest_dir != section_root and section_root not in dest_dir.parents: raise ValidationError("Перемещение между разными разделами запрещено.", code=1011)

    if source.is_dir() and (dest_dir == source or source in dest_dir.parents): raise ValidationError("Нельзя переместить папку внутрь самой себя.", code=1011)
    if source.parent == dest_dir: return source

    dest_path = dest_dir / source.name
    if dest_path.exists(): raise NameCollisionError(source.name, dest_path.relative_to(ctx.vault_path).as_posix())

    source.rename(dest_path)
    return dest_path