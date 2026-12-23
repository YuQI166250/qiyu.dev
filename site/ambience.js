// 海边声景：页头「听听海」开关。默认静音，点开后才下载声音（约 300KB）。
// 三层声音：海浪一直在（同一段录音分成近、远两层，以不同速度循环，叠起来不会听出 22 秒的重复），
// 海风在下面缓慢起伏，远处的海鸥隔一阵随机叫一声。
// 开关、页面隐藏、来电打断时都用音量渐变，不会突然出声或断掉。
// 声音跟着海边的时间变（读 seaside-time.js 的权重）：黄昏海鸥变少、海风柔一些；夜里只剩轻柔的浪，
// 不再有海鸥，海风只留低沉的部分——海风录音里夹着零星的小鸟（2.5–8kHz），夜里用低通滤掉。
// 换时间不会打开声音；正在播放时各层用一两秒慢慢滑过去，不会突然切断。
// 换页时记住开关（只在这次浏览里）：到了新页面先试着直接接上；浏览器不允许自动出声时，
// 按钮旁提示「点一下页面，继续听海」，点按页面任意处或按键后再淡入。
// 离开页面时记下每层声音放到了哪里；新页面按「那个位置 + 中间经过的时间」接着放，淡入也很短，
// 听起来是同一片海一直在响，而不是换了一段重新开始。
(() => {
  'use strict';

  const button = document.querySelector('.sound-toggle');
  const label = button && button.querySelector('.sound-label');
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!button || !label || !AC) return; // 不支持 Web Audio 时开关保持隐藏

  const BASE = '/assets/audio/';
  const PAD = 1; // 循环文件首尾各多放了 1 秒（见 scripts/make-ambience.py）
  const LOOPS = { waves: 21.7699, wind: 36 };
  const GULLS = [[1, 3.3], [5.3, 6], [12.3, 5.4]]; // 海鸥音效表里每组叫声的 [开始, 时长]（秒），尾巴已带长淡出

  // 三种声音的音量（0–1）和海鸥出现的间隔（秒）——试听后在这里定稿
  const mix = {
    waves: 0.7,
    wind: 0.25,
    gulls: 0.22,
    gullGap: [12, 32], // 上一组叫完之后再等这么久
  };
  const FADE_IN = 2.5, FADE_OUT = 1.2, FADE_RESUME = 0.6; // 换页接着放时只做很短的淡入

  // 三个海边时间与 B-612 星空的声音配比：在 B-612 下彻底关掉海浪与海鸥，只留柔缓高空夜风与轻量合成星空微芒
  const TIME_MIX = {
    day: { waves: 1, wavesTone: 20000, wind: 1, windTone: 20000, gulls: 1, gullRate: 1, star: 0 },
    dusk: { waves: 1, wavesTone: 9000, wind: 0.75, windTone: 2400, gulls: 0.6, gullRate: 0.4, star: 0 },
    night: { waves: 0.92, wavesTone: 5000, wind: 0.5, windTone: 1000, gulls: 0, gullRate: 0, star: 0 },
    b612: { waves: 0, wavesTone: 500, wind: 0.52, windTone: 680, gulls: 0, gullRate: 0, star: 1 },
  };
  const STAR_NOTES = [369.99, 415.30, 466.16, 554.37, 622.25, 739.99, 830.61, 932.33]; // F# 大调五声音阶：温柔无冲突的童话星铃
  const SPOT_NOTES = { chair: 466.16, rose: 622.25, fox: 554.37, plane: 739.99, moon: 830.61, planet: 932.33 };
  const TIME_GLIDE = 0.9; // 换时间时各层滑过去的时间常数（秒），约 3 倍时间到位
  const figure = document.querySelector('.panorama');
  let timeMix = TIME_MIX.day;

  let ctx = null, master = null, buses = null, tones = null, layers = null, echo = null, starReady = false;
  const buffers = { waves: null, wind: null, gulls: null };
  const loading = { waves: null, wind: null, gulls: null };
  const hasAudio = () => Boolean(buffers.wind || buffers.waves);
  let wanted = false;
  let timers = [], suspendTimer = 0, lastGull = -1, retryArmed = false;
  const KEY = 'seaside-sound';
  const remember = (on) => { try { if (on) sessionStorage.setItem(KEY, '1'); else sessionStorage.removeItem(KEY); } catch (err) { /* 无痕模式等：不记 */ } };
  const remembered = () => { try { return sessionStorage.getItem(KEY) === '1'; } catch (err) { return false; } };
  // 播放位置：每层循环的起点偏移、速度和长度，加上开始时的 ctx 时间，随时能算出现在放到哪
  const POS_KEY = 'seaside-sound-pos';
  let clock = null, savedPos = null, quickFade = false;
  const wrap = (x, len) => ((x % len) + len) % len;
  function readPos() {
    try {
      const v = JSON.parse(sessionStorage.getItem(POS_KEY) || 'null');
      return v && Date.now() - v.at < 30 * 60 * 1000 ? v : null; // 半小时以前的就不接了
    } catch (err) { return null; }
  }
  function savePos() {
    if (!clock || !layers || !ctx) return;
    const now = ctx.currentTime;
    const at = (k) => (clock[k] ? wrap(clock[k].off + (now - clock[k].t0) * clock[k].rate, clock[k].len) : undefined);
    const v = {
      at: Date.now(), near: at('near'), far: at('far'), wind: at('wind'),
      gain: {
        near: layers.nearGain ? layers.nearGain.gain.value : undefined,
        far: layers.farGain ? layers.farGain.gain.value : undefined,
        wind: layers.windGain ? layers.windGain.gain.value : undefined,
      },
    };
    try { sessionStorage.setItem(POS_KEY, JSON.stringify(v)); } catch (err) { /* 不记也没关系 */ }
  }

  const rand = (a, b) => a + Math.random() * (b - a);

  const isB612 = () => document.documentElement.dataset.time === 'b612';
  let uiState = 'off', syncStashText = () => {};

  function setUi(state) {
    // state: off | loading | waiting（换页后等一次点按） | on | error
    uiState = state;
    const b612 = isB612();
    const noun = b612 ? '星空' : '海';
    button.dataset.state = state;
    label.textContent = state === 'error' ? '暂时听不到' : '听听' + noun;
    button.setAttribute('aria-pressed', String(state === 'on' || state === 'loading' || state === 'waiting'));
    button.setAttribute('aria-busy', String(state === 'loading'));
    button.title = state === 'on' ? (b612 ? '关掉星夜里的声音' : '关掉海边的声音')
      : state === 'error' ? (b612 ? '星夜的声音暂时没能载入，稍后再试' : '海的声音暂时没能载入，稍后再试')
      : state === 'waiting' ? (b612 ? '点一下页面任意处，继续听星夜' : '点一下页面任意处，继续听海')
      : (b612 ? '打开星夜里的风声' : '打开海边的声音');
    hint.textContent = b612 ? '点一下页面，继续听星夜' : '点一下页面，继续听海';
    if (state !== 'waiting') hint.classList.remove('is-shown');
  }

  // 播放器上的「正在播放」：跟着时间换一句；写两遍，播放时整行向左滚，接缝处看不出来
  const NOW = { day: '海浪 · 海风 · 远处的海鸥', dusk: '黄昏的海浪 · 慢下来的晚风', night: '夜里只剩轻轻的浪声', b612: '星夜微风 · 遥远星光的轻响' };
  const nowText = button.querySelector('.sound-now-text');
  function setNow() {
    if (!nowText) return;
    const line = NOW[document.documentElement.dataset.time] || NOW.day;
    nowText.textContent = `${line}　　${line}　　`;
  }

  // 换页后等点按时的小提示，挂在按钮下方
  const hint = document.createElement('span');
  hint.className = 'sound-hint';
  hint.setAttribute('aria-hidden', 'true');
  hint.textContent = '点一下页面，继续听海';
  setNow();
  new MutationObserver(() => {
    setNow();
    setUi(uiState);
    syncStashText();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-time'] });
  button.after(hint);

  async function loadBuffer(name) {
    // 首选 Opus（体积小）；个别浏览器解不了时退回 AAC
    for (const ext of ['webm', 'm4a']) {
      try {
        const res = await fetch(BASE + name + '.' + ext);
        if (!res.ok) throw new Error(res.status + ' ' + res.url);
        const data = await res.arrayBuffer();
        return await new Promise((resolve, reject) => {
          const p = ctx.decodeAudioData(data, resolve, reject); // 旧版 Safari 只认回调写法
          if (p && p.catch) p.catch(reject);
        });
      } catch (err) {
        if (ext === 'm4a') throw err;
      }
    }
  }

  function lowpass(hz) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = hz; f.Q.value = -3; // Q 以 dB 计，约等于巴特沃斯
    return f;
  }

  function buildGraph() {
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    buses = {};
    for (const k of ['waves', 'wind', 'gulls']) {
      buses[k] = ctx.createGain();
      buses[k].gain.value = mix[k] * timeMix[k];
    }
    buses.star = ctx.createGain();
    buses.star.gain.value = timeMix.star;
    // 随时间变化的低通：海浪一级；海风两级串联，坡度更陡，夜里能把鸟鸣压干净
    tones = { waves: [lowpass(timeMix.wavesTone)], wind: [lowpass(timeMix.windTone), lowpass(timeMix.windTone)] };
    buses.waves.connect(tones.waves[0]).connect(master);
    buses.wind.connect(tones.wind[0]).connect(tones.wind[1]).connect(master);
    buses.gulls.connect(master);
    buses.star.connect(master);
    if (timeMix.star > 0.01) ensureStarGraph();
  }

  // 海鸥的空间余响：叫声停下后还有一点在海湾上空散开的尾音，真正叫第一声时再建（夜里和 B-612 省掉混响运算）
  function ensureGullEcho() {
    if (echo || !ctx || !buses) return echo;
    echo = ctx.createConvolver();
    echo.buffer = airImpulse(2.8);
    const echoTone = ctx.createBiquadFilter(), echoGain = ctx.createGain();
    echoTone.type = 'lowpass'; echoTone.frequency.value = 2400;
    echoGain.gain.value = 0.45;
    echo.connect(echoTone).connect(echoGain).connect(buses.gulls);
    return echo;
  }

  // B-612 专属：极轻的深空星尘混响 + 柔和的纯五度和弦呼吸底噪（进入 B-612 时才创建，海边模式不占 CPU）
  function ensureStarGraph() {
    if (starReady || !ctx || !buses) return;
    starReady = true;
    const starEcho = ctx.createConvolver();
    starEcho.buffer = airImpulse(4.2);
    const starEchoTone = lowpass(2600), starEchoGain = ctx.createGain();
    starEchoGain.gain.value = 0.65;
    starEcho.connect(starEchoTone).connect(starEchoGain).connect(buses.star);
    const padTone = lowpass(520);
    padTone.connect(buses.star);
    for (const [freq, baseAmp, lfoHz] of [[185.0, 0.011, 0.055], [277.18, 0.007, 0.075], [369.99, 0.004, 0.04]]) {
      const osc = ctx.createOscillator(), g = ctx.createGain();
      const lfo = ctx.createOscillator(), lfoG = ctx.createGain();
      osc.type = 'sine'; osc.frequency.value = freq;
      g.gain.value = baseAmp;
      lfo.type = 'sine'; lfo.frequency.value = lfoHz;
      lfoG.gain.value = baseAmp * 0.48;
      lfo.connect(lfoG).connect(g.gain);
      osc.connect(g).connect(padTone);
      osc.start(); lfo.start();
    }
    buses.starEcho = starEcho;
  }

  // 现场生成一段指数衰减的立体声噪声当作“空气”的冲激响应，不用额外下载
  function airImpulse(seconds) {
    const n = Math.round(seconds * ctx.sampleRate), ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3) * Math.min(1, i / (0.02 * ctx.sampleRate));
      }
    }
    return ir;
  }

  const panner = (value) => {
    if (!ctx.createStereoPanner) return ctx.createGain();
    const p = ctx.createStereoPanner(); p.pan.value = value; return p;
  };

  function loop(buffer, length, rate, offset) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopStart = PAD;
    src.loopEnd = PAD + length;
    src.playbackRate.value = rate;
    src.start(0, PAD + offset);
    return src;
  }

  // 让某个音量在一个范围里慢慢漂移，像风和浪的强弱自然变化
  function drift(param, lo, hi, every, tc) {
    const step = () => {
      if (!ctx || ctx.state !== 'running') return;
      param.setTargetAtTime(rand(lo, hi), ctx.currentTime, tc);
      timers.push(setTimeout(step, rand(every[0], every[1]) * 1000));
    };
    step();
  }

  function startLayers() {
    if (!layers) layers = { nearGain: null, farGain: null, windGain: null, windPan: null };
    if (!clock) clock = {};
    // 起点：换页接着放时按上一页离开时的位置 + 经过的时间；否则随机
    const gone = savedPos ? (Date.now() - savedPos.at) / 1000 : 0;
    const from = (k, rate, len) => (savedPos && Number.isFinite(savedPos[k]) ? wrap(savedPos[k] + gone * rate, len) : rand(0, len));
    if (buffers.waves && !layers.nearGain) {
      const now = ctx.currentTime;
      clock.near = { t0: now, off: from('near', 1, LOOPS.waves), rate: 1, len: LOOPS.waves };
      clock.far = { t0: now, off: from('far', 0.91, LOOPS.waves), rate: 0.91, len: LOOPS.waves };
      // 近处的浪：原速
      const nearGain = ctx.createGain(), nearPan = panner(-0.12);
      loop(buffers.waves, LOOPS.waves, 1, clock.near.off).connect(nearGain);
      nearGain.connect(nearPan).connect(buses.waves);
      // 远一点的浪：稍慢、更闷、更轻，和近处错开；两层周期不同，组合起来很久都不会重复
      const farGain = ctx.createGain(), farPan = panner(0.35), farTone = ctx.createBiquadFilter();
      farTone.type = 'lowpass'; farTone.frequency.value = 1300;
      farGain.gain.value = 0.5;
      loop(buffers.waves, LOOPS.waves, 0.91, clock.far.off).connect(farTone);
      farTone.connect(farGain).connect(farPan).connect(buses.waves);
      if (savedPos && savedPos.gain) {
        if (Number.isFinite(savedPos.gain.near)) nearGain.gain.value = savedPos.gain.near;
        if (Number.isFinite(savedPos.gain.far)) farGain.gain.value = savedPos.gain.far;
      }
      layers.nearGain = nearGain;
      layers.farGain = farGain;
    }
    if (buffers.wind && !layers.windGain) {
      clock.wind = { t0: ctx.currentTime, off: from('wind', 1, LOOPS.wind), rate: 1, len: LOOPS.wind };
      const windGain = ctx.createGain(), windPan = panner(0);
      windGain.gain.value = 0.8;
      loop(buffers.wind, LOOPS.wind, 1, clock.wind.off).connect(windGain);
      windGain.connect(windPan).connect(buses.wind);
      if (savedPos && savedPos.gain && Number.isFinite(savedPos.gain.wind)) windGain.gain.value = savedPos.gain.wind;
      layers.windGain = windGain;
      layers.windPan = windPan;
    }
  }

  // 起伏、海鸥与星空铃声用定时器驱动；静音或页面隐藏时全部停掉，回来再重新排
  function animate() {
    stopTimers();
    if (!layers) return;
    if (layers.nearGain) drift(layers.nearGain.gain, 0.8, 1, [6, 12], 2.5);
    if (layers.farGain) drift(layers.farGain.gain, 0.35, 0.6, [7, 14], 3);
    if (layers.windGain) drift(layers.windGain.gain, 0.45, 1, [5, 11], 3.5);
    if (layers.windPan && layers.windPan.pan) drift(layers.windPan.pan, -0.35, 0.35, [8, 16], 5);
    timers.push(setTimeout(gull, rand(5, 12) * 1000));
    timers.push(setTimeout(starChime, rand(1.4, 3.2) * 1000));
  }

  function starPluck(freq, delay = 0, amp = rand(0.028, 0.048)) {
    if (!ctx || !buses) return;
    ensureStarGraph();
    if (!buses.starEcho) return;
    const t0 = ctx.currentTime + 0.04 + delay;
    const dur = rand(2.8, 4.4);
    const osc = ctx.createOscillator(), over = ctx.createOscillator();
    const g = ctx.createGain(), overG = ctx.createGain();
    const pan = panner(rand(-0.68, 0.68));
    osc.type = 'sine'; osc.frequency.setValueAtTime(freq, t0);
    over.type = 'sine'; over.frequency.setValueAtTime(freq * 2, t0);
    overG.gain.setValueAtTime(0.16, t0);
    overG.gain.exponentialRampToValueAtTime(0.02, t0 + dur * 0.45);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(amp, t0 + 0.055);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    over.connect(overG).connect(g);
    g.connect(pan);
    pan.connect(buses.star);
    pan.connect(buses.starEcho);
    osc.start(t0); over.start(t0);
    osc.stop(t0 + dur + 0.06); over.stop(t0 + dur + 0.06);
  }

  function starChime() {
    if (!ctx || ctx.state !== 'running' || !hasAudio()) return;
    if (Math.random() >= timeMix.star) {
      timers.push(setTimeout(starChime, rand(3, 6) * 1000));
      return;
    }
    const base = STAR_NOTES[Math.floor(Math.random() * STAR_NOTES.length)];
    starPluck(base, 0);
    if (Math.random() < 0.36) {
      const pair = STAR_NOTES[Math.floor(Math.random() * STAR_NOTES.length)];
      starPluck(pair, rand(0.32, 0.58), rand(0.02, 0.036));
    }
    timers.push(setTimeout(starChime, rand(3.2, 6.8) * 1000));
  }

  function cryOnce() {
    if (!buffers.gulls) return 0;
    let i;
    do { i = Math.floor(Math.random() * GULLS.length); } while (i === lastGull && GULLS.length > 1);
    lastGull = i;
    const [at, len] = GULLS[i];
    const t0 = ctx.currentTime + 0.05, rate = rand(0.94, 1.05), dur = len / rate;
    const src = ctx.createBufferSource(), g = ctx.createGain(), tone = ctx.createBiquadFilter();
    const p0 = rand(-0.6, 0.6), pan = panner(p0);
    src.buffer = buffers.gulls;
    tone.type = 'lowpass';
    // 飞远：边叫边往一侧移开，声音慢慢变闷、变轻，音调也略微往下沉一点
    const f0 = rand(3200, 4500), g0 = rand(0.6, 1);
    src.playbackRate.setValueAtTime(rate, t0);
    src.playbackRate.linearRampToValueAtTime(rate * 0.98, t0 + dur);
    tone.frequency.setValueAtTime(f0, t0);
    tone.frequency.setValueAtTime(f0, t0 + dur * 0.35);
    tone.frequency.exponentialRampToValueAtTime(f0 * 0.4, t0 + dur);
    g.gain.setValueAtTime(g0, t0);
    g.gain.linearRampToValueAtTime(g0 * 0.55, t0 + dur);
    if (pan.pan) {
      const away = Math.max(-0.9, Math.min(0.9, p0 + (p0 < 0 ? -1 : 1) * rand(0.2, 0.4)));
      pan.pan.setValueAtTime(p0, t0);
      pan.pan.linearRampToValueAtTime(away, t0 + dur);
    }
    src.connect(tone).connect(g).connect(pan);
    pan.connect(buses.gulls);
    const rev = ensureGullEcho();
    if (rev) pan.connect(rev);
    src.start(t0, at, len);
    return dur;
  }

  function gull() {
    if (!ctx || ctx.state !== 'running' || !hasAudio()) return;
    // 夜里不叫；黄昏按比例偶尔叫一声。隔一阵再看看，时间换回白天后海鸥会回来
    if (Math.random() >= timeMix.gullRate || !buffers.gulls) {
      if (timeMix.gullRate > 0 && !buffers.gulls) ensureTrack('gulls').catch(() => {});
      timers.push(setTimeout(gull, rand(mix.gullGap[0], mix.gullGap[1]) * 1000));
      return;
    }
    const dur = cryOnce();
    // 下一声从这一组结束后再算间隔
    timers.push(setTimeout(gull, (dur + rand(mix.gullGap[0], mix.gullGap[1])) * 1000));
  }

  // ---------- 跟着海边的时间 ----------
  function blend(w) {
    const out = {};
    for (const k of Object.keys(TIME_MIX.day)) {
      const v = ['day', 'dusk', 'night', 'b612'].map((t) => TIME_MIX[t][k]);
      out[k] = k.endsWith('Tone')
        ? Math.exp(v.reduce((a, x, i) => a + Math.log(x) * (w[i] || 0), 0))
        : v.reduce((a, x, i) => a + x * (w[i] || 0), 0);
    }
    return out;
  }

  function followTime() {
    const w = window.seaTime && window.seaTime.weights;
    timeMix = w ? blend(w) : (TIME_MIX[document.documentElement.dataset.time] || TIME_MIX.day);
    if (isB612() && (!w || (w[3] || 0) < 0.01)) timeMix = TIME_MIX.b612;
    if (!ctx || !buses) return; // 还没打开声音：只记下来，打开时直接用
    if (timeMix.star > 0.01) ensureStarGraph();
    if (wanted && !isB612() && timeMix.waves > 0.01 && !buffers.waves) {
      ensureTrack('waves').then(() => {
        if (!ctx || !wanted) return;
        startLayers();
        if (ctx.state === 'running') animate();
      }).catch(() => {});
    }
    if (wanted && !isB612() && timeMix.gullRate > 0 && !buffers.gulls) ensureTrack('gulls').catch(() => {});
    const t = ctx.currentTime;
    for (const k of ['waves', 'wind', 'gulls']) buses[k].gain.setTargetAtTime(mix[k] * timeMix[k], t, TIME_GLIDE);
    if (buses.star) buses.star.gain.setTargetAtTime(timeMix.star, t, TIME_GLIDE);
    for (const k of ['waves', 'wind']) for (const f of tones[k]) f.frequency.setTargetAtTime(timeMix[k + 'Tone'], t, TIME_GLIDE);
  }

  // 过渡期间每帧都会收到 seatime，这里最多每 150 毫秒跟一次
  let timeTimer = 0, lastClickCry = 0, lastStarPluck = 0;
  if (figure) {
    figure.addEventListener('seatime', () => {
      if (!timeTimer) timeTimer = setTimeout(() => { timeTimer = 0; followTime(); }, 150);
    });
    // 点画里矮墙上的海鸥时：仅在用户已打开「听听海」且白天/黄昏时轻叫一声
    figure.addEventListener('seagull-cry', () => {
      if (!wanted || !ctx || ctx.state !== 'running' || !buffers.gulls || document.hidden || timeMix.gullRate <= 0) return;
      const now = performance.now();
      if (now - lastClickCry < 1500) return;
      lastClickCry = now;
      cryOnce();
    });
    // 点 B-612 彩蛋时：若开启了「听听星空」，随之拨亮星铃余韵（弯月召流星为三音上行风铃，星信为柔和双音）
    figure.addEventListener('b612-chime', (e) => {
      if (!wanted || !ctx || ctx.state !== 'running' || !hasAudio() || document.hidden || timeMix.star <= 0.2) return;
      const now = performance.now();
      if (now - lastStarPluck < 450) return;
      lastStarPluck = now;
      if (e.detail === 'moon') {
        starPluck(622.25, 0, 0.032);
        starPluck(830.61, 0.11, 0.034);
        starPluck(1108.73, 0.23, 0.028);
      } else if (e.detail === 'star-mail') {
        starPluck(554.37, 0, 0.030);
        starPluck(830.61, 0.13, 0.032);
      } else {
        starPluck(SPOT_NOTES[e.detail] || 554.37, 0, 0.042);
      }
    });
  }

  function stopTimers() { timers.forEach(clearTimeout); timers = []; }

  function fadeTo(value, seconds) {
    const g = master.gain, t = ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(value, t + seconds);
  }

  // 真正出声：需要 ctx 在运行、声音已载入、用户想听、页面在前台
  async function play() {
    clearTimeout(suspendTimer);
    if (!wanted || document.hidden || !hasAudio()) return;
    try { if (ctx.state !== 'running') await ctx.resume(); } catch (err) { /* 下面统一处理 */ }
    if (!wanted || document.hidden) return;
    if (ctx.state !== 'running') { armRetry(); return; }
    startLayers();
    animate();
    fadeTo(1, quickFade ? FADE_RESUME : FADE_IN);
    quickFade = false;
    setUi('on');
  }

  // 淡出后再挂起，挂起时不耗电；keepWanted 表示只是页面暂时隐藏
  function pause(seconds) {
    stopTimers();
    if (!ctx || !master) return;
    if (ctx.state === 'running') fadeTo(0, seconds);
    clearTimeout(suspendTimer);
    suspendTimer = setTimeout(() => {
      if (ctx && ctx.state === 'running' && (!wanted || document.hidden)) ctx.suspend().catch(() => {});
    }, seconds * 1000 + 100);
  }

  // 移动端有时不允许在没有点按的情况下恢复声音（比如切回页面、来电结束后），等下一次点按再接着放
  function armRetry() {
    if (retryArmed) return;
    retryArmed = true;
    const again = () => {
      retryArmed = false;
      document.removeEventListener('pointerdown', again, true);
      document.removeEventListener('keydown', again, true);
      if (wanted) play();
    };
    document.addEventListener('pointerdown', again, true);
    document.addEventListener('keydown', again, true);
  }

  function setSession(type) {
    // iOS 17+：打开时按“播放”处理，静音拨片打开也能听到；关掉后交还给系统
    try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (err) { /* 忽略 */ }
  }

  function ensureContext() {
    if (ctx) return true;
    try {
      ctx = new AC({ latencyHint: 'playback' });
    } catch (err) {
      ctx = null;
      fail(err);
      return false;
    }
    buildGraph();
    ctx.addEventListener('statechange', () => {
      // iOS 来电、Siri 等会把声音“打断”；恢复后如果用户还想听，就接着淡入
      if (ctx.state === 'running') return;
      stopTimers();
      if (wanted && !document.hidden && hasAudio() && button.dataset.state !== 'waiting') armRetry();
    });
    return true;
  }

  function ensureTrack(key) {
    if (buffers[key]) return Promise.resolve(buffers[key]);
    if (!loading[key]) {
      loading[key] = loadBuffer('sea-' + key)
        .then((buf) => { buffers[key] = buf; return buf; })
        .catch((err) => { loading[key] = null; throw err; });
    }
    return loading[key];
  }

  // 按当前场景只下载用得到的音轨：B-612 只需要风声，夜晚只需要浪和风，切回白天/黄昏再补海鸥
  function neededTracks() {
    if (isB612()) return ['wind'];
    return timeMix.gullRate > 0 ? ['waves', 'wind', 'gulls'] : ['waves', 'wind'];
  }

  async function loadAll() {
    const list = neededTracks();
    if (list.every((k) => buffers[k])) return true;
    try {
      await Promise.all(list.map(ensureTrack));
      return true;
    } catch (err) {
      fail(err);
      return false;
    }
  }

  async function turnOn() {
    wanted = true;
    remember(true);
    setSession('playback');
    if (!ensureContext()) return;
    followTime(); // 打开时直接按当前时间的配比，不从白天滑过去
    // 必须在点按事件里同步调用 resume，iOS 才会放行
    const resumed = ctx.resume();
    if (!neededTracks().every((k) => buffers[k])) setUi('loading');
    if (!(await loadAll())) return;
    try { await resumed; } catch (err) { /* play() 会再试 */ }
    play();
  }

  // 换页后接着听：先载好声音并试着直接恢复；浏览器不放行时，等页面上第一次点按或按键
  let skipClick = false;
  async function resumeRemembered() {
    wanted = true;
    savedPos = readPos();
    quickFade = !!savedPos;
    setUi('waiting');
    setSession('playback');
    if (!ensureContext()) return;
    followTime();
    if (!(await loadAll()) || !wanted) return;
    try { await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 400))]); } catch (err) { /* 下面看状态 */ }
    if (!wanted) return;
    if (ctx.state === 'running') { play(); return; }
    hint.classList.add('is-shown');
    const events = ['pointerdown', 'pointerup', 'touchend', 'keydown', 'click'];
    const done = () => events.forEach((t) => document.removeEventListener(t, attempt, true));
    function attempt(e) {
      if (!wanted) { done(); return; }
      // 点的正好是「听听海」按钮：这一下用来接着播放，不要再被当成「关掉」
      if (e.target instanceof Element && e.target.closest('.sound-toggle')) skipClick = true;
      ctx.resume().then(() => {
        if (ctx.state !== 'running' || !wanted) return;
        done();
        play();
      }, () => {});
    }
    events.forEach((t) => document.addEventListener(t, attempt, true));
  }

  function turnOff() {
    wanted = false;
    remember(false);
    try { sessionStorage.removeItem(POS_KEY); } catch (err) { /* 忽略 */ }
    setUi('off');
    pause(FADE_OUT);
    setTimeout(() => { if (!wanted) setSession('auto'); }, FADE_OUT * 1000 + 200);
  }

  function fail(err) {
    console.warn('海边声景没能开启：', err);
    wanted = false;
    remember(false);
    setSession('auto');
    if (ctx && master) pause(0.2);
    setUi('error');
    setTimeout(() => { if (button.dataset.state === 'error') setUi('off'); }, 4000);
  }

  button.addEventListener('click', () => {
    if (skipClick) { skipClick = false; return; } // 这一下已经用来接着播放了
    if (wanted) turnOff(); else turnOn();
  });

  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) pause(0.4);
    else if (wanted) play();
  });
  window.addEventListener('pagehide', () => {
    if (wanted) savePos(); // 换页或关掉前记下放到哪，下一页接着放
    if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
  });
  window.addEventListener('pageshow', (e) => { if (e.persisted && wanted && ctx) play(); });

  // 收到边上：播放器整个滑进屏幕左边，只留一条小把手（正在播放时把手上有小音柱在跳），点把手再滑出来。
  // 选择记在这台设备的浏览器里（localStorage），下次打开网站还是收着；声音不受影响，收着也照样在放
  const dock = button.closest('.sound-dock');
  const stash = dock && dock.querySelector('.sound-stash');
  const DOCK_KEY = 'seaside-sound-dock';
  function setStashed(on, animate) {
    if (!dock) return;
    dock.classList.toggle('is-stashed', on);
    dock.classList.toggle('is-moving', !!animate);
    if (animate) setTimeout(() => dock.classList.remove('is-moving'), 500);
    stash.setAttribute('aria-expanded', String(!on));
    button.tabIndex = on ? -1 : 0;
    syncStashText();
  }
  if (stash) {
    syncStashText = () => {
      const on = dock.classList.contains('is-stashed');
      const name = isB612() ? '听听星空' : '听听海';
      stash.setAttribute('aria-label', on ? `把「${name}」拿出来` : `把「${name}」收到边上`);
      stash.title = on ? name : '收到边上';
    };
    let saved = false;
    try { saved = localStorage.getItem(DOCK_KEY) === 'stashed'; } catch (err) { /* 无痕模式等：不记 */ }
    setStashed(saved, false);
    stash.addEventListener('click', () => {
      const on = !dock.classList.contains('is-stashed');
      setStashed(on, true);
      try { if (on) localStorage.setItem(DOCK_KEY, 'stashed'); else localStorage.removeItem(DOCK_KEY); } catch (err) { /* 不记也没关系 */ }
    });
    stash.hidden = false;
  }

  // 手机上滚过首屏后播放器是个小圆球，没有「鼠标移上去展开」：点它播放或暂停时，胶囊展开 3 秒再缩回去
  const touchOnly = window.matchMedia('(hover: none)');
  let peekTimer = 0;
  button.addEventListener('click', () => {
    if (!dock || !touchOnly.matches) return;
    dock.classList.add('is-peek');
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => dock.classList.remove('is-peek'), 3000);
  });

  setUi('off');
  button.hidden = false;
  if (remembered()) resumeRemembered();
})();
