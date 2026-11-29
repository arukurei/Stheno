import re
import time
import asyncio
import warnings
import vault
import prompts

# Глушим служебный варнинг Google SDK про AFC
warnings.filterwarnings("ignore", message=".*Direct use of automatic function calling.*")
warnings.filterwarnings("ignore", category=UserWarning, module="google.genai")

from google import genai
from google.genai import types as genai_types
from errors import (SthenoError,
                    GeminiTimeoutError,
                    GeminiUnavailableError,
                    GeminiQuotaError,
                    GeminiSafetyBlockedError,
                    GeminiModelNotFoundError,
                    ApiKeyMissingError,
                    ApiKeyInvalidError)


UNAVAILABLE_MARKERS = ("503", "unavailable", "overloaded", "high demand")
TIMEOUT_MARKERS = ("timeout", "timed out", "deadline exceeded", "timeouterror", "504", "deadline_exceeded", "deadline expired")
API_KEY_ERROR_MARKERS = ("api_key_invalid", "api key not valid", "invalid api key", "api key expired", "unauthenticated")
QUOTA_MARKERS = ("429", "resource_exhausted", "quota", "rate limit")
SAFETY_MARKERS = ("safety", "prohibited_content", "recitation", "block_reason")
MODEL_NOT_FOUND_MARKERS = ("404", "not_found", "is no longer available", "not found for api version")

ERROR_MAP = ((API_KEY_ERROR_MARKERS, ApiKeyInvalidError),
             (QUOTA_MARKERS, GeminiQuotaError),
             (SAFETY_MARKERS, GeminiSafetyBlockedError),
             (MODEL_NOT_FOUND_MARKERS, GeminiModelNotFoundError))
NON_TEXT_MODEL_MARKERS = (
    "image",
    "nano-banana",
    "imagen",
    "veo",
    "tts",
    "transcribe",
    "lyria",
    "robotics",
    "computer-use",
    "deep-research",
    "antigravity",
    "customtools",
)

SAFETY_OFF_SETTINGS = [
    genai_types.SafetySetting(category=cat, threshold=genai_types.HarmBlockThreshold.BLOCK_NONE)
    for cat in (
        genai_types.HarmCategory.HARM_CATEGORY_HARASSMENT,
        genai_types.HarmCategory.HARM_CATEGORY_HATE_SPEECH,
        genai_types.HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT,
        genai_types.HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT,
    )
]


def _error_has_marker(error: Exception, markers: tuple[str, ...]) -> bool:
    text = str(error).lower()
    return any(m in text for m in markers)


def _raise_provider_error(e: Exception) -> None:
    """Преобразует исключение Google SDK или сети в доменное исключение Stheno."""
    if isinstance(e, SthenoError): raise e
    if isinstance(e, TimeoutError) or _error_has_marker(e, TIMEOUT_MARKERS): raise GeminiTimeoutError(timeout_seconds=300) from e

    for markers, err_cls in ERROR_MAP:
        if _error_has_marker(e, markers): raise err_cls(str(e)) from e

    if _error_has_marker(e, UNAVAILABLE_MARKERS): raise GeminiUnavailableError(str(e)) from e

    err_details = f"{type(e).__name__}: {e}"
    if hasattr(e, "message"): err_details += f" | {e.message}"
    raise RuntimeError(f"Google API Error [{err_details}]") from e


async def _generate_content(client, **kwargs):
    """Выполняет асинхронный запрос к Gemini API и преобразует ошибки провайдера в доменные исключения."""
    try: return await client.aio.models.generate_content(**kwargs)
    except asyncio.CancelledError: raise
    except Exception as e: _raise_provider_error(e)


def get_client(api_key: str):
    if not api_key: raise ApiKeyMissingError()
    if not api_key.isascii(): raise ApiKeyInvalidError("API key must contain ASCII characters only")
    return genai.Client(api_key=api_key, http_options=genai_types.HttpOptions(timeout=300_000, api_version="v1beta"),)


def read_settings(meta: dict) -> dict:
    """Читает и нормализует параметры генерации из переданного словаря метаданных."""
    return {
        "api_key": prompts.fm_str(meta.get("api_key")),
        "model": prompts.fm_str(meta.get("model")),
        "temperature": prompts.fm_float(meta.get("temperature"), prompts.get_default_temperature()),
        "thinking": prompts.fm_str(meta.get("thinking"), "default").lower(),
        }


#region blue Models
def build_models_list(fetched_names: list[str]) -> list[str]:
    """Оставляет только живые модели из prompts.yaml в их порядке, затем добавляет остальные из реестра Google."""
    unique_fetched = list(dict.fromkeys(fetched_names))
    fetched_set = set(unique_fetched)
    alive_defaults = [m for m in prompts.get_base_models() if m in fetched_set]
    alive_set = set(alive_defaults)
    rest = [m for m in unique_fetched if m not in alive_set]
    return alive_defaults + rest


