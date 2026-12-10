// B-612 小行星彩蛋：仅在访客主动切到 B-612 世界时启用。
// 1) 在画卷上方叠加一层极轻的动态星尘、微弱闪烁星光、偶发流星，以及跟随指针划过的暖金星屑涟漪；
// 2) 为画中的小王子、玻璃罩玫瑰、小狐狸、双翼飞机与太阳提供可点击的温柔回应（复用 .cat-says 气泡）。
// 离屏、后台或开启「减少动态效果」时自动暂停绘制；切回海边时隐去。
(() => {
  'use strict';

  const figure = document.querySelector('.panorama');
  const img = figure && figure.querySelector('picture img');
  const says = figure && figure.querySelector('.cat-says');
  if (!figure || !img || !says) return;

  const isB612 = () => document.documentElement.dataset.time === 'b612';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const coarse = window.matchMedia('(pointer: coarse)').matches;

  // ---------- 1. 画中可点区域（按 hero-b612-desktop / mobile 原图像素实测） ----------
  const SPOTS = {
    desktop: {
      prince: [640 / 1774, 405 / 887, 765 / 1774, 555 / 887],
      rose:   [768 / 1774, 488 / 887, 822 / 1774, 566 / 887],
      fox:    [1345 / 1774, 695 / 887, 1465 / 1774, 785 / 887],
      plane:  [320 / 1774, 130 / 887, 485 / 1774, 205 / 887],
      sun:    [1265 / 1774, 220 / 887, 1405 / 1774, 340 / 887],
    },
    mobile: {
      prince: [260 / 665, 428 / 887, 355 / 665, 522 / 887],
      rose:   [355 / 665, 468 / 887, 392 / 665, 528 / 887],
      fox:    [432 / 665, 735 / 887, 498 / 665, 795 / 887],
      plane:  [150 / 665, 145 / 887, 218 / 665, 188 / 887],
      sun:    [440 / 665, 305 / 887, 515 / 665, 378 / 887],
    },
  };

  const LABELS = {
    prince: '坐在 B-612 上看日落的小王子',
    rose: '玻璃罩里的玫瑰',
    fox: '花草丛里的小狐狸',
    plane: '夜空里飞过的双翼飞机',
    sun: '云海远方的太阳',
  };

  const LINES = {
    prince: [
      '在这颗很小的星球上，挪一挪椅子就能看四十四次日落。',
      '真正重要的东西，是用眼睛看不见的。',
      '只要你爱上某颗星球上的一朵花，抬头看星空就会觉得很甜。',
      '大人们总是喜欢数字，却很少问起一朵花有多香。',
    ],
    rose: [
      '我有四根小刺，足够保护自己啦。',
      '晚风凉的时候，别忘了帮我盖好玻璃罩。',
      '你在我身上花过那么多时间，我当然是独一无二的。',
    ],
    fox: [
      '如果你驯养了我，我们就彼此需要了。',
      '麦浪原本与我无关，可那片金黄会让我想起你的头发。',
      '只有用心才能看清，本质的东西是看不见的。',
    ],
    plane: [
      '在沙漠修好飞机的那天，有人请我画一只装在盒子里的绵羊。',
      '嘘，盒子里的绵羊已经睡着啦。',
    ],
    sun: [
      '今天你已经看过了几次日落呢？',
      '云海尽头的光，一直都是暖暖的。',
    ],
  };

  const buttons = {};
  const boxes = {};
  const counts = {};
  for (const key of Object.keys(LABELS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `b612-spot b612-spot-${key}`;
    btn.setAttribute('aria-label', LABELS[key]);
    btn.hidden = true;
    figure.appendChild(btn);
    buttons[key] = btn;
    boxes[key] = null;
    counts[key] = 0;
  }

  let hideTimer = 0, said = '', activeKey = '';

  function hideBubble() {
    clearTimeout(hideTimer);
    says.classList.remove('is-shown');
    activeKey = '';
  }

  function rectHits(a, b, pad = 6) {
    return a.left < b.right + pad && a.right + pad > b.left && a.top < b.bottom + pad && a.bottom + pad > b.top;
  }

  function uiObstacles() {
    const f = figure.getBoundingClientRect();
    const list = [];
    for (const sel of ['.masthead-title', '.masthead .lead', '.site-search', '.site-nav', '.sound-dock']) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) list.push({ left: r.left - f.left, top: r.top - f.top, right: r.right - f.left, bottom: r.bottom - f.top });
    }
    const fw = figure.clientWidth;
    list.push({ left: 0, top: 0, right: fw, bottom: 68 });
    return list;
  }

  function positionBubble(rect, key) {
    const fw = figure.clientWidth, fh = figure.clientHeight;
    const w = says.offsetWidth, h = says.offsetHeight;
    const clampX = (x) => Math.min(fw - w - 12, Math.max(12, x));
    const clampY = (y) => Math.min(fh - h - 12, Math.max(72, y));
    const cx = rect.left + rect.width * 0.5 - w / 2;
    const obs = uiObstacles();

    // 按元素特性排候选方向：飞机靠顶就优先下方；小王子面向右且左侧有树冠，优先避开导航与树冠；其余优先正上方/侧方/下方
    const order = key === 'plane'
      ? [[cx, rect.top + rect.height + 10], [rect.left + rect.width + 8, rect.top], [cx, rect.top - h - 8]]
      : key === 'prince'
        ? [
            [cx, rect.top - h - 10],
            [rect.left - w - 16, Math.max(78, rect.top - h * 0.55)],
            [rect.left + rect.width + 78, rect.top + rect.height * 0.12],
            [cx, rect.top + rect.height + 10],
          ]
        : [
            [cx, rect.top - h - 10],
            [rect.left + rect.width + 12, rect.top + rect.height * 0.15],
            [rect.left - w - 12, rect.top + rect.height * 0.15],
            [cx, rect.top + rect.height + 10],
          ];
    let best = [clampX(order[0][0]), clampY(order[0][1])];
    const targetHit = { left: rect.left, top: rect.top, right: rect.left + rect.width, bottom: rect.top + rect.height };
    for (const [rx, ry] of order) {
      const x = clampX(rx), y = clampY(ry);
      const box = { left: x, top: y, right: x + w, bottom: y + h };
      if (!rectHits(box, targetHit, 2) && !obs.some((o) => rectHits(box, o))) { best = [x, y]; break; }
    }
    says.style.left = best[0] + 'px';
    says.style.top = best[1] + 'px';
  }

  function speak(key) {
    const rect = boxes[key];
    if (!rect || !isB612()) return;
    const pool = LINES[key];
    let line = pool[counts[key] % pool.length];
    if (line === said && pool.length > 1) line = pool[(pool.indexOf(line) + 1) % pool.length];
    counts[key]++;
    said = line;
    activeKey = key;
    says.textContent = line;
    positionBubble(rect, key);
    says.classList.remove('is-shown');
    void says.offsetWidth;
    says.classList.add('is-shown');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hideBubble, 3600);
  }

  for (const [key, btn] of Object.entries(buttons)) {
    btn.addEventListener('click', () => speak(key));
  }

  function place() {
    if (!isB612()) {
      for (const key of Object.keys(buttons)) {
        boxes[key] = null;
        buttons[key].hidden = true;
      }
      if (activeKey) hideBubble();
      return;
    }
    const bImg = window.seaTime && window.seaTime.layers && window.seaTime.layers.b612;
    const ref = bImg && bImg.complete && bImg.naturalWidth ? bImg : img;
    if (!ref.complete || !ref.naturalWidth) return;
    const kind = ref.currentSrc.includes('mobile') ? 'mobile' : 'desktop';
    const fw = figure.clientWidth, fh = figure.clientHeight;
    const iw = ref.naturalWidth, ih = ref.naturalHeight;
    const s = Math.max(fw / iw, fh / ih);
    const [px, py] = getComputedStyle(ref).objectPosition.split(' ').map((v) => parseFloat(v) / 100);
    const ox = (fw - iw * s) * px, oy = (fh - ih * s) * py;
    const inView = (r) => (r.left >= -6 && r.top >= 0 && r.left + r.width <= fw + 6 && r.top + r.height <= fh * 0.99 ? r : null);

    for (const [key, [u0, v0, u1, v1]] of Object.entries(SPOTS[kind])) {
      const raw = {
        left: ox + u0 * iw * s, top: oy + v0 * ih * s,
        width: (u1 - u0) * iw * s, height: (v1 - v0) * ih * s,
      };
      const w = Math.max(40, raw.width), h = Math.max(40, raw.height);
      const box = inView({
        left: raw.left - (w - raw.width) / 2, top: raw.top - (h - raw.height) / 2,
        width: w, height: h,
      });
      boxes[key] = box;
      const btn = buttons[key];
      btn.hidden = !box;
      if (box) Object.assign(btn.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px' });
    }
    if (activeKey && says.classList.contains('is-shown')) {
      if (!boxes[activeKey]) hideBubble();
      else positionBubble(boxes[activeKey], activeKey);
    }
  }

  let frameReq = 0;
  const schedulePlace = () => { cancelAnimationFrame(frameReq); frameReq = requestAnimationFrame(place); };
  window.addEventListener('resize', schedulePlace);
  figure.addEventListener('seatime', schedulePlace);
  if (window.seaTime && window.seaTime.layers && window.seaTime.layers.b612) {
    window.seaTime.layers.b612.addEventListener('load', schedulePlace);
  }
  if ('ResizeObserver' in window) new ResizeObserver(schedulePlace).observe(figure);
  new MutationObserver(schedulePlace).observe(document.documentElement, { attributes: true, attributeFilter: ['data-time'] });

  // ---------- 2. 轻量星尘、微风金粉与交互星屑画布 ----------
  if (!window.HTMLCanvasElement) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'b612-layer';
  canvas.setAttribute('aria-hidden', 'true');
  figure.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  let w = 0, h = 0, dpr = 1, stars = [], motes = [], sparks = [], ripples = [], meteor = null;
  let nextMeteor = 3.5, running = false, visible = false, raf = 0, last = 0, b612Strength = 0;
  const rand = (a, b) => a + Math.random() * (b - a);

  function sizeCanvas() {
    const r = figure.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
    w = r.width; h = r.height;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const starWant = coarse ? 20 : 32;
    while (stars.length < starWant) {
      stars.push({
        x: rand(0.04, 0.96) * w, y: rand(0.03, 0.42) * h,
        r: rand(0.7, 1.4), gold: Math.random() < 0.6,
        phase: rand(0, Math.PI * 2), speed: rand(0.8, 1.7), base: rand(0.25, 0.7),
      });
    }
    stars.length = starWant;
    const moteWant = coarse ? 14 : 22;
    while (motes.length < moteWant) {
      motes.push({
        x: rand(0.05, 0.95) * w, y: rand(0.46, 0.88) * h,
        r: rand(0.9, 2.0), vx: rand(8, 22), vy: rand(-4, 3),
        phase: rand(0, Math.PI * 2), a: rand(0.25, 0.68),
      });
    }
    motes.length = moteWant;
  }

  function addSpark(x, y, burst = false) {
    if (!running || b612Strength < 0.2 || sparks.length > 80) return;
    const n = burst ? 12 : 1;
    for (let i = 0; i < n; i++) {
      const ang = rand(0, Math.PI * 2);
      const spd = burst ? rand(18, 52) : rand(4, 16);
      sparks.push({
        x: x + rand(-4, 4), y: y + rand(-4, 4),
        vx: Math.cos(ang) * spd + 8, vy: Math.sin(ang) * spd - 6,
        r: burst ? rand(1.1, 2.3) : rand(0.9, 1.8),
        age: 0, dur: burst ? rand(0.7, 1.2) : rand(0.55, 0.95),
      });
    }
  }

  let lastMove = 0;
  figure.addEventListener('pointermove', (e) => {
    if (!isB612() || !running || e.pointerType !== 'mouse') return;
    const now = performance.now();
    if (now - lastMove < 36) return;
    lastMove = now;
    const r = figure.getBoundingClientRect();
    addSpark(e.clientX - r.left, e.clientY - r.top, false);
  }, { passive: true });

  figure.addEventListener('pointerdown', (e) => {
    if (!isB612() || !running) return;
    const r = figure.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    addSpark(x, y, true);
    ripples.push({ x, y, age: 0, dur: 0.95 });
  }, { passive: true });

  function step(dt, t) {
    const target = (window.seaTime && window.seaTime.weights && window.seaTime.weights[3]) || (isB612() ? 1 : 0);
    b612Strength += (target - b612Strength) * Math.min(1, dt * 4);
    if (meteor) {
      meteor.age += dt;
      if (meteor.age >= meteor.dur) meteor = null;
    } else if (b612Strength > 0.7 && w > 280 && h > 220) {
      nextMeteor -= dt;
      if (nextMeteor <= 0) {
        const toLeft = Math.random() < 0.7;
        const x0 = rand(toLeft ? 0.42 : 0.16, toLeft ? 0.9 : 0.65) * w;
        const y0 = rand(0.05, 0.24) * h;
        const len = rand(110, 185) * Math.min(1.1, Math.max(0.65, w / 1100));
        const ang = toLeft ? Math.PI - rand(0.3, 0.45) : rand(0.3, 0.45);
        meteor = { x0, y0, dx: Math.cos(ang) * len, dy: Math.sin(ang) * len, age: 0, dur: rand(0.75, 1.0) };
        nextMeteor = rand(10, 18);
      }
    }
    for (const m of motes) {
      m.x += m.vx * dt;
      m.y += (m.vy + Math.sin(t * 1.1 + m.phase) * 5) * dt;
      if (m.x > w * 1.04) { m.x = -0.04 * w; m.y = rand(0.46, 0.88) * h; }
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.age += dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.vx *= 0.96; s.vy *= 0.96;
      if (s.age >= s.dur) sparks.splice(i, 1);
    }
    for (let i = ripples.length - 1; i >= 0; i--) {
      ripples[i].age += dt;
      if (ripples[i].age >= ripples[i].dur) ripples.splice(i, 1);
    }
  }

  function draw(t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (b612Strength < 0.01) return;
    for (const s of stars) {
      const tw = 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
      ctx.globalAlpha = s.base * tw * b612Strength;
      ctx.fillStyle = s.gold ? '#ffe9a8' : '#e0e9ff';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }
    for (const m of motes) {
      const pulse = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * 1.5 + m.phase));
      ctx.globalAlpha = m.a * pulse * b612Strength;
      ctx.fillStyle = '#ffe5a3';
      ctx.beginPath(); ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2); ctx.fill();
    }
    if (meteor) {
      const p = meteor.age / meteor.dur;
      const fade = Math.sin(p * Math.PI);
      const hx = meteor.x0 + meteor.dx * p, hy = meteor.y0 + meteor.dy * p;
      const tail = Math.max(0, p - 0.34);
      const tx = meteor.x0 + meteor.dx * tail, ty = meteor.y0 + meteor.dy * tail;
      const g = ctx.createLinearGradient(tx, ty, hx, hy);
      g.addColorStop(0, 'rgba(255, 236, 178, 0)');
      g.addColorStop(0.6, `rgba(255, 236, 178, ${(0.35 * fade * b612Strength).toFixed(3)})`);
      g.addColorStop(1, `rgba(255, 248, 224, ${(0.9 * fade * b612Strength).toFixed(3)})`);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = g; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.globalAlpha = fade * b612Strength;
      ctx.fillStyle = '#fff8dc';
      ctx.beginPath(); ctx.arc(hx, hy, 1.3, 0, Math.PI * 2); ctx.fill();
    }
    for (const r of ripples) {
      const p = r.age / r.dur;
      ctx.globalAlpha = (1 - p) * 0.38 * b612Strength;
      ctx.strokeStyle = '#ffe6a3'; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.arc(r.x, r.y, 4 + p * 34, 0, Math.PI * 2); ctx.stroke();
    }
    for (const s of sparks) {
      const p = s.age / s.dur;
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.85 * b612Strength;
      ctx.fillStyle = '#ffebad';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r * (1 - p * 0.4), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    step(dt, t);
    draw(t);
    if (!isB612() && b612Strength < 0.01 && !sparks.length && !ripples.length) {
      stop();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function update() {
    const active = (isB612() || b612Strength >= 0.01) && visible && !document.hidden && !reduceMotion.matches;
    if (active && !running) { running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
    else if (!active && running) stop();
    if (reduceMotion.matches) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }

  sizeCanvas();
  if ('ResizeObserver' in window) new ResizeObserver(sizeCanvas).observe(figure);
  else addEventListener('resize', sizeCanvas);
  new IntersectionObserver((entries) => { visible = entries[entries.length - 1].isIntersecting; update(); }).observe(figure);
  document.addEventListener('visibilitychange', update);
  reduceMotion.addEventListener('change', update);
  figure.addEventListener('seatime', update);
  new MutationObserver(update).observe(document.documentElement, { attributes: true, attributeFilter: ['data-time'] });
  schedulePlace();
  update();
})();
