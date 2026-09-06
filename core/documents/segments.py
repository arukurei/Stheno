# core/documents/segments.py
import re
from dataclasses import dataclass
from typing import Optional

@dataclass
class Segment:
    index: Optional[int] # 1, 2, 3... только для paragraph; None для callout-блоков
    text: str
    kind: str            # "paragraph" | "callout"
    start: int
    end: int


def segment_document(text: str) -> list[Segment]:
    """
    Разбивает документ на нумерованные сегменты.
    ВАЖНО: Только сегменты kind == 'paragraph' получают порядковый номер index (1, 2, 3...).
    Callout-блоки (диалоги) не участвуют в нумерации абзацев (получают index = None).
    """
    lines_with_offsets = []
    for match in re.finditer(r'(.*?)(\r?\n|$)', text):
        line_content = match.group(1)
        line_end_char = match.group(2)
        start_idx = match.start()
        end_idx = match.end()
        if start_idx == len(text) and line_content == "" and line_end_char == "":
            break
        lines_with_offsets.append({
            "text": line_content,
            "start": start_idx,
            "end": end_idx
        })

    raw_pieces = []
    current_group = []
    group_type = None

    def flush_raw():
        nonlocal current_group, group_type
        if not current_group: return
        g_start = current_group[0]["start"]
        g_end = current_group[-1]["end"]
        g_text = text[g_start:g_end]

        if group_type == "callout":
            raw_pieces.append(("callout", g_text.strip(), g_start, g_end))
        else:
            sub_group = []
            for line in current_group:
                if line["text"].strip() == "":
                    if sub_group:
                        s_start = sub_group[0]["start"]
                        s_end = sub_group[-1]["end"]
                        s_text = text[s_start:s_end]
                        raw_pieces.append(("paragraph", s_text.strip(), s_start, s_end))
                        sub_group = []
                else:
                    sub_group.append(line)
            if sub_group:
                s_start = sub_group[0]["start"]
                s_end = sub_group[-1]["end"]
                s_text = text[s_start:s_end]
                raw_pieces.append(("paragraph", s_text.strip(), s_start, s_end))
        current_group = []

    i = 0
    while i < len(lines_with_offsets):
        line = lines_with_offsets[i]
        stripped = line["text"].strip()

        if stripped.startswith(">"):
            content_after_gt = re.sub(r"^[ \t]*>[ \t]*", "", line["text"]).strip()
            if re.match(r"^\[![a-zA-Z0-9_-]+\].*$", content_after_gt):
                flush_raw()
                current_group = [line]
                group_type = "callout"
                i += 1
                while i < len(lines_with_offsets) and lines_with_offsets[i]["text"].strip().startswith(">"):
                    current_group.append(lines_with_offsets[i])
                    i += 1
                flush_raw()
                group_type = None
                continue

        if group_type == "callout":
            flush_raw()
            current_group = [line]
            group_type = "paragraph"
        elif group_type is None:
            group_type = "paragraph"
            current_group.append(line)
        else:
            current_group.append(line)
        i += 1

    flush_raw()

    # Присваиваем нумерацию ТОЛЬКО обычным абзацам
    result = []
    paragraph_counter = 0
    for kind, seg_text, start, end in raw_pieces:
        if kind == "paragraph":
            paragraph_counter += 1
            idx = paragraph_counter
        else:
            idx = None
        result.append(Segment(index=idx, text=seg_text, kind=kind, start=start, end=end))

    return result


def get_segments_range(segments: list[Segment], ref: str) -> list[Segment]:
    ref = ref.strip()
    if "," in ref:
        raise ValueError("Замена через запятую не поддерживается. Укажите одиночный номер или диапазон N-M.")

    p_segments = [s for s in segments if s.kind == "paragraph" and s.index is not None]

    if "-" in ref:
        parts = ref.split("-")
        try:
            start_idx = int(parts[0].strip())
            end_idx = int(parts[1].strip())
        except ValueError:
            raise ValueError("Номера абзацев должны быть целыми числами.")

        if start_idx > end_idx:
            start_idx, end_idx = end_idx, start_idx

        range_segs = [s for s in p_segments if start_idx <= s.index <= end_idx]
        if not range_segs:
            raise ValueError(f"Абзацы в диапазоне {start_idx}-{end_idx} не найдены.")
        return range_segs
    else:
        try:
            idx = int(ref)
        except ValueError:
            raise ValueError("Номер абзаца должен быть целым числом.")

        found = [s for s in p_segments if s.index == idx]
        if not found:
            raise ValueError(f"Абзац #{idx} не найден. Всего абзацев в документе (без учёта диалогов): {len(p_segments)}.")
        return found


def replace_segments(text: str, target_segments: list[Segment], new_text: str) -> str:
    if not target_segments:
        return text
    start = target_segments[0].start
    end = target_segments[-1].end
    return text[:start] + new_text.strip() + text[end:]