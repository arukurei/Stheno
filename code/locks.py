import uuid
import threading
from pathlib import Path
from contextlib import contextmanager
from typing import Generator

import vault
from errors import ResourceLockedError


_LOCKS_GUARD = threading.Lock()
# Хранит активные блокировки в памяти процесса: vault_id -> {target_key: (lock_type, owner_id)}
_ACTIVE_LOCKS: dict[str, dict[str, tuple[str, str]]] = {}


def resolve_lock_target(ctx: vault.VaultContext, mode: str, current_path: Path | None, mode_settings: dict) -> tuple[str | None, str | None]:
    lock_type = mode_settings.get("lock_type", "file")
    target_folder = mode_settings.get("target_folder", "misc")
    has_file = bool(current_path and current_path.exists())

    # 1. Одиночный процесс (например, Аудит) — блокирует только сам себя
    if lock_type == "singleton": return f"singleton:{mode}", "singleton"

    # 2. Чат: без current лок не берётся, с current лочится конкретный файл
    if lock_type == "chat":
        if not has_file: return None, None
        return f"file:{current_path.relative_to(ctx.vault_path).as_posix()}", "file"

    # 3. Файловый лок (если файл выбран — лочим файл, иначе всю папку)
    if lock_type == "file" and has_file: return f"file:{current_path.relative_to(ctx.vault_path).as_posix()}", "file"

    # 4. Папочный лок (folder или file без выбранного файла)
    return f"folder:{target_folder}", "folder"


def is_lock_conflict(target_key: str, lock_type: str, active_target: str) -> bool:
    """Проверяет конфликт между запрашиваемой и уже активной блокировкой."""
    if target_key == active_target: return True
    if lock_type == "folder":
        folder_name = target_key.split(":", 1)[1]
        return active_target.startswith(f"file:{folder_name}/")
    if lock_type == "file":
        folder_name = target_key.split(":", 1)[1].split("/", 1)[0]
        return active_target == f"folder:{folder_name}"
    return False


def acquire_lock(vault_id: str, target_key: str | None, lock_type: str | None, owner_id: str | None = None) -> str | None:
    """
    Атомарно захватывает блокировку в памяти процесса и возвращает owner_id.
    При конфликте с активной блокировкой выбрасывает ResourceLockedError.
    """
    if not target_key or not lock_type: return None

    resolved_owner = owner_id or uuid.uuid4().hex
    with _LOCKS_GUARD:
        vault_locks = _ACTIVE_LOCKS.setdefault(vault_id, {})
        for active_target, (active_type, _) in vault_locks.items():
            if is_lock_conflict(target_key, lock_type, active_target): raise ResourceLockedError(target_key=active_target, lock_type=active_type)
        vault_locks[target_key] = (lock_type, resolved_owner)
    return resolved_owner


def release_lock(vault_id: str, target_key: str | None, owner_id: str | None) -> None:
    """Снимает блокировку только в том случае, если её owner_id совпадает с владельцем."""
    if not target_key or not owner_id: return

    with _LOCKS_GUARD:
        vault_locks = _ACTIVE_LOCKS.get(vault_id)
        if not vault_locks: return
        entry = vault_locks.get(target_key)
        if entry and entry[1] == owner_id:
            del vault_locks[target_key]
            if not vault_locks: del _ACTIVE_LOCKS[vault_id]


@contextmanager
def acquire_generation_lock(vault_id: str, target_key: str | None, lock_type: str | None, owner_id: str | None = None, preacquired: bool = False) -> Generator[None, None, None]:
    """
    Контекстный менеджер захвата и снятия блокировки по owner_id.
    При preacquired=True использует уже захваченный замок и гарантированно снимает его в finally.
    """
    if not target_key or not lock_type:
        yield
        return

    resolved_owner = owner_id if preacquired else acquire_lock(vault_id, target_key, lock_type, owner_id=owner_id)
    try: yield
    finally: release_lock(vault_id, target_key, resolved_owner)


def get_active_locks(vault_id: str) -> list[dict[str, str]]:
    """Возвращает снимок активных блокировок волта с job_id (для восстановления и отмены после F5)."""
    with _LOCKS_GUARD:
        vault_locks = _ACTIVE_LOCKS.get(vault_id, {})
        return [{"target_key": target_key, "lock_type": lock_type, "job_id": owner_id} for target_key, (lock_type, owner_id) in vault_locks.items()]