import { StateEffect, StateField } from '@codemirror/state';
import { ViewPlugin, Decoration, WidgetType, EditorView } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import {
  parseCalloutHeader,
  formatDefaultCalloutTitle,
  getCalloutConfig,
} from './calloutRegistry';
import { parseTableAlignments } from './markdownExtensions';

const tableFocusEffect = StateEffect.define();

const editorFocusField = StateField.define({
  create: () => false,
  update(focused, tr) {
    for (let i = 0; i < tr.effects.length; i++) {
      const eff = tr.effects[i];
      if (eff.is(tableFocusEffect)) return eff.value;
    }
    return focused;
  },
});

class BulletWidget extends WidgetType {
  toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-md-bullet';
    span.setAttribute('aria-hidden', 'true');
    return span;
  }

  ignoreEvent() {
    return false;
  }
}

class HorizontalRuleWidget extends WidgetType {
  toDOM() {
    const hr = document.createElement('hr');
    hr.className = 'cm-md-hr';
    return hr;
  }
}

class TaskCheckboxWidget extends WidgetType {
  constructor(checked, from, to) {
    super();
    this.checked = checked;
    this.from = from;
    this.to = to;
  }

  eq(other) {
    return (
      other.checked === this.checked &&
      other.from === this.from &&
      other.to === this.to
    );
  }

  toDOM(view) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'cm-md-task-checkbox';
    input.checked = this.checked;
    input.disabled = view.state.readOnly;
    input.setAttribute('aria-label', 'Toggle task');

    // Предотвращаем потерю фокуса/перемещение каретки при клике по чекбоксу
    input.addEventListener('mousedown', (e) => {
      e.preventDefault();
    });

    input.addEventListener('change', () => {
      if (view.state.readOnly) {
        input.checked = this.checked;
        return;
      }
      const curSlice = view.state.sliceDoc(this.from, this.to);
      if (!/^\[[ xX]\]$/.test(curSlice)) return;
      const nextSlice = this.checked ? '[ ]' : '[x]';
      view.dispatch({
        changes: { from: this.from, to: this.to, insert: nextSlice },
      });
    });

    return input;
  }

  ignoreEvent(event) {
    return event.type === 'mousedown' || event.type === 'click' || event.type === 'change';
  }
}

class CalloutHeaderWidget extends WidgetType {
  constructor(config, title, editPos) {
    super();
    this.config = config;
    this.title = title;
    this.editPos = editPos;
  }

  eq(other) {
    return (
      other.config.type === this.config.type &&
      other.config.colorKey === this.config.colorKey &&
      other.title === this.title &&
      other.editPos === this.editPos
    );
  }

  toDOM(view) {
    const wrap = document.createElement('span');
    wrap.className = `cm-md-callout-header cm-md-callout-color-${this.config.colorKey}`;
    wrap.style.setProperty('--cm-callout-accent', this.config.accentVar);

    const iconEl = document.createElement('span');
    iconEl.className = 'cm-md-callout-icon';
    iconEl.innerHTML = this.config.iconSvg;

    const titleEl = document.createElement('span');
    titleEl.className = 'cm-md-callout-title';
    titleEl.textContent = this.title || formatDefaultCalloutTitle(this.config.type);

    wrap.append(iconEl, titleEl);

    wrap.addEventListener('mousedown', (e) => {
      e.preventDefault();
      view.dispatch({
        selection: { anchor: this.editPos },
        scrollIntoView: true,
      });
      view.focus();
    });

    return wrap;
  }

  ignoreEvent(event) {
    return event.type === 'mousedown';
  }
}

const CELL_SKIP_MARKS = new Set([
  'EmphasisMark',
  'StrikethroughMark',
  'HighlightMark',
  'CodeMark',
  'LinkMark',
  'WikiLinkMark',
  'WikiLinkTarget',
]);

