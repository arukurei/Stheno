const HighlightDelim = { resolve: 'Highlight', mark: 'HighlightMark' };

const isSpace = (ch) => ch === -1 || ch === 32 || ch === 9 || ch === 10 || ch === 13;

/**
 * Расширение Lezer Markdown для синтаксиса фокуса `==текст==` (однострочный и многострочный).
 * Игнорирует `===` (Setext-заголовки) и пустые `====`.
 */
export const SthenoHighlightExtension = {
  defineNodes: ['Highlight', 'HighlightMark'],
  parseInline: [
    {
      name: 'Highlight',
      before: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== 61 || cx.char(pos + 1) !== 61) return -1;
        if (cx.char(pos - 1) === 61 || cx.char(pos + 2) === 61) return -1;

        const before = cx.char(pos - 1);
        const after = cx.char(pos + 2);
        const canOpen = !isSpace(after);
        const canClose = !isSpace(before);
        if (!canOpen && !canClose) return -1;

        return cx.addDelimiter(HighlightDelim, pos, pos + 2, canOpen, canClose);
      },
    },
  ],
};

/**
 * Расширение Lezer Markdown для комментариев Obsidian `%%...%%`.
 * Работает внутри параграфов, списков и коллаутов (включая многострочные комментарии без пустых строк).
 */
export const ObsidianCommentExtension = {
  defineNodes: ['ObsidianComment', 'ObsidianCommentMark'],
  parseInline: [
    {
      name: 'ObsidianComment',
      before: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== 37 || cx.char(pos + 1) !== 37) return -1;

        for (let i = pos + 2; i < cx.end - 1; i++) {
          if (cx.char(i) === 37 && cx.char(i + 1) === 37) {
            return cx.addElement(
              cx.elt('ObsidianComment', pos, i + 2, [
                cx.elt('ObsidianCommentMark', pos, pos + 2),
                cx.elt('ObsidianCommentMark', i, i + 2),
              ])
            );
          }
        }
        return -1;
      },
    },
  ],
};

const isUrlBoundary = (ch) =>
  ch === -1 || ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 40 || ch === 34 || ch === 39;

const isUrlTerminator = (ch) =>
  ch === -1 || ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 60 || ch === 62 || ch === 91 || ch === 93;

const TRAILING_URL_PUNCT = new Set([46, 44, 59, 58, 33, 63, 39, 34]); // . , ; : ! ? ' "

/**
 * Расширение Lezer Markdown для Obsidian wikilinks:
 * `[[Note]]`, `[[Note|Alias]]`, `[[Note#Heading|Alias]]`, `[[Note#^block]]`.
 * Игнорирует вложения `![[...]]` и незакрытые скобки.
 */
export const WikiLinkExtension = {
  defineNodes: ['WikiLink', 'WikiLinkMark', 'WikiLinkTarget', 'WikiLinkAlias', 'WikiLinkText'],
  parseInline: [
    {
      name: 'WikiLink',
      before: 'Link',
      parse(cx, next, pos) {
        if (next !== 91 || cx.char(pos + 1) !== 91) return -1;
        if (cx.char(pos - 1) === 33) return -1; // Не трогаем вложения ![[...]]

        let pipePos = -1;
        let closePos = -1;

        for (let i = pos + 2; i < cx.end - 1; i++) {
          const ch = cx.char(i);
          if (ch === 10 || ch === 13) return -1;
          if (ch === 91 && cx.char(i + 1) === 91) return -1;
          if (ch === 124 && pipePos === -1) pipePos = i;
          if (ch === 93 && cx.char(i + 1) === 93) {
            closePos = i;
            break;
          }
        }

        if (closePos <= pos + 2) return -1;

        const children = [cx.elt('WikiLinkMark', pos, pos + 2)];
        const hasValidAlias = pipePos > pos + 2 && pipePos + 1 < closePos;

        if (hasValidAlias) {
          // Разделитель `|` включается в WikiLinkTarget, чтобы в превью скрыть `target|` целиком
          children.push(
            cx.elt('WikiLinkTarget', pos + 2, pipePos + 1),
            cx.elt('WikiLinkAlias', pipePos + 1, closePos)
          );
        } else {
          children.push(cx.elt('WikiLinkText', pos + 2, closePos));
        }

        children.push(cx.elt('WikiLinkMark', closePos, closePos + 2));
        return cx.addElement(cx.elt('WikiLink', pos, closePos + 2, children));
      },
    },
  ],
};

/**
 * Расширение Lezer Markdown для голых `http://` и `https://` ссылок (как в Obsidian).
 */
export const ObsidianAutolinkExtension = {
  defineNodes: ['ObsidianAutolink'],
  parseInline: [
    {
      name: 'ObsidianAutolink',
      parse(cx, next, pos) {
        if (next !== 104) return -1; // 'h'
        const prev = cx.char(pos - 1);
        if (!isUrlBoundary(prev)) return -1;
        if (prev === 40 && cx.char(pos - 2) === 93) return -1; // Не дублируем [text](url)

        const prefix = cx.slice(pos, pos + 8);
        let schemeLen = 0;
        if (prefix === 'https://') schemeLen = 8;
        else if (prefix.startsWith('http://')) schemeLen = 7;
        else return -1;

        let end = pos + schemeLen;
        let openParens = 0;
        while (end < cx.end) {
          const ch = cx.char(end);
          if (isUrlTerminator(ch)) break;
          if (ch === 40) openParens += 1;
          else if (ch === 41) {
            if (openParens === 0) break;
            openParens -= 1;
          }
          end += 1;
        }

        while (end > pos + schemeLen && TRAILING_URL_PUNCT.has(cx.char(end - 1))) {
          end -= 1;
        }
        if (end <= pos + schemeLen) return -1;

        return cx.addElement(cx.elt('ObsidianAutolink', pos, end));
      },
    },
  ],
};

/**
 * Извлекает выравнивание столбцов из строки разделителя GFM-таблицы (`:---`, `:---:`, `---:`).
 * @param {string} tableText
 * @returns {Array<'left'|'center'|'right'|null>}
 */
export const parseTableAlignments = (tableText) => {
  const lines = String(tableText || '').split(/\r?\n/);
  if (lines.length < 2) return [];
  const delimLine = lines[1].trim().replace(/^\|/, '').replace(/\|$/, '');
  if (!delimLine) return [];

  return delimLine.split('|').map((cell) => {
    const token = cell.trim();
    const startsColon = token.startsWith(':');
    const endsColon = token.endsWith(':');
    if (startsColon && endsColon) return 'center';
    if (endsColon) return 'right';
    if (startsColon) return 'left';
    return null;
  });
};

export const sthenoMarkdownExtensions = [
  SthenoHighlightExtension,
  ObsidianCommentExtension,
  WikiLinkExtension,
  ObsidianAutolinkExtension,
];