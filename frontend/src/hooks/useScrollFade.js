import { useEffect, useRef } from 'react';

/**
 * React-обёртка над SthenoNav.bindScrollFade для управления классами затухания краёв скролла.
 * @param {any[]} [deps]
 * @param {React.MutableRefObject<HTMLElement|null>|null} [externalRef]
 * @param {any} [mountKey]
 * @returns {React.MutableRefObject<any>}
 */
export const useScrollFade = (deps = [], externalRef = null, mountKey = null) => {
  const internalRef = useRef(null);
  const ref = externalRef || internalRef;
  const ctrlRef = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !window.SthenoNav?.bindScrollFade) return undefined;
    const ctrl = window.SthenoNav.bindScrollFade(el);
    ctrlRef.current = ctrl;
    return () => {
      ctrl.destroy();
      if (ctrlRef.current === ctrl) ctrlRef.current = null;
    };
  }, [ref, mountKey]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { ctrlRef.current?.sync(); }, deps);

  return ref;
};