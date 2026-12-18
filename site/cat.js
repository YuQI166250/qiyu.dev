// 隐藏彩蛋：点一下画里的猫、矮墙海鸥或山坡灯塔，会给出轻轻的回应（内容跟着海边的时间变）。
// 透明按钮的位置按 object-fit: cover 的裁切实时换算；被裁掉或落进水彩渐隐边缘时自动隐藏。
(() => {
  'use strict';

  const figure = document.querySelector('.panorama');
  const img = figure && figure.querySelector('picture img');
  const spot = figure && figure.querySelector('.cat-spot');
  const says = figure && figure.querySelector('.cat-says');
  if (!figure || !img || !spot || !says) return;

  const wallGull = figure.querySelector('.wall-gull');
  const gullSpot = figure.querySelector('.gull-spot');
  const lighthouseSpot = figure.querySelector('.lighthouse-spot');

  // 猫、墙上海鸥、远山灯塔在原画中的范围或落点（按原图像素实测后换算成比例）
  const CATS = {
    desktop: [577 / 1774, 580 / 887, 728 / 1774, 635 / 887],
    mobile: [148 / 665, 580 / 887, 298 / 665, 634 / 887],
  };
  const GULLS = { desktop: { at: [0.591, 0.797], width: 0.05 }, mobile: { at: [0.496, 0.708], width: 0.15 } };
  const GULL_RATIO = 189 / 235;
  const LIGHTHOUSE = {
    box: [1408 / 1774, 260 / 887, 1460 / 1774, 385 / 887],
  };

  // 头两下总是这两句；之后在「这个时间专属的」和「什么时候都能说的」之间交替着轮
  const CAT_FIRST = ['呼噜……', '这里的位置已经被我占了。'];
  const CAT_ANY = ['嘘，我在听海。', '喵。', '尾巴不给摸。', '再睡五分钟就起来。', '海风是我叫来的。'];
  const LINES = {
    cat: {
      day: ['太阳晒得刚刚好。', '石头被晒得暖暖的。', '海鸥又在偷看我的午饭。'],
      dusk: ['晚霞是橘子味的。', '天快黑了，我还不想回家。', '等灯塔亮了再走。'],
      night: ['月亮出来巡逻了。', '嘘，星星在数浪。', '墙上还留着一点白天的温度。'],
    },
    gull: {
      day: ['嘎！别靠近我的小鱼干。', '海风真好，今天飞去哪个海湾？', '太阳晒得羽毛蓬松松的。'],
      dusk: ['晚霞把羽毛也染暖了。', '再看一会儿落日就飞回礁石。', '等渔船回港，海面就安静了。'],
      night: ['夜里就不吵啦，借墙头停一晚。', '听，晚上的浪声比白天轻很多。', '灯塔亮着，迷不了路。'],
    },
    lighthouse: {
      day: ['白天在休息，天黑后才值班。', '趁太阳好，把玻璃擦得亮晶晶的。'],
      dusk: ['天边暗下来了，试着点亮第一束光。', '等晚霞退去，我就替海面照路。'],
      night: ['照着归航的小船，也照着你。', '今晚的海风很轻，灯塔一直亮着。', '每转一圈，就往海湾那头看一眼。'],
    },
  };
  const CAT_LABELS = { day: '晒太阳的猫', dusk: '看晚霞的猫', night: '打盹的猫' };
  const LIGHTHOUSE_LABELS = { day: '山坡上的白色灯塔', dusk: '准备点亮的灯塔', night: '亮着灯的灯塔' };
  const timeNow = () => (LINES.cat[document.documentElement.dataset.time] ? document.documentElement.dataset.time : 'day');
  const catPool = (time) => LINES.cat[time].flatMap((line, i) => [line, CAT_ANY[i]]).concat(CAT_ANY.slice(LINES.cat[time].length));
  const SHOW_MS = 3200;

  let hideTimer = 0, said = '';
  let active = null; // { kind: 'cat' | 'gull' | 'lighthouse', rect, head, avoidGull }
  const counts = { cat: 0, gull: 0, lighthouse: 0 };
  const boxes = { cat: null, gull: null, lighthouse: null };

  const setBox = (el, r) => {
    el.hidden = !r;
    if (r) Object.assign(el.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' });
  };

  function place() {
    if (!img.complete || !img.naturalWidth) return;
    if (document.documentElement.dataset.time === 'b612') {
      boxes.cat = boxes.gull = boxes.lighthouse = null;
      setBox(spot, null);
      if (gullSpot) setBox(gullSpot, null);
      if (lighthouseSpot) setBox(lighthouseSpot, null);
      if (active) hide();
      return;
    }
    const kind = img.currentSrc.includes('mobile') ? 'mobile' : 'desktop';
    const fw = figure.clientWidth, fh = figure.clientHeight;
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const s = Math.max(fw / iw, fh / ih); // object-fit: cover
    const [px, py] = getComputedStyle(img).objectPosition.split(' ').map((v) => parseFloat(v) / 100);
    const ox = (fw - iw * s) * px, oy = (fh - ih * s) * py;
    const inView = (r, maxY = 0.8) => (r.left >= 0 && r.top >= 0 && r.left + r.width <= fw && r.top + r.height <= fh * maxY ? r : null);
    const boxFrom = ([u0, v0, u1, v1]) => ({
      left: ox + u0 * iw * s, top: oy + v0 * ih * s,
      width: (u1 - u0) * iw * s, height: (v1 - v0) * ih * s,
    });

    boxes.cat = inView(boxFrom(CATS[kind]));
    setBox(spot, boxes.cat);

    let gullBox = null;
    if (wallGull) {
      if (!wallGull.getAttribute('src') && wallGull.dataset.src) wallGull.src = wallGull.dataset.src;
      const g = GULLS[kind];
      const gw = g.width * iw * s, gh = gw * GULL_RATIO;
      const gx = ox + g.at[0] * iw * s, gy = oy + g.at[1] * ih * s;
      Object.assign(wallGull.style, { left: gx + 'px', top: gy + 'px', width: gw + 'px' });
      wallGull.classList.add('is-placed');
      gullBox = inView({ left: gx - gw * 0.64, top: gy - gh * 0.98, width: gw, height: gh }, 0.84);
    }
    boxes.gull = gullBox;
    if (gullSpot) setBox(gullSpot, gullBox);

    let lhBox = null;
    if (lighthouseSpot) {
      if (kind === 'desktop') {
        const raw = boxFrom(LIGHTHOUSE.box);
        const w = Math.max(40, raw.width), h = Math.max(40, raw.height);
        lhBox = inView({
          left: raw.left - (w - raw.width) / 2, top: raw.top - (h - raw.height) / 2,
          width: w, height: h,
        }, 0.8);
      }
      setBox(lighthouseSpot, lhBox);
    }
    boxes.lighthouse = lhBox;

    if (active) {
      const nextRect = boxes[active.kind];
      if (!nextRect) hide();
      else { active.rect = nextRect; if (says.classList.contains('is-shown')) position(); }
    }
  }

  // 文字浮在目标上方，左右不超出画面；猫的话若会压到墙上的海鸥，就再抬高到海鸥头顶之上
  function position() {
    if (!active) return;
    const { rect, head, avoidGull } = active;
    const fw = figure.clientWidth, fh = figure.clientHeight;
    const w = says.offsetWidth, h = says.offsetHeight;
    const x = Math.min(fw - w - 12, Math.max(12, rect.left + rect.width * head - w / 2));
    let y = rect.top - h - 6;
    if (avoidGull && wallGull) {
      const f = figure.getBoundingClientRect(), g = wallGull.getBoundingClientRect();
      const gl = g.left - f.left, gt = g.top - f.top;
      if (x < gl + g.width && x + w > gl && y + h > gt) y = gt - h - 4;
    }
    y = Math.min(fh - h - 12, Math.max(12, y));
    says.style.left = x + 'px';
    says.style.top = y + 'px';
  }

  function hide() {
    clearTimeout(hideTimer);
    says.classList.remove('is-shown');
  }

  function speak(kind, line, head = 0.5, avoidGull = false) {
    const rect = boxes[kind];
    if (!rect) return;
    active = { kind, rect, head, avoidGull };
    said = line;
    says.textContent = line;
    position();
    // 先撤掉再加回，让同一句话或连续点击也能重新浮现
    says.classList.remove('is-shown');
    void says.offsetWidth;
    says.classList.add('is-shown');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, SHOW_MS);
  }

  function nextLine(kind, pool) {
    const n = counts[kind];
    let line = kind === 'cat' && n < CAT_FIRST.length ? CAT_FIRST[n] : pool[(n - (kind === 'cat' ? CAT_FIRST.length : 0)) % pool.length];
    if (line === said && pool.length > 1) {
      const idx = pool.indexOf(line);
      line = pool[(idx + 1) % pool.length];
    }
    counts[kind]++;
    return line;
  }

  spot.addEventListener('click', () => {
    if (!boxes.cat) return;
    speak('cat', nextLine('cat', catPool(timeNow())), 0.78, true);
  });

  if (gullSpot) {
    gullSpot.addEventListener('click', () => {
      if (!boxes.gull) return;
      if (wallGull) {
        wallGull.classList.remove('is-hopping');
        void wallGull.offsetWidth;
        wallGull.classList.add('is-hopping');
      }
      figure.dispatchEvent(new CustomEvent('seagull-cry'));
      speak('gull', nextLine('gull', LINES.gull[timeNow()]), 0.65);
    });
  }

  if (lighthouseSpot) {
    lighthouseSpot.addEventListener('click', () => {
      if (!boxes.lighthouse) return;
      figure.dispatchEvent(new CustomEvent('lighthouse-pulse'));
      speak('lighthouse', nextLine('lighthouse', LINES.lighthouse[timeNow()]), 0.5);
    });
  }

  let frame = 0;
  const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(place); };
  window.addEventListener('resize', schedule);
  img.addEventListener('load', schedule); // 跨过手机断点时 <picture> 会换图
  if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(figure);
  schedule();

  // 换时间时，按钮的名字跟着换；正在说的话不改（切去 B-612 时重排按钮）
  const label = () => {
    const t = timeNow();
    spot.setAttribute('aria-label', CAT_LABELS[t]);
    if (lighthouseSpot) lighthouseSpot.setAttribute('aria-label', LIGHTHOUSE_LABELS[t]);
    schedule();
  };
  new MutationObserver(label).observe(document.documentElement, { attributes: true, attributeFilter: ['data-time'] });
  label();
})();
