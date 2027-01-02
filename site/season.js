// 季节小彩蛋：按访客当天的日期，在海景和每页最下面的署名条里加一点季节的东西。叠在插画上的一层透明画布，不挡任何点击。
//   春（3–5 月）：偶尔飘过几片花瓣，夜里少一些
//   夏（6–8 月）：黄昏和夜里，海面和花丛上有萤火虫一明一暗
//   秋（9–11 月）：几片落叶打着旋飘下来
//   冬（12–2 月）：细细的雪，夜里最亮
// 海景不在屏幕上、页面切到后台、或系统开了「减少动态效果」时停下。地址后面加 ?season=winter 等可以预览别的季节。
(() => {
  'use strict';

  if (!window.HTMLCanvasElement) return;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const coarse = matchMedia('(pointer: coarse)').matches;

  const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
  const asked = new URLSearchParams(location.search).get('season');
  const month = new Date().getMonth() + 1;
  const season = SEASONS.includes(asked) ? asked
    : month >= 3 && month <= 5 ? 'spring' : month >= 6 && month <= 8 ? 'summer' : month >= 9 && month <= 11 ? 'autumn' : 'winter';

  // small：署名条很矮，东西小一号、落得慢一点，也相对密一点
  function fall(figure, small) {
  const K = small ? 0.62 : 1;
  // 每个季节在白天、黄昏、夜晚的浓淡（0 = 不出现），切换时间时慢慢过渡
  const STRENGTH = {
    spring: { day: 1, dusk: 0.8, night: 0.35 },
    summer: { day: 0, dusk: 0.55, night: 1 },
    autumn: { day: 1, dusk: 1, night: 0.6 },
    winter: { day: 0.75, dusk: 0.9, night: 1 },
  }[season];
  // 同时在画面里的数量：按画面面积算，手机上少一些
  const DENSITY = { spring: 38, summer: 16, autumn: 26, winter: 130 }[season] * (small ? 3.5 : 1);

  const canvas = document.createElement('canvas');
  canvas.className = 'season-layer';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.dataset.season = season;
  figure.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  let w = 0, h = 0, dpr = 1, items = [], strength = 0, running = false, visible = false, raf = 0, last = 0, sized = false;
  let artX = 1, firefly = null, sprites = null; // 预先画好的小图
  const rand = (a, b) => a + Math.random() * (b - a);

  const LEAF_COLORS = ['#dd8a35', '#c95f43', '#e3b54a', '#b96d38', '#a8873c'];
  const PETALS = [[346, 84], [350, 80], [340, 86], [354, 83]]; // 色相、亮度

  // 花瓣、落叶、雪都先画成一张小图，飘的时候只贴图：可以画得细，又不费力
  const SIZE = 72;
  const tile = (paint) => {
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    const g = c.getContext('2d');
    g.translate(SIZE / 2, SIZE / 2);
    paint(g, SIZE / 2 - 4);
    return c;
  };
  // 花瓣：尖端一个小缺口，根部颜色深、边缘透白，像水彩晕开
  const petal = ([hue, light], night) => tile((g, r) => {
    const l = night ? light - 20 : light;
    const fill = g.createRadialGradient(0, r * 0.95, r * 0.1, 0, 0, r * 1.5);
    fill.addColorStop(0, `hsl(${hue} 72% ${l - 12}%)`);
    fill.addColorStop(0.5, `hsl(${hue} 76% ${l}%)`);
    fill.addColorStop(1, `hsl(${hue} 80% ${Math.min(97, l + 8)}%)`);
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(0, r);
    g.bezierCurveTo(-r * 0.95, r * 0.35, -r * 0.8, -r * 0.8, -r * 0.2, -r);
    g.quadraticCurveTo(-r * 0.04, -r * 0.84, 0, -r * 0.72);
    g.quadraticCurveTo(r * 0.04, -r * 0.84, r * 0.2, -r);
    g.bezierCurveTo(r * 0.8, -r * 0.8, r * 0.95, r * 0.35, 0, r);
    g.fill();
    g.strokeStyle = `hsl(${hue} 60% ${l - 14}% / .28)`; g.lineWidth = 1.4; g.lineCap = 'round';
    for (const k of [-0.28, 0, 0.28]) { g.beginPath(); g.moveTo(0, r * 0.8); g.quadraticCurveTo(k * r * 0.7, 0, k * r * 1.2, -r * 0.45); g.stroke(); }
  });
  // 落叶：一半受光一半背光，中间一根叶脉
  const leaf = (color, night) => tile((g, r) => {
    const shape = () => { g.beginPath(); g.moveTo(0, -r); g.bezierCurveTo(r * 0.75, -r * 0.45, r * 0.6, r * 0.45, 0, r * 0.82); g.bezierCurveTo(-r * 0.6, r * 0.45, -r * 0.75, -r * 0.45, 0, -r); };
    shape(); g.fillStyle = color; g.fill();
    g.save(); shape(); g.clip();
    const sun = g.createLinearGradient(-r * 0.7, -r * 0.4, r * 0.7, r * 0.4);
    sun.addColorStop(0, 'rgba(255, 236, 170, .55)'); sun.addColorStop(0.5, 'rgba(255, 236, 170, 0)'); sun.addColorStop(1, 'rgba(110, 40, 20, .32)');
    g.fillStyle = sun; g.fillRect(-r, -r, r * 2, r * 2);
    if (night) { g.fillStyle = 'rgba(24, 30, 66, .42)'; g.fillRect(-r, -r, r * 2, r * 2); }
    g.restore();
    g.strokeStyle = 'rgba(90, 45, 20, .4)'; g.lineWidth = 1.6; g.lineCap = 'round';
    g.beginPath(); g.moveTo(0, -r * 0.75); g.lineTo(0, r); g.stroke();
    g.lineWidth = 1;
    for (const y of [-0.3, 0.05, 0.4]) for (const s of [-1, 1]) { g.beginPath(); g.moveTo(0, r * y); g.lineTo(s * r * 0.34, r * (y - 0.24)); g.stroke(); }
  });
  // 雪：软边的小绒球；白天外圈带一点点天蓝，落在白云上也看得见
  const snow = (night) => tile((g, r) => {
    const soft = g.createRadialGradient(0, 0, 0, 0, 0, r);
    soft.addColorStop(0, 'rgba(255, 255, 255, 1)');
    soft.addColorStop(0.34, 'rgba(255, 255, 255, .95)');
    soft.addColorStop(0.62, night ? 'rgba(214, 226, 255, .32)' : 'rgba(120, 168, 208, .42)');
    soft.addColorStop(1, night ? 'rgba(200, 216, 255, 0)' : 'rgba(120, 168, 208, 0)');
    g.fillStyle = soft; g.fillRect(-r, -r, r * 2, r * 2);
  });
  function makeSprites() {
    if (sprites) return;
    const kinds = { spring: [PETALS, petal], autumn: [LEAF_COLORS, leaf], winter: [[0], (_, night) => snow(night)] }[season];
    sprites = [false, true].map((night) => kinds[0].map((k) => kinds[1](k, night)));
  }
  function makeFirefly() {
    if (firefly) return;
    const size = 64, r = size / 2;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, 'rgba(250, 255, 190, 1)');
    grad.addColorStop(0.18, 'rgba(225, 245, 120, .85)');
    grad.addColorStop(1, 'rgba(200, 240, 90, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    firefly = c;
  }
  const timeNow = () => document.documentElement.dataset.time || 'day';

  function size() {
    if (!running && (reduceMotion.matches || (timeNow() === 'b612' && strength < 0.005))) {
      sized = false;
      return;
    }
    const r = figure.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
    w = r.width; h = r.height;
    if (small) artX = (parseFloat(getComputedStyle(figure).backgroundPositionX) || 0) / 100;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    sized = true;
    if (season === 'summer') makeFirefly();
    else makeSprites();
    const want = Math.round(DENSITY * Math.min(1.6, (w * h) / (1440 * 900)) * (coarse ? 0.7 : 1)) + 4;
    while (items.length < want) items.push(spawn(true));
    items.length = want;
  }
  function releaseCanvas() {
    if (canvas.width || canvas.height) {
      canvas.width = 0; canvas.height = 0;
    }
    sized = false;
  }

  // 一片新的：开场时撒满整个画面，之后从上方（萤火虫在下半部分）补进来
  function spawn(anywhere) {
    const p = { x: rand(-0.05, 1.05) * w, y: anywhere ? rand(0, 1) * h : rand(-0.12, -0.02) * h, phase: rand(0, Math.PI * 2), age: 0 };
    // z 是远近：近处的大、快、淡一点，远处的小、慢
    const z = 0.55 + Math.pow(Math.random(), 1.7) * 0.95;
    Object.assign(p, { z, kind: Math.floor(Math.random() * 64), rock: rand(0.35, 0.8), tilt: rand(0, Math.PI * 2), a: z > 1.25 ? 0.72 : rand(0.8, 1) });
    if (season === 'winter') Object.assign(p, { r: rand(5, 8.4) * z, vy: rand(15, 24) * z, sway: rand(5, 12), swaySpeed: rand(0.25, 0.6) });
    if (season === 'spring') Object.assign(p, { r: rand(8.5, 11.5) * z, vy: rand(17, 25) * z, vx: rand(5, 13), sway: rand(10, 20), swaySpeed: rand(0.45, 0.85), spin: rand(-0.45, 0.45), flip: rand(0.5, 1.15) });
    if (season === 'autumn') Object.assign(p, { r: rand(10, 14) * z, vy: rand(20, 30) * z, vx: rand(-4, 8), sway: rand(14, 26), swaySpeed: rand(0.5, 0.9), spin: rand(-0.5, 0.5), flip: rand(0.45, 1) });
    if (season === 'summer') Object.assign(p, { x: rand(0.05, 0.95) * w, y: rand(0.45, 0.92) * h, r: rand(1.4, 2.6), vx: rand(-8, 8), vy: rand(-6, 6),
      blink: rand(0.6, 1.4), wander: rand(0.4, 1.1) });
    p.r *= K; p.vy *= K;
    return p;
  }

  // 一阵一阵的微风：几个很慢的波叠在一起，不会突然变向。鼠标划过会轻轻带动附近的空气
  let breeze = 0;
  const wind = (t) => 9 * Math.sin(t * 0.17) + 6 * Math.sin(t * 0.41 + 1.7) + breeze;
  if (!coarse) addEventListener('pointermove', (e) => {
    if (running) breeze = Math.max(-46, Math.min(46, breeze + e.movementX * 0.12));
  }, { passive: true });

  function step(dt, t) {
    breeze *= Math.exp(-dt * 1.1);
    const blow = season === 'summer' ? 0 : wind(t);
    for (let i = 0; i < items.length; i++) {
      const p = items[i];
      p.age += dt;
      if (season === 'summer') {
        p.vx += Math.sin(t * p.wander + p.phase) * 6 * dt; p.vy += Math.cos(t * p.wander * 0.8 + p.phase) * 6 * dt;
        p.vx = Math.max(-12, Math.min(12, p.vx)); p.vy = Math.max(-9, Math.min(9, p.vy));
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.x < 0 || p.x > w || p.y < h * 0.38 || p.y > h * 0.96) items[i] = spawn(true);
        continue;
      }
      p.y += p.vy * dt;
      p.x += ((p.vx || 0) + blow * p.z + Math.cos(t * p.swaySpeed + p.phase) * p.sway) * K * dt;
      if (p.y > h * 1.05) items[i] = spawn(false);
      else if (p.x < -40) p.x = w + 30; // 被风吹出去的从另一边飘回来
      else if (p.x > w + 40) p.x = -30;
    }
  }

  // 署名条里的灯塔：夜里灯光慢慢地一明一暗（灯在 1640×264 的画里的位置，画按 cover 铺）
  let lampOn = 0;
  function lamp(t) {
    lampOn += ((timeNow() === 'night' ? 1 : 0) - lampOn) * 0.02;
    if (lampOn < 0.01) return;
    const k = Math.max(w / 1640, h / 264);
    const x = (w - 1640 * k) * artX + 1162 * k, y = (h - 264 * k) / 2 + 66 * k, r = 92 * k * (1 + 0.1 * Math.sin(t * 0.8));
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, 'rgba(255, 226, 150, .85)'); glow.addColorStop(0.25, 'rgba(255, 206, 120, .34)'); glow.addColorStop(1, 'rgba(255, 190, 110, 0)');
    ctx.globalAlpha = lampOn * (0.42 + 0.4 * Math.sin(t * 0.8));
    ctx.fillStyle = glow; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = 1;
  }

  function draw(t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (small) lamp(t);
    if (strength < 0.01) return;
    const night = timeNow() === 'night';
    const sheet = sprites && sprites[night ? 1 : 0];
    for (const p of items) {
      // 刚出现的先淡入，免得突然冒出来
      const fade = Math.min(1, p.age / 1.6) * strength;
      const low = Math.max(0, Math.min(1, (h * 1.04 - p.y) / (h * 0.16))); // 快到底时化开，不是一刀切掉
      if (season === 'winter') {
        ctx.globalAlpha = p.a * fade * low;
        ctx.drawImage(sheet[0], p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
      } else if (season === 'summer') {
        const glow = 0.5 + 0.5 * Math.sin(t * p.blink * 2.2 + p.phase);
        ctx.globalAlpha = fade * (0.15 + 0.85 * glow * glow);
        const rad = p.r * 6;
        ctx.drawImage(firefly, p.x - rad, p.y - rad, rad * 2, rad * 2);
      } else {
        // 像真的花瓣那样左右摇着落：慢慢转向，翻面时只变窄，不会突然翻过去
        const turn = p.tilt + t * p.spin + Math.sin(t * p.rock + p.phase) * 0.7;
        const face = Math.sqrt(0.07 + 0.93 * Math.cos(t * p.flip + p.phase) ** 2);
        const c = Math.cos(turn) * dpr, s = Math.sin(turn) * dpr;
        ctx.setTransform(c * face, s * face, -s, c, p.x * dpr, p.y * dpr);
        ctx.globalAlpha = p.a * fade * low * 0.94;
        ctx.drawImage(sheet[p.kind % sheet.length], -p.r, -p.r, p.r * 2, p.r * 2);
      }
    }
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const cur = timeNow();
    const target = STRENGTH[cur] || 0;
    const rate = cur === 'b612' ? 1.8 : 0.8;
    strength += (target - strength) * Math.min(1, dt * rate); // 换时间时一两秒内慢慢变浓或变淡
    if (cur === 'b612' && strength < 0.005) {
      strength = 0;
      running = false;
      releaseCanvas();
      return;
    }
    raf = requestAnimationFrame(frame);
    const t = now / 1000;
    step(dt, t);
    draw(t);
  }

  function update() {
    const b612Done = timeNow() === 'b612' && strength < 0.005;
    const run = visible && !document.hidden && !reduceMotion.matches && !b612Done;
    if (run && !running) {
      running = true;
      if (!sized) size();
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else if (!run && running) { running = false; cancelAnimationFrame(raf); }
    if (reduceMotion.matches || b612Done) releaseCanvas();
  }

  strength = STRENGTH[timeNow()] || 0;
  if ('ResizeObserver' in window) new ResizeObserver(() => { if (sized) size(); }).observe(figure);
  else addEventListener('resize', () => { if (sized) size(); });
  // 页面刚打开的一两秒留给插画和标题的浮现动画，之后浏览器空闲时再开始飘（每片本来就是淡入的）
  const begin = () => new IntersectionObserver((entries) => { visible = entries[entries.length - 1].isIntersecting; update(); }).observe(figure);
  let waiting = true;
  const later = () => {
    if (!waiting) return;
    waiting = false;
    setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(begin, { timeout: 1000 }) : begin()), Math.max(0, 1600 - performance.now()));
  };
  if (document.readyState === 'complete') later();
  else { addEventListener('load', later, { once: true }); setTimeout(later, 4000); }
  document.addEventListener('visibilitychange', update);
  reduceMotion.addEventListener('change', update);
  new MutationObserver(update).observe(document.documentElement, { attributes: true, attributeFilter: ['data-time'] });
  }

  const scene = document.querySelector('.panorama');
  if (scene) fall(scene, false);

  // 署名条：快滑到时才标上季节，这时才下载那一张画（styles.css 的 .profile-art）
  const art = document.querySelector('body:not(.is-about) .profile-art');
  if (art && 'IntersectionObserver' in window) {
    const near = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      near.disconnect();
      art.dataset.season = season;
      fall(art, true);
    }, { rootMargin: '700px 0px' });
    near.observe(art);
  }
})();
