// B-612 星空小世界彩蛋：仅在访客主动切到 B-612 世界时启用。
// 1) 为画中的黄围巾木椅、玻璃罩玫瑰、小狐狸、双翼飞机、弯月与远方小行星提供可点击的温柔回应（复用 .cat-says 气泡）；
// 2) WebGL 活画层（.b612-gl）：基于 RGB 分层蒙版让画中原本的宇宙星海呈现极轻柔的星云微流、极光星辉明暗流转与细密星尘微芒，
//    黄围巾在晚风里轻飘，树冠与麦穗摇曳，远方两颗小行星失重微浮，银河星云缓慢呼吸（不做水波扭曲与水面涟漪）；
// 3) 上层星夜微光画布（.b612-layer）：原画星点闪烁、金色星河微尘、树梢金瓣、草坡星萤、小行星细环、飞机星雾与清透流星。
// 离屏、后台或开启「减少动态效果」时自动暂停绘制；切回海边时隐去并释放画布。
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
      chair:  [0.268, 0.605, 0.355, 0.765],
      rose:   [0.352, 0.665, 0.392, 0.755],
      fox:    [0.465, 0.705, 0.528, 0.848],
      plane:  [0.170, 0.140, 0.228, 0.205],
      moon:   [0.698, 0.098, 0.754, 0.195],
      planet: [0.668, 0.552, 0.702, 0.602],
    },
    mobile: {
      chair:  [0.240, 0.668, 0.392, 0.790],
      rose:   [0.398, 0.712, 0.454, 0.788],
      fox:    [0.598, 0.748, 0.700, 0.858],
      plane:  [0.158, 0.218, 0.268, 0.275],
      moon:   [0.688, 0.098, 0.778, 0.172],
      planet: [0.694, 0.578, 0.742, 0.618],
    },
  };

  const LABELS = {
    chair: '搭着金黄围巾的小木椅',
    rose: '玻璃罩里的玫瑰',
    fox: '草坡上仰望星海的小狐狸',
    plane: '夜空里飞过的双翼飞机',
    moon: '星海之上的弯月',
    planet: '远方漂浮的小行星',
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
    moon: [
      '晚风很轻，弯月正照着整片星海。',
      '星海尽头的光，一直都是温柔的。',
    ],
    planet: [
      '远方那颗小小的星球上，也许正亮着一盏灯。',
      '每一颗遥远的星星，都在替谁守着一个秘密。',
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
    } else if (key === 'moon') {
      addSpark(cx, cy, { count: 10, vy: -4, spread: 30, colors: ['#fff4cc', '#ffe8a8', '#d2e0ff'] });
      if (spawnMeteor) spawnMeteor(true);
    } else if (key === 'planet') {
      addSpark(cx, cy, { count: 12, vy: -3, spread: 32, colors: ['#9be2ff', '#ffe8a8', '#d2c2ff'] });
    } else if (key === 'chair') {
      addSpark(cx + 12, cy - 4, { count: 9, vx: 26, vy: -6, spread: 16, colors: ['#ffebad', '#ffd882'] });
      if (spawnPetalBurst) spawnPetalBurst(cx + 8, cy - 6, 4);
    } else if (key === 'fox') {
      addSpark(cx, cy + 4, { count: 10, vy: -16, spread: 34, colors: ['#ffebad', '#ffd382', '#fff4cc'] });
    } else if (key === 'plane') {
      for (let i = 0; i < 8; i++) {
        addSpark(cx - 20 + i * 7, cy - 8 + i * 3, { count: 1, vx: -18, vy: -5, spread: 5, colors: ['#fff4cc', '#d4e6ff'] });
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

    // 同步场景几何锚点给星夜特效画布（弯月、玫瑰、树冠星瓣、飞机尾迹、星海雾带与金色星河贝塞尔弧线）
    const pt = (u, v) => ({ x: ox + u * iw * s, y: oy + v * ih * s });
    anchors = kind === 'mobile'
      ? {
          moon: pt(0.735, 0.136), moonR: 0.036 * ih * s, rose: pt(0.426, 0.750),
          tree: pt(0.41, 0.53), planeTail: pt(0.175, 0.232),
          p1: pt(0.718, 0.598), p2: pt(0.854, 0.528),
          seaCenter: pt(0.54, 0.665), seaW: 0.68 * iw * s, seaH: 0.15 * ih * s,
          riverMain: [pt(0.48, 0.78), pt(0.72, 0.73), pt(0.98, 0.54)],
          riverLeft: [pt(0.02, 0.36), pt(0.14, 0.44), pt(0.28, 0.56)],
          scale: (ih * s) / 1152,
        }
      : {
          moon: pt(0.728, 0.148), moonR: 0.044 * ih * s, rose: pt(0.372, 0.710),
          tree: pt(0.355, 0.455), planeTail: pt(0.178, 0.158),
          p1: pt(0.685, 0.577), p2: pt(0.845, 0.450),
          seaCenter: pt(0.58, 0.615), seaW: 0.56 * iw * s, seaH: 0.18 * ih * s,
          riverMain: [pt(0.48, 0.79), pt(0.74, 0.72), pt(0.98, 0.44)],
          riverLeft: [pt(0.01, 0.31), pt(0.13, 0.41), pt(0.27, 0.54)],
          scale: (ih * s) / 756,
        };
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

  // ---------- 2. WebGL 活画层（让原画的星海波涛、飘动围巾、树冠麦穗、浮空小行星与银河真正动起来） ----------
  const GL_SCENES = {
    desktop: {
      mask: '/assets/hero/hero-b612-desktop-mask.png',
      scarf: [0.285, 0.620, 0.362, 0.684],
      p1: [0.685, 0.577, 0.022, 0.036],
      p2: [0.845, 0.450, 0.020, 0.034],
    },
    mobile: {
      mask: '/assets/hero/hero-b612-mobile-mask.png',
      scarf: [0.282, 0.684, 0.404, 0.736],
      p1: [0.718, 0.598, 0.032, 0.025],
      p2: [0.854, 0.528, 0.030, 0.024],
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
    uniform sampler2D uImage, uMask;
    uniform vec2 uScale, uOffset, uPx;
    uniform vec4 uScarf, uP1, uP2;
    uniform float uTime, uAlpha;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                 mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
    }

    void main() {
      vec2 uv = vUv * uScale + uOffset;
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
          float relX = clamp((uv.x - uScarf.x) / max(0.001, uScarf.z - uScarf.x), 0.0, 1.0);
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

      // 5) 星海深空的极光光潮与细密星尘微芒（靠光影流转营造星海层次，而非液体反光）
      if (m > 0.01) {
        float tide1 = sin(uv.x * 6.2 - uv.y * 4.4 - t * 0.36 + n1 * 2.8) * 0.5 + 0.5;
        float tide2 = sin(uv.x * 3.8 + uv.y * 5.6 - t * 0.24 + n2 * 2.2) * 0.5 + 0.5;
        vec3 nebTint = mix(vec3(0.44, 0.84, 1.0), vec3(0.76, 0.58, 1.0), tide2);
        nebTint = mix(nebTint, vec3(1.0, 0.89, 0.64), smoothstep(0.55, 0.94, tide1 * tide2) * 0.58);
        float glowBand = smoothstep(0.24, 0.88, tide1 * 0.68 + tide2 * 0.32);
        color += nebTint * glowBand * 0.15 * m * (1.0 - color * 0.45);

        // 细密星尘微芒：像宇宙星云里无数遥远微星静静明灭
        vec2 sp = vec2(uv.x * 58.0, uv.y * 34.0);
        float sA = noise(sp + vec2(-t * 0.32, t * 0.16) + n1 * 1.8);
        float sB = noise(sp * 1.35 + vec2(t * 0.22, -t * 0.14) + n2 * 1.6 + 7.1);
        float dustSpark = pow(smoothstep(0.56, 0.90, sA * sB), 1.4) * m;
        vec3 sparkCol = mix(vec3(0.82, 0.94, 1.0), vec3(1.0, 0.92, 0.70), n1);
        color += sparkCol * dustSpark * 0.55 * (1.0 - color * 0.25);
      }

      // 6) 银河星云的轻柔星辉呼吸
      if (layers.b > 0.01) {
        float nebBreath = 0.5 + 0.5 * sin(t * 0.38 + uv.x * 3.6 - uv.y * 2.8);
        color += vec3(0.68, 0.78, 1.0) * nebBreath * 0.08 * layers.b * (1.0 - color * 0.55);
      }

      gl_FragColor = vec4(color, uAlpha);
    }`;

  let glCanvas = null, gl = null, glProg = null, glU = null, glTexImg = null, glTexMask = null;
  let glState = 'idle', glKind = '', glImgSrc = '', glReady = false, glW = 0, glH = 0;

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
    gl = glCanvas.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: false, powerPreference: 'low-power' });
    if (!gl) { glState = 'off'; return; }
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
      glState = 'off'; gl = null; return;
    }
    gl.useProgram(glProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(glProg, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    glU = {};
    for (const name of ['uImage', 'uMask', 'uScale', 'uOffset', 'uPx', 'uScarf', 'uP1', 'uP2', 'uTime', 'uAlpha']) {
      glU[name] = gl.getUniformLocation(glProg, name);
    }
    gl.uniform1i(glU.uImage, 0);
    gl.uniform1i(glU.uMask, 1);
    glTexImg = makeGlTex();
    glTexMask = makeGlTex();
    canvas.before(glCanvas);
    glState = 'ready';
    syncGlTextures();
  }
  async function syncGlTextures() {
    if (glState !== 'ready' || !anchors) return;
    const bImg = window.seaTime && window.seaTime.layers && window.seaTime.layers.b612;
    const src = bImg && bImg.currentSrc;
    const kind = anchors.kind;
    if (!src || (src === glImgSrc && kind === glKind)) return;
    const wantSrc = src, wantKind = kind;
    try {
      const jobs = [loadBitmap(wantSrc)];
      if (wantKind !== glKind) jobs.push(loadBitmap(GL_SCENES[wantKind].mask));
      const res = await Promise.all(jobs);
      if (!gl) { res.forEach((b) => b && b.close && b.close()); return; }
      uploadGlTex(0, glTexImg, res[0]);
      if (res[1]) uploadGlTex(1, glTexMask, res[1]);
      glImgSrc = wantSrc;
      glKind = wantKind;
      glReady = true;
    } catch (err) { /* 加载失败时自动保留下方静态插画 */ }
  }
  function drawGl(t, k) {
    if (!glReady || !gl || !anchors || !w || !h) return;
    const gw = Math.round(w * Math.min(dpr, coarse ? 1.25 : 1.5));
    const gh = Math.round(h * Math.min(dpr, coarse ? 1.25 : 1.5));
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
  const TINT = {
    warm: '255, 244, 214', gold: '255, 218, 148', cool: '206, 224, 255',
    cyan: '132, 224, 255', violet: '188, 162, 255', pink: '255, 178, 198',
  };
  const glows = {};
  let flareWarm = null, flareCool = null, assetsReady = false;
  const glowCache = new Map();
  let spawnMeteor = null, spawnPetalBurst = null;
  function ensureAssets() {
    if (assetsReady) return;
    assetsReady = true;
    for (const [k, rgb] of Object.entries(TINT)) glows[k] = makeGlow(rgb);
    flareWarm = makeFlare(TINT.warm);
    flareCool = makeFlare(TINT.cool);
    // 1) 沿画中金色星河弧线流淌的细碎星尘
    const riverWant = coarse ? 18 : 32;
    for (let i = 0; i < riverWant; i++) {
      const left = i >= riverWant * 0.78;
      river.push({
        left, u: Math.random(), speed: rand(0.035, 0.085),
        spread: rand(-1, 1), amp: rand(4, 14), ph: rand(0, Math.PI * 2),
        size: rand(3.5, 9.5), sp: rand(1.1, 2.4),
        glow: Math.random() < 0.65 ? glows.gold : (Math.random() < 0.5 ? glows.cyan : glows.warm),
        star: Math.random() < 0.16,
      });
    }
    // 2) 草坡野花间缓缓升起的暖金星萤
    const fireflyWant = coarse ? 7 : 12;
    for (let i = 0; i < fireflyWant; i++) {
      fireflies.push({
        x: rand(0.06, 0.94), y: rand(0.72, 0.93),
        vx: rand(-0.004, 0.005), vy: -rand(0.004, 0.011),
        ph: rand(0, Math.PI * 2), sp: rand(0.9, 1.9),
        size: rand(5, 10.5),
        glow: Math.random() < 0.75 ? glows.gold : glows.warm,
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
    desktop: { horizon: 0.54, moon: [0.728, 0.148, 0.055], want: 84, flares: 7, width: 720 },
    mobile: { horizon: 0.56, moon: [0.735, 0.136, 0.048], want: 56, flares: 5, width: 432 },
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
    const [mu, mv, mr] = geo.moon;
    const moonX = mu * W, moonY = mv * H, moonR = mr * H * 2.2;
    const [pu0, pv0, pu1, pv1] = SPOTS[kind].plane;
    const cand = [];
    const yMax = Math.floor(H * geo.horizon);
    for (let y = 3; y < yMax; y++) {
      for (let x = 3; x < W - 3; x++) {
        const i = y * W + x, L = lum[i];
        if (L < 126 || L < lum[i - 1] || L < lum[i + 1] || L < lum[i - W] || L < lum[i + W]) continue;
        const contrast = L - mean(x, y);
        if (contrast < 34) continue;
        const u = x / W, v = y / H;
        if (Math.hypot(x - moonX, y - moonY) < moonR) continue;
        if (u > pu0 - 0.03 && u < pu1 + 0.03 && v > pv0 - 0.04 && v < pv1 + 0.04) continue;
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
        spin: rand(-0.14, 0.14),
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
  let nextMeteor = 2.6, nextRoseSpark = 2.0, nextPetal = 0.7, nextPlaneWisp = 0.6, nextGlint = 1.2, glints = [];
  let running = false, visible = false, raf = 0, last = 0, b612Strength = 0, frameCount = 0;

  // 二次贝塞尔取点：让星尘沿着画里金色星河的真实弧线流淌
  function quadAt(pts, u) {
    const m = 1 - u;
    return {
      x: m * m * pts[0].x + 2 * m * u * pts[1].x + u * u * pts[2].x,
      y: m * m * pts[0].y + 2 * m * u * pts[1].y + u * u * pts[2].y,
    };
  }

  spawnMeteor = (fromMoon = false) => {
    if (!w || !h || meteors.length >= 3) return;
    const toLeft = fromMoon ? true : Math.random() < 0.74;
    const x0 = fromMoon && anchors ? anchors.moon.x - rand(10, 45) : rand(toLeft ? 0.42 : 0.12, toLeft ? 0.90 : 0.58) * w;
    const y0 = fromMoon && anchors ? anchors.moon.y + rand(-10, 22) : rand(0.05, 0.24) * h;
    const len = rand(170, 270) * Math.min(1.15, Math.max(0.62, w / 1100));
    const ang = toLeft ? Math.PI - rand(0.30, 0.46) : rand(0.30, 0.46);
    meteors.push({
      x0, y0, dx: Math.cos(ang) * len, dy: Math.sin(ang) * len,
      age: 0, dur: rand(0.75, 1.1), shed: 0,
    });
  };

  spawnPetalBurst = (x, y, n = 4) => {
    if (!anchors) return;
    const k = anchors.scale;
    for (let i = 0; i < n; i++) {
      petals.push({
        x: x + rand(-14, 14) * k, y: y + rand(-12, 12) * k,
        vx: rand(22, 42) * k, vy: rand(-6, 12) * k,
        ang: rand(-0.6, 0.8), spin: rand(-1.2, 1.2),
        len: rand(4.8, 7.8) * Math.max(0.75, k), wid: rand(1.9, 3.0) * Math.max(0.75, k),
        sway: rand(0, Math.PI * 2), age: 0, dur: rand(3.2, 5.2),
      });
    }
  };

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

  figure.addEventListener('pointerdown', (e) => {
    if (!isB612() || !running || (e.target instanceof Element && e.target.closest('.b612-spot'))) return;
    const r = figure.getBoundingClientRect();
    addSpark(e.clientX - r.left, e.clientY - r.top, { burst: true, colors: ['#ffebad', '#fff6dc', '#c6e4ff'] });
  }, { passive: true });

  function step(dt) {
    const target = (window.seaTime && window.seaTime.weights && window.seaTime.weights[3]) || (isB612() ? 1 : 0);
    b612Strength += (target - b612Strength) * Math.min(1, dt * 4);

    // 1) 沿金色星河流淌的微星
    for (const r of river) {
      r.u += r.speed * dt;
      if (r.u > 1) { r.u -= 1; r.spread = rand(-1, 1); }
    }
    // 2) 草坡升起的暖金星萤
    for (const f of fireflies) {
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      if (f.y < 0.64 || f.x < 0.02 || f.x > 0.98) {
        f.x = rand(0.06, 0.94);
        f.y = rand(0.84, 0.95);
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
        if (Math.random() < 0.28) setTimeout(() => { if (running && isB612()) spawnMeteor(false); }, 360);
        nextMeteor = rand(5.2, 10.5);
      }
    }

    // 5) 树梢顺风飘向星海的金色星瓣
    if (anchors && b612Strength > 0.7 && petals.length < (coarse ? 5 : 8) && (nextPetal -= dt) <= 0) {
      nextPetal = rand(1.1, 2.3);
      const k = anchors.scale;
      petals.push({
        x: anchors.tree.x + rand(-28, 22) * k,
        y: anchors.tree.y + rand(-26, 28) * k,
        vx: rand(16, 30) * k, vy: rand(5, 15) * k,
        ang: rand(-0.6, 0.8), spin: rand(-0.85, 0.85),
        len: rand(4.8, 7.6) * Math.max(0.75, k), wid: rand(1.9, 3.0) * Math.max(0.75, k),
        sway: rand(0, Math.PI * 2), age: 0, dur: rand(4.4, 6.8),
      });
    }
    for (let i = petals.length - 1; i >= 0; i--) {
      const pt = petals[i];
      pt.age += dt;
      pt.x += (pt.vx + Math.sin(pt.age * 1.5 + pt.sway) * 6) * dt;
      pt.y += (pt.vy + Math.cos(pt.age * 1.15 + pt.sway) * 4.5) * dt;
      pt.ang += pt.spin * dt;
      if (pt.age >= pt.dur) petals.splice(i, 1);
    }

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
        vx: rand(-3.5, 3.5), vy: rand(-15, -9), size: rand(5, 7.8), star: Math.random() < 0.4,
        glow: Math.random() < 0.6 ? glows.pink : glows.gold, age: 0, dur: rand(1.4, 2.1), drag: 0.995, sway: rand(0, 6),
      });
    }

    // 8) 偶尔有一颗画里的亮星闪出精致钻石星芒
    const list = anchors && painted[anchors.kind];
    if (list && list.length && b612Strength > 0.7 && (nextGlint -= dt) <= 0) {
      nextGlint = rand(1.1, 2.3);
      glints.push({ s: list[(Math.random() * Math.min(list.length, 38)) | 0], age: 0, dur: rand(1.1, 1.7), spin: rand(-0.35, 0.35) });
    }
    for (let i = glints.length - 1; i >= 0; i--) {
      glints[i].age += dt;
      if (glints[i].age >= glints[i].dur) glints.splice(i, 1);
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
        if (r.star && pulse > 0.65) sprite(flareWarm, x, y, sz * 2.2, a * 0.55);
      }

      // 3) 弯月：柔和呼吸月晕
      const breath = 0.5 + 0.5 * Math.sin(t * 0.55);
      sprite(glows.warm, A.moon.x, A.moon.y, A.moonR * (4.0 + 0.55 * breath), (0.11 + 0.055 * breath) * k);

      // 4) 画里的星星：细腻呼吸闪烁，亮星带清透星芒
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
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(s.spin);
            const fs = s.size * (2.0 + 1.8 * tw);
            ctx.globalAlpha = (0.2 + 0.5 * tw) * k;
            ctx.drawImage(s.flare, -fs / 2, -fs / 2, fs, fs);
            ctx.restore();
          }
        }
      }

      for (const g of glints) {
        const p = g.age / g.dur;
        const a = Math.sin(p * Math.PI);
        const x = A.ox + g.s.u * A.sw, y = A.oy + g.s.v * A.sh;
        sprite(g.s.glow, x, y, g.s.size * (1 + 0.85 * a), a * 0.72 * k);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(g.spin + p * 0.4);
        const fs = g.s.size * (1.8 + 2.5 * a);
        ctx.globalAlpha = a * 0.85 * k;
        ctx.drawImage(flareWarm, -fs / 2, -fs / 2, fs, fs);
        ctx.restore();
      }

      // 5) 玫瑰玻璃罩温柔暖光 + 远方两颗小行星微光与淡金细环
      sprite(glows.pink, A.rose.x, A.rose.y - 4 * rk, 64 * rk * (0.94 + 0.08 * Math.sin(t * 1.4)), (0.18 + 0.07 * Math.sin(t * 1.4)) * k);
      sprite(glows.cyan, A.p1.x, A.p1.y, 48 * rk * (0.95 + 0.08 * Math.sin(t * 0.7)), (0.14 + 0.06 * Math.sin(t * 0.7)) * k);
      ctx.save();
      ctx.translate(A.p1.x, A.p1.y);
      ctx.rotate(-0.34);
      ctx.globalAlpha = (0.22 + 0.08 * Math.sin(t * 0.9)) * k;
      ctx.strokeStyle = '#d8eaff';
      ctx.lineWidth = Math.max(0.8, 1.1 * rk);
      ctx.beginPath(); ctx.ellipse(0, 0, 22 * rk, 6.2 * rk, 0, 0, Math.PI * 2); ctx.stroke();
      const orbX = Math.cos(t * 0.75) * 22 * rk, orbY = Math.sin(t * 0.75) * 6.2 * rk;
      sprite(glows.warm, orbX, orbY, 7.5 * rk, (0.45 + 0.35 * Math.sin(t * 0.75)) * k);
      ctx.restore();
      sprite(glows.warm, A.p2.x, A.p2.y, 40 * rk * (0.95 + 0.08 * Math.sin(t * 0.55 + 2)), (0.12 + 0.055 * Math.sin(t * 0.55 + 2)) * k);
    }

    // 6) 树梢飘向星海的金色星瓣
    for (const pt of petals) {
      const p = pt.age / pt.dur;
      const a = Math.sin(p * Math.PI) * 0.85 * k;
      sprite(glows.gold, pt.x, pt.y, pt.len * 3.8, a * 0.48);
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.ang);
      ctx.globalAlpha = a;
      ctx.fillStyle = '#ffecba';
      ctx.beginPath();
      ctx.ellipse(0, 0, pt.len * 0.5, pt.wid * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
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
      for (const [wid, al] of [[7.5, 0.18], [2.1, 0.92]]) {
        const g = ctx.createLinearGradient(tx, ty, hx, hy);
        g.addColorStop(0, 'rgba(206, 232, 255, 0)');
        g.addColorStop(0.68, `rgba(255, 240, 205, ${(al * 0.48).toFixed(3)})`);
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
      sprite(glows.warm, hx, hy, 24, fade * 0.88 * k);
      sprite(flareWarm, hx, hy, 28, fade * 0.65 * k);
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
      if (s.star) sprite(flareWarm, s.x, s.y, size * 1.9, a * 0.65);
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
    if (!isB612() && b612Strength < 0.01 && !sparks.length && !petals.length) {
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
    }
  }

  function update() {
    const active = (isB612() || b612Strength >= 0.01) && visible && !document.hidden && !reduceMotion.matches;
    if (active && !running) {
      ensureAssets();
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
