import time
import warnings
import settings
import vault

# Глушим служебный варнинг Google SDK про AFC
warnings.filterwarnings("ignore", message=".*Direct use of automatic function calling.*")
warnings.filterwarnings("ignore", category=UserWarning, module="google.genai")

try:
    from google import genai
    from google.genai import types as genai_types
except ImportError:
    genai = None
    genai_types = None

CACHED_LATEST_MODEL = None
MODELS_SYNCED = False

from errors import (
    GeminiTimeoutError,
    GeminiRetryableError,
    GeminiQuotaError,
    GeminiSafetyBlockedError,
    GeminiModelNotFoundError,
    ApiKeyInvalidError,
)

RETRYABLE_MARKERS = ("503", "UNAVAILABLE", "overloaded", "high demand")
TIMEOUT_MARKERS = ("timeout", "timed out", "deadline exceeded", "timeouterror")
API_KEY_ERROR_MARKERS = ("api_key_invalid", "api key not valid", "invalid api key", "api key expired", "unauthenticated")
QUOTA_MARKERS = ("429", "resource_exhausted", "quota", "rate limit")
SAFETY_MARKERS = ("safety", "prohibited_content", "recitation", "block_reason")
MODEL_NOT_FOUND_MARKERS = ("404", "not_found", "is no longer available", "not found for api version")
MAX_RETRIES = 2
BASE_DELAY = 1.5


def _is_retryable(error: Exception) -> bool:
    text = str(error).lower()
    return any(marker.lower() in text for marker in RETRYABLE_MARKERS)


def _is_timeout(error: Exception) -> bool:
    text = str(error).lower()
    return any(marker in text for marker in TIMEOUT_MARKERS) or isinstance(error, TimeoutError)


def _is_invalid_api_key(error: Exception) -> bool:
    text = str(error).lower()
    return any(marker in text for marker in API_KEY_ERROR_MARKERS)


def _is_quota_exceeded(error: Exception) -> bool:
    text = str(error).lower()
    return any(marker in text for marker in QUOTA_MARKERS)


def _is_safety_error(error: Exception) -> bool:
    text = str(error).lower()
    return any(marker in text for marker in SAFETY_MARKERS)


def _generate_with_retry(client, **kwargs):
    last_error = None
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            return client.models.generate_content(**kwargs)
        except Exception as e:
            last_error = e
            if _is_timeout(e): raise GeminiTimeoutError(timeout_seconds=300) from e
            if _is_invalid_api_key(e): raise ApiKeyInvalidError(str(e)) from e
            if _is_quota_exceeded(e): raise GeminiQuotaError(str(e)) from e
            if _is_safety_error(e): raise GeminiSafetyBlockedError(str(e)) from e
            if any(m in str(e).lower() for m in MODEL_NOT_FOUND_MARKERS): raise GeminiModelNotFoundError(str(e)) from e

            if _is_retryable(e):
                if attempt == MAX_RETRIES: raise GeminiRetryableError(attempts=MAX_RETRIES, last_error=str(e)) from e
                time.sleep(BASE_DELAY)
                continue

            err_details = f"{type(e).__name__}: {e}"
            if hasattr(e, "message"): err_details += f" | {e.message}"
            raise RuntimeError(f"Google API Error [{err_details}]") from e
    raise last_error


def detect_best_model(model_names):
    flash = [m for m in model_names if "flash" in m.lower() and "image" not in m.lower()]
    if not flash: return model_names[0] if model_names else settings.FALLBACK_MODEL
    stable = [m for m in flash if "exp" not in m.lower() and "preview" not in m.lower()]
    pool = stable if stable else flash
    pool.sort(reverse=True)
    return pool[0]


def get_client(api_key: str):
    if genai is None: raise RuntimeError("Библиотека не установлена: pip install google-genai")
    if not api_key:   raise RuntimeError("API-ключ не задан")

    # 5 минут = 300 000 миллисекунд (защищает и генерацию, и files.upload)
    http_options = None
    if genai_types and hasattr(genai_types, "HttpOptions"): http_options = genai_types.HttpOptions(timeout=300_000)
    else: http_options = {"timeout": 300.0}

    return genai.Client(api_key=api_key, http_options=http_options)


def read_settings(meta: dict | None = None, ctx: vault.VaultContext | None = None, slot_num: int = 1) -> dict:
    if meta is None and ctx is not None: meta, _ = vault.read_frontmatter(ctx.get_input_file(slot_num))
    elif meta is None: meta = {}

    api_key = (meta.get("api_key") or settings.load_env_api_key() or "").strip()
    active_m = ctx.active_model if ctx and ctx.active_model else CACHED_LATEST_MODEL
    model = (meta.get("model") or "").strip() or active_m or settings.FALLBACK_MODEL

    temp_raw = meta.get("temperature")
    try:
        temperature = float(temp_raw) if str(temp_raw).strip() else settings.DEFAULT_TEMPERATURE
    except (TypeError, ValueError):
        temperature = settings.DEFAULT_TEMPERATURE

    return {"api_key": api_key, "model": model, "temperature": temperature}


def refresh_models(api_key: str, ctx: vault.VaultContext | None = None) -> list[str] | None:
    global CACHED_LATEST_MODEL, MODELS_SYNCED
    if not api_key: return None

    try:
        client = get_client(api_key)
        names = [m.name.replace("models/", "") for m in client.models.list()]
    except Exception:
        return None

    best = detect_best_model(names)
    CACHED_LATEST_MODEL = best
    if ctx:
        ctx.active_model = best
        vault.update_config_models(ctx, names)

        # Синхронизируем модель во всех существующих слотах инпутов
        for slot_path in ctx.input_files.values():
            if slot_path.exists():
                meta, _ = vault.read_frontmatter(slot_path)
                current_model = (meta.get("model") or "").strip()
                if current_model and current_model not in names: vault.update_yaml_field(slot_path, "model", best)

    MODELS_SYNCED = True
    return names


