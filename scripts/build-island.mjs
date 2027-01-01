// 无人岛加密打包器：把本地 private/posts/*.md（被 .gitignore 忽略）编译并用 AES-256-GCM 加密成 site/island/vault.json。
// 零依赖，只需要 Node.js。
//
// 用法：
//   node scripts/build-island.mjs           （按环境变量 ISLAND_KEY → private/.island-key → 交互输入的顺序取钥匙）
//   node scripts/build-island.mjs --new-key （重新设置登岛钥匙并重打包）
import { webcrypto as crypto } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { imageSize } from './image-size.mjs';
import { frontMatter, markdown, stripTags, wordCount } from './markdown.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = path.join(ROOT, 'site');
const PRIVATE_DIR = path.join(ROOT, 'private');
const PRIVATE_POSTS = path.join(PRIVATE_DIR, 'posts');
const PRIVATE_ASSETS = path.join(PRIVATE_DIR, 'assets');
const KEY_FILE = path.join(PRIVATE_DIR, '.island-key');
const VISITOR_KEY = path.join(PRIVATE_DIR, '.visitor-key.json');
const VISITOR_PUBLIC = path.join(ROOT, 'content', 'visitor-key.json');
const VAULT_OUT = path.join(SITE, 'island', 'vault.json');

const ITERATIONS = 300000;
const MAX_WARN_BYTES = 4 * 1024 * 1024;
const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

const formatLocalDate = (d = new Date()) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const SAMPLE_README = `# 无人岛（仅本机保留）

这里存放的所有文件都被 \`.gitignore\` 忽略，**不会上传到公开 GitHub 仓库**。
只有运行 \`node scripts/build-island.mjs\` 后生成并加密的 \`site/island/vault.json\` 会随着网站发布。

## 怎么登岛

- 在任意页面的海边模式下，滚到最底下**连点页脚的小帆船 5 下**，就会悄悄驶向 \`/island/\`（在岛上再连点小船 5 下就会划回首页）。
- 也可以直接在浏览器访问 \`qiyu.dev/island/\` 或存个书签。

## 目录

- \`posts/*.md\`：写给自己看的文章、日记、草稿、碎碎念（文件名用英文、数字、\`-\` 或 \`_\`）。
- \`assets/\`：想放进私密文章里的本地小图（打包时会自动转成内联数据一起加密；尽量保持图片轻量）。
- \`.island-key\`：可选，记住你的登岛钥匙（同样不会被 Git 提交）。

## 常用命令

\`\`\`bash
# 1. 把岛上文章加密打包到 site/island/vault.json
node scripts/build-island.mjs

# 2. 更换登岛钥匙并重新打包
node scripts/build-island.mjs --new-key

# 3. 查看无人岛里有哪些文章
node scripts/publish-from-island.mjs

# 4. 把某篇带回公开海边（自动去掉 draft / pin 并重建）
node scripts/publish-from-island.mjs <slug>

# 5. 复制一份到公开博客，岛上保留原稿
node scripts/publish-from-island.mjs <slug> --copy
\`\`\`

## front matter 字段（全部可选）

\`\`\`yaml
---
title: 文章标题           # 不写就取正文第一个 # 标题，再不行就用文件名
date: 2026-12-28          # 不写就用文件修改日期
category: 随记            # 不写默认「随记」
tags: [碎碎念, 草稿]
summary: 一两句摘要       # 不写就自动摘取第一段
draft: true               # 岛上仍然可见，并带「草稿」标记
pin: true                 # 置顶显示
cover: ../assets/xxx.webp # 也可引用本地私密图片，会被一起加密
---
\`\`\`
`;

const SAMPLE_POST = `---
title: 无人岛第一封信
date: ${formatLocalDate()}
category: 随记
tags: [无人岛, 碎碎念]
pin: true
summary: 乘着页脚的小帆船来到这里。明文留在本机 private/，网站上存的是加密后的密文。
---

把小船停好，海风还是同一阵海风，只是这座小岛不对外开放。

> 这里可以写得很随意、很零碎，不用担心「会不会有人在看」。

<!-- more -->

## 这座小岛怎么用

- **秘密登岛方式**：在海边模式（白天、黄昏、夜晚）下，滑到页面最底下**连点页脚的小帆船 5 下**，就能直接驶向 \`/island/\`（在岛上再连点小船 5 下就会划回首页）；
- **安全存放**：明文文章都放在本机的 \`private/posts/\` 里，已经被 \`.gitignore\` 挡在公开仓库之外；
- **打包更新**：每次写完或改完，在本机运行 \`node scripts/build-island.mjs\`，它会自动加密打包成 \`site/island/vault.json\`；
- **带回公开海边**：哪天觉得某篇挺适合放到外面，运行下面这行命令就行：

\`\`\`bash
node scripts/publish-from-island.mjs welcome-island
\`\`\`

不想删掉岛上的原稿？加上 \`--copy\` 即可。

你可以随时删掉或改写这篇样例笔记，把真正想给自己留下的东西放进来。
`;

