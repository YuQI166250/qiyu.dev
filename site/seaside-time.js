// 海边的时间：白天、黄昏、夜晚三套海景之间慢慢过渡。默认「自动」，跟着访客的本地时间走（时段表在 seaside-clock.js）；
// 访客手动点了某个时间后就停在那里，直到再点「自动」。
// 三套插画同一构图、同一尺寸，黄昏和夜晚作为两层 <picture> 叠在白天插画上，用透明度交叉淡化；
// 只有第一次切过去时才下载对应的图。WebGL 海面（hero-water.js）读取同一组权重，在着色器里做同样的混合，
// 所以无论画布是否可用，看到的都是同一幅画。页面其余部分的色调由 <html data-time> 和 CSS 过渡负责。
(() => {
  'use strict';

  const figure = document.querySelector('.panorama');
  const img = figure && figure.querySelector('picture img');
  const control = document.querySelector('.time-switch');
  if (!figure || !img || !control) return;

  const TIMES = ['day', 'dusk', 'night', 'b612'];
  const FADE = 2600; // 毫秒；与 styles.css 中的 --time-fade 一致
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const ALT = {
    day: img.alt,
    dusk: '水彩画：黄昏时分，柠檬藤架下的石砌露台，一只猫趴在矮墙上，天边的云被晚霞染成橘粉色，海湾里有帆船，山坡上立着白色灯塔。',
    night: '水彩画：星空下的海湾，柠檬藤架下的石砌露台，一只猫趴在矮墙上，海面泛着月色，灯塔和山坡上的小镇亮起了灯。',
    b612: '水彩画：漂浮在星海之上的草坡边缘，一棵飘落星瓣的小树下摆着搭有黄色围巾的木椅与玻璃罩里的微光红玫瑰，一只小狐狸安静凝望远方翻涌的宇宙星云、银河、月牙与微小星球。',
  };
  const THEME = { day: '#fbf7ec', dusk: '#fbeee3', night: '#111a33', b612: '#0c1226' };
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  const buttons = [...control.querySelectorAll('button[data-time]')];
  const b612Btn = buttons.find((b) => b.dataset.time === 'b612');
  const autoButton = control.querySelector('button[data-mode="auto"]');
  const clock = window.seaClock; // seaside-clock.js 没能运行时只有手动切换
  const PREV_KEY = 'seaside-prev'; // 暂存进入 B-612 前的海边时段或 auto，方便再用星球按钮一键切回
  const root = document.documentElement;
  let mode = clock ? clock.mode : 'manual';
  let lastSeaside = '';

  // ---------- 黄昏、夜晚、B-612 三层叠图 ----------
  const SEASIDE = (clock && clock.SEASIDE) || {
    sizes: '(min-width: 1240px) 1260px, calc(100vw - 16px)',
    mobileSizes: '100vw',
    dusk: {
      src: '/assets/hero/hero-seaside-desktop-dusk-1200.webp',
      srcset: '/assets/hero/hero-seaside-desktop-dusk-1200.webp 1200w, /assets/hero/hero-seaside-desktop-dusk.webp 1774w, /assets/hero/hero-seaside-desktop-dusk-2x.webp 2816w',
      mobileSrcset: '/assets/hero/hero-seaside-mobile-dusk.webp 665w, /assets/hero/hero-seaside-mobile-dusk-2x.webp 1056w',
    },
    night: {
      src: '/assets/hero/hero-seaside-desktop-night-1200.webp',
      srcset: '/assets/hero/hero-seaside-desktop-night-1200.webp 1200w, /assets/hero/hero-seaside-desktop-night.webp 1774w, /assets/hero/hero-seaside-desktop-night-2x.webp 2816w',
      mobileSrcset: '/assets/hero/hero-seaside-mobile-night.webp 665w, /assets/hero/hero-seaside-mobile-night-2x.webp 1056w',
    },
  };
  const B612 = (clock && clock.B612) || {
    srcset: '/assets/hero/hero-b612-desktop-1200.webp 1200w, /assets/hero/hero-b612-desktop.webp 1776w, /assets/hero/hero-b612-desktop-2x.webp 2688w',
    sizes: '(max-width: 640px) 100vw, 1776px',
    mobileSrcset: '/assets/hero/hero-b612-mobile.webp 864w, /assets/hero/hero-b612-mobile-2x.webp 1728w',
    mobileSizes: '170vw',
  };
  const layers = {};
  for (const time of ['dusk', 'night', 'b612']) {
    const picture = document.createElement('picture');
    picture.className = 'scene-layer' + (time === 'b612' ? ' scene-b612' : '');
    picture.setAttribute('aria-hidden', 'true');
    const source = document.createElement('source');
    source.media = '(max-width: 640px), (max-aspect-ratio: 3/4)'; // 与 index.html 里白天插画的 <source> 一致
    source.width = time === 'b612' ? 864 : 665; source.height = time === 'b612' ? 1152 : 887;
    const el = document.createElement('img');
    el.alt = '';
    el.width = time === 'b612' ? 1776 : 1774; el.height = time === 'b612' ? 999 : 887;
    // 图片清单和尺寸与 seaside-clock.js 里的预加载完全一致，才不会重复下载
    source.sizes = time === 'b612' ? B612.mobileSizes : SEASIDE.mobileSizes;
    el.sizes = time === 'b612' ? B612.sizes : SEASIDE.sizes;
    el.decoding = 'async';
    picture.append(source, el);
    layers[time] = { picture, source, img: el, loading: null };
    // 跨过手机断点时这一层也会换图，通知海面重新取纹理
    el.addEventListener('load', () => { if (el.style.opacity !== '') notify(); });
  }
  // B-612 叠在夜晚之上，夜晚叠在黄昏之上，都在白天插画之上、WebGL 画布之下
  img.closest('picture').after(layers.dusk.picture, layers.night.picture, layers.b612.picture);

  function load(time) {
    if (time === 'day') return clock && clock.ensureDay ? clock.ensureDay() : Promise.resolve(); // 夜里打开时白天插画可能还没下载
    const layer = layers[time];
    if (!layer.loading) {
      layer.loading = new Promise((resolve, reject) => {
        const el = layer.img;
        el.onload = () => { el.onload = el.onerror = null; resolve(); };
        el.onerror = () => { el.onload = el.onerror = null; reject(new Error('无法加载场景图片：' + time)); };
        if (time === 'b612') {
          layer.source.srcset = B612.mobileSrcset;
          el.srcset = B612.srcset;
          el.src = '/assets/hero/hero-b612-desktop.webp';
        } else {
          const sc = SEASIDE[time];
          layer.source.srcset = sc.mobileSrcset;
          el.srcset = sc.srcset;
          el.src = sc.src;
        }
        el.style.opacity = '0';
      })
        .then(() => layer.img.decode().catch(() => {}))
        .catch((err) => { layer.loading = null; throw err; }); // 失败后下次点击可以重试
    }
    return layer.loading;
  }

  // ---------- 权重与过渡 ----------
  // weights：白天、黄昏、夜晚、B-612 各占多少，四者之和为 1。叠层透明度由它换算，保证画面就是四幅画的加权平均。
  let weights = [1, 0, 0, 0], current = 'day', wanted = 'day', anim = 0;

  function apply(w) {
    weights = w;
    const b612 = w[3] || 0;
    const rem3 = 1 - b612;
    const night = rem3 > 0.001 ? w[2] / rem3 : 0;
    const rem2 = rem3 - w[2];
    const dusk = rem2 > 0.001 ? w[1] / rem2 : 0;
    layers.b612.img.style.opacity = layers.b612.loading ? b612.toFixed(4) : '0';
    layers.night.img.style.opacity = layers.night.loading ? night.toFixed(4) : '0';
    layers.dusk.img.style.opacity = layers.dusk.loading ? dusk.toFixed(4) : '0';
    notify();
  }

  function notify() {
    api.weights = weights;
    figure.dispatchEvent(new CustomEvent('seatime'));
  }

  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

  const BRAND = {
    seaside: { zh: '的海边小世界', lead: '保持热爱，奔赴山海。', short: '海边小世界' },
    b612: { zh: '的星空小世界', lead: '保持热爱，奔赴星海。', short: '星空小世界' },
  };
  let brandTimer = 0;

  function applyBrand(time) {
    const b = time === 'b612' ? BRAND.b612 : BRAND.seaside;
    const fromShort = time === 'b612' ? BRAND.seaside.short : BRAND.b612.short;
    for (const el of document.querySelectorAll('.masthead-title .title-zh, .float-bar-home span')) {
      if (el.textContent !== b.zh) el.textContent = b.zh;
    }
    const lead = document.querySelector('.masthead .lead');
    if (lead && lead.textContent !== b.lead) lead.textContent = b.lead;
    const copy = document.querySelector('.footer-copy');
    if (copy && copy.firstChild && copy.firstChild.nodeType === 3) {
      copy.firstChild.nodeValue = copy.firstChild.nodeValue.replace(fromShort, b.short);
    }
    if (document.title.includes(fromShort)) document.title = document.title.replace(fromShort, b.short);
  }

  function syncBrand(time, instant) {
    clearTimeout(brandTimer);
    const els = document.querySelectorAll('.masthead-title .title-zh, .masthead .lead');
    if (instant || reduceMotion.matches || !els.length) {
      els.forEach((el) => el.classList.remove('is-title-fading'));
      applyBrand(time);
      return;
    }
    els.forEach((el) => el.classList.add('is-title-fading'));
    brandTimer = setTimeout(() => {
      applyBrand(time);
      els.forEach((el) => el.classList.remove('is-title-fading'));
    }, 340);
  }

  function fadeTo(time, instant) {
    cancelAnimationFrame(anim);
    const from = weights.slice();
    const to = TIMES.map((t) => (t === time ? 1 : 0));
    if (instant || reduceMotion.matches) { apply(to); return; }
    const start = performance.now();
    const tick = (now) => {
      const p = Math.min(1, (now - start) / FADE), k = ease(p);
      apply(from.map((v, i) => v + (to[i] - v) * k));
      if (p < 1) anim = requestAnimationFrame(tick);
    };
    anim = requestAnimationFrame(tick);
  }

  // 手动时按下的是选中的时间；自动时按下的是「自动」，当前时间的图标只上色、不算按下
  function press(time) {
    const auto = mode === 'auto';
    for (const b of buttons) {
      b.setAttribute('aria-pressed', String(!auto && b.dataset.time === time));
      b.classList.toggle('is-current', b.dataset.time === time);
    }
    if (b612Btn) {
      const tip = time === 'b612' ? '回到海边小世界' : '前往 B-612（小王子星空）';
      b612Btn.setAttribute('aria-label', tip);
      b612Btn.title = tip;
    }
    if (autoButton) autoButton.setAttribute('aria-pressed', String(auto));
  }

  // 首屏不是白天时，海景先藏着（seaside-clock.js 加的 time-boot），换好插画再淡入
  function reveal() {
    if (!root.classList.contains('time-boot')) return;
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('time-boot')));
  }

  async function go(time, instant) {
    if (!TIMES.includes(time) || time === wanted) return;
    wanted = time;
    press(time);
    const btn = buttons.find((b) => b.dataset.time === time);
    btn.setAttribute('aria-busy', 'true');
    try {
      await load(time);
    } catch (err) {
      console.warn(err);
      if (wanted === time) { wanted = current; press(current); } // 图没下载下来：留在原来的时间，画面不变
      if (root.classList.contains('time-boot') || root.dataset.time !== current) { // 首屏就没下载下来：退回白天
        root.dataset.time = current;
        syncBrand(current, true);
        if (themeMeta) themeMeta.content = THEME[current];
        root.classList.remove('time-instant');
        reveal();
      }
      btn.title = btn.getAttribute('aria-label') + '（暂时没加载出来，稍后再试）';
      setTimeout(() => { btn.title = btn.getAttribute('aria-label'); }, 4000);
      return;
    } finally {
      btn.removeAttribute('aria-busy');
    }
    if (wanted !== time) return; // 下载期间又换了别的时间
    // 首屏：海景还藏着就直接换好；下载太慢、海景已经先露出来了，就照常慢慢过渡
    if (instant === 'boot') instant = root.classList.contains('time-boot');
    const prev = current;
    current = time;
    if (!instant && (prev === 'day' || prev === 'dusk')) root.classList.add('seen-' + prev);
    if (time === 'day' || time === 'dusk') root.classList.add('seen-' + time);
    if (time === 'night' || time === 'b612') root.dataset.after = time;
    root.dataset.time = time;
    if (instant) root.classList.add('time-instant');
    img.alt = ALT[time];
    syncBrand(time, instant);
    if (themeMeta) themeMeta.content = THEME[time];
    if (clock && clock.syncFavicon) clock.syncFavicon(time);
    fadeTo(time, instant);
    if (instant) requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('time-instant')));
    else root.classList.remove('time-instant');
    reveal();
  }

  // ---------- 自动 / 手动 ----------
  function setMode(next) {
    mode = next;
    api.mode = next;
    press(wanted);
    clearTimeout(autoTimer);
  }

  function remember(value) {
    try {
      if (value === 'b612') {
        localStorage.setItem(clock.WORLD_KEY, 'b612');
        sessionStorage.removeItem(clock.KEY);
      } else {
        localStorage.removeItem(clock.WORLD_KEY);
        sessionStorage.setItem(clock.KEY, value);
      }
    } catch (err) { /* 存不下也没关系 */ }
  }

  // 自动模式：到了下一个时段边界就慢慢换过去。页面在后台时不换，回到前台再换，访客能看到过渡；
  // 最多隔 10 分钟检查一次，电脑睡眠、改了系统时间也能跟上。
  let autoTimer = 0;
  function follow() {
    clearTimeout(autoTimer);
    if (mode !== 'auto') return;
    if (!document.hidden) go(clock.at());
    autoTimer = setTimeout(follow, Math.min(clock.untilNext() + 1000, 10 * 60000));
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) follow(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) follow(); });

  function saveSeasideOrigin(value) {
    lastSeaside = value;
    try { sessionStorage.setItem(PREV_KEY, value); } catch (err) { /* 隐私模式等忽略 */ }
  }

  function readSeasideOrigin() {
    if (lastSeaside) return lastSeaside;
    try {
      const stored = sessionStorage.getItem(PREV_KEY);
      if (stored === 'auto' || (TIMES.includes(stored) && stored !== 'b612')) return stored;
    } catch (err) { /* 忽略 */ }
    return '';
  }

  function toggleB612() {
    if (wanted === 'b612') {
      const target = readSeasideOrigin() || (clock ? 'auto' : 'day');
      if (target === 'auto' && clock) {
        remember('auto');
        setMode('auto');
        follow();
        return;
      }
      const dest = TIMES.includes(target) && target !== 'b612' ? target : 'day';
      if (clock) remember(dest);
      setMode('manual');
      go(dest);
      return;
    }
    saveSeasideOrigin(mode === 'auto' ? 'auto' : wanted);
    if (clock) remember('b612');
    setMode('manual');
    go('b612');
  }

  for (const b of buttons) {
    b.title = b.getAttribute('aria-label');
    if (b.dataset.time === 'b612') {
      b.addEventListener('click', toggleB612);
    } else {
      b.addEventListener('click', () => {
        if (clock) remember(b.dataset.time);
        setMode('manual');
        go(b.dataset.time);
      });
    }
  }
  if (autoButton && clock) {
    autoButton.title = autoButton.getAttribute('aria-label');
    autoButton.addEventListener('click', () => {
      remember('auto');
      setMode('auto');
      follow();
    });
  } else if (autoButton) {
    autoButton.hidden = true;
  }
  // 鼠标移到或聚焦到开关上时先在后台把另外两幅画下载好；悬停星球按钮时预热即将切换过去的那一侧画面
  const warm = () => { for (const t of ['dusk', 'night']) load(t).catch(() => {}); };
  control.addEventListener('pointerenter', warm, { once: true });
  control.addEventListener('focusin', warm, { once: true });
  if (b612Btn) {
    const warmToggleTarget = () => {
      const next = wanted === 'b612'
        ? (readSeasideOrigin() === 'auto' || !readSeasideOrigin() ? (clock ? clock.at() : 'day') : readSeasideOrigin())
        : 'b612';
      load(next).catch(() => {});
      if (next === 'b612') figure.dispatchEvent(new CustomEvent('b612-warm'));
    };
    b612Btn.addEventListener('pointerenter', warmToggleTarget);
    b612Btn.addEventListener('focusin', warmToggleTarget);
  }

  const api = { weights, mode, layers: { dusk: layers.dusk.img, night: layers.night.img, b612: layers.b612.img }, go };
  window.seaTime = api;
  control.hidden = false;

  // 首屏的时间由 seaside-clock.js 决定（自动，或本次浏览中手动选过的）
  press('day');
  syncBrand(clock ? clock.initial : 'day', true);
  if (clock && clock.initial !== 'day') go(clock.initial, 'boot');
  document.addEventListener('DOMContentLoaded', () => syncBrand(wanted, true));
  follow();
})();
