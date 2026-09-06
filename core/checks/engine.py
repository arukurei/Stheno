# core/checks/engine.py
import re
import yaml
from datetime import datetime, timezone
from typing import List, Dict, Any
from .tasks import TaskManager, generate_task_id


def parse_tasks_response(text: str) -> List[Dict[str, Any]]:
    blocks = re.findall(r"```tasks\s*\n(.*?)\n```", text, re.DOTALL)
    tasks = []
    for block in blocks:
        try:
            parsed = yaml.safe_load(block)
            if isinstance(parsed, list):
                for item in parsed:
                    if isinstance(item, dict):
                        tasks.append({
                            "type": item.get("type", "conflict"),
                            "entity": item.get("entity", "unknown"),
                            "files": item.get("files", []),
                            "description": item.get("description", "")
                        })
        except Exception:
            pass
    return tasks


def run_project_audit(ctx, api_key: str, model_path: str, mock_mode: bool = False) -> str:
    from core.documents.store import DocumentStore
    from core.commands.handlers import build_bible_context
    store = DocumentStore(ctx.project_path)
    chapters = store.get_all_chapters()
    lore_items = store.get_all_lore()

    doc_summary = []
    for ch in chapters:
        text = store.get_version_text("chapter", ch.number, ch.current_version) or ""
        doc_summary.append(f"=== Document: chapters/{str(ch.number).zfill(3)} (Chapter {ch.number}) ===\n{text}")
    for lo in lore_items:
        text = store.get_version_text("lore", lo.id, lo.current_version) or ""
        doc_summary.append(f"=== Document: lore/{lo.id} ===\n{text}")

    all_docs_str = "\n\n".join(doc_summary)

    from prompts import loader
    prompt_ver = loader.get_prompt_version_only("lore_audit")
    system_instructions = loader.get_prompt("lore_audit", panel=ctx.cfg["panels"]["lore"],
                                            bible_context=build_bible_context(ctx.store))

    user_msg = (
        "ПРОИЗВЕДИ ПОЛНЫЙ АУДИТ ПРОЕКТА. НАЙДИ ВСЕ НЕСОСТЫКОВКИ И ПРОПУЩЕННЫЕ СУЩНОСТИ.\n"
        "Верни строго блок ```tasks с YAML списком находок (type, entity, files, description).\n\n"
        f"{all_docs_str}"
    )

    from core.agents import gemini_client
    response_text = gemini_client.call_agent(
        "lore_audit", system_instructions, user_msg, api_key, model_path,
        project_path=ctx.project_path,
        temperature=0.1, top_p=0.8,
        settings_snapshot={**ctx.cfg["panels"]["lore"], "_prompt_version": prompt_ver},
        mock_mode=mock_mode,
        history_turns=None
    )

    parsed_tasks = parse_tasks_response(response_text)

    tm = TaskManager(ctx.project_path)
    current_data = tm.load_tasks()
    existing_items = current_data.get("items", [])
    existing_ids = [item["id"] for item in existing_items]

    new_items = []
    for pt in parsed_tasks:
        is_dup = False
        for ext in existing_items:
            if ext["type"] == pt["type"] and set(ext["files"]) == set(pt["files"]):
                if pt["entity"].lower() in ext["description"].lower() or ext["description"][:15].lower() in pt[
                    "description"][:15].lower():
                    is_dup = True
                    break
        if not is_dup:
            task_id = generate_task_id(pt["type"], pt["entity"], existing_ids + [item["id"] for item in new_items])
            new_items.append({
                "id": task_id,
                "type": pt["type"],
                "description": pt["description"],
                "files": pt["files"],
                "found": datetime.now(timezone.utc).isoformat()
            })

    current_data["last_checked"] = datetime.now(timezone.utc).isoformat()
    current_data["items"] = existing_items + new_items
    tm.save_tasks(current_data)

    return response_text