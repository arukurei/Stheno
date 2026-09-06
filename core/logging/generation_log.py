# core/logging/generation_log.py
import os
import json
from datetime import datetime, timezone

def _log_path(project_path: str) -> str:
    logs_dir = os.path.join(project_path, "logs")
    os.makedirs(logs_dir, exist_ok=True)
    return os.path.join(logs_dir, "generation_log.jsonl")

def log_generation(project_path: str, agent_key: str, system_instructions: str, user_message: str, history: list, raw_response: dict, parsed_result: dict, latency_ms: float, settings_snapshot: dict, error: str = None):
    entry = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "agent_key": agent_key,
        "system_instructions": system_instructions,
        "settings_snapshot": settings_snapshot,
        "user_message": user_message,
        "history_length": len(history) if history else 0,
        "raw_response": raw_response,
        "parsed_result": parsed_result,
        "latency_ms": latency_ms,
        "error": error,
    }
    try:
        with open(_log_path(project_path), "a", encoding="utf-8") as f:
            f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    except Exception: pass

def export_readable_report(project_path: str, out_path: str = None, last_n: int = None) -> str:
    log_path = _log_path(project_path)
    if not os.path.exists(log_path): raise FileNotFoundError("Лог генераций пуст.")
    with open(log_path, "r", encoding="utf-8") as f:
        entries = [json.loads(line) for line in f if line.strip()]
    if last_n: entries = entries[-last_n:]
    if not out_path: out_path = os.path.join(project_path, "logs", "report.md")

    blocks = []
    for entry in entries:
        usage = (entry.get("raw_response") or {}).get("usageMetadata", {})
        tokens = f"{usage.get('promptTokenCount', '?')}/{usage.get('candidatesTokenCount', '?')}/{usage.get('totalTokenCount', '?')}"
        block = (
            f"## [{entry['timestamp']}] {entry['agent_key']} ({entry['latency_ms']:.0f} мс, токены: {tokens})\n\n"
            f"**Настройки:** `{json.dumps(entry['settings_snapshot'], ensure_ascii=False)}`\n\n"
            f"**User message:**\n```\n{entry['user_message']}\n```\n\n"
            f"**Parsed result:**\n```json\n{json.dumps(entry['parsed_result'], ensure_ascii=False, indent=2)}\n```\n\n"
            f"**Ошибка:** {entry.get('error') or '—'}\n"
        )
        blocks.append(block)
    with open(out_path, "w", encoding="utf-8") as f:
        f.write("\n---\n\n".join(blocks))
    return out_path