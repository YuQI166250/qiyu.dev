// B-612 星空小世界 · Steam 游戏与成就馆交互脚本
// 读取静态数据 /b612/steam-data.json，按「已解锁成就最多 → 完成度 → 游玩时长」默认排序展示。
(() => {
  'use strict';

  const vault = document.getElementById('b612-vault');
  const modal = document.getElementById('b612-modal');
  if (!vault) return;

  const PAGE_SIZE = 24;
  let data = null;
  let filter = 'all';
  let sortBy = 'ach'; // 默认：成就最多优先
  let query = '';
  let showCount = PAGE_SIZE;

  let activeGame = null;
  let modalFilter = 'all';
  let modalSort = 'rarity';
  let highlightAchId = '';

  // 安全 DOM 构建器
  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const c of children) {
      if (c === null || c === undefined || c === false) continue;
      node.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return node;
  }

  function svgIcon(inner, viewBox = '0 0 20 20') {
    const wrap = document.createElement('span');
    wrap.style.display = 'inline-flex';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.innerHTML = `<svg viewBox="${viewBox}">${inner}</svg>`;
    return wrap.firstChild;
  }

  const displayName = (g) => (g && (g.zhName || g.name)) || '';
  const fmtHours = (h) => {
    const n = Number(h) || 0;
    if (n <= 0) return '';
    return Number.isInteger(n) ? `${n} 小时` : `${n.toFixed(1)} 小时`;
  };
  const fmtHoursShort = (h) => {
    const n = Number(h) || 0;
    if (n <= 0) return '—';
    return `${Number.isInteger(n) ? n : n.toFixed(1)}h`;
  };
  // 成就时间一律按北京时间算：不管访客在哪个时区，看到的作息、日期和称号都一样。
  // 返回的 Date 已经加上 8 小时，只能用 getUTC* 读取
  const beijing = (ts) => new Date((ts + 8 * 3600) * 1000);
  const fmtDate = (ts) => {
    if (!ts) return '';
    const d = beijing(ts);
    if (Number.isNaN(d.getTime())) return '';
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };
  const fmtUpdated = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const tierOf = (pct) => {
    const p = Number(pct) || 0;
    if (p <= 0) return 'common';
    if (p < 5) return 'legend';
    if (p < 15) return 'epic';
    if (p < 35) return 'rare';
    return 'common';
  };
  const tierLabel = (pct) => {
    const p = Number(pct) || 0;
    if (p <= 0) return '';
    if (p < 5) return '极稀有';
    if (p < 15) return '稀有';
    if (p < 35) return '少见';
    return '';
  };

  function makeCoverImg(game, alt = '') {
    const img = el('img', {
      src: game.headerImg,
      alt,
      loading: 'lazy',
      decoding: 'async',
    });
    let triedFallback = false;
    img.addEventListener('error', () => {
      if (!triedFallback && game.fallbackImg && game.fallbackImg !== game.headerImg) {
        triedFallback = true;
        img.src = game.fallbackImg;
        return;
      }
      const parent = img.parentElement;
      if (parent) {
        img.remove();
        if (!parent.querySelector('.b612-cover-fallback')) {
          parent.append(el('span', { class: 'b612-cover-fallback', text: displayName(game) }));
        }
      }
    });
    return img;
  }

  function makeAchIcon(src, cls = 'b612-ach-icon') {
    const img = el('img', {
      class: cls,
      src: src || '',
      alt: '',
      loading: 'lazy',
      decoding: 'async',
    });
    img.addEventListener('error', () => { img.style.visibility = 'hidden'; });
    return img;
  }

  function sortGames(list) {
    const arr = list.slice();
    arr.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (sortBy === 'hours') {
        if (b.hours !== a.hours) return b.hours - a.hours;
        return b.achUnlocked - a.achUnlocked;
      }
      if (sortBy === 'pct') {
        const ap = a.achTotal > 0 ? a.achPct : -1;
        const bp = b.achTotal > 0 ? b.achPct : -1;
        if (bp !== ap) return bp - ap;
        if (b.achUnlocked !== a.achUnlocked) return b.achUnlocked - a.achUnlocked;
        return b.hours - a.hours;
      }
      if (sortBy === 'recent') {
        const ar = a.isRecent || a.hours2w > 0 ? 1 : 0;
        const br = b.isRecent || b.hours2w > 0 ? 1 : 0;
        if (br !== ar) return br - ar;
        if ((a.recentRank ?? 9999) !== (b.recentRank ?? 9999)) return (a.recentRank ?? 9999) - (b.recentRank ?? 9999);
        if (b.hours2w !== a.hours2w) return b.hours2w - a.hours2w;
        if ((b.lastPlayed || 0) !== (a.lastPlayed || 0)) return (b.lastPlayed || 0) - (a.lastPlayed || 0);
        if (b.achUnlocked !== a.achUnlocked) return b.achUnlocked - a.achUnlocked;
        return b.hours - a.hours;
      }
      // 默认：成就数量最多 > 完成度高 > 游玩时长长
      if (b.achUnlocked !== a.achUnlocked) return b.achUnlocked - a.achUnlocked;
      if (b.achPct !== a.achPct) return b.achPct - a.achPct;
      return b.hours - a.hours;
    });
    return arr;
  }

  function filterGames(list) {
    const q = query.trim().toLowerCase();
    return list.filter((g) => {
      if (filter === 'perfect' && !g.perfect) return false;
      if (filter === 'ach' && g.achUnlocked <= 0) return false;
      if (filter === 'recent' && !(g.hours2w > 0 || g.isRecent)) return false;
      if (q) {
        const inName = g.name.toLowerCase().includes(q) || (g.zhName || '').toLowerCase().includes(q);
        const inTags = (g.tags || []).some((t) => t.toLowerCase().includes(q));
        const inNote = (g.note || '').toLowerCase().includes(q);
        const inAch = (g.achievements || []).some((a) => a.unlocked && a.name.toLowerCase().includes(q));
        if (!inName && !inTags && !inNote && !inAch) return false;
      }
      return true;
    });
  }

  // ---------- 共用：海报、剧照、区块标题 ----------
  const ART = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/';
  const artUrl = (g, key) => (g.art && g.art[key] ? `${ART}${g.appid}/${g.art[key]}` : '');
  const Space = window.B612Space;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  // 需要真实尺寸的特效，等区块放进页面后再启动
  const mounts = [];

  // 图片依次尝试几个地址，全部失败就显示游戏名
  function chainImg(img, urls, game) {
    const rest = urls.filter(Boolean);
    img.addEventListener('error', () => {
      const next = rest.shift();
      img.removeAttribute('srcset');
      if (next) { img.src = next; return; }
      const parent = img.parentElement;
      img.remove();
      if (parent && !parent.querySelector('.b612-cover-fallback')) {
        parent.prepend(el('span', { class: 'b612-cover-fallback', text: displayName(game) }));
      }
    });
    img.src = rest.shift() || '';
    return img;
  }
  function makePoster(game, sizes) {
    const one = artUrl(game, 'poster'), two = artUrl(game, 'poster2x');
    const img = el('img', { alt: '', loading: 'lazy', decoding: 'async', width: 300, height: 450 });
    if (one && two) { img.sizes = sizes; img.srcset = `${one} 300w, ${two} 600w`; }
    return chainImg(img, [one, game.headerImg, game.fallbackImg], game);
  }
  const makeBackdrop = (game, cls) => chainImg(
    el('img', { class: cls, alt: '', loading: 'lazy', decoding: 'async' }),
    [artUrl(game, 'hero'), game.headerImg, game.fallbackImg], game
  );

  function secHead(title, sub, side) {
    return el('div', { class: 'b612-sec-head' },
      el('div', { class: 'b612-sec-text' },
        el('h2', { class: 'b612-sec-title', text: title }),
        sub ? (sub instanceof Node ? sub : el('p', { class: 'b612-sec-sub', text: sub })) : null
      ),
      side
    );
  }

  // 竖版海报卡：最近游玩和游戏库共用
  function posterCard(g, { sizes, meta, badge, index = 0 }) {
    const hasAch = g.achTotal > 0;
    const tags = (g.tags || []).slice(0, 3);
    const attrs = {
      class: `b612-poster b612-tilt${hasAch ? ' is-clickable' : ''}${g.perfect ? ' is-perfect' : ''}`,
      style: `--i:${Math.min(index, 14)}`,
    };
    if (hasAch) { attrs.type = 'button'; attrs.onclick = () => openModal(g); }
    return el(hasAch ? 'button' : 'article', attrs,
      el('div', { class: 'b612-poster-art' },
        makePoster(g, sizes),
        g.perfect ? el('span', { class: 'b612-foil', 'aria-hidden': 'true' }) : null,
        el('span', { class: 'b612-glare', 'aria-hidden': 'true' }),
        badge || null,
        el('div', { class: 'b612-poster-over', 'aria-hidden': 'true' },
          tags.length ? el('span', { text: tags.join(' · ') }) : null,
          g.hours > 0 ? el('span', { text: `累计 ${fmtHours(g.hours)}` }) : null,
          hasAch ? el('b', { text: '打开成就图鉴' }) : null
        )
      ),
      el('div', { class: 'b612-poster-info' },
        el('h3', { class: 'b612-poster-title', text: displayName(g), title: displayName(g) }),
        el('p', { class: 'b612-poster-meta' }, ...meta),
        hasAch ? el('div', { class: `b612-progress${g.perfect ? ' is-perfect' : ''}` },
          el('i', { style: `width:${Math.min(100, g.achPct)}%` })
        ) : null
      )
    );
  }

  // ---------- 1. 总览：每个已解锁成就是一颗光点 ----------
  function renderOverview() {
    const s = data.summary || {};
    const p = data.profile || {};
    const total = s.totalAchievements || 0;

    const canvas = el('canvas', { class: 'b612-swarm-canvas', 'aria-hidden': 'true' });
    const tip = el('div', { class: 'b612-swarm-tip', hidden: true });
    const stage = el('div', { class: 'b612-swarm' },
      canvas,
      tip,
      el('div', { class: 'b612-swarm-text' },
        el('p', { class: 'b612-swarm-number', text: String(total) }),
        el('p', { class: 'b612-swarm-caption', text: `${total} 个成就，每一颗光点都是其中之一` }),
        el('p', { class: 'b612-swarm-key' },
          el('span', { class: 'is-legend', text: '极稀有' }),
          el('span', { class: 'is-epic', text: '稀有' }),
          el('span', { class: 'is-rare', text: '少见' })
        )
      )
    );

    mounts.push(() => {
      const items = [];
      for (const g of data.games) for (const a of g.achievements || []) if (a.unlocked) items.push({ g, a, tier: tierOf(a.percent) });
      items.sort((x, y) => (x.a.unlockTime || 0) - (y.a.unlockTime || 0));
      const ok = Space && Space.swarm({
        stage, canvas, items, label: String(total),
        onPick: (it) => openModal(it.g, it.a.id),
        onHover: (it, x, y) => {
          tip.hidden = !it;
          if (!it) return;
          tip.replaceChildren(
            makeAchIcon(it.a.icon, 'b612-swarm-icon'),
            el('div', null,
              el('strong', { text: it.a.name }),
              el('span', { text: `${displayName(it.g)}${it.a.percent > 0 ? ` · 全球 ${it.a.percent}%` : ''}` })
            )
          );
          const w = stage.clientWidth, tw = tip.offsetWidth;
          tip.style.transform = `translate(${Math.max(8, Math.min(w - tw - 8, x - tw / 2)).toFixed(0)}px, ${(y > 90 ? y - tip.offsetHeight - 16 : y + 18).toFixed(0)}px)`;
        },
      });
      if (!ok) stage.classList.add('is-plain');
    });

    const stat = (label, value, sub, extra = {}) => el('div', { class: 'b612-stat' },
      el('div', { class: 'b612-stat-label', text: label }),
      el('div', { class: 'b612-stat-val', 'data-count-to': value, 'data-decimals': '0', ...extra, text: extra.text || String(value) }),
      el('div', { class: 'b612-stat-sub', text: sub })
    );
    const hours = Number(s.totalHours) || 0;

    const foot = el('div', { class: 'b612-overview-foot' },
      el('div', { class: 'b612-profile' },
        p.avatar ? el('img', { class: 'b612-avatar', src: p.avatar, alt: `${p.name || 'QIYU'} 的 Steam 头像`, loading: 'lazy' }) : null,
        el('div', { class: 'b612-profile-meta' },
          el('p', { class: 'b612-profile-name', text: p.name || 'QIYU' }),
          el('p', { class: 'b612-profile-sub' },
            el('a', {
              href: p.profileUrl || 'https://steamcommunity.com/profiles/76561199012940151/',
              target: '_blank', rel: 'noopener', text: 'Steam 主页 ↗',
            }),
            data.updatedAt ? el('span', { text: `同步于 ${fmtUpdated(data.updatedAt)}` }) : null
          )
        )
      ),
      el('div', { class: 'b612-stats' },
        stat('累计游玩', hours, s.recentHours > 0 ? `近两周 ${fmtHoursShort(s.recentHours)}` : '按公开游戏统计', {
          'data-decimals': Number.isInteger(hours) ? '0' : '1', 'data-suffix': 'h', text: fmtHoursShort(hours),
        }),
        stat('玩过的游戏', s.playedGames || 0, s.totalGames > s.playedGames ? `Steam 库共 ${s.totalGames} 款` : '全部已记录'),
        stat('100% 全成就', s.perfectGamesCount || 0, `${s.gamesWithAchievements || 0} 款含成就记录`)
      )
    );

    return el('section', { id: 'b612-overview', class: 'b612-overview', 'aria-label': 'Steam 星海总览' }, stage, foot);
  }

  // ---------- 1.1 个人星格档案（从全部已解锁成就与时长实时计算） ----------
  function computePersonalStats(games) {
    const hours24 = Array(24).fill(0);
    const weekdays = Array(7).fill(0); // 0=周一 .. 6=周日
    const dayMap = new Map();
    const gameFirstUnlock = new Map();
    const gameLastUnlock = new Map();
    const yearCounts = new Map();
    let firstAch = null;
    let totalUnlockedWithTime = 0;
    let rareUnder5Count = 0;

    for (const g of games) {
      const gn = displayName(g);
      for (const a of g.achievements || []) {
        if (!a.unlocked) continue;
        if (a.percent > 0 && a.percent < 5) rareUnder5Count++;
        if (!a.unlockTime) continue;
        const dt = beijing(a.unlockTime);
        if (Number.isNaN(dt.getTime())) continue;
        totalUnlockedWithTime++;
        hours24[dt.getUTCHours()]++;
        weekdays[(dt.getUTCDay() + 6) % 7]++;

        const prevFirst = gameFirstUnlock.get(g.appid);
        if (!prevFirst || a.unlockTime < prevFirst) gameFirstUnlock.set(g.appid, a.unlockTime);
        const prevLast = gameLastUnlock.get(g.appid);
        if (!prevLast || a.unlockTime > prevLast) gameLastUnlock.set(g.appid, a.unlockTime);

        const y = dt.getUTCFullYear();
        const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
        const day = String(dt.getUTCDate()).padStart(2, '0');
        const key = `${y}-${m}-${day}`;
        yearCounts.set(y, (yearCounts.get(y) || 0) + 1);
        let rec = dayMap.get(key);
        if (!rec) { rec = { date: key, count: 0, gameCounts: new Map(), sampleAchs: [] }; dayMap.set(key, rec); }
        rec.count++;
        rec.gameCounts.set(g.appid, (rec.gameCounts.get(g.appid) || 0) + 1);
        if (rec.sampleAchs.length < 4) {
          rec.sampleAchs.push({ appid: g.appid, gameName: gn, name: a.name, percent: a.percent || 0 });
        }

        if (!firstAch || a.unlockTime < firstAch.unlockTime) {
          firstAch = {
            appid: g.appid,
            gameName: gn,
            name: a.name,
            unlockTime: a.unlockTime,
            date: key,
          };
        }
      }
    }

    // 计算最长连续点亮成就天数
    const sortedDays = [...dayMap.keys()].sort();
    let maxStreak = 0, curStreak = 0, prevDayMs = 0, bestStreakEnd = '';
    for (const dayStr of sortedDays) {
      const [yy, mm, dd] = dayStr.split('-').map(Number);
      const ms = Date.UTC(yy, mm - 1, dd);
      if (prevDayMs && ms - prevDayMs === 86400000) curStreak++;
      else curStreak = 1;
      if (curStreak > maxStreak) { maxStreak = curStreak; bestStreakEnd = dayStr; }
      prevDayMs = ms;
    }

    const years = [...yearCounts.keys()].sort((a, b) => b - a);

    let peakHour = 20;
    for (let h = 0; h < 24; h++) if (hours24[h] > hours24[peakHour]) peakHour = h;
    const nightCount = hours24[22] + hours24[23] + hours24[0] + hours24[1] + hours24[2] + hours24[3];
    const nightShare = totalUnlockedWithTime > 0 ? Math.round((nightCount / totalUnlockedWithTime) * 100) : 0;

    let peakWeekday = 0;
    for (let i = 1; i < 7; i++) if (weekdays[i] > weekdays[peakWeekday]) peakWeekday = i;

    const gameById = new Map(games.map((g) => [g.appid, g]));
    let peakDay = null;
    for (const rec of dayMap.values()) {
      if (!peakDay || rec.count > peakDay.count) {
        const top = [...rec.gameCounts.entries()].sort((a, b) => b[1] - a[1])[0];
        const tg = top ? gameById.get(top[0]) : null;
        peakDay = {
          date: rec.date,
          count: rec.count,
          topAppId: top ? top[0] : 0,
          topGameName: tg ? displayName(tg) : '',
        };
      }
    }

    const totalHours = Math.max(0.1, games.reduce((sum, g) => sum + (g.hours || 0), 0));
    const sortedByH = games.slice().sort((a, b) => (b.hours || 0) - (a.hours || 0));
    const top3 = sortedByH.slice(0, 3);
    const top3Hours = top3.reduce((sum, g) => sum + (g.hours || 0), 0);
    const top3Share = Math.round((top3Hours / totalHours) * 1000) / 10;

    const soulHours = Math.round(games.filter((g) => (g.tags || []).some((t) => /类魂|低容错/.test(t))).reduce((s, g) => s + (g.hours || 0), 0) * 10) / 10;
    const cozyHours = Math.round(games.filter((g) => (g.tags || []).some((t) => /农场|生活模拟|放松|休闲|温馨/.test(t))).reduce((s, g) => s + (g.hours || 0), 0) * 10) / 10;

    return {
      hours24, peakHour, nightShare, weekdays, peakWeekday,
      totalUnlockedWithTime, firstAch, peakDay, top3, top3Share,
      soulHours, cozyHours,
      dayDetails: dayMap,
      activeDays: dayMap.size,
      years,
      yearCounts,
      maxStreak,
      bestStreakEnd,
      rareUnder5Count,
      gameFirstUnlock,
      gameLastUnlock,
    };
  }

  function personaTitle(ps) {
    const hasSoul = ps.soulHours >= 100;
    const hasCozy = ps.cozyHours >= 100;
    if (hasSoul && hasCozy) {
      return ps.nightShare >= 22 ? '白日种田 · 深夜传火的漫游者' : '一边种田 · 一边屠神的星海旅人';
    }
    if (hasSoul) return '逐光破晓的魂系漫游者';
    if (hasCozy) return '慢节奏治愈系种田收藏家';
    return '在星海里拾光的自由玩家';
  }

  function drawRoundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function exportPassportCard(ps, btn) {
    const W = 1200, H = 720;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fontStack = '"QiyuTitle", "PingFang SC", "Microsoft YaHei", sans-serif';
    const bodyFont = '"PingFang SC", "Microsoft YaHei", sans-serif';
    const s = data.summary || {};

    // 深空渐变底色
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#070b1a');
    bg.addColorStop(0.48, '#0f1838');
    bg.addColorStop(1, '#090f24');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // 柔光星云
    const nebulae = [
      [210, 120, 420, 'rgba(239,197,106,0.16)'],
      [960, 180, 390, 'rgba(136,212,255,0.15)'],
      [880, 560, 380, 'rgba(196,164,255,0.14)'],
      [180, 620, 340, 'rgba(110,230,194,0.08)'],
    ];
    for (const [x, y, r, color] of nebulae) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }

    // 确定性星尘
    for (let i = 0; i < 140; i++) {
      const sx = hashNum(i * 4.3 + 1) * W;
      const sy = hashNum(i * 7.9 + 2) * H;
      const sr = 0.6 + hashNum(i * 3.7) * 1.8;
      const sa = 0.16 + hashNum(i * 9.1) * 0.55;
      ctx.fillStyle = i % 5 === 0 ? `rgba(255,232,168,${sa.toFixed(2)})` : `rgba(220,236,255,${sa.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // 双层烫金圆角边框
    drawRoundRectPath(ctx, 28, 28, W - 56, H - 56, 30);
    ctx.fillStyle = 'rgba(12, 19, 44, 0.56)';
    ctx.fill();
    const borderGrad = ctx.createLinearGradient(0, 0, W, H);
    borderGrad.addColorStop(0, 'rgba(255,232,162,0.68)');
    borderGrad.addColorStop(0.5, 'rgba(136,212,255,0.42)');
    borderGrad.addColorStop(1, 'rgba(196,164,255,0.58)');
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = 2;
    ctx.stroke();

    drawRoundRectPath(ctx, 40, 40, W - 80, H - 80, 22);
    ctx.strokeStyle = 'rgba(255,232,180,0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 左侧：品牌徽章 + 星格称号 + 4项数据卡 + 本命星辰
    drawRoundRectPath(ctx, 76, 78, 248, 34, 17);
    const chipG = ctx.createLinearGradient(76, 78, 324, 112);
    chipG.addColorStop(0, '#ffedb8');
    chipG.addColorStop(1, '#e8b550');
    ctx.fillStyle = chipG;
    ctx.fill();
    ctx.fillStyle = '#141a2e';
    ctx.font = `700 13px ${bodyFont}`;
    ctx.fillText('✦ B-612 STARLIGHT PASSPORT', 96, 100);

    ctx.fillStyle = 'rgba(168,214,255,0.88)';
    ctx.font = `600 15px ${bodyFont}`;
    ctx.fillText(`常出没 ${String(ps.peakHour).padStart(2, '0')}:00  ·  ${ps.activeDays} 天点亮星海  ·  最长连燃 ${ps.maxStreak} 天`, 78, 152);

    ctx.fillStyle = '#fff8e2';
    ctx.font = `400 56px ${fontStack}`;
    ctx.fillText('QIYU 的星空小世界', 76, 220);

    const tGrad = ctx.createLinearGradient(76, 240, 620, 286);
    tGrad.addColorStop(0, '#ffebb4');
    tGrad.addColorStop(0.6, '#f4c56a');
    tGrad.addColorStop(1, '#9cd8ff');
    ctx.fillStyle = tGrad;
    ctx.font = `400 32px ${fontStack}`;
    ctx.fillText(personaTitle(ps), 76, 274);

    if (data.favoritesNote) {
      ctx.fillStyle = 'rgba(205,219,245,0.82)';
      ctx.font = `400 16px ${bodyFont}`;
      const note = data.favoritesNote.length > 34 ? `${data.favoritesNote.slice(0, 34)}…` : data.favoritesNote;
      ctx.fillText(note, 76, 314);
    }

    // 4枚数据方块
    const statItems = [
      ['累计游玩', fmtHoursShort(s.totalHours), `折合约 ${Math.max(1, Math.round((s.totalHours || 0) / 24))} 个昼夜`],
      ['解锁成就', String(s.totalAchievements || 0), `稀缺 <5% 共 ${ps.rareUnder5Count} 个`],
      ['全成就', String(s.perfectGamesCount || 0), '100% 满星通关'],
      ['已同步游戏', String(s.playedGames || 0), `库内共 ${s.totalGames || s.playedGames || 0} 款`],
    ];
    const tileW = 148, tileH = 104, gap = 16;
    statItems.forEach(([k, v, sub], i) => {
      const col = i % 2, row = Math.floor(i / 2);
      const tx = 76 + col * (tileW + gap + 148);
      const ty = 350 + row * (tileH + gap);
      drawRoundRectPath(ctx, tx, ty, 296, tileH, 18);
      ctx.fillStyle = i === 1 ? 'rgba(239,197,106,0.12)' : 'rgba(255,255,255,0.045)';
      ctx.fill();
      ctx.strokeStyle = i === 1 ? 'rgba(255,228,158,0.42)' : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = 'rgba(170,188,224,0.88)';
      ctx.font = `500 14px ${bodyFont}`;
      ctx.fillText(k, tx + 22, ty + 30);

      ctx.fillStyle = i === 1 ? '#ffe8a4' : '#fff6e2';
      ctx.font = `400 36px ${fontStack}`;
      ctx.fillText(v, tx + 22, ty + 72);

      ctx.fillStyle = 'rgba(148,168,208,0.85)';
      ctx.font = `400 12.5px ${bodyFont}`;
      ctx.fillText(sub, tx + 160, ty + 70);
    });

    // 本命星辰
    const favs = (data.favorites || [])
      .map((f) => ({ meta: f, game: data.games.find((g) => g.appid === f.appid) }))
      .filter((x) => x.game);
    if (favs.length) {
      ctx.fillStyle = 'rgba(255,224,148,0.88)';
      ctx.font = `600 14px ${bodyFont}`;
      ctx.fillText(`本命星辰：${favs.map((x) => `《${displayName(x.game).split(/[：—]/)[0]}》`).join(' · ')}`, 76, 610);
    }

    // 右侧：6维雷达图 + 24小时环形点缀 + 标签
    const rcx = 928, rcy = 312, R = 132;
    const axes = (data.analytics && data.analytics.radar && data.analytics.radar.recency) || [];
    // 外圈24h星盘刻度环
    for (let h = 0; h < 24; h++) {
      const ang = -Math.PI / 2 + (h / 24) * Math.PI * 2;
      const val = ps.hours24[h] || 0;
      const maxH = Math.max(1, ...ps.hours24);
      const len = 10 + (val / maxH) * 26;
      ctx.strokeStyle = h === ps.peakHour ? 'rgba(255,232,158,0.95)' : (h >= 22 || h <= 4 ? 'rgba(196,164,255,0.52)' : 'rgba(136,212,255,0.38)');
      ctx.lineWidth = h === ps.peakHour ? 4.5 : 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rcx + Math.cos(ang) * (R + 28), rcy + Math.sin(ang) * (R + 28));
      ctx.lineTo(rcx + Math.cos(ang) * (R + 28 + len), rcy + Math.sin(ang) * (R + 28 + len));
      ctx.stroke();
    }

    if (axes.length >= 3) {
      const n = axes.length;
      const pt = (i, ratio) => {
        const ang = -Math.PI / 2 + (i * Math.PI * 2) / n;
        return [rcx + Math.cos(ang) * R * ratio, rcy + Math.sin(ang) * R * ratio];
      };
      for (const ring of [0.33, 0.66, 1]) {
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const [px, py] = pt(i, ring);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.strokeStyle = ring === 1 ? 'rgba(255,232,180,0.28)' : 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.beginPath();
      axes.forEach((a, i) => {
        const [px, py] = pt(i, Math.max(0.08, (a.score || 0) / 100));
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      const rg = ctx.createLinearGradient(rcx - R, rcy - R, rcx + R, rcy + R);
      rg.addColorStop(0, 'rgba(136,212,255,0.42)');
      rg.addColorStop(0.55, 'rgba(196,164,255,0.34)');
      rg.addColorStop(1, 'rgba(239,197,106,0.48)');
      ctx.fillStyle = rg;
      ctx.fill();
      ctx.strokeStyle = '#efc56a';
      ctx.lineWidth = 2.4;
      ctx.stroke();

      axes.forEach((a, i) => {
        const [vx, vy] = pt(i, Math.max(0.08, (a.score || 0) / 100));
        ctx.fillStyle = '#fff0ba';
        ctx.beginPath();
        ctx.arc(vx, vy, 4.5, 0, Math.PI * 2);
        ctx.fill();
        const [lx, ly] = pt(i, 1.15);
        ctx.fillStyle = '#dce6ff';
        ctx.font = `600 12.5px ${bodyFont}`;
        ctx.textAlign = Math.abs(lx - rcx) < 20 ? 'center' : (lx < rcx ? 'right' : 'left');
        ctx.fillText(a.label.split(' · ')[0], lx, ly + 4);
      });
      ctx.textAlign = 'left';
    }

    // 常玩标签
    const tags = ((data.analytics && data.analytics.topTags) || []).slice(0, 4);
    let tx = 740;
    ctx.font = `500 13px ${bodyFont}`;
    for (const t of tags) {
      const tw = ctx.measureText(t.tag).width + 24;
      if (tx + tw > W - 64) break;
      drawRoundRectPath(ctx, tx, 560, tw, 30, 15);
      ctx.fillStyle = 'rgba(136,212,255,0.12)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(136,212,255,0.32)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#d8eeff';
      ctx.fillText(t.tag, tx + 12, 580);
      tx += tw + 10;
    }

    // 底部印记
    ctx.fillStyle = 'rgba(160,178,214,0.72)';
    ctx.font = `500 13.5px ${bodyFont}`;
    ctx.fillText(`qiyu.dev/b612`, 76, 656);
    ctx.textAlign = 'right';
    ctx.fillText(`Synced ${fmtUpdated(data.updatedAt) || 'B-612'}`, W - 76, 656);

    const filename = `qiyu-b612-passport-${fmtUpdated(data.updatedAt) || 'card'}.png`;
    const finish = () => {
      if (!btn) return;
      const old = btn.dataset.origLabel || btn.textContent;
      btn.dataset.origLabel = old;
      btn.classList.add('is-done');
      btn.lastChild.textContent = '✓ 已保存星海护照';
      setTimeout(() => {
        btn.classList.remove('is-done');
        btn.lastChild.textContent = old;
      }, 2200);
    };

    if (canvas.toBlob) {
      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        finish();
      }, 'image/png');
    } else {
      const a = document.createElement('a');
      a.href = canvas.toDataURL('image/png');
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      finish();
    }
  }

  function renderDna(ps) {
    if (!ps) return null;
    const isCoarse = window.matchMedia('(pointer: coarse)').matches;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const clockTag = ps.peakHour >= 22 || ps.peakHour <= 4
      ? '深夜星海型'
      : ps.peakHour >= 18
        ? '黄金晚间型'
        : ps.peakHour >= 12
          ? '午后漫游型'
          : '清晨早起型';

    const openGameById = (appid) => {
      const g = data.games.find((item) => item.appid === appid);
      if (g && g.achTotal > 0) openModal(g);
    };

    const dnaItems = [
      el('div', { class: 'b612-dna-item is-contrast' },
        el('span', { class: 'b612-dna-k', text: '硬核 × 治愈反差' }),
        el('strong', { class: 'b612-dna-v', text: `${ps.soulHours}h vs ${ps.cozyHours}h` }),
        el('span', { class: 'b612-dna-s', text: '类魂硬核 vs 种田治愈' })
      ),
      el('div', { class: 'b612-dna-item is-focus' },
        el('span', { class: 'b612-dna-k', text: '深情专一指数' }),
        el('strong', { class: 'b612-dna-v', text: `${ps.top3Share}%` }),
        el('span', { class: 'b612-dna-s', text: `Top 3：${ps.top3.map((g) => displayName(g).split(/[：—]/)[0]).join(' · ')}` })
      ),
      ps.firstAch
        ? el('button', {
            type: 'button',
            class: 'b612-dna-item is-clickable is-origin',
            onclick: () => openGameById(ps.firstAch.appid),
          },
            el('span', { class: 'b612-dna-k', text: '第一颗点亮的星' }),
            el('strong', { class: 'b612-dna-v', text: ps.firstAch.date }),
            el('span', { class: 'b612-dna-s', text: `${ps.firstAch.gameName} · 「${ps.firstAch.name}」` })
          )
        : null,
      ps.peakDay
        ? el('button', {
            type: 'button',
            class: 'b612-dna-item is-clickable is-peak',
            onclick: () => openGameById(ps.peakDay.topAppId),
          },
            el('span', { class: 'b612-dna-k', text: '单日最高光' }),
            el('strong', { class: 'b612-dna-v', text: `${ps.peakDay.count} 个成就` }),
            el('span', { class: 'b612-dna-s', text: `${ps.peakDay.date} · 主力 ${ps.peakDay.topGameName}` })
          )
        : null,
    ].filter(Boolean);

    const passportBtn = el('button', {
      type: 'button',
      class: 'b612-passport-btn',
      'data-orig-label': '保存星海护照',
      onclick: (e) => exportPassportCard(ps, e.currentTarget),
    },
      svgIcon('<path d="M10 3v9m0 0-3.2-3.2M10 12l3.2-3.2M4 14.5v1.2A1.3 1.3 0 0 0 5.3 17h9.4a1.3 1.3 0 0 0 1.3-1.3v-1.2"/>'),
      el('span', { text: '保存星海护照' })
    );

    const card = el('section', { id: 'b612-dna', class: 'b612-dna-card b612-spot-card', 'aria-label': '专属星格档案' },
      el('div', { class: 'b612-dna-inner' },
        el('div', { class: 'b612-dna-head' },
          el('div', { class: 'b612-dna-head-main' },
            el('div', { class: 'b612-dna-eyebrow' },
              el('span', { class: 'b612-dna-chip', text: 'B-612 专属星格档案' }),
              el('span', { class: 'b612-dna-clock-chip', text: `常出没 · ${String(ps.peakHour).padStart(2, '0')}:00（${clockTag}）` }),
              ps.maxStreak > 0 ? el('span', { class: 'b612-dna-streak-chip', text: `${ps.activeDays} 天点亮星海 · 最长连燃 ${ps.maxStreak} 天` }) : null
            ),
            el('h2', { class: 'b612-dna-title', text: personaTitle(ps) }),
            el('p', {
              class: 'b612-dna-sub',
              text: data.favoritesNote || '每一款认真玩过的游戏，都在这片星空里留下了独一无二的轨迹。',
            })
          ),
          passportBtn
        ),
        el('div', { class: 'b612-dna-grid' }, ...dnaItems)
      )
    );

    if (!isCoarse && !reduceMotion) {
      card.addEventListener('pointermove', (e) => {
        const r = card.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * 100;
        const y = ((e.clientY - r.top) / r.height) * 100;
        const rx = ((y - 50) / 50) * -2.2;
        const ry = ((x - 50) / 50) * 2.6;
        card.style.setProperty('--mx', `${x.toFixed(1)}%`);
        card.style.setProperty('--my', `${y.toFixed(1)}%`);
        card.style.transform = `perspective(1100px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
      });
      card.addEventListener('pointerleave', () => {
        card.style.setProperty('--mx', '50%');
        card.style.setProperty('--my', '18%');
        card.style.transform = '';
      });
    }

    return card;
  }

  // ---------- 1.2 本命星辰（最喜欢 / 曾经最喜欢）：整幅剧照 ----------
  function renderFavorites() {
    const favs = Array.isArray(data.favorites) ? data.favorites : [];
    const items = favs.map((f) => ({ meta: f, game: data.games.find((g) => g.appid === f.appid) })).filter((x) => x.game);
    if (!items.length) return null;

    const list = el('div', { class: 'b612-saga-list' },
      ...items.map(({ meta, game: g }) => {
        const hasAch = g.achTotal > 0;
        const node = el('button', {
          type: 'button',
          class: `b612-saga${g.perfect ? ' is-perfect' : ''}`,
          onclick: () => { if (hasAch) openModal(g); },
        },
          el('div', { class: 'b612-saga-scene' }, makeBackdrop(g, 'b612-saga-bg')),
          el('div', { class: 'b612-saga-inner' },
            el('div', { class: 'b612-saga-poster' }, makePoster(g, '220px'), g.perfect ? el('span', { class: 'b612-foil', 'aria-hidden': 'true' }) : null),
            el('div', { class: 'b612-saga-text' },
              el('p', { class: 'b612-saga-badge', text: meta.badge || '最喜欢' }),
              el('h3', { class: 'b612-saga-title', text: displayName(g) }),
              meta.quote ? el('p', { class: 'b612-saga-quote', text: meta.quote }) : null,
              el('div', { class: 'b612-saga-facts' },
                g.hours > 0 ? el('span', null, el('strong', { text: fmtHoursShort(g.hours) }), '游玩') : null,
                hasAch ? el('span', null, el('strong', { text: `${g.achUnlocked}/${g.achTotal}` }), `成就 ${g.achPct}%`) : null
              ),
              hasAch ? el('div', { class: `b612-progress${g.perfect ? ' is-perfect' : ''}` },
                el('i', { style: `width:${Math.min(100, g.achPct)}%` })
              ) : null
            )
          )
        );
        if (!calm.matches && !window.matchMedia('(pointer: coarse)').matches) {
          node.addEventListener('pointermove', (e) => {
            const r = node.getBoundingClientRect();
            node.style.setProperty('--px', ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
            node.style.setProperty('--py', ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
          }, { passive: true });
          node.addEventListener('pointerleave', () => { node.style.setProperty('--px', '0'); node.style.setProperty('--py', '0'); });
        }
        return node;
      })
    );
    return el('section', { id: 'b612-favorites', class: 'b612-section', 'aria-label': '本命星辰' }, secHead('本命星辰', '两段走了最久的旅程'), list);
  }

  // ---------- 1.3 我的游戏星系（3D 银河，画面在 b612-galaxy.js） ----------
  const CLUSTERS = [
    { key: 'openworld', short: '开放世界', rgb: '244,202,108', re: /开放世界|角色扮演|奇幻|黑暗奇幻|神话|中世纪|史诗|魔幻/i },
    { key: 'action', short: '动作魂系', rgb: '255,138,107', re: /类魂|动作|低容错|困难|砍杀|战斗|格斗|射击/i },
    { key: 'sim', short: '模拟经营', rgb: '110,230,194', re: /农场|生活模拟|模拟|管理|建造|放松|休闲|养成|温馨|烹饪/i },
    { key: 'story', short: '剧情解谜', rgb: '197,162,255', re: /剧情|解谜|指向点击|视觉小说|选择取向|多结局|氛围|悬疑|恐怖|侦探|叙事/i },
    { key: 'rogue', short: '肉鸽独立', rgb: '120,204,255', re: /Rogue|肉鸽|独立|银河恶魔城|像素|平台|冒险|地下城/i },
  ];

  function classifyCluster(g) {
    const tags = g.tags || [];
    let best = CLUSTERS[4];
    let bestScore = -1;
    for (const c of CLUSTERS) {
      let score = 0;
      tags.forEach((t, idx) => {
        if (c.re.test(t)) score += (tags.length - idx) + 1;
      });
      if (score > bestScore) { bestScore = score; best = c; }
    }
    return best;
  }

  function hashNum(seed) {
    const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
    return x - Math.floor(x);
  }

  function renderGalaxy(ps) {
    if (!window.B612Galaxy || !Space || data.games.length < 6) return null;
    const favIds = new Set((data.favorites || []).map((f) => f.appid));
    const pool = data.games.slice().sort((a, b) => (b.hours || 0) - (a.hours || 0) || (b.achUnlocked || 0) - (a.achUnlocked || 0));
    const shortName = (g) => {
      const n = displayName(g).split(/[：—:]/)[0].trim();
      return n.length > 14 ? `${n.slice(0, 13)}…` : n;
    };
    const nodes = pool.map((g) => ({
      g,
      cluster: classifyCluster(g),
      seed: hashNum(g.appid + 17),
      seed2: hashNum(g.appid + 41),
      spin: 5 + hashNum(g.appid + 7) * 8,
      short: shortName(g),
      firstT: ps.gameFirstUnlock.get(g.appid) || g.lastPlayed || 0,
      isFav: favIds.has(g.appid),
    }));

    let view = null;
    let mode = 'cluster';
    const call = (name, ...args) => { if (view) view[name](...args); };
    const press = (btn, cls) => btn.parentElement.querySelectorAll(cls).forEach((b) => {
      const on = b === btn;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });

    const filterBtns = [['all', '全部'], ...CLUSTERS.map((c) => [c.key, c.short, c.rgb]), ['perfect', '全成就']]
      .map(([k, label, rgb]) => el('button', {
        type: 'button',
        class: `b612-chip${k === 'all' ? ' is-active' : ''}`,
        'aria-pressed': String(k === 'all'),
        onclick: (e) => { press(e.currentTarget, '.b612-chip'); call('setFilter', k); },
      }, rgb ? el('i', { class: 'b612-chip-dot', style: `background:rgb(${rgb})` }) : null, label));
    const modeBtns = [['cluster', '按类型'], ['time', '按时间']].map(([k, label]) => el('button', {
      type: 'button',
      class: `b612-sort${k === mode ? ' is-active' : ''}`,
      'aria-pressed': String(k === mode),
      text: label,
      onclick: (e) => {
        if (mode === k) return;
        mode = k;
        press(e.currentTarget, '.b612-sort');
        filterBtns[0].parentElement.querySelectorAll('.b612-chip').forEach((b, i) => { b.classList.toggle('is-active', !i); b.setAttribute('aria-pressed', String(!i)); });
        call('setFilter', 'all');
        call('setMode', k);
      },
    }));

    const stage = el('div', { class: 'b612-galaxy-stage' });
    const wrap = el('div', { class: 'b612-galaxy-wrap' },
      stage,
      el('div', { class: 'b612-galaxy-bar' },
        el('div', { class: 'b612-chip-group', role: 'group', 'aria-label': '筛选星系' }, ...filterBtns),
        el('div', { class: 'b612-galaxy-side' },
          el('div', { class: 'b612-galaxy-modes', role: 'group', 'aria-label': '银河排列方式' }, ...modeBtns),
          el('div', { class: 'b612-galaxy-modes', role: 'group', 'aria-label': '镜头控制' },
            el('button', { type: 'button', class: 'b612-hud-btn', 'aria-label': '放大', text: '+', onclick: () => call('zoomBy', 1.35) }),
            el('button', { type: 'button', class: 'b612-hud-btn', 'aria-label': '缩小', text: '−', onclick: () => call('zoomBy', 1 / 1.35) }),
            el('button', { type: 'button', class: 'b612-hud-btn', 'aria-label': '复位视角', text: '复位', onclick: () => call('reset') })
          )
        )
      )
    );

    const start = () => {
      view = window.B612Galaxy.build({
        el, stage, nodes, clusters: CLUSTERS,
        onOpen: (g) => { if (g.achTotal > 0) openModal(g); else window.open(g.storeUrl, '_blank', 'noopener'); },
        makeTip: (n) => [
          el('div', { class: 'b612-tip-media' }, makeCoverImg(n.g)),
          el('div', { class: 'b612-tip-body' },
            el('strong', { text: displayName(n.g) }),
            el('p', { text: `${fmtHoursShort(n.g.hours)}${n.g.achTotal > 0 ? ` · 成就 ${n.g.achUnlocked}/${n.g.achTotal}` : ' · 无成就统计'}` }),
            el('p', { text: [n.cluster.short, n.firstT ? `${fmtDate(n.firstT)} 起` : ''].filter(Boolean).join(' · ') })
          ),
        ],
      });
    };
    // 离得还远就先不建几千颗星尘
    mounts.push(() => {
      const io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) { io.disconnect(); start(); }
      }, { rootMargin: '900px 0px' });
      io.observe(stage);
    });

    return el('section', { id: 'b612-galaxy', class: 'b612-section b612-galaxy', 'aria-label': '我的游戏星系' },
      secHead('我的游戏星系', '每颗星球是一款游戏，玩得越久越大，带星环的已经全成就。拖动可以旋转。'), wrap);
  }

  // ---------- 1.4 偏好分析（六维雷达 + 24h 星盘 + 时长排行 + 年度星轨） ----------
  function makeSvgEl(tag, attrs = {}) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== null && v !== undefined && v !== false) node.setAttribute(k, String(v));
    }
    return node;
  }

  let searchInputRef = null;
  function jumpToSearchTag(tag) {
    query = tag;
    filter = 'all';
    showCount = PAGE_SIZE;
    if (searchInputRef) searchInputRef.value = tag;
    const lib = document.getElementById('b612-games');
    if (lib) {
      lib.querySelectorAll('.b612-chip').forEach((b, idx) => {
        const on = idx === 0;
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', String(on));
      });
      renderGameCards();
      lib.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function renderInsights(ps) {
    const an = data.analytics;
    if (!an || !an.radar || !an.radar.recency) return null;

    const head = secHead('偏好分析 · 星图画像', '结合游玩时长、最近活跃时间与 Steam 类型标签自动生成');

    // --- 左侧：6 维游戏方向雷达图 ---
    let radarMode = 'recency';
    let activeAxisIdx = 0;
    const radarWrap = el('div', { class: 'b612-radar-wrap' });
    const radarDetail = el('div', { class: 'b612-radar-detail' });

    function drawRadar() {
      const axes = an.radar[radarMode] || [];
      if (!axes.length) return;
      if (activeAxisIdx >= axes.length) activeAxisIdx = 0;

      const W = 380, H = 316, cx = 190, cy = 158, R = 100;
      const n = axes.length;
      const pt = (i, ratio) => {
        const ang = -Math.PI / 2 + (i * Math.PI * 2) / n;
        return [cx + Math.cos(ang) * R * ratio, cy + Math.sin(ang) * R * ratio];
      };
      const ptsStr = (arr) => arr.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

      const svg = makeSvgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'b612-radar-svg', role: 'img', 'aria-label': '游戏方向雷达图' });
      const defs = makeSvgEl('defs');
      const grad = makeSvgEl('linearGradient', { id: 'b612-radar-fill', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
      grad.append(
        makeSvgEl('stop', { offset: '0%', 'stop-color': '#6fe3ee', 'stop-opacity': '0.6' }),
        makeSvgEl('stop', { offset: '55%', 'stop-color': '#a98bff', 'stop-opacity': '0.5' }),
        makeSvgEl('stop', { offset: '100%', 'stop-color': '#ff9fcf', 'stop-opacity': '0.66' })
      );
      defs.append(grad);
      svg.append(defs);

      // 背景网格六边形
      for (const ring of [0.25, 0.5, 0.75, 1]) {
        const ringPts = Array.from({ length: n }, (_, i) => pt(i, ring));
        svg.append(makeSvgEl('polygon', {
          points: ptsStr(ringPts),
          fill: ring === 1 ? 'rgb(255 255 255 / 0.025)' : 'none',
          stroke: ring === 1 ? 'rgb(255 232 180 / 0.22)' : 'rgb(255 255 255 / 0.1)',
          'stroke-dasharray': ring === 1 ? '' : '3 3',
          'stroke-width': '1',
        }));
      }
      // 轴线
      for (let i = 0; i < n; i++) {
        const [x, y] = pt(i, 1);
        svg.append(makeSvgEl('line', {
          x1: cx, y1: cy, x2: x.toFixed(1), y2: y.toFixed(1),
          stroke: i === activeAxisIdx ? 'rgb(255 224 148 / 0.55)' : 'rgb(255 255 255 / 0.1)',
          'stroke-width': i === activeAxisIdx ? '1.4' : '1',
        }));
      }
      // 数据面
      const dataPts = axes.map((a, i) => pt(i, Math.max(0.04, (a.score || 0) / 100)));
      svg.append(makeSvgEl('polygon', {
        class: 'b612-radar-area',
        points: ptsStr(dataPts),
        fill: 'url(#b612-radar-fill)',
        stroke: '#ffe0ee',
        'stroke-width': '2',
        'stroke-linejoin': 'round',
      }));

      // 顶点圆点与可点击标签
      axes.forEach((a, i) => {
        const [vx, vy] = dataPts[i];
        const isOn = i === activeAxisIdx;
        const dot = makeSvgEl('circle', {
          cx: vx.toFixed(1), cy: vy.toFixed(1), r: isOn ? '6' : '4.2',
          fill: isOn ? '#fff0ba' : '#efc56a',
          stroke: '#0c1226', 'stroke-width': '1.6',
          class: 'b612-radar-dot',
        });
        dot.style.cursor = 'pointer';
        dot.addEventListener('click', () => { activeAxisIdx = i; drawRadar(); });
        dot.addEventListener('pointerenter', () => { activeAxisIdx = i; drawRadar(); });
        svg.append(dot);

        const [lx, ly] = pt(i, 1.24);
        const anchor = Math.abs(lx - cx) < 18 ? 'middle' : (lx < cx ? 'end' : 'start');
        const label = makeSvgEl('text', {
          x: lx.toFixed(1), y: (ly + (ly < cy ? -2 : 6)).toFixed(1),
          'text-anchor': anchor,
          fill: isOn ? '#ffe7a8' : '#d2dcf2',
          'font-size': isOn ? '12.5' : '11.5',
          'font-weight': isOn ? '700' : '500',
          class: 'b612-radar-label',
        });
        label.textContent = a.label;
        label.style.cursor = 'pointer';
        label.addEventListener('click', () => { activeAxisIdx = i; drawRadar(); });
        svg.append(label);

        const scoreTxt = makeSvgEl('text', {
          x: lx.toFixed(1), y: (ly + (ly < cy ? 13 : 21)).toFixed(1),
          'text-anchor': anchor,
          fill: isOn ? '#efc56a' : '#8ea0c4',
          'font-size': '10.5',
        });
        scoreTxt.textContent = `${a.score}`;
        svg.append(scoreTxt);
      });

      radarWrap.replaceChildren(svg);

      const cur = axes[activeAxisIdx];
      const metricText = radarMode === 'count'
        ? `共匹配 ${cur.count} 款游戏`
        : radarMode === 'hours'
          ? `累计 ${cur.value} 小时 · ${cur.count} 款游戏`
          : `时间加权指数 ${cur.value} · ${cur.count} 款游戏`;

      radarDetail.replaceChildren(
        el('div', { class: 'b612-radar-detail-head' },
          el('strong', { text: cur.label }),
          el('span', { text: metricText })
        ),
        cur.topGames && cur.topGames.length
          ? el('div', { class: 'b612-radar-games' },
              ...cur.topGames.map((tg) => el('button', {
                type: 'button',
                class: 'b612-game-pill',
                text: `${tg.name}${tg.hours > 0 ? ` · ${fmtHoursShort(tg.hours)}` : ''}`,
                onclick: () => {
                  const g = data.games.find((item) => item.appid === tg.appid);
                  if (g && g.achTotal > 0) openModal(g);
                },
              }))
            )
          : null
      );
    }

    const modeTabs = [
      ['recency', '时长×近况'],
      ['hours', '累计时长'],
      ['count', '游戏款数'],
    ].map(([k, label]) => el('button', {
      type: 'button',
      class: `b612-sort${radarMode === k ? ' is-active' : ''}`,
      text: label,
      onclick: (e) => {
        radarMode = k;
        e.currentTarget.parentElement.querySelectorAll('.b612-sort').forEach((b) => b.classList.toggle('is-active', b === e.currentTarget));
        drawRadar();
      },
    }));

    const tagStrip = (an.topTags && an.topTags.length)
      ? el('div', { class: 'b612-tag-section' },
          el('p', { class: 'b612-sub-label', text: '常玩标签（点击筛选下方游戏）' }),
          el('div', { class: 'b612-tag-cloud' },
            ...an.topTags.map((t) => el('button', {
              type: 'button',
              class: 'b612-tag-pill',
              title: `${t.count} 款 · 累计 ${t.hours} 小时`,
              onclick: () => jumpToSearchTag(t.tag),
            },
              el('span', { text: t.tag }),
              el('small', { text: fmtHoursShort(t.hours) })
            ))
          )
        )
      : null;

    const radarCard = el('div', { class: 'b612-panel b612-spot-card' },
      el('div', { class: 'b612-panel-head' },
        el('h3', { class: 'b612-panel-title', text: '游戏方向雷达' }),
        el('div', { class: 'b612-sort-group' }, ...modeTabs)
      ),
      radarWrap,
      radarDetail,
      tagStrip
    );
    drawRadar();

    // --- 右上：游玩时长榜 Top 8 ---
    const ptTop = an.playtimeTop || { items: [], othersHours: 0, othersCount: 0 };
    const maxHours = Math.max(1, ...(ptTop.items || []).map((it) => it.hours || 0));
    const playtimeCard = el('div', { class: 'b612-panel b612-spot-card' },
      el('div', { class: 'b612-panel-head' },
        el('h3', { class: 'b612-panel-title', text: '游玩时长榜 Top 8' }),
        el('span', { class: 'b612-panel-note', text: `共 ${fmtHoursShort(data.summary.totalHours)}` })
      ),
      el('div', { class: 'b612-hbar-list' },
        ...(ptTop.items || []).map((it, idx) => {
          const width = Math.max(4, Math.round((it.hours / maxHours) * 100));
          return el('button', {
            type: 'button',
            class: `b612-hbar-row${it.perfect ? ' is-perfect' : ''}`,
            onclick: () => {
              const g = data.games.find((item) => item.appid === it.appid);
              if (g && g.achTotal > 0) openModal(g);
            },
          },
            el('span', { class: 'b612-hbar-rank', text: String(idx + 1) }),
            el('div', { class: 'b612-hbar-main' },
              el('div', { class: 'b612-hbar-meta' },
                el('span', { class: 'b612-hbar-name', text: it.name }),
                el('span', { class: 'b612-hbar-val', text: `${fmtHoursShort(it.hours)} · ${it.pct}%` })
              ),
              el('div', { class: 'b612-hbar-track' }, el('i', { style: `width:${width}%` }))
            )
          );
        })
      ),
      ptTop.othersCount > 0
        ? el('p', { class: 'b612-hbar-others', text: `其余 ${ptTop.othersCount} 款游戏合计 ${fmtHoursShort(ptTop.othersHours)}` })
        : null
    );

    // --- 右下：年度星轨（2020–2026） ---
    const tl = an.timeline || [];
    let tlMode = 'ach'; // 'ach' | 'games'
    let activeYearIdx = tl.reduce((best, item, i) => (item.achCount >= tl[best].achCount ? i : best), 0);
    const tlBars = el('div', { class: 'b612-tl-bars' });
    const tlDetail = el('div', { class: 'b612-tl-detail' });

    function drawTimeline() {
      if (!tl.length) return;
      const vals = tl.map((item) => tlMode === 'ach' ? item.achCount : (item.playedGames || 0));
      const maxVal = Math.max(1, ...vals);

      tlBars.replaceChildren(
        ...tl.map((item, i) => {
          const val = vals[i];
          const pct = val > 0 ? Math.max(8, Math.round((val / maxVal) * 100)) : 2;
          const isOn = i === activeYearIdx;
          return el('button', {
            type: 'button',
            class: `b612-tl-col${isOn ? ' is-active' : ''}`,
            onclick: () => { activeYearIdx = i; drawTimeline(); },
            onpointerenter: () => { activeYearIdx = i; drawTimeline(); },
          },
            el('span', { class: 'b612-tl-val', text: String(val) }),
            el('div', { class: 'b612-tl-track' }, el('i', { style: `height:${pct}%` })),
            el('span', { class: 'b612-tl-year', text: String(item.year) })
          );
        })
      );

      const cur = tl[activeYearIdx];
      const desc = tlMode === 'ach'
        ? `${cur.year} 年共解锁 ${cur.achCount} 个成就`
        : `${cur.year} 年至少玩过 ${cur.playedGames || 0} 款游戏（按成就解锁和最后游玩时间统计）`;

      tlDetail.replaceChildren(
        el('p', { class: 'b612-tl-desc', text: desc }),
        cur.topGames && cur.topGames.length
          ? el('div', { class: 'b612-radar-games' },
              ...cur.topGames.map((tg) => el('button', {
                type: 'button',
                class: 'b612-game-pill',
                text: `${tg.name} +${tg.count}`,
                onclick: () => {
                  const g = data.games.find((item) => item.appid === tg.appid);
                  if (g && g.achTotal > 0) openModal(g);
                },
              }))
            )
          : null
      );
    }

    const tlTabs = [
      ['ach', '年度解锁成就'],
      ['games', '每年玩过几款'],
    ].map(([k, label]) => el('button', {
      type: 'button',
      class: `b612-sort${tlMode === k ? ' is-active' : ''}`,
      text: label,
      onclick: (e) => {
        tlMode = k;
        e.currentTarget.parentElement.querySelectorAll('.b612-sort').forEach((b) => b.classList.toggle('is-active', b === e.currentTarget));
        drawTimeline();
      },
    }));

    const timelineCard = el('div', { class: 'b612-panel b612-spot-card' },
      el('div', { class: 'b612-panel-head' },
        el('h3', { class: 'b612-panel-title', text: '年度星轨' }),
        el('div', { class: 'b612-sort-group' }, ...tlTabs)
      ),
      tlBars,
      tlDetail
    );
    drawTimeline();

    // --- 右上：24 小时出没星盘（极坐标 SVG + 星期活跃条） ---
    const astrolabeCard = (() => {
      if (!ps || !ps.totalUnlockedWithTime) return null;
      const hrs = ps.hours24;
      const maxH = Math.max(1, ...hrs);
      let activeHour = ps.peakHour;
      const svgHost = el('div', { class: 'b612-astro-wrap' });
      const detail = el('div', { class: 'b612-radar-detail' });
      const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日'];
      const maxW = Math.max(1, ...ps.weekdays);

      const SKY = [[0, 128, 116, 255], [5, 176, 138, 255], [7, 255, 158, 196], [12, 255, 214, 138], [17, 255, 172, 120], [19, 255, 130, 184], [22, 160, 132, 255], [24, 128, 116, 255]];
      const skyColor = (h) => {
        const i = SKY.findIndex((s, k) => k && h <= s[0]), a = SKY[i - 1], b = SKY[i], m = (h - a[0]) / (b[0] - a[0]);
        return `rgb(${[1, 2, 3].map((k) => Math.round(a[k] + (b[k] - a[k]) * m)).join(' ')})`;
      };

      function drawAstro() {
        const S = 320, cx = 160, cy = 160, rIn = 52, rOut = 122;
        const svg = makeSvgEl('svg', { viewBox: `0 0 ${S} ${S}`, class: 'b612-astrolabe-svg', role: 'img', 'aria-label': '24 小时成就解锁星盘' });
        const defs = makeSvgEl('defs');
        const rg = makeSvgEl('linearGradient', { id: 'b612-beam-gold', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
        rg.append(makeSvgEl('stop', { offset: '0%', 'stop-color': '#ffeeb8' }), makeSvgEl('stop', { offset: '100%', 'stop-color': '#efc56a' }));
        defs.append(rg);
        svg.append(defs);

        for (const r of [rIn, (rIn + rOut) / 2, rOut]) {
          svg.append(makeSvgEl('circle', {
            cx, cy, r, fill: 'none',
            stroke: r === rOut ? 'rgb(255 232 180 / 0.2)' : 'rgb(255 255 255 / 0.08)',
            'stroke-dasharray': r === rOut ? '' : '3 3',
          }));
        }

        // 24 小时辐射光束
        for (let h = 0; h < 24; h++) {
          const ang = -Math.PI / 2 + (h / 24) * Math.PI * 2;
          const val = hrs[h];
          const len = rIn + 8 + (val / maxH) * (rOut - rIn - 8);
          const x1 = cx + Math.cos(ang) * rIn;
          const y1 = cy + Math.sin(ang) * rIn;
          const x2 = cx + Math.cos(ang) * len;
          const y2 = cy + Math.sin(ang) * len;
          const isOn = h === activeHour;
          const line = makeSvgEl('line', {
            x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1),
            stroke: isOn ? 'url(#b612-beam-gold)' : skyColor(h),
            'stroke-width': isOn ? '11' : '8',
            'stroke-linecap': 'round',
            class: 'b612-beam',
            pathLength: '1',
            style: `--i:${h}`,
            opacity: isOn ? '1' : String((0.5 + (val / maxH) * 0.5).toFixed(2)),
          });
          line.style.cursor = 'pointer';
          line.addEventListener('pointerenter', () => { activeHour = h; drawAstro(); });
          line.addEventListener('click', () => { activeHour = h; drawAstro(); });
          svg.append(line);
        }

        // 钟表刻度
        for (const [h, lbl] of [[0, '00'], [6, '06'], [12, '12'], [18, '18']]) {
          const ang = -Math.PI / 2 + (h / 24) * Math.PI * 2;
          const tx = cx + Math.cos(ang) * (rOut + 18);
          const ty = cy + Math.sin(ang) * (rOut + 18) + 4;
          const t = makeSvgEl('text', {
            x: tx.toFixed(1), y: ty.toFixed(1), 'text-anchor': 'middle',
            fill: '#9fb2d6', 'font-size': '11.5', 'font-weight': '600',
          });
          t.textContent = lbl;
          svg.append(t);
        }

        // 中心表盘
        svg.append(makeSvgEl('circle', { cx, cy, r: rIn - 4, fill: 'rgb(10 16 38 / 0.92)', stroke: 'rgb(255 232 180 / 0.28)' }));
        const cTop = makeSvgEl('text', { x: cx, y: cy - 3, 'text-anchor': 'middle', fill: '#ffe7a8', 'font-size': '20', 'font-weight': '700' });
        cTop.textContent = `${String(activeHour).padStart(2, '0')}:00`;
        const cSub = makeSvgEl('text', { x: cx, y: cy + 16, 'text-anchor': 'middle', fill: '#9db0d4', 'font-size': '10.5' });
        cSub.textContent = `${hrs[activeHour]} 个成就`;
        svg.append(cTop, cSub);

        svgHost.replaceChildren(svg);
        const share = Math.round((hrs[activeHour] / ps.totalUnlockedWithTime) * 1000) / 10;
        const nextH = String((activeHour + 1) % 24).padStart(2, '0');
        detail.replaceChildren(
          el('div', { class: 'b612-radar-detail-head' },
            el('strong', { text: `${String(activeHour).padStart(2, '0')}:00 – ${nextH}:00` }),
            el('span', { text: `解锁 ${hrs[activeHour]} 个成就 · 占 ${share}%` })
          )
        );
      }

      const weekStrip = el('div', { class: 'b612-weekday-strip', 'aria-label': '每周活跃分布' },
        ...ps.weekdays.map((cnt, i) => {
          const pct = Math.max(12, Math.round((cnt / maxW) * 100));
          const isPeak = i === ps.peakWeekday;
          return el('div', { class: `b612-wd-col${isPeak ? ' is-peak' : ''}`, title: `周${WEEK_LABELS[i]}：${cnt} 个成就` },
            el('div', { class: 'b612-wd-bar' }, el('i', { style: `height:${pct}%` })),
            el('span', { text: WEEK_LABELS[i] })
          );
        })
      );

      drawAstro();
      return el('div', { class: 'b612-panel b612-spot-card' },
        el('div', { class: 'b612-panel-head' },
          el('h3', { class: 'b612-panel-title', text: '24 小时出没星盘' }),
          el('span', { class: 'b612-panel-note', text: `北京时间 · 深夜占比 ${ps.nightShare}%` })
        ),
        svgHost,
        detail,
        el('div', { class: 'b612-wd-wrap' },
          el('span', { class: 'b612-sub-label', text: `星期活跃度（最爱周${WEEK_LABELS[ps.peakWeekday]}）` }),
          weekStrip
        )
      );
    })();

    const calendarCard = renderStarCalendar(ps);
    const grid = el('div', { class: 'b612-insights-grid' },
      radarCard,
      astrolabeCard,
      playtimeCard,
      timelineCard,
      calendarCard
    );

    return el('section', { id: 'b612-insights', class: 'b612-section', 'aria-label': '偏好分析' }, head, grid);
  }

  // ---------- 1.4b 星空成就日历热力图 ----------
  function renderStarCalendar(ps) {
    if (!ps || !ps.dayDetails || !ps.years || !ps.years.length) return null;
    const validYears = ps.years.filter((y) => (ps.yearCounts.get(y) || 0) >= 3);
    const yearList = validYears.length ? validYears : ps.years;
    let activeYear = yearList.find((y) => ps.yearCounts.get(y) >= 30) || yearList[0];
    let selectedDate = '';

    const scrollHost = el('div', { class: 'b612-cal-scroll' });
    const detailHost = el('div', { class: 'b612-cal-detail' });
    const noteEl = el('span', { class: 'b612-panel-note' });
    const gameById = new Map(data.games.map((g) => [g.appid, g]));

    const levelOf = (cnt) => {
      if (cnt <= 0) return 0;
      if (cnt === 1) return 1;
      if (cnt <= 3) return 2;
      if (cnt <= 7) return 3;
      return 4;
    };

    function updateDetail(dateKey) {
      const rec = ps.dayDetails.get(dateKey);
      if (!rec) {
        detailHost.replaceChildren(
          el('p', { class: 'b612-tl-desc', text: `${dateKey} · 这一天静悄悄的，点击任意发光星点查看当日成就记录` })
        );
        return;
      }
      const topGames = [...rec.gameCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 4)
        .map(([appid, cnt]) => {
          const g = gameById.get(appid);
          return g ? { g, cnt } : null;
        })
        .filter(Boolean);

      const sample = rec.sampleAchs && rec.sampleAchs[0];
      detailHost.replaceChildren(
        el('div', { class: 'b612-radar-detail-head' },
          el('strong', { text: dateKey }),
          el('span', { text: `共点亮 ${rec.count} 个成就${sample ? ` · 如「${sample.name}」` : ''}` })
        ),
        topGames.length
          ? el('div', { class: 'b612-radar-games' },
              ...topGames.map(({ g, cnt }) => el('button', {
                type: 'button',
                class: 'b612-game-pill',
                text: `${displayName(g).split(/[：—]/)[0]} +${cnt}`,
                onclick: () => { if (g.achTotal > 0) openModal(g); },
              }))
            )
          : null
      );
    }

    function drawYear() {
      const jan1 = new Date(Date.UTC(activeYear, 0, 1));
      const dec31 = new Date(Date.UTC(activeYear, 11, 31));
      const startOffset = (jan1.getUTCDay() + 6) % 7; // 周一=0
      const totalDays = Math.round((dec31 - jan1) / 86400000) + 1;
      const totalWeeks = Math.ceil((startOffset + totalDays) / 7);

      const cell = 11, gap = 3, step = cell + gap;
      const padL = 26, padT = 20, padB = 6, padR = 8;
      const W = padL + totalWeeks * step + padR;
      const H = padT + 7 * step + padB;

      // 找出该年最高光日作为默认选中日
      let yearTotal = 0, yearActiveDays = 0, bestKey = '', bestCnt = 0;
      const yearPrefix = `${activeYear}-`;
      for (const [k, rec] of ps.dayDetails.entries()) {
        if (!k.startsWith(yearPrefix)) continue;
        yearTotal += rec.count;
        yearActiveDays++;
        if (rec.count > bestCnt) { bestCnt = rec.count; bestKey = k; }
      }
      if (!selectedDate || !selectedDate.startsWith(yearPrefix)) {
        selectedDate = bestKey || `${activeYear}-01-01`;
      }
      noteEl.textContent = `${activeYear} 年点亮 ${yearActiveDays} 天 · 共 ${yearTotal} 个成就`;

      const svg = makeSvgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'b612-cal-svg', role: 'img', 'aria-label': `${activeYear} 年星空成就日历热力图` });

      // 星期标签
      for (const [row, lbl] of [[0, '一'], [2, '三'], [4, '五'], [6, '日']]) {
        const t = makeSvgEl('text', {
          x: 6, y: padT + row * step + 9,
          fill: '#8fa0c2', 'font-size': '9.5',
        });
        t.textContent = lbl;
        svg.append(t);
      }

      // 月份标签与每日星点方块
      let lastMonth = -1;
      for (let d = 0; d < totalDays; d++) {
        const dt = new Date(Date.UTC(activeYear, 0, 1 + d));
        const m = dt.getUTCMonth();
        const dd = dt.getUTCDate();
        const col = Math.floor((startOffset + d) / 7);
        const row = (startOffset + d) % 7;
        const x = padL + col * step;
        const y = padT + row * step;

        if (m !== lastMonth && dd <= 7) {
          lastMonth = m;
          const mt = makeSvgEl('text', { x, y: 12, fill: '#9fb2d6', 'font-size': '10' });
          mt.textContent = `${m + 1}月`;
          svg.append(mt);
        }

        const key = `${activeYear}-${String(m + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
        const rec = ps.dayDetails.get(key);
        const cnt = rec ? rec.count : 0;
        const lvl = levelOf(cnt);
        const rect = makeSvgEl('rect', {
          x, y, width: cell, height: cell, rx: 2.5,
          class: `b612-cal-cell lvl-${lvl}${key === selectedDate ? ' is-selected' : ''}`,
          style: `--i:${col}`,
          'data-date': key,
        });
        const titleEl = makeSvgEl('title');
        titleEl.textContent = `${key}：${cnt} 个成就`;
        rect.append(titleEl);
        rect.addEventListener('pointerenter', () => {
          updateDetail(key);
        });
        rect.addEventListener('click', () => {
          selectedDate = key;
          svg.querySelectorAll('.is-selected').forEach((n) => n.classList.remove('is-selected'));
          rect.classList.add('is-selected');
          updateDetail(key);
        });
        svg.append(rect);
      }

      scrollHost.replaceChildren(svg);
      updateDetail(selectedDate);
    }

    const yearTabs = yearList.map((yr) => el('button', {
      type: 'button',
      class: `b612-sort${yr === activeYear ? ' is-active' : ''}`,
      text: String(yr),
      onclick: (e) => {
        activeYear = yr;
        selectedDate = '';
        e.currentTarget.parentElement.querySelectorAll('.b612-sort').forEach((b) => b.classList.toggle('is-active', b === e.currentTarget));
        drawYear();
      },
    }));

    const legend = el('div', { class: 'b612-cal-legend', 'aria-hidden': 'true' },
      el('span', { text: '少' }),
      ...[0, 1, 2, 3, 4].map((lv) => el('span', { class: `b612-cal-swatch lvl-${lv}` })),
      el('span', { text: '多' })
    );

    drawYear();

    return el('div', { class: 'b612-panel b612-spot-card b612-cal-panel' },
      el('div', { class: 'b612-panel-head' },
        el('div', null,
          el('h3', { class: 'b612-panel-title', text: '星空成就日历' }),
          noteEl
        ),
        el('div', { class: 'b612-sort-group', role: 'group', 'aria-label': '选择年份' }, ...yearTabs)
      ),
      scrollHost,
      el('div', { class: 'b612-cal-foot' }, detailHost, legend)
    );
  }

  // ---------- 1.5 最近游玩 ----------
  function renderRecent() {
    const ids = Array.isArray(data.recentAppIds) ? data.recentAppIds : [];
    const list = ids.length
      ? ids.map((id) => data.games.find((g) => g.appid === id)).filter(Boolean)
      : data.games.filter((g) => g.isRecent || g.hours2w > 0).slice(0, 6);
    if (!list.length) return null;

    const s = data.summary || {};
    const row = el('div', { class: 'b612-recent-row', style: `--n:${Math.max(4, list.length)}` },
      ...list.map((g, i) => posterCard(g, {
        index: i,
        sizes: '(max-width: 720px) 46vw, 220px',
        meta: [
          el('b', null, el('i', { class: 'b612-live-dot', 'aria-hidden': 'true' }), g.hours2w > 0 ? `近两周 ${fmtHoursShort(g.hours2w)}` : (g.lastPlayedText || '近期游玩')),
          g.achTotal > 0 ? el('span', { text: `${g.achUnlocked}/${g.achTotal}` }) : null,
        ],
      }))
    );
    return el('section', { id: 'b612-recent', class: 'b612-section b612-recent', 'aria-label': '最近游玩' },
      secHead('最近游玩', s.recentHours > 0 ? `过去两周共游玩 ${s.recentHours} 小时` : '最近常去的几颗小行星'), row);
  }

  // ---------- 2. 成就殿堂：立体封面流（全成就 / 临门一脚 ≥85%） ----------
  function renderHall() {
    const perfects = data.games.filter((g) => g.perfect).sort((a, b) => b.achUnlocked - a.achUnlocked || b.hours - a.hours);
    const almost = data.games
      .filter((g) => !g.perfect && g.achTotal >= 5 && g.achPct >= 85)
      .sort((a, b) => b.achPct - a.achPct || b.hours - a.hours);
    const lists = {
      perfect: perfects.length ? perfects : data.games.filter((g) => g.achUnlocked > 0).slice(0, 7),
      almost,
    };
    if (!lists.perfect.length) return null;

    let tab = 'perfect', cur = 0, cards = [];
    const sub = el('p', { class: 'b612-sec-sub' });
    const flow = el('div', { class: 'b612-flow', role: 'group', 'aria-label': '左右翻看，点中间的卡片打开成就图鉴' });
    const caption = el('div', { class: 'b612-flow-caption', 'aria-live': 'polite' });

    function place(first) {
      const list = lists[tab], n = list.length, half = Math.floor(n / 2);
      cards.forEach((card, i) => {
        const o = ((i - cur + half) % n + n) % n - half, was = Number(card.dataset.o);
        // 从一头绕到另一头的卡片不做动画，免得横穿画面
        card.classList.toggle('is-jump', first || Math.abs(o - was) > 1.5);
        card.dataset.o = o;
        card.style.setProperty('--o', o);
        card.style.setProperty('--a', Math.abs(o));
        card.style.setProperty('--s', Math.sign(o));
        card.style.zIndex = 20 - Math.abs(o);
        card.classList.toggle('is-center', o === 0);
        card.classList.toggle('is-far', Math.abs(o) > 3);
        card.tabIndex = o === 0 ? 0 : -1;
      });
      const g = list[cur], left = g.achTotal - g.achUnlocked;
      const icons = (g.achievements || []).filter((a) => a.unlocked && a.icon).slice(0, 7);
      const remain = g.achUnlocked - icons.length;
      caption.replaceChildren(
        el('h3', { text: displayName(g) }),
        el('p', { text: [`${g.achUnlocked} / ${g.achTotal} 成就`, left > 0 ? `还差 ${left} 个` : '', fmtHours(g.hours)].filter(Boolean).join(' · ') }),
        el('div', { class: 'b612-icon-strip' },
          ...icons.map((a) => { const ic = makeAchIcon(a.icon, ''); ic.title = a.name; return ic; }),
          remain > 0 ? el('span', { class: 'b612-icon-more', text: `+${remain}` }) : null
        )
      );
    }
    const step = (d) => { const n = lists[tab].length; cur = (cur + d + n) % n; place(); };

    let dragged = false;
    function draw() {
      cur = 0;
      sub.textContent = tab === 'almost'
        ? '进度已达 85% 以上，再往前走几步就能点亮新的星环'
        : `${perfects.length} 款游戏，每一个成就都点亮了`;
      cards = lists[tab].map((g, i) => el('button', {
        type: 'button',
        class: `b612-flow-card b612-tilt${g.perfect ? ' is-perfect' : ''}`,
        'aria-label': displayName(g),
        onclick: () => {
          if (dragged) return;
          if (i === cur) openModal(g);
          else { cur = i; place(); }
        },
      },
        el('span', { class: 'b612-flow-face' },
          makePoster(g, '300px'),
          g.perfect ? el('span', { class: 'b612-foil', 'aria-hidden': 'true' }) : null,
          el('span', { class: 'b612-glare', 'aria-hidden': 'true' })
        ),
        el('span', { class: 'b612-flow-mirror', 'aria-hidden': 'true' }, makePoster(g, '300px'))
      ));
      flow.replaceChildren(...cards);
      place(true);
    }

    let x0 = null;
    flow.addEventListener('pointerdown', (e) => { x0 = e.clientX; dragged = false; });
    window.addEventListener('pointermove', (e) => {
      if (x0 === null) return;
      const d = e.clientX - x0;
      if (Math.abs(d) < 56) return;
      dragged = true;
      x0 = e.clientX;
      step(d < 0 ? 1 : -1);
    }, { passive: true });
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { x0 = null; });
    flow.addEventListener('dragstart', (e) => e.preventDefault());
    flow.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      step(e.key === 'ArrowRight' ? 1 : -1);
      cards[cur].focus({ preventScroll: true });
    });

    const tabs = perfects.length && almost.length
      ? el('div', { class: 'b612-chip-group', role: 'group', 'aria-label': '切换成就殿堂视图' },
          ...[['perfect', `全成就 ${perfects.length}`], ['almost', `临门一脚 ${almost.length}`]].map(([k, label]) => el('button', {
            type: 'button',
            class: `b612-chip${tab === k ? ' is-active' : ''}`,
            'aria-pressed': String(tab === k),
            text: label,
            onclick: (e) => {
              if (tab === k) return;
              tab = k;
              e.currentTarget.parentElement.querySelectorAll('.b612-chip').forEach((b) => {
                const on = b === e.currentTarget;
                b.classList.toggle('is-active', on);
                b.setAttribute('aria-pressed', String(on));
              });
              draw();
            },
          })))
      : null;

    draw();
    return el('section', { id: 'b612-hall', class: 'b612-section b612-hall', 'aria-label': '成就殿堂' },
      secHead(perfects.length ? '100% 成就殿堂' : '成就最多精选', sub, tabs),
      flow,
      el('div', { class: 'b612-flow-foot' },
        el('button', { type: 'button', class: 'b612-round-btn', 'aria-label': '上一款', onclick: () => step(-1) }, svgIcon('<path d="M12.5 4.5 7 10l5.5 5.5"/>')),
        caption,
        el('button', { type: 'button', class: 'b612-round-btn', 'aria-label': '下一款', onclick: () => step(1) }, svgIcon('<path d="M7.5 4.5 13 10l-5.5 5.5"/>'))
      )
    );
  }

  // ---------- 3. 最稀有星光成就 ----------
  function renderRare() {
    const list = data.rareAchievements || [];
    if (!list.length) return null;
    // 前三名做大，其余排成紧凑的三列
    const gem = (a, i) => {
      const game = data.games.find((g) => g.appid === a.appid);
      const top = i < 3;
      return el('button', {
        type: 'button',
        class: `b612-gem b612-tilt tier-${tierOf(a.percent)}${top ? ' is-top' : ''}`,
        style: `--i:${i}`,
        title: a.desc || a.name,
        onclick: () => { if (game) openModal(game, a.id); },
      },
        el('span', { class: 'b612-gem-orb' }, makeAchIcon(a.icon, 'b612-gem-icon')),
        el('span', { class: 'b612-gem-text' },
          el('strong', { class: 'b612-gem-name', text: a.name }),
          el('span', { class: 'b612-gem-game', text: [game ? displayName(game) : a.gameName, top && a.unlockTime ? fmtDate(a.unlockTime) : ''].filter(Boolean).join(' · ') })
        ),
        el('span', { class: 'b612-gem-pct', text: `${a.percent}%` })
      );
    };
    return el('section', { id: 'b612-rare', class: 'b612-section', 'aria-label': '最稀有成就' },
      secHead('最稀有星光成就', '百分比是全球玩家的解锁率，数字越小越难得'),
      el('div', { class: 'b612-gem-podium' }, ...list.slice(0, 3).map(gem)),
      el('div', { class: 'b612-gem-list' }, ...list.slice(3).map((a, i) => gem(a, i + 3))));
  }

  // ---------- 4. 游戏库 ----------
  let gridHost = null;
  let moreHost = null;

  // keep：展开更多时保留已有卡片，只追加新的
  function renderGameCards(keep = 0) {
    if (!gridHost || !moreHost) return;
    moreHost.replaceChildren();
    const filtered = sortGames(filterGames(data.games));
    if (!filtered.length) {
      gridHost.replaceChildren(el('div', { class: 'b612-empty', text: '没有找到符合筛选条件的游戏。' }));
      return;
    }
    const cards = filtered.slice(keep, showCount).map((g, i) => posterCard(g, {
      index: i,
      sizes: '(max-width: 720px) 30vw, 190px',
      badge: g.hours2w > 0 || g.isRecent ? el('span', { class: 'b612-poster-badge', text: '近期在玩' }) : null,
      meta: [
        g.achTotal > 0 ? el('b', { text: `${g.achUnlocked}/${g.achTotal}` }) : el('span', { text: '无成就' }),
        g.hours > 0 ? el('span', { text: fmtHoursShort(g.hours) }) : null,
      ],
    }));
    if (keep) gridHost.append(...cards);
    else gridHost.replaceChildren(...cards);

    if (filtered.length > showCount) {
      moreHost.append(el('button', {
        type: 'button',
        class: 'b612-more-btn',
        text: `展开更多游戏（还有 ${filtered.length - showCount} 款）`,
        onclick: () => { const from = showCount; showCount += PAGE_SIZE; renderGameCards(from); },
      }));
    }
  }

  function renderLibrary() {
    const counts = {
      all: data.games.length,
      perfect: data.games.filter((g) => g.perfect).length,
      ach: data.games.filter((g) => g.achUnlocked > 0).length,
      recent: data.games.filter((g) => g.hours2w > 0 || g.isRecent).length,
    };

    const head = secHead('玩过的游戏', `${counts.all} 款，点开海报看成就图鉴`);

    const filterBtns = [
      ['all', `全部 ${counts.all}`],
      ...(counts.perfect > 0 ? [['perfect', `全成就 ${counts.perfect}`]] : []),
      ...(counts.ach > 0 ? [['ach', `有成就 ${counts.ach}`]] : []),
      ...(counts.recent > 0 ? [['recent', `近期在玩 ${counts.recent}`]] : []),
    ].map(([key, label]) => el('button', {
      type: 'button',
      class: `b612-chip${filter === key ? ' is-active' : ''}`,
      'aria-pressed': String(filter === key),
      text: label,
      onclick: (e) => {
        filter = key;
        showCount = PAGE_SIZE;
        e.currentTarget.parentElement.querySelectorAll('.b612-chip').forEach((b) => {
          const on = b === e.currentTarget;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-pressed', String(on));
        });
        renderGameCards();
      },
    }));

    const sortBtns = [
      ['ach', '成就最多'],
      ['hours', '游玩最久'],
      ['pct', '完成度'],
      ['recent', '最近玩过'],
    ].map(([key, label]) => el('button', {
      type: 'button',
      class: `b612-sort${sortBy === key ? ' is-active' : ''}`,
      'aria-pressed': String(sortBy === key),
      text: label,
      onclick: (e) => {
        sortBy = key;
        e.currentTarget.parentElement.querySelectorAll('.b612-sort').forEach((b) => {
          const on = b === e.currentTarget;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-pressed', String(on));
        });
        renderGameCards();
      },
    }));

    const searchInput = el('input', {
      type: 'search',
      class: 'b612-search',
      placeholder: '搜游戏、标签或成就…',
      'aria-label': '搜索游戏、标签或成就名称',
      oninput: (e) => { query = e.target.value; showCount = PAGE_SIZE; renderGameCards(); },
    });
    searchInputRef = searchInput;

    const toolbar = el('div', { class: 'b612-toolbar' },
      el('div', { class: 'b612-chip-group', role: 'group', 'aria-label': '筛选游戏' }, ...filterBtns),
      el('div', { class: 'b612-controls-right' },
        el('div', { class: 'b612-sort-group', role: 'group', 'aria-label': '排序方式' }, ...sortBtns),
        searchInput
      )
    );

    gridHost = el('div', { class: 'b612-poster-grid' });
    moreHost = el('div', { class: 'b612-more-wrap' });
    renderGameCards();

    return el('section', { id: 'b612-games', class: 'b612-section b612-library', 'aria-label': '玩过的游戏列表' }, head, toolbar, gridHost, moreHost);
  }

  // ---------- 5. 单游戏成就图鉴弹窗 ----------
  // 主数据只含已解锁的成就；未解锁的放在 /b612/locked/<appid>.json，看到「全部 / 未解锁」时才取
  const lockedCount = (g) => Math.max(0, g.achTotal - g.achUnlocked);
  async function loadLocked(game) {
    if (game.locked) return;
    const res = await fetch(`/b612/locked/${game.appid}.json`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = await res.json();
    game.locked = list.sort((a, b) => (b.percent || 0) - (a.percent || 0));
  }

  function renderModalList() {
    if (!modal || !activeGame) return;
    const host = modal.querySelector('.b612-modal-list');
    host.replaceChildren();
    const list = modalFilter === 'locked' ? [] : (activeGame.achievements || []).filter((a) => a.unlocked);

    list.sort((a, b) => {
      if (modalSort === 'time') {
        if ((b.unlockTime || 0) !== (a.unlockTime || 0)) return (b.unlockTime || 0) - (a.unlockTime || 0);
      }
      const pa = a.percent > 0 ? a.percent : 101;
      const pb = b.percent > 0 ? b.percent : 101;
      if (pa !== pb) return pa - pb;
      return (b.unlockTime || 0) - (a.unlockTime || 0);
    });

    const wantLocked = modalFilter !== 'unlocked' && lockedCount(activeGame) > 0;
    if (!list.length && !wantLocked) {
      host.append(el('div', { class: 'b612-empty', text: '这个筛选下没有成就记录。' }));
      return;
    }

    let highlighted = null;
    const makeRow = (a) => {
      const tier = tierOf(a.percent);
      const tLabel = tierLabel(a.percent);
      const isHi = highlightAchId && a.id === highlightAchId;
      const row = el('div', {
        class: `b612-ach-row ${a.unlocked ? 'is-unlocked' : 'is-locked'} tier-${tier}${isHi ? ' is-highlight' : ''}`,
      },
        makeAchIcon(a.icon),
        el('div', { class: 'b612-ach-body' },
          el('p', { class: 'b612-ach-title', text: a.name }),
          a.desc ? el('p', { class: 'b612-ach-desc', text: a.desc }) : null
        ),
        el('div', { class: 'b612-ach-side' },
          a.percent > 0 ? el('span', { class: 'b612-ach-pct', text: `${tLabel ? `${tLabel} · ` : ''}${a.percent}%` }) : null,
          a.percent > 0 ? el('span', { class: 'b612-ach-mini-bar', 'aria-hidden': 'true' }, el('i', { style: `width:${Math.max(2, Math.min(100, a.percent))}%` })) : null,
          el('span', { class: 'b612-ach-time', text: a.unlocked ? (fmtDate(a.unlockTime) || '已解锁') : '未解锁' })
        )
      );
      if (isHi) highlighted = row;
      return row;
    };
    host.append(...list.map(makeRow));
    if (wantLocked) appendLocked(host, activeGame, makeRow);
    if (highlighted) {
      requestAnimationFrame(() => highlighted.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    }
  }

  // 接在列表末尾显示未解锁成就：先放一行提示，取到后原地换成成就；期间切走了筛选或游戏就作废
  function appendLocked(host, game, makeRow) {
    if (game.locked) { host.append(...game.locked.map(makeRow)); return; }
    const holder = el('div', { class: 'b612-empty', role: 'status', text: '正在读取未解锁的成就…' });
    host.append(holder);
    loadLocked(game).then(() => {
      if (holder.isConnected) holder.replaceWith(...game.locked.map(makeRow));
    }).catch(() => {
      if (!holder.isConnected) return;
      holder.replaceChildren('未解锁的成就没能读取到。 ', el('button', {
        type: 'button',
        class: 'b612-chip',
        text: '重试',
        onclick: () => { holder.remove(); appendLocked(host, game, makeRow); },
      }));
    });
  }

  function stepModalGame(delta) {
    if (!modal || !modal.open || !activeGame || !data || !Array.isArray(data.games)) return;
    const achGames = data.games
      .filter((g) => g.achTotal > 0)
      .sort((a, b) => b.achUnlocked - a.achUnlocked || b.achPct - a.achPct || b.hours - a.hours);
    if (achGames.length < 2) return;
    const idx = achGames.findIndex((g) => g.appid === activeGame.appid);
    if (idx < 0) return;
    const next = achGames[(idx + delta + achGames.length) % achGames.length];
    if (next) openModal(next);
  }

  function buildArchiveStrip(game) {
    const timed = (game.achievements || []).filter((a) => a.unlocked && a.unlockTime > 0).sort((a, b) => a.unlockTime - b.unlockTime);
    if (!timed.length) return null;
    const first = timed[0];
    const last = timed[timed.length - 1];
    const spanDays = Math.max(0, Math.round((last.unlockTime - first.unlockTime) / 86400));
    const spanText = spanDays === 0
      ? '同一天内点亮'
      : (game.perfect ? `全成就历时 ${spanDays} 天` : `跨度 ${spanDays} 天`);

    const withPct = timed.filter((a) => a.percent > 0).sort((a, b) => a.percent - b.percent);
    const rarest = withPct[0] || null;

    const W = 520, H = 26, pad = 10;
    const svg = makeSvgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'b612-modal-spark', role: 'img', 'aria-label': '单作解锁时间轴' });
    svg.append(makeSvgEl('line', {
      x1: pad, y1: H / 2, x2: W - pad, y2: H / 2,
      stroke: 'rgb(255 232 180 / 0.18)', 'stroke-width': '1.5',
    }));
    const range = Math.max(1, last.unlockTime - first.unlockTime);
    timed.forEach((a) => {
      const ratio = timed.length === 1 ? 0.5 : (a.unlockTime - first.unlockTime) / range;
      const cx = pad + ratio * (W - pad * 2);
      const tier = tierOf(a.percent);
      const fill = tier === 'legend' ? '#ffe8a2' : (tier === 'epic' ? '#c4a4ff' : (tier === 'rare' ? '#88d4ff' : '#9cc4ff'));
      const dot = makeSvgEl('circle', {
        cx: cx.toFixed(1), cy: H / 2, r: tier === 'legend' ? '4.2' : '2.8',
        fill, opacity: tier === 'legend' ? '1' : '0.82',
      });
      const tt = makeSvgEl('title');
      tt.textContent = `${fmtDate(a.unlockTime)} · ${a.name}${a.percent > 0 ? ` (${a.percent}%)` : ''}`;
      dot.append(tt);
      svg.append(dot);
    });

    return el('div', { class: 'b612-modal-archive' },
      el('div', { class: 'b612-archive-row' },
        el('span', { text: `首颗星 ${fmtDate(first.unlockTime)} → 最近 ${fmtDate(last.unlockTime)} · ${spanText}` }),
        rarest
          ? el('button', {
              type: 'button',
              class: 'b612-archive-rare',
              text: `最稀有：「${rarest.name}」${rarest.percent}%`,
              onclick: () => {
                highlightAchId = rarest.id;
                modalFilter = 'all';
                modal.querySelectorAll('.b612-modal-bar .b612-chip').forEach((b, i) => b.classList.toggle('is-active', i === 0));
                renderModalList();
              },
            })
          : null
      ),
      svg
    );
  }

  function openModal(game, achId = '') {
    if (!modal || typeof modal.showModal !== 'function') return;
    activeGame = game;
    highlightAchId = achId || '';
    modalFilter = achId ? 'all' : (game.achUnlocked > 0 ? 'unlocked' : 'all');
    modalSort = 'rarity';

    const prevBtn = el('button', {
      type: 'button',
      class: 'b612-modal-close',
      'aria-label': '上一款游戏（左方向键）',
      title: '上一款游戏 (←)',
      onclick: () => stepModalGame(-1),
    }, svgIcon('<path d="M12.5 4.5 7 10l5.5 5.5"/>'));

    const nextBtn = el('button', {
      type: 'button',
      class: 'b612-modal-close',
      'aria-label': '下一款游戏（右方向键）',
      title: '下一款游戏 (→)',
      onclick: () => stepModalGame(1),
    }, svgIcon('<path d="M7.5 4.5 13 10l-5.5 5.5"/>'));

    const closeBtn = el('button', {
      type: 'button',
      class: 'b612-modal-close',
      'aria-label': '关闭成就图鉴',
      onclick: () => modal.close(),
    }, svgIcon('<path d="M5 5l10 10M15 5L5 15"/>'));

    const filterButtons = [
      ['all', `全部 ${game.achTotal}`],
      ['unlocked', `已解锁 ${game.achUnlocked}`],
      ['locked', `未解锁 ${Math.max(0, game.achTotal - game.achUnlocked)}`],
    ].map(([k, label]) => el('button', {
      type: 'button',
      class: `b612-chip${modalFilter === k ? ' is-active' : ''}`,
      text: label,
      onclick: (e) => {
        modalFilter = k;
        highlightAchId = '';
        e.currentTarget.parentElement.querySelectorAll('.b612-chip').forEach((b) => b.classList.toggle('is-active', b === e.currentTarget));
        renderModalList();
      },
    }));

    const sortButtons = [
      ['rarity', '按稀有度'],
      ['time', '按解锁时间'],
    ].map(([k, label]) => el('button', {
      type: 'button',
      class: `b612-sort${modalSort === k ? ' is-active' : ''}`,
      text: label,
      onclick: (e) => {
        modalSort = k;
        e.currentTarget.parentElement.querySelectorAll('.b612-sort').forEach((b) => b.classList.toggle('is-active', b === e.currentTarget));
        renderModalList();
      },
    }));

    const hero = el('div', { class: 'b612-modal-hero' },
      makeBackdrop(game, 'b612-modal-bg'),
      el('div', { class: 'b612-modal-hero-inner' },
        el('div', { class: 'b612-modal-top' },
          el('h2', { class: 'b612-modal-title', id: 'b612-modal-title', text: displayName(game) }),
          el('div', { class: 'b612-modal-nav' }, prevBtn, nextBtn, closeBtn)
        ),
        el('div', { class: 'b612-modal-meta' },
          el('span', { text: `${game.achUnlocked} / ${game.achTotal} 成就（${game.achPct}%）` }),
          game.hours > 0 ? el('span', { text: `· ${fmtHours(game.hours)}` }) : null,
          el('a', { class: 'b612-modal-store', href: game.storeUrl, target: '_blank', rel: 'noopener', text: 'Steam 商店 ↗' })
        ),
        el('div', { class: `b612-progress${game.perfect ? ' is-perfect' : ''}` },
          el('i', { style: `width:${Math.min(100, game.achPct)}%` })
        ),
        buildArchiveStrip(game),
        el('div', { class: 'b612-modal-bar' },
          el('div', { class: 'b612-chip-group' }, ...filterButtons),
          el('div', { class: 'b612-sort-group' }, ...sortButtons)
        )
      )
    );

    const listHost = el('div', { class: 'b612-modal-list' });
    modal.replaceChildren(hero, listHost);
    renderModalList();
    if (!modal.open) modal.showModal();
  }

  if (modal) {
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.close(); });
    document.addEventListener('keydown', (e) => {
      if (!modal.open || e.isComposing) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); stepModalGame(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); stepModalGame(1); }
    });
  }

  // ---------- 旗舰交互增强：微光边框 / 数字滚动 / 滚动入场 / 顶栏定位 ----------
  function animateCounters(scope) {
    const els = [...scope.querySelectorAll('.b612-stat-val[data-count-to]')];
    if (!els.length) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const run = () => {
      const start = performance.now();
      const dur = 950;
      const step = (now) => {
        const p = Math.min(1, (now - start) / dur);
        const ease = 1 - Math.pow(1 - p, 3);
        for (const node of els) {
          const target = Number(node.dataset.countTo) || 0;
          const dec = Number(node.dataset.decimals) || 0;
          const suffix = node.dataset.suffix || '';
          const val = target * ease;
          node.textContent = `${dec > 0 ? val.toFixed(dec) : Math.round(val)}${suffix}`;
        }
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) { io.disconnect(); run(); }
      }, { threshold: 0.25 });
      io.observe(scope);
    } else run();
  }

  function initSpotlightCards(root) {
    if (window.matchMedia('(pointer: coarse)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    root.addEventListener('pointermove', (e) => {
      const card = e.target.closest('.b612-spot-card');
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--sx', `${(e.clientX - r.left).toFixed(1)}px`);
      card.style.setProperty('--sy', `${(e.clientY - r.top).toFixed(1)}px`);
    }, { passive: true });
  }

  // 卡片跟着鼠标倾斜，反光和全息膜随角度移动
  function initTilt(root) {
    if (window.matchMedia('(pointer: coarse)').matches || calm.matches) return;
    let last = null;
    const reset = () => {
      if (last) for (const v of ['--rx', '--ry', '--gx', '--gy']) last.style.removeProperty(v);
      last = null;
    };
    root.addEventListener('pointermove', (e) => {
      const card = e.target.closest('.b612-tilt');
      if (card !== last) reset();
      if (!card) return;
      last = card;
      const r = card.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      card.style.setProperty('--ry', `${((x - 0.5) * 20).toFixed(1)}deg`);
      card.style.setProperty('--rx', `${((0.5 - y) * 16).toFixed(1)}deg`);
      card.style.setProperty('--gx', `${(x * 100).toFixed(1)}%`);
      card.style.setProperty('--gy', `${(y * 100).toFixed(1)}%`);
    }, { passive: true });
    root.addEventListener('pointerleave', reset);
  }

  function initRevealObserver(root) {
    const sections = [...root.children].slice(1);
    if (!sections.length || calm.matches || !('IntersectionObserver' in window)) return;
    sections.forEach((sec) => sec.classList.add('b612-reveal'));
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const sec = e.target;
        io.unobserve(sec);
        sec.classList.add('is-visible', 'is-entering');
        setTimeout(() => sec.classList.remove('is-entering'), 2600);
      }
    }, { rootMargin: '0px 0px -12% 0px' });
    sections.forEach((sec) => io.observe(sec));
  }

  // 特效等页面加载完、浏览器空闲时再启动，不和首屏抢时间
  function startEffects() {
    const idle = window.requestIdleCallback ? (fn) => requestIdleCallback(fn, { timeout: 1200 }) : (fn) => setTimeout(fn, 60);
    const jobs = [() => Space && Space.nebula(document.querySelector('.b612-main')), ...mounts];
    const next = () => { const job = jobs.shift(); if (job) { job(); idle(next); } };
    if (document.readyState === 'complete') idle(next);
    else window.addEventListener('load', () => idle(next), { once: true });
  }

  function initSectionSpy() {
    if (!('IntersectionObserver' in window)) return;
    const links = [...document.querySelectorAll('.float-bar-nav a[href^="#"]')];
    if (!links.length) return;
    const targets = links
      .map((a) => ({ a, el: document.querySelector(a.getAttribute('href')) }))
      .filter((x) => x.el);
    if (!targets.length) return;
    const visible = new Set();
    const pick = () => {
      let cur = targets.find((t) => visible.has(t.el));
      if (!cur) cur = targets.slice().reverse().find((t) => t.el.getBoundingClientRect().top < window.innerHeight * 0.35) || targets[0];
      targets.forEach((t) => t.a.classList.toggle('is-active', t === cur));
    };
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) visible.add(e.target);
        else visible.delete(e.target);
      }
      pick();
    }, { rootMargin: '-18% 0px -56% 0px' });
    targets.forEach((t) => io.observe(t.el));
    pick();
  }

  // ---------- 初始化 ----------
  function renderState(title, desc) {
    vault.replaceChildren(
      el('div', { class: 'b612-state' },
        el('h2', { class: 'b612-state-title', text: title }),
        el('p', { class: 'b612-state-desc', text: desc })
      )
    );
  }

  async function init() {
    vault.replaceChildren(
      el('div', { class: 'b612-state is-loading' },
        el('span', { class: 'b612-pulse', 'aria-hidden': 'true' }),
        el('p', { class: 'b612-state-desc', text: '正在从星海打捞游戏与成就记录…' })
      )
    );
    try {
      const res = await fetch('/b612/steam-data.json') /* 页面开头已经预加载 */;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = await res.json();
    } catch {
      renderState('星图暂时没有连通', '没能读取到 Steam 游戏记录，稍后刷新再试试吧。');
      return;
    }

    if (!data || !Array.isArray(data.games) || !data.games.length) {
      renderState(
        '这里还很安静',
        (data && data.message) || '还没有同步到 Steam 游戏记录，同步完成后这里就会亮起一颗颗小行星。'
      );
      return;
    }

    const ps = computePersonalStats(data.games);
    const overviewEl = renderOverview();
    const parts = [overviewEl, renderDna(ps), renderFavorites(), renderGalaxy(ps), renderInsights(ps), renderRecent(), renderHall(), renderRare(), renderLibrary()].filter(Boolean);
    vault.replaceChildren(...parts);
    animateCounters(overviewEl);
    initSpotlightCards(vault);
    initTilt(vault);
    initRevealObserver(vault);
    startEffects();
    requestAnimationFrame(() => initSectionSpy());
  }

  init();
})();
