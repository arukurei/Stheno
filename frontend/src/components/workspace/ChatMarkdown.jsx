import React, { useMemo } from 'react';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { Strikethrough, TaskList, Table } from '@lezer/markdown';
import { sthenoMarkdownExtensions, parseTableAlignments } from '../../editor/markdownExtensions';
import {
  parseCalloutHeader,
  formatDefaultCalloutTitle,
  getCalloutConfig,
} from '../../editor/calloutRegistry';

const chatMarkdownSupport = markdown({
  base: markdownLanguage,
  codeLanguages: [],
  extensions: [Strikethrough, TaskList, Table, ...sthenoMarkdownExtensions],
});

const chatMarkdownParser = chatMarkdownSupport.language.parser;

const HIDDEN_MARK_NODES = new Set([
  'HeaderMark',
  'EmphasisMark',
  'StrikethroughMark',
  'HighlightMark',
  'CodeMark',
  'CodeInfo',
  'QuoteMark',
  'ListMark',
  'LinkMark',
  'WikiLinkMark',
  'WikiLinkTarget',
  'TaskMarker',
  'TableDelimiter',
]);

const stripQuotePrefixFromLine = (rawLine, count) => {
  let rest = rawLine;
  for (let i = 0; i < count; i++) {
    const m = /^\s*>\s?/.exec(rest);
    if (!m) return null;
    rest = rest.slice(m[0].length);
  }
  return rest;
};

const renderTextChunk = (chunk, preserveBreaks, keyPrefix) => {
  if (!chunk) return null;
  if (!preserveBreaks || !chunk.includes('\n')) return chunk;

  const lines = chunk.split('\n');
  return lines.map((line, idx) => (
    <React.Fragment key={`${keyPrefix}-ln-${idx}`}>
      {idx > 0 && <br />}
      {line}
    </React.Fragment>
  ));
};

const renderChildren = (node, text, ctx, minFrom = node.from) => {
  const out = [];
  let pos = Math.max(node.from, minFrom);
  let child = node.firstChild;
  let seq = 0;

  while (child) {
    if (child.to <= minFrom) {
      child = child.nextSibling;
      continue;
    }

    const gapFrom = Math.max(pos, minFrom);
    if (child.from > gapFrom) {
      let rawGap = text.slice(gapFrom, child.from);
      if (ctx.stripLeadingSpace) {
        rawGap = rawGap.replace(/^[ \t]/, '');
        ctx.stripLeadingSpace = false;
      }
      const rendered = renderTextChunk(rawGap, ctx.preserveBreaks, `${node.from}-${seq++}`);
      if (rendered) out.push(rendered);
    }

    const childEl = renderNode(child, text, ctx, `${node.from}-${seq++}`, minFrom);
    if (childEl !== null && childEl !== undefined) out.push(childEl);

    pos = Math.max(pos, child.to);
    child = child.nextSibling;
  }

  const tailFrom = Math.max(pos, minFrom);
  if (tailFrom < node.to) {
    let rawTail = text.slice(tailFrom, node.to);
    if (ctx.stripLeadingSpace) {
      rawTail = rawTail.replace(/^[ \t]/, '');
      ctx.stripLeadingSpace = false;
    }
    if (ctx.trimTrailingNewline) {
      rawTail = rawTail.replace(/\n+$/, '');
    }
    const rendered = renderTextChunk(rawTail, ctx.preserveBreaks, `${node.from}-tail`);
    if (rendered) out.push(rendered);
  }

  return out;
};

