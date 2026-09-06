# core/documents/frontmatter.py
import yaml
import re
from typing import Tuple, Dict, Any


def parse_frontmatter(content: str) -> Tuple[Dict[str, Any], str]:
    # Очищаем BOM, пробелы и Windows-переносы строк \r\n для стабильности в Obsidian
    content = content.strip().replace("\r\n", "\n")

    # Регулярное выражение, поддерживающее пустые переносы и любые пробелы вокруг контуров ---
    match = re.match(r"^---\s*\n(.*?)\n---\s*(?:\n|$)(.*)$", content, re.DOTALL)
    if match:
        fm_text = match.group(1)
        body = match.group(2)
        try:
            fm = yaml.safe_load(fm_text) or {}
            return fm, body
        except Exception:
            return {}, content
    return {}, content


def stringify_frontmatter(fm: Dict[str, Any], body: str) -> str:
    fm_text = yaml.dump(fm, allow_unicode=True).strip()
    return f"---\n{fm_text}\n---\n\n{body.strip()}\n"