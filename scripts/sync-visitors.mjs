// 访客簿数据：从 Cloudflare Web Analytics 取访问记录，用公钥加密成 site/island/visitors.json，只有登岛后才能解开。
// 私钥锁在无人岛的 vault.json 里（见 build-island.mjs），这里只需要 content/visitor-key.json 里的公钥。
// 部署日志是公开的：这里不打印任何访问数字。
//
// 用法：CF_ANALYTICS_TOKEN=… node scripts/sync-visitors.mjs
//       node scripts/sync-visitors.mjs --sample   （本地预览用的示例数据，页面上会标明）
import { webcrypto as crypto } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'site', 'island', 'visitors.json');
const LIVE = 'https://qiyu.dev/island/visitors.json';
// 账号和站点的编号不是密钥，没有 token 什么也取不到
const ACCOUNT = '164d8e4b6b255ebbc7b8cc950b5d0588';
const SITE_TAG = '96da14517cc247deac0537e7312ee1c5';
const MIN = 60000, DAY = 86400000;
const SINCE = Date.parse('2027-01-01T00:00:00Z'); // 从这天开始有统计
const MAX_DAYS = 180, WINDOW = 7 * DAY, LIMIT = 10000;
const PAD = 32 * 1024; // 补齐到 32 KB 的整数倍，别人看文件大小猜不出访问量

const publicKey = JSON.parse(await readFile(path.join(ROOT, 'content', 'visitor-key.json'), 'utf8'));

const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const QUERY = `query Visits($account: string!, $filter: AccountRumPageloadEventsAdaptiveGroupsFilter_InputObject!) {
  viewer { accounts(filter: { accountTag: $account }) {
    groups: rumPageloadEventsAdaptiveGroups(filter: $filter, limit: ${LIMIT}) {
      count
      sum { visits }
      dimensions { datetimeMinute countryName requestPath deviceType userAgentBrowser refererHost }
    }
  } }
}`;

async function request(token, from, to) {
  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      query: QUERY,
      variables: { account: ACCOUNT, filter: { AND: [{ siteTag: SITE_TAG, bot: 0, datetime_geq: iso(from), datetime_lt: iso(to) }] } },
    }),
    signal: AbortSignal.timeout(30000),
  });
  const body = await res.json().catch(() => null);
  if (res.status === 401 || res.status === 403) throw new Error('token 不对或权限不够');
  if (!res.ok || !body) throw new Error(`Cloudflare 返回 ${res.status}`);
  if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join('；'));
  const account = body.data?.viewer?.accounts?.[0];
  if (!account) throw new Error('token 看不到这个账号的数据');
  return account.groups;
}

// 每行：[分钟时间戳, 国家, 页面, 设备, 浏览器, 来源, 浏览页数, 访问次数]
async function fetchWindow(token, from, to) {
  const groups = await request(token, from, to).catch(() => request(token, from, to)); // 偶尔失败就再试一次
  if (groups.length >= LIMIT && to - from > MIN * 2) { // 一次装不下，对半拆开再取
    const mid = Math.floor((from + to) / 2 / MIN) * MIN;
    return [...await fetchWindow(token, from, mid), ...await fetchWindow(token, mid, to)];
  }
  return groups.map(({ count, sum, dimensions: d }) => [
    Date.parse(d.datetimeMinute), d.countryName || '', d.requestPath || '/', d.deviceType || '',
    d.userAgentBrowser || '', d.refererHost || '', count, sum.visits,
  ]);
}

async function fetchAll(token) {
  const now = Math.ceil(Date.now() / MIN) * MIN, start = Math.max(SINCE, now - MAX_DAYS * DAY), rows = [];
  // 从最近往回取；太早的数据 Cloudflare 可能已经不留了，取不到就停在那里
  for (let to = now; to > start; to -= WINDOW) {
    try { rows.push(...await fetchWindow(token, Math.max(start, to - WINDOW), to)); } catch (e) {
      if (to > now - 30 * DAY) throw e;
      console.log('更早的访问记录取不到了，只保留近期的。');
      break;
    }
  }
  return rows.sort((a, b) => a[0] - b[0]);
}

