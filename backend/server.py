import io
import sys
import copy
import time
import uuid
import shutil
import asyncio
import zipfile
import threading
from typing import Any
from pathlib import Path
from urllib.parse import quote

CODE_DIR = Path(__file__).resolve().parent  # Добавляем папку code/ в sys.path, чтобы работали соседние импорты при запуске из корня проекта
if str(CODE_DIR) not in sys.path: sys.path.insert(0, str(CODE_DIR))

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import auth
import settings
import vault
import prompts
import web_vault
import locks
import gemini
import pipeline
import context_engine
from errors import (
    SthenoError,
    ResourceLockedError,
    NameCollisionError,
    ValidationError,
    ItemNotFoundError,
    StorageLimitExceededError,
    NotAuthenticatedError,
    )


SITE_DIR = settings.PROJECT_ROOT / "frontend" / "site"

app = FastAPI(title="Stheno Web API")

# Хранилище статусов веб-задач (JSON) и словарь активных asyncio.Task для отмены
WEB_JOBS_LOCK = threading.Lock()
WEB_JOBS: dict[str, dict] = {}
WEB_TASKS: dict[str, asyncio.Task] = {}


@app.exception_handler(SthenoError)
async def stheno_error_handler(_request: Request, exc: SthenoError):
    """Единый перехват доменных исключений Stheno с отдачей корректного HTTP-статуса."""
    return JSONResponse(status_code=exc.status_code, content=exc.to_dict())


#region blue Models (Pydantic Schemas)
class FileSaveRequest(BaseModel):
    vault: str = "Vault_1"
    id: str
    content: str


class CreateFileRequest(BaseModel):
    vault: str = "Vault_1"
    parent_id: str = ""
    target_folder: str
    structure: str = "sequence"


class CreateFolderRequest(BaseModel):
    vault: str = "Vault_1"
    parent_id: str = ""
    target_folder: str
    name: str


class RenameItemRequest(BaseModel):
    vault: str = "Vault_1"
    id: str
    new_name: str


class MoveItemRequest(BaseModel):
    vault: str = "Vault_1"
    id: str
    target_parent_id: str = ""
    target_index: int | None = None


class ItemActionRequest(BaseModel):
    vault: str = "Vault_1"
    id: str


class ModelsRequest(BaseModel):
    api_key: str = ""


class GenerateRequest(BaseModel):
    vault: str = "Vault_1"
    mode: str = ""
    prompt: str = ""
    current: str | None = None
    api_key: str = ""
    model: str = ""
    agenda: str = ""
    temperature: float = Field(default_factory=prompts.get_default_temperature)
    thinking: str = "default"
    truncate_from: int | None = None
    params: dict[str, Any] = Field(default_factory=dict)


class ContextTokensRequest(BaseModel):
    vault: str = "Vault_1"
    mode: str = ""
    current: str | None = None
    model: str = ""
    agenda: str = ""
    prompt: str = ""
    truncate_from: int | None = None
    pinned_files: list[str] = Field(default_factory=list)
    params: dict[str, Any] = Field(default_factory=dict)


class CancelGenerationRequest(BaseModel):
    vault: str = "Vault_1"
    job_id: str = ""
    lock_key: str = ""


class RegisterRequest(BaseModel):
    username: str
    email: str
    password: str


class LoginRequest(BaseModel):
    identity: str
    password: str


class AccountSettingsRequest(BaseModel):
    username: str = ""
    email: str = ""
    password: str = ""


class DeleteAccountRequest(BaseModel):
    confirm_delete: str


class VaultNameRequest(BaseModel):
    name: str = "New_Vault"


class VaultRenameRequest(BaseModel):
    old_name: str
    new_name: str


class VaultSettingsSaveRequest(BaseModel):
    vault: str = "Vault_1"
    settings: dict[str, Any] = Field(default_factory=dict)


class VaultImportFile(BaseModel):
    path: str
    content_b64: str = ""


class VaultImportRequest(BaseModel):
    name: str = "Imported_Vault"
    files: list[VaultImportFile] = Field(default_factory=list)
#endregion blue


def _require_user(request: Request) -> dict:
    token = request.cookies.get(auth.SESSION_COOKIE_NAME)
    user = auth.get_user_by_session(token)
    if not user: raise NotAuthenticatedError()
    return user


def _set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=auth.SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        max_age=auth.SESSION_TTL_SECONDS,
        path="/",
        )


