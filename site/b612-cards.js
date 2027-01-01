// B-612 星空小世界 · 电脑版卡片特效（由 b612-steam.js 调用）
//   倾斜  ：卡片带一点弹性地跟着鼠标转
//   光效  ：流光边框、外溢的光焰、全息膜、随角度闪烁的细闪、飘散的星尘、行星环；颜色取自每张海报自己
// 只在有鼠标、没开「减少动态效果」时启用；手机上这个文件什么都不做。
// 所有卡片共用一个 WebGL 画布，画好再拷到各自的 2D 画布上，不会占满浏览器的 WebGL 名额。
window.B612Cards = (() => {
  'use strict';

  const enabled = window.matchMedia('(hover: hover) and (pointer: fine)').matches
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  const VS = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }';
  const FS = `
    precision highp float;
    uniform vec2 uR, uH, uM;              // 画布像素、卡片半宽高、鼠标（以卡片中心为原点，y 向上）
    uniform float uLoop, uS, uRad, uPad, uT, uK, uB, uSeed;
    uniform vec4 uF;                      // 全息、细闪、行星环、卡内飘尘
    uniform float uBright;                // 海报有多亮：越亮，叠上去的白光越少
    uniform float uRound;                 // 圆形徽章
    uniform float uText;                  // 大卡左侧有文字，那一边的光要收着
    uniform vec3 uA, uC, uD;

    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    vec2 hash2(vec2 p) { float h = hash(p); return vec2(h, hash(p + h * 17.0 + 3.1)); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 9.0) * 0.30 + noise(p * 4.3 + 21.0) * 0.15; }
    vec3 pal(float x) {
      x = fract(x) * 3.0;
      vec3 c = mix(uA, uC, smoothstep(0.0, 1.0, x));
      c = mix(c, uD, smoothstep(1.0, 2.0, x));
      return mix(c, uA, smoothstep(2.0, 3.0, x));
    }
    // 绕卡片边缘一圈的位置，0 到 1
    float around(vec2 p) {
      if (uRound > 0.5) return atan(p.y, p.x) / 6.2832 + 0.5;
      vec2 c = clamp(p, -uH, uH), e = uH - abs(c);
      float s = e.x < e.y
        ? (c.x > 0.0 ? c.y + uH.y : 3.0 * uH.y + 2.0 * uH.x - c.y)
        : (c.y > 0.0 ? 2.0 * uH.y + uH.x - c.x : 4.0 * uH.y + 3.0 * uH.x + c.x);
      return s / (4.0 * (uH.x + uH.y));
    }
    // 一层慢慢上飘的星尘
    float motes(vec2 p, float cell, float speed, float seed) {
      p.y -= uT * speed;
      p.x += sin(p.y * 0.02 + seed) * 7.0;
      vec2 id = floor(p / cell), r = hash2(id + seed), q = (fract(p / cell) - 0.2 - 0.6 * r) * cell;
      float size = 0.5 + 1.3 * r.x * r.x;
      return (exp(-dot(q, q) / (size * size)) + 0.16 * exp(-length(q) / (size * 2.6))) * (0.55 + 0.45 * sin(uT * (0.6 + r.y) + r.x * 40.0)) * step(0.45, hash(id + seed + 5.0));
    }
    // 细闪：每个小格是一片朝向固定的亮片，鼠标（光源）转到合适的角度才亮
    float glitter(vec2 p, float cell, float seed) {
      vec2 id = floor(p / cell), r = hash2(id + seed), q = fract(p / cell) - 0.5;
      vec2 facet = (r - 0.5) * 2.4 + 0.10 * vec2(sin(uT * 0.7 + r.x * 30.0), cos(uT * 0.6 + r.y * 30.0));
      float hit = smoothstep(0.30, 0.0, length(facet - (p - uM) / 130.0));
      return hit * hit * exp(-dot(q, q) * 9.0);
    }

    void main() {
      vec2 p = (gl_FragCoord.xy - 0.5 * uR) / uS;
      vec2 q = abs(p) - uH + uRad;
      float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRad;
      float edge = smoothstep(uPad, uPad * 0.45, d);
      if (edge <= 0.0) { gl_FragColor = vec4(0.0); return; }
      float s = around(p), toM = length(p - uM);
      float inside = smoothstep(0.7, -0.7, d);
      vec3 hue = pal(s * 2.0 - uT * 0.05 + uSeed), col = vec3(0.0);

      // 边缘：一圈细光、靠近鼠标处更亮、两颗拖着尾巴的流光
      float line = exp(-abs(d + 0.6) * 0.95);
      col += hue * line * (0.30 + 1.0 * exp(-toM / 110.0)) * uK;
      for (int i = 0; i < 2; i++) {
        // a：离流光头部多远（-0.5 到 0.5，正数在尾巴那边），头部前后都是圆润的光晕
        float a = fract(uT * 0.085 + float(i) * 0.5 + uSeed - s + 0.5) - 0.5, len = a * uLoop;
        float tail = (a > 0.0 ? exp(-a * 7.5) * smoothstep(0.5, 0.36, a) : exp(-len * len / 60.0));
        float head = exp(-length(vec2(len, d)) / (4.0 + uPad * 0.16));
        col += (mix(hue, vec3(1.0), 0.35) * line * 1.5 + hue * exp(-abs(d) / 8.0) * 0.5 * (a > 0.0 ? smoothstep(-2.0, 40.0, len) : 0.0)) * tail * uK;
        col += (mix(hue, vec3(1.0), 0.6) * head * 1.1 + vec3(1.0) * exp(-length(vec2(len * 0.5, d)) / 2.6)) * uK;
      }

      // 外溢的光焰：向外流动的噪声，两段交替，看不出循环
      if (d > -26.0) {
        vec2 v = p / uH, g = v * v * v * v * v; // 往外的方向，四个角平滑过渡
        g /= length(g) + 1e-4;
        float ph = uT * 0.22, f1 = fract(ph), f2 = fract(ph + 0.5);
        float f = mix(fbm(p * 0.019 - g * f1 * 1.9 + uSeed * 7.0), fbm(p * 0.019 - g * f2 * 1.9 + uSeed * 7.0 + 31.0), abs(2.0 * f1 - 1.0));
        f = smoothstep(0.28, 0.82, f);
        float out_ = exp(-max(d, 0.0) / (uPad * (0.07 + 0.34 * f))) * smoothstep(-26.0, 0.0, d);
        col += pal(s * 2.0 + f * 0.35 - uT * 0.05 + uSeed) * out_ * (0.10 + 0.95 * f) * (1.0 - inside * mix(0.72, 0.92, uBright)) * uK;
      }

      // 星尘：从卡片边上飘出去；大卡里面也飘
      float room = mix(1.0, smoothstep(-0.25, 0.75, p.x / uH.x), uText);
      float dust = (1.0 - inside) * exp(-max(d, 0.0) / (uPad * 0.42)) + inside * uF.w * room;
      if (dust > 0.01) col += mix(vec3(1.0), mix(pal(dot(p, vec2(0.003))), hue, 1.0 - inside), 0.5) * (motes(p, 26.0, 13.0, uSeed * 9.0 + 1.0) + motes(p, 43.0, 21.0, uSeed * 9.0 + 4.0)) * dust * uK * 1.15;

      if (inside > 0.0) {
        float soft = 1.0 - 0.62 * uBright;
        vec3 tone = pal(dot(p, vec2(0.0019, 0.0013)) + uT * 0.03 + uSeed); // 卡片里面用的颜色，不跟着边缘位置走，免得对角线上有接缝
        float reach = exp(-toM / (60.0 + 0.55 * min(uH.x, uH.y)));
        // 全息膜：彩虹随鼠标角度滑动
        vec2 m = uM / uH;
        float phase = dot(p, vec2(0.0064, 0.0048)) * (0.25 + 270.0 / (uH.x + uH.y)) + m.x * 0.55 - m.y * 0.35 + 0.55 * fbm(p * 0.011 + uSeed * 5.0);
        vec3 rain = 0.60 + 0.40 * cos(6.2832 * (phase * 1.5 + vec3(0.02, 0.36, 0.64))); // 珍珠贝母似的柔和虹彩
        float band = pow(0.5 + 0.5 * sin(6.2832 * phase * 1.15), 3.0);
        col += mix(rain, tone, 0.25) * band * (0.08 + 0.50 * reach) * uF.x * room * soft * inside * uK;
        // 斜着扫过的高光
        float x = dot(p - uM, vec2(0.86, 0.51));
        col += (mix(vec3(1.0), rain, 0.4) * exp(-x * x / 260.0) * 0.16 + tone * exp(-x * x / 5200.0) * 0.13) * (0.35 + 0.65 * reach) * uF.x * room * soft * soft * inside * uK;
        // 细闪
        float sp = glitter(p, 4.0, uSeed) * 0.8 + glitter(p, 7.5, uSeed + 3.0) * 1.3;
        col += mix(vec3(1.0), rain, 0.6) * sp * 1.5 * uF.y * (0.25 + 1.2 * reach) * mix(1.0, room, 0.8) * inside * uK;
      }

      // 行星环：斜着绕在卡片外面，前半圈在卡片前，后半圈被卡片挡住
      if (uF.z > 0.0) {
        float tilt = 0.24 + 0.05 * uM.x / uH.x, cs = cos(tilt), sn = sin(tilt);
        vec2 e = mat2(cs, sn, -sn, cs) * (p + vec2(0.0, uH.y * 0.34));
        float front = step(e.y, 0.0);
        e /= vec2(uH.x + uPad * 0.46, uH.x * (0.27 - 0.09 * uM.y / uH.y));
        float rr = length(e), an = atan(e.y, e.x);
        if (rr > 0.8 && rr < 1.25) {
          float band = exp(-pow((rr - 0.97) / 0.030, 2.0)) + 0.75 * exp(-pow((rr - 1.07) / 0.022, 2.0)) + 0.35 * exp(-pow((rr - 1.145) / 0.014, 2.0));
          float turn = an - uT * 0.16;
          vec2 cell = vec2(turn * 46.0, rr * 62.0), id = floor(cell), r = hash2(vec2(mod(id.x, 289.0), id.y));
          float grain = exp(-dot(fract(cell) - 0.5, fract(cell) - 0.5) * 10.0) * step(0.62, r.x) * (0.5 + 0.5 * sin(uT * 1.2 + r.y * 40.0));
          float light = 0.30 + 0.90 * pow(0.5 + 0.5 * cos(an - uT * 0.55), 4.0);
          vec3 rc = mix(vec3(1.0, 0.86, 0.60), pal(an * 0.3183 + 0.2), 0.45);
          col += rc * (band * 0.85 * light + band * grain * 2.4) * mix(1.0 - inside, 1.0, front) * uF.z * uK;
        }
      }

      // 光波：鼠标进来或点下时从那里荡开
      if (uB < 2.0) {
        float w = (toM - uB * 620.0) / (16.0 + uB * 60.0);
        col += mix(hue, vec3(1.0), 0.3 + 0.7 * inside) * exp(-w * w) * exp(-uB * 2.6) * 0.75 * mix(1.0, 0.55, uText) * mix(0.4, 1.0 - 0.7 * uBright, inside);
      }

      col *= edge;
      col = 1.0 - exp(-col * 1.25);
      // 大部分按「加光」叠上去，留一点遮挡，亮色海报上也看得见颜色
      gl_FragColor = vec4(col, mix(0.24, 0.5, uBright * inside) * max(col.r, max(col.g, col.b)));
    }`;

  // ---------- WebGL：一个离屏画布给所有卡片用 ----------
  const Perf = window.B612Perf || { q: 1, tick() {} };
  let gl = null, glc = null, u = null, ready = false;
  const initGL = () => new Promise((done) => {
    glc = document.createElement('canvas');
    glc.width = 760; glc.height = 620;
    gl = glc.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: true, failIfMajorPerformanceCaveat: true, powerPreference: 'high-performance' });
    if (!gl) { done(); return; }
    glc.addEventListener('webglcontextlost', () => { ready = false; for (const it of items) if (it.canvas) it.canvas.style.display = 'none'; });
    const ext = gl.getExtension('KHR_parallel_shader_compile'), prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src); gl.compileShader(sh); gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog);
    const check = () => {
      if (gl.isContextLost()) { done(); return; }
      if (ext && !gl.getProgramParameter(prog, ext.COMPLETION_STATUS_KHR)) { setTimeout(check, 30); return; }
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn('b612-cards', gl.getProgramInfoLog(prog)); done(); return; }
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(prog, 'a');
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      u = Object.fromEntries(['uR', 'uH', 'uM', 'uS', 'uRad', 'uPad', 'uT', 'uK', 'uB', 'uSeed', 'uF', 'uText', 'uRound', 'uBright', 'uLoop', 'uA', 'uC', 'uD'].map((n) => [n, gl.getUniformLocation(prog, n)]));
      // 先画一小块，让显卡把剩下的准备工作也做完，第一次点亮时不顿
      gl.viewport(0, 0, 4, 4); gl.uniform2f(u.uR, 4, 4); gl.uniform2f(u.uH, 1, 1); gl.uniform1f(u.uS, 1); gl.uniform1f(u.uPad, 60);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      ready = true;
      root.classList.add('has-card-light');
      wake();
      done();
    };
    check();
  });

  // ---------- 从海报里取三种颜色 ----------
  const DREAM = [[1, 0.78, 0.52], [1, 0.47, 0.76], [0.47, 0.72, 1]];
  DREAM.luma = 0.3;
  const paletteCache = new Map();
  function hsl(h, s, l) {
    const f = (n) => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    return [f(0), f(8), f(4)];
  }
  function paletteOf(src) {
    if (!src) return Promise.resolve(DREAM);
    if (!paletteCache.has(src)) paletteCache.set(src, (async () => {
      try {
        const res = await fetch(src);
        if (!res.ok) return DREAM;
        const bmp = await createImageBitmap(await res.blob(), { resizeWidth: 20, resizeHeight: 30, resizeQuality: 'medium' });
        const c = document.createElement('canvas'); c.width = 20; c.height = 30;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(bmp, 0, 0);
        const px = g.getImageData(0, 0, 20, 30).data, bins = Array.from({ length: 18 }, () => ({ w: 0, s: 0 }));
        let luma = 0;
        for (let i = 0; i < px.length; i += 4) {
          const r = px[i] / 255, gg = px[i + 1] / 255, b = px[i + 2] / 255, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), c0 = mx - mn;
          luma += (r * 0.3 + gg * 0.59 + b * 0.11) / 600;
          if (c0 < 0.07 || mx < 0.16) continue;
          const h = (mx === r ? ((gg - b) / c0 + 6) % 6 : mx === gg ? (b - r) / c0 + 2 : (r - gg) / c0 + 4) / 6;
          const bin = bins[Math.min(17, Math.floor(h * 18))], w = c0 * (0.4 + mx);
          bin.w += w; bin.s += w * (c0 / mx);
        }
        const order = bins.map((b, i) => ({ ...b, i })).filter((b) => b.w > 1.2).sort((a, b) => b.w - a.w), pick = [];
        for (const b of order) if (pick.every((p) => { const k = Math.abs(p.i - b.i); return Math.min(k, 18 - k) >= 2; })) pick.push(b);
        if (!pick.length) return Object.assign(DREAM.map((c0) => c0.slice()), { luma }); // 黑白海报：用默认的梦幻配色
        const cols = pick.slice(0, 3).map((b) => hsl((b.i + 0.5) / 18, clamp(0.55 + 0.45 * (b.s / b.w), 0.6, 0.95), 0.64));
        // 只有一两种颜色时，补上邻近色，光才有层次
        while (cols.length < 3) cols.push(hsl(((pick[0].i + 0.5) / 18 + (cols.length === 1 ? 0.10 : 0.90)) % 1, 0.8, 0.68));
        return Object.assign(cols, { luma });
      } catch { return DREAM; }
    })());
    return paletteCache.get(src);
  }
  const cssColor = (v) => { const m = /^#(..)(..)(..)$/.exec(v.trim()); return m ? m.slice(1).map((h) => parseInt(h, 16) / 255) : null; };

  // ---------- 每种卡片的参数 ----------
  // peak：鼠标放上去时的亮度，默认 1；art：发光的那块；pad：光能溢出多远；idle：没有鼠标时的亮度（常亮的卡）；tilt：最大倾斜角度；f：全息、细闪、行星环、卡内飘尘
  const KINDS = {
    poster: { art: '.b612-poster-art', pad: 64, tilt: [13, 15], f: [0.62, 0.55, 0, 0], ambi: true },
    hall: { art: '.b612-flow-face', pad: 120, tilt: [14, 17], f: [0.8, 0.7, 0.9, 0], ambi: true, idle: 0.8, sway: 0.42 },
    saga: { art: '.b612-saga', pad: 72, tilt: [2.4, 3], f: [0.5, 0.5, 0, 0.75], idle: 0.62, text: 1, big: true },
    dna: { art: '.b612-dna-card', pad: 72, tilt: [3.4, 4], f: [0.6, 0.75, 0, 0.8], idle: 0.68, text: 1, big: true },
    orb: { art: '.b612-gem-orb', pad: 78, tilt: [20, 24], f: [0.3, 0.3, 0, 0], idle: 0.72, sway: 0.3, round: true },
    gem: { art: '.b612-gem-orb', pad: 40, peak: 0.6, tilt: [20, 24], f: [0.35, 0.35, 0, 0], round: true },
  };

  let root = null, raf = 0, last = 0, px = -1, py = -1, modal = null;
  const items = new Set(), byHost = new WeakMap();
  let hovered = null, lit = new Set(), litBox = null;

  function add(host, kind, { always = false, perfect = false } = {}) {
    if (!enabled || !root) return null;
    const k = KINDS[kind], art = host.querySelector(k.art);
    if (!art) return null;
    const old = byHost.get(host);
    if (old && items.has(old)) { old.always = always || old.always; wake(); return old; }
    const it = {
      host, art, kind, k, always, perfect, hover: false, seen: true, e: 0, burst: -9, luma: 0.3, seed: Math.random(),
      x: 0, y: 0, vx: 0, vy: 0, canvas: null, ctx: null, ambi: null, cols: DREAM.map((c) => c.slice()), want: DREAM,
    };
    if (kind === 'orb' || kind === 'gem') {
      const cs = getComputedStyle(host), c = ['--c1', '--c2', '--c3'].map((n) => cssColor(cs.getPropertyValue(n)));
      if (c.every(Boolean)) { it.want = c; it.cols = c.map((v) => v.slice()); }
    } else if (kind !== 'dna') {
      const img = host.querySelector(kind === 'saga' ? '.b612-saga-poster img' : `${k.art} img`);
      // 固定用小图取色，已经在缓存里时不会再下载
      const src = img && (img.srcset ? img.srcset.split(' ')[0] : img.src);
      paletteOf(src).then((c) => { it.luma = c.luma; it.want = perfect ? [[1, 0.82, 0.50], c[0], c[1]] : c; });
      if (k.ambi && img) {
        it.ambi = document.createElement('img');
        it.ambi.className = 'b612-ambi'; it.ambi.alt = ''; it.ambi.src = src;
        host.prepend(it.ambi);
      }
    }
    it.canvas = document.createElement('canvas');
    it.canvas.className = 'b612-fx';
    it.canvas.setAttribute('aria-hidden', 'true');
    it.canvas.width = it.canvas.height = 1;
    it.ctx = it.canvas.getContext('2d');
    host.append(it.canvas);
    host.classList.add('is-fx');
    byHost.set(host, it);
    items.add(it);
    if (always) { it.seen = false; io.observe(host); }
    measure(it);
    wake();
    return it;
  }
  function measure(it) {
    const { art, k } = it;
    it.w = art.offsetWidth; it.h = art.offsetHeight; it.l = art.offsetLeft; it.t = art.offsetTop;
    it.r = k.round ? Math.min(it.w, it.h) / 2 : parseFloat(getComputedStyle(art).borderTopLeftRadius) || 0;
    const s = it.canvas.style;
    s.left = `${it.l - k.pad}px`; s.top = `${it.t - k.pad}px`; s.width = `${it.w + k.pad * 2}px`; s.height = `${it.h + k.pad * 2}px`;
    if (it.ambi) Object.assign(it.ambi.style, { left: `${it.l}px`, top: `${it.t}px`, width: `${it.w}px`, height: `${it.h}px` });
  }
  const VARS = ['--rx', '--ry', '--gx', '--gy', '--px', '--py', '--k'];
  function drop(it) {
    items.delete(it);
    byHost.delete(it.host);
    it.canvas.remove();
    if (it.ambi) it.ambi.remove();
    it.host.classList.remove('is-fx');
    for (const v of VARS) it.host.style.removeProperty(v);
    if (it.always) io.unobserve(it.host);
  }
  // 不再常亮（封面流换了中间那张）：慢慢熄掉再拿走
  function release(host) {
    const it = byHost.get(host);
    if (!it || !items.has(it)) return;
    if (it.always) io.unobserve(host);
    it.always = false; it.seen = true; it.scene = null;
    wake();
  }
  const io = enabled && 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
    for (const e of entries) {
      const it = byHost.get(e.target);
      if (!it) continue;
      it.seen = e.isIntersecting;
      if (!it.seen) { it.canvas.width = it.canvas.height = 1; it.e = 0; } // 滑出去就释放画布
    }
    wake();
  }, { rootMargin: '40px' }) : null;

  // ---------- 逐帧 ----------
  const busy = () => lit.size || litBox || [...items].some((it) => it.seen);
  function wake() { if (!raf && !document.hidden && busy()) { last = performance.now(); raf = requestAnimationFrame(tick); } }

  function tick(now) {
    raf = 0;
    if (document.hidden) return;
    const dt = Math.min(0.033, (now - last) / 1000), t = now / 1000;
    last = now;
    Perf.tick(now); // 电脑吃力时由它统一降低清晰度
    const paused = modal && modal.open;

    // 先统一读位置，再写样式，避免来回触发排版
    for (const it of items) if (it.seen) it.box = it.host.getBoundingClientRect();
    const near = !paused && litBox ? [...litBox.children].map((el) => [el, el.getBoundingClientRect()]) : [];

    for (const it of items) {
      if (!it.seen || paused) continue;
      const { k, box } = it;
      const goal = it.hover ? k.peak || 1 : it.always ? k.idle : 0;
      it.e += (goal - it.e) * (1 - Math.exp(-dt * (goal > it.e ? 7 : 4.2)));
      if (!goal && it.e < 0.012) { drop(it); continue; }
      let tx = 0, ty = 0, sway = 1;
      if (it.hover) {
        tx = clamp((px - box.left - it.l) / it.w * 2 - 1, -1, 1);
        ty = clamp((py - box.top - it.t) / it.h * 2 - 1, -1, 1);
      } else if (it.always) { // 没有鼠标时，光源自己慢慢画圈
        tx = 0.72 * Math.sin(t * 0.55 + it.seed * 6); ty = 0.62 * Math.sin(t * 0.41 + it.seed * 9);
        sway = k.sway || 0;
      }
      it.sw = (it.sw ?? sway) + (sway - (it.sw ?? sway)) * (1 - Math.exp(-dt * 5));
      // 弹簧：跟手，停下时轻轻回弹
      for (const [p, v, goalV] of [['x', 'vx', tx], ['y', 'vy', ty]]) {
        it[v] += ((goalV - it[p]) * 130 - it[v] * 15) * dt;
        it[p] += it[v] * dt;
      }
      const st = it.host.style;
      st.setProperty('--ry', `${(it.x * k.tilt[1] * it.sw).toFixed(2)}deg`);
      st.setProperty('--rx', `${(-it.y * k.tilt[0] * it.sw).toFixed(2)}deg`);
      st.setProperty('--px', (it.x * 0.5).toFixed(3));
      st.setProperty('--py', (it.y * 0.5).toFixed(3));
      st.setProperty('--k', it.e.toFixed(3));
      if (!ready) { st.setProperty('--gx', `${(50 + it.x * 50).toFixed(1)}%`); st.setProperty('--gy', `${(50 + it.y * 50).toFixed(1)}%`); }
      if (it.scene) it.scene.style.perspectiveOrigin = `${(50 + it.x * it.sw * 7).toFixed(2)}% ${(42 + it.y * it.sw * 6).toFixed(2)}%`;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) it.cols[i][j] += (it.want[i][j] - it.cols[i][j]) * (1 - Math.exp(-dt * 5));
      if (ready) paint(it, t);
    }

    // 鼠标附近的其他海报，边缘也被照亮
    const next = new Set();
    for (const [el, r] of near) {
      const dx = Math.max(r.left - px, 0, px - r.right), dy = Math.max(r.top - py, 0, py - r.bottom), e = 1 - Math.hypot(dx, dy) / 230;
      if (e <= 0) continue;
      next.add(el);
      el.style.setProperty('--lx', `${(px - r.left).toFixed(0)}px`);
      el.style.setProperty('--ly', `${(py - r.top).toFixed(0)}px`);
      el.style.setProperty('--le', e.toFixed(2));
    }
    for (const el of lit) if (!next.has(el)) el.style.setProperty('--le', '0');
    lit = next;
    if (busy()) raf = requestAnimationFrame(tick);
  }

  function paint(it, t) {
    const { k } = it, dpr = window.devicePixelRatio || 1;
    const s = (k.big ? Math.min(dpr, 1.25) * 0.8 : Math.min(dpr, 1.75)) * Perf.q;
    const w = Math.round((it.w + k.pad * 2) * s), h = Math.round((it.h + k.pad * 2) * s);
    if (glc.width < w || glc.height < h) { glc.width = Math.max(glc.width, w); glc.height = Math.max(glc.height, h); }
    if (it.canvas.width !== w || it.canvas.height !== h) { it.canvas.width = w; it.canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(u.uR, w, h);
    gl.uniform2f(u.uH, it.w / 2, it.h / 2);
    gl.uniform2f(u.uM, it.x * it.w / 2, -it.y * it.h / 2);
    gl.uniform1f(u.uS, s);
    gl.uniform1f(u.uRad, it.r);
    gl.uniform1f(u.uPad, k.pad);
    gl.uniform1f(u.uT, (t + it.seed * 60) % 3600);
    gl.uniform1f(u.uK, it.e);
    gl.uniform1f(u.uB, t - it.burst);
    gl.uniform1f(u.uSeed, it.seed);
    gl.uniform4f(u.uF, k.f[0] * (it.perfect ? 1.25 : 1), k.f[1] * (it.perfect ? 1.3 : 1), it.perfect ? k.f[2] : 0, k.f[3]);
    gl.uniform1f(u.uBright, clamp((it.luma - 0.30) / 0.35, 0, 1));
    gl.uniform1f(u.uText, k.text || 0);
    gl.uniform1f(u.uRound, k.round ? 1 : 0);
    gl.uniform1f(u.uLoop, k.round ? Math.PI * it.w : 2 * (it.w + it.h));
    gl.uniform3fv(u.uA, it.cols[0]); gl.uniform3fv(u.uC, it.cols[1]); gl.uniform3fv(u.uD, it.cols[2]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    it.ctx.globalCompositeOperation = 'copy';
    it.ctx.drawImage(glc, 0, glc.height - h, w, h, 0, 0, w, h);
  }

  // ---------- 鼠标 ----------
  const HOSTS = '.b612-poster, .b612-gem, .b612-flow-card.is-center, .b612-saga-wrap, .b612-dna-wrap';
  function kindOf(host) {
    if (host.classList.contains('b612-poster')) return 'poster';
    if (host.classList.contains('b612-gem')) return host.classList.contains('is-top') ? 'orb' : 'gem';
    return host.classList.contains('b612-flow-card') ? 'hall' : host.classList.contains('b612-saga-wrap') ? 'saga' : 'dna';
  }
  function setHover(host) {
    if (hovered && hovered.host === host) return;
    if (hovered) hovered.hover = false;
    hovered = host ? add(host, kindOf(host), { perfect: host.classList.contains('is-perfect') }) : null;
    if (hovered) { hovered.hover = true; measure(hovered); hovered.burst = performance.now() / 1000; }
  }

  function init(vault, modalEl) {
    if (!enabled) return;
    root = vault; modal = modalEl;
    root.classList.add('has-tilt');
    root.addEventListener('pointermove', (e) => {
      px = e.clientX; py = e.clientY;
      setHover(e.target.closest(HOSTS));
      litBox = e.target.closest('.b612-poster-grid, .b612-recent-row');
      wake();
    }, { passive: true });
    root.addEventListener('pointerover', (e) => { px = e.clientX; py = e.clientY; setHover(e.target.closest(HOSTS)); wake(); }, { passive: true });
    root.addEventListener('pointerleave', () => { setHover(null); litBox = null; wake(); });
    root.addEventListener('pointerdown', () => { if (hovered) hovered.burst = performance.now() / 1000; }, { passive: true });
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('resize', () => { for (const it of items) measure(it); });
  }

  // 封面流中间那张常亮；换张时旧的熄灭、新的点亮
  let star = null, starInfo = null;
  function spotlight(card, scene, perfect) {
    if (!enabled || !root || star === card) return;
    if (star) { soon.unobserve(star); release(star); }
    star = card; starInfo = { scene, perfect };
    soon.observe(card);
  }

  // 常亮的卡片等快滑到了才点亮，一次只准备一张，不挤在打开页面的时候
  const queue = [];
  let working = false;
  const idle = window.requestIdleCallback ? (fn) => requestIdleCallback(fn, { timeout: 250 }) : (fn) => setTimeout(fn, 30);
  function work() {
    const host = queue.shift();
    working = !!host;
    if (!host) return;
    if (host.isConnected) {
      if (host.classList.contains('b612-flow-card')) {
        if (host === star) {
          const it = add(host, 'hall', { always: true, perfect: starInfo.perfect });
          if (it) { it.scene = starInfo.scene; it.burst = performance.now() / 1000; io.observe(host); }
        }
      } else if (add(host, kindOf(host), { always: true, perfect: host.classList.contains('is-perfect') })) io.observe(host);
    }
    idle(work);
  }
  const soon = enabled ? new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { soon.unobserve(e.target); queue.push(e.target); }
    if (!working && queue.length) { working = true; idle(work); }
  }, { rootMargin: '500px 0px' }) : null;

  return {
    enabled, init, spotlight,
    // 空闲时编译着色器，再点亮常亮的卡片
    async start() {
      if (!enabled || !root) return;
      for (const el of root.querySelectorAll('.b612-dna-wrap, .b612-saga-wrap, .b612-gem.is-top')) soon.observe(el);
      await initGL();
    },
  };
})();
