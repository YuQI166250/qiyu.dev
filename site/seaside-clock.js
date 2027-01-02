// 海边的时间·自动模式：按访客浏览器的本地时间选白天、黄昏或夜晚。不取地理位置，也不查天气。
// 这个小脚本放在 <head> 里同步执行：页面画出来之前就定好首屏是什么时间，
// 夜里打开时纸面、手账一开始就是夜晚的颜色，海景等夜景图下载好再淡入，不会先闪一下白天。
// 切换按钮、过渡和自动更新都在 seaside-time.js 里。
(() => {
  'use strict';

  // 自动模式的时段：[从几点几分起（本地时间，24 小时制）, 场景]，按时间先后排列。改边界只需要改这里。
  // 午夜到第一个时段之前沿用最后一段（夜晚）。
  const HOURS = [
    ['06:00', 'day'],
    ['16:00', 'dusk'],
    ['19:30', 'night'],
  ];
  const TIMES = ['day', 'dusk', 'night'];
  const KEY = 'seaside-time'; // 本次浏览中访客的临时选择：auto，或手动选的 day / dusk / night
  try { localStorage.removeItem('seaside-world'); } catch (err) { /* 清理旧版 B-612 跨会话状态 */ }

  const table = HOURS.map(([at, time]) => { const [h, m] = at.split(':').map(Number); return [h * 60 + m, time]; });
  const minuteOf = (d) => d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60 + d.getMilliseconds() / 60000;

  // 某个时刻应该是哪个时间
  function at(date = new Date()) {
    const now = minuteOf(date);
    let time = table[table.length - 1][1];
    for (const [m, t] of table) if (now >= m) time = t;
    return time;
  }

  // 离下一个时段边界还有多少毫秒
  function untilNext(date = new Date()) {
    const now = minuteOf(date);
    const next = table.map(([m]) => m).find((m) => m > now);
    return ((next === undefined ? table[0][0] + 1440 : next) - now) * 60000;
  }

  // 首屏：本次浏览临时选的时间 > 自动海边
  let saved = null;
  try { saved = sessionStorage.getItem(KEY); } catch (err) { /* 隐私模式等：当作没选过 */ }
  const manual = TIMES.includes(saved) ? saved : null;
  const initial = manual || at();

  // 白天插画是海景的底层（黄昏、夜晚两层叠在它上面），但不必总是先下载它：
  // 页面里白天插画的地址写在 data-src / data-srcset 上，紧跟着的小脚本调用 showDay()。
  // 首屏是白天时马上加载；黄昏、夜晚时先让那个时间的插画下载，整页加载完再在后台补上白天的，
  // 访客中途切回白天时也会立刻开始下载（ensureDay，seaside-time.js 调用）。
  let dayPicture = null, dayReady = null;
  function ensureDay() {
    if (!dayPicture) return Promise.resolve();
    if (!dayReady) {
      const img = dayPicture.querySelector('img');
      dayReady = new Promise((resolve) => {
        for (const el of dayPicture.querySelectorAll('source, img')) {
          if (el.dataset.srcset) el.srcset = el.dataset.srcset;
          if (el.dataset.src) el.src = el.dataset.src;
        }
        if (img.complete && img.naturalWidth) resolve();
        else { img.addEventListener('load', resolve, { once: true }); img.addEventListener('error', resolve, { once: true }); }
      });
    }
    return dayReady;
  }
  function showDay(picture) {
    dayPicture = picture;
    if (initial === 'day') { ensureDay(); return; }
    const later = () => setTimeout(ensureDay, 400);
    if (document.readyState === 'complete') later(); else addEventListener('load', later, { once: true });
  }

  // 海边三时段插画（白天/黄昏/夜晚）：普通屏用 1200/1774 宽，高清屏和手机用原生 2816×1408 / 1056×1408 高清版。
  // 清单集中在这里，seaside-time.js 读同一份，预加载和实际渲染的 srcset/sizes 完全一致、不会重复下载。
  const SEASIDE = {
    sizes: '(min-width: 1240px) 1260px, calc(100vw - 16px)',
    mobileSizes: '100vw',
    day: {
      srcset: '/assets/hero/hero-seaside-desktop-1200.webp 1200w, /assets/hero/hero-seaside-desktop.webp 1774w, /assets/hero/hero-seaside-desktop-2x.webp 2816w',
      mobileSrcset: '/assets/hero/hero-seaside-mobile-crop.webp 665w, /assets/hero/hero-seaside-mobile-crop-2x.webp 1056w',
    },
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

  // 站内换页时页面会柔和地换过去（styles.css 的 @view-transition）：海景直接就位，不要再从空白淡入一次
  addEventListener('pagereveal', (e) => { if (e.viewTransition) document.documentElement.classList.add('soft-nav'); });

  window.seaClock = { at, untilNext, KEY, mode: manual ? 'manual' : 'auto', initial, showDay, ensureDay, SEASIDE };

  // 尽早开始下载首屏那个时间的插画（宽屏横图、窄屏或竖屏用手机竖图）
  // 只有首页的海景是首屏主视觉，加 fetchpriority="high"；子页面顶部是矮横幅，不与字体/正文封面抢带宽
  const isHome = location.pathname === '/' || location.pathname === '/index.html';
  const preload = (desktop, mobile, desktopSizes, mobileSizes) => {
    for (const [media, srcset, sizes] of [
      ['(min-width: 641px) and (min-aspect-ratio: 3/4)', desktop, desktopSizes || '(min-width: 1240px) 1260px, calc(100vw - 16px)'],
      ['(max-width: 640px), (max-aspect-ratio: 3/4)', mobile, mobileSizes || '100vw'],
    ]) {
      const link = document.createElement('link');
      link.rel = 'preload'; link.as = 'image'; link.media = media;
      link.setAttribute('imagesrcset', srcset);
      link.setAttribute('imagesizes', sizes);
      if (isHome) link.setAttribute('fetchpriority', 'high');
      document.head.appendChild(link);
    }
  };

  if (initial === 'day') {
    if (isHome) preload(SEASIDE.day.srcset, SEASIDE.day.mobileSrcset, SEASIDE.sizes, SEASIDE.mobileSizes);
    return;
  }
  const root = document.documentElement;
  root.dataset.time = initial;
  if (initial === 'night') root.dataset.after = initial;
  root.classList.add('time-instant', 'time-boot'); // time-boot：海景先藏着，等这个时间的插画下载好
  const themeMeta = document.querySelector && document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.content = { dusk: '#fbeee3', night: '#111a33' }[initial] || '#fbf7ec';
  const sc = SEASIDE[initial] || SEASIDE.day;
  preload(sc.srcset, sc.mobileSrcset, SEASIDE.sizes, SEASIDE.mobileSizes);
  // 万一后面的脚本没能运行，也不要让海景一直藏着
  setTimeout(() => root.classList.remove('time-boot', 'time-instant'), 8000);
})();