def _is_supported_text_model(model_obj) -> bool:
    """Проверяет по supported_actions и имени, что модель подходит для текстового generateContent."""
    name = (getattr(model_obj, "name", None) or "").replace("models/", "").strip()
    if not name: return False
    if "generateContent" not in (getattr(model_obj, "supported_actions", None) or []): return False

    name_lower = name.lower()
    return not any(marker in name_lower for marker in NON_TEXT_MODEL_MARKERS)


def fetch_models(api_key: str) -> tuple[list[str], str, list[str]]:
    """Загружает реестр моделей Google, фильтрует текстовые generateContent-модели и приоритизирует prompts.yaml."""
    client = get_client((api_key or "").strip())
    try:
        raw_models = list(client.models.list())
    except Exception as e:
        _raise_provider_error(e)
    finally:
        if hasattr(client, "close"):
            try: client.close()
            except Exception: pass

    filtered_raw = [m for m in raw_models if _is_supported_text_model(m)]
    raw_names = [m.name.replace("models/", "") for m in filtered_raw]
    models = build_models_list(raw_names)
    if not models: raise RuntimeError("Google API вернул пустой список текстовых моделей.")

    thinking_models = [
        m.name.replace("models/", "") for m in filtered_raw
        if getattr(m, "thinking", False) is True]

    return models, models[0], thinking_models
#endregion blue


def _wrap_code_block(text: str) -> str:
    """Оборачивает текст в чистый кодовый блок без языка, чтобы внутренние ``` не ломали разметку."""
    runs = re.findall(r"`+", text)
    fence = "`" * max(4, max((len(r) for r in runs), default=0) + 1)
    return f"{fence}\n{text}\n{fence}" if text else f"{fence}\n{fence}"


def dump_knowledge_snapshot(
    ctx: vault.VaultContext,
    settings_dict: dict,
    system_instruction: str,
    background_context: str,
    history_messages: list[dict],
    active_payload: str,
    media_paths: list | None = None,
    mode: str = "",
    ack_text: str = "",
    ) -> None:
    """Всегда сохраняет в logs/knowledge.md точный снимок того, что получил ИИ (1-в-1)."""
    ctx.logs_dir.mkdir(parents=True, exist_ok=True)
    knowledge_file = ctx.logs_dir / "knowledge.md"

    turns: list[tuple[str, str, str]] = []
    if background_context:
        turns.append(("user", "Пассивный фон: `parts[0]` (text)", background_context))
        turns.append(("model", "Симулированное подтверждение: `parts[0]` (text)", ack_text))
    for msg in history_messages: turns.append((msg["role"], "История диалога: `parts[0]` (text)", msg["text"]))
    turns.append(("user", "Активная задача: `parts[0]` (text)", active_payload))

    roles_chain = " -> ".join(f"`{r}`" for r, _, _ in turns)
    mode_line = f"> - **Режим:** `{mode}`\n" if mode else ""

    sections = [
        "# Knowledge Snapshot\n\n"
        "> [!INFO] Параметры запроса (только для просмотра, модель это не видит)\n"
        f"> - **Время:** {time.strftime('%Y-%m-%dT%H:%M:%S')}\n"
        f"{mode_line}"
        f"> - **Модель:** `{settings_dict.get('model')}` | **Temperature:** `{settings_dict.get('temperature')}` | **Thinking:** `{settings_dict.get('thinking', 'default')}` | **Safety:** `BLOCK_NONE`\n"
        f"> - **Структура `contents` ({len(turns)}):** {roles_chain}",

        "## System Instruction (`config.system_instruction`)\n\n"
        "> [!ABSTRACT] Передано моделью системной инструкцией (1 в 1)\n\n"
        + _wrap_code_block(system_instruction),
        ]

    for idx, (role, desc, text) in enumerate(turns):
        block = (
            f"## Ход {idx + 1} — `contents[{idx}]` (`role: \"{role}\"`)\n\n"
            f"> [!ABSTRACT] {desc}\n\n"
            + _wrap_code_block(text)
            )
        if idx == len(turns) - 1 and media_paths:
            files_lines = "\n".join(f"> - `{p}`" for p in media_paths)
            block += f"\n\n> [!NOTE] Прикреплённые файлы: `parts[1..{len(media_paths)}]` (Google Files API)\n{files_lines}"
        sections.append(block)

    try: knowledge_file.write_text("\n\n---\n\n".join(sections) + "\n", encoding="utf-8")
    except Exception: pass


