// B-612 星空小世界 · 3D 游戏银河（由 b612-steam.js 调用，依赖 b612-space.js）
// 两层画布：下层 WebGL 画几千颗星尘组成的旋臂，上层 2D 画布画星球、星环和名字，两层用同一套镜头。
//   星云分群：五条旋臂对应五类游戏，越常玩的离银心越近
//   时光银河：按第一次点亮成就的时间，从银心向外排
// 常玩的游戏是贴着自家封面、会自转的星球；其余的是光点。拖动旋转，按钮 / Ctrl+滚轮 / 双指缩放。
window.B612Galaxy = (() => {
  'use strict';

  const DUST_VS = `
    attribute vec3 aA; attribute vec3 aB; attribute vec3 aCa; attribute vec3 aCb; attribute vec2 aM;
    uniform vec4 uRot; uniform vec3 uFocus; uniform vec2 uRes; uniform vec4 uCam; uniform float uMix, uActive, uDim;
    varying vec4 vC;
    void main() {
      vec3 p = mix(aA, aB, uMix) - uFocus;
      float x = p.x * uRot.x + p.z * uRot.y, z = -p.x * uRot.y + p.z * uRot.x;
      float Y = p.y * uRot.z + z * uRot.w, Z = uCam.x + z * uRot.z - p.y * uRot.w;
      float k = uCam.y / max(Z, 0.05);
      gl_Position = vec4(x * k / uRes.x * 2.0, (Y * k + uCam.w) / uRes.y * 2.0, 0.0, 1.0);
      gl_PointSize = clamp(aM.x * k * uCam.z, 1.5, 46.0);
      float on = (uActive < 0.0 || abs(uActive - aM.y) < 0.5) ? 1.0 : uDim;
      vC = vec4(mix(aCa, aCb, uMix), (0.20 + 0.16 * smoothstep(3.4, 1.4, Z)) * on * smoothstep(0.10, 0.45, Z));
    }`;

  function build({ el, stage, nodes, clusters, makeTip, onOpen }) {
    const S = window.B612Space, { reduce, coarse, clamp } = S;
    const rand = (a, b) => a + Math.random() * (b - a);
    const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) / 1.1;
    const dust = document.createElement('canvas'), canvas = document.createElement('canvas');
    dust.className = 'b612-galaxy-dust';
    dust.setAttribute('aria-hidden', 'true');
    canvas.className = 'b612-galaxy-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '可以旋转的 3D 游戏银河，每颗星球是一款游戏');
    const tip = el('div', { class: 'b612-galaxy-tip', hidden: true });
    stage.append(dust, canvas, tip);
    const ctx = canvas.getContext('2d');

    // ---------- 坐标 ----------
    const ARMS = clusters.length, TAU = Math.PI * 2;
    const armPos = (arm, rho, side = 0, y = 0) => {
      const th = arm / ARMS * TAU + rho * 2.7, nx = Math.cos(th), nz = Math.sin(th);
      return [nx * rho - nz * side, y, nz * rho + nx * side];
    };
    const timePos = (ratio, arm, side = 0, y = 0) => {
      const rho = 0.15 + 0.83 * Math.pow(ratio, 0.78), th = arm * Math.PI + rho * 4.7;
      return [Math.cos(th) * (rho + side), y, Math.sin(th) * (rho + side)];
    };
    const maxH = Math.max(1, ...nodes.map((n) => n.g.hours || 0));
    clusters.forEach((c, arm) => {
      const list = nodes.filter((n) => n.cluster === c);
      list.forEach((n, i) => {
        const s = (i + 0.35) / Math.max(4, list.length);
        n.a = armPos(arm, 0.20 + 0.76 * Math.pow(s, 0.60), (n.seed - 0.5) * 0.13, (n.seed2 - 0.5) * 0.10);
      });
    });
    const chrono = nodes.slice().sort((a, b) => (a.firstT || 9e12) - (b.firstT || 9e12));
    const seenYears = new Set();
    chrono.forEach((n, i) => {
      n.b = timePos(i / Math.max(1, chrono.length - 1), i % 2, (n.seed - 0.5) * 0.05, (n.seed2 - 0.5) * 0.07);
      const y = n.firstT ? new Date((n.firstT + 8 * 3600) * 1000).getUTCFullYear() : 0;
      if (y && !seenYears.has(y)) { seenYears.add(y); n.yearMark = y; }
    });
    nodes.forEach((n) => { n.wr = 0.011 + 0.052 * Math.sqrt((n.g.hours || 0) / maxH); n.hot = 0; n.lit = 1; });

    // ---------- 星尘 ----------
    const gl = dust.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'low-power' });
    let prog = null;
    const N = coarse ? 4200 : 9000, STRIDE = 14;
    let u = null;
    // 着色器在后台编译，编好前先只有星球
    async function makeDust() {
      const made = await S.makeProgramAsync(gl, DUST_VS, S.POINT_FS);
      if (!made) return;
      const data = new Float32Array(N * STRIDE);
      const mixC = (a, b, m) => a.map((v, i) => v + (b[i] - v) * m);
      const WARM = [1.0, 0.86, 0.68], PINK = [1.0, 0.56, 0.78], CYAN = [0.42, 0.80, 1.0], VIO = [0.62, 0.50, 1.0];
      for (let i = 0; i < N; i++) {
        const o = i * STRIDE, arm = i % ARMS, col = clusters[arm].rgb.split(',').map((v) => v / 255);
        let A, B, ca, cb, size;
        if (i % 7 === 0) { // 银心
          const r = Math.random() * 0.24, th = rand(0, TAU);
          A = B = [Math.cos(th) * r, gauss() * 0.045 * (1 - r * 2.5), Math.sin(th) * r];
          ca = cb = mixC(WARM, PINK, r * 2.6);
          size = rand(0.010, 0.030);
        } else {
          const rho = 0.10 + 0.95 * Math.pow(Math.random(), 0.72), wide = 0.035 + 0.075 * rho;
          A = armPos(arm, rho, gauss() * wide, gauss() * 0.030);
          const rt = Math.random();
          B = timePos(rt, i % 2, gauss() * (0.03 + 0.05 * rt), gauss() * 0.028);
          ca = mixC(mixC(WARM, col, clamp(rho * 2.2, 0, 1)), [1, 1, 1], Math.random() * 0.25);
          cb = rt < 0.5 ? mixC(WARM, PINK, rt * 2) : mixC(PINK, rt < 0.75 ? VIO : CYAN, (rt - 0.5) * 2);
          size = Math.random() < 0.05 ? rand(0.035, 0.075) : rand(0.007, 0.022);
        }
        data.set([...A, ...B, ...ca, ...cb, size, arm], o);
      }
      gl.useProgram(made);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      [['aA', 3, 0], ['aB', 3, 3], ['aCa', 3, 6], ['aCb', 3, 9], ['aM', 2, 12]].forEach(([name, size, off]) => {
        const loc = gl.getAttribLocation(made, name);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, STRIDE * 4, off * 4);
      });
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.clearColor(0, 0, 0, 0);
      u = Object.fromEntries(['uRot', 'uFocus', 'uRes', 'uCam', 'uMix', 'uActive', 'uDim'].map((n) => [n, gl.getUniformLocation(made, n)]));
      prog = made;
      run.redraw();
    }

    // ---------- 星球贴图 ----------
    const sprite = (size, paint) => { const c = document.createElement('canvas'); c.width = c.height = size; paint(c.getContext('2d'), size); return c; };
    const glowOf = (rgb) => sprite(128, (g, s) => {
      const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      r.addColorStop(0, `rgba(${rgb},.85)`); r.addColorStop(0.28, `rgba(${rgb},.34)`); r.addColorStop(0.6, `rgba(${rgb},.09)`); r.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = r; g.fillRect(0, 0, s, s);
    });
    clusters.forEach((c) => { c.glow = glowOf(c.rgb); });
    const goldGlow = glowOf('255,214,138');
    const starCore = sprite(64, (g, s) => {
      const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      r.addColorStop(0, '#fff'); r.addColorStop(0.32, 'rgba(255,250,240,.95)'); r.addColorStop(0.55, 'rgba(255,255,255,.28)'); r.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = r; g.fillRect(0, 0, s, s);
    });
    // 明暗：亮面朝 +x，画的时候转向银心，看起来像被银心照亮
    const shade = sprite(256, (g, s) => {
      const c = s / 2;
      g.beginPath(); g.arc(c, c, c, 0, TAU); g.clip();
      let r = g.createRadialGradient(s * 0.80, c, s * 0.10, s * 0.62, c, s * 0.74);
      r.addColorStop(0, 'rgba(255,246,224,.30)'); r.addColorStop(0.28, 'rgba(255,255,255,0)'); r.addColorStop(0.62, 'rgba(6,8,30,.52)'); r.addColorStop(1, 'rgba(3,4,18,.94)');
      g.fillStyle = r; g.fillRect(0, 0, s, s);
      r = g.createRadialGradient(c, c, c * 0.72, c, c, c);
      r.addColorStop(0, 'rgba(160,200,255,0)'); r.addColorStop(0.86, 'rgba(160,200,255,.10)'); r.addColorStop(1, 'rgba(206,228,255,.55)');
      g.fillStyle = r; g.fillRect(0, 0, s, s);
    });

    const TEX_W = 300, TEX_H = 150;
    let artAsked = false;
    function loadArt() {
      if (artAsked) return;
      artAsked = true;
      nodes.slice().sort((a, b) => b.wr - a.wr).slice(0, coarse ? 20 : 44).forEach((n, i) => {
        const img = new Image();
        let second = false;
        img.decoding = 'async';
        img.onload = () => {
          // 正反两张接起来，自转时没有接缝
          const c = document.createElement('canvas');
          c.width = TEX_W * 3; c.height = TEX_H;
          const g = c.getContext('2d');
          for (let k = 0; k < 3; k++) {
            g.save();
            g.translate(k % 2 ? (k + 1) * TEX_W : k * TEX_W, 0);
            g.scale(k % 2 ? -1 : 1, 1);
            g.drawImage(img, 0, 0, TEX_W + 0.5, TEX_H);
            g.restore();
          }
          n.tex = c;
          run.redraw();
        };
        img.onerror = () => { if (!second && n.g.fallbackImg) { second = true; img.src = n.g.fallbackImg; } };
        setTimeout(() => { img.src = n.g.headerImg; }, i * 40);
      });
    }

    // ---------- 镜头 ----------
    const D0 = 2.6;
    const cam = { yaw: 0.5, pitch: 0.55, zoom: 1, f: [0, 0, 0], tpitch: 0.55, tzoom: 1, tf: [0, 0, 0], vyaw: 0, mix: 0, tmix: 0 };
    let w = 0, h = 0, dpr = 1, unit = 1, active = 'all', hovered = null, focusNode = null, armFocus = -1, intro = reduce.matches ? 1 : 0;
    const matches = (n) => active === 'all' || (active === 'perfect' ? n.g.perfect : n.cluster.key === active);
    const posOf = (n) => { const m = cam.mix; return [n.a[0] + (n.b[0] - n.a[0]) * m, n.a[1] + (n.b[1] - n.a[1]) * m, n.a[2] + (n.b[2] - n.a[2]) * m]; };

    let cy = 1, sy = 0, cp = 1, sp = 0, lift = 0;
    function project(p) {
      const x0 = p[0] - cam.f[0], y0 = p[1] - cam.f[1], z0 = p[2] - cam.f[2];
      const x = x0 * cy + z0 * sy, z = -x0 * sy + z0 * cy;
      const Y = y0 * cp + z * sp, Z = D0 / cam.zoom + z * cp - y0 * sp;
      const k = unit * D0 / Math.max(Z, 0.05);
      return { x: w / 2 + x * k, y: h / 2 - Y * k - lift, k, Z };
    }

    function resize() {
      const r = stage.getBoundingClientRect();
      w = Math.max(1, r.width); h = Math.max(1, r.height);
      dpr = Math.min(window.devicePixelRatio || 1, coarse ? 1.5 : 2);
      for (const c of [dust, canvas]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      if (gl) gl.viewport(0, 0, dust.width, dust.height);
      const narrow = w < 640;
      unit = narrow ? w * 0.52 : Math.min(w * 0.46, h * 0.90);
      lift = narrow ? 0 : -h * 0.02;
      if (cam.tzoom === 1) cam.tpitch = cam.pitch = narrow ? 0.86 : 0.55;
    }

    function drawRing(n, r, front) {
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.95, r * 0.52, 0, front ? 0 : Math.PI, front ? Math.PI : TAU);
      ctx.strokeStyle = `rgba(255,228,164,${0.92 * n.lit})`;
      ctx.lineWidth = Math.max(1, r * 0.13);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 1.62, r * 0.42, 0, front ? 0 : Math.PI, front ? Math.PI : TAU);
      ctx.strokeStyle = `rgba(255,196,214,${0.45 * n.lit})`;
      ctx.lineWidth = Math.max(0.6, r * 0.07);
      ctx.stroke();
    }

    function frame(t, dt) {
      if (!w) resize();
      const still = !dt, k = (rate) => (still ? 1 : 1 - Math.exp(-dt * rate));
      intro = still ? 1 : Math.min(1, intro + dt / 1.8);
      const grow = S.ease(intro);
      if (!dragging) {
        cam.yaw += cam.vyaw * dt; cam.vyaw *= Math.exp(-dt * 2.4);
        if (!hovered) cam.yaw += dt * (cam.tzoom > 1.2 ? 0.012 : 0.045);
      }
      cam.mix += (cam.tmix - cam.mix) * k(2.6);
      if (focusNode) cam.tf = posOf(focusNode);
      else if (armFocus >= 0) cam.tf = armPos(armFocus, 0.52);
      cam.pitch += (cam.tpitch - cam.pitch) * k(5);
      cam.zoom += (cam.tzoom - cam.zoom) * k(4);
      for (let i = 0; i < 3; i++) cam.f[i] += (cam.tf[i] - cam.f[i]) * k(4);
      cy = Math.cos(cam.yaw); sy = Math.sin(cam.yaw); cp = Math.cos(cam.pitch); sp = Math.sin(cam.pitch);

      if (prog) {
        gl.uniform4f(u.uRot, cy, sy, cp, sp);
        gl.uniform3f(u.uFocus, cam.f[0], cam.f[1], cam.f[2]);
        gl.uniform2f(u.uRes, w, h);
        gl.uniform4f(u.uCam, D0 / cam.zoom, unit * D0 * (0.35 + 0.65 * grow), dpr, lift);
        gl.uniform1f(u.uMix, cam.mix);
        gl.uniform1f(u.uActive, active === 'all' || active === 'perfect' ? -1 : clusters.findIndex((c) => c.key === active));
        gl.uniform1f(u.uDim, 0.28);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.POINTS, 0, N);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const core = project([0, 0, 0]);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.75 * grow;
      const cs = core.k * 0.46;
      ctx.drawImage(goldGlow, core.x - cs, core.y - cs * 0.72, cs * 2, cs * 1.44);
      ctx.globalCompositeOperation = 'source-over';

      for (const n of nodes) {
        const q = project(posOf(n));
        n.x = core.x + (q.x - core.x) * grow; n.y = core.y + (q.y - core.y) * grow; n.Z = q.Z;
        const on = matches(n) ? 1 : 0.13, near = hovered && hovered !== n ? 0.55 : 1;
        n.lit += (on * near - n.lit) * k(7);
        n.hot += ((hovered === n ? 1 : 0) - n.hot) * k(9);
        n.pr = Math.max(1.6, n.wr * (w < 640 ? 1.7 : 1) * q.k * (1 + n.hot * 0.28)) * (0.4 + 0.6 * grow);
      }
      nodes.sort((a, b) => b.Z - a.Z);
      for (const n of nodes) {
        if (n.Z < 0.12 || n.x < -90 || n.y < -90 || n.x > w + 90 || n.y > h + 90) continue;
        const r = n.pr, ball = n.tex && r > 5.5;
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = (ball ? 0.62 : 0.75) * n.lit;
        const gr = r * (ball ? 2.25 : 3.3) + n.hot * 10;
        ctx.drawImage(n.isFav ? goldGlow : n.cluster.glow, n.x - gr, n.y - gr, gr * 2, gr * 2);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        const ringed = n.g.perfect && r > 3;
        if (ringed) { ctx.save(); ctx.translate(n.x, n.y); ctx.rotate(-0.36); drawRing(n, r, false); ctx.restore(); }
        if (ball) {
          ctx.save();
          ctx.globalAlpha = Math.min(1, n.lit + 0.06);
          ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, TAU); ctx.clip();
          const view = TEX_H * 1.05, off = ((t * n.spin + n.seed * 600) % (TEX_W * 2));
          ctx.drawImage(n.tex, Math.min(off, TEX_W * 3 - view), 0, view, TEX_H, n.x - r, n.y - r, r * 2, r * 2);
          ctx.translate(n.x, n.y);
          ctx.rotate(Math.atan2(core.y - n.y, core.x - n.x));
          ctx.drawImage(shade, -r - 0.5, -r - 0.5, r * 2 + 1, r * 2 + 1);
          ctx.restore();
        } else {
          ctx.globalAlpha = n.lit;
          const cr = Math.max(2.2, r * 1.15);
          ctx.drawImage(starCore, n.x - cr, n.y - cr, cr * 2, cr * 2);
          ctx.globalAlpha = 1;
        }
        if (ringed) { ctx.save(); ctx.translate(n.x, n.y); ctx.rotate(-0.36); drawRing(n, r, true); ctx.restore(); }
        if (n.hot > 0.02) {
          ctx.strokeStyle = `rgba(255,240,210,${0.8 * n.hot})`; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.arc(n.x, n.y, r + 9, t * 1.2, t * 1.2 + TAU * 0.72 * n.hot); ctx.stroke();
        }
      }
      if (grow > 0.7) drawLabels((grow - 0.7) / 0.3);
      if (hovered) placeTip();
    }

    const FONT = '"PingFang SC","Microsoft YaHei",sans-serif';
    function drawLabels(alpha) {
      const placed = [];
      const free = (b) => !placed.some((p) => b[0] < p[2] && b[2] > p[0] && b[1] < p[3] && b[3] > p[1]);
      ctx.textAlign = 'center';
      ctx.shadowColor = 'rgba(4,6,22,.95)'; ctx.shadowBlur = 6;
      const put = (text, x, y, font, color, force) => {
        ctx.font = font;
        const tw = ctx.measureText(text).width / 2 + 5;
        const lx = clamp(x, tw + 4, w - tw - 4), box = [lx - tw, y - 13, lx + tw, y + 4];
        if (y > h - 6 || y < 14 || (!force && !free(box))) return;
        placed.push(box);
        ctx.fillStyle = color; ctx.fillText(text, lx, y);
      };
      if (hovered) put(hovered.short, hovered.x, hovered.y + hovered.pr + 24, `600 14px ${FONT}`, '#fff6dc', true);
      ctx.globalAlpha = alpha * (1 - cam.mix);
      if (ctx.globalAlpha > 0.05) {
        clusters.forEach((c, i) => {
          if (active !== 'all' && active !== c.key) return;
          const q = project(armPos(i, 1.07));
          if (q.Z > 0.3) put(c.short, q.x, q.y, `600 13px ${FONT}`, `rgb(${c.rgb})`, false);
        });
      }
      ctx.globalAlpha = alpha * cam.mix;
      if (ctx.globalAlpha > 0.05) for (const n of nodes) if (n.yearMark) put(String(n.yearMark), n.x, n.y - n.pr - 10, `600 13px ${FONT}`, '#ffd98a', false);
      const cap = (w < 640 ? 7 : 16) + Math.round((cam.zoom - 1) * 14);
      nodes.filter((n) => n !== hovered && n.lit > 0.4 && n.Z > 0.3 && matches(n))
        .sort((a, b) => (b.isFav - a.isFav) || b.pr - a.pr).slice(0, cap)
        .forEach((n) => { ctx.globalAlpha = alpha * n.lit * 0.92; put(n.short, n.x, n.y + n.pr + 17, `500 12px ${FONT}`, '#e6edff', false); });
      ctx.globalAlpha = 1; ctx.shadowBlur = 0;
    }

    // ---------- 互动 ----------
    function placeTip() {
      const tw = tip.offsetWidth || 230, th = tip.offsetHeight || 210, n = hovered;
      const left = n.x + n.pr + 22 + tw > w - 10 ? n.x - n.pr - 22 - tw : n.x + n.pr + 22;
      tip.style.transform = `translate(${clamp(left, 10, Math.max(10, w - tw - 10)).toFixed(1)}px, ${clamp(n.y - th / 2, 10, Math.max(10, h - th - 10)).toFixed(1)}px)`;
    }
    function setHover(n) {
      if (n === hovered) return;
      hovered = n;
      canvas.style.cursor = n ? 'pointer' : '';
      tip.hidden = !n;
      if (n) { tip.replaceChildren(...makeTip(n)); placeTip(); }
      run.redraw();
    }
    function hit(e) {
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      let best = null, bd = 1e9;
      for (const n of nodes) {
        if (!matches(n) || n.Z < 0.12) continue;
        const d = Math.hypot(x - n.x, y - n.y), reach = Math.max(coarse ? 20 : 13, n.pr + 5);
        if (d < reach && d - n.pr < bd) { bd = d - n.pr; best = n; }
      }
      return best;
    }
    function zoomTo(z) {
      cam.tzoom = clamp(z, 0.8, 4.2);
      if (cam.tzoom <= 1.05) { focusNode = null; if (armFocus < 0) cam.tf = [0, 0, 0]; }
      stage.classList.toggle('is-zoomed', cam.tzoom > 1.05);
      run.redraw();
    }

    let dragging = false, moved = false, px = 0, py = 0, pt = 0, pinch = 0;
    const touches = new Map();
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]) / cam.tzoom; }
      dragging = true; moved = touches.size > 1; px = e.clientX; py = e.clientY; pt = performance.now(); cam.vyaw = 0;
      if (e.pointerType === 'mouse') canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, [e.clientX, e.clientY]);
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        moved = true;
        zoomTo(Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch);
        return;
      }
      if (!dragging) { if (e.pointerType === 'mouse') setHover(hit(e)); return; }
      const dx = e.clientX - px, dy = e.clientY - py, now = performance.now();
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved) { moved = true; setHover(null); canvas.style.cursor = 'grabbing'; }
      const turn = dx / Math.max(320, unit) * 1.3;
      cam.yaw += turn;
      cam.vyaw = clamp(turn / Math.max(0.008, (now - pt) / 1000), -4, 4);
      if (e.pointerType === 'mouse' || cam.tzoom > 1.05) cam.tpitch = clamp(cam.tpitch + dy / 420, 0.12, 1.45);
      px = e.clientX; py = e.clientY; pt = now;
      run.redraw();
    });
    const end = (e) => {
      touches.delete(e.pointerId);
      if (performance.now() - pt > 90) cam.vyaw = 0;
      if (!touches.size) { dragging = false; canvas.style.cursor = ''; }
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !dragging) setHover(null); });
    canvas.addEventListener('click', (e) => {
      if (moved) { moved = false; return; }
      const n = hit(e);
      if (n) onOpen(n.g);
    });
    canvas.addEventListener('dblclick', (e) => {
      if (hit(e)) return;
      zoomTo(cam.tzoom > 1.3 ? 1 : 1.9);
    });
    // 只在按住 Ctrl / Cmd 时用滚轮缩放，平常滚动页面不会被星图拦住
    canvas.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomTo(cam.tzoom * Math.exp(-e.deltaY * 0.0022));
    }, { passive: false });

    const run = S.loop(stage, frame, () => { for (const c of [dust, canvas]) c.width = c.height = 1; w = 0; });
    resize();
    new ResizeObserver(() => { resize(); run.redraw(); }).observe(stage);
    new IntersectionObserver((entries, io) => {
      if (entries.some((e) => e.isIntersecting)) { io.disconnect(); loadArt(); }
    }, { rootMargin: '700px 0px' }).observe(stage);
    run.redraw();
    if (gl) makeDust().catch(() => {});

    return {
      zoomBy: (f) => zoomTo(cam.tzoom * f),
      reset() { focusNode = null; armFocus = -1; cam.tf = [0, 0, 0]; cam.tpitch = w < 640 ? 0.86 : 0.55; zoomTo(1); },
      setFilter(key) {
        active = key; setHover(null); focusNode = null;
        armFocus = cam.tmix < 0.5 ? clusters.findIndex((c) => c.key === key) : -1;
        if (armFocus < 0) cam.tf = [0, 0, 0];
        zoomTo(armFocus >= 0 ? 1.75 : 1);
      },
      setMode(mode) { cam.tmix = mode === 'time' ? 1 : 0; armFocus = -1; focusNode = null; cam.tf = [0, 0, 0]; setHover(null); zoomTo(1); },
    };
  }

  return { build };
})();
