// 倒数日 · 日期计算：全部按本地日期（年月日）算，避开时区和夏令时带来的半天误差。
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  if (!$('dc-target')) return;

  const KEY = 'qiyu-date-calc-v1';
  const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const DAY = 86400000;
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  // 把「年-月-日」换成 UTC 零点的天数序号，两个日期相减就是准确的天数
  const dayNo = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / DAY; };
  const fromNo = (n) => { const d = new Date(n * DAY); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
  const label = (d) => `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 ${WEEK[d.getDay()]}`;
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const valid = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);

  // 相差几年几个月几天（按日历逐月数）
  function ymd(a, b) {
    let [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
    if (dayNo(a) > dayNo(b)) [y1, m1, d1, y2, m2, d2] = [y2, m2, d2, y1, m1, d1];
    let months = (y2 - y1) * 12 + (m2 - m1);
    if (d2 < d1) months -= 1;
    const anchor = new Date(y1, m1 - 1 + months, 1);
    const dim = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0).getDate();
    const startDay = Math.min(d1, dim);
    const days = dayNo(b > a ? b : a) - dayNo(iso(new Date(anchor.getFullYear(), anchor.getMonth(), startDay)));
    const parts = [];
    if (months >= 12) parts.push(`${Math.floor(months / 12)} 年`);
    if (months % 12) parts.push(`${months % 12} 个月`);
    if (days) parts.push(`${days} 天`);
    return parts.join(' ') || '0 天';
  }
  // 不到一个月时「约 N 天」和上面的数字重复，就不显示
  const approx = (a, b) => { const t = ymd(a, b); return /[年月]/.test(t) ? ` · 约 ${t}` : ''; };

  const els = ['dc-target', 'dc-name', 'dc-from', 'dc-to', 'dc-inclusive', 'dc-base', 'dc-offset'].map($);
  const [target, name, from, to, inclusive, base, offset] = els;

  function render() {
    const todayStr = iso(new Date());
    // 倒数日
    if (valid(target.value)) {
      const diff = dayNo(target.value) - dayNo(todayStr);
      const what = esc(name.value.trim() || '那一天');
      const when = label(fromNo(dayNo(target.value)));
      $('dc-countdown').innerHTML = diff > 0 ? `距离${what}还有<strong>${diff}</strong>天<small>${when}${approx(todayStr, target.value)}</small>`
        : diff === 0 ? `<strong>就是今天！</strong>${what}<small>${when}</small>`
        : `${what}已经过去<strong>${-diff}</strong>天<small>${when}${approx(target.value, todayStr)}</small>`;
    } else $('dc-countdown').innerHTML = '';
    // 两个日期之间
    if (valid(from.value) && valid(to.value)) {
      const raw = Math.abs(dayNo(to.value) - dayNo(from.value));
      const n = raw + (inclusive.checked ? 1 : 0);
      const weeks = Math.floor(n / 7), rest = n % 7;
      $('dc-between').innerHTML = `相隔<strong>${n}</strong>天<small>${weeks ? `${weeks} 周${rest ? ` 零 ${rest} 天` : ''}` : ''}${inclusive.checked ? `${weeks ? ' · ' : ''}含首尾两天` : approx(from.value, to.value).replace(weeks ? '' : ' · ', '')}</small>`;
    } else $('dc-between').innerHTML = '';
    // 往后推
    const k = Math.trunc(Number(offset.value));
    if (valid(base.value) && Number.isFinite(k) && Math.abs(k) <= 100000) {
      const d = fromNo(dayNo(base.value) + k);
      $('dc-shift').innerHTML = `${k >= 0 ? `往后 ${k}` : `往前 ${-k}`} 天是<strong>${d.getMonth() + 1} 月 ${d.getDate()} 日</strong><small>${label(d)}</small>`;
    } else $('dc-shift').innerHTML = '';
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ target: target.value, name: name.value, from: from.value, to: to.value, inclusive: inclusive.checked, base: base.value, offset: offset.value })); } catch {}
  }

  // 默认值：倒数日空着等你填；间隔从今天到年底；往后推从今天算 100 天
  const now = new Date();
  const todayStr = iso(now);
  from.value = todayStr;
  to.value = `${now.getFullYear()}-12-31`;
  base.value = todayStr;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v === 'object') {
      if (valid(v.target || '')) target.value = v.target;
      name.value = String(v.name || '').slice(0, 20);
      if (valid(v.from || '')) from.value = v.from;
      if (valid(v.to || '')) to.value = v.to;
      inclusive.checked = Boolean(v.inclusive);
      if (valid(v.base || '')) base.value = v.base;
      if (v.offset !== undefined && v.offset !== '') offset.value = v.offset;
    }
  } catch {}

  els.forEach((el) => el.addEventListener(el.type === 'checkbox' ? 'change' : 'input', () => { render(); save(); }));
  render();
  // 过了午夜自动更新倒数天数
  let shownDay = todayStr;
  setInterval(() => { const t = iso(new Date()); if (t !== shownDay) { shownDay = t; render(); } }, 60000);
})();
