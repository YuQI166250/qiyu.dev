// 密码生成器：只用 crypto.getRandomValues（加密级随机数），用拒绝采样避免取模偏差；全程不联网。
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const out = $('pw-output');
  if (!out || !window.crypto?.getRandomValues) return;

  const KEY = 'qiyu-password-opts-v1';
  const SETS = {
    upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
    lower: 'abcdefghijklmnopqrstuvwxyz',
    digit: '0123456789',
    symbol: '!@#$%^&*-_=+?~.:;',
  };
  const CONFUSING = /[0O1lI|oQ]/g;
  // 好记口令用的约 380 个常见短词（每个词约 8.6 位熵）
  const WORDS = ('able acid aged also area army away baby back ball band bank base bath bear beat bell belt best bird blow blue boat body bone book boot born boss both bowl bulk burn bush busy cake calm came camp card care cart case cash cast cell chat chip city clay club coal coat code cold come cook cool cope copy core corn cost crew crop dark data date dawn deal deep deer desk dial diet disk dock door dose down draw drop drum duck dust duty each earn ease east easy edge else even ever face fact fair fall farm fast fear feel fern file fill film find fine fire firm fish five flag flat flow folk food foot fork form fort four free frog fuel full fund gain game gate gave gear gift girl give glad glow goal gold golf good gray grew grid grow gulf hair half hall hand hang hard harm hat have head heat held hero high hill hint hold hole home hope horn host hour huge idea inch iron item jazz join joke jump keen keep kind king kite knee knot lake lamp land lane last late lawn lead leaf lean left lens life lift lime line link lion list live load loan lock long loop lord loud love luck made mail main make malt many maple mark mask meal mild milk mill mind mint miss mode moon more moss most move much nail name navy near neat neck nest news next nice nine node none noon nose note oak oath open oval oven owl pace pack page pain pair palm park part pass path peak pear pine pink pipe plan play plot plum poem pond pool port pose post pure quiz race rain rank rare reed rest rice rich ride ring rise road rock roof room root rope rose ruby rule safe sail salt sand save seal seed ship shoe shop silk sing site size skip slow snow soap sock soft soil song soup spot star stay step stem sure swan tail tale tall tank tape task team tent test tide tile time tiny tone tool town tree trip tune twin unit vast very view vine vote wade wait wake walk wall warm wave weed west wide wild wind wing wise wolf wood wool word work yard year zero zone').split(' ').filter((w, i, all) => all.indexOf(w) === i);

  function randInt(n) { // [0, n)，拒绝采样保证每个数概率相同
    const limit = Math.floor(0x100000000 / n) * n;
    const buf = new Uint32Array(1);
    do crypto.getRandomValues(buf); while (buf[0] >= limit);
    return buf[0] % n;
  }
  const pick = (str) => str[randInt(str.length)];

  const opts = { kind: 'random', length: 16, words: 6, upper: true, lower: true, digit: true, symbol: true, clear: true };
  try { Object.assign(opts, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {}

  const lengthInput = $('pw-length'), boxes = ['upper', 'lower', 'digit', 'symbol', 'clear'].map((k) => [k, $(`pw-${k}`)]);
  const kindBtns = [...document.querySelectorAll('[data-kind]')];

  function generate() {
    if (opts.kind === 'words') {
      const n = opts.words;
      const words = Array.from({ length: n }, () => WORDS[randInt(WORDS.length)]);
      const cap = randInt(n);
      words[cap] = words[cap][0].toUpperCase() + words[cap].slice(1);
      const tail = String(randInt(100)).padStart(2, '0');
      return { text: `${words.join('-')}-${tail}`, bits: n * Math.log2(WORDS.length) + Math.log2(n) + Math.log2(100) };
    }
    const sets = Object.keys(SETS).filter((k) => opts[k]).map((k) => (opts.clear ? SETS[k].replace(CONFUSING, '') : SETS[k]));
    if (!sets.length) return { text: '', bits: 0 };
    const pool = sets.join('');
    // 每种选中的字符至少出现一次，其余随机，最后打乱顺序
    const chars = sets.map(pick);
    while (chars.length < opts.length) chars.push(pick(pool));
    for (let i = chars.length - 1; i > 0; i--) { const j = randInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
    return { text: chars.slice(0, opts.length).join(''), bits: opts.length * Math.log2(pool.length) };
  }

  function strength(bits) {
    if (bits >= 100) return ['非常强', 1, '#2f8a64'];
    if (bits >= 72) return ['强', .78, '#4f8f3f'];
    if (bits >= 50) return ['一般', .52, '#c97a1e'];
    return ['偏弱', .26, '#c44d3b'];
  }

  function render(regen = true) {
    const words = opts.kind === 'words';
    kindBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.kind === opts.kind));
    lengthInput.min = words ? 3 : 8;
    lengthInput.max = words ? 10 : 64;
    lengthInput.value = words ? opts.words : opts.length;
    $('pw-length-label').textContent = words ? '单词个数' : '长度';
    $('pw-length-value').textContent = lengthInput.value;
    $('pw-options').hidden = words;
    boxes.forEach(([k, el]) => { el.checked = opts[k]; });
    if (!regen) return;
    const { text, bits } = generate();
    out.textContent = text || '至少选一种字符';
    const [word, ratio, color] = strength(bits);
    const meter = $('pw-meter');
    meter.style.width = `${text ? ratio * 100 : 0}%`;
    meter.style.backgroundColor = color;
    $('pw-strength-text').textContent = text ? `强度：${word}（约 ${Math.round(bits)} 位熵）` : '';
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(opts)); } catch {} };

  kindBtns.forEach((b) => b.addEventListener('click', () => { opts.kind = b.dataset.kind; save(); render(); }));
  lengthInput.addEventListener('input', () => {
    if (opts.kind === 'words') opts.words = Number(lengthInput.value); else opts.length = Number(lengthInput.value);
    save(); render();
  });
  boxes.forEach(([k, el]) => el.addEventListener('change', () => { opts[k] = el.checked; save(); render(); }));
  $('pw-new').addEventListener('click', () => render());
  const copyBtn = $('pw-copy');
  copyBtn.addEventListener('click', async () => {
    const text = out.textContent;
    if (!text || text === '至少选一种字符') return;
    try { await navigator.clipboard.writeText(text); copyBtn.textContent = '已复制'; } catch { copyBtn.textContent = '复制失败'; }
    setTimeout(() => { copyBtn.textContent = '复制'; }, 1500);
  });

  opts.length = Math.min(64, Math.max(8, Number(opts.length) || 16));
  opts.words = Math.min(10, Math.max(3, Number(opts.words) || 6));
  if (opts.kind !== 'words') opts.kind = 'random';
  render();
})();
