// ==========================================
// STHENO SHIMMER ENGINE
// ==========================================
/**
 * 1. Геометрія коридору (S-Curve):
 *    Коридор будується функцією `y = baseSlope + sCurve`, де baseSlope — лінійний нахил
 *    від 1.1 до -0.1 висоти екрана, а sCurve — синусоїда sin((x - 0.5) * PI), що дає S-подібний вигин.
 *
 * 2. Оптимізація пам'яті (Color LUT — Look-Up Table):
 *    Замість генерації 15 000 рядків rgba(...) за секунду на кадрі, усі 100 градацій кольору
 *    попередньо обчислюються в масив COLOR_LUT один раз під час запуску (0% навантаження на Garbage Collector)
 *
 * 3. Оптимізація GPU (Batching):
 *    Статичні точки групуються у 8 кошиків Path2D за яскравістю (всього 8 викликів fill() на кадр
 *    замість 4000 викликів arc/fill). Динамічні точки мерехтять за індивідуальними фазами.
 */
(() => {
  const ENABLED = true;

  //region SETTINGS
  const GRID_STEP = 20;    // Відстань між центрами точок (px)
  const BASE_RADIUS = 9.5; // Розмір кружечка (px)

  const CURVE_SLOPE_START = 1.1; // Висота старту хвилі ліворуч
  const CURVE_SLOPE_END = -0.1;  // Висота виходу хвилі праворуч
  const CURVE_BEND_POWER = 0.3;  // Сила S-вигину хвилі

  const BUFFER_RADIUS = 0; // Ширина мертвої зони (px)
  const FADE_ZONE = 0;     // Дистанція плавного розмиття (px)

  const CORNER_LIGHT_RADIUS = 0.9; // Радіус розсіювання світла від кутків
  const CORNER_LIGHT_POWER = 0.75; // Потужність світла від кутків

  const MAX_SHIMMER_INTENSITY = 0.28; // Розмах спалаху
  const SHIMMER_SPEED = 1.0;          // Швидкість мерехтіння

  const THEME_COLORS = {
    dark: {
      colorDeep: [36, 8, 12],     // Базовий темний колір
      colorPeak: [120, 26, 42],   // Соковитий корал біля джерел
      maxOpacity: 0.78            // Максимальна прозорість
    },
    light: {
      colorDeep: [240, 195, 208], // М'який блідо-рожевий відтінок
      colorPeak: [255, 118, 152], // Світлий корал біля джерел
      maxOpacity: 0.45            // Помірна прозорість для білого фону
    }
  };

  // Предрасчитані таблиці на 101 відтінок для кожної теми (0% навантаження на GC)
  const buildColorLut = ({ colorDeep, colorPeak, maxOpacity }) =>
    Array.from({ length: 101 }, (_, idx) => {
      const intensity = idx / 100;
      const r = Math.round(colorDeep[0] + (colorPeak[0] - colorDeep[0]) * intensity);
      const g = Math.round(colorDeep[1] + (colorPeak[1] - colorDeep[1]) * intensity);
      const b = Math.round(colorDeep[2] + (colorPeak[2] - colorDeep[2]) * intensity);
      const alpha = Math.min(maxOpacity, intensity * maxOpacity);
      return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
    });

  const COLOR_LUTS = {
    dark: buildColorLut(THEME_COLORS.dark),
    light: buildColorLut(THEME_COLORS.light)
  };

  //endregion

  //region INTERNAL
  let canvas, ctx;
  let width = 0, height = 0;
  let dpr = 1;
  let activeLut = COLOR_LUTS.dark;
  let staticBatches = []; // Корзини статичних точок для єдиного fill()
  let dynamicDots = [];   // Тільки активні мерехтливі точки
  let animId = null;
  let resizeTimeout = null;
  //endregion

  //region FUNC
  const getActiveTheme = () =>
    (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');

  const getCorridorY = (x) => {
    const nx = x / width;
    const baseSlope = height * (CURVE_SLOPE_START - nx * (CURVE_SLOPE_START - CURVE_SLOPE_END));
    const sCurve = Math.sin((nx - 0.5) * Math.PI) * (height * CURVE_BEND_POWER);
    return baseSlope + sCurve;
  };

  const getColorString = (intensity) => {
    const index = Math.max(0, Math.min(100, Math.round(intensity * 100)));
    return activeLut[index];
  };

  const syncTheme = () => {
    activeLut = COLOR_LUTS[getActiveTheme()];
    for (let i = 0; i < staticBatches.length; i++) {
      staticBatches[i].color = getColorString(staticBatches[i].intensity);
    }
  };

  const initGrid = () => {
    // RETINA/4K ADAPTATION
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

    // BATCHING: Створюємо 8 колірних корзин для миттєвого рендерингу статики
    const BATCH_COUNT = 8;
    staticBatches = Array.from({ length: BATCH_COUNT }, (_, i) => {
      const intensity = (i + 0.5) / BATCH_COUNT;
      return {
        intensity,
        color: getColorString(intensity),
        path: new Path2D()
      };
    });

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

        if (shimmerPower > 0.02) { // Якщо точка мерехтить — додаємо в динамічний список
          dynamicDots.push({
            x,
            y,
            baseIntensity,
            shimmerPower,
            phase: Math.random() * Math.PI * 2,
            speed: (0.6 + Math.random() * 0.8) * SHIMMER_SPEED
          });
        } else { // Якщо статична — додаємо в одну з 8 готових корзин Path2D (батчинг)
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

    // STATIC RENDERING: Всього 8 викликів fill() замість тисяч!
    for (let i = 0; i < staticBatches.length; i++) {
      ctx.fillStyle = staticBatches[i].color;
      ctx.fill(staticBatches[i].path);
    }

    // RENDERING DYNAMIC FLICKERING POINTS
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
  //endregion

  document.addEventListener('DOMContentLoaded', () => {
    const isExplicitlyDisabled = localStorage.getItem('stheno_shimmer') === 'false';
    if (!ENABLED || isExplicitlyDisabled) return;

    canvas = document.createElement('canvas');
    canvas.id = 'stheno-shimmer-canvas';
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:-1;pointer-events:none;';
    document.body.prepend(canvas);
    ctx = canvas.getContext('2d', { alpha: true });

    syncTheme();
    initGrid();
    animId = requestAnimationFrame(render);

    // Оновлюємо палітру миттєво при зміні теми без перезбірки Path2D
    const themeObserver = new MutationObserver(syncTheme);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme']
    });

    // Debounce: перерахунок сітки виконується через 100 мс після закінчення зміни розміру вікна.
    window.addEventListener('resize', () => {
      if (resizeTimeout) clearTimeout(resizeTimeout);
      resizeTimeout = setTimeout(() => {initGrid()}, 100)
    }, { passive: true });
  });
})();