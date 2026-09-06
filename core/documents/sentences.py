# core/documents/sentences.py
import re
from dataclasses import dataclass

_SENTENCE_END_RE = re.compile(r'(?<=[.!?…])\s+(?=[А-ЯA-ZЁ"«\(])')

@dataclass
class Sentence:
    global_index: int        # сквозной номер по всему документу (без callout-блоков)
    local_index: int         # номер внутри своего абзаца (начиная с 1)
    paragraph_index: int     # номер абзаца (Segment.index), которому принадлежит предложение
    text: str
    start: int               # абсолютная позиция начала в тексте всего документа
    end: int                 # абсолютная позиция конца в тексте всего документа


def _split_within(text: str) -> list[tuple[str, int, int]]:
    """Возвращает [(sentence_text, rel_start, rel_end), ...] относительно входящего text."""
    parts = []
    last = 0
    for m in _SENTENCE_END_RE.finditer(text):
        parts.append((text[last:m.start()].strip(), last, m.start()))
        last = m.end()
    tail = text[last:].strip()
    if tail:
        parts.append((tail, last, len(text)))
    return [(t, s, e) for (t, s, e) in parts if t]


def split_all_sentences(full_text: str) -> list[Sentence]:
    """
    Разбивает весь документ на предложения с точными абсолютными позициями.
    Callout-блоки (диалоги и т.д.) в разбиение не входят.
    """
    from core.documents.segments import segment_document
    segments = [s for s in segment_document(full_text) if s.kind == "paragraph"]

    result = []
    global_i = 1
    for seg in segments:
        local_i = 1
        for (sent_text, rel_start, rel_end) in _split_within(seg.text):
            result.append(Sentence(
                global_index=global_i,
                local_index=local_i,
                paragraph_index=seg.index,
                text=sent_text,
                start=seg.start + rel_start,
                end=seg.start + rel_end,
            ))
            global_i += 1
            local_i += 1
    return result


def get_sentence_by_global(sentences: list[Sentence], n: int) -> Sentence:
    for s in sentences:
        if s.global_index == n:
            return s
    raise ValueError(f"Предложение #{n} не найдено. Всего предложений в документе: {len(sentences)}.")


def get_sentence_in_paragraph(sentences: list[Sentence], paragraph_index: int, local_n: int) -> Sentence:
    local_matches = [s for s in sentences if s.paragraph_index == paragraph_index]
    for s in local_matches:
        if s.local_index == local_n:
            return s
    raise ValueError(f"Предложение #{local_n} не найдено в абзаце #{paragraph_index}. Всего предложений в абзаце: {len(local_matches)}.")


def replace_sentence(full_text: str, sentence: Sentence, new_text: str) -> str:
    """Заменяет предложение с побайтовой точностью окружающего текста."""
    return full_text[:sentence.start] + new_text.strip() + full_text[sentence.end:]