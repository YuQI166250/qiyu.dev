// 无人岛里的「访客簿」：把解密后的访问记录画成图表。由 island.js 在点开时才加载。
// 页面路径、来源这些文字来自访客的浏览器，一律用 textContent 显示，不当 HTML 用。
window.VisitorBook = (host, data) => {
  'use strict';
  const root = document.createElement('section');
  root.className = 'vb';
  root.setAttribute('aria-label', '小世界访客簿');
  root.innerHTML = `<header class="vb-head">
  <img src="/assets/hero/hero-b612-desktop.webp" srcset="/assets/hero/hero-b612-desktop-1200.webp 1200w, /assets/hero/hero-b612-desktop.webp 1774w, /assets/hero/hero-b612-desktop-2x.webp 2816w" sizes="(min-width: 1180px) 1160px, 100vw" alt="">
  <canvas data-vb="stars" aria-hidden="true"></canvas>
  <div class="head"><h1>小世界访客簿</h1><p class="sync" data-vb="sync" aria-live="polite"></p></div>
</header>
<div class="vb-body">
  <div class="bar">
    <div class="vb-seg" data-vb="range" role="group" aria-label="时间范围">
      <button data-d="1">24 小时</button><button data-d="7">7 天</button><button data-d="30">30 天</button><button data-d="0">全部</button>
    </div>
    <span class="sample" data-vb="sample" hidden>示例数据，不是真实访问</span>
  </div>
  <div class="grid">
    <section class="card kpi"><div class="k">访问次数</div><div class="v" data-vb="k-visits"></div><div class="d" data-vb="d-visits"></div></section>
    <section class="card kpi"><div class="k">浏览页数</div><div class="v" data-vb="k-views"></div><div class="d" data-vb="d-views"></div></section>
    <section class="card kpi"><div class="k">今天来访</div><div class="v" data-vb="k-today"></div><div class="d" data-vb="d-today"></div></section>
    <section class="card kpi"><div class="k">每次平均看几页</div><div class="v" data-vb="k-depth"></div><div class="d" data-vb="d-depth"></div></section>
    <section class="card"><div class="top"><h2>来访走势</h2>
      <div class="vb-seg" data-vb="metric" role="group" aria-label="看哪个数字"><button data-m="visits">访问次数</button><button data-m="views">浏览页数</button></div></div>
      <div data-vb="trend"></div></section>
    <section class="card wide"><div class="top"><h2>大家什么时候来</h2><span class="hint">北京时间，越亮来得越多</span></div><div class="heat" data-vb="heat"></div></section>
    <section class="card third"><div class="top"><h2>从哪里来</h2><span class="hint">国家和地区</span></div><div data-vb="country"></div></section>
    <section class="card half"><div class="top"><h2>最受欢迎的页面</h2><span class="hint">浏览页数</span></div><div data-vb="pages"></div></section>
    <section class="card half"><div class="top"><h2>最近来访</h2><span class="hint">精确到分钟</span></div><ul class="log" data-vb="log"></ul></section>
    <section class="card third"><div class="top"><h2>用什么设备</h2></div><div data-vb="device"></div></section>
    <section class="card third"><div class="top"><h2>用什么浏览器</h2></div><div data-vb="browser"></div></section>
    <section class="card third"><div class="top"><h2>从哪个网站点进来</h2></div><div data-vb="referer"></div></section>
  </div>
  <label class="vb-skip"><input type="checkbox" data-vb="skip"> 不统计我这台设备的访问</label>
</div>`;
  host.replaceChildren(root);

  const T = 0, COUNTRY = 1, PATH = 2, DEVICE = 3, BROWSER = 4, REF = 5, VIEWS = 6, VISITS = 7;
  const HOUR = 3600e3, DAY = 24 * HOUR, BJ = 8 * HOUR; // 一律按北京时间
  const $ = (id) => root.querySelector(`[data-vb="${id}"]`);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const fmt = (n) => Math.round(n).toLocaleString('zh-CN');
  const sum = (rows, col) => rows.reduce((n, r) => n + r[col], 0);
  const bj = (t) => new Date(t + BJ); // 之后用 getUTC* 取北京时间
  const two = (n) => String(n).padStart(2, '0');
  const dayStart = (t) => Math.floor((t + BJ) / DAY) * DAY - BJ;
  const md = (t) => `${bj(t).getUTCMonth() + 1}月${bj(t).getUTCDate()}日`;
  const hm = (t) => `${two(bj(t).getUTCHours())}:${two(bj(t).getUTCMinutes())}`;

  const PAGES = {
    '/': '首页', '/b612/': '星空小世界', '/about/': '关于', '/archives/': '归档', '/categories/': '分类', '/tags/': '标签',
    '/tools/': '小工具', '/tools/exam-timer/': '模拟考试倒计时', '/tools/focus-timer/': '番茄专注钟',
    '/tools/word-count/': '字数统计', '/tools/date-calc/': '倒数日', '/tools/password/': '密码生成器', '/tools/json/': 'JSON 格式化',
    '/tools/picker/': '随机抽签', '/posts/hello-seaside/': '你好，海边',
  };
  const regions = new Intl.DisplayNames(['zh-CN'], { type: 'region' });
  const country = (c) => {
    if (!c || c === 'XX') return '未知';
    if (c === 'T1') return 'Tor 网络';
    try { return /^[A-Z]{2}$/.test(c) ? regions.of(c) : c; } catch { return c; }
  };
  const page = (p) => PAGES[p] || PAGES[`${p}/`] || (() => { try { return decodeURIComponent(p); } catch { return p; } })();
  const device = (d) => ({ desktop: '电脑', mobile: '手机', tablet: '平板' })[d.toLowerCase()] || d || '未知';
  const browser = (b) => ({ MobileSafari: '手机 Safari', ChromeMobile: '手机 Chrome', ChromeMobileWebview: '手机 App 内打开' })[b] || b || '未知';
  const referer = (h) => (!h ? '直接打开' : h === 'qiyu.dev' ? '站内跳转' : h);

  const SKIP = 'qiyu-skip-count'; // blog.js 读它，决定要不要统计这台设备
  const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* 不能存也没关系 */ } };
  const state = { days: 7, metric: 'visits', data };
  const col = () => (state.metric === 'visits' ? VISITS : VIEWS);

  // ---------- 鼠标提示 ----------
  const tip = el('div', 'vb-tip');
  document.body.append(tip);
  const showTip = (e, text) => {
    tip.textContent = text; tip.style.opacity = 1;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.transform = `translate(${Math.min(innerWidth - w - 8, Math.max(8, e.clientX - w / 2))}px, ${e.clientY - h - 14 < 4 ? e.clientY + 20 : e.clientY - h - 14}px)`;
  };
  const hideTip = () => { tip.style.opacity = 0; };

  // ---------- 排行条 ----------
  function bars(id, rows, col, name, metric, color, max = 6) {
    const box = $(id), m = new Map();
    for (const r of rows) { const k = name(r[col]); m.set(k, (m.get(k) || 0) + r[metric]); }
    let list = [...m].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    const total = list.reduce((n, x) => n + x[1], 0);
    if (!total) { box.replaceChildren(el('div', 'empty', '这段时间还没有人来')); return; }
    if (list.length > max) list = [...list.slice(0, max - 1), ['其他', list.slice(max - 1).reduce((n, x) => n + x[1], 0)]];
    const top = Math.max(...list.map((x) => x[1]));
    box.replaceChildren(...list.map(([k, n]) => {
      const row = el('div', 'row'), label = el('span', '', k), value = el('b', '', fmt(n)), track = el('div', 'track'), fill = el('i');
      label.title = k;
      value.append(el('small', '', `${Math.round(n / total * 100)}%`));
      fill.style.width = `${n / top * 100}%`; fill.style.setProperty('--c', color);
      track.append(fill); row.append(label, value, track);
      return row;
    }));
  }

  // ---------- 走势图 ----------
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (text !== undefined) e.textContent = text; return e; };
  function trend(rows, from, now) {
    const box = $('trend'), W = Math.max(300, box.clientWidth), H = W < 600 ? 210 : 270, L = 34, R = 10, TOP = 14, B = 28;
    const hourly = state.days === 1, step = hourly ? HOUR : DAY;
    const first = hourly ? Math.floor(now / HOUR) * HOUR - 23 * HOUR : dayStart(from);
    const n = Math.max(2, Math.floor((now - first) / step) + 1), start = now < first + step ? first - step : first;
    const v = new Array(n).fill(0);
    for (const r of rows) { const i = Math.floor((r[T] - start) / step); if (i >= 0 && i < n) v[i] += r[col()]; }
    const peak = Math.max(4, ...v), unit = 10 ** Math.floor(Math.log10(peak / 5)), gap = [1, 2, 5, 10].map((k) => Math.max(1, k * unit)).find((k) => k * 5 >= peak);
    const ticks = Math.ceil(peak / gap), maxY = gap * ticks, x = (i) => L + (W - L - R) * i / (n - 1), y = (k) => TOP + (H - TOP - B) * (1 - k / maxY);
    const label = (i) => { const t = start + i * step; return hourly ? `${hm(t)}` : md(t); };
    const name = state.metric === 'visits' ? '次访问' : '次浏览';
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, height: H, role: 'img', 'aria-label': `来访走势：${v.map((k, i) => `${label(i)} ${k}`).join('，')}` });
    const defs = svg('defs', {}), g = svg('linearGradient', { id: 'vb-glow', x1: 0, y1: 0, x2: 0, y2: 1 });
    g.append(svg('stop', { offset: 0, 'stop-color': '#efc56a', 'stop-opacity': .42 }), svg('stop', { offset: 1, 'stop-color': '#efc56a', 'stop-opacity': 0 }));
    defs.append(g); s.append(defs);
    for (let k = 0; k <= ticks; k++) s.append(svg('line', { x1: L, x2: W - R, y1: y(k * gap), y2: y(k * gap), stroke: 'rgb(255 255 255 / .09)' }), svg('text', { x: L - 8, y: y(k * gap) + 4, 'text-anchor': 'end' }, fmt(k * gap)));
    const every = Math.ceil(n / Math.max(2, Math.floor((W - L) / 76)));
    for (let i = n - 1; i >= 0; i -= every) s.append(svg('text', { x: x(i), y: H - 6, 'text-anchor': i === n - 1 ? 'end' : x(i) < L + 24 ? 'start' : 'middle' }, label(i)));
    // 单调曲线：平滑，但不会拐到 0 以下
    const dx = x(1) - x(0), d = v.slice(1).map((k, i) => (y(k) - y(v[i])) / dx);
    const m = v.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i])));
    let line = `M${x(0)},${y(v[0])}`;
    for (let i = 1; i < n; i++) line += `C${x(i - 1) + dx / 3},${y(v[i - 1]) + m[i - 1] * dx / 3} ${x(i) - dx / 3},${y(v[i]) - m[i] * dx / 3} ${x(i)},${y(v[i])}`;
    s.append(svg('path', { d: `${line}L${x(n - 1)},${y(0)}L${x(0)},${y(0)}Z`, fill: 'url(#vb-glow)' }),
      svg('path', { d: line, fill: 'none', stroke: '#efc56a', 'stroke-width': 7, opacity: .16, 'stroke-linejoin': 'round' }),
      svg('path', { d: line, fill: 'none', stroke: '#ffd98a', 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    const rule = svg('line', { y1: TOP, y2: y(0), stroke: 'rgb(255 231 173 / .5)', opacity: 0 }), dot = svg('circle', { r: 5, fill: '#ffe7ad', stroke: '#141b3c', 'stroke-width': 2, cx: x(n - 1), cy: y(v[n - 1]) });
    s.append(rule, dot);
    s.addEventListener('pointermove', (e) => {
      const b = s.getBoundingClientRect(), i = Math.min(n - 1, Math.max(0, Math.round((e.clientX - b.left - L) / dx)));
      rule.setAttribute('x1', x(i)); rule.setAttribute('x2', x(i)); rule.setAttribute('opacity', 1);
      dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(v[i]));
      showTip({ clientX: b.left + x(i), clientY: b.top + y(v[i]) }, `${label(i)}${hourly ? ` – ${hm(start + (i + 1) * step)}` : ''}\n${fmt(v[i])} ${name}`);
    });
    s.addEventListener('pointerleave', () => { rule.setAttribute('opacity', 0); dot.setAttribute('cx', x(n - 1)); dot.setAttribute('cy', y(v[n - 1])); hideTip(); });
    box.replaceChildren(s);
  }

  // ---------- 星期 × 小时 ----------
  function heat(rows) {
    const names = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'], grid = names.map(() => new Array(24).fill(0));
    for (const r of rows) { const d = bj(r[T]); grid[(d.getUTCDay() + 6) % 7][d.getUTCHours()] += r[VISITS]; }
    const peak = Math.max(1, ...grid.flat()), out = [];
    grid.forEach((line, w) => {
      out.push(el('span', '', names[w]));
      line.forEach((k, h) => {
        const c = el('i');
        if (k) { const f = Math.sqrt(k / peak); c.style.background = `rgb(${Math.round(92 + 163 * f)} ${Math.round(96 + 128 * f)} ${Math.round(178 - 40 * f)} / ${(.35 + .65 * f).toFixed(2)})`; if (f > .8) c.style.boxShadow = '0 0 10px rgb(255 217 138 / .5)'; }
        c.addEventListener('pointermove', (e) => showTip(e, `${names[w]} ${two(h)}:00 – ${two((h + 1) % 24)}:00\n${fmt(k)} 次访问`));
        c.addEventListener('pointerleave', hideTip);
        out.push(c);
      });
    });
    out.push(el('span'));
    for (let h = 0; h < 24; h++) out.push(el('span', 'h', h % 6 ? '' : `${h} 点`));
    $('heat').replaceChildren(...out);
  }

  // ---------- 最近来访 ----------
  function log(rows, now) {
    const today = dayStart(now), day = (t) => (t >= today ? '今天' : t >= today - DAY ? '昨天' : md(t));
    const list = rows.slice(-60).reverse();
    if (!list.length) { $('log').replaceChildren(el('li', 'empty', '这段时间还没有人来')); return; }
    $('log').replaceChildren(...list.map((r) => {
      const li = el('li');
      li.append(el('time', '', `${day(r[T])} ${hm(r[T])}`), el('span', '', page(r[PATH]) + (r[VIEWS] > 1 ? ` ×${r[VIEWS]}` : '')),
        el('em', '', [country(r[COUNTRY]), browser(r[BROWSER]).startsWith('手机') ? '' : device(r[DEVICE]), browser(r[BROWSER]), r[REF] && r[REF] !== 'qiyu.dev' ? `来自 ${r[REF]}` : ''].filter(Boolean).join(' · ')));
      return li;
    }));
  }

  function render() {
    const { data } = state;
    const all = data.rows, now = Date.now(), span = state.days * DAY;
    // 24 小时按整点往回数，7 天、30 天按北京时间的整天算，和走势图对得上
    const from = state.days === 1 ? Math.floor(now / HOUR) * HOUR - 23 * HOUR : state.days ? dayStart(now) - span + DAY : (all[0]?.[T] ?? now - 7 * DAY);
    const rows = all.filter((r) => r[T] >= from), before = state.days ? all.filter((r) => r[T] >= from - span && r[T] < now - span) : [];
    const visits = sum(rows, VISITS), views = sum(rows, VIEWS);
    const compare = (id, a, b) => {
      const box = $(id);
      // 记录还不够长、没有上一段可比时不显示涨跌
      if (!state.days || !all.length || all[0][T] > from - span || !b) { box.replaceChildren(state.days ? `最近 ${state.days === 1 ? '24 小时' : `${state.days} 天`}` : '从开始统计到现在'); return; }
      const p = Math.round((a - b) / b * 100);
      box.replaceChildren(`比前 ${state.days === 1 ? '24 小时' : `${state.days} 天`} `, el('span', p >= 0 ? 'up' : 'down', `${p >= 0 ? '↑' : '↓'} ${Math.abs(p)}%`));
    };
    $('k-visits').textContent = fmt(visits); compare('d-visits', visits, sum(before, VISITS));
    $('k-views').textContent = fmt(views); compare('d-views', views, sum(before, VIEWS));
    const t0 = dayStart(now), yesterday = sum(all.filter((r) => r[T] >= t0 - DAY && r[T] < t0), VISITS);
    $('k-today').textContent = fmt(sum(all.filter((r) => r[T] >= t0), VISITS)); $('d-today').textContent = `昨天 ${fmt(yesterday)} 次`;
    $('k-depth').textContent = visits ? (views / visits).toFixed(1) : '–'; $('d-depth').textContent = visits ? '浏览页数 ÷ 访问次数' : '';
    trend(rows, from, now); heat(rows); log(rows, now);
    bars('country', rows, COUNTRY, country, VISITS, '#8fb4ff', 7);
    bars('pages', rows, PATH, page, VIEWS, '#efc56a', 8);
    bars('device', rows, DEVICE, device, VISITS, '#f2a6c4');
    bars('browser', rows, BROWSER, browser, VISITS, '#b9a2f5', 5);
    bars('referer', rows.filter((r) => r[REF] !== 'qiyu.dev'), REF, referer, VISITS, '#8fd6c8', 5);
    for (const b of $('range').children) b.setAttribute('aria-pressed', Number(b.dataset.d) === state.days);
    for (const b of $('metric').children) b.setAttribute('aria-pressed', b.dataset.m === state.metric);
    status();
  }

  function status() {
    const { data } = state, min = Math.max(0, Math.floor((Date.now() - data.syncedAt) / 60000)), late = min > 12 * 60;
    const ago = min < 2 ? '刚刚' : min < 60 ? `${min} 分钟前` : min < 1440 ? `${Math.floor(min / 60)} 小时前` : `${Math.floor(min / 1440)} 天前`;
    $('sample').hidden = !data.sample;
    $('sync').className = late && !data.sample ? 'sync bad' : 'sync';
    $('sync').textContent = data.sample ? '先用编的数据看看样子' : `${ago}更新 · 每 2 小时自动更新一次${late ? '，这次好像卡住了' : ''} · 只有你能看到`;
  }

  $('range').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.days = Number(b.dataset.d); render(); } });
  $('metric').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.metric = b.dataset.m; render(); } });
  // 能打开这一页的只有岛主，第一次打开时就默认不统计这台设备
  if (read(SKIP) === null) store(SKIP, '1');
  $('skip').checked = read(SKIP) === '1';
  $('skip').addEventListener('change', (e) => store(SKIP, e.target.checked ? '1' : '0'));

  // ---------- 顶图上的星光：只做轻微明暗，一秒十帧，看不见就停 ----------
  const cv = $('stars'), cx = cv.getContext('2d'), still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let stars = [], shown = true;
  const fit = () => {
    cv.width = cv.clientWidth; cv.height = cv.clientHeight;
    stars = Array.from({ length: Math.round(cv.width * cv.height / 5200) }, () => [Math.random() * cv.width, Math.random() * cv.height * .85, .5 + Math.random() * 1.1, Math.random() * 6.3, .4 + Math.random() * .9, Math.random() < .3]);
  };
  const paint = (t) => {
    cx.clearRect(0, 0, cv.width, cv.height);
    for (const [x, y, r, p, s, gold] of stars) { cx.globalAlpha = .42 + .36 * Math.sin(t / 1000 * s + p); cx.fillStyle = gold ? '#ffe2a0' : '#dfe8ff'; cx.beginPath(); cx.arc(x, y, r, 0, 6.3); cx.fill(); }
  };
  const seen = new IntersectionObserver((list) => { shown = list[list.length - 1].isIntersecting; });
  seen.observe(cv);
  const twinkle = still ? 0 : setInterval(() => { if (shown && !document.hidden) paint(performance.now()); }, 100);
  let timer = 0, width = root.clientWidth;
  const resize = () => { clearTimeout(timer); timer = setTimeout(() => { if (root.clientWidth === width) return; width = root.clientWidth; render(); fit(); paint(0); }, 150); };
  addEventListener('resize', resize);
  addEventListener('scroll', hideTip, { passive: true });
  render(); fit(); paint(0);

  return {
    update(fresh) { const same = fresh.syncedAt === state.data.syncedAt; state.data = fresh; if (same) status(); else render(); },
    destroy() { clearInterval(twinkle); clearTimeout(timer); seen.disconnect(); removeEventListener('resize', resize); removeEventListener('scroll', hideTip); tip.remove(); root.remove(); },
  };
};
