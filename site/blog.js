// 博客的小互动：站内搜索、文章目录高亮、复制、图片放大、滚动后的顶栏、评论区。
// 搜索索引 search.json 由 scripts/build-blog.mjs 生成，第一次聚焦搜索框时才下载。
(() => {
  'use strict';

  // ---------- 页脚年份：网站从 2026 年开始，跨年后自动显示「2026–今年」 ----------
  {
    const footer = document.querySelector('.footer-copy');
    const year = new Date().getFullYear();
    if (footer && year > 2026 && footer.firstChild?.nodeType === 3) {
      footer.firstChild.nodeValue = footer.firstChild.nodeValue.replace('© 2026', `© 2026–${year}`);
    }
  }

  // ---------- 站内搜索（标题区和顶栏各有一个搜索框，共用同一份索引） ----------
  let index = null, loading = null;
  const load = () => loading || (loading = fetch('/search.json')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))))
    .then((data) => { index = data; return data; })
    .catch(() => { loading = null; return null; }));

  const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const mark = (text, words) => {
    if (!words.length) return escape(text);
    const pattern = [...new Set(words)].sort((a, b) => b.length - a.length)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const re = new RegExp(pattern, 'gi');
    let out = '', last = 0;
    for (const m of text.matchAll(re)) {
      out += escape(text.slice(last, m.index)) + `<mark>${escape(m[0])}</mark>`;
      last = m.index + m[0].length;
    }
    return out + escape(text.slice(last));
  };
  // 摘一小段包含关键词的正文；没有命中正文时用摘要
  const snippet = (post, words) => {
    const lower = post.text.toLowerCase();
    const at = Math.min(...words.map((w) => lower.indexOf(w)).filter((i) => i >= 0));
    if (!Number.isFinite(at)) return post.summary;
    const from = Math.max(0, at - 24);
    return (from ? '…' : '') + post.text.slice(from, from + 90) + '…';
  };

  function search(query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return index.map((post) => {
      const title = post.title.toLowerCase(), meta = [post.category, ...post.tags].join(' ').toLowerCase();
      const body = (post.summary + ' ' + post.text).toLowerCase();
      let score = 0;
      for (const w of words) {
        if (title.includes(w)) score += 10;
        else if (meta.includes(w)) score += 5;
        else if (body.includes(w)) score += 1;
        else return null; // 每个词都要出现
      }
      return { post, score };
    }).filter(Boolean).sort((a, b) => b.score - a.score || b.post.date.localeCompare(a.post.date)).slice(0, 8)
      .map(({ post }) => ({ post, words }));
  }

  // ---------- 搜索彩蛋：输入「圣诞快乐」跳出小礼物盒 ----------
  // 节日过后自动收起（和 gifts/christmas/config.js 的 closeAfter 保持一致）
  const GIFT_URL = '/gifts/christmas/';
  const GIFT_UNTIL = Date.parse('2027-01-01T00:00:00+08:00');
  const isGiftQuery = (q) => Date.now() < GIFT_UNTIL && q.trim().replace(/[！!。.,，、?\s]/g, '') === '圣诞快乐';
  let giftDialog = null;
  function showGiftBox() {
    if (!giftDialog) {
      if (typeof HTMLDialogElement !== 'function') { location.href = GIFT_URL; return; }
      giftDialog = document.createElement('dialog');
      giftDialog.className = 'gift-surprise';
      giftDialog.setAttribute('aria-labelledby', 'gift-surprise-title');
      giftDialog.innerHTML = `<div class="gift-card" tabindex="-1">
        <button class="gift-close" type="button" aria-label="收起小礼物">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg>
        </button>
        <a class="gift-trigger" href="${GIFT_URL}">
          <span class="gift-box-art" aria-hidden="true">
            <svg viewBox="0 0 120 120">
              <defs>
                <radialGradient id="gift-aura" cx="50%" cy="54%" r="48%">
                  <stop offset="0%" stop-color="#f6c466" stop-opacity=".42"/>
                  <stop offset="100%" stop-color="#f6c466" stop-opacity="0"/>
                </radialGradient>
                <linearGradient id="gift-box-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="#fffaf0"/>
                  <stop offset="100%" stop-color="#f2dec0"/>
                </linearGradient>
                <linearGradient id="gift-ribbon" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stop-color="#cf5d47"/>
                  <stop offset="100%" stop-color="#a13929"/>
                </linearGradient>
              </defs>
              <circle cx="60" cy="64" r="52" fill="url(#gift-aura)"/>
              <ellipse cx="60" cy="100" rx="31" ry="5.5" fill="rgb(29 75 107 / .14)"/>
              <g class="gift-stars">
                <path d="M22 36l1.8 4.4L28 42l-4.2 1.6L22 48l-1.8-4.4L16 42l4.2-1.6Z" fill="#f3c63f"/>
                <path d="M98 30l1.4 3.4 3.4 1.4-3.4 1.4L98 39.6l-1.4-3.4-3.4-1.4 3.4-1.4Z" fill="#f3c63f"/>
                <circle cx="96" cy="76" r="2.2" fill="#f6c466"/>
                <circle cx="24" cy="78" r="1.8" fill="#e48a6c"/>
              </g>
              <g class="gift-body">
                <rect x="28" y="54" width="64" height="44" rx="8" fill="url(#gift-box-fill)" stroke="#d9bc92" stroke-width="1.5"/>
                <rect x="54" y="54" width="12" height="44" fill="url(#gift-ribbon)"/>
                <path d="M28 60h64" stroke="rgb(161 57 41 / .12)" stroke-width="4"/>
              </g>
              <g class="gift-lid">
                <rect x="23" y="40" width="74" height="16" rx="6" fill="#fffdf8" stroke="#d9bc92" stroke-width="1.5"/>
                <rect x="54" y="40" width="12" height="16" fill="url(#gift-ribbon)"/>
                <path d="M60 40c-9-15-24-12-22-2 1.6 7.5 14 6 22 2Z" fill="url(#gift-ribbon)"/>
                <path d="M60 40c9-15 24-12 22-2-1.6 7.5-14 6-22 2Z" fill="url(#gift-ribbon)"/>
                <circle cx="60" cy="40" r="4.5" fill="#e06c55"/>
              </g>
            </svg>
          </span>
          <span class="gift-kicker">✦ 叮咚 · 隐藏惊喜 ✦</span>
          <strong class="gift-title" id="gift-surprise-title">发现一份圣诞小包裹</strong>
          <span class="gift-desc">从海边悄悄漂来的节日礼物，<br>点一下小盒子拆开看看</span>
          <span class="gift-cta">打开礼物 <span aria-hidden="true">→</span></span>
        </a>
      </div>`;
      document.body.appendChild(giftDialog);
      let closing = 0;
      const close = () => {
        if (!giftDialog.open || closing) return;
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) { giftDialog.close(); return; }
        giftDialog.classList.add('is-closing');
        closing = setTimeout(() => { closing = 0; giftDialog.close(); }, 240);
      };
      giftDialog.querySelector('.gift-close').addEventListener('click', close);
      giftDialog.addEventListener('click', (e) => { if (e.target === giftDialog) close(); });
      giftDialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
      giftDialog.addEventListener('close', () => { clearTimeout(closing); closing = 0; giftDialog.classList.remove('is-closing'); });
    }
    if (giftDialog.open) return;
    giftDialog.classList.remove('is-closing');
    giftDialog.showModal();
    giftDialog.querySelector('.gift-card').focus({ preventScroll: true });
  }

  function bindSearch(form) {
    const input = form.querySelector('input');
    const panel = form.querySelector('.search-results');
    if (!input || !panel) return;
    let active = -1;
    input.setAttribute('aria-expanded', 'false');
    if (!input.title) input.title = '快捷键：/ 或 Ctrl+K';
    const setOpen = (open) => {
      panel.hidden = !open;
      input.setAttribute('aria-expanded', String(open));
    };

    function render() {
      const query = input.value.trim();
      active = -1;
      if (!query || isGiftQuery(query)) { setOpen(false); panel.innerHTML = ''; return; }
      if (!index) { setOpen(true); panel.innerHTML = '<p>正在翻找……</p>'; return; }
      const results = search(query);
      setOpen(true);
      panel.innerHTML = results.length
        ? results.map(({ post, words }) => `<a href="${post.url}"><strong>${mark(post.title, words)}</strong><span>${mark(snippet(post, words), words)}</span></a>`).join('')
        : '<p>没有找到相关的内容，换个词试试？</p>';
    }

    function move(step) {
      const links = [...panel.querySelectorAll('a')];
      if (!links.length) return;
      links[active]?.classList.remove('is-active');
      active = (active + step + links.length) % links.length;
      links[active].classList.add('is-active');
      links[active].scrollIntoView({ block: 'nearest' });
    }

    input.addEventListener('focus', () => {
      if (isGiftQuery(input.value)) { setOpen(false); return; }
      load().then(() => { if (input.value.trim()) render(); });
    });
    input.addEventListener('input', () => {
      if (isGiftQuery(input.value)) { render(); return; }
      if (index) render(); else { render(); load().then(render); }
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Escape') { setOpen(false); input.blur(); }
      else if (e.key === 'Enter' && !e.isComposing && isGiftQuery(input.value)) {
        e.preventDefault();
        setOpen(false);
        input.blur();
        showGiftBox();
      }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (isGiftQuery(input.value)) {
        setOpen(false);
        input.blur();
        showGiftBox();
        return;
      }
      if (!index && input.value.trim()) {
        await load();
        render();
      }
      const target = panel.querySelector('a.is-active') || panel.querySelector('a');
      if (target) location.href = target.href;
    });
    // 点在搜索框外面时收起结果
    document.addEventListener('pointerdown', (e) => { if (!form.contains(e.target)) setOpen(false); });
    form.addEventListener('focusout', (e) => { if (!form.contains(e.relatedTarget)) setOpen(false); });
  }
  document.querySelectorAll('.site-search').forEach(bindSearch);

  // ---------- 文章目录：高亮正在读的那一节 ----------
  const links = [...document.querySelectorAll('.toc a')];
  const heads = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1)))).filter(Boolean);
  if (heads.length && 'IntersectionObserver' in window) {
    const visible = new Set();
    const pick = () => {
      // 视口里最靠上的标题；都不在视口里时取刚刚滚过去的那个
      let current = heads.find((h) => visible.has(h));
      if (!current) current = [...heads].reverse().find((h) => h.getBoundingClientRect().top < 0) || heads[0];
      links.forEach((a, i) => a.classList.toggle('is-active', heads[i] === current));
    };
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target));
      pick();
    }, { rootMargin: '0px 0px -55% 0px' });
    heads.forEach((h) => io.observe(h));
  }

  // ---------- 复制：代码块右上角、文末的本文链接 ----------
  const copy = (text, button, label) => {
    const done = (ok) => {
      button.textContent = ok ? '已复制' : '复制失败';
      setTimeout(() => { button.textContent = label; }, 1600);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
    else done(false);
  };
  document.querySelectorAll('.prose pre').forEach((pre) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'code-copy';
    button.textContent = '复制';
    button.setAttribute('aria-label', '复制代码');
    // 逐行取文字再拼起来，空行也保留
    const text = () => [...pre.querySelectorAll('.line')].map((line) => line.textContent).join('\n') || pre.textContent;
    button.addEventListener('click', () => copy(text(), button, '复制'));
    pre.appendChild(button);
  });
  document.querySelectorAll('.copy-link').forEach((button) => {
    button.addEventListener('click', () => copy(button.dataset.copy, button, '复制链接'));
  });

  // 「关于我」卡片里的 QQ：没有网页可以打开，点一下把号码复制下来
  document.querySelectorAll('.profile-qq').forEach((button) => {
    const toast = button.querySelector('.qq-toast');
    let timer = 0;
    const show = (text) => {
      toast.textContent = text;
      toast.classList.add('is-shown');
      clearTimeout(timer);
      timer = setTimeout(() => toast.classList.remove('is-shown'), 1800);
    };
    button.addEventListener('click', () => {
      const qq = button.dataset.qq;
      if (navigator.clipboard) navigator.clipboard.writeText(qq).then(() => show(`已复制 QQ：${qq}`), () => show(`QQ：${qq}`));
      else show(`QQ：${qq}`);
    });
  });

  // ---------- 点击文章里的图片放大看 ----------
  const images = document.querySelectorAll('.prose img');
  if (images.length && typeof HTMLDialogElement === 'function') {
    const box = document.createElement('dialog');
    box.className = 'lightbox';
    box.setAttribute('aria-label', '查看大图');
    box.innerHTML = `<button class="lightbox-close" type="button" aria-label="关闭大图">
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg>
    </button>
    <figure class="lightbox-frame"><img alt=""><figcaption class="lightbox-caption" hidden></figcaption></figure>`;
    const big = box.querySelector('img');
    const caption = box.querySelector('.lightbox-caption');
    document.body.appendChild(box);
    let closing = 0;
    const close = () => {
      if (!box.open || closing) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { box.close(); return; }
      box.classList.add('is-closing');
      closing = setTimeout(() => { closing = 0; box.close(); }, 220);
    };
    box.addEventListener('click', (e) => { if (!e.target.closest('.lightbox-caption')) close(); });
    box.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    box.addEventListener('close', () => { clearTimeout(closing); closing = 0; box.classList.remove('is-closing'); });
    images.forEach((el) => el.addEventListener('click', () => {
      big.src = el.currentSrc || el.src;
      big.alt = el.alt;
      caption.textContent = el.alt;
      caption.hidden = !el.alt;
      box.classList.remove('is-closing');
      box.showModal();
    }));
  }

  // ---------- 评论：giscus，滚到评论区附近才加载 ----------
  const comments = document.querySelector('.comments');
  if (comments) {
    // 自定义配色要从 https 加载（giscus 的窗口是 https）；本地 http 预览时用官方主题。黄昏换暖色，夜晚换深色
    const giscusTheme = () => {
      const time = document.documentElement.dataset.time;
      if (location.protocol !== 'https:') return (time === 'night' || time === 'b612') ? 'dark' : 'light';
      const file = { dusk: '/giscus-theme-dusk.css', night: '/giscus-theme-night.css', b612: '/giscus-theme-b612.css' }[time] || '/giscus-theme.css';
      return new URL(file, location.origin).href;
    };
    // 切换海边时间时，已经加载好的评论区跟着换配色
    new MutationObserver(() => {
      const frame = comments.querySelector('iframe.giscus-frame');
      if (frame) frame.contentWindow.postMessage({ giscus: { setConfig: { theme: giscusTheme() } } }, 'https://giscus.app');
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-time'] });
    const load = () => {
      const d = comments.dataset;
      const script = document.createElement('script');
      script.src = 'https://giscus.app/client.js';
      script.async = true;
      script.crossOrigin = 'anonymous';
      Object.entries({
        repo: d.repo, 'repo-id': d.repoId, category: d.category, 'category-id': d.categoryId,
        mapping: 'pathname', strict: '1', 'reactions-enabled': '1', 'emit-metadata': '0',
        'input-position': 'top', lang: 'zh-CN', loading: 'lazy',
        theme: giscusTheme(),
      }).forEach(([key, value]) => script.setAttribute(`data-${key}`, value));
      comments.querySelector('.giscus').appendChild(script);
    };
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) { io.disconnect(); load(); }
      }, { rootMargin: '600px 0px' });
      io.observe(comments);
    } else load();
  }

  // ---------- 首屏下方的小箭头 ----------
  // 点一下整页往下滚，滚到顶栏刚好盖住这个箭头为止（再多盖一点点），头像卡片就出现在屏幕上方
  const cue = document.querySelector('.scroll-cue');
  if (cue) {
    cue.addEventListener('click', (e) => {
      e.preventDefault();
      const top = 54 + 6; // 顶栏高 54px（见 .float-bar-inner），再多盖 6px
      const by = cue.getBoundingClientRect().bottom - top;
      window.scrollTo({ top: window.scrollY + by, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  }

  // ---------- 滚过首屏后出现的顶栏：网站名、当前标题、回到顶部；文章页显示阅读进度 ----------
  const hero = document.querySelector('.intro.hero');
  if (hero) {
    const bar = document.createElement('div');
    bar.className = 'float-bar';
    const isB612Page = document.body.classList.contains('is-b612');
    const homeHref = isB612Page ? '/b612/' : '/';
    const zhTitle = isB612Page ? '的星空小世界' : '的海边小世界';
    bar.innerHTML = `<div class="float-bar-inner shell">
      <a class="float-bar-home" href="${homeHref}">QIYU<span>${zhTitle}</span></a>
      <nav class="float-bar-nav" aria-label="顶栏导航"></nav>
    </div>
    <div class="float-bar-progress" aria-hidden="true"></div>`;
    // 导航和搜索框照搬标题区的那一份，当前页面的高亮也一起带过来
    const mastNav = document.querySelector('.masthead .site-nav');
    if (mastNav) {
      const barNav = bar.querySelector('.float-bar-nav');
      barNav.innerHTML = mastNav.innerHTML;
      // 窄屏顶栏只显示图标：补上 title 与 aria-label，悬停和读屏都能认出每个入口
      barNav.querySelectorAll('a').forEach((a) => {
        const text = a.textContent.trim();
        if (text) { a.title = text; a.setAttribute('aria-label', text); }
      });
    }
    const mastSearch = document.querySelector('.masthead .site-search');
    if (mastSearch) {
      const barSearch = mastSearch.cloneNode(true);
      barSearch.classList.add('float-bar-search');
      barSearch.querySelector('input').value = '';
      barSearch.querySelector('.search-results').hidden = true;
      barSearch.querySelector('.search-results').innerHTML = '';
      bar.querySelector('.float-bar-nav').after(barSearch);
      bindSearch(barSearch);
    }
    // 顶栏右侧：海边页面可随手切换昼夜；B-612 独立页放一个一键回海边的链接
    const timeSwitch = document.querySelector('.time-switch');
    if (isB612Page) {
      const worldLink = document.createElement('a');
      worldLink.className = 'float-bar-theme float-bar-world';
      worldLink.href = '/';
      worldLink.title = '回到海边小世界';
      worldLink.setAttribute('aria-label', '回到海边小世界');
      worldLink.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 11.5c1.8-1.6 3.6-1.6 5.4 0s3.6 1.6 5.4 0 3.6-1.6 4.2-.8M2.5 15c1.8-1.6 3.6-1.6 5.4 0s3.6 1.6 5.4 0 3.6-1.6 4.2-.8"/><circle cx="10" cy="6.2" r="2.6"/></svg>';
      bar.querySelector('.float-bar-inner').appendChild(worldLink);
    } else if (timeSwitch) {
      const themeBtn = document.createElement('button');
      themeBtn.type = 'button';
      themeBtn.className = 'float-bar-theme';
      const ICONS = {
        toNight: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M14.8 12.6A6 6 0 0 1 7.4 5.2a6 6 0 1 0 7.4 7.4Z"/><path d="M14.6 3.4v2.2M13.5 4.5h2.2"/></svg>',
        toDay: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="3.4"/><path d="M10 2.6v1.8M10 15.6v1.8M2.6 10h1.8M15.6 10h1.8M4.8 4.8l1.2 1.2M14 14l1.2 1.2M4.8 15.2 6 14M14 6l1.2-1.2"/></svg>',
      };
      const syncThemeBtn = () => {
        const t = document.documentElement.dataset.time || 'day';
        const cfg = t === 'night'
          ? { icon: ICONS.toDay, label: '切换到白天模式', target: 'day' }
          : { icon: ICONS.toNight, label: '切换到夜晚模式', target: 'night' };
        themeBtn.innerHTML = cfg.icon;
        themeBtn.title = cfg.label;
        themeBtn.setAttribute('aria-label', cfg.label);
        themeBtn.dataset.target = cfg.target;
      };
      themeBtn.addEventListener('click', () => {
        const btn = timeSwitch.querySelector(`button[data-time="${themeBtn.dataset.target}"]`);
        if (btn) btn.click();
      });
      syncThemeBtn();
      new MutationObserver(syncThemeBtn).observe(document.documentElement, { attributes: true, attributeFilter: ['data-time'] });
      bar.querySelector('.float-bar-inner').appendChild(themeBtn);
    }
    bar.inert = true; // 藏起来时不能被 Tab 到
    document.body.appendChild(bar);
    const progress = bar.querySelector('.float-bar-progress');
    const article = document.querySelector('article.post .prose');
    // 右下角的圆形「回到顶部」：电脑和手机都只用这一个
    const backTop = document.createElement('button');
    backTop.type = 'button';
    backTop.className = 'back-top';
    backTop.setAttribute('aria-label', '回到顶部');
    backTop.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
    document.body.appendChild(backTop);
    const toTop = () => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    backTop.addEventListener('click', toTop);
    let ticking = false;
    const update = () => {
      ticking = false;
      // 首屏里的导航一滚出视线就出现（首页内容少、滚不过整个首屏时也能看到）
      const shown = (mastNav || hero).getBoundingClientRect().bottom < 0;
      bar.classList.toggle('is-shown', shown);
      document.documentElement.classList.toggle('past-hero', shown); // 左下角的「听听海」播放器据此收成一个圆按钮
      bar.inert = !shown;
      backTop.classList.toggle('is-shown', shown);
      backTop.tabIndex = shown ? 0 : -1;
      if (article) {
        const r = article.getBoundingClientRect();
        const ratio = Math.min(1, Math.max(0, (innerHeight * 0.4 - r.top) / r.height));
        progress.style.transform = `scaleX(${ratio})`;
      } else if (isB612Page) {
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - innerHeight);
        const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
        progress.style.transform = `scaleX(${ratio})`;
      }
    };
    addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    addEventListener('resize', update);
    update();
  }

  // ---------- 快捷搜索：按 / 或 Ctrl/Cmd + K 直接聚焦当前可见的搜索框 ----------
  document.addEventListener('keydown', (e) => {
    if (e.isComposing || e.defaultPrevented) return;
    const isCmdK = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k';
    const isSlash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (!isCmdK && !isSlash) return;
    const tag = document.activeElement?.tagName;
    if (isSlash && (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || document.activeElement?.isContentEditable)) return;
    const barInput = document.querySelector('.float-bar.is-shown .float-bar-search input');
    const mastInput = document.querySelector('.masthead .site-search input');
    const target = (barInput && barInput.offsetParent !== null) ? barInput : mastInput;
    if (!target) return;
    e.preventDefault();
    if (target === mastInput && mastInput.getBoundingClientRect().top < 0) {
      window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    target.focus();
    target.select();
  });

  // ---------- 页脚水彩浪：离开屏幕时暂停 SVG 滤镜动画，省电省 GPU ----------
  const footerSea = document.querySelector('.footer-sea');
  if (footerSea && 'IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      footerSea.classList.toggle('is-offscreen', !entries[entries.length - 1].isIntersecting);
    }, { rootMargin: '120px 0px' }).observe(footerSea);
  }

  // ---------- 秘密小船：海边模式下连点页脚帆船 5 下，驶向无人岛（在岛上再连点 5 下返回首页） ----------
  const boat = document.querySelector('.decor-boat');
  if (boat) {
    let taps = 0;
    let resetTimer = 0;
    let nudgeTimer = 0;
    boat.addEventListener('click', () => {
      if (document.documentElement.dataset.time === 'b612') return;
      taps += 1;
      clearTimeout(resetTimer);
      clearTimeout(nudgeTimer);
      boat.classList.add('is-nudged');
      nudgeTimer = setTimeout(() => boat.classList.remove('is-nudged'), 240);
      if (taps >= 5) {
        taps = 0;
        location.href = location.pathname.startsWith('/island') ? '/' : '/island/';
        return;
      }
      resetTimer = setTimeout(() => { taps = 0; }, 2600);
    });
  }
})();
