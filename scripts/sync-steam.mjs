// Steam 数据同步脚本：拉取 QIYU 的游戏库、游玩时长、成就与全球稀有度，生成 site/b612/steam-data.json。
// 主文件只放已解锁的成就；未解锁的按游戏拆到 site/b612/locked/<appid>.json，页面点开时才加载。
// 零依赖，仅使用 Node.js 内置模块。
//
// 支持两种模式：
//   A) 官方 Steam Web API（设置了环境变量 STEAM_API_KEY，或本机存在 .steam-key 文件时启用）
//   B) 公开 Steam 社区 XML + 免 Key 全球成就稀有度接口（无 Key 时自动降级使用）
//
// 用法：node scripts/sync-steam.mjs
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = path.join(ROOT, 'site', 'b612', 'steam-data.json');
const LOCKED_DIR = path.join(ROOT, 'site', 'b612', 'locked');
const CURATION_FILE = path.join(ROOT, 'content', 'b612-steam.json');
const PRIVATE_HIDDEN_FILE = path.join(ROOT, 'private', 'steam-hidden.json');
const KEY_FILE = path.join(ROOT, '.steam-key');

const STEAM_ID = process.env.STEAM_ID || '76561199012940151';
const MAX_ACH_GAMES = 250;
const REQUEST_TIMEOUT_MS = 12000;
const UA = 'Mozilla/5.0 (compatible; qiyu.dev-b612-sync/1.0)';

const round1 = (n) => Math.round((Number(n) || 0) * 10) / 10;
// 年份统一按北京时间算（与 site/b612-steam.js 一致），不受运行机器的时区影响
const beijingYear = (ts) => new Date((ts + 8 * 3600) * 1000).getUTCFullYear();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function resolveApiKey() {
  if (process.env.STEAM_API_KEY && process.env.STEAM_API_KEY.trim()) {
    return process.env.STEAM_API_KEY.trim();
  }
  if (!process.env.GITHUB_ACTIONS && existsSync(KEY_FILE)) {
    return readFile(KEY_FILE, 'utf8').then((s) => s.trim()).catch(() => '');
  }
  return Promise.resolve('');
}

async function loadPrivateHidden() {
  const ids = new Set();
  if (!process.env.GITHUB_ACTIONS && existsSync(PRIVATE_HIDDEN_FILE)) {
    try {
      const raw = JSON.parse(await readFile(PRIVATE_HIDDEN_FILE, 'utf8'));
      const list = Array.isArray(raw) ? raw : (Array.isArray(raw?.hidden) ? raw.hidden : []);
      for (const n of list) {
        const id = Number(n);
        if (Number.isFinite(id) && id > 0) ids.add(id);
      }
    } catch (err) {
      console.warn(`读取 ${PRIVATE_HIDDEN_FILE} 失败：${err.message}`);
    }
  }
  const envRaw = process.env.STEAM_HIDDEN_APPIDS || '';
  for (const part of envRaw.split(/[\s,;]+/)) {
    const id = Number(part.trim());
    if (Number.isFinite(id) && id > 0) ids.add(id);
  }
  return [...ids];
}

async function loadCuration() {
  const empty = { favoritesNote: '', favorites: [], pinned: [], hidden: [], extraAppIds: [], notes: {} };
  const privateHidden = await loadPrivateHidden();
  if (!existsSync(CURATION_FILE)) return { ...empty, hidden: privateHidden };
  try {
    const raw = JSON.parse(await readFile(CURATION_FILE, 'utf8'));
    const publicHidden = Array.isArray(raw.hidden) ? raw.hidden.map(Number).filter(Number.isFinite) : [];
    const favorites = Array.isArray(raw.favorites)
      ? raw.favorites
          .map((f) => ({
            appid: Number(f?.appid),
            badge: typeof f?.badge === 'string' ? f.badge.trim() : '',
            quote: typeof f?.quote === 'string' ? f.quote.trim() : '',
          }))
          .filter((f) => Number.isFinite(f.appid) && f.appid > 0)
      : [];
    return {
      favoritesNote: typeof raw.favoritesNote === 'string' ? raw.favoritesNote.trim() : '',
      favorites,
      pinned: Array.isArray(raw.pinned) ? raw.pinned.map(Number).filter(Number.isFinite) : [],
      hidden: [...new Set([...publicHidden, ...privateHidden])],
      extraAppIds: Array.isArray(raw.extraAppIds) ? raw.extraAppIds.map(Number).filter((n) => Number.isFinite(n) && n > 0) : [],
      notes: raw.notes && typeof raw.notes === 'object' ? raw.notes : {},
    };
  } catch (err) {
    console.warn(`读取 ${CURATION_FILE} 失败，使用默认配置：${err.message}`);
    return { ...empty, hidden: privateHidden };
  }
}