const appendCellInlineNodes = (parentDom, syntaxNode, doc, minFrom) => {
  let pos = Math.max(syntaxNode.from, minFrom);
  let child = syntaxNode.firstChild;

  const appendRaw = (from, to) => {
    if (from < to) {
      parentDom.appendChild(document.createTextNode(doc.sliceString(from, to)));
    }
  };

  while (child) {
    if (child.to <= minFrom) {
      child = child.nextSibling;
      continue;
    }

    appendRaw(Math.max(pos, minFrom), child.from);

    const { name, from, to } = child;
    if (CELL_SKIP_MARKS.has(name)) {
      // Синтаксические маркеры внутри превью ячейки скрываем
    } else if (name === 'Escape') {
      const raw = doc.sliceString(from, to);
      parentDom.appendChild(document.createTextNode(raw.startsWith('\\') && raw.length > 1 ? raw.slice(1) : raw));
    } else if (name === 'StrongEmphasis') {
      const el = document.createElement('strong');
      el.className = 'cm-md-bold';
      appendCellInlineNodes(el, child, doc, minFrom);
      parentDom.appendChild(el);
    } else if (name === 'Emphasis') {
      const el = document.createElement('em');
      el.className = 'cm-md-italic';
      appendCellInlineNodes(el, child, doc, minFrom);
      parentDom.appendChild(el);
    } else if (name === 'Strikethrough') {
      const el = document.createElement('del');
      el.className = 'cm-md-strike';
      appendCellInlineNodes(el, child, doc, minFrom);
      parentDom.appendChild(el);
    } else if (name === 'Highlight') {
      const el = document.createElement('mark');
      el.className = 'cm-md-focus';
      appendCellInlineNodes(el, child, doc, minFrom);
      parentDom.appendChild(el);
    } else if (name === 'ObsidianComment') {
      const el = document.createElement('span');
      el.className = 'cm-md-comment';
      el.textContent = doc.sliceString(from, to);
      parentDom.appendChild(el);
    } else if (name === 'InlineCode') {
      const marks = child.getChildren('CodeMark');
      const codeFrom = marks[0] ? marks[0].to : from;
      const codeTo = marks[marks.length - 1] && marks.length > 1 ? marks[marks.length - 1].from : to;
      const el = document.createElement('code');
      el.className = 'cm-md-table-code';
      el.textContent = doc.sliceString(codeFrom, codeTo);
      parentDom.appendChild(el);
    } else if (name === 'Link') {
      const marks = child.getChildren('LinkMark');
      if (marks.length >= 2) {
        const el = document.createElement('span');
        el.className = 'cm-md-link';
        let lPos = marks[0].to;
        let lChild = child.firstChild;
        while (lChild && lChild.from < marks[1].from) {
          if (lChild.from > lPos && lChild.from > marks[0].to) {
            el.appendChild(document.createTextNode(doc.sliceString(Math.max(lPos, marks[0].to), Math.min(lChild.from, marks[1].from))));
          }
          if (lChild.to > marks[0].to && lChild.name !== 'LinkMark') {
            appendCellInlineNodes(el, lChild, doc, marks[0].to);
          }
          lPos = Math.max(lPos, lChild.to);
          lChild = lChild.nextSibling;
        }
        if (lPos < marks[1].from) {
          el.appendChild(document.createTextNode(doc.sliceString(lPos, marks[1].from)));
        }
        parentDom.appendChild(el);
      } else {
        appendRaw(from, to);
      }
    } else if (name === 'Autolink') {
      const marks = child.getChildren('LinkMark');
      const uFrom = marks[0] ? marks[0].to : from;
      const uTo = marks[marks.length - 1] && marks.length > 1 ? marks[marks.length - 1].from : to;
      const el = document.createElement('span');
      el.className = 'cm-md-link';
      el.textContent = doc.sliceString(uFrom, uTo);
      parentDom.appendChild(el);
    } else if (name === 'ObsidianAutolink') {
      const el = document.createElement('span');
      el.className = 'cm-md-link';
      el.textContent = doc.sliceString(from, to);
      parentDom.appendChild(el);
    } else if (name === 'WikiLink') {
      const alias = child.getChild('WikiLinkAlias');
      const textNode = child.getChild('WikiLinkText');
      const label = alias || textNode;
      const el = document.createElement('span');
      el.className = 'cm-md-link';
      el.textContent = label ? doc.sliceString(label.from, label.to) : doc.sliceString(from, to);
      parentDom.appendChild(el);
    } else if (child.firstChild) {
      appendCellInlineNodes(parentDom, child, doc, minFrom);
    } else {
      appendRaw(from, to);
    }

    pos = Math.max(pos, to);
    child = child.nextSibling;
  }

  appendRaw(Math.max(pos, minFrom), syntaxNode.to);
};

