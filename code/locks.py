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


LOCK_TTL_SECONDS = 90.0 # Время жизни блокировки в секундах. Защита от зависших процессов при аварийном падении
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
    """
    Определяет ключ и тип блокировки согласно универсальной декларативной схеме:
    1. 'chat' (Stheno) без current -> None (параллельные новые чаты разрешены без блокировок).
    2. 'chat' (Stheno) с current -> блокировка конкретного файла диалога.
    3. 'folder' (Lore) -> глобальная блокировка vault'а ('vault_global').
    4. 'file' (New) без current -> эскалация до 'vault_global' (создание новой папки главы).
    5. 'file' (New, Edit, Dialog) с current -> блокировка конкретного файла 'file:<relative_path>'.
    """
    declared_lock_type = mode_settings.get("lock_type", "file")

    # Специфика чатов Stheno
    if declared_lock_type == "chat":
        if not current_path or not current_path.exists(): return None, None
        rel_path = str(current_path.relative_to(ctx.vault_path))
        return f"file:{rel_path}", "file"

    # Специфика Lore (всегда лок на всё хранилище)
    if declared_lock_type == "folder" or mode == "lore": return "vault_global", "folder"

    # Режим New: если current пустой, эскалируем лок до глобального
    if mode == "new" and (not current_path or not current_path.exists()): return "vault_global", "folder"

    # Режимы с конкретным целевым файлом
    if current_path and current_path.exists():
        rel_path = str(current_path.relative_to(ctx.vault_path))
        return f"file:{rel_path}", "file"

    # Резервный дефолт
    return "vault_global", "folder"


@contextmanager
def acquire_generation_lock(
    vault_id: str,
    target_key: str | None,
    lock_type: str | None
) -> Generator[None, None, None]:
    """
    Контекстный менеджер атомарного захвата и автоматического снятия блокировки.
    Если ресурс занят живым процессом (< 90 сек) — выбрасывает ResourceLockedError.
    Если лок протух (>= 90 сек) — автоматически перехватывает его.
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

                # Глобальный лок конфликтует с ЛЮБОЙ активностью в vault'е
                if target_key == "vault_global" or active_target == "vault_global": has_conflict = True
                # Файловые блокировки конфликтуют только при совпадении путей
                elif target_key == active_target: has_conflict = True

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

    finally: # Гарантированное снятие блокировки при любом исходе генерации
        try:
            with conn:
                conn.execute("DELETE FROM generation_locks WHERE vault_id = ? AND target_key = ?", (vault_id, target_key))
        except Exception:
            pass
        finally:
            conn.close()