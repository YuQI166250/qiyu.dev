// 无人岛（/island/）客户端脚本：加载加密的 vault.json，使用 Web Crypto (PBKDF2 + AES-256-GCM) 在浏览器本地解密并渲染私密文章。
(() => {
  'use strict';

  const VAULT_URL = '/island/vault.json';
  const KEY_STORE = 'qiyu-island-key';
  const ICON = {
    date: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4.5" width="14" height="12" rx="2"/><path d="M3 8.5h14M7 2.8v3.4M13 2.8v3.4"/></svg>',
    category: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.8 5.6c0-.9.7-1.6 1.6-1.6h3.4l1.6 2h6.2c.9 0 1.6.7 1.6 1.6v7c0 .9-.7 1.6-1.6 1.6H4.4c-.9 0-1.6-.7-1.6-1.6Z"/></svg>',
    tag: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.2 3.2h6.2l7.4 7.4-6.2 6.2-7.4-7.4Z"/><circle cx="6.8" cy="6.8" r="1.2"/></svg>',
    toc: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5.5h9.5M7 10h9.5M7 14.5h9.5"/><circle cx="3.8" cy="5.5" r=".6"/><circle cx="3.8" cy="10" r=".6"/><circle cx="3.8" cy="14.5" r=".6"/></svg>',
  };

  const gate = document.getElementById('island-gate');
  const form = document.getElementById('island-form');
  const passInput = document.getElementById('island-pass');
  const eyeBtn = document.getElementById('island-eye');
  const rememberBox = document.getElementById('island-remember');
  const openBtn = document.getElementById('island-open-btn');
  const msgEl = document.getElementById('island-msg');
  const emptyEl = document.getElementById('island-empty');
  const app = document.getElementById('island-app');
  const shell = document.getElementById('island-shell');
  if (!gate || !form || !app) return;

  let vaultEnvelope = null;
  let vaultData = null;
  let searchQuery = '';
  let activeTocObserver = null;
  let lightbox = null;
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const light = (on) => window.IslandScene?.light(on);

  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const setMsg = (text, tone = '') => {
    msgEl.textContent = text;
    if (tone) msgEl.dataset.tone = tone;
    else delete msgEl.dataset.tone;
  };

  const base64ToBytes = (b64) => {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };

  async function deriveAndDecrypt(envelope, pass) {
    const raw = base64ToBytes(envelope.data);
    const salt = raw.slice(0, 16);
    const iv = raw.slice(16, 28);
    const cipher = raw.slice(28);
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: Number(envelope.iter) || 300000, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt'],
    );
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipher);
    return JSON.parse(new TextDecoder().decode(plain));
  }

  const getSavedKey = () => {
    try {
      return sessionStorage.getItem(KEY_STORE) || localStorage.getItem(KEY_STORE) || '';
    } catch {
      return '';
    }
  };
  const saveKey = (pass, persist) => {
    try {
      if (persist) {
        localStorage.setItem(KEY_STORE, pass);
        sessionStorage.removeItem(KEY_STORE);
      } else {
        sessionStorage.setItem(KEY_STORE, pass);
        localStorage.removeItem(KEY_STORE);
      }
    } catch { /* ignore quota / privacy mode errors */ }
  };
  const clearSavedKey = () => {
    try {
      localStorage.removeItem(KEY_STORE);
      sessionStorage.removeItem(KEY_STORE);
    } catch { /* ignore */ }
  };

  const countBy = (posts, key) => {
    const map = new Map();
    for (const p of posts) {
      for (const v of [].concat(p[key] || [])) {
        map.set(v, (map.get(v) || []).concat(p));
      }
    }
    return [...map].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'zh'));
  };

  const parseRoute = () => {
    const raw = (location.hash || '').replace(/^#/, '');
    if (!raw || raw === 'all') return { view: 'all', value: '' };
    if (raw === 'archive') return { view: 'archive', value: '' };
    if (raw === 'visitors') return { view: 'visitors', value: '' };
    const m = /^(post|cat|tag)=(.+)$/.exec(raw);
    if (!m) return { view: 'all', value: '' };
    try {
      return { view: m[1], value: decodeURIComponent(m[2]) };
    } catch {
      return { view: m[1], value: m[2] };
    }
  };

  const metaLine = (p) => {
    const tags = Array.isArray(p.tags) ? p.tags : [];
    return `${ICON.date}<time datetime="${esc(p.date)}">${esc(p.date)}</time>`
      + `<span class="dot" aria-hidden="true">·</span>${ICON.category}<a href="#cat=${encodeURIComponent(p.category)}">${esc(p.category)}</a>`
      + (tags.length ? `<span class="dot" aria-hidden="true">·</span>${ICON.tag}<span class="post-tags">${tags.map((t) => `<a href="#tag=${encodeURIComponent(t)}">${esc(t)}</a>`).join(' / ')}</span>` : '');
  };

  const copyText = (text, btn, defaultLabel) => {
    const done = (ok) => {
      btn.textContent = ok ? '已复制' : '复制失败';
      setTimeout(() => { btn.textContent = defaultLabel; }, 1600);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
    else done(false);
  };

  const ensureLightbox = () => {
    if (lightbox || typeof HTMLDialogElement !== 'function') return lightbox;
    lightbox = document.createElement('dialog');
    lightbox.className = 'lightbox';
    lightbox.setAttribute('aria-label', '查看大图');
    lightbox.innerHTML = `<button class="lightbox-close" type="button" aria-label="关闭大图">
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/></svg>
    </button>
    <figure class="lightbox-frame"><img alt=""><figcaption class="lightbox-caption" hidden></figcaption></figure>`;
    document.body.appendChild(lightbox);
    let closing = 0;
    const close = () => {
      if (!lightbox.open || closing) return;
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { lightbox.close(); return; }
      lightbox.classList.add('is-closing');
      closing = setTimeout(() => { closing = 0; lightbox.close(); }, 220);
    };
    lightbox.addEventListener('click', (e) => { if (!e.target.closest('.lightbox-caption')) close(); });
    lightbox.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
    lightbox.addEventListener('close', () => { clearTimeout(closing); closing = 0; lightbox.classList.remove('is-closing'); });
    return lightbox;
  };

  const disconnectToc = () => {
    if (activeTocObserver) {
      activeTocObserver.disconnect();
      activeTocObserver = null;
    }
  };

  const bindArticleEnhancements = (articleEl) => {
    // 代码块复制按钮
    articleEl.querySelectorAll('.prose pre').forEach((pre) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'code-copy';
      btn.textContent = '复制';
      btn.setAttribute('aria-label', '复制代码');
      const getText = () => [...pre.querySelectorAll('.line')].map((line) => line.textContent).join('\n') || pre.textContent;
      btn.addEventListener('click', () => copyText(getText(), btn, '复制'));
      pre.appendChild(btn);
    });

    // 复制「带回公开海边」命令
    articleEl.querySelectorAll('.island-copy-cmd').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.dataset.cmd || '', btn, '复制命令'));
    });

    // 图片点击放大
    const imgs = articleEl.querySelectorAll('.prose img');
    if (imgs.length) {
      const box = ensureLightbox();
      if (box) {
        const big = box.querySelector('img');
        const cap = box.querySelector('.lightbox-caption');
        imgs.forEach((el) => {
          el.addEventListener('click', () => {
            big.src = el.currentSrc || el.src;
            big.alt = el.alt;
            cap.textContent = el.alt;
            cap.hidden = !el.alt;
            box.classList.remove('is-closing');
            box.showModal();
          });
        });
      }
    }

    // 目录点击在岛内平滑滚到对应小节，不破坏 #post=... 路由
    app.querySelectorAll('.toc a, .toc-mobile a').forEach((a) => {
      a.addEventListener('click', (e) => {
        const id = decodeURIComponent((a.getAttribute('href') || '').replace(/^#/, ''));
        const target = articleEl.querySelector(`[id="${CSS.escape(id)}"]`);
        if (target) {
          e.preventDefault();
          target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
        }
      });
    });

    // 目录高亮
    disconnectToc();
    const tocLinks = [...app.querySelectorAll('.toc a')];
    const heads = tocLinks
      .map((a) => articleEl.querySelector(`[id="${CSS.escape(decodeURIComponent((a.getAttribute('href') || '').replace(/^#/, '')))}"]`))
      .filter(Boolean);
    if (heads.length && 'IntersectionObserver' in window) {
      const visible = new Set();
      const pick = () => {
        let current = heads.find((h) => visible.has(h));
        if (!current) current = [...heads].reverse().find((h) => h.getBoundingClientRect().top < 0) || heads[0];
        tocLinks.forEach((a, idx) => a.classList.toggle('is-active', heads[idx] === current));
      };
      activeTocObserver = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target);
          else visible.delete(entry.target);
        }
        pick();
      }, { rootMargin: '0px 0px -55% 0px' });
      heads.forEach((h) => activeTocObserver.observe(h));
    }
  };

  const leaveIsland = () => {
    disconnectToc();
    closeVisitors();
    clearSavedKey();
    vaultData = null;
    searchQuery = '';
    light(false);
    document.body.classList.remove('is-reading');
    window.scrollTo(0, 0);
    app.innerHTML = '';
    app.hidden = true;
    gate.hidden = false;
    passInput.value = '';
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    gate.classList.remove('is-opening');
    setMsg('灯塔熄了，这台设备上的钥匙也清掉了。', 'ok');
    passInput.focus({ preventScroll: true });
  };

  const filterPosts = (posts, route) => {
    let list = posts;
    if (route.view === 'cat') list = list.filter((p) => p.category === route.value);
    else if (route.view === 'tag') list = list.filter((p) => (p.tags || []).includes(route.value));
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      const words = q.split(/\s+/).filter(Boolean);
      list = list.filter((p) => {
        const hay = `${p.title} ${p.category} ${(p.tags || []).join(' ')} ${p.summary} ${p.text || ''}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      });
    }
    return list;
  };

  const bookButton = () => (vaultData.visitorKey ? `<a class="island-book-btn" href="#visitors">
        <span><strong>小世界访客簿</strong><small>看看最近谁来过</small></span>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h12M11 5l5 5-5 5"/></svg>
      </a>` : '');

  // 上岸后的第一屏：按现在几点说一句话，再数数这座岛有多少天了
  const greeting = () => {
    const h = new Date().getHours();
    if (h < 5) return '很晚了，海浪还醒着。';
    if (h < 9) return '外面天亮了，岛上还给你留着灯。';
    if (h < 17) return '外面是白天，岛上一直是夜里。';
    if (h < 21) return '天黑了，灯塔给你亮着。';
    return '今晚的海在发光，坐一会儿吧。';
  };
  const renderShore = (posts) => {
    const first = posts.map((p) => String(p.date || '')).filter(Boolean).sort()[0];
    const days = first ? Math.max(1, Math.floor((Date.now() - new Date(`${first}T00:00:00+08:00`)) / 864e5) + 1) : 1;
    return `<section class="isle-shore">
      <h1 class="isle-title">QIYU的无人小岛</h1>
      <p class="isle-sub">${greeting()}</p>
      <p class="isle-days">上岛第 <b>${days}</b> 天，写了 <b>${posts.length}</b> 篇</p>
    </section>`;
  };

  const renderDeck = (posts, route) => {
    const on = (yes) => (yes ? ' class="is-active"' : '');
    const tags = countBy(posts, 'tags');
    return `<nav class="isle-deck" aria-label="岛上导航">
      <div class="isle-tools">
        <a class="island-tab${route.view === 'archive' ? '' : ' is-active'}" href="#all">文章</a>
        <a class="island-tab${route.view === 'archive' ? ' is-active' : ''}" href="#archive">归档</a>
        <div class="island-search-wrap">
          <label class="sr-only" for="island-search">搜索岛上的字</label>
          <input type="search" id="island-search" class="island-input island-input-compact" placeholder="搜索岛上的字" value="${esc(searchQuery)}" autocomplete="off">
        </div>
        <button type="button" class="island-btn" id="island-lock-btn">熄灯离岛</button>
      </div>
      ${bookButton()}
      <ul class="isle-chips" aria-label="分类和标签">
        ${countBy(posts, 'category').map(([c, ps]) => `<li><a${on(route.view === 'cat' && route.value === c)} href="#cat=${encodeURIComponent(c)}">${esc(c)}<small>${ps.length}</small></a></li>`).join('')}
        ${tags.slice(0, 18).map(([t, ps], i) => `<li${i >= 3 && !(route.view === 'tag' && route.value === t) ? ' class="is-more"' : ''}><a${on(route.view === 'tag' && route.value === t)} href="#tag=${encodeURIComponent(t)}"># ${esc(t)}<small>${ps.length}</small></a></li>`).join('')}
        ${tags.length > 3 ? '<li><button type="button" id="isle-more" aria-expanded="false">更多标签</button></li>' : ''}
      </ul>
    </nav>`;
  };

  const renderMainList = (posts, route) => {
    const filtered = filterPosts(posts, route);
    const filterPieces = [];
    if (route.view === 'cat') filterPieces.push(`分类「<strong>${esc(route.value)}</strong>」`);
    if (route.view === 'tag') filterPieces.push(`标签「<strong>#${esc(route.value)}</strong>」`);
    if (searchQuery.trim()) filterPieces.push(`搜索「<strong>${esc(searchQuery.trim())}</strong>」`);
    const filterBar = filterPieces.length
      ? `<div class="island-filter-bar">
          <span>正在看：${filterPieces.join(' · ')}（${filtered.length} 篇）</span>
          <button type="button" class="island-btn" id="island-clear-filter">清除筛选</button>
        </div>`
      : '';
    if (!filtered.length) {
      return `${filterBar}<div class="isle-panel isle-note"><p>${posts.length ? '没有找到这样的文章。' : '岛上还空着，往本机 private/posts/ 里放一篇 Markdown 再打包吧。'}</p></div>`;
    }
    return `${filterBar}<div class="isle-entries">${filtered.map((p) => {
      const [y, m, d] = String(p.date || '').split('-');
      return `<article class="isle-entry${p.pin ? ' is-pinned' : ''}">
      <time class="isle-date" datetime="${esc(p.date)}"><b>${esc(m)}.${esc(d)}</b>${esc(y)}</time>
      <div class="isle-entry-body">
        <h2><a href="#post=${encodeURIComponent(p.slug)}">${esc(p.title)}</a></h2>
        <p class="isle-entry-text">${esc(p.summary)}</p>
        <p class="isle-entry-foot">${p.pin ? '<span class="isle-pin">置顶</span>' : ''}${p.draft ? '<span>草稿</span>' : ''}<a href="#cat=${encodeURIComponent(p.category)}">${esc(p.category)}</a><span>${Number(p.words) || 0} 字</span></p>
      </div>
      ${p.cover ? `<img class="isle-entry-cover" src="${esc(p.cover)}" alt="" loading="lazy" decoding="async">` : ''}
    </article>`;
    }).join('\n')}</div>`;
  };

  const renderArchive = (posts) => {
    const filtered = filterPosts(posts, { view: 'archive', value: '' });
    if (!filtered.length) {
      return '<div class="isle-panel isle-note"><p>没有找到这样的文章。</p></div>';
    }
    const years = countBy(filtered.map((p) => ({ ...p, year: String(p.date || '').slice(0, 4) || '未标注' })), 'year')
      .sort((a, b) => b[0].localeCompare(a[0]));
    return `<div class="isle-panel">
      <h2 class="page-title">归档</h2>
      <p class="page-sub">一共 ${filtered.length} 篇，写给自己慢慢看。</p>
      ${years.map(([y, ps]) => `<h3 class="archive-year">${esc(y)}</h3>
        <ul class="archive-list">${ps.map((p) => `<li><time datetime="${esc(p.date)}">${esc(String(p.date || '').slice(5))}</time><a href="#post=${encodeURIComponent(p.slug)}">${p.draft ? '[草稿] ' : ''}${esc(p.title)}</a></li>`).join('')}</ul>`).join('\n')}
    </div>`;
  };

  const renderArticle = (posts, slug) => {
    const idx = posts.findIndex((p) => p.slug === slug);
    if (idx < 0) {
      return `<div class="isle-panel isle-note">
        <p>没找到这篇文章，可能已经被带回公开海边或移出了。</p>
        <p><a class="island-back-link" href="#all">← 返回小岛</a></p>
      </div>`;
    }
    const p = posts[idx];
    const newer = posts[idx - 1];
    const older = posts[idx + 1];
    const toc = p.toc || [];
    const mobileToc = toc.length >= 2
      ? `<details class="toc-mobile">
          <summary>${ICON.toc}<span>本文目录</span><svg class="toc-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4"/></svg></summary>
          <ol>${toc.map((t) => `<li class="toc-l${t.level}"><a href="#${esc(t.id)}">${esc(t.text)}</a></li>`).join('')}</ol>
        </details>`
      : '';
    const cmd = `node scripts/publish-from-island.mjs ${p.slug}`;
    return `<article class="isle-panel isle-article" id="island-article">
      <a class="island-back-link" href="#all">← 返回小岛</a>
      <header class="post-header">
        ${p.draft ? '<span class="isle-pin">草稿</span>' : ''}
        <h1 class="post-title">${esc(p.title)}</h1>
        <p class="post-meta">${metaLine(p)}</p>
        <p class="post-stats">约 ${Number(p.words) || 0} 字<span class="dot" aria-hidden="true"> · </span>读完大约 ${Math.max(1, Math.round((Number(p.words) || 0) / 400))} 分钟${p.updated ? `<span class="dot" aria-hidden="true"> · </span>更新于 <time datetime="${esc(p.updated)}">${esc(p.updated)}</time>` : ''}</p>
      </header>
      ${p.cover ? `<img class="post-hero" src="${esc(p.cover)}" alt="" loading="lazy" decoding="async">` : ''}
      ${mobileToc}
      <div class="prose">
        ${p.html}
      </div>
      <div class="island-publish-box">
        <div class="island-publish-text">
          <strong>觉得这篇可以带回海边了？</strong>
          <span>在本机运行这行命令即可发布到公开博客（加 <code>--copy</code> 可在岛上保留原稿）：</span><br>
          <code>${esc(cmd)}</code>
        </div>
        <button type="button" class="copy-link island-copy-cmd" data-cmd="${esc(cmd)}">复制命令</button>
      </div>
      ${older || newer ? `<nav class="post-nav" aria-label="上一篇和下一篇">
        ${older ? `<a class="post-nav-prev" href="#post=${encodeURIComponent(older.slug)}"><span>上一篇</span>${esc(older.title)}</a>` : '<span></span>'}
        ${newer ? `<a class="post-nav-next" href="#post=${encodeURIComponent(newer.slug)}"><span>下一篇</span>${esc(newer.title)}</a>` : '<span></span>'}
      </nav>` : ''}
    </article>`;
  };

  // ---------- 访客簿：点开时才下载页面脚本和加密的访问数据，用锁在岛里的私钥解开 ----------
  const VISITORS_URL = '/island/visitors.json';
  let book = null;
  let bookTimer = 0;
  const closeVisitors = () => {
    clearInterval(bookTimer);
    book?.destroy();
    book = null;
  };
  const loadOnce = (tag, attrs) => new Promise((resolve, reject) => {
    const old = document.querySelector(`[data-visitor-book="${tag}"]`);
    if (old) { resolve(); return; }
    const node = Object.assign(document.createElement(tag), attrs);
    node.onload = () => { node.dataset.visitorBook = tag; resolve(); };
    node.onerror = () => { node.remove(); reject(new Error(tag)); };
    document.head.append(node);
  });
  async function openVisitors() {
    const res = await fetch(VISITORS_URL, { cache: 'no-store' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(String(res.status));
    const raw = base64ToBytes((await res.json()).data);
    const epk = raw.slice(0, 65);
    const curve = { name: 'ECDH', namedCurve: 'P-256' };
    const secret = await crypto.subtle.importKey('jwk', vaultData.visitorKey, curve, false, ['deriveBits']);
    const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', epk, curve, false, []) }, secret, 256);
    const base = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: epk, info: new TextEncoder().encode('qiyu-visitors') }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(65, 77) }, key, raw.slice(77));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  const renderVisitors = async () => {
    app.innerHTML = `<div class="island-visitors">
      <div class="island-visitors-bar">
        <a class="island-back-link" href="#all">← 返回小岛</a>
        <button type="button" class="island-btn" id="island-lock-btn">熄灯离岛</button>
      </div>
      <div id="visitor-book"><div class="isle-panel isle-note" role="status"><p>正在翻开访客簿…</p></div></div>
    </div>`;
    app.querySelector('#island-lock-btn').addEventListener('click', leaveIsland);
    const host = app.querySelector('#visitor-book');
    const note = (text) => { const box = document.createElement('div'); box.className = 'isle-panel isle-note'; box.append(Object.assign(document.createElement('p'), { textContent: text })); host.replaceChildren(box); };
    try {
      const [data] = await Promise.all([openVisitors(), loadOnce('link', { rel: 'stylesheet', href: shell.dataset.bookCss }), loadOnce('script', { src: shell.dataset.bookJs })]);
      if (!host.isConnected) return;
      if (!data) { note('还没有访问数据。网站下次自动更新后就会出现，每 2 小时更新一次。'); return; }
      book = window.VisitorBook(host, data);
      bookTimer = setInterval(async () => {
        if (document.hidden) return;
        try { const fresh = await openVisitors(); if (fresh && book && host.isConnected) book.update(fresh); } catch { /* 下次再试 */ }
      }, 10 * 60 * 1000);
    } catch {
      if (host.isConnected) note('访客簿没打开，可能是网络不好，刷新一下再试试。');
    }
  };

  const renderApp = (scrollToTop = false) => {
    if (!vaultData) return;
    disconnectToc();
    closeVisitors();
    const posts = Array.isArray(vaultData.posts) ? vaultData.posts : [];
    const route = parseRoute();
    if (route.view === 'visitors' && vaultData.visitorKey) {
      document.body.classList.add('is-reading');
      renderVisitors();
      if (scrollToTop) scrollToShell();
      return;
    }
    const activePost = route.view === 'post' ? posts.find((p) => p.slug === route.value) || null : null;

    if (route.view === 'post') {
      const toc = activePost?.toc || [];
      const side = toc.length >= 2 ? `<nav class="isle-toc toc" aria-label="本文目录">
          <h2>目录</h2>
          <ol>${toc.map((t) => `<li class="toc-l${t.level}"><a href="#${esc(t.id)}">${esc(t.text)}</a></li>`).join('')}</ol>
        </nav>` : '';
      app.innerHTML = `<div class="isle-reading${side ? ' has-toc' : ''}">${renderArticle(posts, route.value)}${side}</div>`;
    } else {
      app.innerHTML = `${renderShore(posts)}${renderDeck(posts, route)}
        <div class="island-main">${route.view === 'archive' ? renderArchive(posts) : renderMainList(posts, route)}</div>`;
    }

    document.body.classList.toggle('is-reading', route.view === 'post');
    app.querySelector('#isle-more')?.addEventListener('click', (e) => {
      const open = app.querySelector('.isle-chips').classList.toggle('is-open');
      e.target.setAttribute('aria-expanded', String(open));
      e.target.textContent = open ? '收起' : '更多标签';
    });
    app.querySelector('#island-lock-btn')?.addEventListener('click', leaveIsland);
    app.querySelector('#island-clear-filter')?.addEventListener('click', () => {
      searchQuery = '';
      if (route.view === 'cat' || route.view === 'tag') location.hash = '#all';
      else renderApp(false);
    });

    const searchInput = app.querySelector('#island-search');
    if (searchInput) {
      searchInput.addEventListener('input', () => {
        searchQuery = searchInput.value;
        const caret = searchInput.selectionStart;
        const mainEl = app.querySelector('.island-main');
        const curRoute = parseRoute();
        if (curRoute.view === 'post') {
          location.hash = '#all';
          return;
        }
        if (mainEl) {
          mainEl.innerHTML = curRoute.view === 'archive' ? renderArchive(posts) : renderMainList(posts, curRoute);
          mainEl.querySelector('#island-clear-filter')?.addEventListener('click', () => {
            searchQuery = '';
            renderApp(false);
          });
        }
        if (typeof caret === 'number') searchInput.setSelectionRange(caret, caret);
      });
    }

    const articleEl = app.querySelector('#island-article');
    if (articleEl) bindArticleEnhancements(articleEl);

    if (scrollToTop) scrollToShell();
    onScroll();
  };

  // 往下滑以后：播放器收成小圆点，右下角出现「回到顶部」
  const backTop = Object.assign(document.createElement('button'), { type: 'button', className: 'back-top', tabIndex: -1, innerHTML: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>' });
  backTop.setAttribute('aria-label', '回到顶部');
  backTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' }));
  document.body.append(backTop);
  const onScroll = () => {
    const down = scrollY > innerHeight * 0.4;
    document.documentElement.classList.toggle('past-hero', down || document.body.classList.contains('is-reading'));
    backTop.classList.toggle('is-shown', down);
    backTop.tabIndex = down ? 0 : -1;
  };
  addEventListener('scroll', onScroll, { passive: true });

  // 换一篇文章、回到列表：文章和访客簿从头看，筛选和归档停在那一排按钮
  const scrollToShell = () => {
    const deck = parseRoute().view !== 'all' && app.querySelector('.isle-deck');
    const top = deck ? deck.getBoundingClientRect().top + scrollY - 20 : 0;
    window.scrollTo({ top, behavior: 'instant' });
  };

  const openIsland = async (data, quick) => {
    vaultData = data;
    passInput.value = '';
    setMsg('');
    light(true);
    if (!quick && !calm()) { // 先让灯塔亮起来，再上岸
      gate.classList.add('is-opening');
      await new Promise((done) => { setTimeout(done, 1150); });
      if (!vaultData) return;
    }
    gate.hidden = true;
    gate.classList.remove('is-opening');
    app.hidden = false;
    app.classList.add('is-landing');
    setTimeout(() => app.classList.remove('is-landing'), 1600);
    window.scrollTo(0, 0);
    renderApp(false);
  };

  const shakeGate = () => {
    gate.classList.remove('is-shaking');
    void gate.offsetWidth;
    gate.classList.add('is-shaking');
  };

  // 显示/隐藏钥匙
  eyeBtn?.addEventListener('click', () => {
    const shown = eyeBtn.getAttribute('aria-pressed') === 'true';
    eyeBtn.setAttribute('aria-pressed', String(!shown));
    passInput.type = shown ? 'password' : 'text';
    passInput.focus({ preventScroll: true });
  });

  // 路由切换
  window.addEventListener('hashchange', () => {
    if (vaultData) renderApp(true);
  });

  // 提交解锁
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!vaultEnvelope) return;
    const pass = passInput.value.trim();
    if (!pass) {
      setMsg('请先输入登岛钥匙。', 'error');
      passInput.focus();
      return;
    }
    openBtn.disabled = true;
    openBtn.textContent = '正在点灯…';
    setMsg('');
    try {
      const data = await deriveAndDecrypt(vaultEnvelope, pass);
      saveKey(pass, rememberBox.checked);
      openIsland(data, false);
    } catch {
      setMsg('灯闪了一下又灭了，钥匙不对，再试试？', 'error');
      window.IslandScene?.flicker();
      shakeGate();
      passInput.focus();
      passInput.select();
    } finally {
      openBtn.disabled = false;
      openBtn.textContent = '点亮灯塔';
    }
  });

  // 启动：拉取密文并尝试用已保存的钥匙静默登岛
  async function boot() {
    if (!window.crypto?.subtle) {
      form.hidden = true;
      setMsg('');
      emptyEl.hidden = false;
      emptyEl.innerHTML = '<p>当前浏览器环境不支持本地解密。</p><p class="island-empty-hint">请通过 <code>https://</code> 或 <code>http://127.0.0.1</code> 打开无人岛。</p>';
      return;
    }
    try {
      const res = await fetch(VAULT_URL, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      if (!json || typeof json.data !== 'string' || !json.data) throw new Error('empty');
      vaultEnvelope = json;
    } catch {
      form.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    const saved = getSavedKey();
    if (saved) {
      openBtn.disabled = true;
      setMsg('正在用本机保存的钥匙点灯…');
      try {
        const data = await deriveAndDecrypt(vaultEnvelope, saved);
        openIsland(data, true);
        return;
      } catch {
        clearSavedKey();
        setMsg('保存的钥匙已失效，请重新输入。', 'error');
      } finally {
        openBtn.disabled = false;
      }
    }
  }

  boot();
})();
