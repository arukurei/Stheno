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
 * Вычисляет целевой 1-based индекс при вставке главы до или после целевого элемента.
 * @param {number} sourceIndex
 * @param {number} targetIndex
 * @param {'before'|'after'} position
 * @returns {number|null}
 */
export const computeSequenceDropIndex = (sourceIndex, targetIndex, position) => {
  if (!Number.isInteger(sourceIndex) || !Number.isInteger(targetIndex)) return null;
  let nextIdx = position === 'before' ? targetIndex : targetIndex + 1;
  if (sourceIndex < nextIdx) nextIdx -= 1;
  return nextIdx === sourceIndex ? null : nextIdx;
};

/**
 * Хук перетаскивания узлов дерева на Pointer Events (иерархия wiki и перестановка глав sequence).
 * @param {{
 *   enabled: boolean,
 *   mode?: 'wiki'|'sequence',
 *   onMove?: (sourceId: string, targetId: string) => void,
 *   onReorder?: (sourceId: string, targetIndex: number) => void
 * }} options
 */
export const useTreeDragAndDrop = ({ enabled, mode = 'wiki', onMove, onReorder }) => {
  const [dragState, setDragState] = useState(null);
  const pendingRef = useRef(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef(null);
  const onMoveRef = useRef(onMove);
  const onReorderRef = useRef(onReorder);
  onMoveRef.current = onMove;
  onReorderRef.current = onReorder;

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

      if (mode === 'sequence') {
        const seqEl = elUnder?.closest('[data-seq-chapter-id]');
        let seqTargetId = null;
        let seqPosition = null;
        let seqTargetIndex = null;

        if (seqEl) {
          const candId = seqEl.getAttribute('data-seq-chapter-id');
          const candIdx = Number(seqEl.getAttribute('data-seq-chapter-index'));
          if (candId && candId !== pending.id && Number.isInteger(candIdx)) {
            const rect = seqEl.getBoundingClientRect();
            const pos = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
            const computedIdx = computeSequenceDropIndex(pending.sourceIndex, candIdx, pos);
            if (computedIdx !== null) {
              seqTargetId = candId;
              seqPosition = pos;
              seqTargetIndex = computedIdx;
            }
          }
        }

        pending.seqTargetIndex = seqTargetIndex;
        setDragState({
          id: pending.id,
          type: pending.type,
          name: pending.name,
          x: e.clientX,
          y: e.clientY,
          dropTargetId: null,
          seqTargetId,
          seqPosition,
          seqTargetIndex,
        });
        return;
      }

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
      const { id, dropTargetId, seqTargetIndex } = pending;
      cleanupDrag();

      if (wasActive) {
        suppressClickRef.current = true;
        clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = setTimeout(() => {
          suppressClickRef.current = false;
        }, 50);
        if (mode === 'sequence') {
          if (seqTargetIndex !== null && seqTargetIndex !== undefined) {
            onReorderRef.current?.(id, seqTargetIndex);
          }
        } else if (dropTargetId !== null) {
          onMoveRef.current?.(id, dropTargetId);
        }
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
  }, [enabled, mode, cleanupDrag]);

  const startDrag = useCallback((e, node) => {
    if (!enabled || e.button !== 0 || e.target.closest('.ws-add-file-btn, .ws-item-dots-btn')) return;
    pendingRef.current = {
      id: node.id,
      type: node.type,
      name: node.name,
      sourceIndex: node.index ?? null,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      dropTargetId: null,
      seqTargetIndex: null,
    };
  }, [enabled]);

  const shouldSuppressClick = useCallback(() => suppressClickRef.current, []);

  return { dragState, startDrag, shouldSuppressClick };
};