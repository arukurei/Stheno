import uuid
import threading
from pathlib import Path

import vault
from errors import ResourceLockedError

_LOCKS_GUARD = threading.Lock()
# Хранит активные блокировки в памяти процесса: vault_id -> {target_key: (lock_type, owner_id)}
_ACTIVE_LOCKS: dict[str, dict[str, tuple[str, str]]] = {}


def resolve_lock_target(ctx: vault.VaultContext, mode: str, current_path: Path | None, mode_settings: dict) -> tuple[str | None, str | None]:
    lock_type = mode_settings.get("lock_type", "workspace")
    if lock_type == "chat":
        if not current_path or not current_path.exists(): return None, None
        return f"file:{current_path.relative_to(ctx.vault_path).as_posix()}", "file"
    return "workspace", "workspace"


def acquire_lock(vault_id: str, target_key: str | None, lock_type: str | None, owner_id: str | None = None) -> str | None:
    """
    Атомарно захватывает блокировку в памяти процесса и возвращает owner_id.
    При конфликте с активной блокировкой выбрасывает ResourceLockedError.
    """
    if not target_key or not lock_type: return None

    resolved_owner = owner_id or uuid.uuid4().hex
    with _LOCKS_GUARD:
        vault_locks = _ACTIVE_LOCKS.setdefault(vault_id, {})
        if target_key in vault_locks:
            active_type, _ = vault_locks[target_key]
            raise ResourceLockedError(target_key=target_key, lock_type=active_type)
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


def get_active_locks(vault_id: str) -> list[dict[str, str]]:
    """Возвращает снимок активных блокировок волта с job_id (для восстановления и отмены после F5)."""
    with _LOCKS_GUARD:
        vault_locks = _ACTIVE_LOCKS.get(vault_id, {})
        return [{"target_key": target_key, "lock_type": lock_type, "job_id": owner_id} for target_key, (lock_type, owner_id) in vault_locks.items()]


def ensure_path_not_locked(vault_id: str, rel_path: str, structure: str = "sequence") -> None:
    """Запрещает операции: в chat-разделе проверяет конкретный файл, в остальных — глобальный лок workspace."""
    clean_rel = str(rel_path or "").strip("/")
    with _LOCKS_GUARD:
        vault_locks = _ACTIVE_LOCKS.get(vault_id, {})
        if structure == "chat":
            file_key = f"file:{clean_rel}"
            if file_key in vault_locks: raise ResourceLockedError(target_key=file_key, lock_type=vault_locks[file_key][0])
            prefix = f"file:{clean_rel}/"
            for active_target, (active_type, _) in vault_locks.items():
                if active_target.startswith(prefix): raise ResourceLockedError(target_key=active_target, lock_type=active_type)
        elif "workspace" in vault_locks: raise ResourceLockedError(target_key="workspace", lock_type=vault_locks["workspace"][0])