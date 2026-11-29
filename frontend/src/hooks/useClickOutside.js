import { useEffect, useRef } from 'react';

/**
 * Вызывает handler при клике (`mousedown`) вне элемента, на который повешен возвращённый ref.
 * @param {(e: MouseEvent) => void} handler
 * @returns {React.MutableRefObject<any>}
 */
export const useClickOutside = (handler) => {
  const ref = useRef(null);
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    const listener = (e) => {
      if (ref.current && !ref.current.contains(e.target)) {
        handlerRef.current?.(e);
      }
    };
    document.addEventListener('mousedown', listener);
    return () => document.removeEventListener('mousedown', listener);
  }, []);

  return ref;
};