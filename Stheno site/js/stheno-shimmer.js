/**
 * STHENO SHIMMER ENGINE — RETINA READY + BATCH OPTIMIZED (60/120 FPS)
 */
(() => {
  // =========================================================================
  // НАЛАШТУВАННЯ
  // =========================================================================
  const GRID_STEP = 20;             // Відстань між центрами точок (px)
  const BASE_RADIUS = 9.5;          // Розмір кружечка (px)

  const CURVE_SLOPE_START = 1.1;   // Висота старту хвилі ліворуч
  const CURVE_SLOPE_END = -0.1;     // Висота виходу хвилі праворуч
  const CURVE_BEND_POWER = 0.3;     // Сила S-вигину хвилі

  const BUFFER_RADIUS = 0;          // Ширина мертвої зони (px)
  const FADE_ZONE = 0;              // Дистанція плавного розмиття (px)

  const CORNER_LIGHT_RADIUS = 0.7;  // Радіус розсіювання світла від кутків
  const CORNER_LIGHT_POWER = 0.75;  // Потужність світла від кутків

  const MAX_SHIMMER_INTENSITY = 0.28; // Розмах спалаху
  const SHIMMER_SPEED = 1.0;          // Швидкість мерехтіння

  const COLOR_DEEP = [36, 8, 12];     // Базовий темний колір
  const COLOR_PEAK = [120, 26, 42];   // Соковитий корал біля джерел
  const MAX_OPACITY = 0.78;           // Максимальна прозорість

  // =========================================================================
  // РУШІЙ З БАТЧИНГОМ ТА RETINA/4K АДАПТАЦІЄЮ
  // =========================================================================
  let canvas, ctx;
  let width = 0, height = 0;
  let dpr = 1;
  let staticBatches = []; // Корзини статичних точок для єдиного fill()
  let dynamicDots = [];   // Тільки активні мерехтливі точки
  let animId = null;

  const getCorridorY = (x) => {
    const nx = x / width;
    const baseSlope = height * (CURVE_SLOPE_START - nx * (CURVE_SLOPE_START - CURVE_SLOPE_END));
    const sCurve = Math.sin((nx - 0.5) * Math.PI) * (height * CURVE_BEND_POWER);
    return baseSlope + sCurve;
  };

  const getColorString = (intensity) => {
    const r = Math.round(COLOR_DEEP[0] + (COLOR_PEAK[0] - COLOR_DEEP[0]) * intensity);
    const g = Math.round(COLOR_DEEP[1] + (COLOR_PEAK[1] - COLOR_DEEP[1]) * intensity);
    const b = Math.round(COLOR_DEEP[2] + (COLOR_PEAK[2] - COLOR_DEEP[2]) * intensity);
    const alpha = Math.min(MAX_OPACITY, intensity * MAX_OPACITY);
    return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
  };

  const initGrid = () => {
    // 1. АДАПТАЦІЯ ПІД RETINA / 4K
    dpr = Math.min(window.devicePixelRatio || 1, 2); // обмежуємо 2x для балансу чіткості й GPU
    width = window.innerWidth;
    height = window.innerHeight;

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';

    ctx.resetTransform();
    ctx.scale(dpr, dpr); // Контекст масштабується під Retina

    dynamicDots = [];

    // 2. БАТЧИНГ: Створюємо 8 колірних корзин для миттєвого рендерингу статики
    const BATCH_COUNT = 8;
    staticBatches = Array.from({ length: BATCH_COUNT }, (_, i) => ({
      color: getColorString((i + 0.5) / BATCH_COUNT),
      path: new Path2D()
    }));

    const cols = Math.ceil(width / GRID_STEP);
    const rows = Math.ceil(height / GRID_STEP);

    for (let c = 0; c < cols; c++) {
      for (let r = 0; r < rows; r++) {
        const x = c * GRID_STEP + GRID_STEP / 2;
        const y = r * GRID_STEP + GRID_STEP / 2;

        const corridorY = getCorridorY(x);
        const distFromCorridor = Math.abs(y - corridorY);

        if (distFromCorridor <= BUFFER_RADIUS) continue;

        const fadeFactor = FADE_ZONE > 0 ? Math.min(1.0, (distFromCorridor - BUFFER_RADIUS) / FADE_ZONE) : 1.0;

        const normX = x / width;
        const normY = y / height;
        let cornerDist = y < corridorY ? Math.hypot(normX, normY) : Math.hypot(1 - normX, 1 - normY);

        const cornerFactor = Math.max(0.0, 1.0 - (cornerDist / CORNER_LIGHT_RADIUS)) * CORNER_LIGHT_POWER;
        const baseIntensity = fadeFactor * (0.25 + cornerFactor * 0.75);

        if (baseIntensity <= 0.01) continue;

        const shimmerPower = MAX_SHIMMER_INTENSITY * Math.pow(fadeFactor, 1.8) * (0.3 + cornerFactor * 0.7);

        // Якщо точка мерехтить — додаємо в динамічний список
        if (shimmerPower > 0.02) {
          dynamicDots.push({
            x,
            y,
            baseIntensity,
            shimmerPower,
            phase: Math.random() * Math.PI * 2,
            speed: (0.6 + Math.random() * 0.8) * SHIMMER_SPEED
          });
        } else {
          // Якщо статична — додаємо в одну з 8 готових корзин Path2D (батчинг)
          const batchIndex = Math.min(BATCH_COUNT - 1, Math.floor(baseIntensity * BATCH_COUNT));
          staticBatches[batchIndex].path.arc(x, y, BASE_RADIUS, 0, Math.PI * 2);
          staticBatches[batchIndex].path.closePath();
        }
      }
    }
  };

  const render = (time) => {
    ctx.clearRect(0, 0, width, height);
    const t = time * 0.001;

    // 1. БЛИСКАВИЧНИЙ РЕНДЕР СТАТИКИ: Всього 8 викликів fill() замість тисяч!
    for (let i = 0; i < staticBatches.length; i++) {
      ctx.fillStyle = staticBatches[i].color;
      ctx.fill(staticBatches[i].path);
    }

    // 2. РЕНДЕР ДИНАМІЧНИХ МЕРЕХТЛИВИХ ТОЧОК
    for (let i = 0; i < dynamicDots.length; i++) {
      const dot = dynamicDots[i];
      const pulse = Math.sin(t * dot.speed + dot.phase);
      const currentIntensity = Math.max(0.0, Math.min(1.0, dot.baseIntensity + pulse * dot.shimmerPower));

      ctx.fillStyle = getColorString(currentIntensity);
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, BASE_RADIUS, 0, Math.PI * 2);
      ctx.fill();
    }

    animId = requestAnimationFrame(render);
  };

  document.addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style');
    style.innerHTML = 'body::before { display: none !important; }';
    document.head.appendChild(style);

    canvas = document.createElement('canvas');
    canvas.id = 'stheno-shimmer-canvas';
    document.body.prepend(canvas);
    ctx = canvas.getContext('2d', { alpha: true });

    initGrid();
    animId = requestAnimationFrame(render);

    window.addEventListener('resize', () => {
      initGrid();
    }, { passive: true });
  });
})();