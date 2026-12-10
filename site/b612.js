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

  let hoverKey = '';
  const buttons = {};
  const boxes = {};
  const counts = {};
  for (const key of Object.keys(LABELS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `b612-spot b612-spot-${key}`;
    btn.setAttribute('aria-label', LABELS[key]);
    btn.hidden = true;
    btn.addEventListener('pointerenter', () => { hoverKey = key; });
    btn.addEventListener('pointerleave', () => { if (hoverKey === key) hoverKey = ''; });
    btn.addEventListener('focus', () => { hoverKey = key; });
    btn.addEventListener('blur', () => { if (hoverKey === key) hoverKey = ''; });
    figure.appendChild(btn);
    buttons[key] = btn;
    boxes[key] = null;
    counts[key] = 0;
  }

  const hintEl = document.createElement('p');
  hintEl.className = 'b612-hint';
  hintEl.setAttribute('aria-hidden', 'true');
  hintEl.textContent = '✦ 轻点小王子与伙伴们，划夜空也有星屑';
  figure.appendChild(hintEl);
  let hintTimer = 0, hintHideTimer = 0, hinted = false;
  function dismissHint() {
    clearTimeout(hintTimer);
    clearTimeout(hintHideTimer);
    hintEl.classList.remove('is-shown');
  }
  function scheduleHint() {
    if (!isB612()) { dismissHint(); return; }
    if (hinted || reduceMotion.matches) return;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      if (!isB612() || hinted) return;
      hinted = true;
      hintEl.classList.add('is-shown');
      clearTimeout(hintHideTimer);
      hintHideTimer = setTimeout(dismissHint, 5200);
    }, 1500);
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
    dismissHint();
    const cx = rect.left + rect.width * 0.5, cy = rect.top + rect.height * 0.5;
    if (key === 'rose') {
      addSpark(cx, cy - 4, { count: 9, vy: -18, spread: 24, colors: ['#ffb9c8', '#ffe6a8'] });
      ripples.push({ x: cx, y: cy, age: 0, dur: 1.05, maxR: 38, color: '#ffc4d0' });
    } else if (key === 'sun') {
      ripples.push({ x: cx, y: cy, age: 0, dur: 1.4, maxR: Math.max(rect.width, 62) * 1.1, color: '#ffe599' });
      addSpark(cx, cy, { count: 8, vy: -4, spread: 34, colors: ['#ffe8a8', '#fff4cc'] });
    } else if (key === 'plane') {
      for (let i = 0; i < 6; i++) {
        addSpark(cx - 10 + i * 11, cy + i * 3, { count: 1, vx: 22, vy: -4, spread: 8, colors: ['#fff4cc'] });
      }
      ripples.push({ x: cx, y: cy, age: 0, dur: 0.95, maxR: 34, color: '#ffe6a3' });
    } else {
      addSpark(cx, cy, { count: 7, vy: -10, spread: 26, colors: ['#ffebad', '#ffe098'] });
      ripples.push({ x: cx, y: cy, age: 0, dur: 1.0, maxR: 38, color: '#ffe6a3' });
    }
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
    figure.dispatchEvent(new CustomEvent('b612-chime', { detail: key }));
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

    // 同步场景几何锚点给星夜特效画布（日晕、玫瑰微光、绕星金色风带与云海反射）
    const pt = (u, v) => ({ x: ox + u * iw * s, y: oy + v * ih * s });
    anchors = kind === 'mobile'
      ? { sun: pt(478 / 665, 341 / 887), sunR: (38 / 887) * ih * s, rose: pt(374 / 665, 495 / 887), planet: pt(320 / 665, 610 / 887), ribbonR: (185 / 665) * iw * s, horizonY: oy + (415 / 887) * ih * s }
      : { sun: pt(1335 / 1774, 280 / 887), sunR: (70 / 887) * ih * s, rose: pt(795 / 1774, 523 / 887), planet: pt(685 / 1774, 645 / 887), ribbonR: (360 / 1774) * iw * s, horizonY: oy + (412 / 887) * ih * s };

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

  let w = 0, h = 0, dpr = 1, stars = [], heroStars = [], motes = [], streams = [], mists = [], sparks = [], ripples = [], trail = [], meteor = null;
  let anchors = null;
  let nextMeteor = 1.8, running = false, visible = false, raf = 0, last = 0, b612Strength = 0;
  const rand = (a, b) => a + Math.random() * (b - a);

  function sizeCanvas() {
    const r = figure.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
    w = r.width; h = r.height;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const starWant = coarse ? 22 : 34;
    while (stars.length < starWant) {
      stars.push({
        x: rand(0.03, 0.97) * w, y: rand(0.03, 0.42) * h,
        r: rand(0.55, 1.15), gold: Math.random() < 0.62,
        phase: rand(0, Math.PI * 2), speed: rand(0.9, 1.8), base: rand(0.24, 0.72),
      });
    }
    stars.length = starWant;
    const heroWant = coarse ? 6 : 11;
    while (heroStars.length < heroWant) {
      heroStars.push({
        x: rand(0.05, 0.95) * w, y: rand(0.04, 0.38) * h,
        arm: rand(3.5, 6.8), gold: Math.random() < 0.65,
        phase: rand(0, Math.PI * 2), speed: rand(0.7, 1.35), base: rand(0.32, 0.78),
      });
    }
    heroStars.length = heroWant;
    const moteWant = coarse ? 14 : 22;
    while (motes.length < moteWant) {
      motes.push({
        x: rand(0.05, 0.95) * w, y: rand(0.46, 0.88) * h,
        r: rand(0.8, 1.8), vx: rand(9, 22), vy: rand(-4, 3),
        phase: rand(0, Math.PI * 2), a: rand(0.25, 0.65),
      });
    }
    motes.length = moteWant;
    const streamWant = coarse ? 10 : 18;
    while (streams.length < streamWant) {
      streams.push({
        p: Math.random(), speed: rand(0.045, 0.085),
        band: rand(-1, 1), r: rand(0.8, 1.65), a: rand(0.3, 0.72),
      });
    }
    streams.length = streamWant;
    const mistWant = coarse ? 2 : 3;
    while (mists.length < mistWant) {
      mists.push({
        x: rand(0.1, 0.9) * w, y: rand(0.56, 0.86) * h,
        rx: rand(0.18, 0.3) * w, ry: rand(0.045, 0.08) * h,
        vx: rand(6, 13), warm: Math.random() < 0.5, a: rand(0.025, 0.045),
      });
    }
    mists.length = mistWant;
  }

  function addSpark(x, y, opts = {}) {
    if (!running || b612Strength < 0.2 || sparks.length > 96) return;
    const n = opts.count || (opts.burst ? 12 : 1);
    const colors = opts.colors || ['#ffebad'];
    const spread = opts.spread || (opts.burst ? 36 : 12);
    const vxBase = opts.vx !== undefined ? opts.vx : 8;
    const vyBase = opts.vy !== undefined ? opts.vy : -6;
    for (let i = 0; i < n; i++) {
      const ang = rand(0, Math.PI * 2);
      const spd = rand(spread * 0.35, spread);
      sparks.push({
        x: x + rand(-4, 4), y: y + rand(-4, 4),
        vx: Math.cos(ang) * spd + vxBase, vy: Math.sin(ang) * spd + vyBase,
        r: opts.burst || n > 1 ? rand(1.1, 2.2) : rand(0.8, 1.7),
        star: Math.random() < (opts.burst || n > 1 ? 0.5 : 0.35),
        color: colors[i % colors.length],
        age: 0, dur: opts.burst || n > 1 ? rand(0.75, 1.25) : rand(0.55, 0.95),
      });
    }
  }

  let lastMove = 0;
  figure.addEventListener('pointermove', (e) => {
    if (!isB612() || !running || e.pointerType !== 'mouse') return;
    const r = figure.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    const now = performance.now();
    if (now - lastMove >= 24) {
      trail.push({ x, y, age: 0 });
      if (trail.length > 12) trail.shift();
    }
    if (now - lastMove < 38) return;
    lastMove = now;
    addSpark(x, y);
  }, { passive: true });

  figure.addEventListener('pointerdown', (e) => {
    if (!isB612() || !running || (e.target instanceof Element && e.target.closest('.b612-spot'))) return;
    dismissHint();
    const r = figure.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    addSpark(x, y, { burst: true });
    ripples.push({ x, y, age: 0, dur: 0.95, maxR: 38, color: '#ffe6a3' });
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
        const x0 = rand(toLeft ? 0.44 : 0.16, toLeft ? 0.9 : 0.65) * w;
        const y0 = rand(0.05, 0.24) * h;
        const len = rand(120, 195) * Math.min(1.1, Math.max(0.65, w / 1100));
        const ang = toLeft ? Math.PI - rand(0.28, 0.42) : rand(0.28, 0.42);
        meteor = { x0, y0, dx: Math.cos(ang) * len, dy: Math.sin(ang) * len, age: 0, dur: rand(0.75, 1.05) };
        nextMeteor = rand(6.5, 12.5);
      }
    }
    for (const m of motes) {
      m.x += m.vx * dt;
      m.y += (m.vy + Math.sin(t * 1.1 + m.phase) * 5) * dt;
      if (m.x > w * 1.04) { m.x = -0.04 * w; m.y = rand(0.46, 0.88) * h; }
    }
    for (const st of streams) {
      st.p = (st.p + st.speed * dt) % 1;
    }
    for (const ms of mists) {
      ms.x += ms.vx * dt;
      if (ms.x - ms.rx > w) ms.x = -ms.rx;
    }
    for (let i = trail.length - 1; i >= 0; i--) {
      trail[i].age += dt;
      if (trail[i].age >= 0.42) trail.splice(i, 1);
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

  function drawStar4(cx, cy, arm, alpha, color) {
    if (alpha <= 0.01) return;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    const t = arm * 0.16;
    ctx.beginPath();
    ctx.moveTo(cx, cy - arm);
    ctx.quadraticCurveTo(cx + t, cy - t, cx + arm, cy);
    ctx.quadraticCurveTo(cx + t, cy + t, cx, cy + arm);
    ctx.quadraticCurveTo(cx - t, cy + t, cx - arm, cy);
    ctx.quadraticCurveTo(cx - t, cy - t, cx, cy - arm);
    ctx.fill();
  }

  function draw(t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (b612Strength < 0.01) return;

    // 1. 太阳呼吸微光 + 云海金辉 + 玫瑰轻芒（跟随裁切锚点）
    if (anchors) {
      const sunPulse = (0.1 + 0.05 * Math.sin(t * 0.85)) * b612Strength;
      const sr = anchors.sunR * 2.2;
      const sg = ctx.createRadialGradient(anchors.sun.x, anchors.sun.y, sr * 0.18, anchors.sun.x, anchors.sun.y, sr);
      sg.addColorStop(0, `rgba(255, 240, 190, ${sunPulse.toFixed(3)})`);
      sg.addColorStop(0.55, `rgba(255, 214, 130, ${(sunPulse * 0.45).toFixed(3)})`);
      sg.addColorStop(1, 'rgba(255, 214, 130, 0)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = sg;
      ctx.beginPath(); ctx.arc(anchors.sun.x, anchors.sun.y, sr, 0, Math.PI * 2); ctx.fill();

      // 云海金辉反光
      ctx.save();
      ctx.translate(anchors.sun.x, anchors.horizonY + anchors.sunR * 0.4);
      ctx.scale(2.8, 0.42);
      const hg = ctx.createRadialGradient(0, 0, 4, 0, 0, anchors.sunR * 1.4);
      hg.addColorStop(0, `rgba(255, 224, 148, ${(sunPulse * 0.72).toFixed(3)})`);
      hg.addColorStop(1, 'rgba(255, 224, 148, 0)');
      ctx.fillStyle = hg;
      ctx.beginPath(); ctx.arc(0, 0, anchors.sunR * 1.4, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      // 玫瑰呼吸微光
      const roseGlow = (0.11 + 0.07 * Math.sin(t * 1.5)) * b612Strength;
      const rr = Math.max(18, anchors.sunR * 0.36);
      const rg = ctx.createRadialGradient(anchors.rose.x, anchors.rose.y, 2, anchors.rose.x, anchors.rose.y, rr);
      rg.addColorStop(0, `rgba(255, 178, 196, ${roseGlow.toFixed(3)})`);
      rg.addColorStop(1, 'rgba(255, 178, 196, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(anchors.rose.x, anchors.rose.y, rr, 0, Math.PI * 2); ctx.fill();

      // 绕行 B-612 的金色丝带星尘流
      for (const st of streams) {
        const u = st.p;
        const fade = Math.sin(u * Math.PI);
        const sx = anchors.planet.x + (u - 0.5) * anchors.ribbonR * 1.55;
        const sy = anchors.planet.y + Math.sin(u * Math.PI * 1.7 + st.band * 0.6) * (anchors.ribbonR * 0.22) + st.band * (anchors.ribbonR * 0.14);
        ctx.globalAlpha = st.a * fade * b612Strength;
        ctx.fillStyle = '#ffebad';
        ctx.beginPath(); ctx.arc(sx, sy, st.r, 0, Math.PI * 2); ctx.fill();
      }
    }

    // 2. 云海缓慢游走的薄雾
    for (const ms of mists) {
      ctx.save();
      ctx.translate(ms.x, ms.y);
      ctx.scale(1, ms.ry / Math.max(1, ms.rx));
      const mg = ctx.createRadialGradient(0, 0, 4, 0, 0, ms.rx);
      mg.addColorStop(0, ms.warm ? `rgba(255, 232, 185, ${(ms.a * b612Strength).toFixed(3)})` : `rgba(205, 220, 255, ${(ms.a * b612Strength).toFixed(3)})`);
      mg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = mg;
      ctx.beginPath(); ctx.arc(0, 0, ms.rx, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    // 3. 轻盈细星与十字星芒
    for (const s of stars) {
      const tw = 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase));
      ctx.globalAlpha = s.base * tw * b612Strength;
      ctx.fillStyle = s.gold ? '#ffe9a8' : '#e0e9ff';
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }
    for (const hs of heroStars) {
      const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * hs.speed + hs.phase));
      drawStar4(hs.x, hs.y, hs.arm * (0.85 + 0.25 * tw), hs.base * tw * b612Strength, hs.gold ? '#fff2c4' : '#e8f0ff');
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
      const hx = meteor.x0 + meteor.dx * p, hy = meteor.y0 + meteor.dy * p + Math.sin(p * Math.PI) * 10;
      const tail = Math.max(0, p - 0.36);
      const tx = meteor.x0 + meteor.dx * tail, ty = meteor.y0 + meteor.dy * tail + Math.sin(tail * Math.PI) * 10;
      const g = ctx.createLinearGradient(tx, ty, hx, hy);
      g.addColorStop(0, 'rgba(255, 236, 178, 0)');
      g.addColorStop(0.6, `rgba(255, 236, 178, ${(0.38 * fade * b612Strength).toFixed(3)})`);
      g.addColorStop(1, `rgba(255, 248, 224, ${(0.94 * fade * b612Strength).toFixed(3)})`);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = g; ctx.lineWidth = 1.35; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
      drawStar4(hx, hy, 4.5, fade * b612Strength, '#fff8dc');
    }
    if (trail.length > 1) {
      ctx.lineWidth = 1.0; ctx.lineCap = 'round';
      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1], b = trail[i];
        const fade = (1 - b.age / 0.42) * 0.45 * b612Strength;
        if (fade <= 0.01) continue;
        ctx.globalAlpha = fade;
        ctx.strokeStyle = '#ffebb5';
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
    if (hoverKey && boxes[hoverKey]) {
      const b = boxes[hoverKey];
      const hx = b.left + b.width * 0.5, hy = b.top + b.height * 0.5;
      const hr = Math.max(b.width, b.height) * 0.72;
      const glow = (0.14 + 0.06 * Math.sin(t * 2.8)) * b612Strength;
      const g = ctx.createRadialGradient(hx, hy, hr * 0.15, hx, hy, hr);
      g.addColorStop(0, `rgba(255, 232, 168, ${glow.toFixed(3)})`);
      g.addColorStop(1, 'rgba(255, 232, 168, 0)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2); ctx.fill();
    }
    for (const r of ripples) {
      const p = r.age / r.dur;
      ctx.globalAlpha = (1 - p) * 0.42 * b612Strength;
      ctx.strokeStyle = r.color || '#ffe6a3'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(r.x, r.y, 4 + p * (r.maxR || 34), 0, Math.PI * 2); ctx.stroke();
    }
    for (const s of sparks) {
      const p = s.age / s.dur;
      const a = Math.sin(p * Math.PI) * 0.88 * b612Strength;
      const c = s.color || '#ffebad';
      if (s.star) drawStar4(s.x, s.y, s.r * (1.8 - p * 0.6), a, c);
      else {
        ctx.globalAlpha = a;
        ctx.fillStyle = c;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r * (1 - p * 0.4), 0, Math.PI * 2); ctx.fill();
      }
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
    if (!isB612()) hoverKey = '';
    scheduleHint();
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
