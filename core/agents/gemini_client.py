# core/agents/gemini_client.py
import time
import random
import requests
import core.logging.generation_log as logger_module

MOCK_RESPONSES = {
    "lore": "```canon-patch\n- op: add\n  type: character\n  id: marta\n  fields:\n    name: Марта\n```",
    "dialogue": "```\nМАРТА: Ты опять молчишь.\nОТЕЦ: Дождь ещё не кончился.\n[пауза]\n```",
    "screenwriter": "Дождь шёл третий день. Марта смотрела на отца.\n===РАЗБОР===\n1. Атмосфера передана.",
    "lore_broken_json": "{ this is not valid json for testing",
}


def _parse_quota_violations(error_json: dict) -> list[dict]:
    """Достаёт quotaId из тела 429-ответа, если Google их прислал."""
    results = []
    details = ((error_json or {}).get("error") or {}).get("details", [])
    for d in details:
        if str(d.get("@type", "")).endswith("QuotaFailure"):
            for v in d.get("violations", []):
                results.append({"quotaId": v.get("quotaId", "")})
    return results


def _extract_retry_delay(error_json: dict) -> float | None:
    """Достаёт рекомендованное Google время до повтора (например, '14s' -> 14.0)."""
    details = ((error_json or {}).get("error") or {}).get("details", [])
    for d in details:
        if str(d.get("@type", "")).endswith("RetryInfo"):
            delay_str = d.get("retryDelay", "")
            if delay_str.endswith("s"):
                try:
                    return float(delay_str[:-1])
                except ValueError:
                    return None
    return None


def _is_daily_limit(error_json: dict) -> bool:
    """True, если хотя бы одно нарушение квоты — это дневной лимит (RPD)."""
    violations = _parse_quota_violations(error_json)
    return any("PerDay" in v["quotaId"] for v in violations)


def _is_token_limit_error(message: str) -> bool:
    """Проверка ошибки превышения длины контекста токенов."""
    msg = (message or "").lower()
    markers = (
        "exceeds the maximum number of tokens",
        "token count exceeds",
        "input token count",
        "context length",
        "maximum context length",
        "exceeds the maximum",
    )
    return any(m in msg for m in markers)


def call_agent(
    agent_key: str, system_instructions: str, user_message: str, api_key: str,
    model_path: str = "", project_path: str = None,
    temperature: float = None, top_p: float = None, settings_snapshot: dict = None,
    mock_mode: bool = False, history_turns: list[dict] | None = None,
    max_retries: int = 3, console=None,
) -> str:
    settings_snapshot = settings_snapshot or {}
    start = time.time()

    if mock_mode:
        text = MOCK_RESPONSES.get(agent_key, "(mock: нет заготовленного ответа)")
        latency_ms = (time.time() - start) * 1000
        if project_path:
            logger_module.log_generation(project_path, agent_key, system_instructions, user_message, [], {"mock": True}, {"text": text}, latency_ms, settings_snapshot, None)
        return text

    if not api_key:
        raise ValueError("Gemini API key is not configured.")
    if not model_path:
        raise ValueError("Модель Gemini не выбрана. Откройте Settings и укажите модель (кнопка Fetch) перед генерацией.")

    def _notify(msg: str):
        if console:
            console.print(f"[yellow]{msg}[/yellow]")
        else:
            print(msg)

    generation_config = {}
    if temperature is not None: generation_config["temperature"] = temperature
    if top_p is not None: generation_config["topP"] = top_p

    contents = []
    if history_turns:
        for turn in history_turns:
            contents.append({"role": "user" if turn["role"] == "user" else "model", "parts": [{"text": turn["text"]}]})
    contents.append({"role": "user", "parts": [{"text": user_message}]})

    payload = {"contents": contents, "systemInstruction": {"parts": [{"text": system_instructions}]}}
    if generation_config: payload["generationConfig"] = generation_config

    raw_response = {}
    result_text = ""
    last_error = None

    for version in ("v1", "v1beta"):
        url = f"https://generativelanguage.googleapis.com/{version}/{model_path}:generateContent?key={api_key}"

        for attempt in range(max_retries):
            try:
                resp = requests.post(url, json=payload, timeout=60)
            except Exception as e:
                last_error = str(e)
                break

            if resp.status_code == 429:
                try:
                    error_json = resp.json()
                except Exception:
                    error_json = {}

                if _is_daily_limit(error_json):
                    last_error = "Дневной лимит запросов к Gemini API исчерпан. Восстановится в полночь по Pacific Time — попробуйте завтра или смените модель."
                    break

                retry_delay = _extract_retry_delay(error_json)
                if retry_delay is None:
                    retry_delay = (2 ** attempt) + random.uniform(0, 1)

                if attempt < max_retries - 1:
                    _notify(f"Лимит скорости API — жду {retry_delay:.0f} сек и повторяю автоматически...")
                    time.sleep(retry_delay)
                    continue
                else:
                    last_error = "Превышен лимит скорости запросов к Gemini API. Попробуйте через минуту."
                    break

            if resp.status_code == 400:
                try:
                    err_body = resp.json()
                    msg = err_body.get("error", {}).get("message", "")
                except Exception:
                    msg = resp.text
                if _is_token_limit_error(msg):
                    last_error = "Текст слишком длинный для этой модели (превышен лимит токенов на один запрос). Сократите текст или разбейте его на несколько частей."
                else:
                    last_error = msg or "HTTP Error 400"
                break

            if resp.status_code == 404:
                last_error = f"Model '{model_path}' not found on {version}"
                break

            if resp.status_code != 200:
                try:
                    last_error = resp.json().get("error", {}).get("message", f"HTTP Error {resp.status_code}")
                except Exception:
                    last_error = f"HTTP Error {resp.status_code}"
                break

            raw_response = resp.json()
            result_text = raw_response["candidates"][0]["content"]["parts"][0]["text"].strip()
            last_error = None
            break

        if result_text:
            break

    latency_ms = (time.time() - start) * 1000
    error = last_error if not result_text else None

    if project_path:
        logger_module.log_generation(project_path, agent_key, system_instructions, user_message, [], raw_response, {"text": result_text}, latency_ms, settings_snapshot, error)

    if error:
        raise ValueError(error)
    return result_text