const renderCellIntoDom = (cellEl, cellNode, doc) => {
  appendCellInlineNodes(cellEl, cellNode, doc, cellNode.from);
};

class TableWidget extends WidgetType {
  constructor(from, tableText, alignments, headerCells, bodyRows) {
    super();
    this.from = from;
    this.tableText = tableText;
    this.alignments = alignments;
    this.headerCells = headerCells;
    this.bodyRows = bodyRows;
  }

  eq(other) {
    return other.from === this.from && other.tableText === this.tableText;
  }

  toDOM(view) {
    const wrap = document.createElement('div');
    wrap.className = 'cm-md-table-wrap';

    const table = document.createElement('table');
    table.className = 'cm-md-table';

    const bindCellClick = (cellEl, caretPos) => {
      cellEl.addEventListener('mousedown', (e) => {
        e.preventDefault();
        view.dispatch({
          selection: { anchor: caretPos },
          effects: tableFocusEffect.of(true),
          scrollIntoView: true,
        });
        view.focus();
      });
    };

    const buildRow = (cells, isHeader) => {
      const tr = document.createElement('tr');
      const colCount = Math.max(this.alignments.length, cells.length);
      for (let c = 0; c < colCount; c++) {
        const cellData = cells[c];
        const cellEl = document.createElement(isHeader ? 'th' : 'td');
        if (this.alignments[c]) cellEl.style.textAlign = this.alignments[c];

        if (cellData) {
          renderCellIntoDom(cellEl, cellData.node, view.state.doc);
          bindCellClick(cellEl, cellData.caretPos);
        } else {
          bindCellClick(cellEl, this.from);
        }
        tr.appendChild(cellEl);
      }
      return tr;
    };

    if (this.headerCells.length > 0) {
      const thead = document.createElement('thead');
      thead.appendChild(buildRow(this.headerCells, true));
      table.appendChild(thead);
    }

    if (this.bodyRows.length > 0) {
      const tbody = document.createElement('tbody');
      for (let r = 0; r < this.bodyRows.length; r++) {
        tbody.appendChild(buildRow(this.bodyRows[r], false));
      }
      table.appendChild(tbody);
    }

    wrap.appendChild(table);
    return wrap;
  }

  ignoreEvent(event) {
    return event.type === 'mousedown';
  }
}

const selectionIntersectsRange = (ranges, from, to) => {
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    if (r.from <= to && r.to >= from) return true;
  }
  return false;
};

const collectActiveLines = (doc, ranges) => {
  const activeLines = new Set();
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    const startLine = doc.lineAt(r.from).number;
    const endLine = doc.lineAt(r.to).number;
    for (let ln = startLine; ln <= endLine; ln++) {
      activeLines.add(ln);
    }
  }
  return activeLines;
};

const stripQuoteMarks = (rawLine, count) => {
  let rest = rawLine;
  for (let i = 0; i < count; i++) {
    const m = /^\s*>\s?/.exec(rest);
    if (!m) return null;
    rest = rest.slice(m[0].length);
  }
  return rest;
};

const findSyntaxStartAfterQuotes = (rawLine, count) => {
  let offset = 0;
  for (let i = 0; i < count; i++) {
    const m = /^\s*>\s?/.exec(rawLine.slice(offset));
    if (!m) break;
    offset += m[0].length;
  }
  return offset;
};

const addSingleLineReplace = (decos, doc, from, to, spec = {}) => {
  if (from >= to) return;
  const startLn = doc.lineAt(from).number;
  const endLn = doc.lineAt(to).number;
  if (startLn === endLn) {
    decos.push(Decoration.replace(spec).range(from, to));
    return;
  }
  // В ViewPlugin Decoration.replace не может захватывать перенос строки
  for (let ln = startLn; ln <= endLn; ln++) {
    const lineObj = doc.line(ln);
    const segFrom = Math.max(from, lineObj.from);
    const segTo = Math.min(to, lineObj.to);
    if (segFrom < segTo) {
      decos.push(Decoration.replace(spec).range(segFrom, segTo));
    }
  }
};

const isInsideLinkLikeParent = (syntaxNode) => {
  let cur = syntaxNode.parent;
  while (cur) {
    if (cur.name === 'Link' || cur.name === 'Autolink' || cur.name === 'WikiLink') return true;
    cur = cur.parent;
  }
  return false;
};

