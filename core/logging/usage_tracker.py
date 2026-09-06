# core/logging/usage_tracker.py
import os
import json
from datetime import datetime, timezone, timedelta


def _log_path(project_path: str) -> str:
    return os.path.join(project_path, "logs", "generation_log.jsonl")


def _read_entries_since(project_path: str, since: datetime) -> list[dict]:
    path = _log_path(project_path)
    if not os.path.exists(path):
        return []
    entries = []
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            try:
                entry = json.loads(line)
                ts = datetime.fromisoformat(entry["timestamp"])
                if ts >= since:
                    entries.append(entry)
            except Exception:
                continue
    return entries


def estimate_usage(project_path: str) -> dict:
    """Оценка использования RPM/TPM/RPD по локальному логу генераций."""
    now = datetime.now(timezone.utc)

    last_minute = _read_entries_since(project_path, now - timedelta(minutes=1))
    rpm_used = len(last_minute)
    tpm_used = sum(
        (e.get("raw_response") or {}).get("usageMetadata", {}).get("totalTokenCount", 0)
        for e in last_minute
    )

    pacific_midnight_utc = now.replace(hour=7, minute=0, second=0, microsecond=0)
    if now.hour < 7:
        pacific_midnight_utc -= timedelta(days=1)
    rpd_used = len(_read_entries_since(project_path, pacific_midnight_utc))

    return {"rpm_used": rpm_used, "tpm_used": tpm_used, "rpd_used": rpd_used}