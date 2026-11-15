"""
Веб-сервер Stheno (FastAPI REST API + раздача статики Stheno site/).
Связывает фронтенд с файловым движком vault.py, блокировками locks.py и генерацией pipeline.py.
Запуск из папки code/: uvicorn server:app --reload --port 8000
"""

import sys
import time
import uuid
import shutil
import threading
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor

# Добавляем папку code/ в sys.path, чтобы работали соседние импорты при запуске из корня проекта
CODE_DIR = Path(__file__).resolve().parent
if str(CODE_DIR) not in sys.path: sys.path.insert(0, str(CODE_DIR))

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import settings
import vault
import locks
import gemini
import pipeline
from errors import SthenoError, ResourceLockedError, NameCollisionError, ValidationError, ApiKeyMissingError


SITE_DIR = settings.PROJECT_ROOT / "Stheno site"

app = FastAPI(title="Stheno Web API")

# Пул фоновых задач веб-генерации и потокобезопасное хранилище их статусов
WEB_EXECUTOR = ThreadPoolExecutor(max_workers=4, thread_name_prefix="stheno_web")
WEB_JOBS_LOCK = threading.Lock()
WEB_JOBS: dict[str, dict] = {}


@app.exception_handler(SthenoError)
async def stheno_error_handler(_request: Request, exc: SthenoError):
    """Единый перехват доменных исключений Stheno с отдачей корректного HTTP-статуса."""
    return JSONResponse(status_code=exc.status_code, content=exc.to_dict())


#region Models (Pydantic Schemas)
class FileSaveRequest(BaseModel):
    vault: str = "Vault_1"
    id: str
    content: str


class CreateFileRequest(BaseModel):
    vault: str = "Vault_1"
    parent_id: str = ""
    target_folder: str = "chapters"
    structure: str = "sequence"


class CreateFolderRequest(BaseModel):
    vault: str = "Vault_1"
    parent_id: str = ""
    target_folder: str = "lore"
    name: str


class RenameItemRequest(BaseModel):
    vault: str = "Vault_1"
    id: str
    new_name: str


class MoveItemRequest(BaseModel):
    vault: str = "Vault_1"
    id: str
    target_parent_id: str = ""


class ItemActionRequest(BaseModel):
    vault: str = "Vault_1"
    id: str


class GenerateRequest(BaseModel):
    vault: str = "Vault_1"
    mode: str = "new"
    prompt: str = ""
    current: str | None = None
    api_key: str = ""
    model: str = ""
    lang: str = "ru"
    style: str = "default"
    tone: str = ""
    view: str = "default"
    agenda: str = ""
    temperature: float = settings.DEFAULT_TEMPERATURE
#endregion


def _build_quota_payload(ctx: vault.VaultContext) -> dict:
    used_bytes = vault.get_vault_size_bytes(ctx)
    return {"usedMB": round(used_bytes / (1024 * 1024), 2),
            "totalMB": 10}


TOAST_BASE_SEC = 3.5
TOAST_STEP_SEC = 1.5
_TOAST_LOCK = threading.Lock()
_TOAST_QUEUE_UNTIL = 0.0


def _next_toast_duration_ms() -> int:
    """Назначает каждому следующему тосту +1.5с поверх хвоста очереди, чтобы они не исчезали пачкой."""
    global _TOAST_QUEUE_UNTIL
    now = time.monotonic()
    with _TOAST_LOCK:
        end_at = max(_TOAST_QUEUE_UNTIL + TOAST_STEP_SEC, now + TOAST_BASE_SEC)
        _TOAST_QUEUE_UNTIL = end_at
        return int((end_at - now) * 1000)


def _ensure_not_locked(ctx: vault.VaultContext, rel_path: str) -> None:
    """Запрещает изменять или удалять файл/папку, пока по ним идёт генерация (1005)."""
    root_folder = rel_path.split("/")[0]
    for item in locks.get_active_locks(str(ctx.vault_path)):
        ak = item["target_key"]
        if ak == f"file:{rel_path}" or ak.startswith(f"file:{rel_path}/") or ak == f"folder:{root_folder}": raise ResourceLockedError(target_key=ak, lock_type=item["lock_type"])


def _web_generation_worker(job_id: str, ctx: vault.VaultContext, plan: dict) -> None:
    """Фоновый воркер веб-генерации: фиксирует итог задачи в WEB_JOBS."""
    try:
        result = pipeline.execute_generation(ctx, plan)
        with WEB_JOBS_LOCK:
            WEB_JOBS[job_id].update({
                "status": "success",
                "output_type": result["output_type"],
                "output_path": result["output_path"],
                "draft_id": result["draft_id"],
                "toast_duration": _next_toast_duration_ms()
                })
    except SthenoError as e:
        err_dict = e.to_dict()
        err_dict["toast_duration"] = _next_toast_duration_ms()
        with WEB_JOBS_LOCK:
            WEB_JOBS[job_id].update({"status": "error", "error": err_dict})
    except Exception as e:
        with WEB_JOBS_LOCK:
            WEB_JOBS[job_id].update({
                "status": "error",
                "error": {"message": str(e), "status_code": 500, "toast_duration": _next_toast_duration_ms()}
                })