const resolveCellCaretPos = (doc, cellNode) => {
  const raw = doc.sliceString(cellNode.from, cellNode.to);
  const trimmedRight = raw.replace(/[ \t]+$/, '');
  if (!trimmedRight.trim()) {
    return Math.floor((cellNode.from + cellNode.to) / 2);
  }
  return cellNode.from + trimmedRight.length;
};

const buildTableBlockDecorations = (state) => {
  const isFocused = state.field(editorFocusField, false) ?? false;
  const ranges = isFocused ? state.selection.ranges : [];
  const doc = state.doc;
  const tree = syntaxTree(state);
  const decos = [];

  tree.iterate({
    enter(node) {
      if (node.name !== 'Table') return;
      const { from, to } = node;

      if (isFocused && selectionIntersectsRange(ranges, from, to)) {
        return false;
      }

      const tableText = doc.sliceString(from, to);
      const alignments = parseTableAlignments(tableText);
      const headerNode = node.node.getChild('TableHeader');
      const rowNodes = node.node.getChildren('TableRow');

      const mapCells = (containerNode) => {
        if (!containerNode) return [];
        return containerNode.getChildren('TableCell').map((cellNode) => ({
          node: cellNode,
          caretPos: resolveCellCaretPos(doc, cellNode),
        }));
      };

      const headerCells = mapCells(headerNode);
      const bodyRows = rowNodes.map(mapCells);

      decos.push(
        Decoration.replace({
          block: true,
          widget: new TableWidget(from, tableText, alignments, headerCells, bodyRows),
        }).range(from, to)
      );
      return false;
    },
  });

  return Decoration.set(decos, true);
};

