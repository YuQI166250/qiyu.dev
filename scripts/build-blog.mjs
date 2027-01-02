// 博客生成器：把 content/ 里的 Markdown 变成 site/ 下的静态页面，零依赖，只需要 Node.js。
// 用法：node scripts/build-blog.mjs
//
// 输入
//   content/posts/*.md   文章。文件名（不含 .md）就是网址：content/posts/hello.md → /posts/hello/
//   content/about.md     「关于」页
//   每篇开头是一段 front matter：
//     ---
//     title: 标题
//     date: 2026-11-14
//     category: 笔记
//     tags: [网站, JavaScript]
//     cover: /assets/...        （可选，文章卡片和文章页顶部的封面）
//     summary: 一两句摘要       （可选；不写就用 <!-- more --> 之前的内容，再不行就用第一段）
//     draft: true               （可选，草稿不生成）
//     ---
//
// 输出
//   site/index.html 里 <!-- blog:posts --> 和 <!-- blog:side --> 之间的文章列表与侧栏（其余部分手写，不动）
//   site/posts/<slug>/、site/archives/、site/categories/、site/tags/、site/about/、site/404.html
//   site/search.json（站内搜索索引）、site/feed.xml（RSS）、site/sitemap.xml 和 site/robots.txt（给搜索引擎）
// 页头、页脚、侧栏的「关于我」卡片直接从 site/index.html 里取，首页改了这些，其他页面跟着变。
import { readFile, writeFile, readdir, mkdir, rm } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { esc, stripTags, anchor, frontMatter, markdown, wordCount, renderImg } from './markdown.mjs';
import { EXTRA_TOOLS } from './tools-pages.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'site');
const CONTENT = path.join(ROOT, 'content');
const ORIGIN = 'https://qiyu.dev';
const AUTHOR = 'QIYU';
const SITE_NAME = 'QIYU的海边小世界'; // RSS 用的网站名
const TAB_NAME = 'QIYU'; // 浏览器标签上的名字：「文章标题 · QIYU」
const SITE_URL = 'https://qiyu.dev';
const SHARE_IMAGE = '/assets/share/qiyu-share.jpg'; // 默认分享图（1200×630，海景 + 站名）
const B612_SHARE_IMAGE = '/assets/share/qiyu-b612-share.jpg'; // 星空页分享图，用 scripts/make-b612-share.py 生成

// 分享卡片：链接发到 QQ、Discord、Telegram 等地方时显示标题、简介和图片（Open Graph / Twitter Card）。
// 文章有封面时，用封面旁边同名的「-share.jpg」（1200×630，JPEG 兼容性最好）；没有就用默认分享图
const shareImageFor = (cover) => {
  if (!cover) return SHARE_IMAGE;
  const jpg = cover.replace(/\.[a-z]+$/i, '-share.jpg');
  return existsSync(path.join(SITE, jpg)) ? jpg : SHARE_IMAGE;
};
const shareTags = ({ path: url, title, description, image = SHARE_IMAGE, type = 'website', published, updated }) => `
  <link rel="canonical" href="${SITE_URL}${url}">
  <meta property="og:type" content="${type}">
  <meta property="og:site_name" content="${SITE_NAME}">
  <meta property="og:locale" content="zh_CN">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${SITE_URL}${url}">
  <meta property="og:image" content="${SITE_URL}${image}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">${published ? `
  <meta property="article:published_time" content="${published}">` : ''}${updated ? `
  <meta property="article:modified_time" content="${updated}">` : ''}
  <meta name="twitter:card" content="summary_large_image">${type === 'article' ? `
  <script type="application/ld+json">${jsonLd({
    '@context': 'https://schema.org', '@type': 'BlogPosting', headline: title, description,
    image: `${SITE_URL}${image}`, datePublished: published, ...(updated ? { dateModified: updated } : {}),
    mainEntityOfPage: `${SITE_URL}${url}`,
    author: { '@type': 'Person', name: AUTHOR, url: `${SITE_URL}/` },
  })}</script>` : ''}`;
// 静态资源版本号（按内容算 8 位哈希）：避免 GitHub Pages 缓存窗口内新 HTML 配到旧 CSS/JS
const assetHashes = new Map();
const assetUrl = (href) => {
  if (!href || /^https?:/.test(href)) return href;
  const clean = href.split(/[?#]/)[0];
  const rel = clean.replace(/^\/+/, '');
  if (!assetHashes.has(rel)) {
    const file = path.join(SITE, rel);
    assetHashes.set(rel, existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 8) : '');
  }
  const v = assetHashes.get(rel);
  return v ? `${clean}?v=${v}` : clean;
};
// 结构化数据（JSON-LD）：告诉搜索引擎这是一篇博客文章；把 < 转义掉，标题里有 </script> 也不会断
const jsonLd = (data) => JSON.stringify(data).replace(/</g, '\\u003c');
const HOME_LIMIT = 10; // 首页最多列几篇，更早的去归档页看
const INDEX_MIN = 4; // 满几篇才出现左边的文章索引（篇数太少时索引和正文说的是同一件事）
// 评论：giscus，评论存在仓库的 GitHub Discussions 里，访客用 GitHub 账号登录后留言。
// repoId、categoryId 在 https://giscus.app 填入仓库名后获得；两个都填了才显示评论区。
const GISCUS = {
  repo: 'YuQI166250/qiyu.dev',
  repoId: 'R_kgDOVc7bXg',
  category: 'Announcements',
  categoryId: 'DIC_kwDOVc7bXs4DLJEl',
};
const GENERATED = ['posts', 'archives', 'categories', 'tags', 'tools', 'about']; // 每次重建前清空的目录

const CLOCK_ICON = `<svg viewBox="0 0 48 48">             <circle cx="24" cy="26" r="16" fill="currentColor" fill-opacity=".1"/>             <circle cx="24" cy="26" r="16" fill="none" stroke="currentColor" stroke-width="2.2"/>             <path d="M20 6h8M24 6v4M36.5 13.5l2.5-2.5M24 17v9l6 3.6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>           </svg>`;
const TOOLS = [
  {
    slug: 'exam-timer',
    url: '/tools/exam-timer/',
    title: '模拟考试倒计时',
    badge: '考场计时',
    date: '2026-12-06',
    summary: '刷真题与模考专用的安静考场屏：支持常用考试时长预设、开考与剩 15 分钟预警铃、做题分段打点复盘、到点自动转超时计时，以及防息屏的沉浸全屏模式。',
    tags: ['考场铃声', '分段打点', '沉浸全屏', '超时补时'],
    cta: '进入考场',
  },
  ...EXTRA_TOOLS,
];

// ---------- 图片（其余 Markdown 解析见 scripts/markdown.mjs） ----------
const img = (src, alt) => renderImg(src, alt, { siteDir: SITE });

// ---------- 读文章 ----------
async function loadPosts() {
  const dir = path.join(CONTENT, 'posts');
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith('.md'));
  const posts = [];
  for (const file of files) {
    const { meta, body } = frontMatter(await readFile(path.join(dir, file), 'utf8'));
    if (meta.draft === true) continue;
    const slug = file.replace(/\.md$/, '');
    if (!/^[\w-]+$/.test(slug)) throw new Error(`文件名只用英文字母、数字和 - _：${file}`);
    if (!meta.title || !/^\d{4}-\d{2}-\d{2}$/.test(meta.date || '')) throw new Error(`${file} 缺少 title 或 date（格式 2026-11-14）`);
    const { html, toc } = markdown(body, { siteDir: SITE });
    const more = body.indexOf('<!-- more -->');
    const lead = more > 0 ? stripTags(markdown(body.slice(0, more), { siteDir: SITE }).html) : stripTags(html.split('\n').find((l) => l.startsWith('<p>')) || '');
    posts.push({
      slug, url: `/posts/${slug}/`, title: meta.title, date: meta.date,
      category: meta.category || '未分类', tags: Array.isArray(meta.tags) ? meta.tags : meta.tags ? [meta.tags] : [],
      cover: meta.cover || '', summary: meta.summary || lead.replace(/\s+/g, ' ').trim(), html, toc,
      updated: /^\d{4}-\d{2}-\d{2}$/.test(meta.updated || '') && meta.updated !== meta.date ? meta.updated : '',
      words: wordCount(stripTags(html)),
    });
  }
  return posts.sort((a, b) => (a.date === b.date ? a.slug.localeCompare(b.slug) : b.date.localeCompare(a.date)));
}

