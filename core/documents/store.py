# core/documents/store.py
import os
import shutil
import re
from datetime import datetime, timezone
from dataclasses import dataclass, field
from typing import Optional, List, Any, Dict
from .frontmatter import parse_frontmatter, stringify_frontmatter


def slugify(text: str) -> str:
    cyrillic_translit = {
        'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'yo',
        'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
        'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
        'ф': 'f', 'х': 'kh', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'shch',
        'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya'
    }
    text = text.lower().strip()
    chars = [cyrillic_translit.get(c, c) for c in text]
    slug = re.sub(r'[\s\-_]+', '_', "".join(chars))
    return re.sub(r'[^a-z0-9_\-]', '', slug).strip('_')


@dataclass
class SingleDocMeta:
    kind: str  # "chapter" or "lore"
    id: str  # "001", "marta"
    filename: str  # "001 - Побег из Цитадели.md" или "Марта Иванова.md"
    file_path: str  # Полный путь к файлу
    display_name: str  # "001 - Побег из Цитадели" или "Марта Иванова"
    current_version: int = 1
    max_version: int = 1
    category: Optional[str] = None
    aliases: List[str] = field(default_factory=list)
    number: Optional[int] = None
    history: Dict[int, str] = field(default_factory=dict)


class DocumentStore:
    def __init__(self, project_path: str):
        self.project_path = project_path
        self.chapters_dir = os.path.join(project_path, "chapters")
        self.lore_dir = os.path.join(project_path, "lore")
        os.makedirs(self.chapters_dir, exist_ok=True)
        os.makedirs(self.lore_dir, exist_ok=True)

    def _read_doc_from_file(self, file_path: str) -> Optional[SingleDocMeta]:
        if not os.path.exists(file_path) or not file_path.endswith(".md"):
            return None
        try:
            with open(file_path, "r", encoding="utf-8") as f:
                content = f.read()

            fm, body = parse_frontmatter(content)
            if not fm:
                return None

            filename = os.path.basename(file_path)
            display_name = os.path.splitext(filename)[0]

            doc_id = str(fm.get("id", ""))

            parent_dir = os.path.basename(os.path.dirname(file_path))
            kind = "chapter" if parent_dir == "chapters" else "lore"

            curr_v = int(fm.get("current_version") or fm.get("version") or 1)
            raw_history = fm.get("history") or {}

            history = {}
            if isinstance(raw_history, dict):
                for k, v in raw_history.items():
                    try:
                        history[int(k)] = str(v)
                    except ValueError:
                        pass

            if not history and body:
                history[curr_v] = body.strip()

            max_v = max(history.keys()) if history else curr_v

            category = fm.get("category")
            aliases = fm.get("aliases", [])

            # АВТО-САМОЛЕЧЕНИЕ: Если свойства пустые, вытаскиваем их из вложенного YAML в истории
            if kind == "lore" and (not category or category == "uncategorized" or not aliases) and curr_v in history:
                inner_fm, _ = parse_frontmatter(history[curr_v])
                if inner_fm:
                    repaired = False
                    if (not category or category == "uncategorized") and inner_fm.get("category"):
                        fm["category"] = inner_fm["category"]
                        category = inner_fm["category"]
                        repaired = True
                    if not aliases and inner_fm.get("aliases"):
                        fm["aliases"] = inner_fm["aliases"]
                        aliases = inner_fm["aliases"]
                        repaired = True
                    if repaired:
                        # Записываем исправленный чистый YAML обратно на диск
                        with open(file_path, "w", encoding="utf-8") as f:
                            f.write(stringify_frontmatter(fm, body))

            number = None
            if kind == "chapter":
                if fm.get("number") is not None:
                    number = int(fm.get("number"))
                else:
                    match = re.match(r"^(\d+)", filename)
                    if match:
                        number = int(match.group(1))

            return SingleDocMeta(
                kind=kind,
                id=doc_id,
                filename=filename,
                file_path=file_path,
                display_name=display_name,
                current_version=curr_v,
                max_version=max_v,
                category=category,
                aliases=aliases,
                number=number,
                history=history
            )
        except Exception:
            return None

    def find_doc_by_id(self, kind: str, identifier: Any) -> Optional[SingleDocMeta]:
        target_dir = self.chapters_dir if kind == "chapter" else self.lore_dir
        if not os.path.exists(target_dir):
            return None

        target_str = str(identifier).zfill(3) if kind == "chapter" else str(identifier).lower()

        for fname in os.listdir(target_dir):
            if fname.endswith(".md"):
                fpath = os.path.join(target_dir, fname)
                doc = self._read_doc_from_file(fpath)
                if doc:
                    if kind == "chapter" and (str(doc.number) == str(identifier) or doc.id == target_str):
                        return doc
                    elif kind == "lore":
                        if doc.id.lower() == target_str or doc.display_name.lower() == target_str:
                            return doc
                        for alias in doc.aliases:
                            if alias.lower() == target_str or slugify(alias) == target_str:
                                return doc
        return None

    def load_meta(self, path_or_ident: Any) -> Optional[SingleDocMeta]:
        if isinstance(path_or_ident, str) and os.path.exists(path_or_ident):
            return self._read_doc_from_file(path_or_ident)
        return self.find_doc_by_id("chapter", path_or_ident) or self.find_doc_by_id("lore", path_or_ident)

    def get_chapter_path(self, number: int) -> str:
        doc = self.find_doc_by_id("chapter", number)
        if doc: return doc.file_path
        return os.path.join(self.chapters_dir, f"{str(number).zfill(3)}.md")

    def get_lore_path(self, lore_id: str) -> str:
        doc = self.find_doc_by_id("lore", lore_id)
        if doc: return doc.file_path
        return os.path.join(self.lore_dir, f"{lore_id}.md")

    def get_version_text(self, kind: str, identifier: Any, version_n: int) -> Optional[str]:
        doc = self.find_doc_by_id(kind, identifier)
        if not doc:
            return None

        if version_n in doc.history:
            return doc.history[version_n]

        with open(doc.file_path, "r", encoding="utf-8") as f:
            content = f.read()
        _, body = parse_frontmatter(content)
        return body.strip()

    def save_new_version(self, kind: str, identifier: Any, text: str) -> int:
        doc = self.find_doc_by_id(kind, identifier)
        inner_fm, clean_body = parse_frontmatter(text)

        if not doc:
            if kind == "chapter":
                num = int(identifier)
                filename = f"{str(num).zfill(3)}.md"
                fpath = os.path.join(self.chapters_dir, filename)
                doc_id = str(num).zfill(3)
            else:
                filename = f"{identifier}.md"
                fpath = os.path.join(self.lore_dir, filename)
                doc_id = str(identifier)

            fm = {
                "id": doc_id,
                "kind": kind,
                "version": 1,
                "current_version": 1,
                "history": {1: clean_body.strip()}
            }
            if kind == "chapter":
                fm["number"] = int(identifier)
            else:
                fm["category"] = inner_fm.get("category") or "uncategorized"
                fm["aliases"] = inner_fm.get("aliases") or []

            full_text = stringify_frontmatter(fm, clean_body.strip())
            with open(fpath, "w", encoding="utf-8") as f:
                f.write(full_text)
            return 1

        next_v = doc.max_version + 1
        with open(doc.file_path, "r", encoding="utf-8") as f:
            content = f.read()
        fm, _ = parse_frontmatter(content)

        history = fm.get("history") or {}
        history[next_v] = clean_body.strip()

        fm["version"] = next_v
        fm["current_version"] = next_v
        fm["history"] = history

        if inner_fm.get("category"):
            fm["category"] = inner_fm["category"]
        if inner_fm.get("aliases"):
            fm["aliases"] = inner_fm["aliases"]

        full_text = stringify_frontmatter(fm, clean_body.strip())
        with open(doc.file_path, "w", encoding="utf-8") as f:
            f.write(full_text)

        return next_v

    def rename_document_file(self, kind: str, identifier: Any, new_name: str):
        doc = self.find_doc_by_id(kind, identifier)
        if not doc:
            raise ValueError("Документ не найден.")

        clean_name = new_name.strip()
        if kind == "chapter":
            num_prefix = str(doc.number).zfill(3)
            if not clean_name.startswith(num_prefix):
                new_filename = f"{num_prefix} - {clean_name}.md"
            else:
                new_filename = f"{clean_name}.md"
        else:
            new_filename = f"{clean_name}.md"

        new_fpath = os.path.join(os.path.dirname(doc.file_path), new_filename)
        os.rename(doc.file_path, new_fpath)

    def set_canon_version(self, kind: str, identifier: Any, version_n: int):
        doc = self.find_doc_by_id(kind, identifier)
        if not doc or version_n not in doc.history:
            raise ValueError(f"Версия v{version_n} не найдена в истории файла.")

        with open(doc.file_path, "r", encoding="utf-8") as f:
            content = f.read()
        fm, _ = parse_frontmatter(content)

        fm["current_version"] = version_n
        new_body = doc.history[version_n]

        full_text = stringify_frontmatter(fm, new_body)
        with open(doc.file_path, "w", encoding="utf-8") as f:
            f.write(full_text)

    def delete_version(self, kind: str, identifier: Any, n: int):
        doc = self.find_doc_by_id(kind, identifier)
        if not doc or n not in doc.history: return

        if len(doc.history) <= 1:
            self.delete_document(kind, identifier)
            return

        with open(doc.file_path, "r", encoding="utf-8") as f:
            content = f.read()
        fm, _ = parse_frontmatter(content)

        history = fm.get("history") or {}

        sorted_keys = sorted([int(k) for k in history.keys()])
        new_history = {}
        new_idx = 1
        new_curr_v = 1

        for k in sorted_keys:
            if k == n:
                continue
            new_history[new_idx] = history[k]
            if k == doc.current_version:
                new_curr_v = new_idx
            new_idx += 1

        if n == doc.current_version:
            new_curr_v = len(new_history)

        fm["history"] = new_history
        fm["current_version"] = new_curr_v
        fm["version"] = len(new_history)

        new_body = new_history[new_curr_v]
        full_text = stringify_frontmatter(fm, new_body)
        with open(doc.file_path, "w", encoding="utf-8") as f:
            f.write(full_text)

    def delete_document(self, kind: str, identifier: Any):
        doc = self.find_doc_by_id(kind, identifier)
        if doc and os.path.exists(doc.file_path):
            os.remove(doc.file_path)

    def cleanup_empty_documents(self) -> list[str]:
        return []

    def get_all_chapters(self) -> List[SingleDocMeta]:
        results = []
        if not os.path.exists(self.chapters_dir): return results
        for fname in sorted(os.listdir(self.chapters_dir)):
            if fname.endswith(".md"):
                doc = self._read_doc_from_file(os.path.join(self.chapters_dir, fname))
                if doc: results.append(doc)
        return sorted(results, key=lambda x: x.number or 0)

    def get_all_lore(self) -> List[SingleDocMeta]:
        results = []
        if not os.path.exists(self.lore_dir): return results
        for fname in sorted(os.listdir(self.lore_dir)):
            if fname.endswith(".md"):
                doc = self._read_doc_from_file(os.path.join(self.lore_dir, fname))
                if doc: results.append(doc)
        return sorted(results, key=lambda x: x.id)

    def get_next_chapter_number(self) -> int:
        chapters = self.get_all_chapters()
        if not chapters: return 1
        return max((ch.number or 0 for ch in chapters), default=0) + 1