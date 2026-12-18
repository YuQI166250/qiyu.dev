// 番茄专注钟：专注 → 短休息 → … 每 4 个番茄一次长休息。
// 计时按真实时间（结束时刻 endAt）算，刷新页面不丢；另给结束时刻定一个单次计时器，切到后台也准时响。
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const stage = $('focus-stage');
  if (!stage) return;

  const KEY = 'qiyu-focus-timer-v1';
  const STATS_KEY = 'qiyu-focus-stats-v1';
  const BASE_TITLE = document.title;
  const BREAK_MIN = { short: 5, long: 15 };
  const LABEL = { focus: '专注时间', short: '短休息', long: '长休息' };
  const START_TEXT = { focus: '开始专注', short: '开始休息', long: '开始休息' };

  const digits = $('focus-digits'), bar = $('focus-bar'), label = $('focus-label'), dots = $('focus-dots');
  const startBtn = $('focus-start'), skipBtn = $('focus-skip'), resetBtn = $('focus-reset'), alertEl = $('focus-alert');
  const autoBox = $('focus-auto'), bellBox = $('focus-bell');
  const modeBtns = [...stage.querySelectorAll('[data-mode]')].filter((b) => b.tagName === 'BUTTON');
  const lenBtns = [...stage.querySelectorAll('[data-min]')];

  const pad = (n) => String(n).padStart(2, '0');
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

  let s = { mode: 'focus', focusMin: 25, running: false, endAt: 0, remainMs: 25 * 60000, done: 0, auto: true, bell: true };
  const lengthMs = (mode = s.mode) => (mode === 'focus' ? s.focusMin : BREAK_MIN[mode]) * 60000;
  const remaining = (now = Date.now()) => (s.running ? Math.max(0, s.endAt - now) : s.remainMs);

  function save() { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} }
  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!raw || typeof raw !== 'object') return;
      const mode = LABEL[raw.mode] ? raw.mode : 'focus';
      const focusMin = [25, 45, 60].includes(Number(raw.focusMin)) ? Number(raw.focusMin) : 25;
      s = {
        ...s, mode, focusMin,
        running: Boolean(raw.running) && Number(raw.endAt) > 0,
        endAt: Number(raw.endAt) || 0,
        remainMs: Math.min(Math.max(0, Number(raw.remainMs) || 0), 60 * 60000) || (mode === 'focus' ? focusMin : BREAK_MIN[mode]) * 60000,
        done: Math.max(0, Math.floor(Number(raw.done) || 0)),
        auto: raw.auto !== false, bell: raw.bell !== false,
      };
    } catch {}
  }
  function readStats() {
    try {
      const v = JSON.parse(localStorage.getItem(STATS_KEY) || 'null');
      if (v && v.date === today()) return { date: v.date, count: Number(v.count) || 0, minutes: Number(v.minutes) || 0 };
    } catch {}
    return { date: today(), count: 0, minutes: 0 };
  }
  function writeStats(v) { try { localStorage.setItem(STATS_KEY, JSON.stringify(v)); } catch {} }

  // ---------- 提示音：和考场铃同一种温润的合成钟声 ----------
  let audioCtx = null;
  function ensureAudio() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) { try { audioCtx = new AC(); } catch { return null; } }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }
  function note(ctx, freq, at, dur, peak) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(peak, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    g.connect(ctx.destination);
    for (const [mult, amp] of [[1, 1], [2, 0.25], [3, 0.08]]) {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.frequency.setValueAtTime(freq * mult, at);
      og.gain.value = amp;
      o.connect(og).connect(g);
      o.start(at); o.stop(at + dur + 0.05);
    }
  }
  function chime(toBreak) {
    if (!s.bell) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.03;
    const seq = toBreak ? [783.99, 659.25, 523.25] : [523.25, 659.25, 783.99]; // 专注结束往下走，休息结束往上走
    seq.forEach((f, i) => note(ctx, f, t + i * 0.3, i === 2 ? 1.8 : 0.9, 0.16));
  }

  // ---------- 显示 ----------
  function fmt(ms) {
    const sec = Math.ceil(ms / 1000);
    return `${pad(Math.floor(sec / 60))}:${pad(sec % 60)}`;
  }
  function render() {
    const rem = remaining();
    const total = lengthMs();
    digits.textContent = fmt(rem);
    bar.style.transform = `scaleX(${Math.min(1, Math.max(0, 1 - rem / total)).toFixed(4)})`;
    stage.dataset.mode = s.mode;
    label.textContent = LABEL[s.mode];
    modeBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.mode === s.mode));
    lenBtns.forEach((b) => b.classList.toggle('is-active', Number(b.dataset.min) === s.focusMin));
    const fresh = !s.running && rem === total;
    startBtn.textContent = s.running ? '暂停' : fresh ? START_TEXT[s.mode] : '继续';
    resetBtn.hidden = fresh;
    const inRound = s.mode === 'long' && s.done > 0 && s.done % 4 === 0 ? 4 : s.done % 4;
    [...dots.children].forEach((d, i) => d.classList.toggle('is-on', i < inRound));
    dots.setAttribute('aria-label', `本轮已完成 ${inRound} / 4 个番茄`);
    const st = readStats();
    $('focus-count').textContent = `${st.count} 个番茄`;
    $('focus-minutes').textContent = `${st.minutes} 分钟`;
    $('focus-round').textContent = `${inRound} / 4`;
    if (s.running) document.title = `[${fmt(rem)}] ${s.mode === 'focus' ? '专注中' : '休息中'} · QIYU`;
    else document.title = fresh ? BASE_TITLE : `[已暂停] ${BASE_TITLE}`;
  }

  // ---------- 计时 ----------
  let timer = 0, uiTimer = 0;
  function schedule() {
    clearTimeout(timer);
    clearInterval(uiTimer);
    uiTimer = 0;
    if (s.running) {
      timer = setTimeout(tick, remaining() + 30);
      uiTimer = setInterval(tick, 500);
    }
  }
  function start() {
    ensureAudio();
    s.endAt = Date.now() + s.remainMs;
    s.running = true;
    alertEl.textContent = '';
    save(); schedule(); render();
  }
  function pause() {
    s.remainMs = remaining();
    s.running = false;
    save(); schedule(); render();
  }
  function setMode(mode, autoStart = false) {
    s.mode = mode;
    s.remainMs = lengthMs(mode);
    s.running = false;
    if (autoStart) start(); else { save(); schedule(); render(); }
  }
  // 一段时间走完；stale 表示页面关着时就已经结束很久了（回来后不自动接着开下一段）
  function complete(stale = false) {
    const was = s.mode;
    if (was === 'focus') {
      const st = readStats();
      st.count += 1; st.minutes += s.focusMin;
      writeStats(st);
      s.done += 1;
    }
    if (!stale) chime(was === 'focus');
    const next = was === 'focus' ? (s.done % 4 === 0 ? 'long' : 'short') : 'focus';
    setMode(next, s.auto && !stale);
    // 提示要在切换之后写，否则自动开始下一段时会被清掉
    alertEl.textContent = was === 'focus'
      ? (next === 'long' ? '完成 4 个番茄啦，好好休息 15 分钟吧。' : '完成一个番茄，起来活动一下、喝口水吧。')
      : '休息结束，开始下一段专注吧。';
  }
  function tick() {
    if (s.running && remaining() <= 0) complete();
    else render();
  }

  // ---------- 交互 ----------
  startBtn.addEventListener('click', () => (s.running ? pause() : start()));
  skipBtn.addEventListener('click', () => {
    const next = s.mode === 'focus' ? (((s.done + 1) % 4 === 0) ? 'long' : 'short') : 'focus';
    alertEl.textContent = '';
    setMode(next, false);
  });
  resetBtn.addEventListener('click', () => setMode(s.mode, false));
  modeBtns.forEach((b) => b.addEventListener('click', () => { if (b.dataset.mode !== s.mode || !s.running) { alertEl.textContent = ''; setMode(b.dataset.mode, false); } }));
  lenBtns.forEach((b) => b.addEventListener('click', () => {
    s.focusMin = Number(b.dataset.min);
    if (s.mode === 'focus' && !s.running) s.remainMs = lengthMs();
    save(); render();
  }));
  autoBox.addEventListener('change', () => { s.auto = autoBox.checked; save(); });
  bellBox.addEventListener('change', () => { s.bell = bellBox.checked; save(); if (s.bell) chime(false); });

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    if (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target.tagName)) return;
    if (e.key === ' ') { e.preventDefault(); startBtn.click(); }
    else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); setMode(s.mode, false); }
  });
  document.addEventListener('visibilitychange', tick);

  // ---------- 初始化 ----------
  load();
  autoBox.checked = s.auto;
  bellBox.checked = s.bell;
  if (s.running && remaining() <= 0) complete(Date.now() - s.endAt > 60000);
  schedule();
  render();
})();