def ensure_models_synced(settings_dict: dict, ctx: vault.VaultContext | None = None) -> None:
    global MODELS_SYNCED
    if not MODELS_SYNCED and settings_dict.get("api_key"): refresh_models(settings_dict["api_key"], ctx=ctx)


def dump_knowledge_if_enabled(
    ctx: vault.VaultContext,
    settings_dict: dict,
    system_instruction: str,
    bg_blocks: list[str],
    active_payload: str,
    media_paths: list | None = None
) -> None:
    """
    Если в logs/ существует файл knowledge.md, перезаписывает его полным снимком
    контекста в читаемом Markdown-формате с отражением многоходовой структуры API.
    """
    knowledge_file = ctx.logs_dir / "knowledge.md"
    if not knowledge_file.exists(): return

    ts = time.strftime("%Y-%m-%dT%H:%M:%S")
    media_list_str = "\n".join(f"- `{p}`" for p in (media_paths or [])) if media_paths else "Нет"

    bg_section = "\n\n".join(bg_blocks) if bg_blocks else "*(Пассивный фон пуст)*"

    content = f"""# Снимок полного контекста запроса (Knowledge Snapshot)
> **Сгенерирован:** {ts}  
> **Модель:** `{settings_dict.get('model')}` | **Температура:** `{settings_dict.get('temperature')}`

---

## 1. Системная инструкция (System Instruction)
```markdown
{system_instruction.strip()}
```

---

## 2. Диалоговый ход 1: User (Пассивный фон / Background Context)
{bg_section}

---

## 3. Диалоговый ход 2: Model (Симулированное подтверждение)
```text
Справочные материалы и контекст изучены. Жду задачу.
```

---

## 4. Диалоговый ход 3: User (Активная задача / Active Task)
{active_payload}

### ПРИКРЕПЛЕННЫЕ МЕДИАФАЙЛЫ (Files API):
{media_list_str}
"""
    try:
        knowledge_file.write_text(content, encoding="utf-8")
    except Exception:
        pass


def call_gemini(
    ctx: vault.VaultContext,
    settings_dict: dict,
    system_instruction: str,
    background_context: str,
    active_context: str,
    user_text: str,
    media_paths: list | None = None,
    history_text: str | None = None
) -> tuple[str, int]:
    """
    Вызов Gemini с ролевым разделением контекста:
    - Ход 1 (User): пассивная база знаний, лор, канон, история.
    - Ход 2 (Model): симулированное подтверждение усвоения базы.
    - Ход 3 (User): фокус текущей задачи, слоты и приказ к действию.
    """
    client = get_client(settings_dict["api_key"])
    contents = []

    # 1. Формируем пассивный контекст (фон)
    bg_blocks = []
    if history_text:       bg_blocks.append(f"### ИСТОРИЯ ДИАЛОГА СО СФЕНО\n{history_text}")
    if background_context: bg_blocks.append(background_context)

    if bg_blocks:
        contents.append(genai_types.Content(
            role="user",
            parts=[genai_types.Part.from_text(text="\n\n".join(bg_blocks))]
        ))
        contents.append(genai_types.Content(
            role="model",
            parts=[genai_types.Part.from_text(text="Справочные материалы и контекст изучены. Жду задачу.")]
        ))

    # 2. Формируем активный контекст задачи
    active_blocks = []
    if active_context: active_blocks.append(active_context)
    if user_text:      active_blocks.append(f"### ЗАДАЧА\n{user_text}")

    active_payload = "\n\n".join(active_blocks)
    active_parts = [genai_types.Part.from_text(text=active_payload)]

    uploaded_files = []
    if media_paths:
        for p in media_paths:
            uploaded_file = client.files.upload(file=str(p))
            uploaded_files.append(uploaded_file)
        active_parts.extend(uploaded_files)

    contents.append(genai_types.Content(
        role="user",
        parts=active_parts
    ))

    # Снимок полного контекста в knowledge.md (только если файл существует в logs/)
    dump_knowledge_if_enabled(
        ctx=ctx,
        settings_dict=settings_dict,
        system_instruction=system_instruction,
        bg_blocks=bg_blocks,
        active_payload=active_payload,
        media_paths=media_paths
    )

    ctx.logs_dir.mkdir(exist_ok=True)
    bg_log_text = "\n\n".join(bg_blocks)
    media_log_list = [str(p) for p in (media_paths or [])]
    log_text = (
        f"=== SYSTEM INSTRUCTION ===\n{system_instruction}\n\n"
        f"=== BACKGROUND (PASSIVE) ===\n{bg_log_text}\n\n"
        f"=== ACTIVE TASK ===\n{active_payload}\n\n"
        f"=== ATTACHED FILES ===\n{media_log_list}\n"
    )
    (ctx.logs_dir / "last_prompt.txt").write_text(log_text, encoding="utf-8")

    try:
        start_time = time.perf_counter()
        response = _generate_with_retry(
            client,
            model=settings_dict["model"],
            contents=contents,
            config=genai_types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=settings_dict["temperature"],
            ),
        )
        latency_ms = int((time.perf_counter() - start_time) * 1000)
        try:
            text = (response.text or "").strip()
        except Exception as e:
            if _is_safety_error(e): raise GeminiSafetyBlockedError(str(e)) from e
            raise

        if not text: raise GeminiSafetyBlockedError("empty response")

        return text, latency_ms
    finally:
        for f in uploaded_files:
            try:
                client.files.delete(name=f.name)
            except Exception:
                pass