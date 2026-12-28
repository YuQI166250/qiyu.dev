// 把无人岛（private/posts/）里的文章一键带回公开博客（content/posts/）。
// 用法：
//   node scripts/publish-from-island.mjs                  （列出岛上现有的文章）
//   node scripts/publish-from-island.mjs <slug>           （移到公开博客、去掉 draft/pin 并重建）
//   node scripts/publish-from-island.mjs <slug> --copy    （复制一份到公开博客，岛上保留原稿）
//   node scripts/publish-from-island.mjs <slug> --force   （允许覆盖同名的公开文章）
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { frontMatter } from './markdown.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PRIVATE_DIR = path.join(ROOT, 'private');
const PRIVATE_POSTS = path.join(PRIVATE_DIR, 'posts');
const KEY_FILE = path.join(PRIVATE_DIR, '.island-key');
const PUBLIC_POSTS = path.join(ROOT, 'content', 'posts');

const formatLocalDate = (d = new Date()) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const args = process.argv.slice(2);
const copyOnly = args.includes('--copy');
const force = args.includes('--force');
const rawSlug = args.find((a) => !a.startsWith('--'));
const slug = rawSlug ? rawSlug.replace(/\.md$/i, '') : '';

async function listPrivatePosts() {
  if (!existsSync(PRIVATE_POSTS)) {
    console.log('还没有 private/posts/ 目录，先运行一次 node scripts/build-island.mjs 即可初始化。');
    return;
  }
  const files = (await readdir(PRIVATE_POSTS)).filter((f) => f.endsWith('.md')).sort();
  if (!files.length) {
    console.log('无人岛里目前还没有文章。');
    return;
  }
  console.log('无人岛里的文章：\n');
  const rows = [];
  for (const file of files) {
    const s = file.replace(/\.md$/, '');
    const full = path.join(PRIVATE_POSTS, file);
    const [src, info] = await Promise.all([readFile(full, 'utf8'), stat(full)]);
    const { meta } = frontMatter(src);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(meta.date || '')) ? meta.date : formatLocalDate(info.mtime);
    const cat = meta.category || '随记';
    const flags = `${meta.pin === true ? '[置顶] ' : ''}${meta.draft === true ? '[草稿] ' : ''}`;
    rows.push({ s, date, cat, title: `${flags}${meta.title || s}` });
  }
  const padSlug = Math.max(...rows.map((r) => r.s.length), 8);
  for (const r of rows) {
    console.log(`  ${r.s.padEnd(padSlug)}  ${r.date}  ${r.cat}  ${r.title}`);
  }
  console.log('\n用法：');
  console.log('  node scripts/publish-from-island.mjs <slug>          （带回公开海边并重新生成）');
  console.log('  node scripts/publish-from-island.mjs <slug> --copy   （复制一份到公开博客，岛上保留原稿）');
}

function cleanFrontMatterForPublic(src) {
  const clean = src.replace(/^\uFEFF/, '');
  const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n?)/.exec(clean);
  if (!fmMatch) return { text: clean, stripped: [], addedDate: '' };
  const eol = clean.includes('\r\n') ? '\r\n' : '\n';
  const stripped = [];
  let hasValidDate = false;
  const kept = [];
  for (const line of fmMatch[1].split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^draft:\s*true$/i.test(trimmed)) { stripped.push('draft: true'); continue; }
    if (/^pin:\s*true$/i.test(trimmed)) { stripped.push('pin: true'); continue; }
    const dm = /^date:\s*(.+)$/.exec(trimmed);
    if (dm && /^\d{4}-\d{2}-\d{2}$/.test(dm[1].trim().replace(/^["']|["']$/g, ''))) {
      hasValidDate = true;
    }
    kept.push(line);
  }
  let addedDate = '';
  if (!hasValidDate) {
    addedDate = formatLocalDate();
    kept.push(`date: ${addedDate}`);
  }
  const rest = clean.slice(fmMatch[0].length);
  return { text: `---${eol}${kept.join(eol)}${eol}---${fmMatch[2]}${rest}`, stripped, addedDate };
}

function findRelativeImages(body) {
  const found = [];
  for (const m of body.matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const target = m[1];
    if (!/^(?:https?:|data:|\/)/i.test(target)) found.push(target);
  }
  return found;
}

async function main() {
  if (!slug) {
    await listPrivatePosts();
    return;
  }
  if (!/^[\w-]+$/.test(slug)) {
    throw new Error(`文件名只能包含英文字母、数字和 - _：${slug}`);
  }
  const srcPath = path.join(PRIVATE_POSTS, `${slug}.md`);
  if (!existsSync(srcPath)) {
    throw new Error(`在 private/posts/ 里找不到 ${slug}.md`);
  }
  const dstPath = path.join(PUBLIC_POSTS, `${slug}.md`);
  if (existsSync(dstPath) && !force) {
    throw new Error(`公开博客里已存在 content/posts/${slug}.md；如要覆盖请加上 --force。`);
  }

  const raw = await readFile(srcPath, 'utf8');
  const { meta, body } = frontMatter(raw);
  if (!meta.title) {
    throw new Error(`这篇文章缺少 title: 字段，请先在 ${srcPath} 的 front matter 里补上标题。`);
  }

  const { text, stripped, addedDate } = cleanFrontMatterForPublic(raw);
  await mkdir(PUBLIC_POSTS, { recursive: true });
  await writeFile(dstPath, text, 'utf8');
  if (!copyOnly) await rm(srcPath);

  console.log(`${copyOnly ? '已复制' : '已带回'}到公开博客：content/posts/${slug}.md`);
  if (stripped.length) console.log(`已自动清理字段：${stripped.join('、')}`);
  if (addedDate) console.log(`已补上发布日期：date: ${addedDate}`);

  const relImgs = findRelativeImages(body);
  if (meta.cover && !/^(?:https?:|data:|\/)/i.test(String(meta.cover))) relImgs.unshift(String(meta.cover));
  if (relImgs.length) {
    console.warn(`提醒：文中引用了本地相对图片（${relImgs.join('、')}），请记得把对应文件复制到 site/assets/posts/ 并改成 /assets/posts/... 路径。`);
  }

  console.log('\n正在重新生成公开博客……');
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-blog.mjs')], { stdio: 'inherit' });

  if (!copyOnly) {
    const hasKey = Boolean(process.env.ISLAND_KEY?.trim()) || existsSync(KEY_FILE);
    if (hasKey) {
      console.log('\n正在刷新无人岛密文……');
      execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-island.mjs')], { stdio: 'inherit' });
    } else {
      console.log('\n提醒：这篇文章已从 private/posts/ 移出，请记得运行 node scripts/build-island.mjs 刷新无人岛密文。');
    }
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
