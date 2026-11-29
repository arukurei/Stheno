import React, { useState, useEffect, useRef } from 'react';
import { useScrollFade } from '../../hooks/useScrollFade';

/**
 * Контролируемый Markdown-редактор документа с локальным буфером и блокировкой на время генерации.
 */
export const MarkdownContentEditor = ({ fileId, fileContent, isEditorBlocked, scrollToBottom, onContentChange }) => {
  const textareaRef = useRef(null);
  const [localText, setLocalText] = useState(fileContent);
  const latestLocalRef = useRef(fileContent);
  const dirtyRef = useRef(false);

  useScrollFade([localText], textareaRef, fileId);

  useEffect(() => {
    if (fileContent === latestLocalRef.current) {
      dirtyRef.current = false;
      return;
    }
    if (!dirtyRef.current) {
      latestLocalRef.current = fileContent;
      setLocalText(fileContent);
    }
  }, [fileContent]);

  useEffect(() => {
    if (!scrollToBottom || !textareaRef.current) return;
    const el = textareaRef.current;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [fileId, scrollToBottom]);

  const handleChange = (e) => {
    const val = e.target.value;
    dirtyRef.current = true;
    latestLocalRef.current = val;
    setLocalText(val);
    onContentChange(val);
  };

  return (
    <div className="ws-md-editor-card">
      <textarea
        ref={textareaRef}
        className="ws-md-textarea scroll-fade"
        value={localText}
        readOnly={isEditorBlocked}
        onChange={handleChange}
        placeholder="# Markdown..."
      />
    </div>
  );
};

export default MarkdownContentEditor;