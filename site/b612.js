// B-612 星空小世界彩蛋：仅在访客主动切到 B-612 世界时启用。
// 1) 为画中的黄围巾木椅、玻璃罩玫瑰、小狐狸、双翼飞机、弯月与远方小行星提供可点击的温柔回应（复用 .cat-says 气泡）；
// 2) WebGL 活画层（.b612-gl）：基于 RGB 分层蒙版让画中原本的宇宙星海呈现极轻柔的星云微流、极光星辉明暗流转与细密星尘微芒，
//    黄围巾在晚风里轻飘，远方小行星失重微浮，银河星云缓慢呼吸；另按天空蒙版（*-sky.webp）叠加大片流动极光、彗尾流光、
//    石台星盘的转光与光环，并让悬崖下的云海真正飘动（不做水波扭曲与水面涟漪）；
// 3) 上层星夜微光画布（.b612-layer）：原画星点闪烁、金色星河微尘、随风飘过的玫瑰花瓣、石台星萤、行星环碎光与彩色流星（隔一阵下一场流星雨）。
// 离屏、后台或开启「减少动态效果」时自动暂停绘制；切回海边时隐去并释放画布。

// 画质总管：星空的各个特效共用。电脑跟不上时一级级降低特效的清晰度，降了也没用（比如省电模式本来就限 30 帧）就还原。
window.B612Perf = (() => {
  'use strict';
  const STEPS = [1, 0.78, 0.6, 0.45], coarse = window.matchMedia('(pointer: coarse)').matches;
  let step = 0, last = 0, gaps = [], start = 0, locked = false, hold = 0;
  let heroDone;
  const api = {
    q: 1,
    hero: new Promise((r) => { heroDone = r; }), // 首屏画面准备好了，后面的特效再开始准备，免得挤在一起
    heroDone: () => heroDone(),
    // 刚启动、刚换清晰度的那一会儿不算数
    wait(ms) { hold = Math.max(hold, performance.now() + ms); },
    tick(now) { // 每个特效的每一帧都会调用，同一帧只算一次
      const gap = now - last;
      if (gap <= 0 || coarse || locked) return;
      last = now;
      if (gap > 250 || now < hold) { gaps = []; return; }
      gaps.push(gap);
      if (gaps.length < 60) return;
      const mid = gaps.sort((a, b) => a - b)[30]; // 看中间值，偶尔顿一下不算
      gaps = [];
      if (mid < 22) return;
      if (step < STEPS.length - 1) { if (!step) start = mid; step++; } else {
        locked = true;
        if (start < 37 && mid > start * 0.9) step = 0; // 清晰度不是瓶颈
      }
      api.q = STEPS[step];
      api.wait(500);
    },
  };
  api.wait(2500);
  return api;
})();

