/** STHENO LOGO PARALLAX */
(() => {
  const logo = document.querySelector('.brand-logo-img');
  if (!logo) return;

  const MAX_SHIFT = 9; // Амплітуда зміщення (у пікселях)
  let mouseX = 0, mouseY = 0;
  let isMoving = false;

  const update = () => {
    const shiftX = ((mouseX / window.innerWidth) * 2 - 1) * MAX_SHIFT;
    const shiftY = ((mouseY / window.innerHeight) * 2 - 1) * MAX_SHIFT;

    logo.style.transform = `translate3d(${shiftX}px, ${shiftY}px, 0)`;
    isMoving = false;
  };

  window.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;

    if (!isMoving) { isMoving = true; requestAnimationFrame(update); }
  }, { passive: true });

  // Плавне повернення до центру
  document.addEventListener('mouseleave', () => {
    logo.style.transition = 'transform 0.4s ease-out';
    logo.style.transform = 'translate3d(0, 0, 0)';
  });

  document.addEventListener('mouseenter', () => { logo.style.transition = 'none'; });
})();