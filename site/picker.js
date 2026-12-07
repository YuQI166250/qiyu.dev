// 随机抽签：每行一个选项，用加密级随机数公平抽取；可设「抽过的不再抽」。选项存在本机浏览器里。
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const input = $('pk-input');
  if (!input) return;

  const KEY = 'qiyu-picker-v1';
  const resultEl = $('pk-result'), drawBtn = $('pk-draw'), resetBtn = $('pk-reset');
  const nInput = $('pk-n'), uniqueBox = $('pk-unique'), countEl = $('pk-count'), historyEl = $('pk-history');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let drawn = []; // 「不再抽」模式下已经抽中的

  function randInt(n) {
    if (!window.crypto?.getRandomValues) return Math.floor(Math.random() * n);
    const limit = Math.floor(0x100000000 / n) * n;
    const buf = new Uint32Array(1);
    do crypto.getRandomValues(buf); while (buf[0] >= limit);
    return buf[0] % n;
  }
  const options = () => input.value.split('\n').map((s) => s.trim()).filter(Boolean);
  const pool = () => { const all = options(); return uniqueBox.checked ? all.filter((o) => !drawn.includes(o)) : all; };
  function sample(list, k) { // 不放回地随机取 k 个（Fisher–Yates 前 k 步）
    const a = list.slice();
    for (let i = 0; i < k; i++) { const j = i + randInt(a.length - i); [a[i], a[j]] = [a[j], a[i]]; }
    return a.slice(0, k);
  }
  const show = (items) => {
    resultEl.replaceChildren(...items.map((t) => Object.assign(document.createElement('span'), { className: 'pk-item', textContent: t })));
  };

  function sync() {
    const all = options(), left = pool();
    countEl.textContent = all.length ? (uniqueBox.checked ? `共 ${all.length} 个，还剩 ${left.length} 个` : `共 ${all.length} 个`) : '';
    drawBtn.disabled = left.length === 0;
    drawBtn.textContent = all.length && !left.length ? '已经全部抽完' : '抽一下';
    resetBtn.hidden = !drawn.length;
    historyEl.textContent = uniqueBox.checked && drawn.length ? `已抽中：${drawn.join('、')}` : '';
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ text: input.value, n: nInput.value, unique: uniqueBox.checked, drawn })); } catch {} }

  let rolling = false;
  drawBtn.addEventListener('click', () => {
    if (rolling) return;
    const list = pool();
    if (!list.length) return;
    const k = Math.min(list.length, Math.max(1, Math.floor(Number(nInput.value) || 1)));
    const final = sample(list, k);
    const finish = () => {
      rolling = false;
      resultEl.classList.remove('is-rolling');
      show(final);
      resultEl.classList.remove('is-done'); void resultEl.offsetWidth; resultEl.classList.add('is-done');
      if (uniqueBox.checked) drawn.push(...final);
      save(); sync();
    };
    if (reduce) { finish(); return; }
    // 先快速闪几下再停，像摇签筒
    rolling = true;
    resultEl.classList.add('is-rolling');
    let n = 0;
    const spin = () => {
      show(sample(list, k));
      if (++n < 10) setTimeout(spin, 30 + n * 10); else finish();
    };
    spin();
  });
  resetBtn.addEventListener('click', () => {
    drawn = [];
    resultEl.replaceChildren(Object.assign(document.createElement('span'), { className: 'pk-placeholder', textContent: '点「抽一下」看看结果' }));
    save(); sync();
  });
  let t = 0;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { drawn = drawn.filter((d) => options().includes(d)); save(); sync(); }, 200); });
  nInput.addEventListener('input', save);
  uniqueBox.addEventListener('change', () => { if (!uniqueBox.checked) drawn = []; save(); sync(); });

  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v === 'object') {
      if (typeof v.text === 'string') input.value = v.text.slice(0, 20000);
      if (v.n) nInput.value = v.n;
      uniqueBox.checked = Boolean(v.unique);
      drawn = Array.isArray(v.drawn) ? v.drawn.map(String).filter((d) => options().includes(d)) : [];
    }
  } catch {}
  sync();
})();