(() => {
  'use strict';

  const figure = document.querySelector('.panorama');
  const img = figure && figure.querySelector('picture img');
  const says = figure && figure.querySelector('.cat-says');
  if (!figure || !img || !says) return;

  const isB612 = () => document.documentElement.dataset.time === 'b612';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const Perf = window.B612Perf;

  // ---------- 1. 画中可点区域（按 B-612 V4 绚丽浪漫星象台原图像素实测） ----------
  const SPOTS = {
    desktop: {
      chair:      [0.158, 0.522, 0.314, 0.855],
      rose:       [0.318, 0.674, 0.383, 0.852],
      fox:        [0.586, 0.665, 0.652, 0.856],
      planet:     [0.695, 0.530, 0.870, 0.688],
      lighthouse: [0.870, 0.698, 0.925, 0.794],
    },
    mobile: {
      chair:      [0.145, 0.588, 0.372, 0.848],
      rose:       [0.370, 0.687, 0.458, 0.838],
      fox:        [0.706, 0.692, 0.790, 0.818],
      planet:     [0.620, 0.485, 0.880, 0.596],
      lighthouse: [0.849, 0.608, 0.918, 0.682],
    },
  };

  const LABELS = {
    chair: '搭着金黄围巾的观星椅',
    rose: '全息玻璃罩里的红玫瑰',
    fox: '悬崖边仰望星环的小狐狸',
    plane: '拖着离子星尾的双翼飞船',
    planet: '星海尽头的巨型星环行星',
    lighthouse: '浮空小岛上的守望灯塔',
  };

  const LINES = {
    chair: [
      '在这颗很小的星球上，挪一挪椅子就能看四十四次日落。',
      '真正重要的东西，是用眼睛看不见的。',
      '只要你爱上某颗星球上的一朵花，抬头看星空就会觉得很甜。',
      '大人们总是喜欢数字，却很少问起一朵花有多香。',
    ],
    rose: [
      '我有四根小刺，足够保护自己啦。',
      '星海里的风有点凉，谢谢你一直点亮我的玻璃罩。',
      '你在我身上花过那么多时间，我当然是独一无二的。',
    ],
    fox: [
      '如果你驯养了我，我们就彼此需要了。',
      '这里的星星那么多，可我一眼就能认出你经过的那一道星轨。',
      '只有用心才能看清，本质的东西是看不见的。',
    ],
    plane: [
      '在沙漠修好飞机的那天，有人请我画一只装在盒子里的绵羊。',
      '飞船的尾迹里洒满了星尘，嘘，盒子里的绵羊已经睡着啦。',
    ],
    planet: [
      '那么大的星环行星，绕着它数一圈大概能装下整个游戏星系。',
      '每一颗遥远的星球，都在替谁守着一个秘密。',
    ],
    lighthouse: [
      '原来海边山坡上的白色灯塔，也在这里的浮空小岛上亮着灯。',
      '不管飞到哪片星海，回头总能看见为你留着的那一束光。',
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

    // 按元素特性排候选方向：飞机与弯月靠顶就优先下方；其余优先正上方/侧方/下方
    const order = (key === 'plane' || key === 'moon')
      ? [[cx, rect.top + rect.height + 10], [rect.left + rect.width + 8, rect.top], [rect.left - w - 10, rect.top], [cx, rect.top - h - 8]]
      : key === 'rose'
        ? [
            [cx, rect.top - h - 10],
            [rect.left + rect.width + 14, rect.top + rect.height * 0.12],
            [rect.left - w - 12, rect.top + rect.height * 0.15],
            [cx, rect.top + rect.height + 10],
          ]
        : key === 'chair'
        ? [
            [cx, rect.top - h - 10],
            [rect.left + rect.width + 16, rect.top - h * 0.3],
            [rect.left - w - 12, rect.top + rect.height * 0.1],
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
    const cx = rect.left + rect.width * 0.5, cy = rect.top + rect.height * 0.5;
    if (key === 'rose') {
      addSpark(cx, cy - 4, { count: 12, vy: -18, spread: 24, colors: ['#ffb9c8', '#ffe6a8', '#ffd1dc'] });
      if (running && spawnPetalBurst) spawnPetalBurst(cx, cy - rect.height * 0.12, coarse ? 12 : 22);
    } else if (key === 'planet') {
      addSpark(cx, cy, { count: 14, vy: -4, spread: 38, colors: ['#9be2ff', '#ffe8a8', '#d2c2ff'] });
      if (spawnMeteor) spawnMeteor(true);
    } else if (key === 'lighthouse') {
      addSpark(cx, cy - 18, { count: 12, vx: -18, vy: -6, spread: 26, colors: ['#fff4cc', '#ffd882', '#9be2ff'] });
    } else if (key === 'chair') {
      addSpark(cx - 16, cy - 10, { count: 10, vx: -26, vy: -6, spread: 18, colors: ['#ffebad', '#ffd882'] });
    } else if (key === 'fox') {
      addSpark(cx, cy + 4, { count: 10, vy: -16, spread: 34, colors: ['#ffebad', '#ffd382', '#fff4cc'] });
      if (running) meteorShower();
    } else if (key === 'plane') {
      for (let i = 0; i < 8; i++) {
        addSpark(cx - 24 + i * 6, cy + 12 - i * 2, { count: 1, vx: -18, vy: 4, spread: 5, colors: ['#9be2ff', '#fff4cc', '#d4e6ff'] });
      }
    } else {
      addSpark(cx, cy, { count: 8, vy: -9, spread: 24, colors: ['#ffebad', '#ffe098'] });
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

    // 同步场景几何锚点给星夜特效画布（玫瑰、巨型星环行星、浮空灯塔、斜向银河星尘弧线）
    const pt = (u, v) => ({ x: ox + u * iw * s, y: oy + v * ih * s });
    anchors = kind === 'mobile'
      ? {
          moon: pt(0.751, 0.541), moonR: 0.088 * ih * s, rose: pt(0.414, 0.750),
          planet: pt(0.7785, 0.540), ringA: 0.158 * iw * s, ringB: 0.029 * iw * s, ringTilt: -0.33, discR: 0.0745 * iw * s,
          planeTail: pt(0.08, 0.14), beacon: pt(0.884, 0.615),
          p1: pt(0.884, 0.645), p2: pt(0.884, 0.645),
          riverLeft: [pt(0.08, 0.14), pt(0.24, 0.24), pt(0.40, 0.32)],
          riverMain: [pt(0.120, 0.540), pt(0.500, 0.340), pt(0.920, 0.200)],
          scale: (ih * s) / 1152,
        }
      : {
          moon: pt(0.781, 0.610), moonR: 0.125 * ih * s, rose: pt(0.350, 0.748),
          planet: pt(0.803, 0.609), ringA: 0.103 * iw * s, ringB: 0.0185 * iw * s, ringTilt: -0.367, discR: 0.0475 * iw * s,
          planeTail: pt(0.10, 0.15), beacon: pt(0.890, 0.708),
          p1: pt(0.897, 0.746), p2: pt(0.897, 0.746),
          riverLeft: [pt(0.10, 0.15), pt(0.24, 0.24), pt(0.37, 0.32)],
          riverMain: [pt(0.240, 0.580), pt(0.550, 0.370), pt(0.920, 0.180)],
          scale: (ih * s) / 756,
        };
    Object.assign(anchors, { kind, ox, oy, sw: iw * s, sh: ih * s });
    if (onAnchors) onAnchors(ref, kind);

    for (const key of Object.keys(buttons)) {
      const coords = SPOTS[kind][key];
      const btn = buttons[key];
      if (!coords) {
        boxes[key] = null;
        btn.hidden = true;
        continue;
      }
      const [u0, v0, u1, v1] = coords;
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
  img.addEventListener('load', schedulePlace);
  if (window.seaTime && window.seaTime.layers && window.seaTime.layers.b612) {
    window.seaTime.layers.b612.addEventListener('load', schedulePlace);
  }
  if ('ResizeObserver' in window) new ResizeObserver(schedulePlace).observe(figure);
  new MutationObserver(schedulePlace).observe(document.documentElement, { attributes: true, attributeFilter: ['data-time'] });

  // ---------- 2. WebGL 活画层（让原画的星海波涛、飘动围巾、树冠麦穗、浮空小行星与银河真正动起来） ----------
  const GL_SCENES = {
    desktop: {
      mask: '/assets/hero/hero-b612-desktop-mask.png',
      scarf: [0.080, 0.625, 0.205, 0.695],
      p1: [0.897, 0.746, 0.032, 0.052],
      p2: [0.897, 0.746, 0.010, 0.010],
      sky: '/assets/hero/hero-b612-desktop-sky.webp',
      comet: [0.378, 0.312],
      plaza: [0.281, 0.845, 0.235, 0.118],
      sea: [0.66, 0.74],
      aurora: [0.36, 0.50, 0.21],
    },
    mobile: {
      mask: '/assets/hero/hero-b612-mobile-mask.png',
      scarf: [0.030, 0.660, 0.218, 0.722],
      p1: [0.884, 0.645, 0.040, 0.042],
      p2: [0.884, 0.645, 0.010, 0.010],
      sky: '/assets/hero/hero-b612-mobile-sky.webp',
      comet: [0.402, 0.250],
      plaza: [0.310, 0.799, 0.335, 0.076],
      sea: [0.74, 0.76],
      aurora: [0.33, 0.47, 0.19],
    },
  };
  const GL_VERT = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
      gl_Position = vec4(aPos, 0.0, 1.0);
    }`;
  const GL_FRAG = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
    #else
      precision mediump float;
    #endif
    varying vec2 vUv;
    uniform sampler2D uImage, uMask, uSky;
    uniform vec2 uScale, uOffset, uPx;
    uniform vec4 uScarf, uP1, uP2, uPlaza;
    uniform vec2 uComet, uSea, uLook;
    uniform vec3 uAurora;
    uniform float uTime, uAlpha;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                 mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
    }

    // 一道极光帘幕：下缘清楚，向上拉出一根根光柱，颜色从青绿过渡到紫、再到玫红
    vec3 curtain(vec2 p, float base, float id, float t) {
      float x = p.x * (1.0 + id * 0.28) + id * 3.7;
      float bend = (noise(vec2(x * 1.15 - t * 0.055, id * 7.0 + t * 0.03)) - 0.5) * 0.36
                 + (noise(vec2(x * 3.2 + t * 0.09, id * 11.0)) - 0.5) * 0.085;
      float d = base - p.x * 0.05 + bend - p.y;
      if (d < -0.03) return vec3(0.0);
      float len = 0.12 + 0.15 * noise(vec2(x * 2.0 + t * 0.10, id * 5.0));
      float body = smoothstep(-0.02, 0.025, d) * exp(-max(d, 0.0) / len);
      float rays = 0.35 + 0.65 * noise(vec2(x * 24.0 + bend * 26.0, t * 0.32 + id * 3.0));
      rays *= 0.62 + 0.38 * noise(vec2(x * 66.0 + bend * 40.0, t * 0.55));
      float patchy = smoothstep(0.30, 0.72, noise(vec2(x * 1.0 - t * 0.045, id * 13.0 + t * 0.022)));
      float up = clamp(d / (len * 2.1), 0.0, 1.0);
      vec3 col = mix(vec3(0.18, 0.95, 0.78), vec3(0.50, 0.46, 1.0), smoothstep(0.0, 0.34, up));
      col = mix(col, vec3(1.0, 0.42, 0.74), smoothstep(0.24, 0.72, up));
      return col * body * rays * patchy;
    }

    void main() {
      vec2 uv = vUv * uScale + uOffset;
      vec3 scene = texture2D(uSky, uv).rgb; // R 天空 · G 彗尾 · B 石台金线
      vec3 layers = texture2D(uMask, uv).rgb; // R 星海星云 · G 枝叶与围巾 · B 银河星云
      float m = layers.r;
      float t = uTime;

      // 1) 宇宙星海：极轻柔的星云丝雾微流（只做很微弱的慢速飘移，绝不做水波上下晃动），保持画笔清晰
      float d = clamp((uv.y - 0.44) / 0.44, 0.0, 1.0);
      float py = d * (1.65 - 0.55 * d);
      vec2 p = vec2(uv.x * 7.5, py * 6.0);
      float n1 = noise(p * vec2(0.9, 1.2) + vec2(-t * 0.09, t * 0.035));
      float n2 = noise(p * vec2(1.6, 1.9) + vec2(-t * 0.06, -t * 0.025) + 5.7);
      vec2 seaOffset = vec2((n1 - 0.5) * 0.9 + 0.18 * sin(t * 0.28 + p.x * 0.8), (n2 - 0.5) * 0.45);
      seaOffset *= 0.0020 * (0.4 + 0.6 * d) * m;
      if (m > 0.01) {
        float mDest = texture2D(uMask, uv + seaOffset).r;
        seaOffset *= smoothstep(0.10, 0.55, mDest);
      }

      // 2) 随星风轻飘的黄围巾 + 摇曳的树冠枝叶与前景麦穗
      vec2 otherOffset = vec2(0.0);
      if (layers.g > 0.01) {
        vec2 scOut = max(uScarf.xy - uv, uv - uScarf.zw);
        float inScarf = 1.0 - smoothstep(0.0, 4.0 * uPx.y, max(scOut.x, scOut.y));
        if (inScarf > 0.01) {
          float relX = clamp((uScarf.z - uv.x) / max(0.001, uScarf.z - uScarf.x), 0.0, 1.0);
          float flutter = sin(t * 2.5 - relX * 7.5) * 2.7 + sin(t * 3.8 - relX * 11.5) * 0.7;
          otherOffset += vec2(sin(t * 1.9 - relX * 4.5) * 0.8, flutter) * relX * uPx * layers.g * inScarf;
        }
        float leafMask = layers.g * (1.0 - inScarf);
        if (leafMask > 0.01) {
          float gust = 0.62 + 0.38 * sin(t * 0.35) * sin(t * 0.19 + 1.1);
          vec2 sway = vec2(sin(t * 1.15 + uv.y * 9.0 + uv.x * 4.0) + 0.45 * sin(t * 1.85 + uv.x * 15.0),
                           0.38 * sin(t * 1.35 + uv.x * 10.0));
          otherOffset += sway * 1.7 * gust * uPx * leafMask;
        }
      }

      // 3) 银河星云极慢的流动漂移
      if (layers.b > 0.01) {
        vec2 nebFlow = vec2(noise(uv * 4.5 + vec2(-t * 0.035, t * 0.018)) - 0.5,
                            noise(uv * 4.5 + vec2(t * 0.018, -t * 0.028) + 4.1) - 0.5);
        otherOffset += nebFlow * 3.6 * uPx * layers.b;
      }

      // 4) 远方两颗漂浮小行星的失重微浮
      float p1In = 1.0 - smoothstep(0.68, 1.0, length((uv - uP1.xy) / uP1.zw));
      float p2In = 1.0 - smoothstep(0.68, 1.0, length((uv - uP2.xy) / uP2.zw));
      otherOffset.y += (sin(t * 0.92) * 2.0 * p1In + sin(t * 0.70 + 1.9) * 1.7 * p2In) * uPx.y;

      vec3 color = texture2D(uImage, uv + seaOffset + otherOffset).rgb;

      // 4b) 悬崖下的云海：两组错开的位移交替淡入淡出，云一直往左飘，看不出循环
      float sea = scene.r * smoothstep(uSea.y - 0.05, uSea.y + 0.07, uv.y + (uv.x - uSea.x) * 0.12) * smoothstep(uSea.x - 0.05, uSea.x + 0.08, uv.x);
      if (sea > 0.01) {
        vec2 flow = vec2(0.034, -0.003) + (vec2(noise(uv * 5.0 + t * 0.03), noise(uv * 5.0 + 9.0 - t * 0.025)) - 0.5) * vec2(0.030, 0.022);
        float a1 = fract(t * 0.05), a2 = fract(a1 + 0.5);
        vec2 q1 = uv + flow * (a1 - 0.5), q2 = uv + flow * (a2 - 0.5);
        float clear = smoothstep(0.7, 1.0, min(texture2D(uSky, q1).r, texture2D(uSky, q2).r));
        vec3 drift = mix(texture2D(uImage, q1).rgb, texture2D(uImage, q2).rgb, abs(a1 * 2.0 - 1.0));
        color = mix(color, drift, sea * clear);
        // 云里偶尔透出一片柔光
        float lit = smoothstep(0.52, 0.9, noise(uv * vec2(5.0, 9.0) + vec2(t * 0.10, -t * 0.05)));
        color += color * vec3(1.0, 0.72, 0.86) * lit * 0.13 * sea * (1.0 - color);
      }

      // 5) 星海深空的极光光潮与细密星尘微芒（靠光影流转营造星海层次，而非液体反光）
      if (m > 0.01) {
        float tide1 = sin(uv.x * 6.2 - uv.y * 4.4 - t * 0.36 + n1 * 2.8) * 0.5 + 0.5;
        float tide2 = sin(uv.x * 3.8 + uv.y * 5.6 - t * 0.24 + n2 * 2.2) * 0.5 + 0.5;
        vec3 nebTint = mix(vec3(0.44, 0.84, 1.0), vec3(0.76, 0.58, 1.0), tide2);
        nebTint = mix(nebTint, vec3(1.0, 0.89, 0.64), smoothstep(0.55, 0.94, tide1 * tide2) * 0.58);
        float glowBand = smoothstep(0.24, 0.88, tide1 * 0.68 + tide2 * 0.32);
        color += nebTint * glowBand * 0.09 * m * (1.0 - color * 0.45);

        // 细密星尘微芒：每个小格里一颗位置随机的圆形微星，各按自己的节奏明灭
        vec2 sp = vec2(uv.x * uPx.y / uPx.x, uv.y) * 46.0;
        vec2 cell = floor(sp);
        float seed = hash(cell);
        vec2 at = 0.2 + 0.6 * vec2(hash(cell + 3.1), hash(cell + 7.7));
        float dist = length(fract(sp) - at);
        float wave = 0.5 + 0.5 * sin(t * (0.25 + 0.7 * seed) + seed * 60.0);
        float blink = 0.16 + 0.84 * wave * wave * wave; // 一直都在，只是缓缓明暗，不会凭空冒出来
        float dustSpark = (exp(-dist * dist * 1500.0) + 0.16 * exp(-dist * dist * 110.0)) * blink * step(0.42, seed) * m;
        vec3 sparkCol = mix(vec3(0.78, 0.92, 1.0), vec3(1.0, 0.86, 0.80), hash(cell + 1.7));
        color += sparkCol * dustSpark * 0.9;
      }

      // 6) 银河星云的轻柔星辉呼吸
      if (layers.b > 0.01) {
        float nebBreath = 0.5 + 0.5 * sin(t * 0.38 + uv.x * 3.6 - uv.y * 2.8);
        color += vec3(0.68, 0.78, 1.0) * nebBreath * 0.08 * layers.b * (1.0 - color * 0.55);
      }

      float aspect = uPx.y / uPx.x;
      // 7) 大片流动极光，只落在天空里，被椅子、狐狸和行星挡住
      if (scene.r > 0.01 && uv.y < 0.72) {
        vec2 ap = vec2(uv.x * aspect, uv.y) + uLook * 0.012;
        vec3 aur = curtain(ap, uAurora.x, 0.0, t) * 0.95 + curtain(ap, uAurora.y, 1.0, t) * 0.70 + curtain(ap, uAurora.z, 2.0, t) * 0.85;
        aur *= scene.r * (1.0 - smoothstep(0.52, 0.72, uv.y)) * 1.12;
        color = 1.0 - (1.0 - color) * (1.0 - clamp(aur, 0.0, 0.85));
      }

      // 8) 彗尾流光：光丝从彗核向外奔流，带一点虹彩；彗核轻轻脉动
      vec2 cv = (uv - uComet) * vec2(aspect, 1.0);
      float cd = length(cv);
      if (scene.g > 0.01) {
        float ca = atan(cv.y, cv.x);
        float f1 = noise(vec2(ca * 30.0, cd * 7.0 - t * 1.25));
        float f2 = noise(vec2(ca * 74.0 + 5.0, cd * 17.0 - t * 2.6));
        vec3 irid = 0.5 + 0.5 * cos(6.2832 * (ca * 1.1 + cd * 0.6 + vec3(0.0, 0.33, 0.67)) - t * 0.35);
        color += mix(vec3(0.78, 0.92, 1.0), irid, 0.6) * scene.g * (f1 * f1 * 0.62 + f2 * f2 * f2 * 0.85) * (1.0 - color * 0.55);
      }
      float beat = 0.75 + 0.25 * sin(t * 1.7) * sin(t * 0.6 + 1.0);
      color += vec3(0.55, 0.88, 1.0) * exp(-cd * cd / 0.0016) * 0.5 * beat * scene.r;

      // 9) 石台星盘：两束光沿金线缓缓转动，并从玫瑰处一圈圈荡开
      vec2 gv = (uv - uPlaza.xy) / uPlaza.zw;
      float gr = length(gv);
      if (gr < 1.05) {
        float turn = cos(atan(gv.y, gv.x) - t * 0.42);
        float sweep = pow(abs(turn), 14.0);
        float ph = fract(t * 0.085);
        float ring = exp(-pow((gr - ph * 1.2) / 0.075, 2.0)) * (1.0 - ph) * smoothstep(0.0, 0.12, ph);
        color += vec3(1.0, 0.76, 0.34) * scene.b * (0.22 + 1.05 * sweep + 1.5 * ring);
        color += color * vec3(1.0, 0.70, 0.36) * (1.0 - scene.r) * (sweep * 0.22 + ring * 0.45) * smoothstep(1.02, 0.85, gr);
      }

      gl_FragColor = vec4(clamp(color, 0.0, 1.0), uAlpha);
    }`;

  let glCanvas = null, gl = null, glProg = null, glU = null, glTexImg = null, glTexMask = null, glTexSky = null;
  let glState = 'idle', glKind = '', glImgSrc = '', glReady = false, glW = 0, glH = 0;

  // 鼠标位置（-1～1，平滑跟随）：极光和花瓣随视线有一点远近层次
  const look = { x: 0, y: 0, tx: 0, ty: 0 };

  function makeGlTex() {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }
  function loadBitmap(url) {
    if (window.createImageBitmap && window.fetch) {
      return fetch(url).then((r) => { if (!r.ok) throw new Error(r.status); return r.blob(); }).then((b) => createImageBitmap(b));
    }
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
  }
  function uploadGlTex(unit, tex, bmp) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    if (bmp && bmp.close) bmp.close();
  }
  async function initGl() {
    if (glState !== 'idle') return;
    glState = 'init';
    glCanvas = document.createElement('canvas');
    glCanvas.className = 'b612-gl';
    glCanvas.setAttribute('aria-hidden', 'true');
    gl = glCanvas.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: !coarse }); // 没有显卡加速的电脑：只留静态插画和花瓣
    if (!gl) { glState = 'off'; Perf.heroDone(); return; }
    try {
      const parallel = gl.getExtension('KHR_parallel_shader_compile');
      glProg = gl.createProgram();
      const vs = gl.createShader(gl.VERTEX_SHADER), fs = gl.createShader(gl.FRAGMENT_SHADER);
      gl.shaderSource(vs, GL_VERT); gl.compileShader(vs);
      gl.shaderSource(fs, GL_FRAG); gl.compileShader(fs);
      gl.attachShader(glProg, vs); gl.attachShader(glProg, fs); gl.linkProgram(glProg);
      if (parallel) {
        await new Promise((res) => {
          const poll = () => (gl.getProgramParameter(glProg, parallel.COMPLETION_STATUS_KHR) ? res() : setTimeout(poll, 30));
          poll();
        });
      }
      if (!gl.getProgramParameter(glProg, gl.LINK_STATUS)) throw new Error('b612 webgl link');
    } catch (err) {
      glState = 'off'; gl = null; Perf.heroDone(); return;
    }
    gl.useProgram(glProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(glProg, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    glU = {};
    for (const name of ['uImage', 'uMask', 'uSky', 'uPlaza', 'uComet', 'uSea', 'uLook', 'uAurora', 'uScale', 'uOffset', 'uPx', 'uScarf', 'uP1', 'uP2', 'uTime', 'uAlpha']) {
      glU[name] = gl.getUniformLocation(glProg, name);
    }
    gl.uniform1i(glU.uImage, 0);
    gl.uniform1i(glU.uMask, 1);
    gl.uniform1i(glU.uSky, 2);
    glTexImg = makeGlTex();
    glTexMask = makeGlTex();
    glTexSky = makeGlTex();
    canvas.before(glCanvas);
    glState = 'ready';
    syncGlTextures();
  }
  async function syncGlTextures() {
    if (glState !== 'ready' || !anchors) return;
    const bImg = (window.seaTime && window.seaTime.layers && window.seaTime.layers.b612) || img;
    const src = bImg && bImg.currentSrc;
    const kind = anchors.kind;
    if (!src || (src === glImgSrc && kind === glKind)) return;
    const wantSrc = src, wantKind = kind;
    try {
      const jobs = [loadBitmap(wantSrc)];
      if (wantKind !== glKind) jobs.push(loadBitmap(GL_SCENES[wantKind].mask), loadBitmap(GL_SCENES[wantKind].sky));
      const res = await Promise.all(jobs);
      if (!gl) { res.forEach((b) => b && b.close && b.close()); return; }
      uploadGlTex(0, glTexImg, res[0]);
      if (res[1]) uploadGlTex(1, glTexMask, res[1]);
      if (res[2]) uploadGlTex(2, glTexSky, res[2]);
      glImgSrc = wantSrc;
      glKind = wantKind;
      glReady = true;
    } catch (err) { /* 加载失败时自动保留下方静态插画 */ }
    Perf.heroDone();
  }
  function drawGl(t, k) {
    if (!glReady || !gl || !anchors || !w || !h) return;
    const gs = Math.min(dpr, coarse ? 1.25 : 1.5) * Perf.q;
    const gw = Math.round(w * gs), gh = Math.round(h * gs);
    if (gw !== glW || gh !== glH) {
      glW = glCanvas.width = gw;
      glH = glCanvas.height = gh;
      gl.viewport(0, 0, gw, gh);
    }
    const A = anchors, sc = GL_SCENES[A.kind];
    gl.useProgram(glProg);
    gl.uniform2f(glU.uScale, w / A.sw, h / A.sh);
    gl.uniform2f(glU.uOffset, -A.ox / A.sw, -A.oy / A.sh);
    gl.uniform2f(glU.uPx, 1 / A.sw, 1 / A.sh);
    gl.uniform4f(glU.uScarf, sc.scarf[0], sc.scarf[1], sc.scarf[2], sc.scarf[3]);
    gl.uniform4f(glU.uP1, sc.p1[0], sc.p1[1], sc.p1[2], sc.p1[3]);
    gl.uniform4f(glU.uP2, sc.p2[0], sc.p2[1], sc.p2[2], sc.p2[3]);
    gl.uniform4f(glU.uPlaza, sc.plaza[0], sc.plaza[1], sc.plaza[2], sc.plaza[3]);
    gl.uniform2f(glU.uComet, sc.comet[0], sc.comet[1]);
    gl.uniform2f(glU.uSea, sc.sea[0], sc.sea[1]);
    gl.uniform2f(glU.uLook, look.x, look.y);
    gl.uniform3f(glU.uAurora, sc.aurora[0], sc.aurora[1], sc.aurora[2]);
    gl.uniform1f(glU.uTime, t);
    gl.uniform1f(glU.uAlpha, k);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function clearGl() {
    if (glCanvas && (glCanvas.width || glCanvas.height)) {
      glCanvas.width = 0; glCanvas.height = 0; glW = 0; glH = 0;
    }
  }

  // ---------- 3. 星夜微光叠加画布（星点闪烁、金色星河微尘、树梢金瓣、草坡星萤、流星） ----------
  if (!window.HTMLCanvasElement) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'b612-layer';
  canvas.setAttribute('aria-hidden', 'true');
  figure.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  const rand = (a, b) => a + Math.random() * (b - a);
  const smooth = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 120));
  const breathe = () => new Promise((r) => (window.requestIdleCallback ? requestIdleCallback(r, { timeout: 300 }) : setTimeout(r, 30)));
  // 小贴图在内存里画，不用等显卡（显卡正忙着编译时，等一次要卡两三百毫秒）
  const inMemory = { willReadFrequently: !coarse };

  // ---- 发光贴图 ----
  function makeGlow(rgb, size = 64) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d', inMemory);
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
  // 星芒：仿望远镜照片里的衍射光。四道极细的长芒越往外越淡，芒尖一侧偏冷一侧偏暖，中间是柔和的光核和一圈很淡的虹晕。
  // 逐像素算好存成贴图，放大也不会有硬边
  async function makeFlare(rgb, size = 256) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d', inMemory);
    const im = g.createImageData(size, size), px = im.data;
    const base = rgb.split(',').map(Number), cold = [176, 214, 255], rose = [255, 196, 214];
    const spike = (along, across, len) => {
      const d = Math.abs(along) / len;
      if (d >= 1) return 0;
      return Math.pow(1 - d, 3) * Math.exp(-Math.abs(across) / (0.0045 + 0.012 * Math.pow(1 - d, 5)));
    };
    for (let j = 0, i = 0; j < size; j++) {
      if (j && j % 64 === 0) await breathe(); // 分四段算，慢电脑上也不会卡住
      for (let k = 0; k < size; k++, i += 4) {
        const x = (k + 0.5) / size * 2 - 1, y = (j + 0.5) / size * 2 - 1;
        const r2 = x * x + y * y, rr = Math.sqrt(r2);
        const dx = (x + y) * 0.7071, dy = (x - y) * 0.7071;
        const lines = spike(y, x, 0.98) + spike(x, y, 0.74) * 0.9 + (spike(dx, dy, 0.30) + spike(dy, dx, 0.30)) * 0.32;
        const core = Math.exp(-r2 / 0.0011) + 0.42 * Math.exp(-r2 / 0.008) + 0.10 * Math.exp(-r2 / 0.05);
        const ring = 0.030 * Math.exp(-Math.pow((rr - 0.40) / 0.045, 2));
        const v = (lines * 0.9 + core + ring) * Math.max(0, 1 - Math.pow(rr, 6));
        const far = Math.min(1, rr * 1.7), side = x + y > 0 ? rose : cold; // 芒尖的色散
        for (let q = 0; q < 3; q++) {
          const white = 255 + (base[q] - 255) * Math.min(1, rr * 6);
          px[i + q] = white + (side[q] - white) * far * 0.65;
        }
        px[i + 3] = Math.min(255, v * 255);
      }
    }
    g.putImageData(im, 0, 0);
    return c;
  }
  const TINT = {
    warm: '255, 244, 214', gold: '255, 218, 148', cool: '206, 224, 255',
    cyan: '132, 224, 255', violet: '188, 162, 255', pink: '255, 178, 198',
  };
  // 玫瑰花瓣：心形缺口、内深外浅的一小片，blur 越大越像贴近镜头的虚化前景
  function makePetal(inner, outer, blur) {
    const size = 96, c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d', inMemory);
    const paint = () => {
      const grad = g.createRadialGradient(0, 24, 3, 0, 0, 44);
      grad.addColorStop(0, `rgb(${inner})`);
      grad.addColorStop(0.62, `rgb(${outer})`);
      grad.addColorStop(1, 'rgb(255, 222, 228)');
      g.fillStyle = grad;
      g.beginPath();
      g.moveTo(0, 32);
      g.bezierCurveTo(-34, 18, -34, -24, -9, -31);
      g.quadraticCurveTo(0, -30, 2, -23);
      g.quadraticCurveTo(6, -31, 14, -29);
      g.bezierCurveTo(34, -20, 32, 18, 0, 32);
      g.fill();
    };
    g.translate(size / 2, size / 2);
    if (blur) {
      // 不用 ctx.filter（Safari 不支持）：错位叠画几遍，边缘自然发虚
      g.globalAlpha = 0.09;
      for (let i = 0; i < 26; i++) {
        const a = i * 2.4, d = blur * Math.sqrt(i / 26);
        g.save(); g.translate(Math.cos(a) * d, Math.sin(a) * d); g.scale(0.82, 0.82); paint(); g.restore();
      }
    } else {
      paint();
      g.strokeStyle = 'rgba(255, 236, 240, 0.35)'; g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(0, 30); g.quadraticCurveTo(-3, 4, 1, -20); g.stroke();
    }
    return c;
  }
  const petalArt = { near: [], far: [] };
  const ringDust = [];
  const glows = {};
  let flareWarm = null, flareCool = null, assetsJob = null;
  const glowCache = new Map();
  let spawnMeteor = null, spawnPetalBurst = null;
  // 贴图分几次做，中间让浏览器喘口气
  function ensureAssets() { return assetsJob || (assetsJob = makeAssets()); }
  async function makeAssets() {
    for (const [k, rgb] of Object.entries(TINT)) glows[k] = makeGlow(rgb);
    await breathe();
    flareWarm = await makeFlare(TINT.warm);
    await breathe();
    flareCool = await makeFlare(TINT.cool);
    await breathe();
    for (const [inner, outer] of [['176, 22, 62', '240, 92, 128'], ['206, 52, 96', '255, 146, 172'], ['150, 14, 48', '222, 62, 98']]) {
      petalArt.far.push(makePetal(inner, outer, 0));
      petalArt.near.push(makePetal(inner, outer, 9));
    }
    const petalWant = coarse ? 11 : 20;
    for (let i = 0; i < petalWant; i++) petals.push(newPetal(true, i < petalWant * 0.16));
    for (let i = 0; i < (coarse ? 16 : 30); i++) {
      ringDust.push({ a: rand(0, Math.PI * 2), r: rand(0.80, 1.02), v: rand(0.05, 0.085), sp: rand(1.2, 3), ph: rand(0, 6.28), size: rand(4, 8.5), glow: Math.random() < 0.6 ? glows.warm : glows.cyan });
    }
    // 1) 沿画中金色星河弧线流淌的细碎星尘
    const riverWant = coarse ? 18 : 32;
    for (let i = 0; i < riverWant; i++) {
      const left = i >= riverWant * 0.78;
      river.push({
        left, u: Math.random(), speed: rand(0.035, 0.085),
        spread: rand(-1, 1), amp: rand(4, 14), ph: rand(0, Math.PI * 2),
        size: rand(3.5, 9.5), sp: rand(1.1, 2.4),
        glow: Math.random() < 0.65 ? glows.gold : (Math.random() < 0.5 ? glows.cyan : glows.warm),
      });
    }
    // 2) 玫瑰罩与石盘露台边缘升起的暖金星萤
    const fireflyWant = coarse ? 7 : 12;
    for (let i = 0; i < fireflyWant; i++) {
      fireflies.push({
        x: rand(0.14, 0.46), y: rand(0.66, 0.90),
        vx: rand(-0.004, 0.005), vy: -rand(0.004, 0.011),
        ph: rand(0, Math.PI * 2), sp: rand(0.9, 1.9),
        size: rand(5, 10.5),
        glow: Math.random() < 0.78 ? glows.gold : glows.warm,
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
  // 把插画缩小画到离屏画布上，取星海地平线以上、比周围亮很多的局部亮点；避开弯月和飞机。结果按插画比例记下，任何屏幕都对得上
  const SKY = {
    desktop: { horizon: 0.66, moon: [0.781, 0.610, 0.10], want: 88, flares: 8, width: 720 },
    mobile: { horizon: 0.68, moon: [0.751, 0.541, 0.12], want: 60, flares: 6, width: 432 },
  };
  const painted = { desktop: null, mobile: null };
  const scanning = { desktop: false, mobile: false };

  async function scanStars(el, kind) {
    await ensureAssets();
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
    // 只在天空里找：椅背、石台边缘的高光也是「局部亮点」，用天空蒙版（R 通道）排除，四周留几像素余地
    let skyR = null;
    try {
      const bmp = await loadBitmap(GL_SCENES[kind].sky);
      g.drawImage(bmp, 0, 0, W, H);
      if (bmp.close) bmp.close();
      skyR = g.getImageData(0, 0, W, H).data;
    } catch (err) { /* 蒙版没加载到：照旧只按亮度找 */ }
    const inSky = (x, y) => {
      if (!skyR) return true;
      for (const [dx, dy] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]]) {
        const X = Math.min(W - 1, Math.max(0, x + dx)), Y = Math.min(H - 1, Math.max(0, y + dy));
        if (skyR[(Y * W + X) * 4] < 200) return false;
      }
      return true;
    };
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
    const [mu, mv, mr] = geo.moon;
    const moonX = mu * W, moonY = mv * H, moonR = mr * H * 2.2;
    const planeBox = SPOTS[kind].plane;
    const cand = [];
    const yMax = Math.floor(H * geo.horizon);
    for (let y = 3; y < yMax; y++) {
      for (let x = 3; x < W - 3; x++) {
        const i = y * W + x, L = lum[i];
        if (L < 126 || L < lum[i - 1] || L < lum[i + 1] || L < lum[i - W] || L < lum[i + W]) continue;
        const contrast = L - mean(x, y);
        if (contrast < 34) continue;
        const u = x / W, v = y / H;
        if (Math.hypot(x - moonX, y - moonY) < moonR || !inSky(x, y)) continue;
        if (planeBox && u > planeBox[0] - 0.03 && u < planeBox[2] + 0.03 && v > planeBox[1] - 0.04 && v < planeBox[3] + 0.04) continue;
        cand.push({ u, v, c: contrast });
      }
    }
    cand.sort((a, b) => b.c - a.c);
    const picked = [], gap = 9; // 缩小图上至少隔 9 像素，星点疏密得当不抢画
    for (const p of cand) {
      if (picked.length >= geo.want) break;
      if (picked.some((q) => Math.abs(q.u - p.u) * W < gap && Math.abs(q.v - p.v) * H < gap)) continue;
      picked.push(p);
    }
    const top = picked.length ? picked[0].c : 1;
    return picked.map((p, i) => {
      const b = Math.min(1, 0.42 + 0.58 * p.c / top);
      return {
        u: p.u, v: p.v, b,
        size: (coarse ? 5.5 : 6.5) + b * 7,
        f1: rand(0.3, 0.9), f2: rand(1.1, 2.2), p1: rand(0, Math.PI * 2), p2: rand(0, Math.PI * 2),
        glow: Math.random() < 0.65 ? glows.warm : glows.cool,
        flare: i < geo.flares ? (Math.random() < 0.65 ? flareWarm : flareCool) : null,
      };
    });
  }

  onAnchors = (el, kind) => {
    syncGlTextures();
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
  let river = [], fireflies = [], petals = [], sparks = [], meteors = [];
  let nextShower = 7, nextMeteor = 2.6, nextRoseSpark = 2.0, nextPetal = 0.7, nextPlaneWisp = 0.6;
  let running = false, visible = false, raf = 0, last = 0, b612Strength = 0, frameCount = 0;

  // 二次贝塞尔取点：让星尘沿着画里金色星河的真实弧线流淌
  function quadAt(pts, u) {
    const m = 1 - u;
    return {
      x: m * m * pts[0].x + 2 * m * u * pts[1].x + u * u * pts[2].x,
      y: m * m * pts[0].y + 2 * m * u * pts[1].y + u * u * pts[2].y,
    };
  }

  const METEOR_TINTS = ['255, 240, 205', '176, 228, 255', '255, 190, 222', '206, 186, 255', '172, 255, 232'];
  spawnMeteor = (fromMoon = false, shower = false) => {
    if (!w || !h || meteors.length >= (shower ? 14 : 4)) return;
    const toLeft = fromMoon || shower ? true : Math.random() < 0.74;
    const x0 = shower ? rand(0.34, 1.08) * w : fromMoon && anchors ? anchors.moon.x - rand(10, 45) : rand(toLeft ? 0.42 : 0.12, toLeft ? 0.90 : 0.58) * w;
    const y0 = shower ? rand(-0.04, 0.26) * h : fromMoon && anchors ? anchors.moon.y + rand(-10, 22) : rand(0.05, 0.24) * h;
    const len = rand(shower ? 200 : 230, 400) * Math.min(1.25, Math.max(0.6, w / 1100));
    const ang = shower ? Math.PI - rand(0.40, 0.50) : toLeft ? Math.PI - rand(0.30, 0.46) : rand(0.30, 0.46);
    meteors.push({
      x0, y0, dx: Math.cos(ang) * len, dy: Math.sin(ang) * len,
      age: 0, dur: rand(0.85, 1.35), shed: 0, wide: rand(0.75, 1.25), tint: METEOR_TINTS[(Math.random() * METEOR_TINTS.length) | 0],
    });
  };

  // 随风飘过画面的玫瑰花瓣（坐标按画面比例，尺寸变了也不用重排）；near 是贴近镜头的大片虚化花瓣
  function newPetal(anywhere, near = false) {
    const depth = near ? rand(1.7, 2.4) : rand(0.45, 1.1);
    return {
      near, depth, art: (Math.random() * 3) | 0,
      x: anywhere ? rand(-0.05, 1.05) : rand(-0.30, -0.04), y: anywhere ? rand(0.12, 0.95) : rand(0.30, 1.0),
      vx: rand(0.022, 0.038) * (0.55 + depth * 0.45), vy: -rand(0.002, 0.012),
      size: near ? rand(44, 72) : 13 + depth * rand(12, 20),
      ang: rand(0, 6.28), spin: rand(-0.7, 0.7), flip: rand(0, 6.28), fv: rand(0.7, 1.7), sway: rand(0, 6.28),
      alpha: near ? rand(0.26, 0.42) : rand(0.62, 0.95), age: 0, dur: 0,
    };
  }
  // 点玫瑰时从花上扬起的一捧花瓣，飘一阵就淡去
  spawnPetalBurst = (x, y, n = 16) => {
    if (!w || !h || petals.length > 70) return;
    for (let i = 0; i < n; i++) {
      const pt = newPetal(true);
      Object.assign(pt, { x: x / w + rand(-0.012, 0.012), y: y / h + rand(-0.02, 0.01), vx: rand(-0.02, 0.09), vy: -rand(0.05, 0.15), size: rand(16, 30), alpha: 0.95, dur: rand(3.6, 6), fv: rand(1.4, 3) });
      petals.push(pt);
    }
  };
  // 一场流星雨：十来颗彩色流星从同一片天区陆续落下
  function meteorShower() {
    const n = coarse ? 7 : 12;
    for (let i = 0; i < n; i++) setTimeout(() => { if (running && isB612()) spawnMeteor(false, true); }, i * rand(130, 260));
  }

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
    clearGl();
    w = 0; h = 0;
  }

  function addSpark(x, y, opts = {}) {
    if (!running || b612Strength < 0.2 || sparks.length > 100) return;
    const n = opts.count || (opts.burst ? 6 : 1);
    const colors = opts.colors || ['#ffebad'];
    const spread = opts.spread || (opts.burst ? 26 : 12);
    const vxBase = opts.vx !== undefined ? opts.vx : 6;
    const vyBase = opts.vy !== undefined ? opts.vy : -5;
    const big = opts.burst || n > 1;
    for (let i = 0; i < n; i++) {
      const ang = rand(0, Math.PI * 2);
      const spd = rand(spread * 0.35, spread);
      sparks.push({
        x: x + rand(-4, 4), y: y + rand(-4, 4),
        vx: Math.cos(ang) * spd + vxBase, vy: Math.sin(ang) * spd + vyBase,
        size: big ? rand(5.5, 10) : rand(4.5, 8),
        star: Math.random() < (big ? 0.35 : 0.25),
        glow: glowFor(colors[i % colors.length]),
        age: 0, dur: big ? rand(0.75, 1.25) : rand(0.5, 0.9), drag: 0.96,
      });
    }
  }

  if (!coarse) {
    figure.addEventListener('pointermove', (e) => {
      const r = figure.getBoundingClientRect();
      look.tx = ((e.clientX - r.left) / r.width) * 2 - 1;
      look.ty = ((e.clientY - r.top) / r.height) * 2 - 1;
    }, { passive: true });
    figure.addEventListener('pointerleave', () => { look.tx = 0; look.ty = 0; });
  }
  figure.addEventListener('pointerdown', (e) => {
    if (!isB612() || !running || (e.target instanceof Element && e.target.closest('.b612-spot'))) return;
    const r = figure.getBoundingClientRect();
    addSpark(e.clientX - r.left, e.clientY - r.top, { burst: true, colors: ['#ffebad', '#fff6dc', '#c6e4ff'] });
  }, { passive: true });

  function step(dt) {
    const target = (window.seaTime && window.seaTime.weights && window.seaTime.weights[3]) || (isB612() ? 1 : 0);
    b612Strength += (target - b612Strength) * Math.min(1, dt * 4);

    look.x += (look.tx - look.x) * Math.min(1, dt * 2.5);
    look.y += (look.ty - look.y) * Math.min(1, dt * 2.5);
    // 0) 玫瑰花瓣乘着星风往右上方飘
    const gust = 1 + 0.45 * Math.sin(last / 1000 * 0.33) + 0.25 * Math.sin(last / 1000 * 0.81 + 1.3);
    for (let i = petals.length - 1; i >= 0; i--) {
      const pt = petals[i];
      pt.age += dt;
      if (pt.dur) { pt.vx += (0.03 - pt.vx) * dt * 0.9; pt.vy += (0.004 - pt.vy) * dt * 0.9; }
      pt.x += pt.vx * gust * dt;
      pt.y += (pt.vy + Math.sin(pt.age * 0.9 + pt.sway) * 0.012) * dt;
      pt.ang += pt.spin * dt;
      pt.flip += pt.fv * dt;
      if (pt.dur ? pt.age > pt.dur : (pt.x > 1.12 || pt.y < -0.1)) {
        if (pt.dur) petals.splice(i, 1);
        else petals[i] = newPetal(false, pt.near);
      }
    }
    for (const d of ringDust) d.a += d.v * dt;
    // 1) 沿金色星河流淌的微星
    for (const r of river) {
      r.u += r.speed * dt;
      if (r.u > 1) { r.u -= 1; r.spread = rand(-1, 1); }
    }
    // 2) 玫瑰罩与石盘露台边缘升起的暖金星萤
    for (const f of fireflies) {
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if (f.y < 0.56 || f.x < 0.10 || f.x > 0.50) {
        f.x = rand(0.14, 0.46);
        f.y = rand(0.72, 0.90);
        f.vx = rand(-0.004, 0.005);
        f.vy = -rand(0.004, 0.011);
      }
    }
    // 3) 流星（支持偶发双流星与点击弯月召唤）
    for (let i = meteors.length - 1; i >= 0; i--) {
      const mt = meteors[i];
      mt.age += dt;
      if (mt.age >= mt.dur) { meteors.splice(i, 1); continue; }
      if ((mt.shed += dt) > 0.05) {
        mt.shed = 0;
        const p = mt.age / mt.dur;
        const e = 1 - (1 - p) * (1 - p);
        sparks.push({
          x: mt.x0 + mt.dx * e, y: mt.y0 + mt.dy * e,
          vx: rand(-5, 5), vy: rand(3, 10), size: rand(3.2, 6), star: false, glow: glows.warm,
          age: 0, dur: rand(0.4, 0.72), drag: 0.9,
        });
      }
    }
    if (b612Strength > 0.7 && w > 280 && h > 220) {
      nextMeteor -= dt;
      if (nextMeteor <= 0) {
        spawnMeteor(false);
        // 偶尔形成柔和的双流星
        if (Math.random() < 0.34) setTimeout(() => { if (running && isB612()) spawnMeteor(false); }, 360);
        nextMeteor = rand(2.8, 6.2);
      }
      nextShower -= dt;
      if (nextShower <= 0) { meteorShower(); nextShower = rand(24, 38); }
    }

    // 5) V3 科幻小王子场景无树冠，保留玫瑰微光与飞船星尘飘带

    // 6) 双翼飞机后方极淡的银金星雾尾迹
    if (anchors && b612Strength > 0.7 && boxes.plane && (nextPlaneWisp -= dt) <= 0) {
      nextPlaneWisp = rand(0.55, 1.0);
      const k = anchors.scale;
      sparks.push({
        x: anchors.planeTail.x + rand(-2, 2) * k, y: anchors.planeTail.y + rand(-2, 2) * k,
        vx: rand(-14, -9) * k, vy: rand(-5, -2) * k,
        size: rand(3.5, 6) * Math.max(0.7, k), star: false, glow: glows.cool,
        age: 0, dur: rand(1.1, 1.8), drag: 0.97,
      });
    }

    // 7) 玫瑰偶尔飘起一粒粉金色微光
    if (anchors && b612Strength > 0.7 && (nextRoseSpark -= dt) <= 0) {
      nextRoseSpark = rand(1.9, 3.8);
      const k = anchors.scale;
      sparks.push({
        x: anchors.rose.x + rand(-5, 5) * k, y: anchors.rose.y - 12 * k,
        vx: rand(-3.5, 3.5), vy: rand(-15, -9), size: rand(5, 7.8), star: false,
        glow: Math.random() < 0.6 ? glows.pink : glows.gold, age: 0, dur: rand(1.4, 2.1), drag: 0.995, sway: rand(0, 6),
      });
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i];
      s.age += dt;
      s.x += (s.vx + (s.sway !== undefined ? Math.sin(s.age * 3 + s.sway) * 6 : 0)) * dt;
      s.y += s.vy * dt;
      s.vx *= s.drag; s.vy *= s.drag;
      if (s.age >= s.dur) sparks.splice(i, 1);
    }
  }

  function draw(t) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, h);
    const k = b612Strength;
    if (k < 0.01) return;
    drawGl(t, k);
    ctx.globalCompositeOperation = 'lighter';
    const A = anchors;

    if (A) {
      const rk = A.scale;

      // 1) 沿画中金色星河弧线流淌的微光星尘
      for (const r of river) {
        const base = quadAt(r.left ? A.riverLeft : A.riverMain, r.u);
        const edge = Math.sin(r.u * Math.PI);
        const pulse = 0.45 + 0.55 * Math.sin(t * r.sp + r.ph);
        const x = base.x + r.spread * 22 * rk;
        const y = base.y + r.spread * 12 * rk + Math.sin(t * 1.1 + r.ph) * r.amp * 0.45 * rk;
        const a = edge * (0.28 + 0.55 * pulse) * k;
        const sz = r.size * (0.85 + 0.35 * pulse) * Math.max(0.72, rk);
        sprite(r.glow, x, y, sz, a);
      }

      // 3) 巨型星环行星微弱大气光晕 + 浮空灯塔暖金灯火呼吸
      const breath = 0.5 + 0.5 * Math.sin(t * 0.55);
      sprite(glows.cyan, A.moon.x, A.moon.y, A.moonR * (2.6 + 0.14 * breath), (0.055 + 0.025 * breath) * k);
      if (A.beacon) {
        const lamp = 0.65 + 0.35 * Math.sin(t * 1.9);
        sprite(glows.warm, A.beacon.x, A.beacon.y, 38 * rk * (0.9 + 0.25 * lamp), (0.28 + 0.22 * lamp) * k);
        sprite(flareWarm, A.beacon.x, A.beacon.y, 92 * rk * (0.92 + 0.12 * lamp), (0.32 + 0.24 * lamp) * k);
      }

      // 4) 画里的星星：只做轻微的明暗呼吸，几颗亮星一直带着淡淡的星芒，不会突然冒出或消失
      const list = painted[A.kind];
      if (list) {
        for (const s of list) {
          const x = A.ox + s.u * A.sw, y = A.oy + s.v * A.sh;
          if (x < -12 || y < -12 || x > w + 12 || y > h + 12) continue;
          const s1 = 0.5 + 0.5 * Math.sin(t * s.f1 + s.p1);
          const s2 = 0.5 + 0.5 * Math.sin(t * s.f2 + s.p2);
          const tw = s1 * s1 * (0.5 + 0.5 * s2);
          sprite(s.glow, x, y, s.size * (0.85 + 0.52 * tw), (0.18 + 0.6 * tw) * s.b * k);
          if (s.flare) {
            sprite(s.flare, x, y, s.size * (5.4 + 0.5 * tw), (0.30 + 0.14 * tw) * k);
          }
        }
      }

      // 5) 玫瑰全息玻璃罩温柔暖光 + 浮空岛微光
      sprite(glows.pink, A.rose.x, A.rose.y - 4 * rk, 68 * rk * (0.94 + 0.08 * Math.sin(t * 1.4)), (0.2 + 0.08 * Math.sin(t * 1.4)) * k);
      sprite(glows.gold, A.rose.x, A.rose.y + 8 * rk, 54 * rk * (0.94 + 0.08 * Math.sin(t * 1.1)), (0.15 + 0.06 * Math.sin(t * 1.1)) * k);
      sprite(glows.cyan, A.p1.x, A.p1.y, 44 * rk * (0.95 + 0.08 * Math.sin(t * 0.7)), (0.08 + 0.04 * Math.sin(t * 0.7)) * k);
      sprite(glows.warm, A.p2.x, A.p2.y, 36 * rk * (0.95 + 0.08 * Math.sin(t * 0.55 + 2)), (0.09 + 0.04 * Math.sin(t * 0.55 + 2)) * k);
    }

    // 6) 行星环上缓缓绕行的碎光，转到星球背后时看不见
    if (A && A.ringA) {
      const ct = Math.cos(A.ringTilt), st = Math.sin(A.ringTilt);
      for (const d of ringDust) {
        const ex = Math.cos(d.a) * A.ringA * d.r, ey = Math.sin(d.a) * A.ringB * d.r;
        if (ey < 0 && Math.hypot(ex, ey) < A.discR) continue;
        const tw = 0.5 + 0.5 * Math.sin(t * d.sp + d.ph);
        sprite(d.glow, A.planet.x + ex * ct - ey * st, A.planet.y + ex * st + ey * ct, d.size * (0.7 + 0.6 * tw) * Math.max(0.7, A.scale), (0.12 + 0.75 * tw * tw) * k);
      }
    }

    // 7) 草坡野花间缓缓升起的暖金星萤
    for (const f of fireflies) {
      const life = Math.sin(smooth(0.64, 0.95, f.y) * Math.PI);
      const pulse = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * f.sp + f.ph));
      const x = (f.x + Math.sin(t * 0.6 + f.ph) * 0.008) * w;
      const y = f.y * h;
      const a = life * pulse * 0.75 * k;
      sprite(f.glow, x, y, f.size * (0.85 + 0.3 * pulse), a);
      sprite(glows.warm, x, y, f.size * 0.38, a * 0.85);
    }

    // 8) 流星（支持多颗同时划过）
    for (const mt of meteors) {
      const p = mt.age / mt.dur;
      const e = 1 - (1 - p) * (1 - p);
      const fade = Math.sin(p * Math.PI);
      const hx = mt.x0 + mt.dx * e, hy = mt.y0 + mt.dy * e;
      const len = Math.hypot(mt.dx, mt.dy);
      const ux = mt.dx / len, uy = mt.dy / len;
      const tl = len * (0.36 + 0.42 * fade);
      const tx = hx - ux * tl, ty = hy - uy * tl;
      for (const [wid, al] of [[11 * mt.wide, 0.24], [2.6 * mt.wide, 0.95]]) {
        const g = ctx.createLinearGradient(tx, ty, hx, hy);
        g.addColorStop(0, `rgba(${mt.tint}, 0)`);
        g.addColorStop(0.62, `rgba(${mt.tint}, ${(al * 0.55).toFixed(3)})`);
        g.addColorStop(1, `rgba(255, 252, 238, ${al})`);
        ctx.globalAlpha = fade * k;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(hx - uy * wid / 2, hy + ux * wid / 2);
        ctx.lineTo(hx + uy * wid / 2, hy - ux * wid / 2);
        ctx.closePath();
        ctx.fill();
      }
      sprite(glows.warm, hx, hy, 30 * mt.wide, fade * 0.9 * k);
      sprite(flareWarm, hx, hy, 104 * mt.wide, fade * 0.75 * k);
    }

    // 悬停在星球伙伴上时的暖光
    if (hoverKey && boxes[hoverKey]) {
      const b = boxes[hoverKey];
      const size = Math.max(b.width, b.height) * 1.7;
      sprite(glows.gold, b.left + b.width / 2, b.top + b.height / 2, size, (0.16 + 0.06 * Math.sin(t * 2.8)) * k);
    }

    for (const s of sparks) {
      const p = s.age / s.dur;
      const a = Math.sin(p * Math.PI) * 0.9 * k;
      const size = s.size * (1.15 - p * 0.45);
      sprite(s.glow, s.x, s.y, size, a);
      if (s.star) sprite(flareWarm, s.x, s.y, size * 4.6, a * 0.75);
    }
    ctx.globalCompositeOperation = 'source-over';

    // 玫瑰花瓣画在最上面，用正常混合才有花瓣的实感；翻面时变窄，像真的在空中打转
    for (const pt of petals) {
      const flip = Math.cos(pt.flip);
      const px = (pt.x - look.x * 0.006 * pt.depth) * w, py = (pt.y - look.y * 0.006 * pt.depth) * h;
      const fade = pt.dur ? Math.min(1, pt.age * 4) * smooth(0, 1.4, pt.dur - pt.age) : smooth(0, 0.8, pt.age);
      const size = pt.size * Math.min(1.2, Math.max(0.66, w / 1300));
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(pt.ang);
      ctx.scale(0.24 + 0.76 * Math.abs(flip), 1);
      ctx.globalAlpha = pt.alpha * fade * k * (0.78 + 0.22 * Math.abs(flip));
      ctx.drawImage((pt.near ? petalArt.near : petalArt.far)[pt.art], -size / 2, -size / 2, size, size);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    Perf.tick(now);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = now / 1000;
    step(dt);
    if (!isB612() && b612Strength < 0.01 && !sparks.length) {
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

  let glWarmMask = '';
  function prewarmGl() {
    if (reduceMotion.matches) return;
    if (glState === 'idle') initGl();
    const kind = window.matchMedia('(max-width: 640px), (max-aspect-ratio: 3/4)').matches ? 'mobile' : 'desktop';
    const url = GL_SCENES[kind].mask;
    if (glWarmMask !== url) {
      glWarmMask = url;
      fetch(url).catch(() => {});
      fetch(GL_SCENES[kind].sky).catch(() => {});
    }
  }

  // 第一次启动：先让插画显示出来，再一样样准备，最后才开始逐帧画
  let warm = false, warming = false;
  async function warmUp() {
    if (warming) return;
    warming = true;
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
    await ensureAssets();
    await breathe();
    if (isB612()) await Promise.race([initGl(), new Promise((r) => setTimeout(r, 1500))]);
    await breathe();
    warm = true;
    update();
  }

  function update() {
    const active = (isB612() || b612Strength >= 0.01) && visible && !document.hidden && !reduceMotion.matches;
    if (reduceMotion.matches) Perf.heroDone();
    if (active && !warm) warmUp();
    else if (active && !running) {
      if (isB612() && glState === 'idle') initGl();
      if (!canvas.width || !canvas.height) sizeCanvas();
      running = true; last = performance.now(); raf = requestAnimationFrame(frame);
    } else if (!active && running) stop();
    if (!isB612()) hoverKey = '';
    if (reduceMotion.matches || (!isB612() && b612Strength < 0.01)) releaseCanvas();
  }

  if ('ResizeObserver' in window) new ResizeObserver(sizeCanvas).observe(figure);
  else addEventListener('resize', sizeCanvas);
  new IntersectionObserver((entries) => { visible = entries[entries.length - 1].isIntersecting; update(); }).observe(figure);
  document.addEventListener('visibilitychange', update);
  reduceMotion.addEventListener('change', update);
  figure.addEventListener('seatime', update);
  figure.addEventListener('b612-warm', () => idle(prewarmGl), { once: true });
  new MutationObserver(update).observe(document.documentElement, { attributes: true, attributeFilter: ['data-time'] });
  schedulePlace();
  update();
})();
