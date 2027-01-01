// 共享的 Markdown 与 front matter 解析器（公开博客与海边阁楼共用，零依赖）。
import { existsSync } from 'node:fs';
import path from 'node:path';
import { highlight } from './highlight.mjs';
import { tex2mathml } from './tex2mathml.mjs';
import { imageSize } from './image-size.mjs';

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const stripTags = (html) => html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
export const anchor = (prefix, name) => `${prefix}-${String(name).trim().replace(/\s+/g, '-')}`;
const CJK = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;

export const wordCount = (text) =>
  (text.match(/[\u3400-\u9fff]/g) || []).length + (text.match(/[A-Za-z0-9_]+(?:['.-][A-Za-z0-9_]+)*/g) || []).length;

export function frontMatter(src) {
  const clean = src.replace(/^\uFEFF/, '');
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(clean);
  if (!m) return { meta: {}, body: clean };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([\w-]+):\s*(.*)$/.exec(line.trim());
    if (!kv) continue;
    let value = kv[2].trim();
    if (/^\[.*\]$/.test(value)) value = value.slice(1, -1).split(',').map((v) => v.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    else value = value.replace(/^["']|["']$/g, '');
    if (value === 'true') value = true;
    if (value === 'false') value = false;
    meta[kv[1]] = value;
  }
  return { meta, body: clean.slice(m[0].length) };
}

// 图片：滚到附近才加载、在后台解码；站内的图片读出宽高写上，加载时排版不跳。
// options.resolveImage(src, alt) 可把本地私密图片转成 { src: dataUri, width, height }。
export function renderImg(src, alt, { siteDir, resolveImage } = {}) {
  if (resolveImage) {
    const resolved = resolveImage(src, alt);
    if (resolved) {
      const w = resolved.width ? ` width="${resolved.width}"` : '';
      const h = resolved.height ? ` height="${resolved.height}"` : '';
      return `<img src="${esc(resolved.src)}" alt="${alt}"${w}${h} loading="lazy" decoding="async">`;
    }
  }
  const size = siteDir && src.startsWith('/') && !src.startsWith('//')
    ? imageSize(path.join(siteDir, decodeURI(src)))
    : null;
  return `<img src="${src}" alt="${alt}"${size ? ` width="${size.width}" height="${size.height}"` : ''} loading="lazy" decoding="async">`;
}

// 公式：$…$ 行内、单独成段的 $$…$$ 居中显示，生成时转成 MathML（scripts/tex2mathml.mjs）；写错了就原样显示源码
const mathHtml = (tex, display) => {
  try {
    return tex2mathml(tex.trim(), display);
  } catch (err) {
    console.warn(`公式没能转换（${err.message}），按原样显示：${tex}`);
    return `<code class="math-raw">${esc(display ? `$$${tex}$$` : `$${tex}$`)}</code>`;
  }
};

// $ 后紧跟非空白、结尾 $ 前也不是空白、后面不接数字，才算公式（「花了 $5 和 $10」不会被误认）
const INLINE_MATH = /(?<![\\$\w])\$(?=\S)([^$\n]*?[^\s\\])\$(?![\w$])/g;

function inline(text, options) {
  const codes = [];
  let s = text.replace(/`([^`]+)`/g, (_, c) => `\u0000${codes.push(`<code>${esc(c)}</code>`) - 1}\u0000`);
  s = s.replace(INLINE_MATH, (_, tex) => `\u0000${codes.push(mathHtml(tex, false)) - 1}\u0000`);
  s = esc(s);
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => renderImg(src, alt, options));
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) =>
    /^https?:/.test(href) ? `<a href="${href}" target="_blank" rel="noopener">${label}</a>` : `<a href="${href}">${label}</a>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>').replace(/~~([^~]+)~~/g, '<del>$1</del>');
  s = s.replace(/ {2,}\n/g, '<br>\n');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[i]);
}

// 中文行之间直接相连，英文行之间补一个空格
const joinLines = (lines) => lines.reduce((acc, line) => !acc ? line : acc + (CJK.test(acc.at(-1)) || CJK.test(line[0]) ? '' : ' ') + line, '');

export function markdown(src, options = {}) {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out = [], toc = [], used = new Set();
  let i = 0;
  const heading = (level, text) => {
    const html = inline(text, options);
    let id = stripTags(html).trim().toLowerCase().replace(/[\s/?#%&'"<>]+/g, '-').replace(/^-|-$/g, '') || 'section';
    for (let n = 2; used.has(id); n++) id = id.replace(/-\d+$/, '') + '-' + n;
    used.add(id);
    if (level <= 3) toc.push({ level, id, text: stripTags(html) });
    out.push(`<h${level} id="${id}">${html}</h${level}>`);
  };
  const isBlockStart = (l) => /^(```|\$\$|#{1,4}\s|>|\s*([-*+]|\d+\.)\s|\|)/.test(l) || /^(-{3,}|\*{3,})\s*$/.test(l) || /^<!--.*-->\s*$/.test(l);

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^<!--.*-->\s*$/.test(line)) { i++; continue; } // <!-- more --> 等注释
    let m;
    if ((m = /^```\s*([\w+-]*)/.exec(line))) {
      const body = [];
      for (i++; i < lines.length && !/^```\s*$/.test(lines[i]); i++) body.push(lines[i]);
      i++;
      out.push(`<pre${m[1] ? ` data-lang="${esc(m[1])}"` : ''}><code>${highlight(body.join('\n'), m[1]).map((l) => `<span class="line">${l}</span>`).join('')}</code></pre>`);
      continue;
    }
    if (/^\$\$/.test(line)) {
      const body = [line.replace(/^\$\$/, '')];
      while (!/\$\$\s*$/.test(body.at(-1)) && i + 1 < lines.length) body.push(lines[++i]);
      i++;
      out.push(`<div class="math-block">${mathHtml(body.join('\n').replace(/\$\$\s*$/, ''), true)}</div>`);
      continue;
    }
    if ((m = /^(#{1,4})\s+(.*?)\s*#*$/.exec(line))) { heading(Math.max(2, m[1].length), m[2]); i++; continue; }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
    if (/^>/.test(line)) {
      const body = [];
      for (; i < lines.length && /^>/.test(lines[i]); i++) body.push(lines[i].replace(/^>\s?/, ''));
      out.push(`<blockquote>${markdown(body.join('\n'), options).html}</blockquote>`);
      continue;
    }
    if ((m = /^\s*([-*+]|\d+\.)\s+/.exec(line))) {
      const ordered = /\d/.test(m[1]);
      const items = [];
      while (i < lines.length) {
        const item = /^\s*([-*+]|\d+\.)\s+(.*)$/.exec(lines[i]);
        if (item && /\d/.test(item[1]) === ordered) { items.push([item[2]]); i++; continue; }
        if (items.length && /^\s{2,}\S/.test(lines[i])) { items.at(-1).push(lines[i].trim()); i++; continue; }
        break;
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${items.map((it) => `<li>${inline(joinLines(it), options)}</li>`).join('')}</${tag}>`);
      continue;
    }
    if (/^\|/.test(line) && i + 1 < lines.length && /^\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(line);
      const aligns = cells(lines[i + 1]).map((c) => (c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : ''));
      const rows = [];
      for (i += 2; i < lines.length && /^\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      const td = (tag, c, k) => `<${tag}${aligns[k] ? ` style="text-align:${aligns[k]}"` : ''}>${inline(c, options)}</${tag}>`;
      out.push(`<div class="table-wrap"><table><thead><tr>${head.map((c, k) => td('th', c, k)).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, k) => td('td', c, k)).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if ((m = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(line))) {
      out.push(`<figure>${renderImg(m[2], esc(m[1]), options)}${m[1] ? `<figcaption>${esc(m[1])}</figcaption>` : ''}</figure>`);
      i++; continue;
    }
    const para = [];
    for (; i < lines.length && lines[i].trim() && (!para.length || !isBlockStart(lines[i])); i++) para.push(lines[i].replace(/^\s+/, ''));
    out.push(`<p>${inline(joinLines(para), options)}</p>`);
  }
  return { html: out.join('\n'), toc };
}

export function resolveSiteImage(siteDir, src) {
  if (!siteDir || !src.startsWith('/') || src.startsWith('//')) return null;
  const file = path.join(siteDir, decodeURI(src));
  if (!existsSync(file)) return null;
  return imageSize(file);
}
