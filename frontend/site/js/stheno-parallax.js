// ==========================================
// STHENO LOGO PARALLAX
// ==========================================
(() => {
  const logos = document.querySelectorAll('.brand-logo-img');
  if (!logos.length) return;

  const MAX_SHIFT = 9; // Maximum shift amplitude in pixels
  let mouseX = 0, mouseY = 0;
  let isMoving = false;

  const update = () => {
    const shiftX = ((mouseX / window.innerWidth) * 2 - 1) * MAX_SHIFT;
    const shiftY = ((mouseY / window.innerHeight) * 2 - 1) * MAX_SHIFT;
    const transformVal = `translate3d(${shiftX}px, ${shiftY}px, 0)`;

    logos.forEach((logo) => { logo.style.transform = transformVal; });
    isMoving = false;
  };

  /** Track mouse movement and throttle updates using requestAnimationFrame */
  window.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;

    if (!isMoving) { isMoving = true; requestAnimationFrame(update); }
  }, { passive: true });

  /** Плавне повернення до центру */
  document.addEventListener('mouseleave', () => {
    logos.forEach((logo) => {
      logo.style.transition = 'transform 0.4s ease-out';
      logo.style.transform = 'translate3d(0, 0, 0)';
    });
  });

  /** Remove transition on mouse enter for instant tracking response */
  document.addEventListener('mouseenter', () => {
    logos.forEach((logo) => { logo.style.transition = 'none'; });
  });
})();