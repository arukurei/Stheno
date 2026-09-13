import os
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

RETRYABLE_MARKERS = ("503", "UNAVAILABLE", "overloaded", "high demand")
MAX_RETRIES = 2
BASE_DELAY = 1.5


def _is_retryable(error: Exception) -> bool:
    text = str(error)
    return any(marker.lower() in text.lower() for marker in RETRYABLE_MARKERS)


def _generate_with_retry(client, **kwargs):
    last_error = None
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            return client.models.generate_content(**kwargs)
        except Exception as e:
            last_error = e
            if not _is_retryable(e) or attempt == MAX_RETRIES:
                if _is_retryable(e):
                    raise RuntimeError(
                        "Google временно перегружен (503 UNAVAILABLE).\n"
                        "💡 Смени в input.md модель на gemini-2.0-flash или gemini-1.5-flash"
                    ) from e
                raise
            time.sleep(BASE_DELAY)
    raise last_error


def detect_best_model(model_names):
    flash = [m for m in model_names if "flash" in m.lower() and "image" not in m.lower()]
    if not flash:
        return model_names[0] if model_names else settings.FALLBACK_MODEL
    stable = [m for m in flash if "exp" not in m.lower() and "preview" not in m.lower()]
    pool = stable if stable else flash
    pool.sort(reverse=True)
    return pool[0]


def get_client(api_key: str):
    if genai is None:
        raise RuntimeError("Библиотека не установлена: pip install google-genai")
    if not api_key:
        raise RuntimeError("API-ключ не задан")
    return genai.Client(api_key=api_key)


def read_settings(meta=None):
    if meta is None:
        meta, _ = vault.read_frontmatter(vault.INPUT_FILE)

    api_key = (meta.get("api_key") or os.environ.get("GEMINI_API_KEY") or "").strip()
    model = (meta.get("model") or "").strip() or CACHED_LATEST_MODEL or settings.FALLBACK_MODEL

    temp_raw = meta.get("temperature")
    try:
        temperature = float(temp_raw) if str(temp_raw).strip() else settings.DEFAULT_TEMPERATURE
    except (TypeError, ValueError):
        temperature = settings.DEFAULT_TEMPERATURE

    return {"api_key": api_key, "model": model, "temperature": temperature}


def refresh_models(api_key: str):
    global CACHED_LATEST_MODEL, MODELS_SYNCED
    if not api_key:
        return None
    try:
        client = get_client(api_key)
        names = [m.name.replace("models/", "") for m in client.models.list()]
    except Exception:
        return None

    CACHED_LATEST_MODEL = detect_best_model(names)
    vault.update_config_models(names)
    MODELS_SYNCED = True

    meta, _ = vault.read_frontmatter(vault.INPUT_FILE)
    current_model = (meta.get("model") or "").strip()
    if current_model and current_model not in names:
        vault.update_yaml_field(vault.INPUT_FILE, "model", CACHED_LATEST_MODEL)

    return names


def ensure_models_synced(settings_dict):
    global MODELS_SYNCED
    if not MODELS_SYNCED and settings_dict["api_key"]:
        refresh_models(settings_dict["api_key"])


def call_gemini(settings_dict, system_instruction, context_text, user_text, media_paths=None, history_text=None):
    client = get_client(settings_dict["api_key"])
    blocks = []
    if history_text:
        blocks.append(f"### ИСТОРИЯ ДИАЛОГА СО СФЕНО\n{history_text}")
    if context_text:
        blocks.append(context_text)
    blocks.append(f"### ЗАДАЧА\n{user_text}")
    text_payload = "\n\n".join(blocks)

    parts = [text_payload]
    uploaded_files = []
    if media_paths:
        uploaded_files = [client.files.upload(file=str(p)) for p in media_paths]
        parts.extend(uploaded_files)

    vault.LOGS_DIR.mkdir(exist_ok=True)
    log_text = (
        f"=== SYSTEM INSTRUCTION ===\n{system_instruction}\n\n"
        f"=== CONTENTS ===\n{text_payload}\n\n"
        f"=== ATTACHED FILES ===\n{[str(p) for p in (media_paths or [])]}\n"
    )
    (vault.LOGS_DIR / "last_prompt.txt").write_text(log_text, encoding="utf-8")

    try:
        start_time = time.perf_counter()
        response = _generate_with_retry(
            client,
            model=settings_dict["model"],
            contents=parts,
            config=genai_types.GenerateContentConfig(
                system_instruction=system_instruction,
                temperature=settings_dict["temperature"],
            ),
        )
        latency_ms = int((time.perf_counter() - start_time) * 1000)
        return response.text, latency_ms
    finally:
        for f in uploaded_files:
            try:
                client.files.delete(name=f.name)
            except Exception:
                pass