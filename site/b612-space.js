// B-612 星空小世界 · 首屏以下的深空特效（由 b612-steam.js 调用）
//   nebula：整页背景里缓慢流动的星云，滑到不同区块时颜色慢慢过渡；画得很小再放大，几乎不占显卡
//   swarm ：每个已解锁成就是一颗光点，先聚成数字，再散成旋转的银河
// 都只在看得见、页面在前台时才逐帧画；系统开了「减少动态效果」时只画一张静止的画面。
window.B612Space = (() => {
  'use strict';

  const Perf = window.B612Perf; // 画质总管，在 b612.js

  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const ease = (x) => { const v = clamp(x, 0, 1); return v * v * v * (v * (v * 6 - 15) + 10); };

  function compile(gl, vsSrc, fsSrc) {
    const prog = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vsSrc], [gl.FRAGMENT_SHADER, fsSrc]]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      gl.attachShader(prog, sh);
    }
    gl.linkProgram(prog);
    return prog;
  }
  function makeProgram(gl, vsSrc, fsSrc) {
    const prog = compile(gl, vsSrc, fsSrc);
    return gl.getProgramParameter(prog, gl.LINK_STATUS) ? prog : null;
  }
  // 复杂的着色器在后台编译，编好再用，不卡主线程
  async function makeProgramAsync(gl, vsSrc, fsSrc) {
    const ext = gl.getExtension('KHR_parallel_shader_compile');
    const prog = compile(gl, vsSrc, fsSrc);
    while (ext && !gl.isContextLost() && !gl.getProgramParameter(prog, ext.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 30));
    return gl.getProgramParameter(prog, gl.LINK_STATUS) ? prog : null;
  }

  // 逐帧循环：el 进入视口附近才跑
  // onPause：滑出视口时调用，触屏上用来释放画布内存
  function loop(el, frame, onPause) {
    let visible = false, raf = 0, last = 0;
    const on = () => visible && !document.hidden && !reduce.matches;
    const tick = (now) => {
      raf = 0;
      if (!on()) return;
      raf = requestAnimationFrame(tick);
      if (Perf) Perf.tick(now);
      const dt = Math.min(0.06, (now - last) / 1000);
      last = now;
      frame(now / 1000, dt);
    };
    const sync = () => {
      if (on() && !raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
    };
    new IntersectionObserver((entries) => {
      visible = entries[entries.length - 1].isIntersecting;
      if (!visible && onPause && coarse && !reduce.matches) onPause();
      sync();
    }).observe(el);
    document.addEventListener('visibilitychange', sync);
    reduce.addEventListener('change', () => { if (reduce.matches) frame(performance.now() / 1000, 0); else sync(); });
    return { redraw() { if (!on() && (reduce.matches || !coarse)) frame(performance.now() / 1000, 0); } }; // 触屏上看不见时不画，免得又把画布内存占回来
  }

  // ---------- 背景星云 ----------
  const QUAD_VS = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }';
  // 画面取自首屏插画的天空（prepare-b612-nebula.py），两层不同远近叠在一起，轻轻流动，再按区块调色
  const NEBULA_FS = `
    precision highp float;
    uniform sampler2D uTex; uniform vec2 uR; uniform float uT, uS; uniform vec3 uA, uB, uC;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
    }
    vec3 sky(vec2 p) { return texture2D(uTex, vec2(p.x * 0.5, p.y)).rgb; }
    void main() {
      vec2 uv = gl_FragCoord.xy / uR;
      vec2 p = vec2((uv.x - 0.5) * uR.x / uR.y, uv.y - 1.0);
      vec2 flow = vec2(noise(p * 2.3 + uT * 0.050), noise(p * 2.3 + 17.0 - uT * 0.043)) - 0.5;
      flow += 0.5 * (vec2(noise(p * 5.1 - uT * 0.070), noise(p * 5.1 + 31.0 + uT * 0.060)) - 0.5);
      vec2 near = vec2(p.x, p.y - uS) * 0.80 + flow * 0.060 + vec2(1.24 + 0.10 * sin(uT * 0.04), 0.02);
      vec2 far = mat2(0.82, 0.57, -0.57, 0.82) * vec2(p.x, p.y - uS * 0.45) * 0.52 + flow * 0.035 + vec2(0.80 - 0.12 * sin(uT * 0.03), 0.40);
      vec3 a = sky(near), b = sky(far);
      vec3 col = a + b * (1.0 - a) * 0.42;
      float l = dot(col, vec3(0.3, 0.5, 0.2)), zone = noise(vec2(p.x, p.y - uS) * 1.3 + 4.0);
      vec3 tint = mix(uA, uB, smoothstep(0.25, 0.75, zone)) + uC * smoothstep(0.55, 0.95, l) * 0.6;
      col = mix(col, l * tint * 2.1, 0.38);
      col = pow(col, vec3(1.18)) * 1.12;
      float wide = smoothstep(0.9, 1.5, uR.x / uR.y);
      float side = smoothstep(0.16, 0.50, abs(uv.x - 0.5));
      col *= mix(0.50, mix(0.46, 0.98, side), wide);
      col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
      gl_FragColor = vec4(col, 1.0);
    }`;

  // 每个区块的三种星云颜色：主色、次色、点缀
  const ROSE = [0.66, 0.20, 0.52], VIOLET = [0.34, 0.24, 0.80], TEAL = [0.08, 0.50, 0.56], GOLD = [0.66, 0.42, 0.16], BLUE = [0.12, 0.30, 0.76], CORAL = [0.72, 0.26, 0.26];
  const MOODS = {
    'b612-overview': [VIOLET, ROSE, BLUE],
    'b612-dna': [ROSE, VIOLET, GOLD],
    'b612-favorites': [GOLD, ROSE, VIOLET],
    'b612-galaxy': [BLUE, VIOLET, ROSE],
    'b612-insights': [TEAL, BLUE, VIOLET],
    'b612-recent': [BLUE, TEAL, ROSE],
    'b612-hall': [ROSE, GOLD, GOLD],
    'b612-rare': [VIOLET, ROSE, GOLD],
    'b612-games': [VIOLET, BLUE, TEAL],
  };

  function starTile(target, size, count, max) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d', { willReadFrequently: true });
    for (let i = 0; i < count; i++) {
      const x = Math.random() * size, y = Math.random() * size, r = 0.35 + Math.pow(Math.random(), 4) * max;
      const col = ['255,255,255', '196,220,255', '255,220,232', '255,236,200'][(Math.random() * 4) | 0];
      if (r > 1.1) {
        const gl = g.createRadialGradient(x, y, 0, x, y, r * 5);
        gl.addColorStop(0, `rgba(${col},.24)`); gl.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = gl; g.fillRect(x - r * 5, y - r * 5, r * 10, r * 10);
      }
      g.fillStyle = `rgba(${col},${(0.35 + Math.random() * 0.6).toFixed(2)})`;
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    }
    // 异步编码，不卡主线程
    c.toBlob((blob) => { if (blob) target.style.backgroundImage = `url(${URL.createObjectURL(blob)})`; });
  }

  // 贴图在后台解码好再上传
  async function loadSky(gl) {
    const res = await fetch(`/assets/hero/b612-nebula${coarse ? '-1024' : ''}.webp`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bmp = await createImageBitmap(await res.blob());
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, bmp);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.MIRRORED_REPEAT);
    if (bmp.close) bmp.close();
  }

  async function nebula(main) {
    const wrap = document.createElement('div');
    wrap.className = 'b612-nebula';
    wrap.setAttribute('aria-hidden', 'true');
    const pin = document.createElement('div');
    pin.className = 'b612-nebula-pin';
    const canvas = document.createElement('canvas');
    const TILE = 960;
    // 触屏只用一层不动的星点，省下两张比屏幕还大的图层
    const layers = (coarse ? [[0, 320, 1.3]] : [[0.06, 260, 0.9], [0.16, 60, 1.5]]).map(([speed, count, max]) => {
      const div = document.createElement('div');
      div.className = `b612-nebula-stars${speed ? '' : ' is-still'}`;
      starTile(div, TILE, count, max);
      return { div, speed };
    });
    pin.append(canvas, ...layers.map((l) => l.div));
    wrap.append(pin);
    main.prepend(wrap);

    // 没有显卡加速的电脑不画动态星云，露出 CSS 里的渐变
    const gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: !coarse });
    let prog = null;
    try {
      if (gl) [prog] = await Promise.all([makeProgramAsync(gl, QUAD_VS, NEBULA_FS), loadSky(gl)]);
    } catch { /* 贴图没取到：用底下的渐变 */ }
    if (!prog) canvas.remove(); // 没有 WebGL：留下 CSS 里的渐变底色和星点
    let u = null;
    if (prog) {
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(prog, 'a');
      gl.enableVertexAttribArray(a);
      gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      u = Object.fromEntries(['uR', 'uT', 'uS', 'uA', 'uB', 'uC'].map((n) => [n, gl.getUniformLocation(prog, n)]));
    }
    const sections = Object.keys(MOODS).map((id) => document.getElementById(id)).filter(Boolean);
    const cur = MOODS['b612-overview'].map((c) => c.slice());
    let first = true;

    const run = loop(wrap, (t, dt) => {
      const depth = -wrap.getBoundingClientRect().top;
      for (const l of layers) if (l.speed) l.div.style.transform = `translate3d(0, ${-(((depth * l.speed) % TILE) + TILE) % TILE}px, 0)`;
      if (!prog) return;
      const mid = window.innerHeight * 0.5;
      let mood = MOODS['b612-overview'];
      for (const s of sections) if (s.getBoundingClientRect().top < mid) mood = MOODS[s.id];
      const k = first || !dt ? 1 : 1 - Math.exp(-dt * 1.6);
      first = false;
      cur.forEach((c, i) => { for (let n = 0; n < 3; n++) c[n] += (mood[i][n] - c[n]) * k; });
      const scale = coarse ? 0.7 : 0.62 * (Perf ? Perf.q : 1);
      const cw = Math.max(120, Math.round(pin.clientWidth * scale)), ch = Math.max(120, Math.round(pin.clientHeight * scale));
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; gl.viewport(0, 0, cw, ch); }
      gl.uniform2f(u.uR, cw, ch);
      gl.uniform1f(u.uT, t % 5000);
      gl.uniform1f(u.uS, depth * 0.00042);
      gl.uniform3fv(u.uA, cur[0]); gl.uniform3fv(u.uB, cur[1]); gl.uniform3fv(u.uC, cur[2]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
    run.redraw();
    canvas.classList.add('is-on');
    canvas.addEventListener('webglcontextlost', () => canvas.classList.remove('is-on')); // 被系统收回显存时露出底下的渐变
    if (reduce.matches) {
      let queued = 0;
      window.addEventListener('scroll', () => { cancelAnimationFrame(queued); queued = requestAnimationFrame(run.redraw); }, { passive: true });
    }
  }

  // ---------- 成就光点 ----------
  const POINT_FS = `
    precision mediump float;
    varying vec4 vC;
    void main() {
      float d = length(gl_PointCoord - 0.5) * 2.0;
      if (d > 1.0) discard;
      float core = exp(-d * d * 30.0), halo = exp(-d * d * 5.0) * (1.0 - d) * 0.34;
      vec3 c = mix(vC.rgb, vec3(1.0), core * 0.75) * (core + halo) * vC.a;
      gl_FragColor = vec4(c, 0.0);
    }`;
  const SWARM_VS = `
    attribute vec3 aP; attribute vec4 aC; varying vec4 vC;
    void main() { gl_Position = vec4(aP.xy, 0.0, 1.0); gl_PointSize = aP.z; vC = aC; }`;

  // 把文字变成 n 个均匀散布的点（坐标以文字中心为原点，宽度归一到 1）
  function textPoints(text, n, font) {
    const c = document.createElement('canvas');
    c.width = 1200; c.height = 420;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    g.fillText(text, 600, 210);
    const px = g.getImageData(0, 0, 1200, 420).data;
    const inside = (x, y) => px[((y | 0) * 1200 + (x | 0)) * 4 + 3] > 120;
    let area = 0, x0 = 1200, x1 = 0;
    for (let y = 0; y < 420; y += 2) for (let x = 0; x < 1200; x += 2) if (inside(x, y)) { area += 4; if (x < x0) x0 = x; if (x > x1) x1 = x; }
    if (!area) return null;
    const step = Math.sqrt(area / n) * 0.985, pts = [];
    for (let y = 0, row = 0; y < 420; y += step * 0.866, row++) {
      for (let x = (row % 2) * step * 0.5; x < 1200; x += step) {
        const jx = x + (Math.random() - 0.5) * step * 0.4, jy = y + (Math.random() - 0.5) * step * 0.4;
        if (jx >= 0 && jy >= 0 && jx < 1200 && jy < 420 && inside(jx, jy)) pts.push([jx, jy]);
      }
    }
    for (let i = pts.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [pts[i], pts[j]] = [pts[j], pts[i]]; }
    const base = pts.length;
    while (pts.length < n) { const b = pts[pts.length % base]; pts.push([b[0] + (Math.random() - 0.5) * step, b[1] + (Math.random() - 0.5) * step]); }
    const w = x1 - x0;
    return { pts: pts.slice(0, n).map(([x, y]) => [(x - (x0 + x1) / 2) / w, (y - 210) / w]), ratio: 300 / w };
  }

  // items：按解锁时间排好的成就 [{ tier, ... }]；onHover(item, x, y) / onPick(item)
  function swarm({ stage, canvas, items, label, onHover, onPick }) {
    const gl = canvas.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
    const prog = gl && makeProgram(gl, SWARM_VS, POINT_FS.replace('0.34', '0.62'));
    if (!prog || !items.length) return false;
    const N = items.length;
    const TIER = {
      legend: { c: [1.0, 0.80, 0.42], s: 2.0, a: 1.0 },
      epic: { c: [0.74, 0.56, 1.0], s: 1.45, a: 0.92 },
      rare: { c: [0.46, 0.84, 1.0], s: 1.2, a: 0.8 },
      common: { c: [0.80, 0.80, 1.0], s: 1.0, a: 0.66 },
    };
    const buf = new Float32Array(N * 7);
    const P = items.map((it, i) => {
      const k = TIER[it.tier] || TIER.common;
      const r = 0.07 + 0.93 * Math.pow((i + 0.5) / N, 0.62);
      const spread = (Math.random() + Math.random() + Math.random() - 1.5) * 0.62;
      const pink = it.tier === 'common' ? Math.random() * 0.24 : 0;
      return {
        c: [k.c[0] + pink, k.c[1] - pink * 0.4, k.c[2]], s: k.s, a: k.a,
        r, th: (i % 3) * 2.0944 + r * 4.6 + spread * (0.92 - r * 0.5), z: (Math.random() - 0.5) * 0.16 * (1.15 - r),
        delay: Math.random() * 0.9, ph: Math.random() * 6.28, sp: 0.5 + Math.random() * 0.9,
        x: 0, y: 0, fx: (Math.random() - 0.5) * 2.4, fy: (Math.random() - 0.5) * 2.4, ox: 0, oy: 0, q: 1,
      };
    });
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, buf.byteLength, gl.DYNAMIC_DRAW);
    for (const [name, size, off] of [['aP', 3, 0], ['aC', 4, 12]]) {
      const loc = gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 28, off);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.clearColor(0, 0, 0, 0);

    let w = 0, h = 0, dpr = 1, text = null, shape = 'number', since = -1, spin = 0, hover = -1, started = false;
    const mouse = { x: -999, y: -999, v: 0, on: false };
    const MORPH = 2.5, HOLD = { number: 6.5, galaxy: 17 };

    function resize() {
      const r = stage.getBoundingClientRect();
      w = Math.max(1, r.width); h = Math.max(1, r.height);
      dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }

    function target(p, i, out) {
      if (shape === 'number' && text) {
        const width = Math.min(w * 0.82, h * 1.32, 860), pt = text.pts[i];
        out[0] = w / 2 + pt[0] * width; out[1] = h * 0.45 + pt[1] * width; out[2] = 1;
        return;
      }
      const th = p.th + spin, x = Math.cos(th) * p.r, d = Math.sin(th) * p.r;
      const pitch = w < 640 ? 0.92 : 0.60, R = Math.min(w * 0.47, h * (w < 640 ? 0.62 : 0.76));
      const Y = p.z * Math.cos(pitch) + d * Math.sin(pitch), Z = d * Math.cos(pitch) - p.z * Math.sin(pitch), k = 2.6 / (2.6 + Z);
      out[0] = w / 2 + x * R * k; out[1] = h * 0.415 - Y * R * k; out[2] = k;
    }

    const out = [0, 0, 1];
    function frame(t, dt) {
      if (!w) resize();
      if (since < 0) since = t;
      if (!dt) { since = t - MORPH - 1; } // 静止画面：直接画成数字
      const age = t - since;
      if (dt && age > MORPH + HOLD[shape]) {
        for (const p of P) { p.fx = p.x / w * 2 - 1; p.fy = p.y / h * 2 - 1; p.q = p.k || 1; }
        shape = shape === 'number' ? 'galaxy' : 'number';
        since = t;
        frame(t, dt);
        return;
      }
      spin += dt * 0.055;
      mouse.v *= Math.exp(-dt * 5);
      const push = clamp(mouse.v / 1400, 0, 1);
      const unit = clamp(Math.sqrt(w * h) / 60, 8.5, 17) * dpr;
      let best = -1, bestD = coarse ? 26 : 17;
      for (let i = 0; i < N; i++) {
        const p = P[i];
        target(p, i, out);
        const m = ease((age - p.delay) / (MORPH - 0.9));
        const sx = (p.fx + 1) / 2 * w, sy = (p.fy + 1) / 2 * h;
        const arc = Math.sin(m * Math.PI) * (0.10 + 0.08 * Math.sin(p.ph));
        let x = sx + (out[0] - sx) * m + (out[1] - sy) * arc, y = sy + (out[1] - sy) * m - (out[0] - sx) * arc;
        x += Math.sin(t * p.sp + p.ph) * 1.3; y += Math.cos(t * p.sp * 0.8 + p.ph) * 1.3;
        if (mouse.on) {
          const dx = x - mouse.x, dy = y - mouse.y, d = Math.hypot(dx, dy) || 1;
          const f = d < 120 ? Math.pow(1 - d / 120, 2) * 70 * push : 0;
          p.ox += (dx / d * f - p.ox) * 0.16; p.oy += (dy / d * f - p.oy) * 0.16;
          x += p.ox; y += p.oy;
          if (d < bestD && m > 0.9) { bestD = d; best = i; }
        } else if (p.ox || p.oy) { p.ox *= 0.9; p.oy *= 0.9; x += p.ox; y += p.oy; }
        p.x = x; p.y = y; p.k = p.q + (out[2] - p.q) * m;
        const glow = 0.82 + 0.18 * Math.sin(t * p.sp * 1.3 + p.ph);
        const big = i === hover ? 2.6 : 1;
        const o = i * 7;
        buf[o] = x / w * 2 - 1; buf[o + 1] = 1 - y / h * 2; buf[o + 2] = unit * p.s * p.k * big;
        buf[o + 3] = p.c[0]; buf[o + 4] = p.c[1]; buf[o + 5] = p.c[2];
        buf[o + 6] = p.a * glow * (0.35 + 0.65 * Math.min(1, age * 1.2 + (started ? 1 : 0))) * (big > 1 ? 1.5 : 1);
      }
      if (age > 1) started = true;
      if (best !== hover) { hover = best; canvas.style.cursor = best >= 0 ? 'pointer' : ''; onHover(best >= 0 ? items[best] : null, best >= 0 ? P[best].x : 0, best >= 0 ? P[best].y : 0); }
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, buf);
      gl.drawArrays(gl.POINTS, 0, N);
    }

    let lx = 0, ly = 0, lt = 0;
    const track = (e) => {
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, now = performance.now();
      if (mouse.on && now > lt) mouse.v = Math.max(mouse.v, Math.hypot(x - lx, y - ly) / (now - lt) * 1000);
      lx = x; ly = y; lt = now;
      mouse.x = x; mouse.y = y; mouse.on = true;
    };
    const leave = () => { mouse.on = false; if (hover >= 0) { hover = -1; onHover(null, 0, 0); } };
    if (!coarse) { canvas.addEventListener('pointermove', track, { passive: true }); canvas.addEventListener('pointerleave', leave); }
    canvas.addEventListener('click', (e) => {
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      let best = -1, bd = coarse ? 26 : 18;
      P.forEach((p, i) => { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) onPick(items[best]);
    });

    const font = '400 320px "QiyuTitle", sans-serif';
    const ready = document.fonts && document.fonts.load ? document.fonts.load(font, label).catch(() => {}) : Promise.resolve();
    ready.then(() => {
      text = textPoints(label, N, font);
      if (!text) shape = 'galaxy';
      resize();
      const run = loop(stage, frame, () => { canvas.width = canvas.height = 1; w = 0; });
      new ResizeObserver(() => { resize(); run.redraw(); }).observe(stage);
      run.redraw();
      since = -1;
    });
    return true;
  }

  return { reduce, coarse, clamp, ease, loop, makeProgram, makeProgramAsync, POINT_FS, nebula, swarm };
})();