async def _web_generation_worker(job_id: str, ctx: vault.VaultContext, plan: dict) -> None:
    """Фоновая корутина веб-генерации: фиксирует итог задачи в WEB_JOBS."""
    try:
        result = await pipeline.execute_generation(ctx, plan, lock_owner_id=job_id)
        with WEB_JOBS_LOCK:
            if job_id in WEB_JOBS:
                WEB_JOBS[job_id].update({
                    "status": "success",
                    "output_type": result["output_type"],
                    "output_path": result["output_path"],
                    "draft_id": result["draft_id"],
                    "finished_at": time.monotonic(),
                    })
    except asyncio.CancelledError:
        with WEB_JOBS_LOCK:
            if job_id in WEB_JOBS: WEB_JOBS[job_id].update({"status": "cancelled", "finished_at": time.monotonic()})
    except SthenoError as e:
        err_dict = e.to_dict()
        with WEB_JOBS_LOCK:
            if job_id in WEB_JOBS: WEB_JOBS[job_id].update({"status": "error", "error": err_dict, "finished_at": time.monotonic()})
    except Exception as e:
        with WEB_JOBS_LOCK:
            if job_id in WEB_JOBS:
                WEB_JOBS[job_id].update({
                    "status": "error",
                    "error": {"message": str(e), "status_code": 500},
                    "finished_at": time.monotonic(),
                    })
    finally: WEB_TASKS.pop(job_id, None)


#region green API Endpoints
@app.post("/api/register")
def register_account(req: RegisterRequest, response: Response):
    user = auth.register_user(req.username, req.email, req.password)
    token = auth.create_session(user["id"])
    _set_session_cookie(response, token)
    return {"user": user}


@app.post("/api/login")
def login_account(req: LoginRequest, response: Response):
    user = auth.authenticate_user(req.identity, req.password)
    token = auth.create_session(user["id"])
    _set_session_cookie(response, token)
    return {"user": user}


@app.post("/api/logout")
def logout_account(request: Request, response: Response):
    auth.delete_session(request.cookies.get(auth.SESSION_COOKIE_NAME))
    response.delete_cookie(key=auth.SESSION_COOKIE_NAME, path="/")
    return {"status": "ok"}


@app.get("/api/me")
def get_current_user(request: Request):
    return {"user": _require_user(request)}


@app.post("/api/settings")
def update_account_settings(req: AccountSettingsRequest, request: Request):
    user = _require_user(request)
    updated = auth.update_user(user["id"], req.username, req.email, req.password)
    return {"user": updated}


@app.post("/api/account/delete")
async def delete_account(req: DeleteAccountRequest, request: Request, response: Response):
    user = await asyncio.to_thread(_require_user, request)
    if (req.confirm_delete or "").strip() != "delete": raise ValidationError("Введите 'delete' для подтверждения.", code=1025)

    # Отменяем и дожидаемся всех активных задач пользователя до удаления папки с диска
    while True:
        with WEB_JOBS_LOCK:
            tasks = [
                WEB_TASKS[jid] for jid, info in WEB_JOBS.items()
                if info.get("user_id") == user["id"] and jid in WEB_TASKS and not WEB_TASKS[jid].done()
            ]
        if not tasks: break
        for t in tasks: t.cancel()
        await asyncio.wait(tasks)

    def _cleanup():
        user_root = web_vault.get_user_vaults_root(user["id"])
        if user_root.exists(): shutil.rmtree(user_root)
        auth.delete_user(user["id"])

    await asyncio.to_thread(_cleanup)
    with WEB_JOBS_LOCK:
        for jid in [k for k, v in WEB_JOBS.items() if v.get("user_id") == user["id"]]: del WEB_JOBS[jid]
    response.delete_cookie(key=auth.SESSION_COOKIE_NAME, path="/")
    return {"status": "ok"}


@app.get("/api/vaults")
def list_vaults(request: Request):
    user = _require_user(request)
    vaults = web_vault.list_user_vaults(user["id"])
    used_bytes = sum(v["sizeBytes"] for v in vaults)
    return {
        "user": user,
        "vaults": vaults,
        "diskQuota": web_vault.build_quota_payload(used_bytes=used_bytes),
        }


