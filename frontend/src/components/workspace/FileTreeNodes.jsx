import React from 'react';
import { useI18n } from '../../hooks/useI18n';
import { SthenoIcon } from '../common/SthenoIcon';

/**
 * Рекурсивный рендер папок и файлов дерева разделов (Chapters / Lore).
 */
export const FileTreeNodes = ({
  nodes,
  depth = 0,
  activeFileId,
  collapsedSet,
  targetFolder,
  structure,
  generatingFileId = '',
  dnd,
  onSelect,
  onToggleFolder,
  onAddFile,
  onContextMenu,
}) => {
  const { t } = useI18n();
  const canDragWiki = structure === 'wiki';

  return (nodes || []).map((node) => {
    if (node.type === 'folder') {
      const isOpen = !collapsedSet.has(node.id);
      const isRootFolder = node.id.endsWith('-root');
      const isSeqChapter = structure === 'sequence' && depth === 1 && !isRootFolder;
      const canDragFolder = (canDragWiki && !isRootFolder) || isSeqChapter;
      const buttonTitle = structure === 'sequence' && isRootFolder ? t('tree.add_chapter') : t('tree.add_chapter_file');
      const isDragging = canDragFolder && dnd?.dragState?.id === node.id;
      const isDropTarget = canDragWiki && !isRootFolder && dnd?.dragState?.dropTargetId === node.id;
      const seqDropClass = isSeqChapter && dnd?.dragState?.seqTargetId === node.id
        ? (dnd.dragState.seqPosition === 'before' ? 'is-seq-drop-before' : 'is-seq-drop-after')
        : '';
      const renameInitialLabel = isSeqChapter ? (node.label || '') : node.name;

      return (
        <React.Fragment key={node.id}>
          <div
            className={`ws-folder-pill ${isOpen ? '' : 'is-collapsed'} ${isDragging ? 'is-dragging-source' : ''} ${isDropTarget ? 'is-drop-target' : ''} ${seqDropClass}`}
            data-drop-folder={canDragWiki && !isRootFolder ? node.id : undefined}
            data-seq-chapter-id={isSeqChapter ? node.id : undefined}
            data-seq-chapter-index={isSeqChapter ? node.index : undefined}
            onPointerDown={canDragFolder ? (e) => dnd?.startDrag(e, node) : undefined}
            onContextMenu={(e) => { if (!isRootFolder) onContextMenu(e, node.id, 'folder', renameInitialLabel); }}
          >
            <button
              type="button"
              className="ws-folder-toggle-btn"
              aria-expanded={isOpen}
              onClick={() => { if (!dnd?.shouldSuppressClick()) onToggleFolder(node.id); }}
            >
              <SthenoIcon name="chevron" className="ws-folder-chevron" />
              <span>{node.name}</span>
            </button>

            {structure === 'sequence' && (
              <button
                type="button"
                className="ws-add-file-btn"
                title={buttonTitle}
                onClick={(e) => { e.stopPropagation(); onAddFile(node.id, targetFolder, structure); }}
              >
                <SthenoIcon name="plus" />
              </button>
            )}
          </div>

          {isOpen && node.children && (
            <div className="ws-tree-branch">
              <FileTreeNodes
                nodes={node.children}
                depth={depth + 1}
                activeFileId={activeFileId}
                collapsedSet={collapsedSet}
                targetFolder={targetFolder}
                structure={structure}
                generatingFileId={generatingFileId}
                dnd={dnd}
                onSelect={onSelect}
                onToggleFolder={onToggleFolder}
                onAddFile={onAddFile}
                onContextMenu={onContextMenu}
              />
            </div>
          )}
        </React.Fragment>
      );
    }

    const isActive = node.id === activeFileId;
    const isFileGenerating = Boolean(generatingFileId && node.id === generatingFileId);
    const activeClass = isActive ? (structure === 'sequence' ? 'is-canon-active' : 'is-lore-active') : '';
    const isDragging = canDragWiki && dnd?.dragState?.id === node.id;

    return (
      <div
        key={node.id}
        className={`ws-file-pill ${activeClass} ${isDragging ? 'is-dragging-source' : ''}`}
        style={{ '--depth': depth }}
        onPointerDown={canDragWiki ? (e) => dnd?.startDrag(e, node) : undefined}
        onClick={() => { if (!dnd?.shouldSuppressClick()) onSelect(node.id); }}
        onContextMenu={(e) => onContextMenu(e, node.id, 'file', node.name)}
      >
        <span className="ws-file-name">{node.name}</span>
        {node.isCanon ? (
          <span
            className={`ws-canon-star ${isFileGenerating ? 'is-generating' : ''}`}
            title={isFileGenerating ? t('status.generating') : undefined}
          >
            ★
          </span>
        ) : (
          isFileGenerating && <span className="ws-tree-generating-dot" title={t('status.generating')} />
        )}
      </div>
    );
  });
};

export default FileTreeNodes;