async function fetchWithRetry(url, { headers = {}, retries = 2, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, ...headers },
        signal: ctrl.signal,
      });
      if (res.status === 429 && attempt < retries) {
        clearTimeout(timer);
        await sleep(1200 * (attempt + 1));
        continue;
      }
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} for ${url}`);
        err.status = res.status;
        throw err;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await sleep(600 * (attempt + 1));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

async function fetchJson(url, opts) {
  const res = await fetchWithRetry(url, opts);
  return res.json();
}

async function fetchText(url, opts) {
  const res = await fetchWithRetry(url, opts);
  return res.text();
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

// ---------- 轻量 XML 工具（零依赖） ----------
function decodeXml(s) {
  if (!s) return '';
  return s
    .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&')
    .trim();
}

function xmlTag(xml, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = re.exec(xml);
  return m ? decodeXml(m[1]) : '';
}

function xmlAll(xml, tag) {
  const re = new RegExp(`<${tag}(\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  const out = [];
  let m;
  while ((m = re.exec(xml))) {
    out.push({ attrs: m[1] || '', inner: m[2] || '' });
  }
  return out;
}

function xmlAttr(attrs, name) {
  const re = new RegExp(`\\b${name}="([^"]*)"`, 'i');
  const m = re.exec(attrs || '');
  return m ? decodeXml(m[1]) : '';
}