@app.post("/api/vaults")
def create_user_vault(req: VaultNameRequest, request: Request):
    user = _require_user(request)
    safe_name = web_vault.sanitize_vault_name(req.name, fallback="")
    if not safe_name: raise ValidationError("Имя волта не может быть пустым.", code=1007)
    user_root = web_vault.get_user_vaults_root(user["id"])
    if (user_root / safe_name).exists(): raise NameCollisionError(safe_name, safe_name)
    web_vault.resolve_web_vault(safe_name, user_id=user["id"], create=True)
    return {"name": safe_name, "vaults": web_vault.list_user_vaults(user["id"])}


@app.post("/api/vaults/import")
async def import_user_vault(request: Request):
    user = await asyncio.to_thread(_require_user, request)
    limit_bytes = settings.WEB_STORAGE_LIMIT_MB * 1024 * 1024
    # Запас +-50% на оверхед Base64 (+33%) и JSON-метаданные путей
    max_body_bytes = int(limit_bytes * 1.5) + 1024 * 1024

    cl_raw = request.headers.get("content-length")
    if cl_raw is not None:
        try: content_len = int(cl_raw)
        except ValueError as exc: raise ValidationError("Некорректный заголовок Content-Length.", code=1013) from exc
        if content_len < 0: raise ValidationError("Некорректный заголовок Content-Length.", code=1013)
        if content_len > max_body_bytes: raise StorageLimitExceededError(content_len, limit_bytes)

    chunks: list[bytes] = []
    total_read = 0
    async for chunk in request.stream():
        total_read += len(chunk)
        if total_read > max_body_bytes: raise StorageLimitExceededError(total_read, limit_bytes)
        chunks.append(chunk)

    try: req = VaultImportRequest.model_validate_json(b"".join(chunks))
    except Exception as exc: raise ValidationError("Некорректный формат данных импорта.", code=1013) from exc

    def _run():
        safe_name, vaults = web_vault.import_user_vault(user["id"], req.name, [{"path": f.path, "content_b64": f.content_b64} for f in req.files])
        used_bytes = sum(v["sizeBytes"] for v in vaults)
        return {
            "name": safe_name,
            "vaults": vaults,
            "diskQuota": web_vault.build_quota_payload(used_bytes=used_bytes),
            }

    return await asyncio.to_thread(_run)


@app.patch("/api/vaults/rename")
def rename_user_vault(req: VaultRenameRequest, request: Request):
    user = _require_user(request)
    old_ctx = web_vault.resolve_web_vault(req.old_name, user_id=user["id"], create=False)
    if locks.get_active_locks(str(old_ctx.vault_path)): raise ResourceLockedError(target_key=old_ctx.vault_path.name, lock_type="vault")

    new_name = web_vault.sanitize_vault_name(req.new_name, fallback="")
    if not new_name: raise ValidationError("Имя волта не может быть пустым.", code=1007)
    dest = old_ctx.vault_path.parent / new_name
    if dest.exists(): raise NameCollisionError(new_name, new_name)

    old_ctx.vault_path.rename(dest)
    auth.rename_vault_settings(user["id"], old_ctx.vault_path.name, new_name)
    return {"name": new_name, "vaults": web_vault.list_user_vaults(user["id"])}


@app.delete("/api/vaults")
def delete_user_vault(req: VaultNameRequest, request: Request):
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(req.name, user_id=user["id"], create=False)
    if locks.get_active_locks(str(ctx.vault_path)): raise ResourceLockedError(target_key=ctx.vault_path.name, lock_type="vault")

    shutil.rmtree(ctx.vault_path)
    auth.delete_vault_settings(user["id"], ctx.vault_path.name)
    return {"vaults": web_vault.list_user_vaults(user["id"])}


@app.get("/api/vaults/export")
def export_user_vault(request: Request, vault_name: str = "Vault_1"):
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(vault_name, user_id=user["id"], create=False)

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for p in ctx.vault_path.rglob("*"):
            if vault.is_visible_file(ctx, p): zf.write(p, arcname=p.relative_to(ctx.vault_path).as_posix())
    buf.seek(0)
    utf8_name = quote(f"{ctx.vault_path.name}.zip", safe="")
    return Response(
        content=buf.getvalue(),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="vault.zip"; filename*=UTF-8\'\'{utf8_name}'},
        )


@app.put("/api/vault/settings")
def save_user_vault_settings(req: VaultSettingsSaveRequest, request: Request):
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(req.vault, user_id=user["id"], create=False)
    auth.save_vault_settings(user["id"], ctx.vault_path.name, req.settings)
    return {"status": "ok"}