const renderNode = (node, text, ctx, key, minFrom = node.from) => {
  const { name, from, to } = node;

  if (HIDDEN_MARK_NODES.has(name)) {
    // После маркеров заголовка/списка/цитаты убираем ровно один пробел-разделитель
    if (
      name === 'HeaderMark' ||
      name === 'ListMark' ||
      name === 'QuoteMark' ||
      name === 'TaskMarker'
    ) {
      ctx.stripLeadingSpace = true;
    }
    return null;
  }

  if (name === 'HardBreak') return <br key={key} />;

  if (name === 'Escape') {
    const raw = text.slice(from, to);
    return raw.startsWith('\\') && raw.length > 1 ? raw.slice(1) : raw;
  }

  if (name === 'Document') {
    return renderChildren(node, text, ctx, minFrom);
  }

  if (name === 'Paragraph') {
    const prevBreaks = ctx.preserveBreaks;
    ctx.preserveBreaks = true;
    const content = renderChildren(node, text, ctx, minFrom);
    ctx.preserveBreaks = prevBreaks;
    if (!content.length) return null;
    return <p key={key} className="cm-chat-p">{content}</p>;
  }

  if (name.startsWith('ATXHeading')) {
    const level = Math.min(6, Math.max(1, Number(name.slice('ATXHeading'.length)) || 1));
    const Tag = `h${level}`;
    const prevBreaks = ctx.preserveBreaks;
    ctx.preserveBreaks = false;
    const content = renderChildren(node, text, ctx, minFrom);
    ctx.preserveBreaks = prevBreaks;
    return <Tag key={key} className={`cm-chat-h cm-chat-h${level}`}>{content}</Tag>;
  }

  if (name === 'SetextHeading1' || name === 'SetextHeading2') {
    const level = name === 'SetextHeading1' ? 1 : 2;
    const Tag = `h${level}`;
    const mark = node.getChild('HeaderMark');
    const contentEnd = mark ? mark.from : to;
    const rawHeading = text.slice(Math.max(from, minFrom), contentEnd).replace(/\n+$/, '');
    return <Tag key={key} className={`cm-chat-h cm-chat-h${level}`}>{rawHeading}</Tag>;
  }

  if (name === 'HorizontalRule') {
    return <hr key={key} className="cm-chat-hr" />;
  }

  if (name === 'StrongEmphasis') {
    return <strong key={key} className="cm-md-bold">{renderChildren(node, text, ctx, minFrom)}</strong>;
  }

  if (name === 'Emphasis') {
    return <em key={key} className="cm-md-italic">{renderChildren(node, text, ctx, minFrom)}</em>;
  }

  if (name === 'Strikethrough') {
    return <del key={key} className="cm-md-strike">{renderChildren(node, text, ctx, minFrom)}</del>;
  }

  if (name === 'Highlight') {
    return <mark key={key} className="cm-md-focus">{renderChildren(node, text, ctx, minFrom)}</mark>;
  }

  if (name === 'ObsidianComment') {
    return (
      <span key={key} className="cm-md-comment">
        {text.slice(Math.max(from, minFrom), to)}
      </span>
    );
  }

  if (name === 'InlineCode') {
    const marks = node.getChildren('CodeMark');
    const codeFrom = marks[0] ? marks[0].to : from;
    const codeTo = marks[marks.length - 1] && marks.length > 1 ? marks[marks.length - 1].from : to;
    return <code key={key} className="cm-chat-code">{text.slice(codeFrom, codeTo)}</code>;
  }

  if (name === 'FencedCode' || name === 'CodeBlock') {
    const codeTextNode = node.getChild('CodeText');
    let codeStr = '';
    if (codeTextNode) {
      codeStr = text.slice(codeTextNode.from, codeTextNode.to);
    } else {
      const marks = node.getChildren('CodeMark');
      const info = node.getChild('CodeInfo');
      const start = info ? info.to + 1 : (marks[0] ? marks[0].to + 1 : from);
      const end = marks.length > 1 ? marks[marks.length - 1].from : to;
      codeStr = text.slice(Math.min(start, end), end);
    }
    return (
      <pre key={key} className="cm-chat-pre">
        <code>{codeStr.replace(/\n$/, '')}</code>
      </pre>
    );
  }

  if (name === 'Link') {
    const marks = node.getChildren('LinkMark');
    if (marks.length < 2) return text.slice(from, to);
    const labelEnd = marks[1].from;
    const children = [];
    let pos = marks[0].to;
    let child = node.firstChild;
    let seq = 0;
    while (child && child.from < labelEnd) {
      if (child.from > pos && child.from > marks[0].to) {
        children.push(text.slice(Math.max(pos, marks[0].to), Math.min(child.from, labelEnd)));
      }
      if (child.to > marks[0].to && child.name !== 'LinkMark') {
        const el = renderNode(child, text, ctx, `${key}-lnk-${seq++}`, marks[0].to);
        if (el !== null && el !== undefined) children.push(el);
      }
      pos = Math.max(pos, child.to);
      child = child.nextSibling;
    }
    if (pos < labelEnd) children.push(text.slice(pos, labelEnd));
    return <span key={key} className="cm-md-link">{children}</span>;
  }

  if (name === 'Autolink') {
    const marks = node.getChildren('LinkMark');
    const urlFrom = marks[0] ? marks[0].to : from;
    const urlTo = marks[marks.length - 1] && marks.length > 1 ? marks[marks.length - 1].from : to;
    return <span key={key} className="cm-md-link">{text.slice(urlFrom, urlTo)}</span>;
  }

  if (name === 'ObsidianAutolink') {
    return <span key={key} className="cm-md-link">{text.slice(from, to)}</span>;
  }

  if (name === 'WikiLink') {
    const alias = node.getChild('WikiLinkAlias');
    const textNode = node.getChild('WikiLinkText');
    const label = alias || textNode;
    return <span key={key} className="cm-md-link">{label ? text.slice(label.from, label.to) : text.slice(from, to)}</span>;
  }

  if (name === 'BulletList') {
    return <ul key={key} className="cm-chat-ul">{renderChildren(node, text, ctx, minFrom)}</ul>;
  }

  if (name === 'OrderedList') {
    const firstItem = node.getChild('ListItem');
    const firstMark = firstItem?.getChild('ListMark');
    const startNum = firstMark ? parseInt(text.slice(firstMark.from, firstMark.to), 10) : 1;
    const startAttr = Number.isFinite(startNum) && startNum !== 1 ? startNum : undefined;
    return <ol key={key} className="cm-chat-ol" start={startAttr}>{renderChildren(node, text, ctx, minFrom)}</ol>;
  }

  if (name === 'ListItem') {
    const taskNode = node.getChild('Task');
    const taskMarker = taskNode?.getChild('TaskMarker');
    const isTask = Boolean(taskMarker);
    const isChecked = isTask && /\[[xX]\]/.test(text.slice(taskMarker.from, taskMarker.to));
    return (
      <li key={key} className={`cm-chat-li ${isTask ? 'is-task' : ''}`}>
        {isTask && <span className={`cm-chat-checkbox ${isChecked ? 'is-checked' : ''}`} aria-hidden="true" />}
        {renderChildren(node, text, ctx, minFrom)}
      </li>
    );
  }

  if (name === 'Task') {
    return renderChildren(node, text, ctx, minFrom);
  }

  if (name === 'Table') {
    const alignments = parseTableAlignments(text.slice(from, to));
    const headerNode = node.getChild('TableHeader');
    const rowNodes = node.getChildren('TableRow');
    const prevBreaks = ctx.preserveBreaks;
    ctx.preserveBreaks = false;

    const renderTableRow = (rowNode, isHeader, rowKey) => {
      const cellNodes = rowNode.getChildren('TableCell');
      const colCount = Math.max(alignments.length, cellNodes.length);
      const Tag = isHeader ? 'th' : 'td';
      const cells = [];

      for (let c = 0; c < colCount; c++) {
        const cellNode = cellNodes[c];
        const align = alignments[c] || undefined;
        cells.push(
          <Tag key={`${rowKey}-c-${c}`} style={align ? { textAlign: align } : undefined}>
            {cellNode ? renderChildren(cellNode, text, ctx, cellNode.from) : null}
          </Tag>
        );
      }

      return <tr key={rowKey}>{cells}</tr>;
    };

    const headerEl = headerNode ? <thead>{renderTableRow(headerNode, true, `${key}-h`)}</thead> : null;
    const bodyEl = rowNodes.length > 0
      ? <tbody>{rowNodes.map((rowNode, rIdx) => renderTableRow(rowNode, false, `${key}-r-${rIdx}`))}</tbody>
      : null;

    ctx.preserveBreaks = prevBreaks;

    return (
      <div key={key} className="cm-chat-table-wrap">
        <table className="cm-chat-table">
          {headerEl}
          {bodyEl}
        </table>
      </div>
    );
  }

  if (name === 'Blockquote') {
    const nextQuoteDepth = ctx.quoteDepth + 1;
    const firstLineEndRaw = text.indexOf('\n', from);
    const firstLineEnd = firstLineEndRaw === -1 ? to : Math.min(firstLineEndRaw, to);
    const lineStart = text.lastIndexOf('\n', Math.max(0, from - 1)) + 1;
    const firstLineRaw = text.slice(lineStart, firstLineEnd);
    const stripped = stripQuotePrefixFromLine(firstLineRaw, nextQuoteDepth);
    const parsedCallout = stripped !== null ? parseCalloutHeader(stripped) : null;

    const prevDepth = ctx.quoteDepth;
    ctx.quoteDepth = nextQuoteDepth;

    if (parsedCallout) {
      const cfg = getCalloutConfig(parsedCallout.type);
      const bodyStart = firstLineEnd < to ? firstLineEnd + 1 : to;
      const bodyChildren = bodyStart < to ? renderChildren(node, text, ctx, bodyStart) : [];
      ctx.quoteDepth = prevDepth;

      return (
        <div
          key={key}
          className={`cm-chat-callout cm-md-callout-color-${cfg.colorKey}`}
          style={{ '--cm-callout-accent': cfg.accentVar, '--cm-callout-bg': cfg.bgVar }}
        >
          <div className="cm-md-callout-header">
            <span className="cm-md-callout-icon" dangerouslySetInnerHTML={{ __html: cfg.iconSvg }} />
            <span className="cm-md-callout-title">
              {parsedCallout.title || formatDefaultCalloutTitle(cfg.type)}
            </span>
          </div>
          {bodyChildren.length > 0 && <div className="cm-chat-callout-body">{bodyChildren}</div>}
        </div>
      );
    }

    const content = renderChildren(node, text, ctx, minFrom);
    ctx.quoteDepth = prevDepth;
    return <blockquote key={key} className="cm-chat-blockquote">{content}</blockquote>;
  }

  // Прочие узлы (например LinkReference, URL, BlockContext) — рекурсивно или как текст
  if (node.firstChild) {
    return renderChildren(node, text, ctx, minFrom);
  }
  return text.slice(Math.max(from, minFrom), to);
};

/**
 * Безопасный read-only рендер Markdown в сообщениях чата на базе @codemirror/lang-markdown (Lezer AST).
 * Поддерживает заголовки, списки, чекбоксы, код, цитаты, коллауты Obsidian, ==фокус== и ссылки.
 * @param {{ text: string }} props
 */
export const ChatMarkdown = React.memo(({ text }) => {
  const rendered = useMemo(() => {
    const source = String(text || '');
    if (!source) return null;
    const tree = chatMarkdownParser.parse(source);
    const ctx = {
      quoteDepth: 0,
      preserveBreaks: false,
      stripLeadingSpace: false,
      trimTrailingNewline: false,
    };
    return renderNode(tree.topNode, source, ctx, 'root');
  }, [text]);

  return <div className="ws-chat-markdown">{rendered}</div>;
});

ChatMarkdown.displayName = 'ChatMarkdown';

export default ChatMarkdown;