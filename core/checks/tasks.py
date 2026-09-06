# core/checks/tasks.py
import os
import json
import re
from datetime import datetime, timezone
from typing import List, Dict, Any

def translite_word(text: str) -> str:
    cyrillic_translit = {
        'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'yo',
        'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
        'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
        'ф': 'f', 'х': 'kh', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'shch',
        'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya'
    }
    text = text.lower().strip()
    chars = []
    for char in text:
        if char in cyrillic_translit:
            chars.append(cyrillic_translit[char])
        elif char.isalnum() or char in ('_', '-'):
            chars.append(char)
    normalized = "".join(chars)
    slug = re.sub(r'[^a-z0-9]', '', normalized)
    return slug or "task"

def generate_task_id(task_type: str, entity_or_desc: str, existing_ids: List[str]) -> str:
    prefix = "c" if task_type == "conflict" else "m"
    word = translite_word(entity_or_desc)[:10] or "issue"
    counter = 1
    while True:
        candidate = f"{prefix}-{word}-{str(counter).zfill(2)}"
        if candidate not in existing_ids:
            return candidate
        counter += 1

class TaskManager:
    def __init__(self, project_path: str):
        self.filepath = os.path.join(project_path, "tasks", "active.json")
        os.makedirs(os.path.dirname(self.filepath), exist_ok=True)

    def load_tasks(self) -> Dict[str, Any]:
        if not os.path.exists(self.filepath):
            return {"last_checked": "", "items": []}
        try:
            with open(self.filepath, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {"last_checked": "", "items": []}

    def save_tasks(self, data: Dict[str, Any]):
        with open(self.filepath, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)

    def remove_task(self, task_id: str) -> bool:
        data = self.load_tasks()
        original_len = len(data["items"])
        data["items"] = [item for item in data["items"] if item["id"] != task_id]
        self.save_tasks(data)
        return len(data["items"]) < original_len