@app.get("/api/config")
def get_config():
    """Отдает prompts.yaml с опциями параметров и базовым списком моделей (без чтения .env)."""
    registry = copy.deepcopy(prompts.read_prompts_registry())

    for param_key, cfg in registry.get("params", {}).items():
        if isinstance(cfg, dict): cfg["options"] = prompts.get_available_options(param_key)

    registry["models"] = prompts.get_base_models()
    registry["default_model"] = prompts.get_default_model()
    registry["default_temperature"] = prompts.get_default_temperature()
    registry["thinking_levels"] = prompts.get_thinking_levels()
    return registry


@app.post("/api/models")
def fetch_user_models(req: ModelsRequest, request: Request):
    """Проверяет переданный BYOK-ключ авторизованного пользователя и возвращает доступные текстовые модели."""
    _require_user(request)
    models, resolved_default, thinking_models = gemini.fetch_models(req.api_key)
    return {"models": models, "default_model": resolved_default, "thinking_models": thinking_models}


@app.get("/api/vault/tree")
def get_vault_tree(request: Request, vault_name: str = "Vault_1"):
    """Сканирует существующую песочницу волта и возвращает дерево файлов + квоту диска."""
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(vault_name, user_id=user["id"], create=False)
    return {
        "user": user,
        "vault": ctx.vault_path.name,
        "treeData": web_vault.build_vault_tree(ctx),
        "vaultSettings": auth.get_vault_settings(user["id"], ctx.vault_path.name),
        "diskQuota": web_vault.build_quota_payload(ctx, user["id"]),
        }


def _ensure_unlocked(ctx: vault.VaultContext, target_path: Path) -> None:
    """Проверяет отсутствие активного лока для пути с учётом структуры его раздела (chat или workspace)."""
    locks.ensure_path_not_locked(
        str(ctx.vault_path),
        target_path.relative_to(ctx.vault_path).as_posix(),
        vault.get_structure_for_path(ctx, target_path),
        )


@app.post("/api/vault/context-tokens")
def get_context_tokens(req: ContextTokensRequest, request: Request):
    """Вычисляет оценку токенов контекста для текущего режима, файла и параметров."""
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(req.vault, user_id=user["id"], create=False)
    meta = {
        "mode": req.mode,
        "current": req.current or "",
        "model": req.model,
        "agenda": req.agenda,
        "truncate_from": req.truncate_from,
        "pinned_files": req.pinned_files,
        **req.params,
        }
    return context_engine.calculate_context_tokens(ctx, meta, req.prompt)


@app.put("/api/vault/file")
def save_file_content(req: FileSaveRequest, request: Request):
    """Сохраняет ручные изменения текста документа из редактора на диск."""
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(req.vault, user_id=user["id"], create=False)
    target = web_vault.resolve_editable_item(ctx, req.id)
    _ensure_unlocked(ctx, target)
    used_bytes = web_vault.save_manual_file_content(ctx, req.id, req.content, user_id=user["id"])
    context_engine.invalidate_vault_cache(ctx.vault_path)
    return {"status": "ok", "diskQuota": web_vault.build_quota_payload(used_bytes=used_bytes)}


@app.post("/api/vault/file")
def create_file(req: CreateFileRequest, request: Request):
    """Создает новый пустой файл в песочнице волта."""
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(req.vault, user_id=user["id"], create=False)
    tf_path = ctx.resolve_subpath(req.target_folder)
    if vault.is_hidden_or_system_parts(tf_path.relative_to(ctx.vault_path).parts): raise ValidationError("Доступ к системным или скрытым путям запрещён.", code=1014)
    if req.parent_id and req.parent_id != f"{req.target_folder}-root":
        parent_path = ctx.resolve_subpath(req.parent_id)
        if vault.is_hidden_or_system_parts(parent_path.relative_to(ctx.vault_path).parts): raise ValidationError("Доступ к системным или скрытым путям запрещён.", code=1014)
    _ensure_unlocked(ctx, tf_path)
    used_before = web_vault.ensure_storage_quota(ctx, user_id=user["id"])
    created = web_vault.create_manual_file(ctx, req.parent_id, req.target_folder, req.structure)
    context_engine.invalidate_vault_cache(ctx.vault_path)
    added_bytes = created.stat().st_size if created.exists() else 0
    return {
        "id": created.relative_to(ctx.vault_path).as_posix(),
        "treeData": web_vault.build_vault_tree(ctx),
        "diskQuota": web_vault.build_quota_payload(used_bytes=used_before + added_bytes),
        }


