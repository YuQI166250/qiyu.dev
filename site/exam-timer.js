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

  // ---------- 本地持久化 ----------
  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
  }
  function loadState() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return;
      state = {
        ...state,
        ...raw,
        durationMin: Math.min(600, Math.max(1, Number(raw.durationMin) || 120)),
        warnMin: [0, 5, 10, 15].includes(Number(raw.warnMin)) ? Number(raw.warnMin) : 15,
        subject: String(raw.subject || '').slice(0, 40),
        laps: Array.isArray(raw.laps) ? raw.laps : [],
      };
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
        item.innerHTML = `
          <span class="bd-dot" style="background:${color}"></span>
          <span class="bd-name">${escapeHtml(lap.name)}${lap.overtime ? ' <em>超时段</em>' : ''}</span>
          <span class="bd-val">${formatChinese(lap.splitMs)} <small>(${pct}%)</small></span>`;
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
    const done = (ok) => {
      copySummaryBtn.textContent = ok ? '已复制复盘记录' : '复制失败';
      setTimeout(() => { copySummaryBtn.textContent = '复制复盘记录'; }, 1800);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
    else done(false);
  });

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
    if (!document.hidden) updateWakeLock();
  });

  // 初始化
  loadState();
  syncBellUi();
  syncSetupInputs();
  syncControls();
  setInterval(() => renderTick(), 250);
})();