def dump_output_snapshot(ctx: vault.VaultContext, settings_dict: dict, raw_text: str | None = None, latency_ms: int = 0, output_path: str | None = None, error: str | None = None, mode: str = "") -> None:
    """Всегда сохраняет в logs/output.md буквальный сырой ответ модели или текст ошибки."""
    ctx.logs_dir.mkdir(parents=True, exist_ok=True)
    output_file = ctx.logs_dir / "output.md"

    mode_line = f"> - **Режим:** `{mode}`\n" if mode else ""
    path_line = f"> - **Сохранено в:** `{output_path}`\n" if output_path else ""
    status_text = "Ошибка" if error else "Успех"

    info_block = (
        "# Output Snapshot\n\n"
        "> [!INFO] Параметры ответа (буквальный вывод от API)\n"
        f"> - **Время:** {time.strftime('%Y-%m-%dT%H:%M:%S')} | **Статус:** {status_text}\n"
        f"{mode_line}"
        f"> - **Модель:** `{settings_dict.get('model')}` | **Latency:** `{latency_ms} ms`\n"
        f"{path_line}").rstrip("\n")

    sections = [info_block]
    if error:
        err_lines = "\n".join(f"> {line}" if line else ">" for line in str(error).splitlines())
        sections.append(f"## Ошибка генерации\n\n> [!FAILURE]\n{err_lines}")
    else:
        sections.append(
            "## Сырой ответ модели (`response.text`, 1 в 1)\n\n"
            "> [!ABSTRACT] До вырезки `<analysis>` и распаковки слотов\n\n"
            + _wrap_code_block(raw_text or ""))

    try: output_file.write_text("\n\n---\n\n".join(sections) + "\n", encoding="utf-8")
    except Exception: pass


async def call_gemini(ctx: vault.VaultContext, settings_dict: dict, system_instruction: str, background_context: str,
                      active_context: str, user_text: str, media_paths: list | None = None,
                      history_messages: list[dict] | None = None, mode: str = "", ack_text: str = "") -> tuple[str, int]:
    """
    Асинхронный вызов Gemini с нативной структурой диалога:
    - Пассивный фон (главы/лор) + подтверждение model (если фон не пуст).
    - Нативные ходы истории чата (user / model).
    - Финальный ход user с активной задачей и медиафайлами.
    """
    ack_text = ack_text or prompts.get_ack_message()
    history_messages = history_messages or []
    client = get_client(settings_dict["api_key"])
    contents = []

    # 1. Пассивный контекст (фон)
    if background_context:
        contents.append(genai_types.Content(role="user", parts=[genai_types.Part.from_text(text=background_context)]))
        contents.append(genai_types.Content(role="model", parts=[genai_types.Part.from_text(text=ack_text)]))

    # 2. Нативные ходы истории чата
    for msg in history_messages: contents.append(genai_types.Content(role=msg["role"], parts=[genai_types.Part.from_text(text=msg["text"])]))

    # 3. Активная задача (<task> ставится только при наличии active_context, чтобы отделить приказ от сцены/файлов)
    if active_context:
        active_blocks = [active_context]
        if user_text: active_blocks.append(f"<task>\n{user_text}\n</task>")
        active_payload = "\n\n".join(active_blocks)
    else:
        active_payload = user_text
    active_parts = [genai_types.Part.from_text(text=active_payload)]

    uploaded_files = []
    try:
        if media_paths:
            for p in media_paths:
                uploaded_file = await client.aio.files.upload(file=str(p))
                uploaded_files.append(uploaded_file)
            active_parts.extend(uploaded_files)

        contents.append(genai_types.Content(role="user", parts=active_parts))

        await asyncio.to_thread(
            dump_knowledge_snapshot,
            ctx=ctx,
            settings_dict=settings_dict,
            system_instruction=system_instruction,
            background_context=background_context,
            history_messages=history_messages,
            active_payload=active_payload,
            media_paths=media_paths,
            mode=mode,
            ack_text=ack_text,
            )

        start_time = time.perf_counter()
        config_kwargs = {"system_instruction": system_instruction, "temperature": settings_dict["temperature"], "safety_settings": SAFETY_OFF_SETTINGS,}
        thinking = str(settings_dict.get("thinking") or "default").strip().lower()
        if thinking != "default":
            level_val = getattr(genai_types.ThinkingLevel, thinking.upper(), thinking.upper())
            config_kwargs["thinking_config"] = genai_types.ThinkingConfig(thinking_level=level_val)

        response = await _generate_content(
            client,
            model=settings_dict["model"],
            contents=contents,
            config=genai_types.GenerateContentConfig(**config_kwargs),
            )
        latency_ms = int((time.perf_counter() - start_time) * 1000)
        try:
            text = (response.text or "").strip()
        except Exception as e:
            if _error_has_marker(e, SAFETY_MARKERS): raise GeminiSafetyBlockedError(str(e)) from e
            raise

        if not text: raise GeminiSafetyBlockedError("empty response")
        return text, latency_ms
    finally:
        for f in uploaded_files:
            try: await asyncio.shield(client.aio.files.delete(name=f.name))
            except BaseException: pass
        if hasattr(client.aio, "aclose"):
            try: await asyncio.shield(client.aio.aclose())
            except BaseException: pass