async function ensureBootstrap() {
  if (existsSync(PRIVATE_POSTS)) return;
  await mkdir(PRIVATE_POSTS, { recursive: true });
  await mkdir(PRIVATE_ASSETS, { recursive: true });
  await writeFile(path.join(PRIVATE_DIR, 'README.md'), SAMPLE_README, 'utf8');
  await writeFile(path.join(PRIVATE_POSTS, 'welcome-island.md'), SAMPLE_POST, 'utf8');
  console.log('已初始化本地 private/ 目录，并生成了样例文章 welcome-island.md 与使用说明 README.md。');
}

function resolvePrivateImage(src) {
  if (!src || /^(?:https?:|data:|\/)/i.test(src)) return null;
  const clean = decodeURI(src.split(/[?#]/)[0]);
  const candidates = [
    path.resolve(PRIVATE_POSTS, clean),
    path.resolve(PRIVATE_DIR, clean),
  ];
  for (const file of candidates) {
    const insidePrivate = file === PRIVATE_DIR || file.startsWith(PRIVATE_DIR + path.sep);
    if (!insidePrivate || !existsSync(file)) continue;
    const ext = path.extname(file).toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!mime) continue;
    const buf = readFileSync(file);
    const size = imageSize(file);
    return {
      src: `data:${mime};base64,${buf.toString('base64')}`,
      width: size?.width,
      height: size?.height,
    };
  }
  return null;
}

function firstHeading(body) {
  const m = /^\s*#\s+(.+?)\s*#*$/m.exec(body);
  return m ? m[1].trim() : '';
}

async function loadPrivatePosts() {
  const files = (await readdir(PRIVATE_POSTS).catch(() => [])).filter((f) => f.endsWith('.md'));
  const posts = [];
  for (const file of files) {
    const slug = file.replace(/\.md$/, '');
    if (!/^[\w-]+$/.test(slug)) {
      console.warn(`跳过文件名不合规范的文章（仅用英文、数字、- _）：${file}`);
      continue;
    }
    const fullPath = path.join(PRIVATE_POSTS, file);
    const [raw, info] = await Promise.all([readFile(fullPath, 'utf8'), stat(fullPath)]);
    const { meta, body } = frontMatter(raw);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(meta.date || '')) ? String(meta.date) : formatLocalDate(info.mtime);
    const updated = /^\d{4}-\d{2}-\d{2}$/.test(String(meta.updated || '')) && meta.updated !== date ? String(meta.updated) : '';
    const title = String(meta.title || firstHeading(body) || slug).trim();
    const category = String(meta.category || '随记').trim() || '随记';
    const tags = Array.isArray(meta.tags) ? meta.tags.map(String).filter(Boolean) : meta.tags ? [String(meta.tags)] : [];
    const { html, toc } = markdown(body, { siteDir: SITE, resolveImage: resolvePrivateImage });
    const more = body.indexOf('<!-- more -->');
    const lead = more > 0
      ? stripTags(markdown(body.slice(0, more), { siteDir: SITE, resolveImage: resolvePrivateImage }).html)
      : stripTags(html.split('\n').find((l) => l.startsWith('<p>')) || '');
    const summary = String(meta.summary || lead).replace(/\s+/g, ' ').trim();
    const plain = stripTags(html).replace(/\s+/g, ' ').trim();
    const coverRaw = meta.cover ? String(meta.cover) : '';
    const coverInlined = coverRaw ? resolvePrivateImage(coverRaw) : null;
    posts.push({
      slug,
      title,
      date,
      updated,
      category,
      tags,
      draft: meta.draft === true,
      pin: meta.pin === true,
      cover: coverInlined ? coverInlined.src : coverRaw,
      summary,
      html,
      toc,
      words: wordCount(plain),
      text: plain.slice(0, 8000),
    });
  }
  return posts.sort((a, b) => {
    if (a.pin !== b.pin) return a.pin ? -1 : 1;
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return a.slug.localeCompare(b.slug);
  });
}

async function deriveKey(pass, salt, iterations = ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

// 访客簿的一对钥匙：公钥公开，给 sync-visitors.mjs 加密用；私钥只在本机和加密后的 vault.json 里
async function visitorKey() {
  if (existsSync(VISITOR_KEY)) return JSON.parse(await readFile(VISITOR_KEY, 'utf8'));
  if (existsSync(VISITOR_PUBLIC)) throw new Error('找不到 private/.visitor-key.json。它和 content/visitor-key.json 是一对，丢了访客簿就打不开；想换一对新的，先删掉 content/visitor-key.json 再运行。');
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pick = ({ kty, crv, x, y, d }) => (d ? { kty, crv, x, y, d } : { kty, crv, x, y });
  const secret = pick(await crypto.subtle.exportKey('jwk', pair.privateKey));
  await writeFile(VISITOR_KEY, JSON.stringify(secret) + '\n', 'utf8');
  await writeFile(VISITOR_PUBLIC, JSON.stringify(pick(await crypto.subtle.exportKey('jwk', pair.publicKey))) + '\n', 'utf8');
  return secret;
}

async function resolvePassphrase(forceNew) {
  if (!forceNew) {
    const envKey = process.env.ISLAND_KEY?.trim();
    if (envKey) return envKey;
    if (existsSync(KEY_FILE)) {
      const saved = (await readFile(KEY_FILE, 'utf8')).trim();
      if (saved) return saved;
    }
  }
  const rl = createInterface({ input: stdin });
  const lines = rl[Symbol.asyncIterator]();
  const ask = async (label) => {
    stdout.write(label);
    const { value } = await lines.next();
    return String(value ?? '').trim();
  };
  try {
    const pass = await ask('输入登岛钥匙（至少 4 位）：');
    if (pass.length < 4) throw new Error('钥匙至少需要 4 位字符。');
    const isSettingNew = forceNew || !existsSync(KEY_FILE);
    if (isSettingNew) {
      const confirm = await ask('再输一遍确认：');
      if (confirm !== pass) throw new Error('两次输入的钥匙不一致，已取消。');
    }
    const saveAns = await ask('是否把钥匙保存在本机 private/.island-key（已被 .gitignore 忽略，不会上传 GitHub）以便下次直接打包？[y/N] ');
    if (/^y(es)?$/i.test(saveAns)) {
      await mkdir(PRIVATE_DIR, { recursive: true });
      await writeFile(KEY_FILE, pass + '\n', 'utf8');
      console.log('钥匙已保存到本机 private/.island-key。');
    }
    return pass;
  } finally {
    rl.close();
  }
}

async function main() {
  const forceNew = process.argv.includes('--new-key');
  await ensureBootstrap();
  const posts = await loadPrivatePosts();
  const pass = await resolvePassphrase(forceNew);
  if (pass.length < 4) throw new Error('钥匙至少需要 4 位字符。');

  const payload = JSON.stringify({
    v: 1,
    updatedAt: formatLocalDate(),
    posts,
    visitorKey: await visitorKey(),
  });

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt, ITERATIONS);
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(payload)),
  );
  const packed = Buffer.concat([salt, iv, cipher]).toString('base64');

  // 立刻解密自检一次，确保生成的密文完好可读
  const raw = Buffer.from(packed, 'base64');
  const checkPlain = new TextDecoder().decode(
    await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: raw.subarray(16, 28) },
      await deriveKey(pass, raw.subarray(0, 16), ITERATIONS),
      raw.subarray(28),
    ),
  );
  const parsed = JSON.parse(checkPlain);
  if (!Array.isArray(parsed.posts) || parsed.posts.length !== posts.length) {
    throw new Error('加密自检失败，没有写入 vault.json。');
  }

  const outJson = JSON.stringify({ v: 1, iter: ITERATIONS, data: packed });
  await mkdir(path.dirname(VAULT_OUT), { recursive: true });
  await writeFile(VAULT_OUT, outJson, 'utf8');

  const kb = (Buffer.byteLength(outJson, 'utf8') / 1024).toFixed(1);
  console.log(`无人岛已加密打包：${posts.length} 篇文章，共 ${kb} KB → site/island/vault.json`);
  if (Buffer.byteLength(outJson, 'utf8') > MAX_WARN_BYTES) {
    console.warn('提醒：vault.json 已超过 4 MB，建议压缩一下内联图片，免得手机打开太慢。');
  }
  console.log('提交并推送 site/island/ 后，即可在 qiyu.dev/island/（或连点页脚小船 5 下）登岛查看。');
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
