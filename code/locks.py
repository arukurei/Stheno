import time
import sqlite3
from pathlib import Path
from contextlib import contextmanager
from typing import Generator

import settings
import vault
from errors import ResourceLockedError


LOCK_TTL_SECONDS = 360.0
DB_PATH = settings.PROJECT_ROOT / "stheno.db"


def get_db_connection() -> sqlite3.Connection:
    """
    Создает подключение к локальной SQLite БД с включенным WAL-режимом
    для безопасного параллельного доступа нескольких процессов одновременно.
    """
    conn = sqlite3.connect(str(DB_PATH), timeout=10.0)
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("""
        CREATE TABLE IF NOT EXISTS generation_locks (
            vault_id TEXT NOT NULL,
            target_key TEXT NOT NULL,
            lock_type TEXT NOT NULL,
            locked_at REAL NOT NULL,
            PRIMARY KEY (vault_id, target_key)
        );
    """)
    conn.commit()
    return conn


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
    if lock_type == "file" and has_file:
        return f"file:{current_path.relative_to(ctx.vault_path).as_posix()}", "file"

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


@contextmanager
def acquire_generation_lock(vault_id: str, target_key: str | None, lock_type: str | None) -> Generator[None, None, None]:
    """
    Контекстный менеджер атомарного захвата и автоматического снятия блокировки.
    Если ресурс занят живым процессом (< LOCK_TTL_SECONDS / 360 сек) — выбрасывает ResourceLockedError.
    Если лок протух (>= LOCK_TTL_SECONDS / 360 сек) — автоматически перехватывает его.
    """
    if not target_key or not lock_type: yield; return

    now = time.time()
    acquired = False
    conn = get_db_connection()

    try:
        with conn:
            # 1. Очистка протухших блокировок для данного vault
            conn.execute("DELETE FROM generation_locks WHERE vault_id = ? AND (? - locked_at) >= ?",(vault_id, now, LOCK_TTL_SECONDS))

            # 2. Проверка конфликтов блокировок
            cursor = conn.execute("SELECT target_key, lock_type FROM generation_locks WHERE vault_id = ?", (vault_id,))
            for active_target, active_type in cursor.fetchall():
                if is_lock_conflict(target_key, lock_type, active_target): raise ResourceLockedError(target_key=active_target, lock_type=active_type)

            # 3. Установка новой блокировки
            conn.execute(
                """
                INSERT INTO generation_locks (vault_id, target_key, lock_type, locked_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(vault_id, target_key) DO UPDATE SET
                    locked_at = excluded.locked_at,
                    lock_type = excluded.lock_type
                """,
                (vault_id, target_key, lock_type, now))
            acquired = True
    finally:
        conn.close()

    try:
        yield
    finally:  # Снимаем замок, только если именно этот вызов его установил
        if acquired:
            cleanup_conn = get_db_connection()
            try:
                with cleanup_conn: cleanup_conn.execute("DELETE FROM generation_locks WHERE vault_id = ? AND target_key = ?", (vault_id, target_key))
            except Exception:
                pass
            finally:
                cleanup_conn.close()


def get_active_locks(vault_id: str) -> list[dict[str, str | float]]:
    """
    Очищает блокировки и возвращает список активных локов для указанного волта.
    Используется веб-API для восстановления индикации блокировок (в т.ч. после F5).
    """
    now = time.time()
    conn = get_db_connection()
    try:
        with conn:
            conn.execute("DELETE FROM generation_locks WHERE vault_id = ? AND (? - locked_at) >= ?",(vault_id, now, LOCK_TTL_SECONDS))
            cursor = conn.execute("SELECT target_key, lock_type, locked_at FROM generation_locks WHERE vault_id = ?",(vault_id,))
            rows = cursor.fetchall()

        return [{"target_key": row[0], "lock_type": row[1], "locked_at": row[2]} for row in rows]
    finally:
        conn.close()