#region API Endpoints
@app.get("/api/config")
def get_config():
    """Отдает распарсенный prompts.yaml и список доступных моделей."""
    registry = vault.read_prompts_registry()
    env_key = settings.load_env_api_key()
    if env_key:
        discovered = gemini.refresh_models(env_key)
        if discovered: registry["models"] = discovered

    registry.setdefault("models", ["gemini-flash-latest", "gemini-pro-latest"])
    registry.setdefault("default_ui", {"accent_color": "var(--accent-1)", "accent_bg": "var(--accent-1-soft)"})
    return registry


@app.get("/api/vault/tree")
def get_vault_tree(vault_name: str = "Vault_1", vault_param: str | None = None):
    """Сканирует реальную песочницу волта и возвращает дерево файлов + квоту диска."""
    ctx = vault.resolve_web_vault(vault_param or vault_name)
    return {"vault": ctx.vault_path.name,
            "treeData": vault.build_vault_tree(ctx),
            "diskQuota": _build_quota_payload(ctx)}


@app.put("/api/vault/file")
def save_file_content(req: FileSaveRequest):
    """Сохраняет ручные изменения текста документа из редактора на диск."""
    ctx = vault.resolve_web_vault(req.vault)
    vault.save_manual_file_content(ctx, req.id, req.content)
    return {"status": "ok", "diskQuota": _build_quota_payload(ctx)}


@app.post("/api/vault/file")
def create_file(req: CreateFileRequest):
    """Создает новый пустой файл в песочнице волта."""
    ctx = vault.resolve_web_vault(req.vault)
    vault.ensure_storage_quota(ctx)
    created = vault.create_manual_file(ctx, req.parent_id, req.target_folder, req.structure)
    return {"id": created.relative_to(ctx.vault_path).as_posix(),
            "treeData": vault.build_vault_tree(ctx),
            "diskQuota": _build_quota_payload(ctx)}


@app.post("/api/vault/folder")
def create_folder(req: CreateFolderRequest):
    """Создает новую подпапку в разделе."""
    ctx = vault.resolve_web_vault(req.vault)
    safe_name = vault.sanitize_item_name(req.name)
    if not safe_name: raise ValidationError("Имя папки не может быть пустым.", code=1007)

    is_root = (not req.parent_id) or (req.parent_id == f"{req.target_folder}-root")
    base_dir = ctx.vault_path / req.target_folder if is_root else vault.resolve_safe_vault_subpath(ctx, req.parent_id)
    if base_dir.is_file(): base_dir = base_dir.parent

    new_dir = (base_dir / safe_name).resolve()
    if not ctx.is_inside_vault(new_dir): raise ValidationError("Недопустимый путь папки.", code=1014)
    if new_dir.exists(): raise NameCollisionError(safe_name, str(new_dir))

    new_dir.mkdir(parents=True, exist_ok=True)
    return {"id": new_dir.relative_to(ctx.vault_path).as_posix(),
            "treeData": vault.build_vault_tree(ctx)}


@app.patch("/api/vault/rename")
def rename_item(req: RenameItemRequest):
    """Переименовывает файл или папку с защитой от перезаписи и path traversal."""
    ctx = vault.resolve_web_vault(req.vault)
    target = vault.resolve_safe_vault_subpath(ctx, req.id)
    if not target.exists(): raise ValidationError("Целевой объект не найден.", code=1010)
    _ensure_not_locked(ctx, req.id)

    safe_name = vault.sanitize_item_name(req.new_name)
    if not safe_name: raise ValidationError("Новое имя не может быть пустым.", code=1007)

    new_name_full = f"{safe_name}.md" if (target.is_file() and not safe_name.endswith(".md")) else safe_name
    dest = target.parent / new_name_full
    if dest.exists(): raise NameCollisionError(new_name_full, dest.relative_to(ctx.vault_path).as_posix())

    target.rename(dest)
    return {"new_id": dest.relative_to(ctx.vault_path).as_posix(),
            "treeData": vault.build_vault_tree(ctx)}


@app.post("/api/vault/move")
def move_item(req: MoveItemRequest):
    """Перемещает файл или папку внутри раздела с проверкой активных блокировок."""
    ctx = vault.resolve_web_vault(req.vault)
    vault.resolve_safe_vault_subpath(ctx, req.id)
    _ensure_not_locked(ctx, req.id)

    moved = vault.move_vault_item(ctx, req.id, req.target_parent_id)
    return {"new_id": moved.relative_to(ctx.vault_path).as_posix(),
            "treeData": vault.build_vault_tree(ctx)}