function sampleRows() {
  let seed = 612;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pick = (list) => { let n = rnd() * list.reduce((a, x) => a + x[1], 0); for (const [v, w] of list) if ((n -= w) < 0) return v; return list[0][0]; };
  const paths = [['/', 36], ['/b612/', 30], ['/posts/hello-seaside/', 14], ['/tools/exam-timer/', 11], ['/tools/', 6], ['/about/', 6], ['/tools/focus-timer/', 5]];
  const now = Date.now(), today = Math.floor((now + 8 * 3600e3) / DAY) * DAY - 8 * 3600e3, rows = [];
  for (let d = 61; d >= 0; d--) {
    const day = today - d * DAY, weekend = [0, 6].includes(new Date(day + 8 * 3600e3).getUTCDay());
    for (let i = Math.round((3 + (61 - d) * .13) * (weekend ? 1.6 : 1) * (.55 + rnd() * .9)); i > 0; i--) {
      let t = day + pick([[1, 2], [8, 4], [10, 6], [12, 11], [13, 8], [15, 6], [17, 7], [19, 11], [20, 15], [21, 18], [22, 16], [23, 9]]) * 3600e3 + Math.floor(rnd() * 60) * MIN;
      const from = pick([['CN', 70], ['US', 8], ['JP', 6], ['SG', 4], ['DE', 3], ['GB', 2]]), phone = rnd() < .58;
      const browser = phone ? pick([['MobileSafari', 5], ['ChromeMobile', 4]]) : pick([['Chrome', 5], ['Edge', 4], ['Safari', 2]]);
      let ref = pick([['', 60], ['www.google.com', 12], ['github.com', 10], ['www.bing.com', 8], ['www.bilibili.com', 6]]);
      for (let p = 0, n = 1 + Math.floor(rnd() * rnd() * 6); p < n; p++) {
        if (t <= now) rows.push([t, from, pick(paths), phone ? 'mobile' : 'desktop', browser, ref, 1, p ? 0 : 1]);
        t += (1 + Math.floor(rnd() * 3)) * MIN; ref = 'qiyu.dev';
      }
    }
  }
  return rows.sort((a, b) => a[0] - b[0]);
}

// 每次生成一把临时钥匙，和公钥算出共享密钥再加密；临时私钥用完就丢
async function seal(data) {
  const text = new TextEncoder().encode(JSON.stringify(data));
  const padded = new Uint8Array(Math.ceil((text.length + 1) / PAD) * PAD).fill(32);
  padded.set(text);
  const recipient = await crypto.subtle.importKey('jwk', publicKey, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const once = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: recipient }, once.privateKey, 256);
  const epk = new Uint8Array(await crypto.subtle.exportKey('raw', once.publicKey));
  const base = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: epk, info: new TextEncoder().encode('qiyu-visitors') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, padded));
  return JSON.stringify({ v: 1, data: Buffer.concat([epk, iv, cipher]).toString('base64') });
}

// 这次没取到：沿用线上那一份，页面会显示它是什么时候更新的
async function keepLive() {
  try {
    const res = await fetch(LIVE, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return;
    const text = await res.text();
    if (typeof JSON.parse(text).data === 'string') { await writeFile(OUT, text); console.log('访客簿：沿用线上的上一份数据。'); }
  } catch { /* 线上也没有就算了，页面会提示还没有数据 */ }
}

const token = process.env.CF_ANALYTICS_TOKEN?.trim();
if (process.argv.includes('--sample')) {
  await writeFile(OUT, await seal({ v: 1, sample: true, syncedAt: Date.now(), rows: sampleRows() }));
  console.log('访客簿：已生成示例数据（不要提交）。');
} else if (!token) {
  console.log('访客簿：没有设置 CF_ANALYTICS_TOKEN，跳过。');
  await keepLive();
} else {
  try {
    await writeFile(OUT, await seal({ v: 1, syncedAt: Date.now(), rows: await fetchAll(token) }));
    console.log('访客簿：数据已更新并加密。');
  } catch (e) {
    console.log(`::warning::访客簿没更新成功：${e.name === 'TimeoutError' || e.message === 'fetch failed' ? '连不上 Cloudflare' : e.message}`);
    await keepLive();
  }
}
