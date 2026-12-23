// 首页主视觉的海水互动，改编自 lab/sea/sea.js。
// 原有 <img> 始终保留在下面作为静态画面；WebGL 画布只在可用、未要求减少动态效果时叠在上面。
// 海面两层运动：着色器噪声（持续流动）+ CPU 波动方程（指针拨动、点击涟漪）。
// 水面蒙版由 scripts/make-sea-masks.py 生成，只让海水流动。
// 黄昏、夜晚两幅插画与白天同一构图，共用蒙版；三幅画按 seaside-time.js 给出的权重在着色器里混合。
(() => {
  'use strict';

  const figure = document.querySelector('.panorama');
  const img = figure && figure.querySelector('img');
  const hint = figure && figure.querySelector('.water-hint');
  if (!figure || !img) return;

  // boat：画面里帆船所在的小方框（x0, y0, x1, y1）和摇晃支点（船底）
  // moon：夜景里月亮的中心和半径（含光晕，按图片比例）；云会漂，月亮不跟着漂。手机图裁掉了月亮。
  // lighthouse：灯笼中心坐标（u, v）、画幅宽高比、是否启用（手机图裁掉了灯塔）。
  const SCENES = {
    desktop: {
      mask: 'assets/hero/hero-seaside-desktop-mask.png', horizon: 0.436, grid: [200, 100],
      boat: [0.645, 0.495, 0.69, 0.645], pivot: [0.666, 0.635],
      moon: [0.7035, 0.1504, 64 / 1774, 64 / 887],
      lighthouse: [1433.4 / 1774, 281.0 / 887, 2.0, 1.0],
    },
    mobile: {
      mask: 'assets/hero/hero-seaside-mobile-crop-mask.png', horizon: 0.437, grid: [96, 128],
      boat: [0.698, 0.452, 0.755, 0.526], pivot: [0.726, 0.52],
      moon: [-1, -1, 0.01, 0.01],
      lighthouse: [0, 0, 0.75, 0],
    },
  };
  // 海面上的光：lit 是水波迎光面的提亮，glint 是细碎波光。白天清亮、黄昏暖金、夜里柔和月白
  const LIGHT = {
    lit: [[0.88, 0.96, 1.0, 0.22], [1.0, 0.89, 0.76, 0.22], [0.78, 0.86, 1.0, 0.19]],
    glint: [[1.0, 0.99, 0.90, 0.26], [1.0, 0.84, 0.56, 0.26], [0.88, 0.93, 1.0, 0.21]],
  };
  const LAYERS = ['dusk', 'night'];
  const STEP = 1 / 60;
  const DAMPING = 0.980;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const coarse = window.matchMedia('(pointer: coarse)').matches;

  let canvas, gl, program, uniforms, textures;
  let scene = null, sceneKey = '';
  let W = 0, H = 0, cur, prev, waterMask, waveBytes, waveActive = false, waveTexAlloc = false;
  let running = false, visible = false, raf = 0, last = 0, acc = 0, time = 0, frameCount = 0;
  let lastPointer = null, pulseUntil = 0;
  let layerSrc = { dusk: '', night: '' }; // 已经传进纹理的黄昏、夜晚图片地址
  let layerPending = { dusk: '', night: '' }; // 正在后台解码、还没传进纹理的地址
  let view = { scale: [1, 1], offset: [0, 0] };
  let boxW = 0, boxH = 0;

  const VERT = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
      gl_Position = vec4(aPos, 0.0, 1.0);
    }`;

  const FRAG = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
    #else
      precision mediump float;
    #endif
    varying vec2 vUv;
    uniform sampler2D uImage, uDusk, uNight, uMask, uWave;
    uniform vec3 uWeights;   // 白天、黄昏、夜晚三幅画的比例
    uniform vec3 uLit, uGlint;
    uniform vec4 uMoon, uLighthouse;
    uniform vec2 uScale, uOffset;
    uniform vec2 uPx;        // 一个 CSS 像素对应的纹理坐标长度，让动效幅度在桌面和手机上一致
    uniform vec4 uBoat;
    uniform vec2 uPivot;
    uniform float uTime, uHorizon, uBeaconPulse;

    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                 mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
    }

    void main() {
      vec2 uv = vUv * uScale + uOffset;
      vec3 layers = texture2D(uMask, uv).rgb; // R 海水 · G 枝叶 · B 天空
      float m = layers.r;
      float d = clamp((uv.y - uHorizon) / (1.0 - uHorizon), 0.0, 1.0);
      vec2 p = vec2(uv.x * 9.0, uv.y * 9.0 * mix(3.2, 1.0, sqrt(d)));
      float t = uTime;

      float n1 = noise(p * vec2(1.0, 1.7) + vec2(t * 0.10, -t * 0.42));
      float n2 = noise(p * vec2(1.8, 2.6) + vec2(-t * 0.16, -t * 0.30) + 7.3);
      // 主涌浪向岸边轻推 + 一层轻柔的斜向交叉微浪，让海面层次更自然
      float swell1 = sin(p.y * 2.2 - t * 1.05 + n1 * 1.9);
      float swell2 = sin((p.x * 0.55 + p.y * 1.65) - t * 0.78 + n2 * 1.5);
      float swell = swell1 * 0.72 + swell2 * 0.28;
      vec2 flow = vec2(n1 - 0.5 + 0.22 * swell1 + 0.12 * swell2, (n2 - 0.5) * 0.65 + 0.16 * swell);
      flow *= 0.0046 * (0.22 + 0.78 * d);

      // 近处帆船吃水处极淡的呼吸水纹（只在海水蒙版内出现，不越界到船身）
      vec2 hd = vec2((uv.x - uPivot.x) / 0.042, (uv.y - (uPivot.y + 0.012)) / 0.016);
      float hullR = length(hd);
      float hullWake = sin(hullR * 9.0 - t * 2.2) * exp(-hullR * 1.6) * smoothstep(0.15, 0.7, hullR) * m;

      vec2 g = (texture2D(uWave, uv).rg - 0.5) * 2.0;
      vec2 waterOffset = (flow + g * vec2(0.011, 0.0085) + normalize(hd + 0.001) * (hullWake * 0.0014)) * m;
      // 防边缘串色：目标采样点如果落在礁石、帆船或岸墙上，就平滑收住偏移量，绝不把岸边物体拖进水里
      if (m > 0.01) {
        float mDest = texture2D(uMask, uv + waterOffset).r;
        waterOffset *= smoothstep(0.08, 0.55, mDest);
      }

      vec2 otherOffset = vec2(0.0);

      // 枝叶：随一阵阵微风轻摆，幅度约 1–2 像素
      float gust = 0.6 + 0.4 * sin(t * 0.31) * sin(t * 0.17 + 1.3);
      vec2 sway = vec2(sin(t * 1.05 + uv.y * 8.0 + uv.x * 3.0) + 0.45 * sin(t * 1.7 + uv.x * 14.0 + uv.y * 6.0),
                       0.35 * sin(t * 1.3 + uv.x * 9.0));
      otherOffset += sway * 1.3 * gust * uPx * layers.g;

      // 天空：云朵极慢地来回漂移，并带一点舒展变形
      vec2 drift = vec2(9.0 * sin(t * 0.09) + 1.5 * sin(t * 0.13 + uv.y * 5.0), 0.8 * sin(t * 0.1 + uv.x * 4.0));
      drift += (vec2(noise(uv * 6.0 + t * 0.04), noise(uv * 6.0 - t * 0.04 + 3.1)) - 0.5) * 3.0;
      // 夜里云漂得更慢一些，月亮本身留在原处
      float moon = 1.0 - smoothstep(0.7, 1.0, length((uv - uMoon.xy) / uMoon.zw));
      otherOffset += drift * uPx * layers.b * (1.0 - uWeights.z * max(0.4, moon));

      // 帆船：绕船底轻轻摇晃、起伏（在像素空间旋转，避免被拉伸）
      vec2 out2 = max(uBoat.xy - uv, uv - uBoat.zw);
      float inBoat = 1.0 - smoothstep(0.0, 6.0 * uPx.y, max(out2.x, out2.y));
      if (inBoat > 0.0) {
        float a = 0.022 * sin(t * 1.2);
        vec2 q = (uv - uPivot) / uPx;
        vec2 r = vec2(cos(a) * q.x - sin(a) * q.y, sin(a) * q.x + cos(a) * q.y);
        otherOffset += (r - q + vec2(0.0, 0.7 * sin(t * 1.2 + 1.2))) * uPx * inBoat;
      }

      vec2 st = uv + waterOffset + otherOffset;
      vec3 color = vec3(0.0);
      if (uWeights.x > 0.0) color += texture2D(uImage, st).rgb * uWeights.x;
      if (uWeights.y > 0.0) color += texture2D(uDusk, st).rgb * uWeights.y;
      if (uWeights.z > 0.0) color += texture2D(uNight, st).rgb * uWeights.z;

      // 交互涟漪的迎光高光与波谷微暗（轻柔水彩反光，不过曝发荧光）
      float lit = clamp(-g.x * 0.60 - g.y * 1.05, -1.0, 1.0) * m;
      float litPos = max(lit, 0.0);
      float rim = litPos * litPos;
      color += uLit * (litPos * 0.65 + rim * 0.35) * (1.0 - color * 0.48);
      color *= 1.0 + min(lit, 0.0) * 0.18;

      // 细碎波光：两层相向细波交汇出“碎钻感”，并随时间聚在太阳/晚霞/月亮的水路方向
      float g1 = noise(p * vec2(5.2, 8.8) + vec2(t * 0.22, -t * 0.54) + n1 * 2.2);
      float g2 = noise(p * vec2(6.8, 10.6) + vec2(-t * 0.26, -t * 0.42) + n2 * 2.1 + 4.3);
      float s = smoothstep(0.55, 0.85, g1 * g2) * m;
      float dayPath = 0.55 + 0.45 * (1.0 - d);
      float duskPath = 0.40 + 0.95 * exp(-pow((uv.x - 0.57) / 0.22, 2.0)) * (0.45 + 0.55 * (1.0 - d));
      float moonX = uMoon.x > 0.0 ? uMoon.x : 0.56;
      float nightPath = 0.30 + 1.25 * exp(-pow((uv.x - moonX) / (0.09 + 0.10 * d), 2.0));
      float corridor = dayPath * uWeights.x + duskPath * uWeights.y + nightPath * uWeights.z;
      color += uGlint * s * corridor * (1.0 - color * 0.32);
      // 帆船船底微澜的淡亮边 + 涌浪明暗起伏
      color += uLit * max(hullWake, 0.0) * 0.16;
      color *= 1.0 + 0.032 * swell * m;

      // 远处山坡灯塔：柔和的菲涅尔双面旋转光束、面向视角时的灯室星芒，以及海湾波光倒影
      float beaconOn = uWeights.z + uWeights.y * 0.42 + uBeaconPulse * (1.0 - uWeights.z * 0.45);
      if (uLighthouse.w > 0.5 && beaconOn > 0.005) {
        vec2 ld = vec2((uv.x - uLighthouse.x) * uLighthouse.z, uv.y - uLighthouse.y);
        float lDist = length(ld);
        float phi = t * 0.55 + 1.45;
        float bx = cos(phi);
        float bz = sin(phi);
        float pulseBoost = 1.0 + uBeaconPulse * 0.65;

        // 海雾质感：光束扫过夜空和云层时带出淡淡的水彩薄雾层次
        float airMist = 0.80 + 0.28 * noise(uv * vec2(10.0, 15.0) + vec2(t * 0.025, -t * 0.012));
        float cloudCatch = 0.86 + 0.34 * dot(color, vec3(0.30, 0.38, 0.32));
        float skyLift = mix(0.45, 1.0, smoothstep(0.0, 0.45, layers.b));

        // 主光束（随 3D 旋转平滑透视缩放；面向海湾时略微贴近海面，背向时掠过云端）
        float sideFade = smoothstep(0.04, 0.34, abs(bx));
        float proj = mix(0.28, 1.0, abs(bx));
        vec2 bDir = normalize(vec2(bx >= 0.0 ? 1.0 : -1.0, -0.055 + 0.032 * bz));
        float dMain = dot(ld, bDir);
        float along = dMain / proj;
        float perp = length(ld - bDir * max(dMain, 0.0));
        float spread = 0.011 + (0.088 + 0.035 * (1.0 - abs(bx))) * max(along, 0.0);
        float k = perp / spread;
        float coneCore = exp(-k * k * 4.5);
        float coneMid = exp(-k * k * 1.15);
        float coneSoft = exp(-k * k * 0.36);
        float originFade = smoothstep(0.003, 0.032, along);
        float mainReach = exp(-max(along, 0.0) * 1.18) * originFade;
        float frontVis = mix(0.46, 1.0, smoothstep(-0.75, 0.45, bz));
        float mainCore = coneCore * mainReach * sideFade * frontVis;
        float mainBody = (coneMid * 0.72 + coneSoft * 0.28) * mainReach * sideFade * frontVis;

        // 背面副光束（180° 对称菲涅尔透镜余光，让旋转连贯自然）
        vec2 bDirBack = normalize(vec2(bx >= 0.0 ? -1.0 : 1.0, -0.055 - 0.032 * bz));
        float dBack = dot(ld, bDirBack);
        float alongBack = dBack / proj;
        float perpBack = length(ld - bDirBack * max(dBack, 0.0));
        float spreadBack = 0.012 + 0.095 * max(alongBack, 0.0);
        float kb = perpBack / spreadBack;
        float backReach = exp(-max(alongBack, 0.0) * 1.65) * smoothstep(0.004, 0.034, alongBack);
        float backVis = mix(0.42, 0.92, smoothstep(-0.75, 0.45, -bz));
        float backBeam = (exp(-kb * kb * 1.25) * 0.65 + exp(-kb * kb * 0.4) * 0.25) * backReach * sideFade * backVis * 0.44;

        float beamMist = airMist * cloudCatch * skyLift;
        float totalBody = (mainBody + backBeam) * beamMist;
        float totalCore = mainCore * (0.85 + 0.22 * airMist) * skyLift;

        // 灯室核心与正对视角时的柔和菲涅尔闪光（横纵细星芒 + 暖金光晕）
        float bzPos = max(0.0, bz);
        float flash = bzPos * bzPos * bzPos;
        float peakFlash = flash * bzPos * bzPos;
        float lanternCore = exp(-lDist * lDist * 2600.0) * (0.34 + 0.30 * flash);
        float lanternGlow = exp(-lDist * lDist * 320.0) * (0.16 + 0.22 * flash) + exp(-lDist * lDist * 65.0) * (0.05 + 0.09 * flash);
        // 旋转扫过正前方时的细腻光学星芒
        float hRay = exp(-abs(ld.y) * 155.0) * exp(-abs(ld.x) * 10.5);
        float vRay = exp(-abs(ld.x) * 175.0) * exp(-abs(ld.y) * 26.0);
        float starFlare = (hRay * 0.34 + vRay * 0.16) * (0.18 + 0.82 * peakFlash + uBeaconPulse * 0.6);

        vec3 beamWarm = vec3(1.0, 0.84, 0.46);
        vec3 coreCream = vec3(1.0, 0.94, 0.72);
        vec3 haloGold = vec3(1.0, 0.82, 0.44);

        // 柔光滤色叠法：保留水彩底色的同时把深蓝夜空微微染暖，明亮通透但绝不死白刺眼
        float bodyAmt = clamp(totalBody * 0.46 * beaconOn * pulseBoost, 0.0, 0.48);
        float coreAmt = clamp(totalCore * 0.34 * beaconOn * pulseBoost, 0.0, 0.36);
        color = mix(color, max(color, beamWarm), bodyAmt * 0.34);
        color += (beamWarm * bodyAmt * 0.72 + coreCream * coreAmt) * (1.0 - color * 0.55);

        float glowAmt = clamp(lanternGlow * beaconOn * pulseBoost, 0.0, 0.42);
        float coreLightAmt = clamp((lanternCore + starFlare) * beaconOn * pulseBoost, 0.0, 0.58);
        color += haloGold * glowAmt * (1.0 - color * 0.58);
        color += coreCream * coreLightAmt * (1.0 - color * 0.62);

        // 海湾水面反光：光束向左扫过海湾时照亮波光，灯塔正下方海面常驻一点微弱倒影
        float baySweep = smoothstep(-0.08, -0.72, bx) * smoothstep(-0.35, 0.65, bz);
        float waterX = 0.77 + bx * 0.16;
        float bxOff = (uv.x - waterX) / 0.11;
        float byOff = (uv.y - 0.56) / 0.08;
        float bayZone = exp(-(bxOff * bxOff + byOff * byOff));
        float underX = (uv.x - uLighthouse.x) / 0.045;
        float underY = (uv.y - 0.57) / 0.13;
        float steadyRefl = exp(-(underX * underX + underY * underY)) * (0.28 + 0.25 * flash);
        float waveGlint = (0.38 + 0.90 * max(lit, 0.0) + 1.25 * s) * m;
        color += vec3(1.0, 0.85, 0.52) * (bayZone * baySweep * 0.46 + steadyRefl * 0.18) * waveGlint * beaconOn * pulseBoost;
      }

      gl_FragColor = vec4(color, 1.0);
    }`;

  function makeTexture() {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  function upload(unit, tex, source) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  // 着色器交给显卡在后台编译（KHR_parallel_shader_compile）：编译完之前不去问结果，
  // 否则浏览器会停下整个页面等它（刚打开时能卡住 200ms 以上）
  function linked(ext) {
    return new Promise((resolve) => {
      if (!ext) { resolve(); return; }
      const poll = () => (gl.getProgramParameter(program, ext.COMPLETION_STATUS_KHR) ? resolve() : setTimeout(poll, 30));
      poll();
    });
  }

  // 创建画布和 WebGL；失败时返回 false，页面保持静态插画
  async function setup() {
    canvas = document.createElement('canvas');
    canvas.className = 'water';
    canvas.setAttribute('aria-hidden', 'true');
    gl = canvas.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) return false;
    try {
      const parallel = gl.getExtension('KHR_parallel_shader_compile');
      program = gl.createProgram();
      const vs = gl.createShader(gl.VERTEX_SHADER), fs = gl.createShader(gl.FRAGMENT_SHADER);
      gl.shaderSource(vs, VERT); gl.compileShader(vs);
      gl.shaderSource(fs, FRAG); gl.compileShader(fs);
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      await linked(parallel);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getShaderInfoLog(vs) || gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(program));
      }
    } catch (err) {
      console.warn(err);
      return false;
    }
    gl.useProgram(program);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    uniforms = {};
    for (const name of ['uImage', 'uDusk', 'uNight', 'uMask', 'uWave', 'uWeights', 'uLit', 'uGlint', 'uMoon',
      'uLighthouse', 'uScale', 'uOffset', 'uPx', 'uBoat', 'uPivot', 'uTime', 'uHorizon', 'uBeaconPulse']) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    gl.uniform1i(uniforms.uImage, 0);
    gl.uniform1i(uniforms.uMask, 1);
    gl.uniform1i(uniforms.uWave, 2);
    gl.uniform1i(uniforms.uDusk, 3);
    gl.uniform1i(uniforms.uNight, 4);
    textures = { image: makeTexture(), mask: makeTexture(), wave: makeTexture(), dusk: makeTexture(), night: makeTexture() };
    // 黄昏、夜晚还没下载时先放一个像素占位，权重为 0，不会被采样
    for (const [unit, tex] of [[3, textures.dusk], [4, textures.night]]) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    }
    setWeights([1, 0, 0]);

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      stop();
      canvas.classList.remove('is-live'); // 退回静态插画
    });
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
      canvas.addEventListener(type, () => { lastPointer = null; });
    }
    figure.appendChild(canvas);
    return true;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('无法加载 ' + src));
      el.src = src;
    });
  }

  // 先在后台线程把图片解码成 ImageBitmap 再传给显卡。直接传 <img> 时，浏览器会在主线程上
  // 同步解码整张大图（海景约 1774×887），一张就要卡 100～200ms。图片已在缓存里，这里再取一次不走网络
  async function decoded(src, el) {
    if (window.createImageBitmap && window.fetch) {
      try {
        const res = await fetch(src);
        if (!res.ok) throw new Error(res.status);
        return await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none' });
      } catch (err) { /* 退回下面的老办法 */ }
    }
    return el || loadImage(src);
  }
  const release = (bmp) => { if (bmp && bmp.close) bmp.close(); };

  function imageReady() {
    if (img.complete && img.naturalWidth) return Promise.resolve();
    return new Promise((resolve) => img.addEventListener('load', resolve, { once: true }));
  }

  // 根据 <picture> 当前选中的图片（桌面横图或手机竖图）准备纹理、蒙版和波动网格
  async function useCurrentImage() {
    await imageReady();
    const key = img.currentSrc.includes('mobile') ? 'mobile' : 'desktop';
    const src = img.currentSrc;
    sceneKey = src;
    // 换图期间旧纹理与新插画对不上：先停下并淡出画布，新蒙版就绪后再显示
    if (scene) { stop(); scene = null; canvas.classList.remove('is-live'); }
    const def = SCENES[key];
    let maskImg, picture;
    try {
      [maskImg, picture] = await Promise.all([decoded(def.mask), decoded(src, img)]);
    } catch (err) {
      if (sceneKey === src) fallBack(err); // 已被更新的换图取代时不处理
      return;
    }
    if (sceneKey !== src) { release(maskImg); if (picture !== img) release(picture); return; }

    // ImageBitmap 的 width/height 才是图片真实的物理像素（srcset + sizes 会让 img.naturalWidth 按密度缩水）
    scene = { ...def, texW: picture.width || img.naturalWidth, texH: picture.height || img.naturalHeight };
    upload(0, textures.image, picture);
    upload(1, textures.mask, maskImg);
    if (picture !== img) release(picture);
    layerSrc = { dusk: '', night: '' }; // 换了桌面/手机版，另外两幅画也要重新取
    layerPending = { dusk: '', night: '' };

    [W, H] = def.grid;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(maskImg, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data;
    release(maskImg);
    waterMask = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) waterMask[i] = Math.min(1, px[i * 4] / 200);
    cur = new Float32Array(W * H);
    prev = new Float32Array(W * H);
    waveBytes = new Uint8Array(W * H * 4).fill(128);
    waveActive = false;
    waveTexAlloc = false;
    uploadWave(true);

    gl.uniform1f(uniforms.uHorizon, def.horizon);
    gl.uniform4fv(uniforms.uBoat, def.boat);
    gl.uniform2fv(uniforms.uPivot, def.pivot);
    gl.uniform4fv(uniforms.uMoon, def.moon);
    gl.uniform4fv(uniforms.uLighthouse, def.lighthouse);
    gl.uniform1f(uniforms.uBeaconPulse, 0);
    resize();
    goLive();
  }

  // 当前时间要用到的插画都已传进纹理后才显示画布；否则先让下面的静态叠层顶着，等图片到了再显示
  function goLive() {
    if (!scene || !syncTime()) return;
    render();
    canvas.classList.add('is-live');
    if (hint) hint.hidden = false;
    update();
  }

  let b612Weight = 0;

  function setWeights(w) {
    b612Weight = w[3] || 0;
    const rem = 1 - b612Weight;
    const sea = rem > 0.001 ? [w[0] / rem, w[1] / rem, w[2] / rem] : [0, 0, 1];
    gl.uniform3fv(uniforms.uWeights, sea);
    if (canvas) {
      if (rem < 0.999) {
        canvas.style.transition = 'none';
        canvas.style.opacity = rem.toFixed(4);
      } else {
        if (canvas.style.transition === 'none') {
          canvas.style.opacity = '';
          canvas.offsetWidth;
        } else {
          canvas.style.opacity = '';
        }
        canvas.style.transition = '';
      }
      canvas.style.pointerEvents = b612Weight > 0.5 ? 'none' : '';
    }
    for (const key of ['lit', 'glint']) {
      const sum = [0, 0, 0];
      LIGHT[key].forEach((c, i) => { for (let k = 0; k < 3; k++) sum[k] += c[k] * c[3] * sea[i]; });
      gl.uniform3fv(uniforms[key === 'lit' ? 'uLit' : 'uGlint'], sum);
    }
  }

  // 读取 seaside-time.js 的权重，把新下载好的黄昏、夜晚插画传进纹理；返回需要的图是否都已就绪
  function syncTime() {
    const t = window.seaTime;
    if (!t) return true;
    const mobile = img.currentSrc.includes('mobile');
    let ready = true;
    LAYERS.forEach((key, k) => {
      const el = t.layers[key];
      const usable = el.complete && el.naturalWidth > 0 && el.currentSrc.includes('mobile') === mobile;
      if (usable) prepareLayer(key, k, el);
      if (t.weights[k + 1] > 0 && !(usable && layerSrc[key] === el.currentSrc)) ready = false;
    });
    if (ready) setWeights(t.weights);
    else if (t.weights[3] >= 0.999) setWeights(t.weights);
    return ready || t.weights[3] >= 0.999;
  }

  // 黄昏、夜晚的插画一下载好就在后台解码、传进纹理，好了再通知重画
  function prepareLayer(key, k, el) {
    const src = el.currentSrc;
    if (layerSrc[key] === src || layerPending[key] === src) return;
    layerPending[key] = src;
    const forScene = sceneKey;
    decoded(src, el).then((bmp) => {
      if (layerPending[key] !== src || sceneKey !== forScene || gl.isContextLost()) { if (bmp !== el) release(bmp); return; }
      upload(3 + k, textures[key], bmp);
      if (bmp !== el) release(bmp);
      layerSrc[key] = src;
      layerPending[key] = '';
      onSeaTime();
    });
  }

  function onSeaTime() {
    if (!scene || gl.isContextLost()) return;
    if (!canvas.classList.contains('is-live')) { goLive(); return; }
    // 新插画还在后台解码时先沿用上一组权重（只差几十毫秒），不必为此淡出画布
    syncTime();
    update();
    if (!running && b612Weight < 0.999) render();
  }

  // 与 <img> 的 object-fit: cover 和 object-position 完全对齐。
  // realloc = false 时只重算对齐参数、不重新分配画布缓冲区：拖动窗口时每一帧都这样做，
  // 画面始终按新的画框裁切、不会被拉伸；停下来后再按新尺寸分配一次缓冲区，恢复清晰度
  function resize(realloc = true) {
    if (!scene) return;
    const rect = figure.getBoundingClientRect();
    boxW = rect.width; boxH = rect.height;
    const iw = scene.texW || img.naturalWidth, ih = scene.texH || img.naturalHeight;
    const boxAspect = rect.width / rect.height, imgAspect = iw / ih;
    const sx = boxAspect > imgAspect ? 1 : boxAspect / imgAspect;
    const sy = boxAspect > imgAspect ? imgAspect / boxAspect : 1;
    const pos = getComputedStyle(img).objectPosition.split(' ').map((v) => parseFloat(v) / 100);
    view = { scale: [sx, sy], offset: [(1 - sx) * (pos[0] ?? 0.5), (1 - sy) * (pos[1] ?? 0.5)] };

    // 像素密度不超过图片本身的清晰度，手机上再收紧一些，减少着色开销
    const shown = rect.width / sx;
    const maxDpr = coarse ? 1.5 : 2;
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, maxDpr, iw / shown));
    const w = Math.round(rect.width * dpr), h = Math.round(rect.height * dpr);
    if (realloc && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uniforms.uScale, sx, sy);
    gl.uniform2f(uniforms.uOffset, view.offset[0], view.offset[1]);
    gl.uniform2f(uniforms.uPx, sx / rect.width, sy / rect.height);
  }

  // ---------- 波动模拟（各向异性透视传播：横向更快、纵向收扁，涟漪呈海面椭圆） ----------
  function step() {
    let maxAbs = 0;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) {
        // cx^2 = 0.48, cy^2 = 0.14 => 稳定且扩散宽高比约 1.85:1，贴合海岸透视
        const lap = (cur[i - 1] + cur[i + 1]) * 0.48 + (cur[i - W] + cur[i + W]) * 0.14 + cur[i] * 0.76;
        const v = (lap - prev[i]) * DAMPING * waterMask[i];
        prev[i] = v;
        const a = v < 0 ? -v : v;
        if (a > maxAbs) maxAbs = a;
      }
    }
    const t = cur; cur = prev; prev = t;
    if (maxAbs < 0.002) {
      cur.fill(0);
      prev.fill(0);
      waveBytes.fill(128);
      waveActive = false;
      uploadWave();
    }
  }

  function uploadWave(alloc = false) {
    if (waveActive) {
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1, i = y * W + 1; x < W - 1; x++, i++) {
          waveBytes[i * 4] = 128 + Math.max(-127, Math.min(127, (cur[i + 1] - cur[i - 1]) * 30));
          waveBytes[i * 4 + 1] = 128 + Math.max(-127, Math.min(127, (cur[i + W] - cur[i - W]) * 34));
        }
      }
    }
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, textures.wave);
    if (alloc || !waveTexAlloc) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, waveBytes);
      waveTexAlloc = true;
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, waveBytes);
    }
  }

  // 按离地平线的远近缩放落点尺寸，并压成海面透视椭圆
  function disturb(gx, gy, radius, amount) {
    const hor = scene ? scene.horizon : 0.436;
    const depth = Math.max(0, Math.min(1, (gy / H - hor) / (1 - hor)));
    const persp = 0.55 + 0.65 * Math.sqrt(depth);
    const rx = Math.max(1.4, radius * persp);
    const ry = Math.max(1.0, rx * 0.56);
    const ix = Math.ceil(rx), iy = Math.ceil(ry);
    let hit = false;
    for (let y = Math.max(1, Math.floor(gy - iy)); y <= Math.min(H - 2, Math.ceil(gy + iy)); y++) {
      const dy = (y - gy) / ry;
      for (let x = Math.max(1, Math.floor(gx - ix)); x <= Math.min(W - 2, Math.ceil(gx + ix)); x++) {
        const dx = (x - gx) / rx;
        const dist = Math.hypot(dx, dy);
        if (dist > 1) continue;
        const i = y * W + x;
        if (waterMask[i] <= 0) continue;
        cur[i] += amount * 0.5 * (1 + Math.cos(Math.PI * dist)) * waterMask[i];
        hit = true;
      }
    }
    if (hit) waveActive = true;
  }

  function toGrid(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const u = ((clientX - rect.left) / rect.width) * view.scale[0] + view.offset[0];
    const v = ((clientY - rect.top) / rect.height) * view.scale[1] + view.offset[1];
    return [u * W, v * H];
  }

  function isWaterCell(gx, gy) {
    const x = Math.round(gx), y = Math.round(gy);
    return x > 0 && y > 0 && x < W - 1 && y < H - 1 && waterMask[y * W + x] > 0.3;
  }

  // ---------- 交互：只读取指针位置，不阻止默认行为，页面滚动和点击照常 ----------
  function onPointerDown(e) {
    if (!running) return;
    const [gx, gy] = toGrid(e.clientX, e.clientY);
    if (isWaterCell(gx, gy)) disturb(gx, gy, 3.8, -2.9);
    lastPointer = [gx, gy];
  }

  function onPointerMove(e) {
    if (!running) return;
    if (e.pointerType !== 'mouse' && e.buttons === 0) return;
    const [gx, gy] = toGrid(e.clientX, e.clientY);
    if (lastPointer) {
      const [lx, ly] = lastPointer;
      const dist = Math.hypot(gx - lx, gy - ly);
      const steps = Math.min(20, Math.ceil(dist / 1.5));
      const strength = Math.min(1.0, 0.22 + dist * 0.11);
      for (let k = 1; k <= steps; k++) {
        const t = k / steps;
        disturb(lx + (gx - lx) * t, ly + (gy - ly) * t, 2.0, strength / Math.sqrt(steps));
      }
    }
    lastPointer = [gx, gy];
  }

  // ---------- 循环 ----------
  function render() {
    let pulse = 0;
    if (pulseUntil) {
      const left = pulseUntil - performance.now();
      if (left > 0) {
        const p = 1 - left / 1700;
        pulse = Math.pow(Math.sin(p * Math.PI * 2), 2) * (1 - p * 0.25);
      } else pulseUntil = 0;
    }
    gl.uniform1f(uniforms.uBeaconPulse, pulse);
    gl.uniform1f(uniforms.uTime, time);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt;
    if (waveActive) {
      acc += dt;
      let n = 0;
      while (acc >= STEP && n < 4 && waveActive) { step(); acc -= STEP; n++; }
      if (n === 4) acc = 0;
    } else {
      acc = 0;
    }
    // 触屏设备隔帧绘制（约 30 帧），海面流动很慢，看不出差别
    if (coarse && (frameCount++ & 1)) return;
    if (waveActive) uploadWave();
    render();
  }

  function stop() {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  function update() {
    const shouldRun = !!scene && visible && !document.hidden && !reduceMotion.matches && !gl.isContextLost() && b612Weight < 0.999;
    if (shouldRun && !running) {
      running = true;
      last = performance.now();
      acc = 0;
      raf = requestAnimationFrame(frame);
    } else if (!shouldRun && running) {
      stop();
    }
  }

  async function start() {
    if (canvas) { canvas.hidden = false; update(); return; }
    if (hint && coarse) hint.querySelector('.water-hint-text').textContent = '海面是活的：轻触或划过海面，泛起涟漪';
    if (!(await setup())) { canvas = null; return; }
    if (reduceMotion.matches) canvas.hidden = true; // 等编译的这段时间里开了「减少动态效果」

    // 海景离开可视区域后暂停
    new IntersectionObserver((entries) => {
      visible = entries[entries.length - 1].isIntersecting;
      update();
    }, { rootMargin: '80px' }).observe(figure);

    document.addEventListener('visibilitychange', update);
    figure.addEventListener('seatime', onSeaTime);
    figure.addEventListener('lighthouse-pulse', () => {
      pulseUntil = performance.now() + 1700;
      if (!running && scene && !gl.isContextLost()) render();
    });
    window.addEventListener('pagehide', stop);
    window.addEventListener('pageshow', update);

    // 拖动窗口时：当场重新对齐并重画（resize 事件在这一帧绘制之前触发，不会有一帧错位）；停下 150ms 后再分配缓冲区
    // 切换 B-612 时海景高度会随 --overlap 单独变化而不触发 window.resize，需用 ResizeObserver 同步重算画布尺寸与投影参数
    let timer = 0, winResized = 0;
    window.addEventListener('resize', () => {
      if (!scene) return;
      winResized = performance.now();
      resize(false);
      render();
      clearTimeout(timer);
      timer = setTimeout(() => { resize(); render(); }, 150);
    });
    if ('ResizeObserver' in window) {
      new ResizeObserver(() => {
        if (!scene) return;
        const r = figure.getBoundingClientRect();
        if (Math.abs(r.width - boxW) < 0.5 && Math.abs(r.height - boxH) < 0.5) return;
        const fromWindow = performance.now() - winResized < 250;
        resize(!fromWindow);
        render();
      }).observe(figure);
    }
    // 跨过手机断点时 <picture> 会换图，重新准备场景
    img.addEventListener('load', () => { if (img.currentSrc !== sceneKey) useCurrentImage().catch(fallBack); });

    useCurrentImage().catch(fallBack);
  }

  // 素材加载失败：停止绘制并淡出画布，只显示下面的静态插画；之后再换图时会重新尝试
  function fallBack(err) {
    console.warn(err);
    stop();
    scene = null;
    canvas.classList.remove('is-live');
  }

  // 减少动态效果：完全不启用，只显示静态插画
  reduceMotion.addEventListener('change', () => {
    if (reduceMotion.matches) {
      stop();
      if (canvas) canvas.hidden = true;
      if (hint) hint.hidden = true;
    } else {
      startWhenSeaside();
      if (hint && scene) hint.hidden = false;
    }
  });

  // 页面刚打开的一两秒留给插画和标题的浮现动画：等页面加载完、浮现动画差不多结束、浏览器空闲时再启动水面。
  // 画布是淡入的，下面一直是同一幅静态插画，晚一点开始动看不出来
  function whenSettled(fn) {
    const idle = () => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 1000 }) : setTimeout(fn, 200));
    let waiting = true;
    const later = () => { if (waiting) { waiting = false; setTimeout(idle, Math.max(0, 1600 - performance.now())); } };
    if (document.readyState === 'complete') later();
    else { window.addEventListener('load', later, { once: true }); setTimeout(later, 4000); } // 网慢、迟迟不 load 时也别等太久
  }

  // B-612 星空里看不到海面：先不建 WebGL、不取海景纹理，等访客切回海边（data-time 变了）再启动
  let seasideWatch = null;
  function startWhenSeaside() {
    const root = document.documentElement;
    if (canvas || root.dataset.time !== 'b612') { start(); return; }
    if (seasideWatch) return;
    seasideWatch = new MutationObserver(() => {
      if (root.dataset.time === 'b612') return;
      seasideWatch.disconnect();
      seasideWatch = null;
      // 等星空淡出（约 2.6 秒）结束、浏览器空闲时再建画布，编译着色器不会卡住这段过渡；其间又切回星空就接着等
      setTimeout(() => {
        const go = () => { if (!reduceMotion.matches && !canvas) startWhenSeaside(); };
        if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 1000 }); else go();
      }, 2800);
    });
    seasideWatch.observe(root, { attributes: true, attributeFilter: ['data-time'] });
  }

  if (!reduceMotion.matches) whenSettled(() => { if (!reduceMotion.matches && !canvas) startWhenSeaside(); });
})();

