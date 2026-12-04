import React, { useEffect, useRef } from 'react';
import { EditorState, Compartment, Annotation } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { Strikethrough, TaskList, Table } from '@lezer/markdown';
import { sthenoMarkdownExtensions } from '../../editor/markdownExtensions';
import { sthenoEditorTheme } from '../../editor/sthenoTheme';
import { createLivePreviewExtension } from '../../editor/livePreviewPlugin';

const externalSyncAnnotation = Annotation.define();

/**
 * Управляемый Live Preview Markdown-редактор на CodeMirror 6 с сохранением контракта автосохранения и блокировки.
 */
export const MarkdownContentEditor = ({
  fileId,
  fileContent,
  isEditorBlocked,
  scrollToBottom,
  onContentChange,
}) => {
  const hostRef = useRef(null);
  const viewRef = useRef(null);
  const readOnlyCompRef = useRef(new Compartment());
  const scrollCtrlRef = useRef(null);

  const initialContentRef = useRef(fileContent);
  const latestLocalRef = useRef(fileContent);
  const dirtyRef = useRef(false);
  const onChangeRef = useRef(onContentChange);
  onChangeRef.current = onContentChange;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;

    const readOnlyComp = readOnlyCompRef.current;
    const state = EditorState.create({
      doc: initialContentRef.current || '',
      extensions: [
        history(),markdown({
          base: markdownLanguage,
          codeLanguages: [],
          extensions: [Strikethrough, TaskList, ...sthenoMarkdownExtensions],
        }),
        markdown({
          base: markdownLanguage,
          codeLanguages: [],
          extensions: [Strikethrough, TaskList, Table, ...sthenoMarkdownExtensions],
        }),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.lineWrapping,
        placeholder('# Markdown...'),
        sthenoEditorTheme,
        createLivePreviewExtension(),
        readOnlyComp.of([
          EditorState.readOnly.of(Boolean(isEditorBlocked)),
          EditorView.editable.of(!isEditorBlocked),
        ]),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          const isExternal = update.transactions.some((tr) => tr.annotation(externalSyncAnnotation));
          if (isExternal) return;

          const nextDoc = update.state.doc.toString();
          dirtyRef.current = true;
          latestLocalRef.current = nextDoc;
          onChangeRef.current?.(nextDoc);
          scrollCtrlRef.current?.sync();
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    view.scrollDOM.classList.add('scroll-fade');
    scrollCtrlRef.current = window.SthenoNav?.bindScrollFade?.(view.scrollDOM) || null;

    if (scrollToBottom) {
      requestAnimationFrame(() => {
        if (viewRef.current === view) {
          view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight;
          scrollCtrlRef.current?.sync();
        }
      });
    }

    return () => {
      scrollCtrlRef.current?.destroy();
      scrollCtrlRef.current = null;
      view.destroy();
      if (viewRef.current === view) viewRef.current = null;
    };
    // Пересоздание EditorView происходит только при смене key={activeFileId}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileId]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (fileContent === latestLocalRef.current) {
      dirtyRef.current = false;
      return;
    }
    if (!dirtyRef.current) {
      latestLocalRef.current = fileContent;
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: fileContent || '' },
        annotations: externalSyncAnnotation.of(true),
      });
      scrollCtrlRef.current?.sync();
    }
  }, [fileContent]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompRef.current.reconfigure([
        EditorState.readOnly.of(Boolean(isEditorBlocked)),
        EditorView.editable.of(!isEditorBlocked),
      ]),
    });
  }, [isEditorBlocked]);

  useEffect(() => {
    const view = viewRef.current;
    if (!scrollToBottom || !view) return;
    requestAnimationFrame(() => {
      view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight;
      scrollCtrlRef.current?.sync();
    });
  }, [fileId, scrollToBottom]);

  return (
    <div className="ws-md-editor-card">
      <div
        ref={hostRef}
        className={`ws-md-cm-host ${isEditorBlocked ? 'is-readonly' : ''}`}
      />
    </div>
  );
};

export default MarkdownContentEditor;