@app.post("/api/vault/folder")
def create_folder(req: CreateFolderRequest, request: Request):
    """Создает новую подпапку в разделе (запрещено для sequence)."""
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(req.vault, user_id=user["id"], create=False)
    safe_name = vault.sanitize_item_name(req.name)
    if not safe_name: raise ValidationError("Имя папки не может быть пустым.", code=1007)

    is_root = (not req.parent_id) or (req.parent_id == f"{req.target_folder}-root")
    base_dir = ctx.resolve_subpath(req.target_folder if is_root else req.parent_id)
    if base_dir.is_file(): base_dir = base_dir.parent
    if vault.is_hidden_or_system_parts(base_dir.relative_to(ctx.vault_path).parts): raise ValidationError("Доступ к системным или скрытым путям запрещён.", code=1014)
    if vault.get_structure_for_path(ctx, base_dir) == "sequence": raise ValidationError("Создание произвольных папок в разделе sequence запрещено.", code=1014)

    _ensure_unlocked(ctx, base_dir)
    new_dir = vault.resolve_inside_dir(base_dir, safe_name)
    if new_dir.exists(): raise NameCollisionError(safe_name, new_dir.relative_to(ctx.vault_path).as_posix())

    new_dir.mkdir(parents=True, exist_ok=True)
    return {"id": new_dir.relative_to(ctx.vault_path).as_posix(), "treeData": web_vault.build_vault_tree(ctx)}


@app.patch("/api/vault/rename")
def rename_item(req: RenameItemRequest, request: Request):
    """Переименовывает файл, папку или бирку главы sequence с защитой от перезаписи и path traversal."""
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(req.vault, user_id=user["id"], create=False)
    target = web_vault.resolve_editable_item(ctx, req.id)
    if not target.exists(): raise ItemNotFoundError(req.id)
    _ensure_unlocked(ctx, target)

    if target.is_dir() and vault.get_structure_for_path(ctx, target) == "sequence" and len(target.relative_to(ctx.vault_path).parts) == 2:
        vault.rename_sequence_chapter(ctx, target, req.new_name)
        return {"new_id": target.relative_to(ctx.vault_path).as_posix(), "treeData": web_vault.build_vault_tree(ctx)}

    safe_name = vault.sanitize_item_name(req.new_name)
    if not safe_name: raise ValidationError("Новое имя не может быть пустым.", code=1007)

    new_name_full = f"{safe_name}.md" if (target.is_file() and not safe_name.lower().endswith(".md")) else safe_name
    dest = target.parent / new_name_full
    if dest.exists(): raise NameCollisionError(new_name_full, dest.relative_to(ctx.vault_path).as_posix())

    target.rename(dest)
    context_engine.invalidate_vault_cache(ctx.vault_path)
    return {"new_id": dest.relative_to(ctx.vault_path).as_posix(), "treeData": web_vault.build_vault_tree(ctx)}


@app.post("/api/vault/move")
def move_item(req: MoveItemRequest, request: Request):
    """Перемещает элемент в wiki или переставляет главу-папку в sequence по целевому индексу."""
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(req.vault, user_id=user["id"], create=False)
    target = web_vault.resolve_editable_item(ctx, req.id)
    _ensure_unlocked(ctx, target)

    if vault.get_structure_for_path(ctx, target) == "sequence":
        if not target.is_dir() or len(target.relative_to(ctx.vault_path).parts) != 2 or req.target_index is None:
            raise ValidationError("В разделе sequence можно перемещать только главы-папки.", code=1011)
        moved, reindexed_map = vault.move_sequence_chapter(ctx, target, req.target_index)
        context_engine.invalidate_vault_cache(ctx.vault_path)
        return {
            "new_id": moved.relative_to(ctx.vault_path).as_posix(),
            "reindexed_map": reindexed_map,
            "treeData": web_vault.build_vault_tree(ctx),
            }

    moved = web_vault.move_vault_item(ctx, req.id, req.target_parent_id)
    context_engine.invalidate_vault_cache(ctx.vault_path)
    return {"new_id": moved.relative_to(ctx.vault_path).as_posix(), "treeData": web_vault.build_vault_tree(ctx)}


