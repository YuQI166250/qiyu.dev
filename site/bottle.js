// 漂流瓶彩蛋（V2 第二阶段）：在页面上停留一两分钟后，偶尔有一只瓶子从海景右侧的海面慢慢漂进来，
// 停在帆船和礁石之间的开阔水面上随浪轻摇。点一下（或用键盘按下）就展开一张米黄色信纸，读一句海边来信；
// 合上信纸后瓶子在原处慢慢淡去，隔几分钟才可能再来。没有提示、没有计数，不来也没关系。
// 计时只在页面处于前台、海景在可视范围内时走；阅读信纸时停住，瓶子也不会离开。
(() => {
  'use strict';

  const figure = document.querySelector('.panorama');
  const img = figure && figure.querySelector('picture img');
  const bottle = figure && figure.querySelector('.bottle');
  const letter = document.querySelector('.bottle-letter');
  if (!figure || !img || !letter || typeof letter.showModal !== 'function') return;

  const bottleImg = bottle ? bottle.querySelector('.bottle-img') : null;
  const toEl = letter.querySelector('.letter-to');
  const text = letter.querySelector('.letter-text');
  const sign = letter.querySelector('.letter-sign');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const SRC = 'assets/decor/message-bottle.webp';
  const RATIO = 101 / 240; // 素材高宽比

  // 星空专属「星信」按钮：在 B-612 星海里停留一会儿后，一颗微光许愿星悄悄落在星海之上轻轻摇曳，点开是一张深空描金星信
  const starBtn = document.createElement('button');
  starBtn.type = 'button';
  starBtn.className = 'star-mail';
  starBtn.setAttribute('aria-label', '星海里飘来的许愿星信');
  starBtn.setAttribute('aria-haspopup', 'dialog');
  starBtn.hidden = true;
  starBtn.innerHTML = '<span class="star-mail-halo" aria-hidden="true"></span><span class="star-mail-bob" aria-hidden="true"><svg viewBox="0 0 36 36"><path d="M18 3.5c1.1 8.4 4.1 11.4 12.5 12.5-8.4 1.1-11.4 4.1-12.5 12.5-1.1-8.4-4.1-11.4-12.5-12.5 8.4-1.1 11.4-4.1 12.5-12.5Z"/></svg></span>';
  if (bottle) bottle.after(starBtn);
  else figure.appendChild(starBtn);

  const STAR_LETTERS = [
    '我在银河转弯的地方折了一颗纸星，如果你正好看到了，说明今晚的风把光吹到了你这边。',
    '刚才那颗划过星海的流星走得太急，把一句“晚安”落在了草坡边，我替它放进信里啦。',
    '离这里三颗小行星远的地方，有人每天都在给一朵玫瑰点起玻璃罩里的小灯。',
    '宇宙很大，大到很多星星的光要走几百年才能抵达；可你点开这封信，只需要轻轻一下。',
    '狐狸说，麦穗在夜里被星光照亮的时候，也会泛起和白日里一样温柔的金色。',
    '如果你今天走得有点累，就先坐在树下的木椅上吹吹星风吧，什么都不用急着回答。',
    '我把四十四次日落里最暖的一缕余晖存进了星尘，留给每一个还在认真热爱生活的人。',
    '抬头看这片星海的时候，别忘了你本身也是某个人抬头时看见的一颗亮星。',
    '树梢刚飘落了一片金色星瓣，我把它夹在这张信纸里，愿你明天醒来也是好天气。',
    '在遥远的另一片海岸，也有一只猫正趴在矮墙上听着浪，两个小世界其实一直连在一起。',
  ];
  const STAR_SIGNS = [
    '—— B-612 的守灯人',
    '—— 路过银河的旅人',
    '—— 树下看星海的人',
    '—— 来自另一颗小行星',
    '—— 等流星落下来的人',
    '—— 拾起金色星瓣的人',
  ];

  // 瓶子在两张原画里的路线（原图像素）：from 从画面右缘外的海面进来，停在 rest，一直没人理时漂向 away。
  // rest 选在帆船右侧、礁石左侧的开阔水面上；width 是瓶子在原图里的宽度，近处海面上略大于远处的帆船。
  const ROUTES = {
    desktop: { size: [1774, 887], from: [1835, 590], rest: [1400, 612], away: [1765, 568], width: 108 },
    mobile: { size: [665, 887], from: [725, 494], rest: [450, 470], away: [705, 476], width: 100 },
  };
  const ARRIVE_MS = 18000, LEAVE_MS = 15000, FADE_MS = 1800;
  const MIN = 60000;

  const LETTERS = [
    '今天的浪有点调皮，卷走了我一只拖鞋。如果你捡到了，请替我好好穿着。',
    '这里的海鸥会偷薯条。别问我是怎么知道的。',
    '我在瓶子里装了一小块傍晚，打开的时候请慢一点。',
    '写这封信的时候，一只螃蟹从脚边路过，横着看了我一眼。',
    '露台上那只猫说，这片阳光是它先占的。我只是借来写信。',
    '我数了一下午的浪，数到第一千零一朵，就忘了前面的。',
    '柠檬树结果了，本想摘一个寄给你，可惜塞不进瓶口。',
    '灯塔的人说，晚上九点的海最好听。你要是睡不着，可以试试。',
    '如果这只瓶子漂到了你那里，说明海也想和你打个招呼。',
    '今天风很软，适合什么都不做。我决定认真地什么都不做。',
    '有人问我海有多远。我说，走到听得见浪的地方就到了。',
    '把烦心事写在沙滩上就好，涨潮的时候，海会帮你收走。',
    '我在黄昏的岸边坐了很久，听说在另一颗很小的星球上，挪一挪椅子就能看四十四次日落。',
    '夜里抬头看海天交界处时，如果有一颗星星在轻轻发笑，说不定是我把灯塔的光借给了它。',
    '信封背面本来画了一只装在盒子里的小羊，怕海水打湿，又替它多画了一层玻璃罩。',
    '风从麦田那头吹过来的时候，连海浪看起来都会变成暖暖的金黄色。',
  ];
  const SIGNS = ['—— 海边晒太阳的人', '—— 一个刚游完泳的人', '—— 露台上的某人', '—— 来自海的那一边', '—— 灯塔附近的邻居', '—— 路过 B-612 的旅人', '—— 在看日落的人'];

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (list, avoid) => {
    let i = Math.floor(Math.random() * list.length);
    if (list.length > 1 && i === avoid) i = (i + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    return i;
  };

  // ---------- 只在前台、海景可见时走的计时器（海边漂流瓶） ----------
  let inView = false, timer = 0, due = 0, since = 0, next = null;
  const isB612 = () => document.documentElement.dataset.time === 'b612';
  const awake = () => !!bottle && inView && !document.hidden && !isB612();
  const starAwake = () => inView && !document.hidden && isB612();

  function wait(ms, fn) {
    clearTimeout(timer); timer = 0;
    due = ms; next = fn;
    resume();
  }
  function resume() {
    if (!next || timer || !awake()) return;
    since = performance.now();
    timer = setTimeout(() => { timer = 0; const fn = next; next = null; fn(); }, due);
  }
  function pause() {
    if (!timer) return;
    clearTimeout(timer); timer = 0;
    due = Math.max(0, due - (performance.now() - since));
  }
  function stopWaiting() { clearTimeout(timer); timer = 0; next = null; }

  // ---------- 位置 ----------
  // 与 cat.js 相同：按 object-fit: cover 的裁切把原图坐标换算成画框里的像素
  let state = 'idle', anim = null, spot = null, lastLetter = -1;

  function measure() {
    if (!img.complete || !img.naturalWidth) return null;
    const route = ROUTES[img.currentSrc.includes('mobile') ? 'mobile' : 'desktop'];
    const fw = figure.clientWidth, fh = figure.clientHeight;
    const [iw, ih] = route.size;
    const s = Math.max(fw / iw, fh / ih);
    const [px, py] = getComputedStyle(img).objectPosition.split(' ').map((v) => parseFloat(v) / 100);
    const ox = (fw - iw * s) * px, oy = (fh - ih * s) * py;
    const at = ([x, y]) => [ox + x * s, oy + y * s];
    const w = Math.round(Math.min(96, Math.max(52, route.width * s)));
    const h = w * RATIO;
    const [x, y] = at(route.rest);
    // 停靠处必须完整地落在画框里，离水彩边缘留一点余地
    if (x - w / 2 < fw * 0.04 || x + w / 2 > fw * 0.96 || y - h / 2 < 0 || y + h / 2 > fh * 0.9) return null;
    const off = (p) => { const [a, b] = at(p); return [a - x, b - y]; };
    return { left: x - w / 2, top: y - h / 2, w, from: off(route.from), away: off(route.away) };
  }

  function place() {
    if (!bottle) return false;
    spot = measure();
    if (!spot) return false;
    Object.assign(bottle.style, { left: spot.left + 'px', top: spot.top + 'px', width: spot.w + 'px' });
    return true;
  }

  const shift = ([x, y], k = 1) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${k})`;

  // ---------- 漂来、停留、漂走 ----------
  function loadImage() {
    if (!bottleImg) return Promise.resolve();
    if (!bottleImg.getAttribute('src')) bottleImg.src = SRC;
    return bottleImg.decode ? bottleImg.decode() : Promise.resolve();
  }

  async function arrive() {
    try { await loadImage(); } catch { wait(rand(2, 4) * MIN, arrive); return; } // 素材没下载下来：过一会儿再试
    if (!awake()) { wait(1000, arrive); return; }
    if (!place()) { wait(rand(1, 2) * MIN, arrive); return; } // 画面太窄、停靠处被裁掉了：这次不来
    state = 'arriving';
    bottle.removeAttribute('aria-disabled');
    bottle.hidden = false;
    if (reduceMotion.matches) { settle(); return; }
    anim = bottle.animate([
      { transform: shift(spot.from, 0.94), opacity: 0 },
      { opacity: 1, offset: 0.22 },
      { transform: shift([0, 0]), opacity: 1 },
    ], { duration: ARRIVE_MS, easing: 'cubic-bezier(.3, .55, .4, 1)' });
    anim.onfinish = () => { anim = null; if (state === 'arriving') settle(); };
  }

  // 停在海面上；一直没人理的话，一分多钟后自己漂走
  function settle() {
    state = 'floating';
    wait(rand(70, 100) * 1000, () => leave(rand(2.5, 4.5) * MIN));
  }

  // fade：读完信合上后，瓶子停在原处淡去；没人理时才漂向远处
  function leave(after, fade = false) {
    state = 'leaving';
    bottle.setAttribute('aria-disabled', 'true');
    const done = () => { hide(); wait(after, arrive); }; // hide() 会取消停在终点的动画
    if (reduceMotion.matches || !spot) { done(); return; }
    // 还在漂来的半路上：定在当前位置，不跳回停靠点
    let start = { transform: shift([0, 0]), opacity: 1 };
    if (anim) {
      anim.commitStyles();
      anim.cancel();
      start = { transform: bottle.style.transform, opacity: bottle.style.opacity || 1 };
    }
    anim = fade
      ? bottle.animate([{ opacity: start.opacity }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-in-out', fill: 'forwards' })
      : bottle.animate([start, { opacity: 1, offset: 0.35 }, { transform: shift(spot.away, 0.84), opacity: 0 }],
        { duration: LEAVE_MS, easing: 'cubic-bezier(.45, 0, .7, 1)', fill: 'forwards' });
    anim.onfinish = done;
  }

  function hide() {
    if (anim) { anim.cancel(); anim = null; }
    if (bottle) {
      if (document.activeElement === bottle) bottle.blur();
      bottle.hidden = true;
      bottle.style.transform = bottle.style.opacity = '';
    }
    state = 'idle';
  }

  // ---------- 信纸（海边漂流瓶 & B-612 星空星信共用） ----------
  let letterMode = 'sea';
  function openLetter(mode, content, signature) {
    letterMode = mode;
    const isStar = mode === 'star';
    letter.classList.toggle('is-star-mail', isStar);
    if (toEl) toEl.textContent = isStar ? '致望向星海的人：' : '致捡到瓶子的人：';
    text.textContent = content;
    sign.textContent = signature;
    letter.classList.remove('is-closing');
    letter.showModal();
  }

  if (bottle) bottle.addEventListener('click', () => {
    if (state !== 'arriving' && state !== 'floating') return;
    state = state === 'arriving' ? 'reading-arriving' : 'reading';
    stopWaiting(); // 阅读时不计时，瓶子也不会自己漂走
    lastLetter = pick(LETTERS, lastLetter);
    openLetter('sea', LETTERS[lastLetter], SIGNS[pick(SIGNS)]);
  });

  // ---------- B-612 星空「星信」生命周期 ----------
  let sTimer = 0, sDue = 0, sSince = 0, sNext = null;
  let sState = 'idle', sAnim = null, sSpot = null, lastStarLetter = -1;

  function sWait(ms, fn) { clearTimeout(sTimer); sTimer = 0; sDue = ms; sNext = fn; sResume(); }
  function sResume() {
    if (!sNext || sTimer || !starAwake()) return;
    sSince = performance.now();
    sTimer = setTimeout(() => { sTimer = 0; const fn = sNext; sNext = null; fn(); }, sDue);
  }
  function sPause() {
    if (!sTimer) return;
    clearTimeout(sTimer); sTimer = 0;
    sDue = Math.max(0, sDue - (performance.now() - sSince));
  }
  function sStop() { clearTimeout(sTimer); sTimer = 0; sNext = null; }

  function measureStar() {
    const bImg = window.seaTime && window.seaTime.layers && window.seaTime.layers.b612;
    const ref = bImg && bImg.complete && bImg.naturalWidth ? bImg : img;
    if (!ref.complete || !ref.naturalWidth) return null;
    const mobile = ref.currentSrc.includes('mobile');
    const fw = figure.clientWidth, fh = figure.clientHeight;
    const iw = ref.naturalWidth, ih = ref.naturalHeight;
    const s = Math.max(fw / iw, fh / ih);
    const [px, py] = getComputedStyle(ref).objectPosition.split(' ').map((v) => parseFloat(v) / 100);
    const ox = (fw - iw * s) * px, oy = (fh - ih * s) * py;
    const u = mobile ? 0.450 : 0.515, v = mobile ? 0.530 : 0.625;
    const x = ox + u * iw * s, y = oy + v * ih * s;
    const size = mobile ? 44 : 48;
    if (x - size / 2 < fw * 0.06 || x + size / 2 > fw * 0.94 || y < 80 || y > fh * 0.88) return null;
    return { left: x - size / 2, top: y - size / 2, size, from: [76, -54], away: [-44, -68] };
  }
  function placeStar() {
    sSpot = measureStar();
    if (!sSpot) return false;
    Object.assign(starBtn.style, { left: sSpot.left + 'px', top: sSpot.top + 'px', width: sSpot.size + 'px', height: sSpot.size + 'px' });
    return true;
  }
  function sHide() {
    if (sAnim) { sAnim.cancel(); sAnim = null; }
    if (document.activeElement === starBtn) starBtn.blur();
    starBtn.hidden = true;
    starBtn.style.transform = starBtn.style.opacity = '';
    sState = 'idle';
  }
  function sArrive() {
    if (!starAwake()) { sWait(1000, sArrive); return; }
    if (!placeStar()) { sWait(rand(25, 45) * 1000, sArrive); return; }
    sState = 'arriving';
    starBtn.removeAttribute('aria-disabled');
    starBtn.hidden = false;
    if (reduceMotion.matches) { sSettle(); return; }
    sAnim = starBtn.animate([
      { transform: shift(sSpot.from, 0.55), opacity: 0 },
      { opacity: 1, offset: 0.35 },
      { transform: shift([0, 0], 1), opacity: 1 },
    ], { duration: 6400, easing: 'cubic-bezier(.22, .65, .36, 1)' });
    sAnim.onfinish = () => { sAnim = null; if (sState === 'arriving') sSettle(); };
  }
  function sSettle() {
    sState = 'floating';
    sWait(rand(70, 105) * 1000, () => sLeave(rand(2.5, 4.5) * MIN));
  }
  function sLeave(after, fade = false) {
    sState = 'leaving';
    starBtn.setAttribute('aria-disabled', 'true');
    const done = () => { sHide(); sWait(after, sArrive); };
    if (reduceMotion.matches || !sSpot) { done(); return; }
    let start = { transform: shift([0, 0]), opacity: 1 };
    if (sAnim) {
      sAnim.commitStyles();
      sAnim.cancel();
      start = { transform: starBtn.style.transform, opacity: starBtn.style.opacity || 1 };
    }
    sAnim = fade
      ? starBtn.animate([{ opacity: start.opacity }, { opacity: 0 }], { duration: 1400, easing: 'ease-in-out', fill: 'forwards' })
      : starBtn.animate([start, { transform: shift(sSpot.away, 0.65), opacity: 0 }], { duration: 5200, easing: 'ease-in', fill: 'forwards' });
    sAnim.onfinish = done;
  }

  starBtn.addEventListener('click', () => {
    if (sState !== 'arriving' && sState !== 'floating') return;
    sState = sState === 'arriving' ? 'reading-arriving' : 'reading';
    sStop();
    lastStarLetter = pick(STAR_LETTERS, lastStarLetter);
    figure.dispatchEvent(new CustomEvent('b612-chime', { detail: 'star-mail' }));
    openLetter('star', STAR_LETTERS[lastStarLetter], STAR_SIGNS[pick(STAR_SIGNS)]);
  });

  let closing = 0;
  function closeLetter() {
    if (!letter.open || closing) return;
    if (reduceMotion.matches) { letter.close(); return; }
    letter.classList.add('is-closing');
    closing = setTimeout(() => { closing = 0; letter.close(); }, 320);
  }

  letter.querySelector('.letter-close').addEventListener('click', closeLetter);
  // 点在信纸外面（落在 dialog 自身，也就是遮罩上）时合上
  letter.addEventListener('click', (e) => { if (e.target === letter) closeLetter(); });
  letter.addEventListener('cancel', (e) => { e.preventDefault(); closeLetter(); }); // Esc：同样慢慢合上
  letter.addEventListener('close', () => {
    clearTimeout(closing); closing = 0;
    letter.classList.remove('is-closing');
    if (letterMode === 'sea' && state.startsWith('reading')) leave(rand(5, 8) * MIN, true);
    if (letterMode === 'star' && sState.startsWith('reading')) sLeave(rand(4, 7) * MIN, true);
  });

  // ---------- 前台 / 后台、可见 / 不可见 ----------
  function update() {
    if (isB612() && state !== 'idle') {
      if (state.startsWith('reading') && letter.open) letter.close();
      stopWaiting();
      hide();
      wait(rand(1, 3) * MIN, arrive);
    }
    if (!isB612() && sState !== 'idle') {
      if (sState.startsWith('reading') && letter.open) letter.close();
      sStop();
      sHide();
      sWait(rand(35, 70) * 1000, sArrive);
    }
    if (awake()) { resume(); if (anim && anim.playState === 'paused') anim.play(); }
    else { pause(); if (anim && anim.playState === 'running') anim.pause(); }
    if (starAwake()) { sResume(); if (sAnim && sAnim.playState === 'paused') sAnim.play(); }
    else { sPause(); if (sAnim && sAnim.playState === 'running') sAnim.pause(); }
  }
  new IntersectionObserver((entries) => {
    inView = entries[entries.length - 1].isIntersecting;
    update();
  }, { threshold: 0.3 }).observe(figure);
  document.addEventListener('visibilitychange', update);
  new MutationObserver(update).observe(document.documentElement, { attributes: true, attributeFilter: ['data-time'] });

  // 窗口大小变了或跨过手机断点换了图：直接走完当前这段漂移，再按新的画框重新摆好
  let frame = 0;
  const relayout = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (state !== 'idle') {
        if (anim) anim.finish();
        if (state !== 'idle' && !place() && !state.startsWith('reading')) { stopWaiting(); hide(); wait(rand(1, 2) * MIN, arrive); }
      }
      if (sState !== 'idle') {
        if (sAnim) sAnim.finish();
        if (sState !== 'idle' && !placeStar() && !sState.startsWith('reading')) { sStop(); sHide(); sWait(rand(25, 45) * 1000, sArrive); }
      }
    });
  };
  window.addEventListener('resize', relayout);
  img.addEventListener('load', relayout);

  if (bottle) wait(rand(1, 3) * MIN, arrive);
  sWait(isB612() ? rand(18, 35) * 1000 : rand(35, 70) * 1000, sArrive);
})();
