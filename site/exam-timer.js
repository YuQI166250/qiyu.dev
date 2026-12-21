// 模拟考试倒计时：刷真题与模考专用的安静考场计时器。
// 基于真实时间戳计算剩余/超时秒数（切后台、锁屏再回来也不丢秒）；进行中的考场进度保存在本地，手滑刷新也能接着考。
// 开考铃、剩 N 分钟预警铃、到点交卷铃均由 Web Audio 现场合成泛音钟声，无需额外下载音频。
(() => {
  'use strict';

  const stage = document.getElementById('exam-stage');
  if (!stage) return;

  const $ = (id) => document.getElementById(id);
  const digitsEl = $('exam-digits');
  const statusEl = $('exam-status');
  const subjectLiveEl = $('exam-subject-live');
  const alertEl = $('exam-alert');
  const progressBar = $('exam-progress-bar');
  const elapsedEl = $('exam-elapsed');
  const totalLabelEl = $('exam-total-label');
  const setupEl = $('exam-setup');
  const subjectInput = $('exam-subject');
  const customMinInput = $('custom-minutes');
  const warnSelect = $('warn-minutes');
  const startPauseBtn = $('start-pause-btn');
  const lapBtn = $('lap-btn');
  const finishBtn = $('finish-btn');
  const resetBtn = $('reset-btn');
  const lapsWrap = $('exam-laps');
  const lapsList = $('laps-list');
  const summarySection = $('exam-summary');
  const summaryStamp = $('summary-stamp');
  const summaryMeta = $('summary-meta');
  const summaryMetrics = $('summary-metrics');
  const breakdownWrap = $('summary-breakdown');
  const breakdownBar = $('breakdown-bar');
  const breakdownList = $('breakdown-list');
  const newExamBtn = $('new-exam-btn');
  const copyImgBtn = $('copy-img-btn');
  const saveImgBtn = $('save-img-btn');
  const copySummaryBtn = $('copy-summary-btn');
  const bellToggle = $('bell-toggle');
  const bellLabel = $('bell-label');
  const bellTest = $('bell-test');
  const fsBtn = $('fullscreen-btn');
  const fsLabel = $('fullscreen-label');
  const wakePill = $('wakelock-pill');
  const wallNowEl = $('wallclock-now');
  const scheduleEl = $('exam-schedule');
  const hourHand = $('analog-hour');
  const minHand = $('analog-min');
  const presetBtns = [...stage.querySelectorAll('.preset-chip')];
  const stepBtns = [...stage.querySelectorAll('.step-btn')];

  const STORAGE_KEY = 'qiyu-exam-timer-v1';
  const BELL_KEY = 'qiyu-exam-bell';
  const BASE_TITLE = document.title;
  const BAR_COLORS = ['#2e86ab', '#e08a4b', '#5b9a68', '#8a6fd1', '#cf5d6a', '#c9a23b'];

  let state = {
    phase: 'idle',        // idle | running | paused | overtime | finished
    durationMin: 120,
    warnMin: 15,
    subject: '',
    startedWall: 0,       // 第一次点「开始考试」时的真实时间戳
    endedWall: 0,
    accumulatedMs: 0,     // 暂停前已累计的毫秒数
    runStartedAt: 0,      // 当前这一段运行开始时的时间戳
    warnFired: false,
    endFired: false,
    laps: [],             // [{ name, splitMs, totalMs, overtime }]
  };

  let bellOn = true;
  try { bellOn = localStorage.getItem(BELL_KEY) !== '0'; } catch {}

  // ---------- 时间格式化 ----------
  const pad2 = (n) => String(Math.floor(Math.max(0, n))).padStart(2, '0');
  function formatClock(sec) {
    const s = Math.max(0, Math.round(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return `${pad2(h)}:${pad2(m)}:${pad2(r)}`;
  }
  function formatShort(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return h > 0 ? `${h}:${pad2(m)}:${pad2(r)}` : `${pad2(m)}:${pad2(r)}`;
  }
  function formatChinese(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const parts = [];
    if (h) parts.push(`${h} 小时`);
    if (m || h) parts.push(`${m} 分`);
    parts.push(`${r} 秒`);
    return parts.join(' ');
  }
  function formatHM(ts) {
    const d = new Date(ts);
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }
  function formatDateHM(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${formatHM(ts)}`;
  }

  function getElapsedMs(now = Date.now()) {
    if (state.phase === 'running' || state.phase === 'overtime') {
      return state.accumulatedMs + Math.max(0, now - state.runStartedAt);
    }
    return state.accumulatedMs;
  }

  // ---------- 本地持久化（只保留进行中/暂停中的考场以防手滑刷新；交卷后下次打开自动回到干净考前准备） ----------
  function saveState() {
    try {
      const payload = state.phase === 'finished'
        ? { phase: 'idle', durationMin: state.durationMin, warnMin: state.warnMin }
        : state;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {}
  }
  function loadState() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return;
      const durationMin = Math.min(600, Math.max(1, Number(raw.durationMin) || 120));
      const warnMin = [0, 5, 10, 15].includes(Number(raw.warnMin)) ? Number(raw.warnMin) : 15;
      const active = raw.phase === 'running' || raw.phase === 'paused' || raw.phase === 'overtime';
      const stale = raw.startedWall && Date.now() - Number(raw.startedWall) > 12 * 3600 * 1000;
      if (!active || stale) {
        state = { ...state, phase: 'idle', durationMin, warnMin };
        saveState();
        return;
      }
      state = {
        ...state,
        ...raw,
        durationMin,
        warnMin,
        subject: String(raw.subject || '').slice(0, 40),
        accumulatedMs: Math.max(0, Number(raw.accumulatedMs) || 0),
        runStartedAt: Number(raw.runStartedAt) || 0,
        // 存档可能来自旧版本或被改坏：逐条整理，避免渲染时报错让整个计时器停住
        laps: Array.isArray(raw.laps)
          ? raw.laps.filter((l) => l && typeof l === 'object').map((l, i) => ({
            name: String(l.name || `第 ${i + 1} 部分`).slice(0, 40),
            splitMs: Math.max(0, Number(l.splitMs) || 0),
            totalMs: Math.max(0, Number(l.totalMs) || 0),
            overtime: Boolean(l.overtime),
          }))
          : [],
      };
      // 正在计时却没有开始时间（存档损坏）：按暂停处理，不让时间乱跳
      if (state.phase !== 'paused' && !state.runStartedAt) state.phase = 'paused';
    } catch {}
  }

  // ---------- Web Audio 考场钟声合成 ----------
  let audioCtx = null;
  function ensureAudio() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) {
      try { audioCtx = new AC(); } catch { return null; }
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function strikeNote(ctx, freq, startAt, duration, gainPeak = 0.18) {
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, startAt);
    master.gain.linearRampToValueAtTime(gainPeak, startAt + 0.015);
    master.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
    master.connect(ctx.destination);

    // 基频 + 柔和二次、三次泛音，听感像温润的考场电钟而非刺耳蜂鸣
    for (const [mult, amp, type] of [[1, 1, 'sine'], [2, 0.28, 'triangle'], [3, 0.09, 'sine']]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq * mult, startAt);
      g.gain.value = amp;
      osc.connect(g).connect(master);
      osc.start(startAt);
      osc.stop(startAt + duration + 0.05);
    }
  }

  function playBell(kind, force = false) {
    if (!bellOn && !force) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + 0.03;
    if (kind === 'start' || kind === 'test') {
      // 清朗双音：C5 → G5
      strikeNote(ctx, 523.25, t, 1.15, 0.16);
      strikeNote(ctx, 783.99, t + 0.28, 1.55, 0.18);
    } else if (kind === 'warn') {
      // 轻柔双响提醒：E5 → E5
      strikeNote(ctx, 659.25, t, 0.75, 0.14);
      strikeNote(ctx, 659.25, t + 0.32, 1.05, 0.15);
    } else if (kind === 'end') {
      // 到点交卷三声钟：G5 → E5 → C5（尾音稍长）
      strikeNote(ctx, 783.99, t, 1.0, 0.18);
      strikeNote(ctx, 659.25, t + 0.36, 1.0, 0.18);
      strikeNote(ctx, 523.25, t + 0.72, 2.2, 0.2);
    }
  }

  function syncBellUi() {
    bellToggle.setAttribute('aria-pressed', String(bellOn));
    bellLabel.textContent = bellOn ? '铃声开' : '已静音';
  }

  // ---------- 屏幕常亮（Wake Lock） ----------
  let wakeLock = null;
  async function updateWakeLock() {
    const need = state.phase === 'running' || state.phase === 'overtime';
    if (!('wakeLock' in navigator)) return;
    if (need && !wakeLock && !document.hidden) {
      try {
        wakeLock = await navigator.wakeLock.request('screen');
        wakePill.hidden = false;
        wakeLock.addEventListener('release', () => {
          wakeLock = null;
          wakePill.hidden = true;
        });
      } catch {
        wakePill.hidden = true;
      }
    } else if (!need && wakeLock) {
      try { await wakeLock.release(); } catch {}
      wakeLock = null;
      wakePill.hidden = true;
    }
  }

  // ---------- 沉浸全屏（原生 Fullscreen + iOS/不支持时网页级全屏兜底） ----------
  let pseudoFs = false;
  const isFullscreen = () => Boolean(document.fullscreenElement || document.webkitFullscreenElement || pseudoFs);

  function syncFullscreenUi() {
    const active = isFullscreen();
    stage.classList.toggle('is-immersive', active);
    document.body.classList.toggle('exam-immersive-open', active);
    fsBtn.setAttribute('aria-pressed', String(active));
    fsLabel.textContent = active ? '退出全屏' : '沉浸全屏';
  }

  async function toggleFullscreen() {
    if (isFullscreen()) {
      if (document.fullscreenElement && document.exitFullscreen) {
        try { await document.exitFullscreen(); } catch {}
      } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
        try { document.webkitExitFullscreen(); } catch {}
      }
      pseudoFs = false;
      syncFullscreenUi();
      return;
    }
    if (stage.requestFullscreen) {
      try { await stage.requestFullscreen(); syncFullscreenUi(); return; } catch {}
    } else if (stage.webkitRequestFullscreen) {
      try { stage.webkitRequestFullscreen(); syncFullscreenUi(); return; } catch {}
    }
    pseudoFs = true;
    syncFullscreenUi();
  }

  document.addEventListener('fullscreenchange', syncFullscreenUi);
  document.addEventListener('webkitfullscreenchange', syncFullscreenUi);

  // ---------- 考场挂钟与时段 ----------
  function updateWallClock(now = Date.now()) {
    const d = new Date(now);
    const sec = d.getSeconds();
    const min = d.getMinutes() + sec / 60;
    const hr = (d.getHours() % 12) + min / 60;
    hourHand.setAttribute('transform', `rotate(${(hr * 30).toFixed(1)} 20 20)`);
    minHand.setAttribute('transform', `rotate(${(min * 6).toFixed(1)} 20 20)`);
    wallNowEl.textContent = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

    const totalMs = state.durationMin * 60000;
    if (state.phase === 'idle') {
      scheduleEl.textContent = `现在开考：${formatHM(now)} — ${formatHM(now + totalMs)}`;
    } else if (state.phase === 'finished') {
      scheduleEl.textContent = `本场时段：${formatHM(state.startedWall)} — ${formatHM(state.endedWall)}`;
    } else {
      const remMs = Math.max(0, totalMs - getElapsedMs(now));
      scheduleEl.textContent = `开考 ${formatHM(state.startedWall)} · 预计交卷 ${formatHM(now + remMs)}`;
    }
  }

  // ---------- 分段打点渲染 ----------
  function renderLaps() {
    lapsWrap.hidden = state.laps.length === 0 || state.phase === 'idle';
    lapsList.innerHTML = '';
    state.laps.forEach((lap, idx) => {
      const li = document.createElement('li');
      li.className = 'lap-row' + (lap.overtime ? ' is-overtime' : '');
      const badge = document.createElement('span');
      badge.className = 'lap-index';
      badge.textContent = `#${idx + 1}`;

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'lap-name-input';
      nameInput.maxLength = 24;
      nameInput.value = lap.name;
      nameInput.setAttribute('aria-label', `第 ${idx + 1} 段名称`);
      nameInput.addEventListener('input', () => {
        state.laps[idx].name = nameInput.value.trim() || `第 ${idx + 1} 部分`;
        saveState();
      });

      const times = document.createElement('span');
      times.className = 'lap-times';
      times.innerHTML = `<strong>用时 ${formatShort(lap.splitMs)}</strong><small>累计 ${formatShort(lap.totalMs)}${lap.overtime ? ' · 超时内' : ''}</small>`;

      li.append(badge, nameInput, times);
      lapsList.appendChild(li);
    });
  }

  function recordLap() {
    if (state.phase !== 'running' && state.phase !== 'overtime') return;
    const elapsedMs = getElapsedMs();
    const prevTotal = state.laps.length ? state.laps[state.laps.length - 1].totalMs : 0;
    const splitMs = elapsedMs - prevTotal;
    if (splitMs < 600) return; // 防止连点
    state.laps.push({
      name: `第 ${state.laps.length + 1} 部分`,
      splitMs,
      totalMs: elapsedMs,
      overtime: elapsedMs > state.durationMin * 60000,
    });
    saveState();
    renderLaps();
  }

  // ---------- 交卷复盘单渲染 ----------
  function renderSummary() {
    if (state.phase !== 'finished') {
      summarySection.hidden = true;
      stage.hidden = false;
      return;
    }
    stage.hidden = true;
    summarySection.hidden = false;

    const totalMs = state.durationMin * 60000;
    const usedMs = state.accumulatedMs;
    const diffMs = usedMs - totalMs;
    const isOver = diffMs > 1000;
    const isEarly = diffMs < -1000;

    summaryStamp.textContent = isOver ? '超时交卷' : '按时交卷';
    summaryStamp.classList.toggle('is-over', isOver);

    const subj = state.subject ? `《${state.subject}》 · ` : '';
    summaryMeta.textContent = `${subj}${formatDateHM(state.startedWall)} 开考 — ${formatHM(state.endedWall)} 交卷`;

    const diffLabel = isOver ? '超时用时' : isEarly ? '提前完成' : '准点完成';
    const diffValue = isOver ? `+${formatChinese(diffMs)}` : isEarly ? formatChinese(-diffMs) : '0 秒';

    summaryMetrics.innerHTML = `
      <div class="metric-box">
        <span class="metric-label">规定时长</span>
        <strong class="metric-value">${state.durationMin} 分钟</strong>
      </div>
      <div class="metric-box">
        <span class="metric-label">实际总耗时</span>
        <strong class="metric-value">${formatChinese(usedMs)}</strong>
      </div>
      <div class="metric-box ${isOver ? 'is-over' : 'is-good'}">
        <span class="metric-label">${diffLabel}</span>
        <strong class="metric-value">${diffValue}</strong>
      </div>`;

    if (state.laps.length > 0 && usedMs > 0) {
      breakdownWrap.hidden = false;
      breakdownBar.innerHTML = '';
      breakdownList.innerHTML = '';
      state.laps.forEach((lap, i) => {
        const pct = Math.max(1, Math.round((lap.splitMs / usedMs) * 100));
        const color = BAR_COLORS[i % BAR_COLORS.length];
        const seg = document.createElement('span');
        seg.style.flexGrow = String(Math.max(1, lap.splitMs));
        seg.style.background = color;
        seg.title = `${lap.name}：${formatChinese(lap.splitMs)}（${pct}%）`;
        breakdownBar.appendChild(seg);

        const item = document.createElement('li');
        const dot = document.createElement('span');
        dot.className = 'bd-dot';
        dot.style.background = color;

        const nameWrap = document.createElement('span');
        nameWrap.className = 'bd-name';
        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'bd-name-input';
        nameInput.maxLength = 24;
        nameInput.value = lap.name;
        nameInput.setAttribute('aria-label', `修改第 ${i + 1} 段名称`);
        nameInput.addEventListener('input', () => {
          const nextName = nameInput.value.trim() || `第 ${i + 1} 部分`;
          state.laps[i].name = nextName;
          seg.title = `${nextName}：${formatChinese(lap.splitMs)}（${pct}%）`;
          saveState();
        });
        nameWrap.appendChild(nameInput);
        if (lap.overtime) {
          const em = document.createElement('em');
          em.textContent = '超时段';
          nameWrap.appendChild(em);
        }

        const val = document.createElement('span');
        val.className = 'bd-val';
        val.innerHTML = `${formatChinese(lap.splitMs)} <small>(${pct}%)</small>`;

        item.append(dot, nameWrap, val);
        breakdownList.appendChild(item);
      });
    } else {
      breakdownWrap.hidden = true;
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  }

  function buildSummaryText() {
    const totalMs = state.durationMin * 60000;
    const usedMs = state.accumulatedMs;
    const diffMs = usedMs - totalMs;
    const diffStr = diffMs > 1000 ? `超时 ${formatChinese(diffMs)}` : diffMs < -1000 ? `提前 ${formatChinese(-diffMs)}` : '准点完成';
    const lines = [
      `【模考复盘】${state.subject || '模拟考试'}`,
      `时间：${formatDateHM(state.startedWall)} — ${formatHM(state.endedWall)}`,
      `规定时长：${state.durationMin} 分钟 ｜ 实际耗时：${formatChinese(usedMs)}（${diffStr}）`,
    ];
    if (state.laps.length && usedMs > 0) {
      lines.push('分段用时：');
      state.laps.forEach((lap, i) => {
        const pct = Math.round((lap.splitMs / usedMs) * 100);
        lines.push(`  ${i + 1}. ${lap.name}：${formatChinese(lap.splitMs)} (${pct}%)${lap.overtime ? ' [超时段]' : ''}`);
      });
    }
    return lines.join('\n');
  }

  // ---------- 复盘小票导出为 2× 高清 PNG（跟随当前白天 / 黄昏 / 夜晚配色） ----------
  const CARD_THEMES = {
    day: {
      paper: '#fbf7ec', card: '#fffdf8', border: 'rgba(29, 75, 107, 0.12)',
      ink: '#1d4b6b', muted: '#557587', sea: '#1f6fa8',
      washA: 'rgba(253, 240, 194, 0.65)', washB: 'rgba(196, 226, 243, 0.58)',
      box: 'rgba(214, 236, 247, 0.34)', goodBg: 'rgba(227, 240, 211, 0.62)', goodInk: '#346f26',
      overBg: 'rgba(252, 220, 214, 0.62)', overInk: '#b23b2a',
      panel: 'rgba(255, 255, 255, 0.72)', line: 'rgba(29, 75, 107, 0.1)',
      waveBack: 'rgba(207, 231, 243, 0.65)', waveFront: 'rgba(185, 220, 238, 0.72)',
    },
    dusk: {
      paper: '#fbeee3', card: '#fffaf4', border: 'rgba(196, 96, 62, 0.18)',
      ink: '#3a3a5c', muted: '#6e6278', sea: '#c4603e',
      washA: 'rgba(255, 196, 140, 0.52)', washB: 'rgba(214, 188, 238, 0.48)',
      box: 'rgba(252, 214, 190, 0.34)', goodBg: 'rgba(227, 240, 211, 0.56)', goodInk: '#346f26',
      overBg: 'rgba(252, 210, 200, 0.58)', overInk: '#b23b2a',
      panel: 'rgba(255, 252, 248, 0.75)', line: 'rgba(196, 96, 62, 0.14)',
      waveBack: 'rgba(243, 201, 180, 0.65)', waveFront: 'rgba(215, 189, 227, 0.7)',
    },
    night: {
      paper: '#111a33', card: '#1a2546', border: 'rgba(170, 190, 255, 0.16)',
      ink: '#e4e9f5', muted: '#a3b0cc', sea: '#8db8ef',
      washA: 'rgba(255, 220, 150, 0.1)', washB: 'rgba(100, 132, 240, 0.24)',
      box: 'rgba(140, 170, 255, 0.1)', goodBg: 'rgba(110, 185, 110, 0.16)', goodInk: '#a4e09e',
      overBg: 'rgba(255, 138, 120, 0.18)', overInk: '#ffa494',
      panel: 'rgba(15, 24, 48, 0.58)', line: 'rgba(200, 215, 255, 0.12)',
      waveBack: 'rgba(34, 50, 92, 0.8)', waveFront: 'rgba(44, 66, 119, 0.85)',
    },
  };

  function rr(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function fitText(ctx, text, maxW) {
    if (ctx.measureText(text).width <= maxW) return text;
    let s = text;
    while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
    return s + '…';
  }

  async function renderSummaryBlob() {
    try { await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 300))]); } catch {}
    const mode = CARD_THEMES[document.documentElement.dataset.time] ? document.documentElement.dataset.time : 'day';
    const pal = CARD_THEMES[mode];
    const SANS = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif';
    const TITLE = '"QiyuTitle", ' + SANS;

    const totalMs = state.durationMin * 60000;
    const usedMs = state.accumulatedMs;
    const diffMs = usedMs - totalMs;
    const isOver = diffMs > 1000;
    const isEarly = diffMs < -1000;
    const laps = state.laps.length && usedMs > 0 ? state.laps : [];

    const W = 820;
    const pad = 34;
    const cardW = W - pad * 2;
    const breakdownH = laps.length ? 86 + laps.length * 36 + 18 : 0;
    const H = 376 + (laps.length ? breakdownH + 22 : 0) + 56;
    const scale = 2;

    const canvas = document.createElement('canvas');
    canvas.width = W * scale;
    canvas.height = H * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    // 纸面底色 + 柔和海边水彩晕染
    ctx.fillStyle = pal.paper;
    ctx.fillRect(0, 0, W, H);
    const g1 = ctx.createRadialGradient(W * 0.88, H * 0.06, 0, W * 0.88, H * 0.06, W * 0.52);
    g1.addColorStop(0, pal.washA);
    g1.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);
    const g2 = ctx.createRadialGradient(W * 0.12, H * 0.94, 0, W * 0.12, H * 0.94, W * 0.56);
    g2.addColorStop(0, pal.washB);
    g2.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);

    // 主卡片
    const cardX = pad, cardY = pad, cardH = H - pad * 2 - 22;
    ctx.save();
    ctx.shadowColor = mode === 'night' ? 'rgba(2, 6, 18, 0.45)' : 'rgba(29, 75, 107, 0.12)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    rr(ctx, cardX, cardY, cardW, cardH, 20);
    ctx.fillStyle = pal.card;
    ctx.fill();
    ctx.restore();

    rr(ctx, cardX, cardY, cardW, cardH, 20);
    ctx.strokeStyle = pal.border;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 底部柔和海浪剪裁层
    ctx.save();
    rr(ctx, cardX, cardY, cardW, cardH, 20);
    ctx.clip();
    const waveY = cardY + cardH - 36;
    ctx.beginPath();
    ctx.moveTo(cardX, waveY + 10);
    ctx.bezierCurveTo(cardX + cardW * 0.25, waveY - 10, cardX + cardW * 0.55, waveY + 22, cardX + cardW, waveY + 4);
    ctx.lineTo(cardX + cardW, cardY + cardH);
    ctx.lineTo(cardX, cardY + cardH);
    ctx.closePath();
    ctx.fillStyle = pal.waveBack;
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cardX, waveY + 18);
    ctx.bezierCurveTo(cardX + cardW * 0.35, waveY + 30, cardX + cardW * 0.68, waveY, cardX + cardW, waveY + 18);
    ctx.lineTo(cardX + cardW, cardY + cardH);
    ctx.lineTo(cardX, cardY + cardH);
    ctx.closePath();
    ctx.fillStyle = pal.waveFront;
    ctx.fill();
    ctx.restore();

    // 印章徽章
    const cx = W / 2;
    const stampText = isOver ? '超时交卷' : '按时交卷';
    ctx.font = `600 13px ${SANS}`;
    const stampW = ctx.measureText(stampText).width + 30;
    rr(ctx, cx - stampW / 2, cardY + 34, stampW, 28, 14);
    ctx.fillStyle = isOver ? pal.overBg : pal.goodBg;
    ctx.fill();
    ctx.fillStyle = isOver ? pal.overInk : pal.goodInk;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(stampText, cx, cardY + 48.5);

    // 标题与副信息
    ctx.font = `400 32px ${TITLE}`;
    ctx.fillStyle = pal.ink;
    ctx.fillText('本场模考用时复盘', cx, cardY + 96);

    const subj = state.subject ? `《${state.subject}》 · ` : '';
    const meta = `${subj}${formatDateHM(state.startedWall)} 开考 — ${formatHM(state.endedWall)} 交卷`;
    ctx.font = `400 14.5px ${SANS}`;
    ctx.fillStyle = pal.muted;
    ctx.fillText(fitText(ctx, meta, cardW - 64), cx, cardY + 130);

    // 三块核心指标卡片
    const mGap = 14;
    const innerPad = 42;
    const innerW = cardW - innerPad * 2;
    const mW = (innerW - mGap * 2) / 3;
    const mY = cardY + 162;
    const mH = 84;
    const metrics = [
      { label: '规定时长', value: `${state.durationMin} 分钟`, bg: pal.box },
      { label: '实际总耗时', value: formatChinese(usedMs), bg: pal.box },
      {
        label: isOver ? '超时用时' : isEarly ? '提前完成' : '准点完成',
        value: isOver ? `+${formatChinese(diffMs)}` : isEarly ? formatChinese(-diffMs) : '0 秒',
        bg: isOver ? pal.overBg : pal.goodBg,
      },
    ];
    metrics.forEach((m, i) => {
      const mx = cardX + innerPad + i * (mW + mGap);
      rr(ctx, mx, mY, mW, mH, 14);
      ctx.fillStyle = m.bg;
      ctx.fill();
      ctx.strokeStyle = pal.line;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.font = `400 13px ${SANS}`;
      ctx.fillStyle = pal.muted;
      ctx.fillText(m.label, mx + mW / 2, mY + 28);
      ctx.font = `700 19px ${SANS}`;
      ctx.fillStyle = pal.ink;
      ctx.fillText(fitText(ctx, m.value, mW - 20), mx + mW / 2, mY + 56);
    });

    // 分段用时分配面板
    if (laps.length) {
      const bX = cardX + innerPad;
      const bY = mY + mH + 22;
      rr(ctx, bX, bY, innerW, breakdownH, 16);
      ctx.fillStyle = pal.panel;
      ctx.fill();
      ctx.strokeStyle = pal.line;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'left';
      ctx.font = `400 19px ${TITLE}`;
      ctx.fillStyle = pal.ink;
      ctx.fillText('各部分用时分配', bX + 22, bY + 30);

      // 多彩占比进度条
      const barX = bX + 22, barY = bY + 50, barW = innerW - 44, barH = 11;
      ctx.save();
      rr(ctx, barX, barY, barW, barH, 6);
      ctx.clip();
      let curX = barX;
      laps.forEach((lap, i) => {
        const segW = Math.max(4, (lap.splitMs / usedMs) * barW);
        ctx.fillStyle = BAR_COLORS[i % BAR_COLORS.length];
        ctx.fillRect(curX, barY, i === laps.length - 1 ? barX + barW - curX : segW - 2, barH);
        curX += segW;
      });
      ctx.restore();

      // 明细行
      laps.forEach((lap, i) => {
        const ry = bY + 86 + i * 36;
        const color = BAR_COLORS[i % BAR_COLORS.length];
        const pct = Math.max(1, Math.round((lap.splitMs / usedMs) * 100));

        ctx.beginPath();
        ctx.arc(barX + 6, ry, 5, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();

        const valStr = `${formatChinese(lap.splitMs)}  (${pct}%)`;
        ctx.textAlign = 'right';
        ctx.font = `600 14.5px ${SANS}`;
        const valW = ctx.measureText(valStr).width;
        ctx.fillStyle = pal.ink;
        ctx.fillText(valStr, barX + barW, ry);

        const labelText = lap.name + (lap.overtime ? '  [超时段]' : '');
        ctx.textAlign = 'left';
        ctx.font = `400 14.5px ${SANS}`;
        ctx.fillStyle = lap.overtime ? pal.overInk : pal.ink;
        ctx.fillText(fitText(ctx, labelText, barW - valW - 34), barX + 22, ry);
      });
    }

    // 底部落款
    ctx.textAlign = 'center';
    ctx.font = `400 12.5px ${SANS}`;
    ctx.fillStyle = pal.muted;
    ctx.fillText(document.documentElement.dataset.time === 'b612' ? 'QIYU的星空小世界 · qiyu.dev' : 'QIYU的海边小世界 · qiyu.dev', cx, H - 20);

    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('生成图片失败'))), 'image/png');
    });
  }

  function summaryFilename() {
    const d = new Date(state.endedWall || Date.now());
    const dateTag = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
    const cleanSubj = state.subject.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);
    return `模考复盘-${cleanSubj ? `${cleanSubj}-` : ''}${dateTag}.png`;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function flashBtn(btn, msg, originLabel) {
    btn.textContent = msg;
    setTimeout(() => { btn.textContent = originLabel; }, 1900);
  }

  // ---------- 主界面同步与逐秒刷新 ----------
  function syncSetupInputs() {
    subjectInput.value = state.subject;
    customMinInput.value = String(state.durationMin);
    warnSelect.value = String(state.warnMin);
    for (const btn of presetBtns) {
      btn.classList.toggle('is-active', Number(btn.dataset.min) === state.durationMin);
    }
    totalLabelEl.textContent = `规定时长 ${state.durationMin} 分钟`;
  }

  function renderTick(now = Date.now()) {
    updateWallClock(now);
    if (state.phase === 'finished') return;

    const totalMs = state.durationMin * 60000;
    const elapsedMs = getElapsedMs(now);
    const remainMs = totalMs - elapsedMs;
    const warnMs = state.warnMin * 60000;

    // 检查预警铃与到点铃
    if (state.phase === 'running') {
      if (state.warnMin > 0 && totalMs > warnMs && remainMs <= warnMs && remainMs > 0 && !state.warnFired) {
        state.warnFired = true;
        saveState();
        playBell('warn');
      }
      if (remainMs <= 0) {
        state.phase = 'overtime';
        if (!state.endFired) {
          state.endFired = true;
          playBell('end');
        }
        saveState();
        syncControls();
      }
    }

    // 预警提示横幅
    if (state.phase === 'overtime') {
      alertEl.hidden = false;
      alertEl.dataset.tone = 'overtime';
      alertEl.textContent = '考试规定时间已到，现已自动转为超时补时计数；答完后点击「交卷结算」即可。';
    } else if (state.warnFired && remainMs > 0 && state.phase !== 'idle') {
      alertEl.hidden = false;
      alertEl.dataset.tone = 'warn';
      alertEl.textContent = `距离交卷不足 ${state.warnMin} 分钟，请注意把握节奏、检查答题卡。`;
    } else {
      alertEl.hidden = true;
    }

    // 数字与进度条
    const isWarnZone = state.phase === 'running' && state.warnMin > 0 && totalMs > warnMs && remainMs <= warnMs;
    stage.dataset.tone = state.phase === 'overtime' ? 'overtime' : isWarnZone ? 'warn' : state.phase;

    if (state.phase === 'overtime' || remainMs < 0) {
      const overSec = Math.abs(remainMs) / 1000;
      digitsEl.textContent = `+${formatClock(overSec)}`;
      progressBar.style.transform = 'scaleX(1)';
      if (state.phase === 'overtime') document.title = `[+${formatShort(Math.abs(remainMs))}] 超时作答 · QIYU`;
      else if (state.phase === 'paused') document.title = `[已暂停] 模拟考试 · QIYU`;
    } else {
      const remSec = remainMs / 1000;
      digitsEl.textContent = formatClock(remSec);
      const ratio = totalMs > 0 ? Math.min(1, Math.max(0, elapsedMs / totalMs)) : 0;
      progressBar.style.transform = `scaleX(${ratio.toFixed(4)})`;
      if (state.phase === 'running') document.title = `[${formatShort(remainMs)}] 模考中 · QIYU`;
      else if (state.phase === 'paused') document.title = `[已暂停] 模拟考试 · QIYU`;
      else document.title = BASE_TITLE;
    }

    elapsedEl.textContent = `已用时 ${formatShort(elapsedMs)}`;
  }

  function syncControls() {
    const p = state.phase;
    const statusMap = {
      idle: '考前准备',
      running: '考试进行中',
      paused: '已暂停',
      overtime: '已到点 · 超时续答',
      finished: '已交卷',
    };
    statusEl.dataset.phase = p;
    statusEl.textContent = statusMap[p] || '考前准备';

    const subj = state.subject.trim();
    subjectLiveEl.textContent = subj;
    subjectLiveEl.hidden = !subj || p === 'idle';

    setupEl.hidden = p !== 'idle';

    if (p === 'idle') {
      startPauseBtn.textContent = '开始考试';
      startPauseBtn.hidden = false;
      lapBtn.hidden = true;
      finishBtn.hidden = true;
      resetBtn.hidden = true;
    } else if (p === 'running' || p === 'overtime') {
      startPauseBtn.textContent = '暂停';
      startPauseBtn.hidden = false;
      lapBtn.hidden = false;
      finishBtn.hidden = false;
      resetBtn.hidden = true;
    } else if (p === 'paused') {
      startPauseBtn.textContent = '继续考试';
      startPauseBtn.hidden = false;
      lapBtn.hidden = true;
      finishBtn.hidden = false;
      resetBtn.hidden = false;
    }

    renderSummary();
    renderLaps();
    renderTick();
    updateWakeLock();
    scheduleBells();
    scheduleTick();
  }

  // 空闲/暂停/交卷时不需要每秒刷 4 次：只对齐到下一分钟刷挂钟；开考后再切回 250ms 刷新
  let fastTimer = 0, clockTimer = 0;
  function scheduleTick() {
    clearInterval(fastTimer); fastTimer = 0;
    clearTimeout(clockTimer); clockTimer = 0;
    if (state.phase === 'running' || state.phase === 'overtime') {
      fastTimer = setInterval(() => renderTick(), 250);
    } else {
      const now = new Date();
      const wait = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 60;
      clockTimer = setTimeout(() => { updateWallClock(); scheduleTick(); }, Math.max(200, wait));
    }
  }

  // 切到别的标签页久了，浏览器会把 setInterval 降到约一分钟一次，铃声可能晚响；
  // 所以给预警铃和到点铃各定一个准点的单次计时器，到时间直接检查一次。
  let bellTimers = [];
  function scheduleBells() {
    bellTimers.forEach(clearTimeout);
    bellTimers = [];
    if (state.phase !== 'running') return;
    const remainMs = state.durationMin * 60000 - getElapsedMs();
    const warnMs = state.warnMin * 60000;
    const delays = [remainMs];
    if (state.warnMin > 0 && !state.warnFired && remainMs > warnMs) delays.push(remainMs - warnMs);
    for (const ms of delays) if (ms > 0) bellTimers.push(setTimeout(() => renderTick(), ms + 20));
  }

  // ---------- 状态切换动作 ----------
  function setDuration(min) {
    if (state.phase !== 'idle') return;
    state.durationMin = Math.min(600, Math.max(1, Math.round(Number(min) || 120)));
    syncSetupInputs();
    saveState();
    renderTick();
  }

  function startOrPause() {
    const now = Date.now();
    if (state.phase === 'idle') {
      ensureAudio();
      state.subject = subjectInput.value.trim();
      state.durationMin = Math.min(600, Math.max(1, Math.round(Number(customMinInput.value) || state.durationMin)));
      state.warnMin = Number(warnSelect.value) || 0;
      state.startedWall = now;
      state.endedWall = 0;
      state.accumulatedMs = 0;
      state.runStartedAt = now;
      state.warnFired = false;
      state.endFired = false;
      state.laps = [];
      state.phase = 'running';
      playBell('start');
    } else if (state.phase === 'running' || state.phase === 'overtime') {
      state.accumulatedMs = getElapsedMs(now);
      state.runStartedAt = 0;
      state.phase = 'paused';
    } else if (state.phase === 'paused') {
      ensureAudio();
      state.runStartedAt = now;
      state.phase = state.accumulatedMs >= state.durationMin * 60000 ? 'overtime' : 'running';
    }
    saveState();
    syncSetupInputs();
    syncControls();
  }

  function finishExam() {
    if (state.phase === 'idle' || state.phase === 'finished') return;
    const now = Date.now();
    const usedMs = getElapsedMs(now);
    state.accumulatedMs = usedMs;
    state.runStartedAt = 0;
    state.endedWall = now;

    // 如果之前打过分段点，交卷时自动把最后收尾这一段也补齐，方便看完整的 100% 占比
    if (state.laps.length > 0) {
      const prevTotal = state.laps[state.laps.length - 1].totalMs;
      if (usedMs - prevTotal >= 1000) {
        state.laps.push({
          name: `第 ${state.laps.length + 1} 部分（收尾）`,
          splitMs: usedMs - prevTotal,
          totalMs: usedMs,
          overtime: usedMs > state.durationMin * 60000,
        });
      }
    }

    state.phase = 'finished';
    document.title = BASE_TITLE;
    if (isFullscreen()) toggleFullscreen();
    saveState();
    syncControls();
  }

  function resetExam() {
    state.phase = 'idle';
    state.startedWall = 0;
    state.endedWall = 0;
    state.accumulatedMs = 0;
    state.runStartedAt = 0;
    state.warnFired = false;
    state.endFired = false;
    state.laps = [];
    document.title = BASE_TITLE;
    saveState();
    syncSetupInputs();
    syncControls();
  }

  // ---------- 事件绑定 ----------
  presetBtns.forEach((btn) => btn.addEventListener('click', () => setDuration(btn.dataset.min)));
  stepBtns.forEach((btn) => btn.addEventListener('click', () => setDuration(state.durationMin + Number(btn.dataset.step))));
  customMinInput.addEventListener('change', () => setDuration(customMinInput.value));
  customMinInput.addEventListener('input', () => {
    const v = Number(customMinInput.value);
    if (v >= 1 && v <= 600) {
      state.durationMin = Math.round(v);
      presetBtns.forEach((b) => b.classList.toggle('is-active', Number(b.dataset.min) === state.durationMin));
      totalLabelEl.textContent = `规定时长 ${state.durationMin} 分钟`;
      renderTick();
    }
  });
  subjectInput.addEventListener('input', () => { state.subject = subjectInput.value.trim(); saveState(); });
  warnSelect.addEventListener('change', () => { state.warnMin = Number(warnSelect.value) || 0; saveState(); });

  startPauseBtn.addEventListener('click', startOrPause);
  lapBtn.addEventListener('click', recordLap);
  finishBtn.addEventListener('click', finishExam);
  resetBtn.addEventListener('click', resetExam);
  newExamBtn.addEventListener('click', resetExam);

  copySummaryBtn.addEventListener('click', () => {
    const text = buildSummaryText();
    const done = (ok) => flashBtn(copySummaryBtn, ok ? '已复制文字' : '复制失败', '复制文字');
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
    else done(false);
  });

  if (copyImgBtn) {
    copyImgBtn.addEventListener('click', async () => {
      const origin = '复制图片';
      copyImgBtn.textContent = '生成中…';
      try {
        if (navigator.clipboard && typeof navigator.clipboard.write === 'function' && typeof window.ClipboardItem === 'function') {
          // 直接把 Promise<Blob> 传给 ClipboardItem，兼顾 Chrome / Edge 与 Safari 的用户手势策略
          await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': renderSummaryBlob() })]);
          flashBtn(copyImgBtn, '已复制图片', origin);
          return;
        }
        // 不支持写入图片到剪贴板的浏览器，自动降级为下载 PNG
        const blob = await renderSummaryBlob();
        downloadBlob(blob, summaryFilename());
        flashBtn(copyImgBtn, '已为你保存图片', origin);
      } catch {
        try {
          const blob = await renderSummaryBlob();
          downloadBlob(blob, summaryFilename());
          flashBtn(copyImgBtn, '已为你保存图片', origin);
        } catch {
          flashBtn(copyImgBtn, '导出失败', origin);
        }
      }
    });
  }

  if (saveImgBtn) {
    saveImgBtn.addEventListener('click', async () => {
      const origin = '保存图片';
      saveImgBtn.textContent = '生成中…';
      try {
        const blob = await renderSummaryBlob();
        const filename = summaryFilename();
        if (typeof window.showSaveFilePicker === 'function') {
          try {
            const handle = await window.showSaveFilePicker({
              suggestedName: filename,
              types: [{ description: 'PNG 图片', accept: { 'image/png': ['.png'] } }],
            });
            const writable = await handle.createWritable();
            await writable.write(blob);
            await writable.close();
            flashBtn(saveImgBtn, '已保存图片', origin);
            return;
          } catch (err) {
            if (err && err.name === 'AbortError') {
              saveImgBtn.textContent = origin;
              return;
            }
          }
        }
        // 手机上用系统分享面板：iPhone 可以直接「存储图像」进相册，比下载到「文件」好找
        if (matchMedia('(pointer: coarse)').matches && typeof navigator.canShare === 'function') {
          const file = new File([blob], filename, { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            try {
              await navigator.share({ files: [file] });
              flashBtn(saveImgBtn, '已打开分享', origin);
              return;
            } catch (err) {
              if (err && err.name === 'AbortError') {
                saveImgBtn.textContent = origin;
                return;
              }
              // 其他失败（比如浏览器认为点击已过期）就退回普通下载
            }
          }
        }
        downloadBlob(blob, filename);
        flashBtn(saveImgBtn, '已开始下载', origin);
      } catch {
        flashBtn(saveImgBtn, '保存失败', origin);
      }
    });
  }

  bellToggle.addEventListener('click', () => {
    bellOn = !bellOn;
    try { localStorage.setItem(BELL_KEY, bellOn ? '1' : '0'); } catch {}
    syncBellUi();
    if (bellOn) playBell('test', true);
  });
  bellTest.addEventListener('click', () => playBell('test', true));
  fsBtn.addEventListener('click', toggleFullscreen);

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') {
      if (e.key === 'Escape' && pseudoFs) { pseudoFs = false; syncFullscreenUi(); }
      return;
    }
    if (e.key === ' ' && state.phase !== 'finished') {
      e.preventDefault();
      startOrPause();
    } else if ((e.key === 'l' || e.key === 'L') && (state.phase === 'running' || state.phase === 'overtime')) {
      e.preventDefault();
      recordLap();
    } else if ((e.key === 'f' || e.key === 'F') && state.phase !== 'finished') {
      e.preventDefault();
      toggleFullscreen();
    } else if (e.key === 'Escape' && pseudoFs) {
      pseudoFs = false;
      syncFullscreenUi();
    }
  });

  document.addEventListener('visibilitychange', () => {
    renderTick();
    scheduleTick();
    if (!document.hidden) updateWakeLock();
  });

  // 考试进行中防误关标签页或误点导航离开
  window.addEventListener('beforeunload', (e) => {
    if (state.phase === 'running' || state.phase === 'overtime') {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  // 初始化
  loadState();
  syncBellUi();
  syncSetupInputs();
  syncControls();
})();