const countBy = (posts, key) => {
  const map = new Map();
  for (const p of posts) for (const v of [].concat(p[key])) map.set(v, (map.get(v) || []).concat(p));
  return [...map].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'zh'));
};

// ---------- 片段 ----------
const ICON = {
  date: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4.5" width="14" height="12" rx="2"/><path d="M3 8.5h14M7 2.8v3.4M13 2.8v3.4"/></svg>',
  category: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.8 5.6c0-.9.7-1.6 1.6-1.6h3.4l1.6 2h6.2c.9 0 1.6.7 1.6 1.6v7c0 .9-.7 1.6-1.6 1.6H4.4c-.9 0-1.6-.7-1.6-1.6Z"/></svg>',
  tag: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3.2 3.2h6.2l7.4 7.4-6.2 6.2-7.4-7.4Z"/><circle cx="6.8" cy="6.8" r="1.2"/></svg>',
};
const metaLine = (p) => `${ICON.date}<time datetime="${p.date}">${p.date}</time>`
  + `<span class="dot" aria-hidden="true">·</span>${ICON.category}<a href="/categories/#${anchor('c', p.category)}">${esc(p.category)}</a>`
  + (p.tags.length ? `<span class="dot" aria-hidden="true">·</span>${ICON.tag}<span class="post-tags">${p.tags.map((t) => `<a href="/tags/#${anchor('t', t)}">${esc(t)}</a>`).join(' / ')}</span>` : '');

const topicLine = (p) => `<a href="/categories/#${anchor('c', p.category)}">${esc(p.category)}</a>`
  + p.tags.map((t) => `<a href="/tags/#${anchor('t', t)}">#${esc(t)}</a>`).join('');

// 首页最上面的最新一篇：大卡片，有封面就放在最上面
const feature = (p) => `<article class="post-card">
  ${p.cover ? `<a class="post-cover" href="${p.url}" tabindex="-1" aria-hidden="true">${img(p.cover, '')}</a>` : ''}
  <div class="post-card-body">
    <h2 class="post-card-title"><a href="${p.url}">${esc(p.title)}</a></h2>
    <p class="post-card-summary">${esc(p.summary)}</p>
    <div class="post-card-foot">
      <p class="post-meta">${metaLine(p)}</p>
      <a class="read-more" href="${p.url}" aria-label="阅读全文：${esc(p.title)}">阅读全文 <span aria-hidden="true">→</span></a>
    </div>
  </div>
</article>`;

// 首页更早的文章：带一句简介，适合逛
const entries = (ps) => `<ol class="entries">${ps.map((p) => `
  <li class="entry">
    <time class="entry-date" datetime="${p.date}">${p.date.slice(5).replace('-', '.')}<span>${p.date.slice(0, 4)}</span></time>
    <div class="entry-body">
      <h3 class="post-card-title"><a href="${p.url}">${esc(p.title)}</a></h3>
      <p class="entry-summary">${esc(p.summary)}</p>
      <p class="entry-meta">${topicLine(p)}</p>
    </div>
  </li>`).join('')}
</ol>`;

// 归档、分类、标签：一行一篇，适合找。year 为 false 时日期不写年份；months 为 true 时每月第一篇带锚点
const rows = (ps, { year = true, months = false, note = (p) => p.category } = {}) => `<ol class="rows${year ? ' rows-year' : ''}">${ps.map((p, k) => {
  const month = p.date.slice(0, 7), first = months && (k === 0 || ps[k - 1].date.slice(0, 7) !== month);
  return `
  <li${first ? ` id="m-${month}"` : ''}><time datetime="${p.date}">${(year ? p.date : p.date.slice(5)).replace(/-/g, '.')}</time><h3 class="post-card-title"><a href="${p.url}">${esc(p.title)}</a></h3><span class="row-note">${esc(note(p))}</span></li>`;
}).join('')}
</ol>`;

const ICON_TOC = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 5.5h9.5M7 10h9.5M7 14.5h9.5"/><circle cx="3.8" cy="5.5" r=".6"/><circle cx="3.8" cy="10" r=".6"/><circle cx="3.8" cy="14.5" r=".6"/></svg>';
const tocList = (toc) => `<ol>${toc.map((t) => `<li class="toc-l${t.level}"><a href="#${t.id}">${esc(t.text)}</a></li>`).join('')}</ol>`;
const tocCard = (toc) => toc.length < 2 ? '' : `<nav class="side-card toc" aria-label="本文目录">
  <h2 class="side-title">${ICON_TOC}本文目录</h2>
  ${tocList(toc)}
</nav>`;

