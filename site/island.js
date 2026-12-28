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

  const badges = (p) => {
    const items = [];
    if (p.pin) items.push('<span class="island-pill island-pill-pin">置顶</span>');
    if (p.draft) items.push('<span class="island-pill island-pill-draft">草稿</span>');
    return items.length ? `<div class="island-pill-row">${items.join('')}</div>` : '';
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
    clearSavedKey();
    vaultData = null;
    searchQuery = '';
    app.innerHTML = '';
    app.hidden = true;
    gate.hidden = false;
    passInput.value = '';
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    setMsg('已离开小岛，本机钥匙已清除。', 'ok');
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

  const renderSidebar = (posts, route, activePost) => {
    const cats = countBy(posts, 'category');
    const tags = countBy(posts, 'tags');
    const toc = activePost?.toc || [];
    const tocHtml = toc.length >= 2
      ? `<nav class="side-card toc" aria-label="本文目录">
          <h2 class="side-title">${ICON.toc}本文目录</h2>
          <ol>${toc.map((t) => `<li class="toc-l${t.level}"><a href="#${esc(t.id)}">${esc(t.text)}</a></li>`).join('')}</ol>
        </nav>`
      : '';

    const headCard = `<div class="side-card island-head-card">
      <div class="island-head-top">
        <span class="island-badge">仅自己可见</span>
        <button type="button" class="island-btn island-btn-ghost" id="island-lock-btn">离开小岛</button>
      </div>
      <p class="island-brand">无人岛</p>
      <p class="island-stats">共 ${posts.length} 篇私密记录${vaultData.updatedAt ? `<br>最近打包：${esc(vaultData.updatedAt)}` : ''}</p>
      <div class="island-tabs" role="tablist" aria-label="无人岛视图">
        <a class="island-tab${route.view === 'all' || route.view === 'cat' || route.view === 'tag' ? ' is-active' : ''}" href="#all">全部</a>
        <a class="island-tab${route.view === 'archive' ? ' is-active' : ''}" href="#archive">归档</a>
      </div>
      <div class="island-search-wrap">
        <label class="sr-only" for="island-search">搜索岛上的字</label>
        <input type="search" id="island-search" class="island-input island-input-compact" placeholder="搜索岛上的字…" value="${esc(searchQuery)}" autocomplete="off">
      </div>
    </div>`;

    if (activePost && tocHtml) return headCard + tocHtml;

    const catsHtml = cats.length
      ? `<div class="side-card">
          <h2 class="side-title">${ICON.category}分类</h2>
          <ul class="side-list">${cats.map(([c, ps]) => `<li><a class="${route.view === 'cat' && route.value === c ? 'is-active' : ''}" href="#cat=${encodeURIComponent(c)}">${esc(c)}</a><span>${ps.length}</span></li>`).join('')}</ul>
        </div>`
      : '';

    const tagsHtml = tags.length
      ? `<div class="side-card">
          <h2 class="side-title">${ICON.tag}标签</h2>
          <p class="tag-cloud">${tags.slice(0, 18).map(([t, ps]) => `<a class="${route.view === 'tag' && route.value === t ? 'is-active' : ''}" href="#tag=${encodeURIComponent(t)}" data-weight="${Math.min(3, ps.length)}" title="${ps.length} 篇">${esc(t)}</a>`).join('')}</p>
        </div>`
      : '';

    return headCard + catsHtml + tagsHtml;
  };

  const renderMainList = (posts, route) => {
    const filtered = filterPosts(posts, route);
    const filterPieces = [];
    if (route.view === 'cat') filterPieces.push(`分类「<strong>${esc(route.value)}</strong>」`);
    if (route.view === 'tag') filterPieces.push(`标签「<strong>#${esc(route.value)}</strong>」`);
    if (searchQuery.trim()) filterPieces.push(`搜索「<strong>${esc(searchQuery.trim())}</strong>」`);

    const filterBar = filterPieces.length
      ? `<div class="page-card island-filter-bar">
          <span>正在看：${filterPieces.join(' · ')}（${filtered.length} 篇）</span>
          <button type="button" class="island-btn island-btn-ghost" id="island-clear-filter">清除筛选</button>
        </div>`
      : '';

    if (!filtered.length) {
      return `${filterBar}<div class="page-card empty-note"><p>${posts.length ? '没有找到符合条件的私密文章。' : '岛上还空着，往本机 private/posts/ 里放一篇 Markdown 再打包吧。'}</p></div>`;
    }

    const cards = filtered.map((p) => `<article class="post-card">
      ${p.cover ? `<a class="post-cover" href="#post=${encodeURIComponent(p.slug)}" tabindex="-1" aria-hidden="true"><img src="${esc(p.cover)}" alt="" loading="lazy" decoding="async"></a>` : ''}
      <div class="post-card-body">
        ${badges(p)}
        <h2 class="post-card-title"><a href="#post=${encodeURIComponent(p.slug)}">${esc(p.title)}</a></h2>
        <p class="post-card-summary">${esc(p.summary)}</p>
        <div class="post-card-foot">
          <p class="post-meta">${metaLine(p)}<span class="dot" aria-hidden="true">·</span>${Number(p.words) || 0} 字</p>
          <a class="read-more" href="#post=${encodeURIComponent(p.slug)}" aria-label="阅读全文：${esc(p.title)}">阅读全文 <span aria-hidden="true">→</span></a>
        </div>
      </div>
    </article>`).join('\n');

    return filterBar + cards;
  };

  const renderArchive = (posts) => {
    const filtered = filterPosts(posts, { view: 'archive', value: '' });
    if (!filtered.length) {
      return '<div class="page-card empty-note"><p>没有找到符合条件的私密文章。</p></div>';
    }
    const years = countBy(filtered.map((p) => ({ ...p, year: String(p.date || '').slice(0, 4) || '未标注' })), 'year')
      .sort((a, b) => b[0].localeCompare(a[0]));
    return `<div class="page-card">
      <h1 class="page-title">无人岛归档</h1>
      <p class="page-sub">一共 ${filtered.length} 篇，写给自己慢慢看。</p>
      ${years.map(([y, ps]) => `<h2 class="archive-year">${esc(y)}</h2>
        <ul class="archive-list">${ps.map((p) => `<li><time datetime="${esc(p.date)}">${esc(String(p.date || '').slice(5))}</time><a href="#post=${encodeURIComponent(p.slug)}">${p.draft ? '[草稿] ' : ''}${esc(p.title)}</a></li>`).join('')}</ul>`).join('\n')}
    </div>`;
  };

  const renderArticle = (posts, slug) => {
    const idx = posts.findIndex((p) => p.slug === slug);
    if (idx < 0) {
      return `<div class="page-card empty-note">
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
    return `<article class="page-card post" id="island-article">
      <a class="island-back-link" href="#all">← 返回小岛</a>
      <header class="post-header">
        ${badges(p)}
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

  const renderApp = (scrollToTop = false) => {
    if (!vaultData) return;
    disconnectToc();
    const posts = Array.isArray(vaultData.posts) ? vaultData.posts : [];
    const route = parseRoute();
    const activePost = route.view === 'post' ? posts.find((p) => p.slug === route.value) || null : null;

    let mainHtml = '';
    if (route.view === 'post') mainHtml = renderArticle(posts, route.value);
    else if (route.view === 'archive') mainHtml = renderArchive(posts);
    else mainHtml = renderMainList(posts, route);

    app.innerHTML = `<div class="island-grid">
      <aside class="island-side" aria-label="无人岛导航">${renderSidebar(posts, route, activePost)}</aside>
      <div class="island-main">${mainHtml}</div>
    </div>`;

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

    if (scrollToTop) {
      const top = shell.getBoundingClientRect().top + window.scrollY - 68;
      if (window.scrollY > top) {
        window.scrollTo({ top: Math.max(0, top), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
    }
  };

  const openIsland = (data) => {
    vaultData = data;
    passInput.value = '';
    setMsg('');
    gate.hidden = true;
    app.hidden = false;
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
    openBtn.textContent = '正在靠岸…';
    setMsg('');
    try {
      const data = await deriveAndDecrypt(vaultEnvelope, pass);
      saveKey(pass, rememberBox.checked);
      openIsland(data);
    } catch {
      setMsg('钥匙不对，再试试？', 'error');
      shakeGate();
      passInput.focus();
      passInput.select();
    } finally {
      openBtn.disabled = false;
      openBtn.textContent = '登岛看看';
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
      setMsg('正在用本机保存的钥匙靠岸…');
      try {
        const data = await deriveAndDecrypt(vaultEnvelope, saved);
        openIsland(data);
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
