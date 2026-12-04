import { EditorView } from '@codemirror/view';

/**
 * Базовая тема CodeMirror 6 под дизайн-систему Stheno и .ws-md-editor-card.
 */
export const sthenoEditorTheme = EditorView.theme({
  '&': {
    height: '100%',
    width: '100%',
    backgroundColor: 'transparent',
    color: 'var(--text-primary)',
    fontFamily: 'var(--font-main), sans-serif',
    fontSize: '1.05rem',
    lineHeight: '1.52',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-scroller': {
    height: '100%',
    overflow: 'auto',
    fontFamily: 'inherit',
    lineHeight: 'inherit',
    scrollbarWidth: 'none',
  },
  '.cm-scroller::-webkit-scrollbar': {
    display: 'none',
  },
  '.cm-content': {
    padding: '0 4px 2rem',
    caretColor: 'var(--text-primary)',
    minHeight: '100%',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--text-primary)',
    borderLeftWidth: '2px',
  },
  '.cm-activeLine': {
    backgroundColor: 'transparent',
  },
  '.cm-placeholder': {
    color: 'var(--input-placeholder)',
  },
});