@app.post("/api/vault/copy")
def copy_item(req: ItemActionRequest):
    """Создает дубликат файла в той же папке (со сбросом флага canon)."""
    ctx = vault.resolve_web_vault(req.vault)
    target = vault.resolve_safe_vault_subpath(ctx, req.id)
    if not target.is_file(): raise ValidationError("Копирование поддерживается только для файлов.", code=1012)

    vault.ensure_storage_quota(ctx, extra_bytes=target.stat().st_size)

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
        if "_yaml_error" not in meta and meta.get("canon") is True:
            meta["canon"] = False
            vault.write_with_frontmatter(dest, meta, body)

    return {
        "new_id": dest.relative_to(ctx.vault_path).as_posix(),
        "treeData": vault.build_vault_tree(ctx),
        "diskQuota": _build_quota_payload(ctx)
        }


@app.delete("/api/vault/item")
def delete_item(req: ItemActionRequest):
    """Безопасно удаляет файл или папку внутри волта."""
    ctx = vault.resolve_web_vault(req.vault)
    target = vault.resolve_safe_vault_subpath(ctx, req.id)
    if not target.exists(): raise ValidationError("Объект уже удален или не найден.", code=1010)
    _ensure_not_locked(ctx, req.id)

    if target.is_dir(): shutil.rmtree(target)
    else:               target.unlink(missing_ok=True)

    return { "treeData": vault.build_vault_tree(ctx),
             "diskQuota": _build_quota_payload(ctx)}


@app.post("/api/vault/canonize")
def canonize_item(req: ItemActionRequest):
    """Переключает статус канона (canon: true <-> false) с сохранением инвариантов раздела."""
    ctx = vault.resolve_web_vault(req.vault)
    target = vault.resolve_safe_vault_subpath(ctx, req.id)
    if not target.is_file(): raise ValidationError("Канонизировать можно только файл.", code=1012)

    saved_file = vault.canonize_file(ctx, target, toggle=True)

    return {
        "new_id": saved_file.relative_to(ctx.vault_path).as_posix(),
        "treeData": vault.build_vault_tree(ctx),
        "diskQuota": _build_quota_payload(ctx)
        }


@app.post("/api/generate", status_code=202)
def start_generation(req: GenerateRequest):
    """Синхронно валидирует параметры и запускает генерацию в фоновом потоке."""
    if not (req.api_key or "").strip(): raise ApiKeyMissingError()

    ctx = vault.resolve_web_vault(req.vault)
    vault.ensure_storage_quota(ctx)

    meta = {
        "mode": req.mode,
        "current": req.current or "",
        "api_key": req.api_key,
        "model": req.model,
        "lang": req.lang,
        "style": req.style,
        "tone": req.tone,
        "agenda": req.agenda,
        "temperature": req.temperature,
        "pinned_files": []
        }

    plan = pipeline.prepare_generation_plan(ctx, meta, req.prompt)

    # Проверяем конфликт блокировок прямо до запуска потока (мгновенный 409)
    target_key = plan["target_key"]
    lock_type = plan["lock_type"]
    if target_key and lock_type:
        active = locks.get_active_locks(str(ctx.vault_path))
        for item in active:
            ak = item["target_key"]
            conflict = (
                target_key == ak
                or (lock_type == "folder" and ak.startswith(f"file:{target_key.split(':', 1)[1]}"))
                or (lock_type == "file" and ak == f"folder:{target_key.split(':')[1].split('/')[0]}")
                )
            if conflict: raise ResourceLockedError(target_key=ak, lock_type=item["lock_type"])

    job_id = str(uuid.uuid4())
    with WEB_JOBS_LOCK:
        WEB_JOBS[job_id] = {
            "vault": ctx.vault_path.name,
            "status": "running",
            "lock_key": target_key,
            "mode": req.mode,
            "structure": plan["structure"],
            "target_folder": plan["target_folder"]
            }

    WEB_EXECUTOR.submit(_web_generation_worker, job_id, ctx, plan)
    return {"job_id": job_id, "lock_key": target_key}


@app.get("/api/status")
def get_vault_status(vault_name: str = "Vault_1"):
    """Отдает активные SQLite-блокировки и статусы веб-задач для волта."""
    ctx = vault.resolve_web_vault(vault_name)
    active_locks = locks.get_active_locks(str(ctx.vault_path))

    with WEB_JOBS_LOCK:
        vault_jobs = {
            jid: dict(info)
            for jid, info in WEB_JOBS.items()
            if info.get("vault") == ctx.vault_path.name
            }

    return {"active_locks": active_locks,
            "jobs": vault_jobs}
#endregion


TOAST_SUCCESS_PATHS = {
    "/api/vault/folder",
    "/api/vault/rename",
    "/api/vault/copy",
    "/api/vault/item",
    "/api/vault/canonize",
}


@app.middleware("http")
async def toast_queue_and_nocache_middleware(request: Request, call_next):
    """Выдает таймер тоста только для ошибок и операций с тостом; отключает кэш статики."""
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        if response.status_code >= 400 or request.url.path in TOAST_SUCCESS_PATHS:
            response.headers["X-Toast-Duration"] = str(_next_toast_duration_ms())
    else:
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    return response


# Монтируем статику сайта ПОСЛЕ всех /api маршрутов
if SITE_DIR.exists(): app.mount("/", StaticFiles(directory=str(SITE_DIR), html=True), name="site")