// 左边的文章索引：和文章目录同一个位置、同一种样子。items: [链接, 名字, 篇数, 是否子项]
const indexList = (items) => `<ol>${items.map(([href, name, n, sub]) => `<li${sub ? ' class="toc-l3"' : ''}><a href="${href}">${esc(name)}<span class="index-n">${n}</span></a></li>`).join('')}</ol>`;
const indexCard = (title, items) => posts.length < INDEX_MIN || items.length < 2 ? '' : `<nav class="side-card toc index" aria-label="${title}">
  <p class="side-title">${ICON_TOC}${title}</p>
  ${indexList(items)}
</nav>`;
// 首页的索引：分类、常用标签、全部文章
const homeIndex = () => {
  const cats = countBy(posts, 'category'), tags = countBy(posts, 'tags').slice(0, 10);
  return `<nav class="side-card toc index" aria-label="文章索引">
  <p class="side-title">${ICON.category}分类</p>
  ${indexList(cats.map(([c, ps]) => [`/categories/#${anchor('c', c)}`, c, ps.length]))}
  <p class="side-title">${ICON.tag}常用标签</p>
  <p class="index-tags">${tags.map(([t]) => `<a href="/tags/#${anchor('t', t)}">${esc(t)}</a>`).join('')}</p>
  <a class="index-all" href="/archives/">全部 ${posts.length} 篇 <span aria-hidden="true">→</span></a>
</nav>`;
};
// 窄屏放不下侧栏：同样的入口收成一排小标签
const chips = (items, extra = '') => `<p class="tag-cloud page-cloud${extra}">${items.map(([href, name, n]) => `<a href="${href}">${esc(name)}<span>${n}</span></a>`).join('')}</p>`;
const mobileToc = (toc) => toc.length < 2 ? '' : `<details class="toc-mobile">
    <summary>${ICON_TOC}<span>本文目录</span><svg class="toc-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d="m6 8 4 4 4-4"/></svg></summary>
    ${tocList(toc)}
  </details>`;

// ---------- 页面外壳：页头、页脚、侧栏卡片都来自首页 ----------
function shellFrom(index) {
  // 首页里的素材是相对路径（assets/...），子页面在 /posts/xxx/ 这样的目录下，统一换成从网站根目录算起
  const rooted = (html) => html.replace(/(src|srcset)="assets\//g, '$1="/assets/').replace(/, assets\//g, ', /assets/');
  const pick = (re, what) => { const m = re.exec(index); if (!m) throw new Error(`site/index.html 里找不到${what}`); return rooted(m[0]); };
  const header = pick(/<header class="site-header[\s\S]*?<\/header>/, '页头');
  const footer = pick(/<footer class="site-footer"[\s\S]*?<\/footer>/, '页脚');
  const masthead = pick(/<!-- blog:masthead -->[\s\S]*?<!-- \/blog:masthead -->/, '标题区')
    .replace(/<h1 class="masthead-title"[^>]*>(.*?)<\/h1>/, '<p class="masthead-title"><a href="/">$1</a></p>')
    .replace(/ aria-current="page"/g, ''); // 首页上的高亮去掉，由各页面自己标
  const profile = pick(/<!-- blog:profile -->[\s\S]*?<!-- \/blog:profile -->/, '「关于我」卡片');
  const picture = pick(/<picture>[\s\S]*?<\/picture>/, '海景插画').replace(/(src|srcset)="assets\//g, '$1="/assets/').replace(/, assets\//g, ', /assets/')
    .replace(/fetchpriority="high"\s*/, '').replace(/alt="[^"]*"/, 'alt=""');

  return ({ title, description, nav, main, side = '', bodyClass = '', share, extraCss = '', extraJs = '', fullWidth = false, noindex = false }) => `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#fbf7ec">
  <meta name="description" content="${esc(description)}">${noindex ? `
  <meta name="robots" content="noindex, nofollow">` : ''}
  <title>${esc(title)}</title>${share ? shareTags({ description, ...share }) : ''}
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="stylesheet" href="${assetUrl('/styles.css')}">${[extraCss].flat().filter(Boolean).map((href) => `\n  <link rel="stylesheet" href="${assetUrl(href)}">`).join('')}
  <link rel="preload" href="/assets/fonts/title-font.woff" as="font" type="font/woff" crossorigin>
  <link rel="alternate" type="application/rss+xml" title="${SITE_NAME}" href="/feed.xml">
  <script src="${assetUrl('/seaside-clock.js')}"></script>
  <script src="${assetUrl('/ambience.js')}" defer></script>
  <script src="${assetUrl('/seaside-time.js')}" defer></script>
  <script src="${assetUrl('/season.js')}" defer></script>
  <script src="${assetUrl('/blog.js')}" defer></script>${extraJs ? `\n  <script src="${assetUrl(extraJs)}" defer></script>` : ''}
</head>
<body class="${['is-page', bodyClass].filter(Boolean).join(' ')}">
  <a class="skip-link" href="#main">跳到正文</a>

  ${header}

  <main id="main">
    <section class="intro hero is-compact">
      ${markNav(masthead, nav)}
      <!-- 顶上一条海景：跟首页同一幅画，跟着时间变 -->
      <figure class="panorama is-full" aria-hidden="true">
        ${picture}<script>(function (p) { if (window.seaClock) return seaClock.showDay(p); p.querySelectorAll("source, img").forEach(function (e) { if (e.dataset.srcset) e.srcset = e.dataset.srcset; if (e.dataset.src) e.src = e.dataset.src; }); })(document.currentScript.previousElementSibling);</script>
        <noscript>${picture.replace(/data-(src|srcset)=/g, '$1=')}</noscript>
      </figure>
    </section>

    <section class="blog${fullWidth ? ' blog-wide' : ''} shell">
      <div class="blog-main">
${typeof main === 'function' ? main({ profile }) : main}
      </div>${side ? `
      <aside class="blog-side" aria-label="侧栏">
${side}
      </aside>` : ''}${typeof main === 'function' ? '' : `
      ${profile}`}
    </section>
  </main>

  ${footer}
</body>
</html>
`;
}

const markNav = (html, href) => html.replace(new RegExp(`<a href="${href.replace(/[/]/g, '\\/')}"`), `<a href="${href}" aria-current="page"`);

// ---------- 生成 ----------
const written = [];
async function write(rel, content) {
  const file = path.join(SITE, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
  if (rel.endsWith('.html')) written.push(content);
}

// 标题字体（scripts/subset-fonts.py 生成的子集）里有没有缺字：规则与那个脚本一致，缺了就提醒重新生成
async function checkTitleFont(pages) {
  let have;
  try { have = new Set(await readFile(path.join(ROOT, 'scripts', 'title-font-chars.txt'), 'utf8')); } catch { return; }
  const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|#39);/g, (m, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" })[e]);
  const tagRe = /<(h[1-3])\b[^>]*>([\s\S]*?)<\/\1>/g;
  const classRe = /<(\w+)\b[^>]*class="[^"]*\b(?:masthead-title|lead|post-card-title|post-title|page-title|profile-name|archive-year|comments-title)\b[^"]*"[^>]*>([\s\S]*?)<\/\1>/g;
  const missing = new Set();
  for (const html of pages) {
    for (const re of [tagRe, classRe]) {
      for (const m of html.matchAll(re)) for (const c of strip(m[2])) if (!/\s/.test(c) && !have.has(c)) missing.add(c);
    }
  }
  if (missing.size) console.warn(`标题字体缺 ${missing.size} 个字（${[...missing].join('')}），先用系统字体显示。运行 python scripts/subset-fonts.py 重新生成。`);
}

const posts = await loadPosts();
const indexFile = path.join(SITE, 'index.html');
const indexRaw = await readFile(indexFile, 'utf8');
const crlf = indexRaw.includes('\r\n');
const index = indexRaw.replace(/\r\n/g, '\n');
const page = shellFrom(index);
for (const dir of GENERATED) await rm(path.join(SITE, dir), { recursive: true, force: true });

// 首页：只替换两个标记之间的内容
const rest = posts.slice(1, HOME_LIMIT);
const hasIndex = posts.length >= INDEX_MIN;
const homeList = posts.length
  ? `<div class="blog-main">
${feature(posts[0])}${rest.length ? `
<section class="page-card home-more" aria-labelledby="home-more-title">
  <h2 class="page-title" id="home-more-title">更早的文章</h2>${hasIndex ? `
  ${chips(countBy(posts, 'category').map(([c, ps]) => [`/categories/#${anchor('c', c)}`, c, ps.length]), ' index-chips')}` : ''}
  ${entries(rest)}${posts.length > HOME_LIMIT ? `
  <p class="more-posts"><a href="/archives/">全部 ${posts.length} 篇文章 →</a></p>` : ''}
</section>` : ''}
</div>${hasIndex ? `
<aside class="blog-side" aria-label="侧栏">
${homeIndex()}
</aside>` : ''}`
  : '<div class="page-card empty-note"><p>海边还很安静，第一篇文章正在路上。</p></div>';
let home = index
  .replace(/<!-- blog:posts -->[\s\S]*?<!-- \/blog:posts -->/, `<!-- blog:posts -->\n${homeList}\n<!-- /blog:posts -->`)
  .replace(/<a href="\/"( aria-current="page")?><svg/, '<a href="/" aria-current="page"><svg')
  .replace(/(<(?:link[^>]+href|script[^>]+src)=")([^"?#]+\.(?:css|js))(?:\?v=[0-9a-f]+)?(")/g, (_, pre, file, end) => `${pre}${assetUrl(file)}${end}`);
await writeFile(indexFile, crlf ? home.replace(/\n/g, '\r\n') : home);

// 文章页
for (const [k, p] of posts.entries()) {
  const newer = posts[k - 1], older = posts[k + 1];
  const main = `<article class="page-card post">
  <a class="post-back" href="/archives/">← 全部文章</a>
  <header class="post-header">
    <h1 class="post-title">${esc(p.title)}</h1>
    <p class="post-meta">${metaLine(p)}</p>
    <p class="post-stats">约 ${p.words} 字<span class="dot" aria-hidden="true"> · </span>读完大约 ${Math.max(1, Math.round(p.words / 400))} 分钟${p.updated ? `<span class="dot" aria-hidden="true"> · </span>更新于 <time datetime="${p.updated}">${p.updated}</time>` : ''}</p>
  </header>
  ${p.cover ? img(p.cover, '').replace('<img', '<img class="post-hero"').replace(' loading="lazy"', ' fetchpriority="high"') : ''}
  ${mobileToc(p.toc)}
  <div class="prose">
${p.html}
  </div>
  <div class="post-end">
    <p>本文链接：<a href="${ORIGIN}${p.url}">${ORIGIN}${p.url}</a></p>
    <button class="copy-link" type="button" data-copy="${ORIGIN}${p.url}">复制链接</button>
  </div>
  ${older || newer ? `<nav class="post-nav" aria-label="上一篇和下一篇">
    ${older ? `<a class="post-nav-prev" href="${older.url}"><span>上一篇</span>${esc(older.title)}</a>` : '<span></span>'}
    ${newer ? `<a class="post-nav-next" href="${newer.url}"><span>下一篇</span>${esc(newer.title)}</a>` : '<span></span>'}
  </nav>` : ''}
</article>
${GISCUS.repoId && GISCUS.categoryId ? `<section class="page-card comments" id="comments" aria-labelledby="comments-title"
  data-repo="${GISCUS.repo}" data-repo-id="${GISCUS.repoId}" data-category="${GISCUS.category}" data-category-id="${GISCUS.categoryId}">
  <h2 class="comments-title" id="comments-title">评论</h2>
  <p class="comments-note">用 GitHub 账号登录后就能留言。</p>
  <div class="giscus"></div>
</section>` : ''}`;
  await write(`posts/${p.slug}/index.html`, page({ title: `${p.title} · ${TAB_NAME}`, description: p.summary, nav: '', main, side: tocCard(p.toc), bodyClass: 'is-post',
    share: { path: p.url, title: p.title, image: shareImageFor(p.cover), type: 'article', published: p.date, updated: p.updated } }));
}

// 归档：按年份
const years = countBy(posts.map((p) => ({ ...p, year: p.date.slice(0, 4) })), 'year').sort((a, b) => b[0].localeCompare(a[0]));
await write('archives/index.html', page({
  title: `归档 · ${TAB_NAME}`, description: `${AUTHOR} 的全部文章`, nav: '/archives/', bodyClass: 'is-list',
  share: { path: '/archives/', title: `归档 · ${SITE_NAME}` },
  side: indexCard('按时间找', years.flatMap(([y, ps]) => [[`#y-${y}`, `${y} 年`, ps.length],
    ...countBy(ps.map((p) => ({ month: p.date.slice(0, 7) })), 'month').sort((a, b) => b[0].localeCompare(a[0])).map(([m, ms]) => [`#m-${m}`, `${Number(m.slice(5))} 月`, ms.length, true])])),
  main: `<div class="page-card">
  <h1 class="page-title">归档</h1>
  <p class="page-sub">一共 ${posts.length} 篇，慢慢写。</p>${hasIndex && years.length > 1 ? `
  ${chips(years.map(([y, ps]) => [`#y-${y}`, y, ps.length]), ' index-chips')}` : ''}
  ${years.map(([y, ps]) => `<h2 class="archive-year" id="y-${y}">${y}</h2>
  ${rows(ps, { year: false, months: true })}`).join('\n  ')}
</div>`,
}));

