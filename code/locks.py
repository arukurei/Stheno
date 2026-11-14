"""
Модуль распределенных блокировок (Concurrency & Locking Engine).
Обеспечивает межпроцессную и многопоточную безопасность генераций через SQLite.
Предотвращает гонки данных (race conditions) при параллельной работе нескольких
терминалов или одновременных вызовов в вебе.
"""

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


def resolve_lock_target(
    ctx: vault.VaultContext,
    mode: str,
    current_path: Path | None,
    mode_settings: dict
) -> tuple[str | None, str | None]:
    lock_type = mode_settings.get("lock_type", "file")
    new_if_empty = mode_settings.get("new_if_empty", False)
    target_folder = mode_settings.get("target_folder", "misc")

    # 1. Одиночный процесс (например, Аудит) - блокирует только сам себя
    if lock_type == "singleton": return f"singleton:{mode}", "singleton"

    # 2. Чат: без current лок не берется, с current лочится конкретный файл
    if lock_type == "chat":
        if not current_path or not current_path.exists(): return None, None
        rel_path = str(current_path.relative_to(ctx.vault_path))
        return f"file:{rel_path}", "file"

    # 3. Блокировка конкретной папки (Lore не блокирует Chapters)
    if lock_type == "folder": return f"folder:{target_folder}", "folder"

    # 4. Файловый лок
    if lock_type == "file":
        if new_if_empty and (not current_path or not current_path.exists()): return f"folder:{target_folder}", "folder"
        if current_path and current_path.exists():
            rel_path = str(current_path.relative_to(ctx.vault_path))
            return f"file:{rel_path}", "file"
    return f"folder:{target_folder}", "folder"


@contextmanager
def acquire_generation_lock(
    vault_id: str,
    target_key: str | None,
    lock_type: str | None
) -> Generator[None, None, None]:
    """
    Контекстный менеджер атомарного захвата и автоматического снятия блокировки.
    Если ресурс занят живым процессом (< LOCK_TTL_SECONDS / 360 сек) — выбрасывает ResourceLockedError.
    Если лок протух (>= LOCK_TTL_SECONDS / 360 сек) — автоматически перехватывает его.
    """
    # Если режим не требует блокировки (например, параллельный старт нового чата)
    if not target_key or not lock_type: yield; return

    now = time.time()
    conn = get_db_connection()

    try:
        with conn:
            # 1. Очистка протухших блокировок для данного vault
            conn.execute(
                "DELETE FROM generation_locks WHERE vault_id = ? AND (? - locked_at) >= ?",
                (vault_id, now, LOCK_TTL_SECONDS)
            )

            # 2. Проверка конфликтов блокировок
            cursor = conn.execute(
                "SELECT target_key, lock_type, locked_at FROM generation_locks WHERE vault_id = ?",
                (vault_id,)
            )
            active_locks = cursor.fetchall()

            for active_target, active_type, locked_at in active_locks:
                has_conflict = False

                # Точное совпадение ключей (файл с файлом, папка с папкой, синглтон с синглтоном)
                if target_key == active_target: has_conflict = True
                # Если пытаемся залочить папку, а внутри неё генерируется файл
                elif lock_type == "folder" and active_target.startswith(f"file:{target_key.split(':', 1)[1]}"): has_conflict = True
                # Если пытаемся залочить файл, а его папка целиком заблокирована
                elif lock_type == "file" and active_target == f"folder:{target_key.split(':')[1].split('/')[0]}": has_conflict = True

                if has_conflict: raise ResourceLockedError(target_key=active_target, lock_type=active_type)

            # 3. Установка новой блокировки
            conn.execute(
                """
                INSERT INTO generation_locks (vault_id, target_key, lock_type, locked_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(vault_id, target_key) DO UPDATE SET
                    locked_at = excluded.locked_at,
                    lock_type = excluded.lock_type
                """,
                (vault_id, target_key, lock_type, now)
            )
        yield

    finally:  # Гарантированное снятие блокировки при любом исходе генерации
        try:
            with conn:
                conn.execute("DELETE FROM generation_locks WHERE vault_id = ? AND target_key = ?",(vault_id, target_key))
        except Exception:
            pass
        finally:
            conn.close()

def get_active_locks(vault_id: str) -> list[dict[str, str | float]]:
    """
    Очищает протухшие блокировки и возвращает список активных локов для указанного волта.
    Используется веб-API для восстановления индикации блокировок (в т.ч. после F5).
    """
    now = time.time()
    conn = get_db_connection()
    try:
        with conn:
            conn.execute(
                "DELETE FROM generation_locks WHERE vault_id = ? AND (? - locked_at) >= ?",
                (vault_id, now, LOCK_TTL_SECONDS))
            cursor = conn.execute(
                "SELECT target_key, lock_type, locked_at FROM generation_locks WHERE vault_id = ?",
                (vault_id,))
            rows = cursor.fetchall()

        return [{"target_key": row[0], "lock_type": row[1], "locked_at": row[2]} for row in rows]
    finally:
        conn.close()