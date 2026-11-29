import { useEffect } from 'react';

const MAX_SHIFT_PX = 9;

/**
 * Подключает параллакс-смещение логотипа по движению мыши с троттлингом через requestAnimationFrame.
 * @param {React.RefObject<HTMLElement>} logoRef
 */
export const useLogoParallax = (logoRef) => {
  useEffect(() => {
    const logo = logoRef?.current;
    if (!logo) return undefined;

    let mouseX = 0;
    let mouseY = 0;
    let rafId = null;

    const update = () => {
      rafId = null;
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      const shiftX = ((mouseX / w) * 2 - 1) * MAX_SHIFT_PX;
      const shiftY = ((mouseY / h) * 2 - 1) * MAX_SHIFT_PX;
      logo.style.transform = `translate3d(${shiftX}px, ${shiftY}px, 0)`;
    };

    const onMouseMove = (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
      if (rafId === null) {
        rafId = requestAnimationFrame(update);
      }
    };

    const onMouseLeave = () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      logo.style.transition = 'transform 0.4s ease-out';
      logo.style.transform = 'translate3d(0, 0, 0)';
    };

    const onMouseEnter = () => {
      logo.style.transition = 'none';
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    document.addEventListener('mouseleave', onMouseLeave);
    document.addEventListener('mouseenter', onMouseEnter);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseleave', onMouseLeave);
      document.removeEventListener('mouseenter', onMouseEnter);
    };
  }, [logoRef]);
};