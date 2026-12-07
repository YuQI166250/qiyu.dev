// JSON 格式化 / 压缩：用浏览器自带的 JSON.parse，出错时换算出行号和列号；数据不离开本机。
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const input = $('js-input');
  if (!input) return;

  const KEY = 'qiyu-json-opts-v1';
  const statusEl = $('js-status');
  const indentBtns = [...document.querySelectorAll('[data-indent]')];
  const sortBox = $('js-sort');
  const opts = { indent: '2', sort: false };
  try { Object.assign(opts, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(opts)); } catch {} };

  const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);

  // 从错误信息里找出出错的位置（不同浏览器写法不同：position N / line L column C）
  function locate(err, text) {
    const msg = String(err.message || err);
    let m = msg.match(/line (\d+) column (\d+)/i);
    if (m) return { line: +m[1], col: +m[2] };
    m = msg.match(/position (\d+)/i);
    if (m) {
      const before = text.slice(0, +m[1]).split('\n');
      return { line: before.length, col: before[before.length - 1].length + 1, pos: +m[1] };
    }
    return null;
  }

  function setStatus(text, tone) {
    statusEl.textContent = text;
    statusEl.dataset.tone = tone || '';
  }

  function run(minify) {
    const text = input.value.trim();
    if (!text) { setStatus('先粘贴一段 JSON 吧。'); return; }
    let data;
    try {
      data = JSON.parse(text);
    } catch (err) {
      const at = locate(err, text);
      setStatus(at ? `格式有误：第 ${at.line} 行第 ${at.col} 列附近。常见原因：多了结尾逗号、键名没加双引号、用了单引号。` : '格式有误，请检查括号、引号和逗号。', 'error');
      if (at?.pos !== undefined) { input.focus(); input.setSelectionRange(at.pos, Math.min(text.length, at.pos + 1)); }
      return;
    }
    if (opts.sort) data = sortKeys(data);
    const indent = opts.indent === 'tab' ? '\t' : Number(opts.indent);
    input.value = minify ? JSON.stringify(data) : JSON.stringify(data, null, indent);
    const size = new Blob([input.value]).size;
    setStatus(`${minify ? '已压缩成一行' : '已格式化'} · ${size.toLocaleString('zh-CN')} 字节`, 'ok');
  }

  function syncUi() {
    indentBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.indent === opts.indent));
    sortBox.checked = Boolean(opts.sort);
    input.style.tabSize = opts.indent === '4' ? '4' : '2';
  }

  indentBtns.forEach((b) => b.addEventListener('click', () => { opts.indent = b.dataset.indent; save(); syncUi(); if (input.value.trim()) run(false); }));
  sortBox.addEventListener('change', () => { opts.sort = sortBox.checked; save(); });
  $('js-format').addEventListener('click', () => run(false));
  $('js-minify').addEventListener('click', () => run(true));
  const copyBtn = $('js-copy');
  copyBtn.addEventListener('click', async () => {
    if (!input.value) return;
    try { await navigator.clipboard.writeText(input.value); copyBtn.textContent = '已复制'; } catch { copyBtn.textContent = '复制失败'; }
    setTimeout(() => { copyBtn.textContent = '复制结果'; }, 1500);
  });
  input.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(false); }
  });
  if (!['2', '4', 'tab'].includes(opts.indent)) opts.indent = '2';
  syncUi();
})();
