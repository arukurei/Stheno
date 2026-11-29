import { useState, useEffect, useRef, useCallback } from 'react';

const DRAG_THRESHOLD_PX = 6;

/**
 * Проверяет, допустим ли сброс узла sourceId в папку targetId ("" означает корень раздела).
 * @param {string} sourceId
 * @param {'file'|'folder'} sourceType
 * @param {string|null|undefined} targetId
 * @returns {boolean}
 */
export const isValidDropTarget = (sourceId, sourceType, targetId) => {
  if (targetId === null || targetId === undefined) return false;

  const parts = sourceId.split('/');
  const currentParent = parts.length > 2 ? parts.slice(0, -1).join('/') : '';

  if (targetId === currentParent) return false;
  if (sourceType === 'folder' && targetId !== '') {
    if (targetId === sourceId || targetId.startsWith(`${sourceId}/`)) return false;
  }
  return true;
};

/**
 * Хук перетаскивания узлов дерева файлов на Pointer Events.
 * @param {{ enabled: boolean, onMove: (sourceId: string, targetId: string) => void }} options
 */
export const useTreeDragAndDrop = ({ enabled, onMove }) => {
  const [dragState, setDragState] = useState(null);
  const pendingRef = useRef(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  const cleanupDrag = useCallback(() => {
    pendingRef.current = null;
    document.body.classList.remove('is-tree-dragging');
    setDragState(null);
  }, []);

  useEffect(() => {
    if (!enabled) {
      cleanupDrag();
      return undefined;
    }

    const handleMove = (e) => {
      const pending = pendingRef.current;
      if (!pending) return;

      if (!pending.active) {
        if (Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY) < DRAG_THRESHOLD_PX) {
          return;
        }
        pending.active = true;
        document.body.classList.add('is-tree-dragging');
      }

      const elUnder = document.elementFromPoint(e.clientX, e.clientY);
      const folderEl = elUnder?.closest('[data-drop-folder]');
      const rootEl = elUnder?.closest('[data-drop-root]');
      const rawTarget = folderEl ? folderEl.getAttribute('data-drop-folder') : (rootEl ? '' : null);
      const dropTargetId = isValidDropTarget(pending.id, pending.type, rawTarget) ? rawTarget : null;

      pending.dropTargetId = dropTargetId;
      setDragState({
        id: pending.id,
        type: pending.type,
        name: pending.name,
        x: e.clientX,
        y: e.clientY,
        dropTargetId,
      });
    };

    const handleUp = () => {
      const pending = pendingRef.current;
      if (!pending) return;

      const wasActive = pending.active;
      const { id, dropTargetId } = pending;
      cleanupDrag();

      if (wasActive) {
        suppressClickRef.current = true;
        clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = setTimeout(() => {
          suppressClickRef.current = false;
        }, 50);
        if (dropTargetId !== null) onMoveRef.current?.(id, dropTargetId);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') cleanupDrag();
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(suppressTimerRef.current);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled, cleanupDrag]);

  const startDrag = useCallback((e, node) => {
    if (!enabled || e.button !== 0 || e.target.closest('.ws-add-file-btn, .ws-item-dots-btn')) return;
    pendingRef.current = {
      id: node.id,
      type: node.type,
      name: node.name,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      dropTargetId: null,
    };
  }, [enabled]);

  const shouldSuppressClick = useCallback(() => suppressClickRef.current, []);

  return { dragState, startDrag, shouldSuppressClick };
};