@app.post("/api/vault/copy")
def copy_item(req: ItemActionRequest, request: Request):
    """Создает дубликат файла в той же папке (со сбросом флага canon)."""
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(req.vault, user_id=user["id"], create=False)
    target = web_vault.resolve_editable_item(ctx, req.id)
    if not target.exists(): raise ItemNotFoundError(req.id)
    if not target.is_file(): raise ValidationError("Копирование поддерживается только для файлов.", code=1012)
    _ensure_unlocked(ctx, target)

    src_size = target.stat().st_size
    used_before = web_vault.ensure_storage_quota(ctx, user_id=user["id"], extra_bytes=src_size)

    idx = 1
    while True:
        suffix = "_copy" if idx == 1 else f"_copy_{idx}"
        dest = target.parent / f"{target.stem}{suffix}{target.suffix}"
        if not dest.exists(): break
        idx += 1

    shutil.copy2(target, dest)
    # Дубликат не должен наследовать статус канона, чтобы не создавать два канона в одной папке
    if dest.suffix.lower() == ".md":
        meta, body = vault.read_frontmatter(dest)
        if "_yaml_error" not in meta and vault.is_canon(meta):
            meta["canon"] = False
            vault.write_with_frontmatter(dest, meta, body)

    context_engine.invalidate_vault_cache(ctx.vault_path)
    used_after = used_before + dest.stat().st_size
    return {
        "new_id": dest.relative_to(ctx.vault_path).as_posix(),
        "treeData": web_vault.build_vault_tree(ctx),
        "diskQuota": web_vault.build_quota_payload(used_bytes=used_after),
        }


@app.delete("/api/vault/item")
def delete_item(req: ItemActionRequest, request: Request):
    """Безопасно удаляет файл или папку (при удалении главы sequence — переиндексирует оставшиеся)."""
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(req.vault, user_id=user["id"], create=False)
    target = web_vault.resolve_editable_item(ctx, req.id)
    if not target.exists(): raise ItemNotFoundError(req.id)
    _ensure_unlocked(ctx, target)

    reindexed_map: dict[str, str] = {}
    if target.is_dir() and vault.get_structure_for_path(ctx, target) == "sequence" and len(
        target.relative_to(ctx.vault_path).parts) == 2:
        reindexed_map = vault.delete_sequence_chapter(ctx, target)
    elif target.is_dir():
        shutil.rmtree(target)
    else:
        target.unlink(missing_ok=True)

    context_engine.invalidate_vault_cache(ctx.vault_path)
    return {
        "reindexed_map": reindexed_map,
        "treeData": web_vault.build_vault_tree(ctx),
        "diskQuota": web_vault.build_quota_payload(ctx, user["id"]),
        }


@app.post("/api/vault/canonize")
def canonize_item(req: ItemActionRequest, request: Request):
    """Переключает статус канона (canon: true <-> false) с сохранением инвариантов раздела."""
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(req.vault, user_id=user["id"], create=False)
    target = web_vault.resolve_editable_item(ctx, req.id)
    if not target.exists(): raise ItemNotFoundError(req.id)
    if not target.is_file(): raise ValidationError("Канонизировать можно только файл.", code=1012)
    _ensure_unlocked(ctx, target)

    saved_file = vault.canonize_file(ctx, target, toggle=True)
    context_engine.invalidate_vault_cache(ctx.vault_path)

    return {
        "new_id": saved_file.relative_to(ctx.vault_path).as_posix(),
        "treeData": web_vault.build_vault_tree(ctx),
        "diskQuota": web_vault.build_quota_payload(ctx, user["id"]),
        }


