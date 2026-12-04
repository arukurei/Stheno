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

export const sthenoMarkdownExtensions = [
  SthenoHighlightExtension,
  ObsidianCommentExtension,
];