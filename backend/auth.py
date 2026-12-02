import hmac
import json
import time
import hashlib
import secrets
import sqlite3
import threading
from typing import Iterator
from contextlib import contextmanager

import settings
from errors import ValidationError, NameCollisionError, ItemNotFoundError


DB_PATH = settings.PROJECT_ROOT / "stheno.db"
SESSION_COOKIE_NAME = "stheno_session"
SESSION_TTL_SECONDS = 7 * 24 * 3600  # 7 дней

_DB_INIT_LOCK = threading.Lock()
_DB_INITIALIZED = False


def _ensure_db_initialized() -> None:
    """Однократно включает WAL и создаёт таблицы БД при первом обращении процесса."""
    global _DB_INITIALIZED
    if _DB_INITIALIZED: return
    with _DB_INIT_LOCK:
        if _DB_INITIALIZED: return
        conn = sqlite3.connect(str(DB_PATH), timeout=10.0)
        try:
            conn.execute("PRAGMA journal_mode=WAL;")
            conn.execute("PRAGMA foreign_keys=ON;")
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    password_hash TEXT NOT NULL,
                    created_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    token TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    expires_at REAL NOT NULL
                );
                CREATE TABLE IF NOT EXISTS vault_settings (
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    vault_name TEXT NOT NULL,
                    data_json TEXT NOT NULL,
                    updated_at REAL NOT NULL,
                    PRIMARY KEY (user_id, vault_name)
                );
                """)
            conn.commit()
            _DB_INITIALIZED = True
        finally: conn.close()


@contextmanager
def _db() -> Iterator[sqlite3.Connection]:
    """Открывает соединение с SQLite в транзакции и гарантированно закрывает его."""
    _ensure_db_initialized()
    conn = sqlite3.connect(str(DB_PATH), timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys=ON;")
    try:
        with conn: yield conn
    finally:       conn.close()


def _validate_account_fields(username: str, email: str) -> tuple[str, str]:
    """Нормализует и проверяет имя пользователя и email."""
    clean_user = (username or "").strip()
    clean_email = (email or "").strip().lower()
    if len(clean_user) < 2: raise ValidationError("Имя пользователя слишком короткое (минимум 2 символа).", code=1020)
    if "@" in clean_user: raise ValidationError("Имя пользователя не должно содержать символ '@'.", code=1028)
    if "@" not in clean_email or "." not in clean_email: raise ValidationError("Некорректный email.", code=1021)
    return clean_user, clean_email


def _validate_password(password: str) -> str:
    """Проверяет минимальную длину пароля."""
    if len(password or "") < 4: raise ValidationError("Пароль слишком короткий (минимум 4 символа).", code=1022)
    return password


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 200_000).hex()
    return f"{salt}${dk}"


def verify_password(password: str, stored_hash: str) -> bool:
    try: salt, expected_dk = stored_hash.split("$", 1)
    except ValueError: return False
    actual_dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 200_000).hex()
    return hmac.compare_digest(expected_dk, actual_dk)


def register_user(username: str, email: str, password: str) -> dict:
    clean_user, clean_email = _validate_account_fields(username, email)
    _validate_password(password)
    pw_hash = hash_password(password)
    now = time.time()
    with _db() as conn:
        exists = conn.execute("SELECT username, email FROM users WHERE username = ? OR email = ?", (clean_user, clean_email)).fetchone()
        if exists:
            if exists["username"].lower() == clean_user.lower(): raise NameCollisionError(clean_user, "username")
            raise NameCollisionError(clean_email, "email")

        try:
            cur = conn.execute("INSERT INTO users (username, email, password_hash, created_at) VALUES (?, ?, ?, ?)", (clean_user, clean_email, pw_hash, now))
        except sqlite3.IntegrityError as exc:
            raise NameCollisionError(clean_user, "account") from exc
        return {"id": cur.lastrowid, "username": clean_user, "email": clean_email}


def authenticate_user(identity: str, password: str) -> dict:
    clean_id = (identity or "").strip()
    if not clean_id or not password: raise ValidationError("Введите логин/email и пароль.", code=1023)

    with _db() as conn:
        row = conn.execute("SELECT id, username, email, password_hash FROM users WHERE username = ? OR email = ?", (clean_id, clean_id.lower())).fetchone()
        if not row or not verify_password(password, row["password_hash"]): raise ValidationError("Неверный логин или пароль.", code=1024)
        return {"id": row["id"], "username": row["username"], "email": row["email"]}


def create_session(user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    now = time.time()
    expires_at = now + SESSION_TTL_SECONDS
    with _db() as conn:
        conn.execute("DELETE FROM sessions WHERE expires_at <= ?", (now,))
        conn.execute("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)", (token, user_id, expires_at))
        return token


def get_user_by_session(token: str | None) -> dict | None:
    if not token: return None
    now = time.time()
    with _db() as conn:
        row = conn.execute(
            """
            SELECT u.id, u.username, u.email
            FROM sessions s JOIN users u ON u.id = s.user_id
            WHERE s.token = ? AND s.expires_at > ?
            """, (token, now)).fetchone()
        return {"id": row["id"], "username": row["username"], "email": row["email"]} if row else None


def delete_session(token: str | None) -> None:
    if not token: return
    with _db() as conn: conn.execute("DELETE FROM sessions WHERE token = ?", (token,))


def update_user(user_id: int, username: str = "", email: str = "", new_password: str = "") -> dict:
    clean_user = (username or "").strip()
    clean_email = (email or "").strip().lower()
    with _db() as conn:
        cur_row = conn.execute("SELECT id, username, email, password_hash FROM users WHERE id = ?", (user_id,)).fetchone()
        if not cur_row: raise ItemNotFoundError(f"user:{user_id}")

        next_user, next_email = _validate_account_fields(clean_user or cur_row["username"], clean_email or cur_row["email"])

        dup = conn.execute("SELECT id FROM users WHERE (username = ? OR email = ?) AND id != ?", (next_user, next_email, user_id)).fetchone()
        if dup: raise NameCollisionError(next_user, "account")

        next_hash = cur_row["password_hash"]
        if new_password:
            _validate_password(new_password)
            next_hash = hash_password(new_password)

        try:
            conn.execute("UPDATE users SET username = ?, email = ?, password_hash = ? WHERE id = ?",(next_user, next_email, next_hash, user_id))
        except sqlite3.IntegrityError as exc:
            raise NameCollisionError(next_user, "account") from exc
        return {"id": user_id, "username": next_user, "email": next_email}


def delete_user(user_id: int) -> None:
    with _db() as conn: conn.execute("DELETE FROM users WHERE id = ?", (user_id,))


def get_vault_settings(user_id: int, vault_name: str) -> dict:
    with _db() as conn:
        row = conn.execute("SELECT data_json FROM vault_settings WHERE user_id = ? AND vault_name = ?", (user_id, vault_name)).fetchone()
        if not row: return {}
        try:
            parsed = json.loads(row["data_json"])
            return parsed if isinstance(parsed, dict) else {}
        except json.JSONDecodeError: return {}


def save_vault_settings(user_id: int, vault_name: str, data: dict) -> None:
    payload = json.dumps(data or {}, ensure_ascii=False)
    with _db() as conn:
        conn.execute(
            """
            INSERT INTO vault_settings (user_id, vault_name, data_json, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(user_id, vault_name) DO UPDATE SET
                data_json = excluded.data_json,
                updated_at = excluded.updated_at
            """, (user_id, vault_name, payload, time.time()))


def rename_vault_settings(user_id: int, old_name: str, new_name: str) -> None:
    with _db() as conn: conn.execute("UPDATE vault_settings SET vault_name = ? WHERE user_id = ? AND vault_name = ?", (new_name, user_id, old_name))


def delete_vault_settings(user_id: int, vault_name: str) -> None:
    with _db() as conn: conn.execute("DELETE FROM vault_settings WHERE user_id = ? AND vault_name = ?", (user_id, vault_name))