// 偶尔飞过的海鸥：复用 assets/decor/seagull.webp，只在天空右侧出现，
// 从枝叶后面「钻出」或飞回枝叶后面，避免从前景树叶上方穿过。
(() => {
  'use strict';

  const figure = document.querySelector('.panorama');
  const img = figure && figure.querySelector('img');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!figure || !img || !Element.prototype.animate) return;

  const GULL_SRC = 'assets/decor/seagull.webp';
  const gull = document.createElement('img');
  gull.className = 'flying-gull';
  gull.decoding = 'async';
  gull.alt = '';
  gull.setAttribute('aria-hidden', 'true');
  figure.appendChild(gull);

  let visible = false, timer = 0, flight = null, srcReady = false;
  const rand = (a, b) => a + Math.random() * (b - a);
  const isB612 = () => document.documentElement.dataset.time === 'b612';
  const canFly = () => visible && !document.hidden && !reduceMotion.matches && !isB612();

  function schedule(delay) {
    clearTimeout(timer);
    timer = 0;
    if (!canFly() || flight) return;
    timer = setTimeout(fly, delay);
  }

  function fly() {
    timer = 0;
    if (!canFly()) return;
    if (!srcReady) {
      if (!gull.getAttribute('src')) {
        gull.addEventListener('load', () => { srcReady = true; schedule(300); }, { once: true });
        gull.src = GULL_SRC;
      }
      return;
    }
    const w = figure.clientWidth, h = figure.clientHeight;
    const mobile = img.currentSrc.includes('mobile');
    const size = mobile ? 22 : Math.max(26, Math.min(38, w * 0.032));
    // 树叶挡住的范围：桌面约左侧一半，手机约左侧六成
    const leafEdge = (mobile ? 0.6 : 0.5) * w;
    const toRight = Math.random() < 0.6;
    const y0 = h * rand(mobile ? 0.06 : 0.07, mobile ? 0.16 : 0.2);
    const y1 = y0 + h * rand(-0.04, 0.05);
    const near = leafEdge - size * 0.5, far = w + size;
    const [x0, x1] = toRight ? [near, far] : [far, near];
    const flip = toRight ? 1 : -1;
    const steps = 10, frames = [];
    for (let i = 0; i <= steps; i++) {
      const p = i / steps;
      const x = x0 + (x1 - x0) * p;
      const y = y0 + (y1 - y0) * p + Math.sin(p * Math.PI * 3) * size * 0.12;
      const tilt = Math.cos(p * Math.PI * 3) * 3;
      let opacity = 1;
      if (toRight && p < 0.15) opacity = p / 0.15;          // 从枝叶后出现
      if (!toRight && p > 0.85) opacity = (1 - p) / 0.15;   // 飞回枝叶后
      frames.push({ transform: `translate(${x}px, ${y}px) scaleX(${flip}) rotate(${tilt}deg)`, opacity });
    }
    gull.style.width = size + 'px';
    flight = gull.animate(frames, { duration: (mobile ? 9000 : 14000) * rand(0.85, 1.15), easing: 'linear' });
    flight.onfinish = () => { flight = null; schedule(rand(16000, 32000)); };
  }

  function update() {
    const active = canFly();
    if (flight) {
      if (reduceMotion.matches || isB612()) { flight.cancel(); flight = null; }
      else active ? flight.play() : flight.pause();
    }
    if (!active) { clearTimeout(timer); timer = 0; }
    else if (!flight && !timer) schedule(rand(3000, 6000));
  }

  new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    update();
  }).observe(figure);
  document.addEventListener('visibilitychange', update);
  reduceMotion.addEventListener('change', update);
  new MutationObserver(update).observe(document.documentElement, { attributes: true, attributeFilter: ['data-time'] });
})();
