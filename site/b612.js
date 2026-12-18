// B-612 小行星彩蛋：仅在访客主动切到 B-612 世界时启用。
// 1) 为画中的小王子、玻璃罩玫瑰、小狐狸、双翼飞机与太阳提供可点击的温柔回应（复用 .cat-says 气泡）；
// 2) 在画卷上方叠一层星夜特效：画里原有的星星自己闪烁、太阳光芒缓转、金色风带上流动的光、
//    云海上空远近三层的金色微光、偶尔划过的流星，以及指针划过和点击时的星屑。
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
      prince: [0.370, 0.490, 0.435, 0.625],
      rose:   [0.438, 0.555, 0.466, 0.635],
      fox:    [0.752, 0.790, 0.818, 0.878],
      plane:  [0.180, 0.175, 0.275, 0.265],
      sun:    [0.715, 0.265, 0.790, 0.405],
    },
    mobile: {
      prince: [0.390, 0.470, 0.540, 0.585],
      rose:   [0.528, 0.528, 0.588, 0.598],
      fox:    [0.642, 0.830, 0.742, 0.900],
      plane:  [0.220, 0.160, 0.330, 0.210],
      sun:    [0.660, 0.330, 0.780, 0.430],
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
  let anchors = null; // 场景几何锚点，place() 按插画位置算好，星夜画布用
  let onAnchors = null; // 星夜画布就绪后挂上：锚点更新时顺便去插画里找星星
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
  hintEl.textContent = '✦ 点点星球伙伴，划动夜空也有星屑';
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
      : key === 'rose'
        ? [
            [rect.left + rect.width + 14, rect.top + rect.height * 0.12],
            [cx, rect.top + rect.height + 10],
            [cx, rect.top - h - 10],
            [rect.left - w - 12, rect.top + rect.height * 0.15],
          ]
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
      addSpark(cx, cy - 4, { count: 10, vy: -18, spread: 26, colors: ['#ffb9c8', '#ffe6a8'] });
    } else if (key === 'sun') {
      addSpark(cx, cy, { count: 10, vy: -4, spread: 36, colors: ['#ffe8a8', '#fff4cc'] });
    } else if (key === 'plane') {
      for (let i = 0; i < 6; i++) {
        addSpark(cx - 10 + i * 11, cy + i * 3, { count: 1, vx: 22, vy: -4, spread: 8, colors: ['#fff4cc'] });
      }
    } else {
      addSpark(cx, cy, { count: 8, vy: -10, spread: 28, colors: ['#ffebad', '#ffe098'] });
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
      ? { sun: pt(0.720, 0.382), sunR: 0.046 * ih * s, rose: pt(0.556, 0.560), planet: pt(0.452, 0.656), ribbonR: 0.295 * iw * s, horizonY: oy + 0.419 * ih * s }
      : { sun: pt(0.752, 0.335), sunR: 0.068 * ih * s, rose: pt(0.452, 0.595), planet: pt(0.388, 0.708), ribbonR: 0.210 * iw * s, horizonY: oy + 0.405 * ih * s };
    Object.assign(anchors, { kind, ox, oy, sw: iw * s, sh: ih * s });
    if (onAnchors) onAnchors(ref === bImg ? ref : null, kind);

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

  // ---------- 2. 星夜特效画布 ----------
  // 画里本来就画着星星：先在插画上找出这些星点，让它们自己闪烁，位置和画完全对齐；
  // 再加太阳缓慢转动的光芒、沿金色风带绕星球流动的光、云海上空飘浮的金色微光、偶尔划过的流星，
  // 以及指针划过和点击时的星屑。全部用预先画好的发光贴图以「叠加发光」（lighter）画出，柔和又省事。
  if (!window.HTMLCanvasElement) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'b612-layer';
  canvas.setAttribute('aria-hidden', 'true');
  figure.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  const rand = (a, b) => a + Math.random() * (b - a);
  const smooth = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 120));

  // ---- 发光贴图 ----
  function makeGlow(rgb, size = 64) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const r = size / 2;
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, `rgba(${rgb}, 1)`);
    grad.addColorStop(0.16, `rgba(${rgb}, 0.7)`);
    grad.addColorStop(0.42, `rgba(${rgb}, 0.18)`);
    grad.addColorStop(1, `rgba(${rgb}, 0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return c;
  }
  // 星芒：十字长芒加斜向短芒，芒尖渐隐，中心一点亮核
  function makeFlare(rgb, size = 128) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const r = size / 2;
    g.translate(r, r);
    for (const [ang, len, wid] of [[0, 1, 0.026], [Math.PI / 2, 1, 0.026], [Math.PI / 4, 0.46, 0.018], [-Math.PI / 4, 0.46, 0.018]]) {
      g.save();
      g.rotate(ang);
      const L = r * len, W = size * wid;
      const grad = g.createLinearGradient(-L, 0, L, 0);
      grad.addColorStop(0, `rgba(${rgb}, 0)`);
      grad.addColorStop(0.5, `rgba(${rgb}, 1)`);
      grad.addColorStop(1, `rgba(${rgb}, 0)`);
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(-L, 0);
      g.quadraticCurveTo(0, -W, L, 0);
      g.quadraticCurveTo(0, W, -L, 0);
      g.fill();
      g.restore();
    }
    const core = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.24);
    core.addColorStop(0, `rgba(${rgb}, 0.95)`);
    core.addColorStop(1, `rgba(${rgb}, 0)`);
    g.fillStyle = core;
    g.beginPath(); g.arc(0, 0, r * 0.24, 0, Math.PI * 2); g.fill();
    return c;
  }
  // 太阳光芒：长短相间的柔和光束，画好后整张缓慢旋转
  function makeRays(size = 512) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    const r = size / 2;
    g.translate(r, r);
    g.filter = 'blur(9px)'; // 不支持的浏览器忽略，光束边缘稍硬一点也无妨
    const n = 26;
    for (let i = 0; i < n; i++) {
      const long = i % 2 === 0;
      const a = (i / n) * Math.PI * 2 + Math.sin(i * 7.1) * 0.05;
      const len = r * (long ? 0.92 : 0.58) * (0.78 + 0.22 * Math.abs(Math.sin(i * 2.3)));
      const wid = (long ? 0.045 : 0.03) * (0.8 + 0.4 * Math.abs(Math.cos(i * 1.7)));
      const grad = g.createRadialGradient(0, 0, r * 0.08, 0, 0, len);
      grad.addColorStop(0, 'rgba(255, 230, 170, 0.75)');
      grad.addColorStop(0.45, 'rgba(255, 226, 160, 0.28)');
      grad.addColorStop(1, 'rgba(255, 226, 160, 0)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, len, a - wid, a + wid);
      g.closePath();
      g.fill();
    }
    return c;
  }

  const TINT = { warm: '255, 244, 214', gold: '255, 214, 140', cool: '210, 224, 255', pink: '255, 180, 200' };
  const glows = {};
  let flareWarm = null, flareCool = null, rays = null, assetsReady = false;
  const glowCache = new Map();
  function ensureAssets() {
    if (assetsReady) return;
    assetsReady = true;
    for (const [k, rgb] of Object.entries(TINT)) glows[k] = makeGlow(rgb);
    flareWarm = makeFlare(TINT.warm);
    flareCool = makeFlare(TINT.cool);
    rays = makeRays();
    // 云海上空的金色微光：远处细小、近处大而柔（像失焦的光斑），位置按画面比例记，换尺寸不会跑偏
    const dustWant = coarse ? 20 : 36;
    for (let i = 0; i < dustWant; i++) {
      const z = i < dustWant * 0.5 ? rand(0.2, 0.45) : i < dustWant * 0.85 ? rand(0.5, 0.75) : rand(0.85, 1);
      dust.push({
        x: Math.random(), y: rand(0.36, 0.97), z,
        vx: -rand(0.004, 0.012) * (0.5 + z), vy: -rand(0.001, 0.005),
        ph: rand(0, Math.PI * 2), ph2: rand(0, Math.PI * 2), sp: rand(0.6, 1.4),
        glow: Math.random() < 0.8 ? glows.gold : glows.warm,
      });
    }
    // 沿金色风带绕星球流动的光：同一个略倾斜的椭圆轨道，转到星球背后时隐去
    const cometWant = coarse ? 2 : 3;
    for (let i = 0; i < cometWant; i++) {
      comets.push({
        th: (i / cometWant) * Math.PI * 2 + rand(-0.3, 0.3),
        speed: rand(0.34, 0.46), rx: rand(0.96, 1.1), ry: rand(0.85, 1.15), dy: rand(-0.04, 0.05),
        size: rand(9, 13),
      });
    }
  }
  function glowFor(hex) {
    let c = glowCache.get(hex);
    if (!c) {
      const n = parseInt(hex.slice(1), 16);
      c = makeGlow(`${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`, 48);
      glowCache.set(hex, c);
    }
    return c;
  }

  function sprite(src, x, y, size, alpha) {
    if (alpha <= 0.004 || size <= 0.3) return;
    ctx.globalAlpha = alpha > 1 ? 1 : alpha;
    ctx.drawImage(src, x - size / 2, y - size / 2, size, size);
  }

  // ---- 在插画里找星星 ----
  // 把插画缩小画到离屏画布上，取地平线以上、比周围亮很多的局部亮点；避开太阳和飞机。结果按插画比例记下，任何屏幕都对得上
  const SKY = {
    desktop: { horizon: 0.392, sun: [0.752, 0.335, 0.068], want: 90, flares: 10, width: 720 },
    mobile: { horizon: 0.405, sun: [0.720, 0.382, 0.046], want: 56, flares: 6, width: 432 },
  };
  const painted = { desktop: null, mobile: null };
  const scanning = { desktop: false, mobile: false };

  async function scanStars(el, kind) {
    ensureAssets();
    const geo = SKY[kind];
    const W = geo.width, H = Math.round(W * el.naturalHeight / el.naturalWidth);
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    // 先让浏览器在后台线程解码并缩小：高清版插画有 3548 宽，直接画到这块画布上要在主线程重新解码，会卡约 100ms。
    // 从 <img> 建位图也在主线程解码，所以和 hero-water.js 一样再取一次图片数据（已在缓存里，不走网络）
    let src = el;
    if (window.createImageBitmap && window.fetch) {
      try {
        const res = await fetch(el.currentSrc);
        if (!res.ok) throw new Error(res.status);
        src = await createImageBitmap(await res.blob(), { resizeWidth: W, resizeHeight: H, resizeQuality: 'medium' });
      } catch (err) { src = el; }
    }
    let data;
    try {
      g.drawImage(src, 0, 0, W, H);
      data = g.getImageData(0, 0, W, H).data;
    } catch (err) { return []; } finally { if (src !== el && src.close) src.close(); }
    const lum = new Float32Array(W * H);
    for (let i = 0, j = 0; i < lum.length; i++, j += 4) lum[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
    // 积分图：快速求每个点周围 11×11 的平均亮度
    const SW = W + 1, S = new Float64Array(SW * (H + 1));
    for (let y = 0; y < H; y++) {
      let row = 0;
      for (let x = 0; x < W; x++) { row += lum[y * W + x]; S[(y + 1) * SW + x + 1] = S[y * SW + x + 1] + row; }
    }
    const R = 5;
    const mean = (x, y) => {
      const x0 = Math.max(0, x - R), y0 = Math.max(0, y - R), x1 = Math.min(W, x + R + 1), y1 = Math.min(H, y + R + 1);
      return (S[y1 * SW + x1] - S[y0 * SW + x1] - S[y1 * SW + x0] + S[y0 * SW + x0]) / ((x1 - x0) * (y1 - y0));
    };
    const [su, sv, sr] = geo.sun;
    const sunX = su * W, sunY = sv * H, sunR = sr * H * 2.8;
    const [pu0, pv0, pu1, pv1] = SPOTS[kind].plane;
    const cand = [];
    const yMax = Math.floor(H * geo.horizon);
    for (let y = 3; y < yMax; y++) {
      for (let x = 3; x < W - 3; x++) {
        const i = y * W + x, L = lum[i];
        if (L < 118 || L < lum[i - 1] || L < lum[i + 1] || L < lum[i - W] || L < lum[i + W]) continue;
        const contrast = L - mean(x, y);
        if (contrast < 30) continue;
        const u = x / W, v = y / H;
        if (Math.hypot(x - sunX, y - sunY) < sunR) continue;
        if (u > pu0 - 0.03 && u < pu1 + 0.03 && v > pv0 - 0.04 && v < pv1 + 0.04) continue;
        cand.push({ u, v, c: contrast });
      }
    }
    cand.sort((a, b) => b.c - a.c);
    const picked = [], gap = 7; // 缩小图上至少隔 7 像素，银河里也不会挤成一团
    for (const p of cand) {
      if (picked.length >= geo.want) break;
      if (picked.some((q) => Math.abs(q.u - p.u) * W < gap && Math.abs(q.v - p.v) * H < gap)) continue;
      picked.push(p);
    }
    const top = picked.length ? picked[0].c : 1;
    return picked.map((p, i) => {
      const b = Math.min(1, 0.45 + 0.55 * p.c / top);
      return {
        u: p.u, v: p.v, b,
        size: (coarse ? 9 : 10) + b * 12,
        f1: rand(0.35, 1.1), f2: rand(1.3, 2.6), p1: rand(0, Math.PI * 2), p2: rand(0, Math.PI * 2),
        glow: Math.random() < 0.72 ? glows.warm : glows.cool,
        flare: i < geo.flares ? (Math.random() < 0.7 ? flareWarm : flareCool) : null,
        spin: rand(-0.18, 0.18),
      };
    });
  }

  onAnchors = (el, kind) => {
    if (!el || painted[kind] || scanning[kind]) return;
    scanning[kind] = true;
    idle(() => {
      scanning[kind] = false;
      if (!el.complete || !el.naturalWidth || (el.currentSrc.includes('mobile') ? 'mobile' : 'desktop') !== kind) return;
      scanning[kind] = true;
      scanStars(el, kind).then((list) => { painted[kind] = list; }, () => {}).finally(() => { scanning[kind] = false; });
    });
  };

  // ---- 粒子与状态 ----
  let w = 0, h = 0, dpr = 1;
  let dust = [], comets = [], sparks = [], rings = [], trail = [], meteor = null;
  let nextMeteor = 2.4, nextRoseSpark = 1.5, shedClock = 0, nextGlint = 0.8, glints = [];
  let running = false, visible = false, raf = 0, last = 0, b612Strength = 0, frameCount = 0;
  let parX = 0, parY = 0, parTX = 0, parTY = 0;

  function sizeCanvas() {
    if (!isB612() && b612Strength < 0.01) return;
    const r = figure.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
    w = r.width; h = r.height;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  function releaseCanvas() {
    if (canvas.width || canvas.height) {
      canvas.width = 0;
      canvas.height = 0;
    }
    w = 0; h = 0;
  }
  function orbitPoint(cm, th) {
    const A = anchors;
    const rx = A.ribbonR * 1.12 * cm.rx, ry = A.ribbonR * 0.24 * cm.ry, tilt = -0.07;
    const cx = A.planet.x, cy = A.planet.y + A.ribbonR * (0.06 + cm.dy);
    const ex = rx * Math.cos(th), ey = ry * Math.sin(th);
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    return { x: cx + ex * ct - ey * st, y: cy + ex * st + ey * ct, front: Math.sin(th), side: Math.abs(Math.cos(th)) };
  }
  // 前半圈（下方）清楚，后半圈渐暗，正对星球背后的那段完全隐去
  const orbitAlpha = (p) => (0.22 + 0.78 * smooth(-0.4, 0.25, p.front)) * (p.front < 0 ? smooth(0.22, 0.48, p.side) : 1);

  function addSpark(x, y, opts = {}) {
    if (!running || b612Strength < 0.2 || sparks.length > 120) return;
    const n = opts.count || (opts.burst ? 14 : 1);
    const colors = opts.colors || ['#ffebad'];
    const spread = opts.spread || (opts.burst ? 40 : 12);
    const vxBase = opts.vx !== undefined ? opts.vx : 8;
    const vyBase = opts.vy !== undefined ? opts.vy : -6;
    const big = opts.burst || n > 1;
    for (let i = 0; i < n; i++) {
      const ang = rand(0, Math.PI * 2);
      const spd = rand(spread * 0.35, spread);
      sparks.push({
        x: x + rand(-4, 4), y: y + rand(-4, 4),
        vx: Math.cos(ang) * spd + vxBase, vy: Math.sin(ang) * spd + vyBase,
        size: big ? rand(7, 13) : rand(5, 9),
        star: Math.random() < (big ? 0.45 : 0.3),
        glow: glowFor(colors[i % colors.length]),
        age: 0, dur: big ? rand(0.8, 1.35) : rand(0.55, 0.95), drag: 0.96,
      });
    }
    if (opts.burst) rings.push({ x, y, age: 0, dur: 0.9, maxR: 38 });
  }

  let lastMove = 0;
  figure.addEventListener('pointermove', (e) => {
    if (!isB612() || !running || e.pointerType !== 'mouse') return;
    const r = figure.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top;
    parTX = x / r.width - 0.5; parTY = y / r.height - 0.5;
    const now = performance.now();
    if (now - lastMove >= 22) {
      trail.push({ x, y, age: 0 });
      if (trail.length > 14) trail.shift();
    }
    if (now - lastMove < 38) return;
    lastMove = now;
    addSpark(x, y);
  }, { passive: true });
  figure.addEventListener('pointerleave', () => { parTX = 0; parTY = 0; });

  figure.addEventListener('pointerdown', (e) => {
    if (!isB612() || !running || (e.target instanceof Element && e.target.closest('.b612-spot'))) return;
    dismissHint();
    const r = figure.getBoundingClientRect();
    addSpark(e.clientX - r.left, e.clientY - r.top, { burst: true, colors: ['#ffebad', '#fff6dc', '#ffd38a'] });
  }, { passive: true });

  function step(dt) {
    const target = (window.seaTime && window.seaTime.weights && window.seaTime.weights[3]) || (isB612() ? 1 : 0);
    b612Strength += (target - b612Strength) * Math.min(1, dt * 4);
    parX += (parTX - parX) * Math.min(1, dt * 2.5);
    parY += (parTY - parY) * Math.min(1, dt * 2.5);

    for (const d of dust) {
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.x < -0.05) { d.x = 1.05; d.y = rand(0.36, 0.97); }
      if (d.y < 0.3) d.y = 0.97;
    }
    for (const cm of comets) cm.th += cm.speed * dt;

    // 流星：更长更亮的头，渐细的尾巴，沿途掉一点星屑
    if (meteor) {
      meteor.age += dt;
      if (meteor.age >= meteor.dur) meteor = null;
      else if ((shedClock += dt) > 0.045) {
        shedClock = 0;
        const p = meteor.age / meteor.dur;
        const e = 1 - (1 - p) * (1 - p);
        sparks.push({
          x: meteor.x0 + meteor.dx * e, y: meteor.y0 + meteor.dy * e,
          vx: rand(-6, 6), vy: rand(4, 14), size: rand(4, 7), star: false, glow: glows.warm,
          age: 0, dur: rand(0.45, 0.8), drag: 0.9,
        });
      }
    } else if (b612Strength > 0.7 && w > 280 && h > 220) {
      nextMeteor -= dt;
      if (nextMeteor <= 0) {
        const toLeft = Math.random() < 0.7;
        const x0 = rand(toLeft ? 0.46 : 0.12, toLeft ? 0.92 : 0.6) * w;
        const y0 = rand(0.04, 0.2) * h;
        const len = rand(170, 260) * Math.min(1.15, Math.max(0.6, w / 1100));
        const ang = toLeft ? Math.PI - rand(0.32, 0.5) : rand(0.32, 0.5);
        meteor = { x0, y0, dx: Math.cos(ang) * len, dy: Math.sin(ang) * len, age: 0, dur: rand(0.8, 1.15) };
        nextMeteor = rand(7, 14);
      }
    }

    // 玫瑰偶尔飘起一点粉金色的光
    if (anchors && b612Strength > 0.7 && (nextRoseSpark -= dt) <= 0) {
      nextRoseSpark = rand(1.8, 3.6);
      const k = anchors.sunR / (anchors.kind === 'mobile' ? 40 : 64); // 跟着插画缩放
      sparks.push({
        x: anchors.rose.x + rand(-5, 5) * k, y: anchors.rose.y - 14 * k,
        vx: rand(-4, 4), vy: rand(-16, -10), size: rand(6, 9), star: Math.random() < 0.5,
        glow: Math.random() < 0.6 ? glows.pink : glows.gold, age: 0, dur: rand(1.4, 2), drag: 0.995, sway: rand(0, 6),
      });
    }

    // 时不时有一颗画里的星星闪出星芒
    const list = anchors && painted[anchors.kind];
    if (list && list.length && b612Strength > 0.7 && (nextGlint -= dt) <= 0) {
      nextGlint = rand(0.5, 1.3);
      glints.push({ s: list[(Math.random() * Math.min(list.length, 40)) | 0], age: 0, dur: rand(1.1, 1.7), spin: rand(-0.4, 0.4) });
    }
    for (let i = glints.length - 1; i >= 0; i--) {
      glints[i].age += dt;
      if (glints[i].age >= glints[i].dur) glints.splice(i, 1);
    }
    for (let i = trail.length - 1; i >= 0; i--) {
      trail[i].age += dt;
      if (trail[i].age >= 0.45) trail.splice(i, 1);
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.age += dt;
      s.x += (s.vx + (s.sway !== undefined ? Math.sin(s.age * 3 + s.sway) * 6 : 0)) * dt;
      s.y += s.vy * dt;
      s.vx *= s.drag; s.vy *= s.drag;
      if (s.age >= s.dur) sparks.splice(i, 1);
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      rings[i].age += dt;
      if (rings[i].age >= rings[i].dur) rings.splice(i, 1);
    }
  }

  function draw(t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, h);
    const k = b612Strength;
    if (k < 0.01) return;
    ctx.globalCompositeOperation = 'lighter';
    const A = anchors;

    if (A) {
      // 太阳：光晕轻轻呼吸，光芒极慢地转
      const breath = 0.5 + 0.5 * Math.sin(t * 0.55);
      sprite(glows.gold, A.sun.x, A.sun.y, A.sunR * (6 + 0.8 * breath), (0.13 + 0.07 * breath) * k);
      const rs = A.sunR * 10;
      ctx.save();
      ctx.translate(A.sun.x, A.sun.y);
      ctx.rotate(t * 0.02);
      ctx.globalAlpha = (0.36 + 0.1 * Math.sin(t * 0.37 + 1)) * k;
      ctx.drawImage(rays, -rs / 2, -rs / 2, rs, rs);
      ctx.rotate(-t * 0.034 + 0.4);
      ctx.globalAlpha = (0.14 + 0.06 * breath) * k;
      ctx.drawImage(rays, -rs * 0.33, -rs * 0.33, rs * 0.66, rs * 0.66);
      ctx.restore();

      // 画里的星星：大部分时间安静，偶尔亮一下；最亮的几颗带缓缓呼吸的星芒
      const list = painted[A.kind];
      if (list) {
        for (const s of list) {
          const x = A.ox + s.u * A.sw, y = A.oy + s.v * A.sh;
          if (x < -12 || y < -12 || x > w + 12 || y > h + 12) continue;
          const s1 = 0.5 + 0.5 * Math.sin(t * s.f1 + s.p1);
          const s2 = 0.5 + 0.5 * Math.sin(t * s.f2 + s.p2);
          const tw = s1 * s1 * (0.5 + 0.5 * s2);
          sprite(s.glow, x, y, s.size * (0.8 + 0.6 * tw), (0.22 + 0.72 * tw) * s.b * k);
          if (s.flare) {
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(s.spin);
            const fs = s.size * (2.4 + 2.2 * tw);
            ctx.globalAlpha = (0.28 + 0.62 * tw) * k;
            ctx.drawImage(s.flare, -fs / 2, -fs / 2, fs, fs);
            ctx.restore();
          }
        }
      }

      for (const g of glints) {
        const p = g.age / g.dur;
        const a = Math.sin(p * Math.PI);
        const x = A.ox + g.s.u * A.sw, y = A.oy + g.s.v * A.sh;
        sprite(g.s.glow, x, y, g.s.size * (1 + a), a * 0.8 * k);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(g.spin + p * 0.5);
        const fs = g.s.size * (2 + 3.2 * a);
        ctx.globalAlpha = a * 0.95 * k;
        ctx.drawImage(flareWarm, -fs / 2, -fs / 2, fs, fs);
        ctx.restore();
      }

      // 玫瑰的粉色微光
      const rk = A.sunR / (A.kind === 'mobile' ? 40 : 64);
      sprite(glows.pink, A.rose.x, A.rose.y - 6 * rk, 92 * rk * (0.92 + 0.1 * Math.sin(t * 1.5)), (0.22 + 0.08 * Math.sin(t * 1.5)) * k);

      // 风带上的流光：亮头拖着渐隐的尾巴
      const os = A.ribbonR / (A.kind === 'mobile' ? 196 : 395); // 轨道缩放，尾巴粗细跟着变
      ctx.lineCap = 'butt'; // 圆头在接缝处会叠两次光，尾巴看起来一节一节的
      for (const cm of comets) {
        const N = 30;
        let prev = orbitPoint(cm, cm.th - N * 0.02);
        for (let j = N - 1; j >= 0; j--) {
          const p = orbitPoint(cm, cm.th - j * 0.02);
          const fade = 1 - j / N;
          const a = orbitAlpha(p) * fade * k;
          if (a > 0.01) {
            ctx.strokeStyle = '#ffd98f';
            ctx.globalAlpha = a * 0.16;
            ctx.lineWidth = (2 + 6 * fade) * os;
            ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(p.x, p.y); ctx.stroke();
            ctx.strokeStyle = '#fff1cf';
            ctx.globalAlpha = a * fade * 0.75;
            ctx.lineWidth = (0.5 + 1.6 * fade) * os;
            ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(p.x, p.y); ctx.stroke();
          }
          prev = p;
        }
        const head = orbitPoint(cm, cm.th);
        const ha = orbitAlpha(head) * k;
        sprite(glows.warm, head.x, head.y, cm.size * 2.6 * os, ha);
        sprite(flareWarm, head.x, head.y, cm.size * 3.2 * os, ha * 0.7);
      }
    }

    // 云海上空的金色微光（随指针有一点视差，近的挪得多）
    for (const d of dust) {
      const pulse = 0.5 + 0.5 * Math.sin(t * d.sp + d.ph);
      const x = (d.x + Math.sin(t * 0.21 + d.ph2) * 0.006) * w - parX * d.z * 18;
      const y = (d.y + Math.cos(t * 0.17 + d.ph) * 0.008) * h - parY * d.z * 10;
      const size = 5 + d.z * d.z * 26;
      const alpha = (0.26 + 0.5 * pulse) * (d.z > 0.8 ? 0.42 : 1) * k;
      sprite(d.glow, x, y, size, alpha);
      if (d.z > 0.45) sprite(glows.warm, x, y, 5 + d.z * 3, (0.3 + 0.6 * pulse) * k); // 亮核
    }

    // 流星
    if (meteor) {
      const p = meteor.age / meteor.dur;
      const e = 1 - (1 - p) * (1 - p);
      const fade = Math.sin(p * Math.PI);
      const hx = meteor.x0 + meteor.dx * e, hy = meteor.y0 + meteor.dy * e;
      const len = Math.hypot(meteor.dx, meteor.dy);
      const ux = meteor.dx / len, uy = meteor.dy / len;
      const tl = len * (0.34 + 0.4 * fade);
      const tx = hx - ux * tl, ty = hy - uy * tl;
      for (const [wid, al] of [[7, 0.16], [2, 0.9]]) {
        const g = ctx.createLinearGradient(tx, ty, hx, hy);
        g.addColorStop(0, 'rgba(255, 236, 190, 0)');
        g.addColorStop(0.7, `rgba(255, 240, 205, ${(al * 0.45).toFixed(3)})`);
        g.addColorStop(1, `rgba(255, 250, 232, ${al})`);
        ctx.globalAlpha = fade * k;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(hx - uy * wid / 2, hy + ux * wid / 2);
        ctx.lineTo(hx + uy * wid / 2, hy - ux * wid / 2);
        ctx.closePath();
        ctx.fill();
      }
      sprite(glows.warm, hx, hy, 22, fade * 0.85 * k);
      sprite(flareWarm, hx, hy, 26, fade * 0.6 * k);
    }

    // 指针划过的细尾迹
    if (trail.length > 1) {
      ctx.lineCap = 'round';
      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1], b = trail[i];
        const fade = (1 - b.age / 0.45) * (i / trail.length);
        if (fade <= 0.01) continue;
        ctx.globalAlpha = fade * 0.5 * k;
        ctx.strokeStyle = '#ffe9b0';
        ctx.lineWidth = 0.6 + 1.4 * fade;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }

    // 悬停在星球伙伴上时的暖光
    if (hoverKey && boxes[hoverKey]) {
      const b = boxes[hoverKey];
      const size = Math.max(b.width, b.height) * 1.7;
      sprite(glows.gold, b.left + b.width / 2, b.top + b.height / 2, size, (0.16 + 0.06 * Math.sin(t * 2.8)) * k);
    }

    for (const r of rings) {
      const p = r.age / r.dur;
      ctx.globalAlpha = (1 - p) * (1 - p) * 0.5 * k;
      ctx.strokeStyle = '#ffe6a3';
      ctx.lineWidth = 1.4 * (1 - p) + 0.3;
      ctx.beginPath(); ctx.arc(r.x, r.y, 6 + (1 - (1 - p) * (1 - p)) * r.maxR, 0, Math.PI * 2); ctx.stroke();
    }
    for (const s of sparks) {
      const p = s.age / s.dur;
      const a = Math.sin(p * Math.PI) * 0.95 * k;
      const size = s.size * (1.15 - p * 0.45);
      sprite(s.glow, s.x, s.y, size, a);
      if (s.star) sprite(flareWarm, s.x, s.y, size * 1.9, a * 0.7);
    }
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    step(dt);
    if (!isB612() && b612Strength < 0.01 && !sparks.length && !rings.length) {
      stop();
      releaseCanvas();
      return;
    }
    // 触屏设备隔帧绘制（约 30 帧），星光闪烁很慢，看不出差别，手机能省电
    if (coarse && (frameCount++ & 1)) return;
    draw(t);
  }

  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function update() {
    const active = (isB612() || b612Strength >= 0.01) && visible && !document.hidden && !reduceMotion.matches;
    if (active && !running) {
      ensureAssets();
      if (!canvas.width || !canvas.height) sizeCanvas();
      running = true; last = performance.now(); raf = requestAnimationFrame(frame);
    } else if (!active && running) stop();
    if (!isB612()) hoverKey = '';
    scheduleHint();
    if (reduceMotion.matches || (!isB612() && b612Strength < 0.01)) releaseCanvas();
  }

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