// 分类、标签：一页列出全部，用锚点跳到对应的那一组
const groupPage = (kind, label, prefix, groups) => page({
  title: `${label} · ${TAB_NAME}`, description: `${AUTHOR} 的文章${label}`, nav: `/${kind}/`, bodyClass: 'is-list',
  share: { path: `/${kind}/`, title: `${label} · ${SITE_NAME}` },
  side: indexCard(`按${label}找`, groups.map(([g, ps]) => [`#${anchor(prefix, g)}`, g, ps.length])),
  main: `<div class="page-card">
  <h1 class="page-title">${label}</h1>
  ${chips(groups.map(([g, ps]) => [`#${anchor(prefix, g)}`, g, ps.length]))}
  ${groups.map(([g, ps]) => `<h2 class="archive-year" id="${anchor(prefix, g)}">${esc(g)}</h2>
  ${rows(ps, { note: (p) => (prefix === 't' ? p.category : p.tags.slice(0, 2).join(' / ')) })}`).join('\n  ')}
</div>`,
});
await write('categories/index.html', groupPage('categories', '分类', 'c', countBy(posts, 'category')));
await write('tags/index.html', groupPage('tags', '标签', 't', countBy(posts, 'tags')));

// 小工具栏目页 + 模拟考试倒计时页
await write('tools/index.html', page({
  title: `小工具 · ${TAB_NAME}`, description: `${AUTHOR} 做的一些纯前端实用小工具`, nav: '/tools/', bodyClass: 'is-tools',
  extraCss: '/exam-timer.css',
  share: { path: '/tools/', title: `小工具 · ${SITE_NAME}` },
  main: `<div class="page-card tools-intro">
  <h1 class="page-title">小工具</h1>
  <p class="page-sub">平时学习或折腾时顺手做的一些纯前端小工具，打开就能用，数据只留在你的浏览器里。</p>
  <div class="tool-grid">
    ${TOOLS.map((t) => `<article class="tool-item">
      <a class="tool-item-link" href="${t.url}">
        <span class="tool-item-icon" aria-hidden="true">${t.icon || CLOCK_ICON}</span>
        <span class="tool-item-body">
          <h2 class="tool-item-title">${esc(t.title)}</h2>
          <span class="tool-item-desc">${esc(t.summary)}</span>
        </span>
      </a>
    </article>`).join('\n    ')}
  </div>
</div>`,
}));

const examTool = TOOLS[0];
await write('tools/exam-timer/index.html', page({
  title: `${examTool.title} · ${TAB_NAME}`,
  description: examTool.summary,
  nav: '/tools/',
  side: '',
  fullWidth: true,
  bodyClass: 'is-tool',
  extraCss: '/exam-timer.css',
  extraJs: '/exam-timer.js',
  share: { path: examTool.url, title: `${examTool.title} · ${SITE_NAME}` },
  main: `<div class="exam-shell" id="exam-app">
  <nav class="tool-crumb" aria-label="面包屑">
    <a href="/tools/">← 返回小工具</a>
    <span class="tool-crumb-hint">支持快捷键：空格 开始/暂停 · L 分段打点 · F 沉浸全屏</span>
  </nav>

  <section class="page-card exam-stage" id="exam-stage" aria-labelledby="exam-heading">
    <!-- 沉浸全屏顶栏（普通模式下也展示考场挂钟、状态和全屏/铃声按钮） -->
    <header class="exam-topbar">
      <div class="exam-wallclock" title="当前真实时间与本场考试起止时刻">
        <svg class="analog-clock" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="17.5" class="analog-face"/>
          <g class="analog-ticks">
            <line x1="20" y1="4.5" x2="20" y2="7"/><line x1="35.5" y1="20" x2="33" y2="20"/>
            <line x1="20" y1="35.5" x2="20" y2="33"/><line x1="4.5" y1="20" x2="7" y2="20"/>
          </g>
          <line x1="20" y1="20" x2="20" y2="11" class="analog-hand analog-hour" id="analog-hour"/>
          <line x1="20" y1="20" x2="20" y2="7.5" class="analog-hand analog-min" id="analog-min"/>
          <circle cx="20" cy="20" r="1.8" class="analog-pin"/>
        </svg>
        <div class="wallclock-meta">
          <span class="wallclock-now" id="wallclock-now">--:--</span>
          <span class="wallclock-span" id="exam-schedule">预计考试时段 --:-- — --:--</span>
        </div>
      </div>

      <div class="exam-top-actions">
        <span class="wakelock-pill" id="wakelock-pill" hidden title="已保持屏幕常亮，防止刷题时自动息屏">☀ 常亮中</span>
        <button type="button" class="exam-icon-btn" id="bell-toggle" aria-pressed="true" title="考场铃声开关（开考、预警、交卷）">
          <svg viewBox="0 0 20 20" aria-hidden="true" class="bell-on-icon"><path d="M10 3.2a4.6 4.6 0 0 0-4.6 4.6v2.7c0 .9-.4 1.8-1.1 2.4l-.5.4h12.4l-.5-.4a3.2 3.2 0 0 1-1.1-2.4V7.8A4.6 4.6 0 0 0 10 3.2Z"/><path d="M8.2 15.6a2 2 0 0 0 3.6 0"/></svg>
          <svg viewBox="0 0 20 20" aria-hidden="true" class="bell-off-icon"><path d="M10 3.2a4.6 4.6 0 0 0-4.6 4.6v2.7c0 .9-.4 1.8-1.1 2.4l-.5.4h12.4l-.5-.4a3.2 3.2 0 0 1-1.1-2.4V7.8A4.6 4.6 0 0 0 10 3.2Z"/><path d="M8.2 15.6a2 2 0 0 0 3.6 0M3.5 3.5l13 13"/></svg>
          <span id="bell-label">铃声开</span>
        </button>
        <button type="button" class="exam-icon-btn" id="bell-test" title="试听考场提示铃声">试听</button>
        <button type="button" class="exam-icon-btn" id="fullscreen-btn" aria-pressed="false" title="切换沉浸全屏考场模式（快捷键 F）">
          <svg viewBox="0 0 20 20" aria-hidden="true" class="fs-enter-icon"><path d="M3.5 7.5v-4h4M16.5 7.5v-4h-4M3.5 12.5v4h4M16.5 12.5v4h-4"/></svg>
          <svg viewBox="0 0 20 20" aria-hidden="true" class="fs-exit-icon"><path d="M7.5 3.5v4h-4M12.5 3.5v4h4M7.5 16.5v-4h-4M12.5 16.5v-4h4"/></svg>
          <span id="fullscreen-label">沉浸全屏</span>
        </button>
      </div>
    </header>

    <!-- 标题与状态徽章 -->
    <div class="exam-title-block">
      <div class="exam-status-row">
        <span class="exam-status" id="exam-status" data-phase="idle">考前准备</span>
      </div>
      <h1 class="exam-heading" id="exam-heading">模拟考试倒计时</h1>
      <p class="exam-subject-live" id="exam-subject-live" hidden></p>
    </div>

    <!-- 预警横幅 -->
    <div class="exam-alert" id="exam-alert" role="status" aria-live="polite" hidden></div>

    <!-- 主倒计时显示屏 -->
    <div class="exam-clock-wrap">
      <div class="exam-digits" id="exam-digits" aria-live="off">02:00:00</div>
      <div class="exam-progress-track" aria-hidden="true">
        <div class="exam-progress-bar" id="exam-progress-bar"></div>
      </div>
      <div class="exam-substats">
        <span id="exam-elapsed">已用时 00:00</span>
        <span id="exam-total-label">规定时长 120 分钟</span>
      </div>
    </div>

    <!-- 考前设置面板（开考后收起，暂停或未开始时可改） -->
    <div class="exam-setup" id="exam-setup">
      <div class="setup-row">
        <label class="setup-label" for="exam-subject">试卷 / 科目（选填）</label>
        <input type="text" id="exam-subject" class="setup-subject-input" maxlength="40" placeholder="例如：高等数学期末真题 · 2025 卷" autocomplete="off">
      </div>

      <div class="setup-row">
        <span class="setup-label">考试时长</span>
        <div class="preset-chips" role="group" aria-label="常用考试时长">
          <button type="button" class="preset-chip" data-min="45">45 分钟</button>
          <button type="button" class="preset-chip" data-min="60">60 分钟</button>
          <button type="button" class="preset-chip" data-min="90">90 分钟</button>
          <button type="button" class="preset-chip is-active" data-min="120">120 分钟</button>
          <button type="button" class="preset-chip" data-min="150">150 分钟</button>
          <button type="button" class="preset-chip" data-min="180">180 分钟</button>
        </div>
        <div class="custom-min-row">
          <label for="custom-minutes">自定义：</label>
          <button type="button" class="step-btn" data-step="-5" aria-label="减少 5 分钟">−5</button>
          <input type="number" id="custom-minutes" min="1" max="600" value="120" inputmode="numeric">
          <button type="button" class="step-btn" data-step="5" aria-label="增加 5 分钟">+5</button>
          <span>分钟</span>
        </div>
      </div>

      <div class="setup-row setup-row-inline">
        <label class="setup-label" for="warn-minutes">考前预警铃</label>
        <select id="warn-minutes" class="setup-select">
          <option value="15" selected>剩余 15 分钟响铃提醒</option>
          <option value="10">剩余 10 分钟响铃提醒</option>
          <option value="5">剩余 5 分钟响铃提醒</option>
          <option value="0">不设中途预警</option>
        </select>
      </div>
    </div>

    <!-- 核心操作栏 -->
    <div class="exam-controls">
      <button type="button" class="exam-btn exam-btn-primary" id="start-pause-btn">开始考试</button>
      <button type="button" class="exam-btn exam-btn-lap" id="lap-btn" hidden>分段打点</button>
      <button type="button" class="exam-btn exam-btn-finish" id="finish-btn" hidden>交卷结算</button>
      <button type="button" class="exam-btn exam-btn-ghost" id="reset-btn" hidden>重置</button>
    </div>

    <!-- 实时分段打点列表 -->
    <div class="exam-laps" id="exam-laps" hidden>
      <div class="laps-head">
        <h2 class="laps-title">做题分段记录</h2>
        <span class="laps-tip">考试时只管打点，交卷后可统一修改各段名称</span>
      </div>
      <ol class="laps-list" id="laps-list"></ol>
    </div>
  </section>

  <!-- 交卷复盘小结卡片 -->
  <section class="page-card exam-summary" id="exam-summary" hidden aria-labelledby="summary-title">
    <div class="summary-head">
      <span class="summary-stamp" id="summary-stamp">已交卷</span>
      <h2 class="summary-title" id="summary-title">本场模考用时复盘</h2>
      <p class="summary-meta" id="summary-meta"></p>
    </div>

    <div class="summary-metrics" id="summary-metrics"></div>

    <div class="summary-breakdown" id="summary-breakdown" hidden>
      <div class="breakdown-head">
        <h3 class="breakdown-title">各部分用时分配</h3>
        <span class="breakdown-tip">点击名称可修改，导出图片与文字同步更新</span>
      </div>
      <div class="breakdown-bar" id="breakdown-bar" aria-hidden="true"></div>
      <ol class="breakdown-list" id="breakdown-list"></ol>
    </div>

    <div class="summary-actions">
      <button type="button" class="exam-btn exam-btn-primary" id="new-exam-btn">再来一场</button>
      <button type="button" class="exam-btn exam-btn-lap" id="copy-img-btn">复制图片</button>
      <button type="button" class="exam-btn exam-btn-finish" id="save-img-btn">保存图片</button>
      <button type="button" class="exam-btn exam-btn-ghost" id="copy-summary-btn">复制文字</button>
    </div>
  </section>
</div>`,
}));

// 关于
const about = await readFile(path.join(CONTENT, 'about.md'), 'utf8').catch(() => '');
if (about) {
  const { meta, body } = frontMatter(about);
  await write('about/index.html', page({
    title: `${meta.title || '关于'} · ${TAB_NAME}`, description: meta.summary || `关于 ${AUTHOR}`, nav: '/about/', bodyClass: 'is-about',
    share: { path: '/about/', title: `${meta.title || '关于'} · ${SITE_NAME}` },
    main: ({ profile }) => `<article class="page-card post">
  ${profile}
  <h1 class="sr-only">${esc(meta.title || '关于')}</h1>
  <div class="prose">
${markdown(body, { siteDir: SITE }).html}
  </div>
</article>`,
  }));
}

// B-612 星空小世界（独立空间：不进 GENERATED，以免清空 site/b612/steam-data.json）
const b612Footer = (() => {
  const m = /<footer class="site-footer"[\s\S]*?<\/footer>/.exec(index);
  return m
    ? m[0]
        .replace(/(src|srcset)="assets\//g, '$1="/assets/')
        .replace(/, assets\//g, ', /assets/')
        .replace('QIYU的海边小世界', 'QIYU的星空小世界')
    : '';
})();
const b612Masthead = `<div class="masthead">
        <h1 class="masthead-title" id="intro-title"><span class="title-en">QIYU</span><span class="title-zh">的星空小世界</span></h1>
        <p class="lead">保持热爱，奔赴星海。</p>
        <nav class="site-nav" aria-label="星空导航">
          <a href="#b612-overview"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.8"/><circle cx="10" cy="10" r="2.2"/></svg>总览</a>
          <a href="#b612-galaxy"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="2"/><circle cx="4.5" cy="6.2" r="1.3"/><circle cx="15.4" cy="6.8" r="1.4"/><circle cx="14" cy="15" r="1.2"/><path d="M5.7 7l3 2.1M11.7 9.3l2.6-1.9M11.1 11.6l2.1 2.4"/></svg>游戏星系</a>
          <a href="#b612-insights"><svg viewBox="0 0 20 20" aria-hidden="true"><polygon points="10,2.4 16.6,6.2 16.6,13.8 10,17.6 3.4,13.8 3.4,6.2"/></svg>偏好分析</a>
          <a href="#b612-recent"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.8"/><path d="M10 6.2V10l2.6 1.7"/></svg>最近游玩</a>
          <a href="#b612-hall"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.6l2.3 4.7 5.2.8-3.8 3.6.9 5.2-4.6-2.4-4.6 2.4.9-5.2-3.8-3.6 5.2-.8Z"/></svg>成就殿堂</a>
          <a href="#b612-games"><svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.6" y="5.6" width="14.8" height="9.4" rx="3"/><path d="M6.4 8.6v3.4M4.7 10.3h3.4M12.4 9.5h.01M14.4 11.1h.01"/></svg>玩过的游戏</a>
        </nav>
      </div>`;
await write('b612/index.html', `<!doctype html>
<html lang="zh-CN" data-time="b612">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0c1226">
  <meta name="description" content="QIYU的星空小世界（B-612）：收藏玩过的 Steam 游戏、全成就殿堂与最稀有星光成就。">
  <title>QIYU的星空小世界 · B-612</title>${shareTags({ path: '/b612/', title: 'QIYU的星空小世界 · B-612', description: '收藏玩过的 Steam 游戏、全成就殿堂与最稀有星光成就。', image: B612_SHARE_IMAGE })}
  <link rel="icon" href="/b612-favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <link rel="manifest" href="/site.webmanifest">
  <link rel="stylesheet" href="${assetUrl('/styles.css')}">
  <link rel="stylesheet" href="${assetUrl('/b612.css')}">
  <link rel="preload" href="/assets/fonts/title-font.woff" as="font" type="font/woff" crossorigin>
  <link rel="preload" href="/b612/steam-data.json" as="fetch" type="application/json" crossorigin>
  <link rel="preload" as="image" media="(min-width: 641px) and (min-aspect-ratio: 3/4)" imagesrcset="/assets/hero/hero-b612-desktop-1200.webp 1200w, /assets/hero/hero-b612-desktop.webp 1776w, /assets/hero/hero-b612-desktop-2x.webp 2688w" imagesizes="(max-width: 640px) 100vw, 1776px" fetchpriority="high">
  <link rel="preload" as="image" media="(max-width: 640px), (max-aspect-ratio: 3/4)" imagesrcset="/assets/hero/hero-b612-mobile.webp 864w, /assets/hero/hero-b612-mobile-2x.webp 1728w" imagesizes="170vw" fetchpriority="high">
  <link rel="alternate" type="application/rss+xml" title="${SITE_NAME}" href="/feed.xml">
  <script src="${assetUrl('/b612.js')}" defer></script>
  <script src="${assetUrl('/ambience.js')}" defer></script>
  <script src="${assetUrl('/blog.js')}" defer></script>
  <script src="${assetUrl('/b612-space.js')}" defer></script>
  <script src="${assetUrl('/b612-galaxy.js')}" defer></script>
  <script src="${assetUrl('/b612-steam.js')}" defer></script>
</head>
<body class="is-b612">
  <a class="skip-link" href="#main">跳到正文</a>

  <header class="site-header shell">
    <a class="wordmark" href="/b612/" aria-label="qiyu.dev · B-612 星空小世界">qiyu<span>.dev</span></a>
    <div class="header-tools">
      <a class="world-back-link" href="/" aria-label="回到海边小世界">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.5 11.5c1.8-1.6 3.6-1.6 5.4 0s3.6 1.6 5.4 0 3.6-1.6 4.2-.8M2.5 15c1.8-1.6 3.6-1.6 5.4 0s3.6 1.6 5.4 0 3.6-1.6 4.2-.8"/><circle cx="10" cy="6.2" r="2.6"/></svg>
        <span>回到海边<span class="world-back-full">小世界</span></span>
      </a>
      <div class="sound-dock">
        <button class="sound-toggle" type="button" aria-pressed="false" hidden>
          <span class="sound-play" aria-hidden="true"><svg viewBox="0 0 20 20"><path class="sound-icon-play" d="M7.2 5.4v9.2l7.4-4.6Z"/><path class="sound-icon-pause" d="M6.6 5.4h2.4v9.2H6.6ZM11 5.4h2.4v9.2H11Z"/></svg></span>
          <span class="sound-track">
            <span class="sound-label">听听星空</span>
            <span class="sound-now" aria-hidden="true"><span class="sound-now-text"></span></span>
          </span>
          <span class="sound-eq" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
        <button class="sound-stash" type="button" aria-expanded="true" aria-label="把「听听星空」收到边上" title="收到边上" hidden><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.4 5.2 7.6 10l4.8 4.8"/></svg><span class="sound-stash-eq" aria-hidden="true"><i></i><i></i><i></i></span></button>
      </div>
    </div>
  </header>

  <main id="main">
    <section class="intro hero" aria-labelledby="intro-title">
      ${b612Masthead}
      <figure class="panorama is-full" id="b612-scene">
        <picture>
          <source media="(max-width: 640px), (max-aspect-ratio: 3/4)" srcset="/assets/hero/hero-b612-mobile.webp 864w, /assets/hero/hero-b612-mobile-2x.webp 1728w" sizes="170vw" width="864" height="1152">
          <img src="/assets/hero/hero-b612-desktop.webp"
               srcset="/assets/hero/hero-b612-desktop-1200.webp 1200w, /assets/hero/hero-b612-desktop.webp 1776w, /assets/hero/hero-b612-desktop-2x.webp 2688w"
               sizes="(max-width: 640px) 100vw, 1776px"
               width="1776" height="999" fetchpriority="high"
               alt="浪漫深空星象台插画：刻着微光金色星盘纹路的石台上，木质黄铜观星椅搭着向左飘动的金黄围巾，全息玻璃罩里盛开着散发星尘的红玫瑰；小狐狸坐在悬崖边仰望斜贯夜空的绚丽银河、虹彩大彗星、银蓝星环行星与远方浮空小岛上的守望灯塔。">
        </picture>
        <p class="cat-says" role="status" aria-live="polite"></p>
      </figure>
      <a class="scroll-cue" href="#b612-vault" aria-label="往下看 Steam 游戏与成就">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      </a>
    </section>

    <section class="b612-main" aria-label="Steam 游戏与成就馆">
      <div class="b612-vault" id="b612-vault" data-cards="${assetUrl('/b612-cards.js')}"></div>
    </section>
  </main>

  ${b612Footer}

  <dialog class="b612-modal" id="b612-modal" aria-labelledby="b612-modal-title"></dialog>
</body>
</html>
`);

// 无人小岛（加密私密空间）：自己的整页模板，不用海边的页头、导航和页脚。
// 不进 GENERATED、不进导航/搜索/RSS/站点地图；vault.json 由 scripts/build-island.mjs 单独生成
await write('island/index.html', `<!doctype html>
<html lang="zh-CN" data-time="night" data-world="isle">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#0a1434">
  <meta name="description" content="一座只留给自己的无人小岛。">
  <meta name="robots" content="noindex, nofollow">
  <title>QIYU的无人小岛</title>
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <link rel="stylesheet" href="${assetUrl('/styles.css')}">
  <link rel="stylesheet" href="${assetUrl('/island.css')}">
  <link rel="preload" href="/assets/fonts/title-font.woff" as="font" type="font/woff" crossorigin>
  <script src="${assetUrl('/island-scene.js')}" defer></script>
  <script src="${assetUrl('/island.js')}" defer></script>
  <script src="${assetUrl('/ambience.js')}" defer></script>
  <script src="${assetUrl('/blog.js')}" defer></script>
</head>
<body class="is-island">
  <a class="skip-link" href="#main">跳到正文</a>

  <div class="isle-scene" aria-hidden="true">
    <picture>
      <source media="(max-aspect-ratio: 3/4)" srcset="/assets/hero/island-night-mobile.webp 760w, /assets/hero/island-night-mobile-2x.webp 1254w" sizes="max(100vw, 57vh)">
      <img src="/assets/hero/island-night-desktop.webp" srcset="/assets/hero/island-night-desktop.webp 1600w, /assets/hero/island-night-desktop-2x.webp 2676w" sizes="max(100vw, 178vh)" alt="" fetchpriority="high">
    </picture>
    <canvas></canvas>
    <span class="isle-lamp"></span>
    <div class="isle-veil"></div>
  </div>

  <header class="site-header isle-header">
    <a href="#all" class="isle-home">无人小岛</a>
    <a class="isle-row" href="/"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v8.5M10 3.5l5 6.5h-5M4 12.5h12l-1.8 3H5.8ZM2.5 17.6c1.5-1 3-1 4.5 0s3 1 4.5 0 3-1 4.5 0"/></svg>划船回海边</a>
      <div class="sound-dock">
        <button class="sound-toggle" type="button" aria-pressed="false" hidden>
          <span class="sound-play" aria-hidden="true"><svg viewBox="0 0 20 20"><path class="sound-icon-play" d="M7.2 5.4v9.2l7.4-4.6Z"/><path class="sound-icon-pause" d="M6.6 5.4h2.4v9.2H6.6ZM11 5.4h2.4v9.2H11Z"/></svg></span>
          <span class="sound-track">
            <span class="sound-label">听听海</span>
            <span class="sound-now" aria-hidden="true"><span class="sound-now-text"></span></span>
          </span>
          <span class="sound-eq" aria-hidden="true"><i></i><i></i><i></i></span>
        </button>
        <button class="sound-stash" type="button" aria-expanded="true" aria-label="把「听听海」收到边上" title="收到边上" hidden><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.4 5.2 7.6 10l4.8 4.8"/></svg><span class="sound-stash-eq" aria-hidden="true"><i></i><i></i><i></i></span></button>
      </div>
  </header>

  <main id="main">
    <div class="isle-shell" id="island-shell" data-book-js="${assetUrl('/visitor-book.js')}" data-book-css="${assetUrl('/visitor-book.css')}">
      <section class="island-gate" id="island-gate" aria-labelledby="island-gate-title">
        <div>
          <h1 class="isle-title" id="island-gate-title">QIYU的无人小岛</h1>
          <p class="isle-sub">灯塔还没亮。带着钥匙的人，才能点亮它上岸。</p>
        </div>
        <form class="island-form" id="island-form" novalidate>
          <label class="sr-only" for="island-pass">登岛钥匙</label>
          <div class="island-pass-wrap">
            <input id="island-pass" class="island-input" type="password" autocomplete="current-password" placeholder="登岛钥匙" required>
            <button type="button" class="island-eye" id="island-eye" aria-label="显示或隐藏钥匙" aria-pressed="false">
              <svg viewBox="0 0 20 20" aria-hidden="true" class="eye-open"><path d="M2.5 10S5.5 4.8 10 4.8 17.5 10 17.5 10 14.5 15.2 10 15.2 2.5 10 2.5 10Z"/><circle cx="10" cy="10" r="2.2"/></svg>
              <svg viewBox="0 0 20 20" aria-hidden="true" class="eye-off"><path d="M3 3l14 14M8.3 8.3a2.3 2.3 0 0 0 3.4 3.4M6.3 6.3C4.2 7.6 2.5 10 2.5 10s3 5.2 7.5 5.2c1.4 0 2.7-.4 3.8-1M10 4.8c4.5 0 7.5 5.2 7.5 5.2a13.4 13.4 0 0 1-2.1 2.7"/></svg>
            </button>
          </div>
          <button type="submit" class="island-btn island-btn-primary" id="island-open-btn">点亮灯塔</button>
          <label class="island-remember">
            <input type="checkbox" id="island-remember">
            <span>在这台设备记住钥匙（只存在本机浏览器）</span>
          </label>
          <p class="island-msg" id="island-msg" role="status" aria-live="polite"></p>
        </form>
        <div class="island-empty" id="island-empty" hidden>
          <p>岛上还没有打包好的内容。</p>
          <p class="island-empty-hint">在本机运行 <code>node scripts/build-island.mjs</code> 加密私密文章后再发布。</p>
        </div>
      </section>

      <div class="island-app" id="island-app" hidden></div>
    </div>
  </main>

  <footer class="isle-footer">
    <img class="decor-boat" src="/assets/decor/sailboat.webp" width="107" height="164" alt="" loading="lazy" decoding="async">
    <p>© 2026 QIYU的无人小岛 · 这里只有自己</p>
  </footer>
</body>
</html>
`);

// 404：GitHub Pages 找不到页面时显示
await write('404.html', page({
  title: `这里只有海浪 · ${TAB_NAME}`, description: '页面不存在', nav: '', bodyClass: 'is-list', noindex: true,
  main: `<div class="page-card empty-note">
  <h1 class="page-title">这里只有海浪</h1>
  <p>你要找的页面可能被浪卷走了。<a href="/">回到海边</a>，或者在上面搜一搜。</p>
</div>`,
}));

// 其他小工具：每个工具一页，只在本页加载自己的脚本和 tools-extra.css
for (const t of EXTRA_TOOLS) {
  await write(`tools/${t.slug}/index.html`, page({
    title: `${t.title} · ${TAB_NAME}`, description: t.summary, nav: '/tools/', side: '', fullWidth: true, bodyClass: 'is-tool',
    extraCss: ['/exam-timer.css', '/tools-extra.css'], extraJs: `/${t.slug}.js`,
    share: { path: t.url, title: `${t.title} · ${SITE_NAME}` },
    main: `<div class="exam-shell tool-shell" id="${t.slug}-app">
  <nav class="tool-crumb" aria-label="面包屑">
    <a href="/tools/">← 返回小工具</a>
    <span class="tool-crumb-hint">${esc(t.hint)}</span>
  </nav>
  ${t.main}
</div>`,
  }));
}

const latest = posts.reduce((d, p) => ((p.updated || p.date) > d ? p.updated || p.date : d), '');

// 站内搜索索引（包含文章、小工具与 B-612 星空收藏馆）
await write('search.json', JSON.stringify([
  {
    title: 'QIYU的星空小世界 · B-612',
    url: '/b612/',
    date: latest,
    category: 'B-612',
    tags: ['Steam', '游戏', '成就', '星空'],
    summary: 'QIYU的独立星空小世界：收藏玩过的 Steam 游戏、全成就殿堂与最稀有星光成就。',
    text: 'B-612 星空小世界 Steam 游戏 成就 全成就 稀有成就 游玩时长 游戏库',
  },
  ...TOOLS.map((t) => ({
    title: t.title, url: t.url, date: t.date, category: '小工具', tags: t.tags, summary: t.summary, text: t.summary,
  })),
  ...posts.map((p) => ({
    title: p.title, url: p.url, date: p.date, category: p.category, tags: p.tags, summary: p.summary,
    text: stripTags(p.html).replace(/\s+/g, ' ').slice(0, 6000),
  })),
]));

// RSS（附带完整正文 content:encoded，方便阅读器直接全文阅读）
const rfc822 = (d) => new Date(`${d}T00:00:00+08:00`).toUTCString();
const rssHtml = (p) => {
  const cover = p.cover ? `<p><img src="${ORIGIN}${p.cover}" alt="${esc(p.title)}"></p>\n` : '';
  const body = p.html.replace(/(src|href)="\/(?!\/)/g, `$1="${ORIGIN}/`);
  return (cover + body).replace(/]]>/g, ']]]]><![CDATA[>');
};
await write('feed.xml', `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
  <title>${SITE_NAME}</title>
  <link>${ORIGIN}/</link>
  <atom:link href="${ORIGIN}/feed.xml" rel="self" type="application/rss+xml"/>
  <description>保持热爱，奔赴山海。</description>
  <language>zh-CN</language>
${posts.slice(0, 20).map((p) => `  <item>
    <title>${esc(p.title)}</title>
    <link>${ORIGIN}${p.url}</link>
    <guid>${ORIGIN}${p.url}</guid>
    <pubDate>${rfc822(p.date)}</pubDate>
    <category>${esc(p.category)}</category>
    <description>${esc(p.summary)}</description>
    <content:encoded><![CDATA[${rssHtml(p)}]]></content:encoded>
  </item>`).join('\n')}
</channel>
</rss>
`);

// 站点地图和 robots.txt：告诉搜索引擎有哪些页面（404 不放进去）
const sitemapUrls = [
  { loc: '/', lastmod: latest },
  ...posts.map((p) => ({ loc: p.url, lastmod: p.updated || p.date })),
  { loc: '/archives/', lastmod: latest },
  { loc: '/categories/', lastmod: latest },
  { loc: '/tags/', lastmod: latest },
  { loc: '/tools/', lastmod: TOOLS.map((t) => t.date).sort().pop() || latest },
  ...TOOLS.map((t) => ({ loc: t.url, lastmod: t.date })),
  { loc: '/b612/', lastmod: latest },
  { loc: '/about/' },
];
await write('sitemap.xml', `<?xml version="1.0" encoding="utf-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapUrls.map((u) => `  <url><loc>${ORIGIN}${encodeURI(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}
</urlset>
`);
await write('robots.txt', `User-agent: *
Allow: /

Sitemap: ${ORIGIN}/sitemap.xml
`);

await checkTitleFont([home, ...written]);
console.log(`博客已生成：${posts.length} 篇文章`);