const tableBlockField = StateField.define({
  create(state) {
    return buildTableBlockDecorations(state);
  },
  update(value, tr) {
    const focusToggled = tr.effects.some((e) => e.is(tableFocusEffect));
    if (tr.docChanged || tr.selection || focusToggled) {
      return buildTableBlockDecorations(tr.state);
    }
    return value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const buildDecorations = (view) => {
  const { state, hasFocus } = view;
  const { doc, selection } = state;
  const ranges = hasFocus ? selection.ranges : [];
  const activeLines = hasFocus ? collectActiveLines(doc, ranges) : new Set();
  const tree = syntaxTree(state);

  const decos = [];
  // Временные структуры для строк (чтобы корректно сочетать вложенные списки и вложенные коллауты)
  const quoteBlocks = [];
  const quoteStack = [];
  const listStack = [];
  const lineQuoteMarks = new Map(); // lineNumber -> [{ from, to, depth }]
  const listLineInfo = new Map();   // lineNumber -> { depth, indentFrom, listMarkFrom, listMarkTo, isOrdered, isTask, taskFrom, taskTo, taskChecked }
  const commentRanges = [];         // [{ from, to }]

  tree.iterate({
    enter(node) {
      const { name, from, to } = node;

      if (name === 'Table') {
        const isActiveTable = hasFocus && selectionIntersectsRange(ranges, from, to);
        if (!isActiveTable) return false;

        const startLn = doc.lineAt(from).number;
        const endLn = doc.lineAt(Math.max(from, to - 1)).number;
        const headerNode = node.node.getChild('TableHeader');
        const headerLn = headerNode ? doc.lineAt(headerNode.from).number : -1;
        for (let ln = startLn; ln <= endLn; ln++) {
          const lineObj = doc.line(ln);
          const cls = ln === headerLn ? 'cm-md-table-raw-line cm-md-table-raw-header' : 'cm-md-table-raw-line';
          decos.push(Decoration.line({ class: cls }).range(lineObj.from));
        }
        return;
      }

      if (name === 'TableDelimiter') {
        decos.push(Decoration.mark({ class: 'cm-md-table-raw-delim' }).range(from, to));
        return;
      }

      if (name === 'Blockquote') {
        const depth = quoteStack.length + 1;
        const firstLine = doc.lineAt(from);
        const lastLine = doc.lineAt(Math.max(from, to - 1));
        const stripped = stripQuoteMarks(firstLine.text, depth);
        const parsed = stripped !== null ? parseCalloutHeader(stripped) : null;
        const isHeaderActive = activeLines.has(firstLine.number);
        const headerOffsetInLine = findSyntaxStartAfterQuotes(firstLine.text, depth);
        const headerFrom = firstLine.from + headerOffsetInLine;
        const markerMatch = parsed ? /^(\s*\[![a-zA-Z0-9_-]+(?:\|[^\]]*)?\][+-]?)/.exec(stripped) : null;
        const markerEnd = markerMatch ? headerFrom + markerMatch[1].length : headerFrom;

        const qInfo = {
          depth,
          from,
          to,
          startLine: firstLine.number,
          endLine: lastLine.number,
          isCallout: Boolean(parsed),
          calloutConfig: parsed ? getCalloutConfig(parsed.type) : null,
          calloutTitle: parsed ? parsed.title : '',
          isHeaderActive,
          headerOffsetInLine,
          headerFrom,
          headerTo: firstLine.to,
          markerEnd,
        };
        quoteStack.push(qInfo);
        quoteBlocks.push(qInfo);
        return;
      }

      if (name === 'QuoteMark') {
        const ln = doc.lineAt(from).number;
        const curQuote = quoteStack[quoteStack.length - 1];
        const depth = curQuote ? curQuote.depth : 1;
        if (!lineQuoteMarks.has(ln)) lineQuoteMarks.set(ln, []);
        lineQuoteMarks.get(ln).push({ from, to, depth });
        return;
      }

      if (name === 'BulletList' || name === 'OrderedList') {
        listStack.push(name);
        return;
      }

      if (name === 'ListItem') {
        const ln = doc.lineAt(from).number;
        if (!listLineInfo.has(ln)) {
          listLineInfo.set(ln, {
            depth: Math.max(1, listStack.length),
            quoteDepth: quoteStack.length,
            listMarkFrom: null,
            listMarkTo: null,
            isOrdered: listStack[listStack.length - 1] === 'OrderedList',
            isTask: false,
            taskFrom: null,
            taskTo: null,
            taskChecked: false,
          });
        }
        return;
      }

      if (name === 'ListMark') {
        const ln = doc.lineAt(from).number;
        const info = listLineInfo.get(ln);
        if (info && info.listMarkFrom === null) {
          info.listMarkFrom = from;
          info.listMarkTo = to;
        }
        return;
      }

      if (name === 'TaskMarker') {
        const ln = doc.lineAt(from).number;
        const info = listLineInfo.get(ln);
        if (info) {
          const text = doc.sliceString(from, to);
          info.isTask = true;
          info.taskFrom = from;
          info.taskTo = to;
          info.taskChecked = /\[[xX]\]/.test(text);
        }
        return;
      }

      if (name.startsWith('ATXHeading')) {
        const level = Number(name.slice('ATXHeading'.length));
        if (level >= 1 && level <= 6) {
          const lineObj = doc.lineAt(from);
          decos.push(Decoration.line({ class: `cm-md-h${level}` }).range(lineObj.from));
        }
        return;
      }

      if (name === 'SetextHeading1' || name === 'SetextHeading2') {
        const level = name === 'SetextHeading1' ? 1 : 2;
        const startLn = doc.lineAt(from).number;
        const endLn = doc.lineAt(Math.max(from, to - 1)).number;
        for (let ln = startLn; ln < endLn; ln++) {
          const cls = ln === endLn - 1 ? `cm-md-h${level} cm-md-setext-heading` : `cm-md-h${level}`;
          decos.push(Decoration.line({ class: cls }).range(doc.line(ln).from));
        }
        return;
      }

      if (name === 'HeaderMark') {
        const lineObj = doc.lineAt(from);
        const raw = doc.sliceString(from, to);
        // Setext-подчёркивание (--- / ===) оставляем видимым, приглушённым и прижатым к строке выше
        if (/^[=-]+$/.test(raw)) {
          decos.push(Decoration.line({ class: 'cm-md-setext-underline-line' }).range(lineObj.from));
          decos.push(Decoration.mark({ class: 'cm-md-setext-mark' }).range(from, to));
          return;
        }
        if (!activeLines.has(lineObj.number)) {
          const nextCh = doc.sliceString(to, to + 1);
          const hideEnd = nextCh === ' ' ? to + 1 : to;
          addSingleLineReplace(decos, doc, from, hideEnd);
        }
        return;
      }

      if (name === 'HorizontalRule') {
        const lineObj = doc.lineAt(from);
        if (!activeLines.has(lineObj.number)) {
          decos.push(
            Decoration.replace({
              widget: new HorizontalRuleWidget(),
            }).range(from, to)
          );
        } else {
          decos.push(Decoration.mark({ class: 'cm-md-setext-mark' }).range(from, to));
        }
        return;
      }

      const topCalloutHeader = quoteStack.findLast?.((q) => q.isCallout && from >= q.headerFrom && to <= q.headerTo)
        || [...quoteStack].reverse().find((q) => q.isCallout && from >= q.headerFrom && to <= q.headerTo)
        || null;

      if (topCalloutHeader && !topCalloutHeader.isHeaderActive) {
        return false;
      }

      if (name === 'StrongEmphasis') {
        decos.push(Decoration.mark({ class: 'cm-md-bold' }).range(from, to));
        return;
      }

      if (name === 'Emphasis') {
        decos.push(Decoration.mark({ class: 'cm-md-italic' }).range(from, to));
        return;
      }

      if (name === 'Strikethrough') {
        decos.push(Decoration.mark({ class: 'cm-md-strike' }).range(from, to));
        return;
      }

      if (name === 'Highlight') {
        decos.push(Decoration.mark({ class: 'cm-md-focus' }).range(from, to));
        return;
      }

      if (name === 'Link') {
        if (topCalloutHeader && from < topCalloutHeader.markerEnd) return;
        const marks = node.node.getChildren('LinkMark');
        if (marks.length < 2) return;
        const openBracket = marks[0];
        const closeBracket = marks[1];
        const isActive = selectionIntersectsRange(ranges, from, to);

        if (openBracket.to < closeBracket.from) {
          decos.push(Decoration.mark({ class: 'cm-md-link' }).range(openBracket.to, closeBracket.from));
        }
        if (!isActive) {
          addSingleLineReplace(decos, doc, openBracket.from, openBracket.to);
          addSingleLineReplace(decos, doc, closeBracket.from, to);
        } else {
          decos.push(Decoration.mark({ class: 'cm-md-link-syntax' }).range(openBracket.from, openBracket.to));
          if (closeBracket.from < to) {
            decos.push(Decoration.mark({ class: 'cm-md-link-syntax' }).range(closeBracket.from, to));
          }
        }
        return;
      }

      if (name === 'Autolink') {
        const marks = node.node.getChildren('LinkMark');
        const isActive = selectionIntersectsRange(ranges, from, to);
        const innerFrom = marks[0] ? marks[0].to : from;
        const innerTo = marks[marks.length - 1] && marks.length > 1 ? marks[marks.length - 1].from : to;

        if (innerFrom < innerTo) {
          decos.push(Decoration.mark({ class: 'cm-md-link' }).range(innerFrom, innerTo));
        }
        if (!isActive) {
          marks.forEach((m) => addSingleLineReplace(decos, doc, m.from, m.to));
        } else {
          marks.forEach((m) => decos.push(Decoration.mark({ class: 'cm-md-link-syntax' }).range(m.from, m.to)));
        }
        return false;
      }

      if (name === 'WikiLink') {
        const isActive = selectionIntersectsRange(ranges, from, to);
        const marks = node.node.getChildren('WikiLinkMark');
        const target = node.node.getChild('WikiLinkTarget');
        const alias = node.node.getChild('WikiLinkAlias');
        const textNode = node.node.getChild('WikiLinkText');
        const labelNode = alias || textNode;

        if (labelNode) {
          decos.push(Decoration.mark({ class: 'cm-md-link' }).range(labelNode.from, labelNode.to));
        }
        if (!isActive) {
          marks.forEach((m) => addSingleLineReplace(decos, doc, m.from, m.to));
          if (target) addSingleLineReplace(decos, doc, target.from, target.to);
        } else {
          marks.forEach((m) => decos.push(Decoration.mark({ class: 'cm-md-link-syntax' }).range(m.from, m.to)));
          if (target) decos.push(Decoration.mark({ class: 'cm-md-link-syntax' }).range(target.from, target.to));
        }
        return false;
      }

      if (name === 'ObsidianAutolink') {
        if (!isInsideLinkLikeParent(node.node)) {
          decos.push(Decoration.mark({ class: 'cm-md-link' }).range(from, to));
        }
        return false;
      }

      if (
        name === 'EmphasisMark' ||
        name === 'StrikethroughMark' ||
        name === 'HighlightMark'
      ) {
        const parent = node.node.parent;
        const checkFrom = parent ? parent.from : from;
        const checkTo = parent ? parent.to : to;
        if (!selectionIntersectsRange(ranges, checkFrom, checkTo)) {
          addSingleLineReplace(decos, doc, from, to);
        }
        return;
      }

      if (name === 'ObsidianComment') {
        commentRanges.push({ from, to });
      }
    },

    leave(node) {
      if (node.name === 'Blockquote') {
        quoteStack.pop();
      } else if (node.name === 'BulletList' || node.name === 'OrderedList') {
        listStack.pop();
      }
    },
  });

  // Собираем карту оформления строк для цитат и коллаутов (с поддержкой вложенности)
  const lineQuoteState = new Map(); // lineNumber -> { callouts: qInfo[], plainDepth: number }
  for (let i = 0; i < quoteBlocks.length; i++) {
    const qb = quoteBlocks[i];
    for (let ln = qb.startLine; ln <= qb.endLine; ln++) {
      let entry = lineQuoteState.get(ln);
      if (!entry) {
        entry = { callouts: [], plainDepth: 0 };
        lineQuoteState.set(ln, entry);
      }
      if (qb.isCallout) {
        entry.callouts.push(qb);
      } else {
        entry.plainDepth = Math.max(entry.plainDepth, qb.depth);
      }
    }
  }

  // Декорации строк коллаутов, шапок и QuoteMark (`>`)
  lineQuoteState.forEach((entry, ln) => {
    const lineObj = doc.line(ln);
    const isLineActive = activeLines.has(ln);
    const calloutCount = entry.callouts.length;

    if (calloutCount > 0) {
      const topCallout = entry.callouts[calloutCount - 1];
      const outerCallout = entry.callouts[0];
      const classes = [
        'cm-md-callout-line',
        `cm-md-callout-d${Math.min(calloutCount, 3)}`,
        `cm-md-callout-color-${topCallout.calloutConfig.colorKey}`,
      ];
      if (ln === outerCallout.startLine) classes.push('cm-md-callout-outer-first');
      if (ln === outerCallout.endLine) classes.push('cm-md-callout-outer-last');
      const isTopHeader = ln === topCallout.startLine;
      if (isTopHeader && !topCallout.isHeaderActive) {
        classes.push('cm-md-callout-header-line');
      }
      if (calloutCount > 1) {
        if (ln === topCallout.startLine) classes.push('cm-md-callout-inner-first');
        if (ln === topCallout.endLine) classes.push('cm-md-callout-inner-last');
      }

      decos.push(
        Decoration.line({
          class: classes.join(' '),
          attributes: {
            style: `--cm-callout-accent: ${topCallout.calloutConfig.accentVar}; --cm-callout-bg: ${topCallout.calloutConfig.bgVar};`,
          },
        }).range(lineObj.from)
      );

      const shouldRevealQuotes = isTopHeader ? topCallout.isHeaderActive : isLineActive;

      if (!shouldRevealQuotes) {
        const marks = lineQuoteMarks.get(ln) || [];
        for (let m = 0; m < marks.length; m++) {
          const qm = marks[m];
          const nextCh = doc.sliceString(qm.to, qm.to + 1);
          const hideEnd = nextCh === ' ' ? qm.to + 1 : qm.to;
          addSingleLineReplace(decos, doc, qm.from, hideEnd);
        }
      }

      if (isTopHeader && !topCallout.isHeaderActive) {
        const headerFrom = lineObj.from + topCallout.headerOffsetInLine;
        if (headerFrom < lineObj.to) {
          decos.push(
            Decoration.replace({
              widget: new CalloutHeaderWidget(
                topCallout.calloutConfig,
                topCallout.calloutTitle,
                headerFrom
              ),
            }).range(headerFrom, lineObj.to)
          );
        }
      }
    } else if (entry.plainDepth > 0) {
      decos.push(
        Decoration.line({
          class: `cm-md-quote-line cm-md-quote-d${Math.min(entry.plainDepth, 4)}`,
        }).range(lineObj.from)
      );

      if (!isLineActive) {
        const marks = lineQuoteMarks.get(ln) || [];
        for (let m = 0; m < marks.length; m++) {
          const qm = marks[m];
          const nextCh = doc.sliceString(qm.to, qm.to + 1);
          const hideEnd = nextCh === ' ' ? qm.to + 1 : qm.to;
          addSingleLineReplace(decos, doc, qm.from, hideEnd);
        }
      }
    }
  });

  // Декорации комментариев %%...%% (вне коллаута — серый текст как в Obsidian Live Preview; внутри неактивного коллаута — скрыты)
  for (let i = 0; i < commentRanges.length; i++) {
    const { from, to } = commentRanges[i];
    const startLn = doc.lineAt(from).number;
    const endLn = doc.lineAt(to).number;
    const isCommentActive = selectionIntersectsRange(ranges, from, to);

    for (let ln = startLn; ln <= endLn; ln++) {
      const lineObj = doc.line(ln);
      const qEntry = lineQuoteState.get(ln);
      const inInactiveCallout = Boolean(qEntry && qEntry.callouts.length > 0 && !activeLines.has(ln) && !isCommentActive);
      const segFrom = Math.max(from, lineObj.from);
      const segTo = Math.min(to, lineObj.to);
      if (segFrom >= segTo) continue;

      if (inInactiveCallout) {
        addSingleLineReplace(decos, doc, segFrom, segTo);
      } else {
        decos.push(Decoration.mark({ class: 'cm-md-comment' }).range(segFrom, segTo));
      }
    }
  }

  // Декорации списков и чекбоксов
  listLineInfo.forEach((info, ln) => {
    const lineObj = doc.line(ln);
    const isLineActive = activeLines.has(ln);
    const qEntry = lineQuoteState.get(ln);
    const calloutCount = qEntry ? qEntry.callouts.length : 0;
    const isCalloutHeader = calloutCount > 0 && ln === qEntry.callouts[calloutCount - 1].startLine;
    if (isCalloutHeader) return;

    if (info.listMarkFrom === null) return;

    const listDepth = Math.min(info.depth, 6);
    const lineClasses = [
      'cm-md-list-line',
      `cm-md-list-d${listDepth}`,
    ];
    if (isLineActive) lineClasses.push('cm-md-list-active');
    decos.push(Decoration.line({ class: lineClasses.join(' ') }).range(lineObj.from));

    if (isLineActive) return;

    // Отступ перед маркером списка (после возможных префиксов цитаты `> `)
    const contentStart = lineObj.from + findSyntaxStartAfterQuotes(lineObj.text, info.quoteDepth);

    if (info.isTask && info.taskFrom !== null) {
      // Скрываем ведущие пробелы и `- `, оставляем только интерактивный круглый чекбокс
      if (contentStart < info.taskFrom) {
        addSingleLineReplace(decos, doc, contentStart, info.taskFrom);
      }
      decos.push(
        Decoration.replace({
          widget: new TaskCheckboxWidget(info.taskChecked, info.taskFrom, info.taskTo),
        }).range(info.taskFrom, info.taskTo)
      );
      return;
    }

    if (contentStart < info.listMarkFrom) {
      addSingleLineReplace(decos, doc, contentStart, info.listMarkFrom);
    }

    if (info.isOrdered) {
      decos.push(Decoration.mark({ class: 'cm-md-ordered' }).range(info.listMarkFrom, info.listMarkTo));
    } else {
      decos.push(
        Decoration.replace({
          widget: new BulletWidget(),
        }).range(info.listMarkFrom, info.listMarkTo)
      );
    }
  });

  return Decoration.set(decos, true);
};

const livePreviewViewPlugin = ViewPlugin.fromClass(
  class {
    constructor(view) {
      this.decorations = buildDecorations(view);
    }

    update(update) {
      if (update.focusChanged) {
        const view = update.view;
        queueMicrotask(() => {
          const curFocus = view.state.field(editorFocusField, false);
          if (curFocus !== view.hasFocus) {
            view.dispatch({ effects: tableFocusEffect.of(view.hasFocus) });
          }
        });
      }
      if (update.docChanged || update.selectionSet || update.viewportChanged || update.focusChanged) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  {
    decorations: (v) => v.decorations,
  }
);

export const createLivePreviewExtension = () => [
  editorFocusField,
  tableBlockField,
  livePreviewViewPlugin,
];