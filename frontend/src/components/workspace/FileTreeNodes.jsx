import React from 'react';
import { useI18n } from '../../hooks/useI18n';
import { SthenoIcon } from '../common/SthenoIcon';
import { DotsButton } from '../common/DotsButton';

const SHOW_TREE_DOTS = false;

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
  activeGenerations,
  dnd,
  onSelect,
  onToggleFolder,
  onAddFile,
  onContextMenu,
}) => {
  const { t } = useI18n();
  const canDrag = structure === 'wiki';

  return (nodes || []).map((node) => {
    if (node.type === 'folder') {
      const isOpen = !collapsedSet.has(node.id);
      const isRootFolder = node.id.endsWith('-root');
      const isFolderLocked = isRootFolder && structure !== 'sequence' && Boolean(activeGenerations[`folder:${targetFolder}`]);
      const buttonTitle = structure === 'sequence' && isRootFolder ? t('tree.add_chapter') : t('tree.add_chapter_file');
      const isDragging = canDrag && dnd?.dragState?.id === node.id;
      const isDropTarget = canDrag && !isRootFolder && dnd?.dragState?.dropTargetId === node.id;

      return (
        <React.Fragment key={node.id}>
          <div
            className={`ws-folder-pill ${isOpen ? '' : 'is-collapsed'} ${isDragging ? 'is-dragging-source' : ''} ${isDropTarget ? 'is-drop-target' : ''}`}
            data-drop-folder={canDrag && !isRootFolder ? node.id : undefined}
            onPointerDown={canDrag && !isRootFolder ? (e) => dnd?.startDrag(e, node) : undefined}
            onContextMenu={(e) => { if (!isRootFolder) onContextMenu(e, node.id, 'folder', node.name); }}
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

            {isFolderLocked && <span className="ws-tree-generating-dot" title={t('status.generating')} />}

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

            {SHOW_TREE_DOTS && !isRootFolder && structure !== 'sequence' && (
              <DotsButton ariaLabel={t('nav.tools')} onClick={(e) => onContextMenu(e, node.id, 'folder', node.name)} />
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
                activeGenerations={activeGenerations}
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
    const isFileLocked = Boolean(activeGenerations[`file:${node.id}`]);
    const activeClass = isActive ? (structure === 'sequence' ? 'is-canon-active' : 'is-lore-active') : '';
    const isDragging = canDrag && dnd?.dragState?.id === node.id;

    return (
      <div
        key={node.id}
        className={`ws-file-pill ${activeClass} ${isDragging ? 'is-dragging-source' : ''}`}
        style={{ '--depth': depth }}
        onPointerDown={canDrag ? (e) => dnd?.startDrag(e, node) : undefined}
        onClick={() => { if (!dnd?.shouldSuppressClick()) onSelect(node.id); }}
        onContextMenu={(e) => onContextMenu(e, node.id, 'file', node.name)}
      >
        <span className="ws-file-name">{node.name}</span>
        {isFileLocked && <span className="ws-tree-generating-dot" title={t('status.generating')} />}
        {node.isCanon && !isFileLocked && <span className="ws-canon-star">★</span>}
        {SHOW_TREE_DOTS && (
          <DotsButton ariaLabel={t('nav.tools')} onClick={(e) => onContextMenu(e, node.id, 'file', node.name)} />
        )}
      </div>
    );
  });
};

export default FileTreeNodes;