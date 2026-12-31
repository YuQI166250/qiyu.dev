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
  const fmtDate = (ts) => {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    if (Number.isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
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

  // ---------- 1. 总览 ----------
  function renderOverview() {
    const s = data.summary || {};
    const p = data.profile || {};
    const profileRow = el('div', { class: 'b612-profile-row' },
      el('div', { class: 'b612-profile' },
        p.avatar ? el('img', { class: 'b612-avatar', src: p.avatar, alt: `${p.name || 'QIYU'} 的 Steam 头像`, loading: 'lazy' }) : null,
        el('div', { class: 'b612-profile-meta' },
          el('p', { class: 'b612-profile-name' },
            el('span', { text: p.name || 'QIYU' }),
            el('a', {
              class: 'b612-steam-pill',
              href: p.profileUrl || 'https://steamcommunity.com/profiles/76561199012940151/',
              target: '_blank',
              rel: 'noopener',
              text: 'Steam 主页 ↗',
            })
          ),
          el('p', { class: 'b612-profile-sub' },
            el('span', { text: '每一款认真玩过的游戏，都是星海里点亮的一颗小行星。' })
          )
        )
      ),
      el('div', { class: 'b612-overview-actions' },
        data.updatedAt ? el('span', { class: 'b612-updated', text: `星图同步于 ${fmtUpdated(data.updatedAt)}` }) : null
      )
    );

    const achSub = s.totalPossibleAchievements > 0
      ? `已收录 ${s.totalPossibleAchievements} 个成就`
      : '暂无成就数据';
    const gamesSub = s.totalGames > s.playedGames
      ? `Steam 库共 ${s.totalGames} 款`
      : `已记录 ${s.playedGames || 0} 款`;
    const hoursSub = s.recentHours > 0
      ? `近两周 ${fmtHoursShort(s.recentHours)}`
      : '按公开游戏统计';

    const stats = el('div', { class: 'b612-stats' },
      el('div', { class: 'b612-stat is-gold' },
        el('div', { class: 'b612-stat-label', text: '✦ 已解锁成就' }),
        el('div', { class: 'b612-stat-val', text: String(s.totalAchievements || 0) }),
        el('div', { class: 'b612-stat-sub', text: achSub })
      ),
      el('div', { class: 'b612-stat' },
        el('div', { class: 'b612-stat-label', text: '♛ 100% 全成就' }),
        el('div', { class: 'b612-stat-val', text: String(s.perfectGamesCount || 0) }),
        el('div', { class: 'b612-stat-sub', text: `${s.gamesWithAchievements || 0} 款含成就记录` })
      ),
      el('div', { class: 'b612-stat' },
        el('div', { class: 'b612-stat-label', text: '◉ 已同步游戏' }),
        el('div', { class: 'b612-stat-val', text: String(s.playedGames || 0) }),
        el('div', { class: 'b612-stat-sub', text: gamesSub })
      ),
      el('div', { class: 'b612-stat' },
        el('div', { class: 'b612-stat-label', text: '◷ 累计游玩时长' }),
        el('div', { class: 'b612-stat-val', text: fmtHoursShort(s.totalHours) }),
        el('div', { class: 'b612-stat-sub', text: hoursSub })
      )
    );

    return el('section', { id: 'b612-overview', class: 'b612-overview', 'aria-label': 'Steam 星海总览' }, profileRow, stats);
  }

  // ---------- 1.1 个人星格档案（从全部已解锁成就与时长实时计算） ----------
  function computePersonalStats(games) {
    const hours24 = Array(24).fill(0);
    const weekdays = Array(7).fill(0); // 0=周一 .. 6=周日
    const dayMap = new Map();
    let firstAch = null;
    let totalUnlockedWithTime = 0;

    for (const g of games) {
      const gn = displayName(g);
      for (const a of g.achievements || []) {
        if (!a.unlocked || !a.unlockTime) continue;
        const dt = new Date(a.unlockTime * 1000);
        if (Number.isNaN(dt.getTime())) continue;
        totalUnlockedWithTime++;
        hours24[dt.getHours()]++;
        weekdays[(dt.getDay() + 6) % 7]++;

        const y = dt.getFullYear();
        const m = String(dt.getMonth() + 1).padStart(2, '0');
        const day = String(dt.getDate()).padStart(2, '0');
        const key = `${y}-${m}-${day}`;
        let rec = dayMap.get(key);
        if (!rec) { rec = { date: key, count: 0, gameCounts: new Map() }; dayMap.set(key, rec); }
        rec.count++;
        rec.gameCounts.set(g.appid, (rec.gameCounts.get(g.appid) || 0) + 1);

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
        el('span', { class: 'b612-dna-k', text: '⚔ 硬核 × 治愈反差' }),
        el('strong', { class: 'b612-dna-v', text: `${ps.soulHours}h vs ${ps.cozyHours}h` }),
        el('span', { class: 'b612-dna-s', text: '类魂硬核 vs 种田治愈' })
      ),
      el('div', { class: 'b612-dna-item is-focus' },
        el('span', { class: 'b612-dna-k', text: '✦ 深情专一指数' }),
        el('strong', { class: 'b612-dna-v', text: `${ps.top3Share}%` }),
        el('span', { class: 'b612-dna-s', text: `Top 3：${ps.top3.map((g) => displayName(g).split(/[：—]/)[0]).join(' · ')}` })
      ),
      ps.firstAch
        ? el('button', {
            type: 'button',
            class: 'b612-dna-item is-clickable is-origin',
            onclick: () => openGameById(ps.firstAch.appid),
          },
            el('span', { class: 'b612-dna-k', text: '✧ 第一颗点亮的星' }),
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
            el('span', { class: 'b612-dna-k', text: '★ 单日最高光' }),
            el('strong', { class: 'b612-dna-v', text: `${ps.peakDay.count} 个成就` }),
            el('span', { class: 'b612-dna-s', text: `${ps.peakDay.date} · 主力 ${ps.peakDay.topGameName}` })
          )
        : null,
    ].filter(Boolean);

    const card = el('section', { id: 'b612-dna', class: 'b612-dna-card', 'aria-label': '专属星格档案' },
      el('div', { class: 'b612-dna-inner' },
        el('div', { class: 'b612-dna-head' },
          el('div', null,
            el('div', { class: 'b612-dna-eyebrow' },
              el('span', { class: 'b612-dna-chip', text: '✦ B-612 专属星格档案' }),
              el('span', { class: 'b612-dna-clock-chip', text: `常出没 · ${String(ps.peakHour).padStart(2, '0')}:00（${clockTag}）` })
            ),
            el('h2', { class: 'b612-dna-title', text: personaTitle(ps) }),
            el('p', {
              class: 'b612-dna-sub',
              text: data.favoritesNote || '每一款认真玩过的游戏，都在这片星空里留下了独一无二的轨迹。',
            })
          )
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

  // ---------- 1.2 本命星辰（最喜欢 / 曾经最喜欢） ----------
  function renderFavorites() {
    const favs = Array.isArray(data.favorites) ? data.favorites : [];
    const items = favs.map((f) => ({ meta: f, game: data.games.find((g) => g.appid === f.appid) })).filter((x) => x.game);
    if (!items.length) return null;

    const head = el('div', { class: 'b612-sec-head' },
      el('h2', { class: 'b612-sec-title' },
        svgIcon('<path d="M10 2.4l2.2 4.9 5.3.5-4 3.5 1.2 5.2L10 13.7l-4.7 2.8 1.2-5.2-4-3.5 5.3-.5Z"/>'),
        el('span', { text: '本命星辰' })
      ),
      data.favoritesNote ? el('p', { class: 'b612-sec-sub', text: data.favoritesNote }) : null
    );

    const grid = el('div', { class: 'b612-fav-grid' },
      ...items.map(({ meta, game: g }) => {
        const hasAch = g.achTotal > 0;
        const name = displayName(g);
        const tagNodes = (g.tags || []).slice(0, 4).map((t) => el('span', { class: 'b612-mini-tag', text: t }));
        return el('button', {
          type: 'button',
          class: 'b612-fav-card',
          onclick: () => { if (hasAch) openModal(g); },
        },
          el('img', { class: 'b612-fav-bg', src: g.headerImg, alt: '', loading: 'lazy', decoding: 'async' }),
          el('div', { class: 'b612-fav-inner' },
            el('div', { class: 'b612-fav-top' },
              el('span', { class: 'b612-fav-badge', text: `✦ ${meta.badge || '最喜欢'}` }),
              g.hours > 0 ? el('span', { class: 'b612-fav-hours', text: fmtHours(g.hours) }) : null
            ),
            el('h3', { class: 'b612-fav-title', text: name }),
            meta.quote ? el('p', { class: 'b612-fav-quote', text: meta.quote }) : null,
            hasAch ? el('div', { class: 'b612-fav-progress-row' },
              el('div', { class: `b612-progress${g.perfect ? ' is-perfect' : ''}` },
                el('i', { style: `width:${Math.min(100, g.achPct)}%` })
              ),
              el('span', { class: 'b612-fav-ach', text: `${g.achUnlocked}/${g.achTotal} · ${g.achPct}%` })
            ) : null,
            tagNodes.length ? el('div', { class: 'b612-card-tags' }, ...tagNodes) : null
          )
        );
      })
    );

    return el('section', { id: 'b612-favorites', class: 'b612-section', 'aria-label': '本命星辰' }, head, grid);
  }

  // ---------- 1.3 我的游戏星系（交互式 Canvas 星座图） ----------
  const CLUSTERS = [
    { key: 'openworld', label: '开放世界 · RPG', short: '开放世界', color: '#f4ca6c', rgb: '244,202,108', cx: 0.27, cy: 0.34, re: /开放世界|角色扮演|奇幻|黑暗奇幻|神话|中世纪|史诗|魔幻/i },
    { key: 'action', label: '动作 · 魂系', short: '动作魂系', color: '#ff8a6b', rgb: '255,138,107', cx: 0.72, cy: 0.30, re: /类魂|动作|低容错|困难|砍杀|战斗|格斗|射击/i },
    { key: 'sim', label: '模拟 · 种田经营', short: '模拟经营', color: '#6ee6c2', rgb: '110,230,194', cx: 0.23, cy: 0.74, re: /农场|生活模拟|模拟|管理|建造|放松|休闲|养成|温馨|烹饪/i },
    { key: 'story', label: '剧情 · 解谜叙事', short: '剧情解谜', color: '#c5a2ff', rgb: '197,162,255', cx: 0.51, cy: 0.58, re: /剧情|解谜|指向点击|视觉小说|选择取向|多结局|氛围|悬疑|恐怖|侦探|叙事/i },
    { key: 'rogue', label: '肉鸽 · 独立冒险', short: '肉鸽独立', color: '#78ccff', rgb: '120,204,255', cx: 0.78, cy: 0.71, re: /Rogue|肉鸽|独立|银河恶魔城|像素|平台|冒险|地下城/i },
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

  function renderGalaxy() {
    const favIds = new Set((data.favorites || []).map((f) => f.appid));
    const pool = data.games
      .slice()
      .sort((a, b) => (b.hours || 0) - (a.hours || 0) || (b.achUnlocked || 0) - (a.achUnlocked || 0))
      .slice(0, 56);
    if (pool.length < 6) return null;

    const head = el('div', { class: 'b612-sec-head' },
      el('h2', { class: 'b612-sec-title' },
        svgIcon('<circle cx="10" cy="10" r="2"/><circle cx="4.5" cy="6.2" r="1.3"/><circle cx="15.4" cy="6.8" r="1.4"/><circle cx="14" cy="15" r="1.2"/><circle cx="5.4" cy="14.6" r="1.1"/><path d="M5.7 7l3 2.1M11.7 9.3l2.6-1.9M11.1 11.6l2.1 2.4M8.5 11.3l-2.3 2.4"/>'),
        el('span', { text: '我的游戏星系' })
      ),
      el('p', { class: 'b612-sec-sub', text: '越常玩的游戏星辰越亮；光环代表 100% 全成就，点击任意星辰打开图鉴' })
    );

    let activeCluster = 'all';
    const stage = el('div', { class: 'b612-galaxy-stage' });
    const canvas = document.createElement('canvas');
    canvas.className = 'b612-galaxy-canvas';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '交互式 Steam 游戏星座图');
    const tip = el('div', { class: 'b612-galaxy-tip', hidden: true });
    stage.append(canvas, tip);

    const filterBtns = [
      ['all', '全部星系'],
      ...CLUSTERS.map((c) => [c.key, c.short]),
      ['perfect', '♛ 全成就'],
    ].map(([k, label]) => el('button', {
      type: 'button',
      class: `b612-chip${activeCluster === k ? ' is-active' : ''}`,
      'aria-pressed': String(activeCluster === k),
      text: label,
      onclick: (e) => {
        activeCluster = k;
        e.currentTarget.parentElement.querySelectorAll('.b612-chip').forEach((b) => {
          const on = b === e.currentTarget;
          b.classList.toggle('is-active', on);
          b.setAttribute('aria-pressed', String(on));
        });
        hovered = null;
        tip.hidden = true;
        drawOnce();
      },
    }));

    const legend = el('div', { class: 'b612-galaxy-legend' },
      ...CLUSTERS.map((c) => el('span', { class: 'b612-legend-item' },
        el('i', { style: `background:${c.color};box-shadow:0 0 8px ${c.color}` }),
        el('span', { text: c.label })
      )),
      el('span', { class: 'b612-legend-item' },
        el('span', { class: 'b612-legend-ring', 'aria-hidden': 'true' }),
        el('span', { text: '100% 全成就星环' })
      )
    );

    const panel = el('div', { class: 'b612-panel b612-galaxy-panel' },
      el('div', { class: 'b612-galaxy-bar' },
        el('div', { class: 'b612-chip-group', role: 'group', 'aria-label': '筛选星系' }, ...filterBtns)
      ),
      stage,
      legend
    );

    // 确定性布置节点（按时长排，主星靠星云中心）
    const grouped = new Map(CLUSTERS.map((c) => [c.key, []]));
    for (const g of pool) {
      const c = classifyCluster(g);
      grouped.get(c.key).push(g);
    }
    const nodes = [];
    const maxH = Math.max(1, pool[0].hours || 1);
    for (const c of CLUSTERS) {
      const list = grouped.get(c.key) || [];
      list.forEach((g, idx) => {
        const angle = idx * 2.39996 + hashNum(g.appid) * 0.9;
        const spread = idx === 0 ? 0.015 : 0.042 + Math.sqrt(idx) * 0.036;
        const rx = Math.max(0.06, Math.min(0.94, c.cx + Math.cos(angle) * spread * 1.18));
        const ry = Math.max(0.11, Math.min(0.89, c.cy + Math.sin(angle) * spread * 0.92));
        const rBase = 3.2 + Math.sqrt((g.hours || 0) / maxH) * 9.8;
        nodes.push({
          g,
          cluster: c,
          nx: rx,
          ny: ry,
          r: rBase,
          phase: hashNum(g.appid + 17) * Math.PI * 2,
          speed: 0.7 + hashNum(g.appid + 41) * 1.1,
          isFav: favIds.has(g.appid),
          x: 0,
          y: 0,
        });
      });
    }
    // 同星系按主星串成星座连线（前 7 颗）
    const edges = [];
    for (const c of CLUSTERS) {
      const cn = nodes.filter((n) => n.cluster.key === c.key).slice(0, 8);
      for (let i = 1; i < cn.length; i++) {
        let nearest = cn[0];
        let bestD = Infinity;
        for (let j = 0; j < i; j++) {
          const d = Math.hypot(cn[i].nx - cn[j].nx, cn[i].ny - cn[j].ny);
          if (d < bestD) { bestD = d; nearest = cn[j]; }
        }
        edges.push([nearest, cn[i], c]);
      }
    }
    // 背景微星
    const bgStars = Array.from({ length: 120 }, (_, i) => ({
      x: hashNum(i * 3.1 + 1),
      y: hashNum(i * 5.7 + 2),
      r: 0.6 + hashNum(i * 7.3) * 1.4,
      p: hashNum(i * 11.1) * Math.PI * 2,
      s: 0.5 + hashNum(i * 2.9) * 1.5,
    }));

    const ctx = canvas.getContext('2d');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let w = 0, h = 0, dpr = 1, raf = 0, visible = false, hovered = null;

    function resize() {
      const rect = stage.getBoundingClientRect();
      w = Math.max(260, rect.width);
      h = Math.max(260, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      drawFrame(performance.now() / 1000);
    }

    const matchesFilter = (n) => {
      if (activeCluster === 'all') return true;
      if (activeCluster === 'perfect') return n.g.perfect;
      return n.cluster.key === activeCluster;
    };

    function drawFrame(t) {
      if (!ctx || !w || !h) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // 深空微光背景星云
      for (const c of CLUSTERS) {
        const active = activeCluster === 'all' || activeCluster === c.key;
        const gx = c.cx * w, gy = c.cy * h, gr = Math.min(w, h) * 0.34;
        const grad = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
        grad.addColorStop(0, `rgba(${c.rgb}, ${active ? 0.16 : 0.03})`);
        grad.addColorStop(0.55, `rgba(${c.rgb}, ${active ? 0.05 : 0.01})`);
        grad.addColorStop(1, `rgba(${c.rgb}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(gx, gy, gr, 0, Math.PI * 2);
        ctx.fill();
      }

      // 背景微星
      for (const s of bgStars) {
        const a = 0.18 + 0.34 * (0.5 + 0.5 * Math.sin(t * s.s + s.p));
        ctx.fillStyle = `rgba(224,234,255,${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // 更新呼吸坐标
      const drift = reduceMotion.matches ? 0 : 1;
      for (const n of nodes) {
        n.x = n.nx * w + Math.sin(t * 0.45 * n.speed + n.phase) * 2.4 * drift;
        n.y = n.ny * h + Math.cos(t * 0.38 * n.speed + n.phase) * 2.0 * drift;
      }

      // 星座连线
      for (const [a, b, c] of edges) {
        const on = matchesFilter(a) && matchesFilter(b);
        const hi = hovered && (hovered === a || hovered === b || hovered.cluster.key === c.key);
        ctx.strokeStyle = `rgba(${c.rgb}, ${hi ? 0.48 : (on ? 0.19 : 0.04)})`;
        ctx.lineWidth = hi ? 1.4 : 0.9;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // 星云区域名水印
      ctx.font = '600 11px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      for (const c of CLUSTERS) {
        const on = activeCluster === 'all' || activeCluster === c.key;
        if (!on) continue;
        ctx.fillStyle = `rgba(${c.rgb}, 0.5)`;
        ctx.fillText(c.short, c.cx * w, Math.max(18, c.cy * h - Math.min(w, h) * 0.21));
      }

      // 星辰本体
      const placedLabels = [];
      const sortedForDraw = nodes.slice().sort((a, b) => a.r - b.r);
      for (const n of sortedForDraw) {
        const on = matchesFilter(n);
        const isHov = hovered === n;
        const dim = hovered ? (isHov ? 1 : (hovered.cluster.key === n.cluster.key ? 0.85 : 0.25)) : (on ? 1 : 0.12);
        const pulse = 0.88 + 0.12 * Math.sin(t * n.speed + n.phase);
        const r = n.r * (isHov ? 1.32 : 1) * pulse;

        // 外晕
        const glowR = r * (n.isFav ? 4.4 : 3.2);
        const gg = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, glowR);
        gg.addColorStop(0, `rgba(${n.cluster.rgb}, ${(0.72 * dim).toFixed(3)})`);
        gg.addColorStop(0.35, `rgba(${n.cluster.rgb}, ${(0.22 * dim).toFixed(3)})`);
        gg.addColorStop(1, `rgba(${n.cluster.rgb}, 0)`);
        ctx.fillStyle = gg;
        ctx.beginPath();
        ctx.arc(n.x, n.y, glowR, 0, Math.PI * 2);
        ctx.fill();

        // 100% 全成就行星环
        if (n.g.perfect) {
          ctx.save();
          ctx.translate(n.x, n.y);
          ctx.rotate(-0.35);
          ctx.strokeStyle = `rgba(255,232,162,${(0.75 * dim).toFixed(3)})`;
          ctx.lineWidth = isHov ? 1.9 : 1.3;
          ctx.beginPath();
          ctx.ellipse(0, 0, r * 1.95, r * 0.62, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // 本命星辰十字星芒
        if (n.isFav) {
          ctx.save();
          ctx.translate(n.x, n.y);
          ctx.strokeStyle = `rgba(255,244,204,${(0.82 * dim).toFixed(3)})`;
          ctx.lineWidth = 1.4;
          const fl = r * 2.5;
          ctx.beginPath();
          ctx.moveTo(-fl, 0); ctx.lineTo(fl, 0);
          ctx.moveTo(0, -fl); ctx.lineTo(0, fl);
          ctx.stroke();
          ctx.restore();
        }

        // 星核
        ctx.fillStyle = `rgba(255,248,228,${(0.95 * dim).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, Math.max(1.8, r * 0.68), 0, Math.PI * 2);
        ctx.fill();
      }

      // 重点星辰标签（自动避让，避免拥挤）
      const labelCandidates = nodes
        .filter((n) => matchesFilter(n) && (n.isFav || n.g.perfect || n.g.hours >= 55 || hovered === n))
        .sort((a, b) => (b === hovered ? 1 : 0) - (a === hovered ? 1 : 0) || (b.isFav ? 1 : 0) - (a.isFav ? 1 : 0) || (b.g.hours || 0) - (a.g.hours || 0))
        .slice(0, w < 520 ? 7 : 13);

      ctx.font = '500 11.5px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      for (const n of labelCandidates) {
        const baseName = displayName(n.g).split(/[：—]/)[0].trim();
        const isAscii = /^[\x00-\x7f]+$/.test(baseName);
        const cap = isAscii ? 18 : 10;
        const text = baseName.length > cap ? `${baseName.slice(0, cap - 1).trim()}…` : baseName;
        const tw = ctx.measureText(text).width + 10;
        const lx = Math.max(tw / 2 + 8, Math.min(w - tw / 2 - 8, n.x));
        const ly = n.y + n.r + 16;
        if (ly > h - 8) continue;
        const box = { l: lx - tw / 2, r: lx + tw / 2, t: ly - 12, b: ly + 4 };
        if (n !== hovered && placedLabels.some((p) => box.l < p.r && box.r > p.l && box.t < p.b && box.b > p.t)) continue;
        placedLabels.push(box);
        ctx.fillStyle = n === hovered ? '#fff6d8' : 'rgba(232,240,255,0.82)';
        ctx.fillText(text, lx, ly);
      }
    }

    function drawOnce() { drawFrame(performance.now() / 1000); }

    function updateTooltip(node) {
      if (!node) { tip.hidden = true; return; }
      const g = node.g;
      const tags = (g.tags || []).slice(0, 3).map((t) => el('span', { class: 'b612-mini-tag', text: t }));
      tip.replaceChildren(
        el('div', { class: 'b612-tip-media' }, makeCoverImg(g, displayName(g))),
        el('div', { class: 'b612-tip-body' },
          el('div', { class: 'b612-tip-head' },
            el('strong', { text: displayName(g) }),
            g.perfect ? el('span', { class: 'b612-tip-gold', text: '♛ 100%' }) : null
          ),
          el('p', {
            class: 'b612-tip-meta',
            text: `${fmtHoursShort(g.hours)} · ${g.achTotal > 0 ? `成就 ${g.achUnlocked}/${g.achTotal} (${g.achPct}%)` : '无成就统计'}`,
          }),
          tags.length ? el('div', { class: 'b612-card-tags' }, ...tags) : null,
          el('span', { class: 'b612-tip-hint', text: g.achTotal > 0 ? '点击查看成就图鉴 →' : '点击打开 Steam 商店 →' })
        )
      );
      tip.hidden = false;
      const left = node.x > w * 0.58 ? Math.max(12, node.x - 246) : Math.min(w - 242, node.x + 18);
      const top = Math.max(12, Math.min(h - 190, node.y - 44));
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
    }

    function hitNode(ev) {
      const rect = canvas.getBoundingClientRect();
      const mx = ev.clientX - rect.left;
      const my = ev.clientY - rect.top;
      let best = null, bestD = 26;
      for (const n of nodes) {
        if (!matchesFilter(n)) continue;
        const d = Math.hypot(mx - n.x, my - n.y);
        if (d < Math.max(15, n.r + 10) && d < bestD) { bestD = d; best = n; }
      }
      return best;
    }

    canvas.addEventListener('pointermove', (ev) => {
      const hit = hitNode(ev);
      if (hit !== hovered) {
        hovered = hit;
        canvas.style.cursor = hit ? 'pointer' : 'grab';
        updateTooltip(hit);
        if (reduceMotion.matches) drawOnce();
      }
    });
    canvas.addEventListener('pointerleave', () => {
      hovered = null;
      canvas.style.cursor = 'default';
      tip.hidden = true;
      if (reduceMotion.matches) drawOnce();
    });
    canvas.addEventListener('click', (ev) => {
      const hit = hitNode(ev);
      if (!hit) return;
      if (hit.g.achTotal > 0) openModal(hit.g);
      else window.open(hit.g.storeUrl, '_blank', 'noopener');
    });

    function tick(now) {
      if (!visible || document.hidden || reduceMotion.matches) { raf = 0; return; }
      drawFrame(now / 1000);
      raf = requestAnimationFrame(tick);
    }
    function syncRun() {
      if (visible && !document.hidden && !reduceMotion.matches && !raf) raf = requestAnimationFrame(tick);
      else if ((!visible || document.hidden || reduceMotion.matches) && raf) { cancelAnimationFrame(raf); raf = 0; }
    }

    if ('ResizeObserver' in window) new ResizeObserver(resize).observe(stage);
    else window.addEventListener('resize', resize);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver((entries) => {
        visible = entries[entries.length - 1].isIntersecting;
        syncRun();
      }).observe(stage);
    } else {
      visible = true;
    }
    document.addEventListener('visibilitychange', syncRun);
    requestAnimationFrame(resize);

    return el('section', { id: 'b612-galaxy', class: 'b612-section', 'aria-label': '我的游戏星系' }, head, panel);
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

    const head = el('div', { class: 'b612-sec-head' },
      el('h2', { class: 'b612-sec-title' },
        svgIcon('<polygon points="10,2.4 16.6,6.2 16.6,13.8 10,17.6 3.4,13.8 3.4,6.2"/><polygon points="10,6.1 13.4,8 13.4,12 10,13.9 6.6,12 6.6,8"/>'),
        el('span', { text: '偏好分析 · 星图画像' })
      ),
      el('p', { class: 'b612-sec-sub', text: '结合游玩时长、最近活跃时间与 Steam 类型标签自动生成' })
    );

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
        makeSvgEl('stop', { offset: '0%', 'stop-color': '#88d4ff', 'stop-opacity': '0.42' }),
        makeSvgEl('stop', { offset: '55%', 'stop-color': '#c4a4ff', 'stop-opacity': '0.32' }),
        makeSvgEl('stop', { offset: '100%', 'stop-color': '#efc56a', 'stop-opacity': '0.46' })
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
        points: ptsStr(dataPts),
        fill: 'url(#b612-radar-fill)',
        stroke: '#efc56a',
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

    const radarCard = el('div', { class: 'b612-panel' },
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
    const playtimeCard = el('div', { class: 'b612-panel' },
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
    let tlMode = 'ach'; // 'ach' | 'hours'
    let activeYearIdx = Math.max(0, tl.length - 1);
    const tlBars = el('div', { class: 'b612-tl-bars' });
    const tlDetail = el('div', { class: 'b612-tl-detail' });

    function drawTimeline() {
      if (!tl.length) return;
      const vals = tl.map((item) => tlMode === 'ach' ? item.achCount : item.lastPlayedHours);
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
            el('span', { class: 'b612-tl-val', text: tlMode === 'ach' ? String(val) : (val > 0 ? fmtHoursShort(val) : '0') }),
            el('div', { class: 'b612-tl-track' }, el('i', { style: `height:${pct}%` })),
            el('span', { class: 'b612-tl-year', text: String(item.year) })
          );
        })
      );

      const cur = tl[activeYearIdx];
      const desc = tlMode === 'ach'
        ? `${cur.year} 年共解锁 ${cur.achCount} 个成就`
        : `最后游玩落在 ${cur.year} 年的 ${cur.lastPlayedGames} 款游戏累计 ${fmtHoursShort(cur.lastPlayedHours)}`;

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
      ['hours', '活跃时长分布'],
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

    const timelineCard = el('div', { class: 'b612-panel' },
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
          const isNight = h >= 22 || h <= 4;
          const isOn = h === activeHour;
          const line = makeSvgEl('line', {
            x1: x1.toFixed(1), y1: y1.toFixed(1), x2: x2.toFixed(1), y2: y2.toFixed(1),
            stroke: isOn ? 'url(#b612-beam-gold)' : (isNight ? '#c4a4ff' : '#78ccff'),
            'stroke-width': isOn ? '8.5' : '6',
            'stroke-linecap': 'round',
            opacity: isOn ? '1' : String(0.32 + (val / maxH) * 0.52),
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
      return el('div', { class: 'b612-panel' },
        el('div', { class: 'b612-panel-head' },
          el('h3', { class: 'b612-panel-title', text: '24 小时出没星盘' }),
          el('span', { class: 'b612-panel-note', text: `深夜占比 ${ps.nightShare}%` })
        ),
        svgHost,
        detail,
        el('div', { class: 'b612-wd-wrap' },
          el('span', { class: 'b612-sub-label', text: `星期活跃度（最爱周${WEEK_LABELS[ps.peakWeekday]}）` }),
          weekStrip
        )
      );
    })();

    const grid = el('div', { class: 'b612-insights-grid' },
      radarCard,
      astrolabeCard,
      playtimeCard,
      timelineCard
    );

    return el('section', { id: 'b612-insights', class: 'b612-section', 'aria-label': '偏好分析' }, head, grid);
  }

  // ---------- 1.5 最近游玩 ----------
  function renderRecent() {
    const ids = Array.isArray(data.recentAppIds) ? data.recentAppIds : [];
    const list = ids.length
      ? ids.map((id) => data.games.find((g) => g.appid === id)).filter(Boolean)
      : data.games.filter((g) => g.isRecent || g.hours2w > 0).slice(0, 6);
    if (!list.length) return null;

    const s = data.summary || {};
    const sub = s.recentHours > 0
      ? `过去两周共游玩 ${s.recentHours} 小时`
      : '最近常去的几颗小行星';

    const head = el('div', { class: 'b612-sec-head' },
      el('h2', { class: 'b612-sec-title' },
        svgIcon('<circle cx="10" cy="10" r="6.8"/><path d="M10 6.2V10l2.6 1.7"/>'),
        el('span', { text: '最近游玩' })
      ),
      el('p', { class: 'b612-sec-sub', text: sub })
    );

    const grid = el('div', { class: 'b612-recent-grid' },
      ...list.map((g) => {
        const hasAch = g.achTotal > 0;
        const pillText = g.hours2w > 0
          ? `近两周 ${fmtHoursShort(g.hours2w)}`
          : (g.lastPlayedText || '近期游玩');
        const tag = hasAch ? 'button' : 'article';
        const attrs = {
          class: `b612-recent-card${hasAch ? ' is-clickable' : ''}`,
        };
        if (hasAch) {
          attrs.type = 'button';
          attrs.onclick = () => openModal(g);
        }
        return el(tag, attrs,
          el('div', { class: 'b612-recent-media' },
            makeCoverImg(g, g.name),
            el('span', { class: 'b612-recent-pill' },
              el('i', { class: 'b612-live-dot', 'aria-hidden': 'true' }),
              el('span', { text: pillText })
            )
          ),
          el('div', { class: 'b612-recent-body' },
            el('h3', { class: 'b612-recent-title', text: displayName(g) }),
            el('div', { class: 'b612-recent-meta' },
              el('span', { class: hasAch ? 'is-ach' : '', text: hasAch ? `成就 ${g.achUnlocked}/${g.achTotal}` : '暂无成就统计' }),
              g.hours > 0 ? el('span', { text: `累计 ${fmtHoursShort(g.hours)}` }) : null
            ),
            hasAch ? el('div', { class: `b612-progress${g.perfect ? ' is-perfect' : ''}` },
              el('i', { style: `width:${Math.min(100, g.achPct)}%` })
            ) : null
          )
        );
      })
    );

    return el('section', { id: 'b612-recent', class: 'b612-section b612-recent', 'aria-label': '最近游玩' }, head, grid);
  }

  // ---------- 2. 成就殿堂 ----------
  function renderHall() {
    const perfects = data.games.filter((g) => g.perfect).sort((a, b) => b.achUnlocked - a.achUnlocked || b.hours - a.hours);
    const featured = perfects.length >= 2
      ? perfects.slice(0, 6)
      : data.games.filter((g) => g.achUnlocked > 0).slice(0, 3);
    if (!featured.length) return null;

    const isPerfectHall = perfects.length >= 2;
    const head = el('div', { class: 'b612-sec-head' },
      el('h2', { class: 'b612-sec-title' },
        svgIcon('<path d="M10 2.6l2.3 4.7 5.2.8-3.8 3.6.9 5.2-4.6-2.4-4.6 2.4.9-5.2-3.8-3.6 5.2-.8Z"/>'),
        el('span', { text: isPerfectHall ? '100% 成就殿堂' : '成就最多精选' })
      ),
      el('p', { class: 'b612-sec-sub', text: '点开卡片查看这款游戏的完整成就图鉴' })
    );

    const grid = el('div', { class: 'b612-hall-grid' },
      ...featured.map((g) => {
        const unlockedIcons = (g.achievements || []).filter((a) => a.unlocked && a.icon).slice(0, 6);
        const remain = g.achUnlocked - unlockedIcons.length;
        const ribbonText = g.perfect ? '♛ 100% 全成就' : `✦ 已解锁 ${g.achUnlocked} 项`;
        return el('button', {
          type: 'button',
          class: 'b612-hall-card',
          onclick: () => openModal(g),
        },
          el('div', { class: 'b612-hall-media' },
            makeCoverImg(g, g.name),
            el('span', { class: 'b612-hall-ribbon', text: ribbonText })
          ),
          el('div', { class: 'b612-hall-body' },
            el('h3', { class: 'b612-hall-title', text: displayName(g) }),
            el('div', { class: 'b612-hall-meta' },
              el('strong', { text: `${g.achUnlocked} / ${g.achTotal} 成就（${g.achPct}%）` }),
              g.hours > 0 ? el('span', { text: fmtHours(g.hours) }) : null
            ),
            el('div', { class: `b612-progress${g.perfect ? ' is-perfect' : ''}` },
              el('i', { style: `width:${Math.min(100, g.achPct)}%` })
            ),
            unlockedIcons.length ? el('div', { class: 'b612-icon-strip' },
              ...unlockedIcons.map((a) => {
                const ic = makeAchIcon(a.icon, '');
                ic.title = a.name;
                return ic;
              }),
              remain > 0 ? el('span', { class: 'b612-icon-more', text: `+${remain}` }) : null
            ) : null
          )
        );
      })
    );

    return el('section', { id: 'b612-hall', class: 'b612-section', 'aria-label': '成就殿堂' }, head, grid);
  }

  // ---------- 3. 最稀有星光成就 ----------
  function renderRare() {
    const list = data.rareAchievements || [];
    if (!list.length) return null;

    const head = el('div', { class: 'b612-sec-head' },
      el('h2', { class: 'b612-sec-title' },
        svgIcon('<path d="M10 2.5 11.9 7.8 17.5 10l-5.6 2.2L10 17.5l-1.9-5.3L2.5 10l5.6-2.2Z"/>'),
        el('span', { text: '最稀有星光成就' })
      ),
      el('p', { class: 'b612-sec-sub', text: '按 Steam 全球玩家解锁率排序，越稀有的星越亮' })
    );

    const grid = el('div', { class: 'b612-rare-grid' },
      ...list.map((a) => {
        const tier = tierOf(a.percent);
        const game = data.games.find((g) => g.appid === a.appid);
        return el('button', {
          type: 'button',
          class: `b612-rare-card tier-${tier}`,
          onclick: () => { if (game) openModal(game, a.id); },
        },
          makeAchIcon(a.icon, 'b612-rare-icon'),
          el('div', { class: 'b612-rare-info' },
            el('p', { class: 'b612-rare-name', text: a.name, title: a.desc || a.name }),
            el('p', { class: 'b612-rare-game', text: game ? displayName(game) : a.gameName }),
            el('div', { class: 'b612-rare-foot' },
              el('span', { class: 'b612-rarity-pill', text: `全球 ${a.percent}%` }),
              a.unlockTime ? el('span', { class: 'b612-rare-date', text: fmtDate(a.unlockTime) }) : null
            )
          )
        );
      })
    );

    return el('section', { id: 'b612-rare', class: 'b612-section', 'aria-label': '最稀有成就' }, head, grid);
  }

  // ---------- 4. 游戏库 ----------
  let gridHost = null;
  let moreHost = null;

  function renderGameCards() {
    if (!gridHost || !moreHost) return;
    gridHost.replaceChildren();
    moreHost.replaceChildren();

    const filtered = sortGames(filterGames(data.games));
    if (!filtered.length) {
      gridHost.append(el('div', { class: 'b612-empty', text: '没有找到符合筛选条件的游戏。' }));
      return;
    }

    const slice = filtered.slice(0, showCount);
    for (const g of slice) {
      const hasAch = g.achTotal > 0;
      const unlockedIcons = (g.achievements || []).filter((a) => a.unlocked && a.icon).slice(0, 5);
      const remain = Math.max(0, g.achUnlocked - unlockedIcons.length);

      const badges = el('div', { class: 'b612-badges' },
        g.perfect
          ? el('span', { class: 'b612-badge is-gold', text: '♛ 100% 全成就' })
          : hasAch
            ? el('span', { class: 'b612-badge', text: `✦ ${g.achUnlocked}/${g.achTotal}` })
            : el('span'),
        g.hours2w > 0
          ? el('span', { class: 'b612-badge is-recent', text: `近期 ${fmtHoursShort(g.hours2w)}` })
          : (g.isRecent ? el('span', { class: 'b612-badge is-recent', text: '近期游玩' }) : null)
      );

      const cardAttrs = {
        class: `b612-game-card${hasAch ? ' is-clickable' : ''}${g.perfect ? ' is-perfect' : ''}`,
      };
      let tag = 'article';
      if (hasAch) {
        tag = 'button';
        cardAttrs.type = 'button';
        cardAttrs.onclick = () => openModal(g);
      }

      const card = el(tag, cardAttrs,
        el('div', { class: 'b612-game-media' }, makeCoverImg(g, g.name), badges),
        el('div', { class: 'b612-game-body' },
          el('h3', { class: 'b612-game-title', text: displayName(g) }),
          (g.tags && g.tags.length)
            ? el('div', { class: 'b612-card-tags' }, ...g.tags.slice(0, 3).map((t) => el('span', { class: 'b612-mini-tag', text: t })))
            : null,
          el('div', { class: 'b612-game-metrics' },
            el('span', { class: hasAch ? 'is-ach' : '', text: hasAch ? `成就 ${g.achUnlocked}/${g.achTotal} · ${g.achPct}%` : '暂无成就统计' }),
            g.hours > 0 ? el('span', { text: fmtHours(g.hours) }) : null
          ),
          hasAch ? el('div', { class: `b612-progress${g.perfect ? ' is-perfect' : ''}` },
            el('i', { style: `width:${Math.min(100, g.achPct)}%` })
          ) : null,
          g.note ? el('p', { class: 'b612-game-note', text: g.note }) : null,
          el('div', { class: 'b612-game-foot' },
            unlockedIcons.length
              ? el('div', { class: 'b612-icon-strip' },
                  ...unlockedIcons.map((a) => {
                    const ic = makeAchIcon(a.icon, '');
                    ic.title = a.name;
                    return ic;
                  }),
                  remain > 0 ? el('span', { class: 'b612-icon-more', text: `+${remain}` }) : null
                )
              : el('span'),
            hasAch ? el('span', { class: 'b612-open-hint', text: '查看图鉴 →' }) : null
          )
        )
      );
      gridHost.append(card);
    }

    if (filtered.length > showCount) {
      const left = filtered.length - showCount;
      moreHost.append(el('button', {
        type: 'button',
        class: 'b612-more-btn',
        text: `展开更多游戏（还有 ${left} 款）`,
        onclick: () => { showCount += PAGE_SIZE; renderGameCards(); },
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

    const head = el('div', { class: 'b612-sec-head' },
      el('h2', { class: 'b612-sec-title' },
        svgIcon('<rect x="2.6" y="5.6" width="14.8" height="9.4" rx="3"/><path d="M6.4 8.6v3.4M4.7 10.3h3.4M12.4 9.5h.01M14.4 11.1h.01"/>'),
        el('span', { text: '玩过的游戏' })
      ),
      el('p', { class: 'b612-sec-sub', text: '默认按已解锁成就数排序，也可切换为游玩时长或完成度' })
    );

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

    gridHost = el('div', { class: 'b612-game-grid' });
    moreHost = el('div', { class: 'b612-more-wrap' });
    renderGameCards();

    return el('section', { id: 'b612-games', class: 'b612-section b612-library', 'aria-label': '玩过的游戏列表' }, head, toolbar, gridHost, moreHost);
  }

  // ---------- 5. 单游戏成就图鉴弹窗 ----------
  function renderModalList() {
    if (!modal || !activeGame) return;
    const host = modal.querySelector('.b612-modal-list');
    host.replaceChildren();
    const list = (activeGame.achievements || []).filter((a) => {
      if (modalFilter === 'unlocked') return a.unlocked;
      if (modalFilter === 'locked') return !a.unlocked;
      return true;
    }).slice();

    list.sort((a, b) => {
      if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
      if (modalSort === 'time') {
        if ((b.unlockTime || 0) !== (a.unlockTime || 0)) return (b.unlockTime || 0) - (a.unlockTime || 0);
      }
      if (a.unlocked) {
        const pa = a.percent > 0 ? a.percent : 101;
        const pb = b.percent > 0 ? b.percent : 101;
        if (pa !== pb) return pa - pb;
        return (b.unlockTime || 0) - (a.unlockTime || 0);
      }
      return (b.percent || 0) - (a.percent || 0);
    });

    if (!list.length) {
      host.append(el('div', { class: 'b612-empty', text: '这个筛选下没有成就记录。' }));
      return;
    }

    let highlighted = null;
    for (const a of list) {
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
      host.append(row);
    }
    if (highlighted) {
      requestAnimationFrame(() => highlighted.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    }
  }

  function openModal(game, achId = '') {
    if (!modal || typeof modal.showModal !== 'function') return;
    activeGame = game;
    highlightAchId = achId || '';
    modalFilter = achId ? 'all' : (game.achUnlocked > 0 ? 'unlocked' : 'all');
    modalSort = 'rarity';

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
      el('img', { class: 'b612-modal-bg', src: game.headerImg, alt: '', loading: 'lazy' }),
      el('div', { class: 'b612-modal-hero-inner' },
        el('div', { class: 'b612-modal-top' },
          el('h2', { class: 'b612-modal-title', id: 'b612-modal-title', text: displayName(game) }),
          closeBtn
        ),
        el('div', { class: 'b612-modal-meta' },
          el('span', { text: `${game.achUnlocked} / ${game.achTotal} 成就（${game.achPct}%）` }),
          game.hours > 0 ? el('span', { text: `· ${fmtHours(game.hours)}` }) : null,
          el('a', { class: 'b612-modal-store', href: game.storeUrl, target: '_blank', rel: 'noopener', text: 'Steam 商店 ↗' })
        ),
        el('div', { class: `b612-progress${game.perfect ? ' is-perfect' : ''}` },
          el('i', { style: `width:${Math.min(100, game.achPct)}%` })
        ),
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
      el('div', { class: 'b612-state' },
        el('span', { class: 'b612-pulse', 'aria-hidden': 'true' }),
        el('p', { class: 'b612-state-desc', text: '正在从星海打捞游戏与成就记录…' })
      )
    );
    try {
      const res = await fetch('/b612/steam-data.json', { cache: 'no-cache' });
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
    const parts = [renderOverview(), renderDna(ps), renderFavorites(), renderGalaxy(), renderInsights(ps), renderRecent(), renderHall(), renderRare(), renderLibrary()].filter(Boolean);
    vault.replaceChildren(...parts);
  }

  init();
})();
