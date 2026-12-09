/**
 * Neve suave em <canvas>, respeitando prefers-reduced-motion.
 * Pausa quando a aba está oculta para economizar bateria.
 */
export function startSnow(canvas) {
  if (!canvas || typeof canvas.getContext !== 'function') return () => {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  let flakes = [];
  let width = 0;
  let height = 0;
  let frame = 0;
  let last = 0;
  let running = false;

  const makeFlake = (randomY = true) => ({
    x: Math.random() * width,
    y: randomY ? Math.random() * height : -10,
    r: 0.8 + Math.random() * 2.4,
    speed: 12 + Math.random() * 30,
    drift: 6 + Math.random() * 14,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.35 + Math.random() * 0.5,
  });

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const target = Math.round(Math.min(140, (width * height) / 11000));
    while (flakes.length < target) flakes.push(makeFlake());
    flakes.length = target;
    if (!running) drawFrame();
  };

  const drawFrame = () => {
    ctx.clearRect(0, 0, width, height);
    for (const f of flakes) {
      ctx.beginPath();
      ctx.fillStyle = `rgba(255, 255, 255, ${f.alpha})`;
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const tick = (now) => {
    if (!running) return;
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    for (const f of flakes) {
      f.phase += dt;
      f.y += f.speed * dt;
      f.x += Math.sin(f.phase) * f.drift * dt;
      if (f.y > height + 10) Object.assign(f, makeFlake(false));
      if (f.x > width + 10) f.x = -10;
      if (f.x < -10) f.x = width + 10;
    }
    drawFrame();
    frame = requestAnimationFrame(tick);
  };

  const start = () => {
    if (running || (motionQuery && motionQuery.matches) || document.hidden) return;
    running = true;
    last = 0;
    frame = requestAnimationFrame(tick);
  };

  const stop = () => {
    running = false;
    cancelAnimationFrame(frame);
  };

  const onMotionChange = () => {
    if (motionQuery.matches) {
      stop();
      drawFrame(); // mantém uma neve estática, sem movimento
    } else {
      start();
    }
  };

  const onVisibility = () => (document.hidden ? stop() : start());

  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', onVisibility);
  motionQuery?.addEventListener?.('change', onMotionChange);

  resize();
  start();

  return () => {
    stop();
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVisibility);
    motionQuery?.removeEventListener?.('change', onMotionChange);
  };
}
