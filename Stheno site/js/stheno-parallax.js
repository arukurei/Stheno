/**
 * Stheno Logo Smooth 2D Shift (Люфт без спотворення форми)
 */
document.addEventListener('DOMContentLoaded', () => {
  const logo = document.querySelector('.brand-logo-img');
  if (!logo) return;

  let mouseX = 0;
  let mouseY = 0;
  let isMoving = false;

  // Амплітуда плавного люфту (у пікселях)
  const MAX_SHIFT_PX = 9;

  const updateParallax = () => {
    // Координати від центру екрана (-1 до +1)
    const normX = (mouseX / window.innerWidth) * 2 - 1;
    const normY = (mouseY / window.innerHeight) * 2 - 1;

    const shiftX = (normX * MAX_SHIFT_PX).toFixed(2);
    const shiftY = (normY * MAX_SHIFT_PX).toFixed(2);

    // Тільки чистий зсув по осях X і Y без 3D-нахилів
    logo.style.transform = `translate3d(${shiftX}px, ${shiftY}px, 0)`;
    isMoving = false;
  };

  window.addEventListener('mousemove', (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;

    if (!isMoving) {
      isMoving = true;
      requestAnimationFrame(updateParallax);
    }
  }, { passive: true });

  // Плавне центрування при виході миші за межі екрана
  document.addEventListener('mouseleave', () => {
    logo.style.transition = 'transform 0.4s ease-out';
    logo.style.transform = 'translate3d(0, 0, 0)';
  });

  document.addEventListener('mouseenter', () => {
    logo.style.transition = 'transform 0.15s cubic-bezier(0.25, 0.46, 0.45, 0.94)';
  });
});