@app.post("/api/generate", status_code=202)
async def start_generation(req: GenerateRequest, request: Request):
    """Валидирует параметры, атомарно захватывает блокировку и запускает asyncio.Task генерации."""
    def _prepare():
        user = _require_user(request)
        ctx = web_vault.resolve_web_vault(req.vault, user_id=user["id"], create=False)
        web_vault.ensure_storage_quota(ctx, user_id=user["id"])
        meta = {
            "mode": req.mode,
            "current": req.current or "",
            "api_key": req.api_key,
            "model": req.model,
            "agenda": req.agenda,
            "temperature": req.temperature,
            "thinking": req.thinking,
            "truncate_from": req.truncate_from,
            "pinned_files": [],
            **req.params,
            }
        plan = pipeline.prepare_generation_plan(ctx, meta, req.prompt)
        return user, ctx, plan

    user, ctx, plan = await asyncio.to_thread(_prepare)

    job_id = str(uuid.uuid4())
    target_key = plan["target_key"]
    lock_type = plan["lock_type"]
    cur_path = plan.get("current_path")
    cur_rel = cur_path.relative_to(ctx.vault_path).as_posix() if (cur_path and cur_path.exists()) else ""
    chat_id = cur_rel if plan["output_type"] == "chat" else ""
    current_file = cur_rel if plan["output_type"] != "chat" else ""

    try:
        locks.acquire_lock(str(ctx.vault_path), target_key, lock_type, owner_id=job_id)
        with WEB_JOBS_LOCK:
            WEB_JOBS[job_id] = {
                "user_id": user["id"],
                "vault": str(ctx.vault_path),
                "status": "running",
                "lock_key": target_key,
                "mode": req.mode,
                "structure": plan["structure"],
                "target_folder": plan["target_folder"],
                "chat_id": chat_id,
                "current": current_file,
            }
        WEB_TASKS[job_id] = asyncio.create_task(_web_generation_worker(job_id, ctx, plan))
    except Exception:
        WEB_TASKS.pop(job_id, None)
        with WEB_JOBS_LOCK: WEB_JOBS.pop(job_id, None)
        locks.release_lock(str(ctx.vault_path), target_key, job_id)
        if plan.get("is_new_chat") and plan.get("current_path"): plan["current_path"].unlink(missing_ok=True)
        raise

    return {"job_id": job_id, "lock_key": target_key, "chat_id": chat_id}


@app.post("/api/generate/cancel")
async def cancel_generation(req: CancelGenerationRequest, request: Request):
    """Отменяет активную задачу генерации и ждёт её завершения (блокировка снимается только в execute_generation)."""
    def _resolve():
        user = _require_user(request)
        return web_vault.resolve_web_vault(req.vault, user_id=user["id"], create=False)

    ctx = await asyncio.to_thread(_resolve)
    vault_str = str(ctx.vault_path)
    target_job_id = (req.job_id or "").strip()
    target_lock_key = (req.lock_key or "").strip()

    with WEB_JOBS_LOCK:
        if not target_job_id and target_lock_key:
            for jid, info in WEB_JOBS.items():
                if info.get("vault") == vault_str and info.get("status") == "running" and info.get("lock_key") == target_lock_key:
                    target_job_id = jid
                    break

        job_info = WEB_JOBS.get(target_job_id) if target_job_id else None
        if not job_info or job_info.get("vault") != vault_str: return {"status": "not_found"}
        task = WEB_TASKS.get(target_job_id)

    if task and not task.done():
        task.cancel()
        await asyncio.wait([task])

    with WEB_JOBS_LOCK:
        final_info = WEB_JOBS.get(target_job_id) or {}
        return {
            "status": final_info.get("status", "cancelled"),
            "job_id": target_job_id,
            "output_path": final_info.get("output_path"),
            }


@app.get("/api/status")
def get_vault_status(request: Request, vault_name: str = "Vault_1"):
    """Отдает активные блокировки и статусы веб-задач для волта."""
    user = _require_user(request)
    ctx = web_vault.resolve_web_vault(vault_name, user_id=user["id"], create=False)
    active_locks = locks.get_active_locks(str(ctx.vault_path))

    now = time.monotonic()
    with WEB_JOBS_LOCK:
        stale_ids = [
            jid for jid, info in WEB_JOBS.items()
            if info.get("status") != "running" and (now - info.get("finished_at", 0.0)) > 600.0
            ]
        for jid in stale_ids: del WEB_JOBS[jid]

        vault_jobs = {
            jid: dict(info)
            for jid, info in WEB_JOBS.items()
            if info.get("vault") == str(ctx.vault_path)
            }

    return {"active_locks": active_locks, "jobs": vault_jobs}
#endregion green


@app.middleware("http")
async def nocache_middleware(request: Request, call_next):
    """Отключает браузерный кэш для статических файлов."""
    response = await call_next(request)
    if not request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    return response


# Монтируем статику сайта ПОСЛЕ всех /api маршрутов
if SITE_DIR.exists(): app.mount("/", StaticFiles(directory=str(SITE_DIR), html=True), name="site")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000, workers=1)