// 公共免 Key 的全球成就解锁率接口
async function fetchGlobalPercentages(appid) {
  try {
    const data = await fetchJson(
      `https://api.steampowered.com/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid=${appid}`,
      { retries: 1, timeoutMs: 8000 }
    );
    const list = data?.achievementpercentages?.achievements;
    const map = new Map();
    if (Array.isArray(list)) {
      for (const item of list) {
        const pct = Number(item.percent);
        if (item.name && Number.isFinite(pct)) map.set(item.name, Math.max(0, Math.min(100, pct)));
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

function sortAchievements(list) {
  const unlocked = list.filter((a) => a.unlocked);
  const locked = list.filter((a) => !a.unlocked);
  unlocked.sort((a, b) => {
    const pa = a.percent > 0 ? a.percent : 101;
    const pb = b.percent > 0 ? b.percent : 101;
    if (pa !== pb) return pa - pb;
    return (b.unlockTime || 0) - (a.unlockTime || 0);
  });
  locked.sort((a, b) => {
    const pa = a.percent > 0 ? a.percent : -1;
    const pb = b.percent > 0 ? b.percent : -1;
    return pb - pa;
  });
  return [...unlocked, ...locked];
}

// ---------- Mode A: 官方 Steam Web API ----------
async function syncWithApiKey(apiKey, curation) {
  const base = 'https://api.steampowered.com';
  const [summaryData, ownedData, recentData, profileHtml] = await Promise.all([
    fetchJson(`${base}/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(apiKey)}&steamids=${STEAM_ID}`),
    fetchJson(`${base}/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(apiKey)}&steamid=${STEAM_ID}&include_appinfo=1&include_played_free_games=1`),
    fetchJson(`${base}/IPlayerService/GetRecentlyPlayedGames/v1/?key=${encodeURIComponent(apiKey)}&steamid=${STEAM_ID}&count=20`).catch(() => ({})),
    fetchText(`https://steamcommunity.com/profiles/${STEAM_ID}/`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 'Accept-Language': 'zh-CN,zh;q=0.9' },
      retries: 1,
      timeoutMs: 10000,
    }).catch(() => ''),
  ]);

  const player = summaryData?.response?.players?.[0] || {};
  const profile = {
    steamId: STEAM_ID,
    name: player.personaname || 'QIYU',
    avatar: player.avatarfull || player.avatarmedium || '',
    profileUrl: player.profileurl || `https://steamcommunity.com/profiles/${STEAM_ID}/`,
  };

  const owned = Array.isArray(ownedData?.response?.games) ? ownedData.response.games : [];
  const recent = Array.isArray(recentData?.response?.games) ? recentData.response.games : [];
  if (!owned.length && !recent.length) {
    return { status: 'private', message: 'Steam 未返回游戏列表，请在隐私设置中将「游戏详情」设为公开。', profile, totalGames: 0, games: [] };
  }

  const isAdultOnly = (g) => Array.isArray(g.content_descriptorids) && g.content_descriptorids.some((d) => d === 3 || d === 4);

  const gameMap = new Map();
  const autoHidden = new Set();
  for (const g of owned) {
    const id = Number(g.appid);
    if (isAdultOnly(g)) { autoHidden.add(id); continue; }
    gameMap.set(id, {
      appid: id,
      name: g.name || `App ${id}`,
      hours: round1((g.playtime_forever || 0) / 60),
      hours2w: round1((g.playtime_2weeks || 0) / 60),
      lastPlayed: Number(g.rtime_last_played || 0),
      fallbackImg: g.img_icon_url
        ? `https://media.steampowered.com/steamcommunity/public/images/apps/${g.appid}/${g.img_icon_url}.jpg`
        : '',
    });
  }
  for (const [idx, g] of recent.entries()) {
    const id = Number(g.appid);
    if (autoHidden.has(id) || isAdultOnly(g)) { autoHidden.add(id); continue; }
    const existing = gameMap.get(id);
    if (existing) {
      existing.hours2w = Math.max(existing.hours2w, round1((g.playtime_2weeks || 0) / 60));
      existing.hours = Math.max(existing.hours, round1((g.playtime_forever || 0) / 60));
      existing.isRecent = true;
      existing.recentRank = idx;
    } else {
      gameMap.set(id, {
        appid: id,
        name: g.name || `App ${id}`,
        hours: round1((g.playtime_forever || 0) / 60),
        hours2w: round1((g.playtime_2weeks || 0) / 60),
        lastPlayed: 0,
        isRecent: true,
        recentRank: idx,
        lastPlayedText: '',
        fallbackImg: '',
      });
    }
  }

  const hiddenSet = new Set([...curation.hidden, ...autoHidden]);
  const allGames = [...gameMap.values()];
  const played = allGames
    .filter((g) => g.hours > 0 && !hiddenSet.has(g.appid))
    .sort((a, b) => b.hours - a.hours);

  const achTargets = played.slice(0, MAX_ACH_GAMES);
  console.log(`Mode A (API Key)：库内 ${owned.length} 款，排除隐藏/受限后已玩 ${played.length} 款，正在拉取成就与稀有度…`);

  const steamPrivateSet = new Set();
  const achResults = await mapLimit(achTargets, 5, async (g) => {
    const [playerAch, schema, pctMap] = await Promise.all([
      fetchJson(`${base}/ISteamUserStats/GetPlayerAchievements/v1/?key=${encodeURIComponent(apiKey)}&steamid=${STEAM_ID}&appid=${g.appid}&l=schinese`, { retries: 1, timeoutMs: 10000 })
        .catch((err) => (err && err.status === 403 ? { playerstats: { error: 'Profile is not public' } } : null)),
      fetchJson(`${base}/ISteamUserStats/GetSchemaForGame/v2/?key=${encodeURIComponent(apiKey)}&appid=${g.appid}&l=schinese`, { retries: 1, timeoutMs: 10000 }).catch(() => null),
      fetchGlobalPercentages(g.appid),
    ]);
    if (playerAch?.playerstats?.error === 'Profile is not public') {
      steamPrivateSet.add(g.appid);
      return [];
    }
    const rawList = playerAch?.playerstats?.achievements;
    if (!playerAch?.playerstats?.success || !Array.isArray(rawList) || !rawList.length) {
      return [];
    }
    const schemaMap = new Map();
    const sList = schema?.game?.availableGameStats?.achievements;
    if (Array.isArray(sList)) {
      for (const s of sList) schemaMap.set(s.name, s);
    }
    return rawList.map((a) => {
      const s = schemaMap.get(a.apiname) || {};
      const unlocked = a.achieved === 1;
      const pct = pctMap.has(a.apiname) ? round1(pctMap.get(a.apiname)) : 0;
      return {
        id: a.apiname,
        name: a.name || s.displayName || a.apiname,
        desc: a.description || s.description || '',
        icon: unlocked ? (s.icon || s.icongray || '') : (s.icongray || s.icon || ''),
        unlocked,
        unlockTime: unlocked ? Number(a.unlocktime || 0) : 0,
        percent: pct,
      };
    });
  });

  const achByApp = new Map();
  achTargets.forEach((g, i) => achByApp.set(g.appid, achResults[i] || []));

  const visibleGames = played.filter((g) => !steamPrivateSet.has(g.appid));
  const publicTotal = parseTotalGamesCount(profileHtml);
  const excludedCount = new Set([...curation.hidden, ...autoHidden, ...steamPrivateSet]).size;
  const effectiveTotalGames = publicTotal > 0 ? publicTotal : Math.max(visibleGames.length, owned.length - excludedCount);

  if (steamPrivateSet.size) {
    console.log(`已自动跳过 ${steamPrivateSet.size} 款 Steam 私密游戏。`);
  }

  return {
    status: 'ok',
    source: 'web-api',
    profile,
    totalGames: effectiveTotalGames,
    games: visibleGames.map((g) => ({ ...g, achievements: achByApp.get(g.appid) || [] })),
  };
}

// ---------- Mode B: 公开 Steam 个人资料页 + 成就 XML + 免 Key 稀有度接口 ----------
function decodeHtml(s) {
  return decodeXml(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function parseRecentGames(html) {
  const results = [];
  const blocks = html.split(/<div class="recent_game">/i).slice(1);
  for (const block of blocks) {
    const appMatch = block.match(/steamcommunity\.com\/app\/(\d+)/i);
    if (!appMatch) continue;
    const appid = Number(appMatch[1]);
    if (!Number.isFinite(appid) || appid <= 0) continue;
    const nameMatch = block.match(/<div class="game_name">\s*<a[^>]*>([\s\S]*?)<\/a>/i);
    const name = nameMatch ? decodeHtml(nameMatch[1]) : '';
    const detailMatch = block.match(/<div class="game_info_details">([\s\S]*?)<\/div>/i);
    const detailText = detailMatch ? decodeHtml(detailMatch[1]) : '';
    // 匹配中文「总时数 12.3 小时」或英文「12.3 hrs on record」
    const hoursMatch = detailText.match(/(?:总时数|Total\s+playtime)?\s*([\d,]+(?:\.\d+)?)\s*(?:小时|hrs?\s+on\s+record)/i);
    const hours = hoursMatch ? round1(parseFloat(hoursMatch[1].replace(/,/g, '')) || 0) : 0;
    // 匹配「最后运行日期：12 月 30 日」或「last played on Dec 30」
    const lastMatch = detailText.match(/(?:最后运行日期[：:]\s*|last played on\s*)([^<\r\n]+)/i);
    const lastPlayedText = lastMatch ? lastMatch[1].replace(/\s+/g, ' ').trim() : '';
    results.push({ appid, name, hours, hours2w: 0, isRecent: true, recentRank: results.length, lastPlayedText });
  }
  return results;
}

function parseRecentTwoWeeksHours(html) {
  const m = html.match(/<div class="recentgame_quicklinks recentgame_recentplaytime">[\s\S]{0,240}?([\d,]+(?:\.\d+)?)\s*(?:小时|hours?)/i);
  if (!m) return 0;
  return round1(parseFloat(m[1].replace(/,/g, '')) || 0);
}

function parseTotalGamesCount(html) {
  const m = html.match(/\/games\/\?tab=all"[^>]*>[\s\S]{0,160}?<span class="profile_count_link_total">\s*([\d,]+)\s*<\/span>/i);
  if (m) return parseInt(m[1].replace(/,/g, ''), 10) || 0;
  return 0;
}

function parseShowcaseAppIds(html) {
  const ids = new Set();
  for (const re of [
    /steamcommunity\.com\/app\/(\d+)/gi,
    /store\.steampowered\.com\/app\/(\d+)/gi,
    /stats\/appid\/(\d+)/gi,
  ]) {
    let m;
    while ((m = re.exec(html))) {
      const id = Number(m[1]);
      if (Number.isFinite(id) && id > 0) ids.add(id);
    }
  }
  return [...ids];
}

async function syncWithPublicProfile(curation) {
  const profileXmlUrl = `https://steamcommunity.com/profiles/${STEAM_ID}/?xml=1`;
  const profileHtmlUrl = `https://steamcommunity.com/profiles/${STEAM_ID}/`;
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.5',
  };

  const [profileXml, profileHtml] = await Promise.all([
    fetchText(profileXmlUrl, { headers }),
    fetchText(profileHtmlUrl, { headers }).catch(() => ''),
  ]);

  const privacyState = xmlTag(profileXml, 'privacyState');
  const steamName = xmlTag(profileXml, 'steamID') || 'QIYU';
  const avatar = xmlTag(profileXml, 'avatarFull') || xmlTag(profileXml, 'avatarMedium') || '';
  const customURL = xmlTag(profileXml, 'customURL');
  const profile = {
    steamId: STEAM_ID,
    name: steamName,
    avatar,
    profileUrl: customURL
      ? `https://steamcommunity.com/id/${customURL}/`
      : `https://steamcommunity.com/profiles/${STEAM_ID}/`,
  };

  if (privacyState && privacyState !== 'public') {
    return {
      status: 'private',
      message: `Steam 资料当前未公开（privacyState=${privacyState}）。`,
      profile,
      totalGames: 0,
      partialLibrary: true,
      games: [],
    };
  }

  const hiddenSet = new Set(curation.hidden);
  const gameMap = new Map();
  for (const g of parseRecentGames(profileHtml)) {
    if (!hiddenSet.has(g.appid)) gameMap.set(g.appid, g);
  }
  for (const id of [...parseShowcaseAppIds(profileHtml), ...curation.extraAppIds]) {
    if (!hiddenSet.has(id) && !gameMap.has(id)) {
      gameMap.set(id, { appid: id, name: '', hours: 0, hours2w: 0 });
    }
  }

  const candidates = [...gameMap.values()].slice(0, MAX_ACH_GAMES);
  const totalGamesFromProfile = parseTotalGamesCount(profileHtml);
  const profileRecentHours = parseRecentTwoWeeksHours(profileHtml);

  if (!candidates.length) {
    return {
      status: 'private',
      message: '未从 Steam 公开主页找到可读取的游戏记录；配置 STEAM_API_KEY 后即可同步完整游戏库。',
      profile,
      totalGames: totalGamesFromProfile,
      partialLibrary: true,
      games: [],
    };
  }

  console.log(`Mode B (Public Profile)：识别到 ${candidates.length} 款公开展示/近期游玩游戏（主页显示总游戏数 ${totalGamesFromProfile || '未知'}），正在拉取成就与稀有度…`);

  const details = await mapLimit(candidates, 4, async (g) => {
    const achUrl = `https://steamcommunity.com/profiles/${STEAM_ID}/stats/appid/${g.appid}/achievements/?xml=1&l=schinese`;
    const [achXml, pctMap] = await Promise.all([
      fetchText(achUrl, { headers, retries: 2, timeoutMs: 12000 }).catch(() => ''),
      fetchGlobalPercentages(g.appid),
    ]);
    let name = g.name;
    let fallbackImg = '';
    let achievements = [];
    if (achXml && !achXml.includes('<error>')) {
      const xmlGameName = xmlTag(achXml, 'gameName');
      if (xmlGameName) name = xmlGameName;
      fallbackImg = xmlTag(achXml, 'gameLogo') || '';
      const nodes = xmlAll(achXml, 'achievement');
      achievements = nodes.map(({ attrs, inner }) => {
        const unlocked = xmlAttr(attrs, 'closed') === '1';
        const id = xmlTag(inner, 'apiname') || xmlTag(inner, 'name');
        const pct = pctMap.has(id) ? round1(pctMap.get(id)) : 0;
        const iconClosed = xmlTag(inner, 'iconClosed');
        const iconOpen = xmlTag(inner, 'iconOpen');
        return {
          id,
          name: xmlTag(inner, 'name') || id,
          desc: xmlTag(inner, 'description') || '',
          icon: unlocked ? (iconClosed || iconOpen || '') : (iconOpen || iconClosed || ''),
          unlocked,
          unlockTime: unlocked ? Number(xmlTag(inner, 'unlockTimestamp') || 0) : 0,
          percent: pct,
        };
      });
    }
    return {
      appid: g.appid,
      name: name || `App ${g.appid}`,
      hours: g.hours,
      hours2w: g.hours2w,
      lastPlayed: 0,
      isRecent: Boolean(g.isRecent),
      recentRank: typeof g.recentRank === 'number' ? g.recentRank : 9999,
      lastPlayedText: g.lastPlayedText || '',
      fallbackImg,
      achievements,
    };
  });

  return {
    status: 'ok',
    source: 'public-profile',
    partialLibrary: true,
    profileRecentHours,
    profile,
    totalGames: Math.max(totalGamesFromProfile, details.length),
    games: details,
  };
}

const NOISE_TAGS = new Set([
  '单人', 'Steam 成就', '完全支持控制器', '部分支持控制器', 'Steam 云', 'Steam 集换式卡牌',
  '原声音乐', '好评原声音轨', '可自定义控制', '重玩价值', '统计数据', '家庭共享',
  'Steam 排行榜', '远程畅玩', '在平板上远程畅玩', '在手机上远程畅玩', '在电视上远程畅玩',
  '免费开玩', '抢先体验', '游戏原声带', '控制器', '可单人', '第三人称', '第一人称', '2D', '3D',
  '鲜艳', '可爱', '风格化', '彩色', '极简主义', '黑暗', '暴力', '血腥',
]);

async function fetchStoreMeta(appids, apiKey) {
  const metaMap = new Map();
  if (!appids.length) return metaMap;

  const tagMap = new Map();
  if (apiKey) {
    try {
      const tagRes = await fetchJson(
        `https://api.steampowered.com/IStoreService/GetTagList/v1/?language=schinese&key=${encodeURIComponent(apiKey)}`,
        { retries: 1, timeoutMs: 10000 }
      );
      for (const t of tagRes?.response?.tags || []) {
        if (t?.tagid && t?.name) tagMap.set(Number(t.tagid), String(t.name).trim());
      }
    } catch { /* 标签词表失败时仍保留中文名 */ }
  }

  const chunks = [];
  for (let i = 0; i < appids.length; i += 80) chunks.push(appids.slice(i, i + 80));

  for (const chunk of chunks) {
    try {
      const payload = {
        ids: chunk.map((appid) => ({ appid })),
        context: { language: 'schinese', country_code: 'US' },
        data_request: { include_basic_info: true, include_tag_count: 14, include_assets: true },
      };
      const url = `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(payload))}`;
      const res = await fetchJson(url, { retries: 1, timeoutMs: 12000 });
      for (const item of res?.response?.store_items || []) {
        const id = Number(item?.appid);
        if (!Number.isFinite(id)) continue;
        const zhName = typeof item?.name === 'string' ? item.name.trim() : '';
        const tags = [];
        for (const t of item?.tags || []) {
          const name = tagMap.get(Number(t?.tagid)) || '';
          if (!name || NOISE_TAGS.has(name) || tags.includes(name)) continue;
          tags.push(name);
          if (tags.length >= 6) break;
        }
        // 竖版海报（含 2 倍图）和宽幅剧照：只存文件名，页面按 appid 拼出完整地址
        const art = {};
        for (const [key, from] of [['poster', 'library_capsule'], ['poster2x', 'library_capsule_2x'], ['hero', 'library_hero']]) {
          const file = item?.assets?.[from];
          if (typeof file === 'string' && /^[\w./-]+$/.test(file)) art[key] = file;
        }
        metaMap.set(id, { zhName, tags, art });
      }
    } catch { /* 单个分批失败不阻断整体同步 */ }
  }
  return metaMap;
}

const DIMENSIONS = [
  { key: 'openworld', label: '开放世界 · RPG', re: /开放世界|角色扮演|奇幻|黑暗奇幻|神话|中世纪|史诗|探索|魔幻/i },
  { key: 'action', label: '动作 · 魂系', re: /类魂|动作|低容错|困难|砍杀|战斗|格斗|射击|弹幕|精准平台/i },
  { key: 'sim', label: '模拟 · 种田经营', re: /农场|生活模拟|模拟|管理|建造|放松|休闲|养成|沙盒|钓鱼|温馨|烹饪|城市营造/i },
  { key: 'story', label: '剧情 · 解谜叙事', re: /剧情|解谜|指向点击|视觉小说|选择取向|多结局|氛围|悬疑|恐怖|侦探|叙事|手绘/i },
  { key: 'rogue', label: '肉鸽 · 独立冒险', re: /Rogue|肉鸽|独立|银河恶魔城|像素|平台|冒险|地下城/i },
  { key: 'coop', label: '合作 · 多人联机', re: /多人|合作|联机|派对|玩家对战|大逃杀|团队/i },
];

function computeAnalytics(games) {
  const nowSec = Math.floor(Date.now() / 1000);
  const display = (g) => g.zhName || g.name;

  // 1) 三种加权模式的 6 维雷达图
  const weightOf = (g, mode) => {
    if (mode === 'count') return 1;
    if (mode === 'hours') return g.hours || 0;
    const ageYears = g.lastPlayed > 0 ? Math.max(0, (nowSec - g.lastPlayed) / 31557600) : 3;
    return (g.hours || 0) * Math.exp(-ageYears * 0.28);
  };

  const radar = {};
  for (const mode of ['recency', 'hours', 'count']) {
    const rawAxes = DIMENSIONS.map((dim) => {
      let total = 0;
      let count = 0;
      const contribs = [];
      for (const g of games) {
        const matched = (g.tags || []).some((t) => dim.re.test(t));
        if (!matched) continue;
        const w = weightOf(g, mode);
        total += w;
        count++;
        contribs.push({ appid: g.appid, name: display(g), hours: g.hours, w });
      }
      contribs.sort((a, b) => b.w - a.w || b.hours - a.hours);
      return {
        key: dim.key,
        label: dim.label,
        value: round1(total),
        count,
        topGames: contribs.slice(0, 3).map(({ appid, name, hours }) => ({ appid, name, hours })),
      };
    });
    const maxVal = Math.max(1, ...rawAxes.map((a) => a.value));
    radar[mode] = rawAxes.map((a) => ({
      ...a,
      score: a.value > 0 ? Math.max(12, Math.round((a.value / maxVal) * 100)) : 0,
    }));
  }

  // 2) 常玩标签 Top 10（按累计游玩时长排序）
  const tagStats = new Map();
  for (const g of games) {
    for (const tag of g.tags || []) {
      const cur = tagStats.get(tag) || { tag, hours: 0, count: 0 };
      cur.hours += g.hours || 0;
      cur.count += 1;
      tagStats.set(tag, cur);
    }
  }
  const topTags = [...tagStats.values()]
    .sort((a, b) => b.hours - a.hours || b.count - a.count)
    .slice(0, 10)
    .map((t) => ({ tag: t.tag, hours: round1(t.hours), count: t.count }));

  // 3) 游玩时长榜 Top 8
  const totalHours = Math.max(0.1, games.reduce((sum, g) => sum + (g.hours || 0), 0));
  const byHours = games.slice().sort((a, b) => (b.hours || 0) - (a.hours || 0));
  const top8 = byHours.slice(0, 8);
  const top8Hours = top8.reduce((sum, g) => sum + (g.hours || 0), 0);
  const playtimeTop = {
    items: top8.map((g) => ({
      appid: g.appid,
      name: display(g),
      hours: g.hours,
      pct: round1(((g.hours || 0) / totalHours) * 100),
      achUnlocked: g.achUnlocked,
      achTotal: g.achTotal,
      perfect: g.perfect,
    })),
    othersHours: round1(Math.max(0, totalHours - top8Hours)),
    othersCount: Math.max(0, games.length - top8.length),
  };

  // 4) 年度星轨（2020 起）：每年解锁的成就数，以及当年有记录的游戏数。
  //    Steam 不提供分年时长，所以只数「当年解锁过成就，或最后一次游玩在当年」的游戏，是至少玩过的款数
  const yearMap = new Map();
  const ensureYear = (y) => {
    if (!yearMap.has(y)) yearMap.set(y, { year: y, achCount: 0, played: new Set(), gameAch: new Map() });
    return yearMap.get(y);
  };
  let maxYear = 2020;
  for (const g of games) {
    if (g.lastPlayed > 0) {
      const y = beijingYear(g.lastPlayed);
      if (y >= 2020) {
        const rec = ensureYear(y);
        rec.played.add(g.appid);
        if (y > maxYear) maxYear = y;
      }
    }
    for (const a of g.achievements || []) {
      if (a.unlocked && a.unlockTime > 0) {
        const y = beijingYear(a.unlockTime);
        if (y >= 2020) {
          const rec = ensureYear(y);
          rec.achCount += 1;
          rec.played.add(g.appid);
          rec.gameAch.set(g.appid, (rec.gameAch.get(g.appid) || 0) + 1);
          if (y > maxYear) maxYear = y;
        }
      }
    }
  }
  const gameById = new Map(games.map((g) => [g.appid, g]));
  const timeline = [];
  for (let y = 2020; y <= maxYear; y++) {
    const rec = yearMap.get(y);
    if (!rec) {
      timeline.push({ year: y, achCount: 0, playedGames: 0, topGames: [] });
      continue;
    }
    const topGames = [...rec.gameAch.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([appid, count]) => ({ appid, name: display(gameById.get(appid)), count }));
    timeline.push({
      year: y,
      achCount: rec.achCount,
      playedGames: rec.played.size,
      topGames,
    });
  }

  return { radar, topTags, playtimeTop, timeline };
}

function finalizeData(raw, curation, storeMeta = new Map()) {
  const pinnedSet = new Set(curation.pinned);
  const games = raw.games.map((g) => {
    const sortedAch = sortAchievements(g.achievements || []);
    const achTotal = sortedAch.length;
    const achUnlocked = sortedAch.filter((a) => a.unlocked).length;
    const achPct = achTotal > 0 ? round1((achUnlocked / achTotal) * 100) : 0;
    const perfect = achTotal > 0 && achUnlocked === achTotal;
    const sm = storeMeta.get(g.appid) || {};
    return {
      appid: g.appid,
      name: g.name,
      zhName: sm.zhName || g.name,
      tags: Array.isArray(sm.tags) ? sm.tags : [],
      hours: g.hours,
      hours2w: g.hours2w,
      lastPlayed: g.lastPlayed || 0,
      isRecent: Boolean(g.isRecent),
      recentRank: typeof g.recentRank === 'number' ? g.recentRank : 9999,
      lastPlayedText: g.lastPlayedText || '',
      headerImg: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${g.appid}/header.jpg`,
      fallbackImg: g.fallbackImg || '',
      art: sm.art || {},
      storeUrl: `https://store.steampowered.com/app/${g.appid}/`,
      achUnlocked,
      achTotal,
      achPct,
      perfect,
      note: typeof curation.notes[String(g.appid)] === 'string' ? curation.notes[String(g.appid)].trim() : '',
      pinned: pinnedSet.has(g.appid),
      achievements: sortedAch,
    };
  });

  // 默认排序：置顶 > 已解锁成就数量多 > 成就完成度高 > 游玩时长长
  games.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (b.achUnlocked !== a.achUnlocked) return b.achUnlocked - a.achUnlocked;
    if (b.achPct !== a.achPct) return b.achPct - a.achPct;
    return b.hours - a.hours;
  });

  const rareCandidates = [];
  let totalHours = 0;
  let recentHours = 0;
  let totalAchievements = 0;
  let totalPossibleAchievements = 0;
  let perfectGamesCount = 0;
  let gamesWithAchievements = 0;

  for (const g of games) {
    totalHours += g.hours;
    recentHours += g.hours2w;
    totalAchievements += g.achUnlocked;
    totalPossibleAchievements += g.achTotal;
    if (g.achTotal > 0) gamesWithAchievements++;
    if (g.perfect) perfectGamesCount++;
    for (const a of g.achievements) {
      if (a.unlocked && a.percent > 0) {
        rareCandidates.push({
          appid: g.appid,
          gameName: g.name,
          id: a.id,
          name: a.name,
          desc: a.desc,
          icon: a.icon,
          percent: a.percent,
          unlockTime: a.unlockTime,
        });
      }
    }
  }

  rareCandidates.sort((a, b) => a.percent - b.percent || (b.unlockTime || 0) - (a.unlockTime || 0));

  const recentPool = games.filter((g) => g.isRecent || g.hours2w > 0);
  recentPool.sort((a, b) => {
    if (a.recentRank !== b.recentRank) return a.recentRank - b.recentRank;
    if (b.hours2w !== a.hours2w) return b.hours2w - a.hours2w;
    return (b.lastPlayed || 0) - (a.lastPlayed || 0);
  });
  const recentAppIds = (recentPool.length
    ? recentPool.slice(0, 6)
    : games.filter((g) => g.lastPlayed > 0).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 3)
  ).map((g) => g.appid);

  const effectiveRecentHours = recentHours > 0 ? round1(recentHours) : round1(raw.profileRecentHours || 0);
  const analytics = computeAnalytics(games);
  const favorites = (curation.favorites || [])
    .map((f) => {
      const g = games.find((item) => item.appid === f.appid);
      if (!g) return null;
      return {
        appid: f.appid,
        badge: f.badge || '最喜欢',
        quote: f.quote || '',
      };
    })
    .filter(Boolean);

  return {
    status: raw.status,
    source: raw.source || '',
    partialLibrary: Boolean(raw.partialLibrary),
    message: raw.message || '',
    updatedAt: new Date().toISOString(),
    profile: raw.profile,
    favoritesNote: curation.favoritesNote || '',
    favorites,
    summary: {
      totalGames: raw.totalGames || games.length,
      playedGames: games.length,
      totalHours: round1(totalHours),
      recentHours: effectiveRecentHours,
      totalAchievements,
      totalPossibleAchievements,
      perfectGamesCount,
      gamesWithAchievements,
    },
    analytics,
    recentAppIds,
    rareAchievements: rareCandidates.slice(0, 12),
    games,
  };
}

// 写出主文件和按游戏拆开的未解锁成就。每次先清空 locked/，后来隐藏的游戏不会留下旧文件
async function writeOutput(output) {
  await mkdir(path.dirname(OUT_FILE), { recursive: true });
  await rm(LOCKED_DIR, { recursive: true, force: true });
  await mkdir(LOCKED_DIR, { recursive: true });
  const games = [];
  for (const g of output.games) {
    const locked = g.achievements.filter((a) => !a.unlocked);
    if (locked.length) await writeFile(path.join(LOCKED_DIR, `${g.appid}.json`), JSON.stringify(locked), 'utf8');
    games.push({ ...g, achievements: g.achievements.filter((a) => a.unlocked) });
  }
  await writeFile(OUT_FILE, JSON.stringify({ ...output, games }), 'utf8');
}

async function readExistingData() {
  if (!existsSync(OUT_FILE)) return null;
  try {
    return JSON.parse(await readFile(OUT_FILE, 'utf8'));
  } catch {
    return null;
  }
}

const isGoodData = (d) => Boolean(d && d.status === 'ok' && Array.isArray(d.games) && d.games.length > 0);
const isFullData = (d) => Boolean(isGoodData(d) && !d.partialLibrary);

async function main() {
  const existing = await readExistingData();
  const apiKey = await resolveApiKey();

  if (!apiKey && isFullData(existing)) {
    console.log(`未配置 STEAM_API_KEY，保留现有完整库快照（${existing.games.length} 款游戏），跳过公开页降级同步。`);
    return;
  }

  if (Boolean(process.env.GITHUB_ACTIONS) && apiKey && !(process.env.STEAM_HIDDEN_APPIDS || '').trim() && isFullData(existing)) {
    console.log(`GitHub Actions 检测到已配置 STEAM_API_KEY 但未配置 STEAM_HIDDEN_APPIDS，为避免同步出隐藏游戏，保留现有完整库快照（${existing.games.length} 款游戏）。`);
    return;
  }

  const curation = await loadCuration();

  let raw;
  try {
    raw = apiKey ? await syncWithApiKey(apiKey, curation) : await syncWithPublicProfile(curation);
  } catch (err) {
    console.error(`Steam 同步失败：${err.message}`);
    if (isGoodData(existing)) {
      console.warn('保留现有 site/b612/steam-data.json，不覆盖。');
      process.exitCode = 1;
      return;
    }
    raw = {
      status: 'error',
      message: `暂时无法连接 Steam 接口：${err.message}`,
      profile: {
        steamId: STEAM_ID,
        name: 'QIYU',
        avatar: '',
        profileUrl: `https://steamcommunity.com/profiles/${STEAM_ID}/`,
      },
      totalGames: 0,
      games: [],
    };
  }

  if (raw.status !== 'ok' && isGoodData(existing)) {
    console.warn(`同步结果状态为 ${raw.status}（${raw.message}），保留现有数据不覆盖。`);
    process.exitCode = 1;
    return;
  }

  if (raw.partialLibrary && isFullData(existing)) {
    console.log(`同步结果仅为公开主页的部分数据，保留现有完整库快照（${existing.games.length} 款游戏），不降级覆盖。`);
    return;
  }

  const storeMeta = raw.status === 'ok' && raw.games.length
    ? await fetchStoreMeta(raw.games.map((g) => g.appid), apiKey)
    : new Map();
  if (storeMeta.size) {
    console.log(`已补充 ${storeMeta.size} 款游戏的中文名与类型标签。`);
  }

  const output = finalizeData(raw, curation, storeMeta);
  await writeOutput(output);

  console.log(
    `完成 [${output.status}]：已玩 ${output.summary.playedGames} 款（库内 ${output.summary.totalGames} 款），` +
    `总时长 ${output.summary.totalHours}h，成就 ${output.summary.totalAchievements}/${output.summary.totalPossibleAchievements}，` +
    `全成就 ${output.summary.perfectGamesCount} 款，最稀有成就 ${output.rareAchievements.length} 条。`
  );
  if (output.games.length) {
    console.log('Top 5（按成就数优先）：');
    for (const g of output.games.slice(0, 5)) {
      console.log(`  - ${g.name}：${g.achUnlocked}/${g.achTotal} (${g.achPct}%) · ${g.hours}h`);
    }
  } else if (output.message) {
    console.log(`提示：${output.message}`);
  }
}

main();
