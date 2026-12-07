// 字数统计：按 Word 的口径——汉字和中文标点各算 1 字，英文单词、数字串各算 1 字。草稿存在本机浏览器里。
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const input = $('wc-input');
  if (!input) return;

  const DRAFT_KEY = 'qiyu-word-count-draft-v1';
  const TARGET_KEY = 'qiyu-word-count-target-v1';
  const RE_HAN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
  const RE_CN_PUNCT = /[　-〿！-／：-＠［-｀｛-･‘’“”—…·]/g;
  const RE_EN_PUNCT = /[!-\/:-@\[-`{-~]/g;
  const RE_WORD = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]+(?:['’\-][\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]+)*/gu;
  const RE_NUM = /\d+(?:[.,:]\d+)*%?/g;
  const count = (text, re) => { const m = text.match(re); return m ? m.length : 0; };

  function stats(text) {
    const han = count(text, RE_HAN);
    // 先把数字拿掉再数单词，「iPhone15」算一个词加一个数字；英文里的撇号（it’s）、连字符不重复算标点
    const latin = count(text.replace(RE_NUM, ' '), RE_WORD);
    const num = count(text, RE_NUM);
    const rest = text.replace(RE_WORD, ' ').replace(RE_NUM, ' ');
    const cnPunct = count(rest, RE_CN_PUNCT);
    const enPunct = count(rest, RE_EN_PUNCT);
    const noBreaks = text.replace(/\r?\n/g, '');
    return {
      words: han + cnPunct + latin + num,
      han, latin, num, punct: cnPunct + enPunct,
      chars: [...noBreaks].length,
      charsNoSpace: [...noBreaks.replace(/\s/g, '')].length,
      paras: text.split(/\n+/).filter((l) => l.trim()).length,
      // 阅读：中文约 400 字/分钟、英文约 220 词/分钟；朗读：中文约 240 字/分钟、英文约 150 词/分钟
      readMin: han / 400 + latin / 220,
      speakMin: han / 240 + latin / 150,
    };
  }
  const minutes = (m) => (m === 0 ? '0 分钟' : m < 1 ? '不到 1 分钟' : `${Math.round(m)} 分钟`);
  const fmt = (n) => n.toLocaleString('zh-CN');

  const targetInput = $('wc-target'), targetWrap = $('wc-target-wrap'), targetBar = $('wc-target-bar'), targetText = $('wc-target-text');
  let last = null;
  function render() {
    const st = stats(input.value);
    last = st;
    $('wc-words').textContent = fmt(st.words);
    $('wc-han').textContent = fmt(st.han);
    $('wc-latin').textContent = fmt(st.latin);
    $('wc-num').textContent = fmt(st.num);
    $('wc-punct').textContent = fmt(st.punct);
    $('wc-chars').textContent = fmt(st.chars);
    $('wc-chars-ns').textContent = fmt(st.charsNoSpace);
    $('wc-paras').textContent = fmt(st.paras);
    $('wc-time').textContent = `阅读约 ${minutes(st.readMin)} · 朗读约 ${minutes(st.speakMin)}`;
    const target = Math.floor(Number(targetInput.value));
    targetWrap.hidden = !(target > 0);
    if (target > 0) {
      targetBar.style.transform = `scaleX(${Math.min(1, st.words / target).toFixed(4)})`;
      const diff = target - st.words;
      targetText.textContent = diff > 0 ? `还差 ${fmt(diff)} 字（已完成 ${Math.floor((st.words / target) * 100)}%）`
        : diff === 0 ? '刚好达到目标字数！' : `已超出 ${fmt(-diff)} 字`;
    }
  }

  // 输入时按帧合并统计，长文也不卡；草稿稍后再存
  let frame = 0, saveTimer = 0;
  input.addEventListener('input', () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; render(); });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { try { localStorage.setItem(DRAFT_KEY, input.value); } catch {} }, 400);
  });
  targetInput.addEventListener('input', () => {
    render();
    try { localStorage.setItem(TARGET_KEY, targetInput.value); } catch {}
  });

  const copyBtn = $('wc-copy');
  copyBtn.addEventListener('click', async () => {
    const st = last || stats(input.value);
    const text = `字数 ${st.words}｜汉字 ${st.han}｜英文单词 ${st.latin}｜数字 ${st.num}｜标点 ${st.punct}｜字符（含空格）${st.chars}｜字符（不含空格）${st.charsNoSpace}｜段落 ${st.paras}`;
    try { await navigator.clipboard.writeText(text); copyBtn.textContent = '已复制'; } catch { copyBtn.textContent = '复制失败'; }
    setTimeout(() => { copyBtn.textContent = '复制统计结果'; }, 1600);
  });

  // 清空要点两次，免得手滑丢了草稿
  const clearBtn = $('wc-clear');
  let armed = 0;
  clearBtn.addEventListener('click', () => {
    if (!input.value) return;
    if (!armed) {
      clearBtn.textContent = '再点一次确认清空';
      armed = setTimeout(() => { armed = 0; clearBtn.textContent = '清空'; }, 2500);
      return;
    }
    clearTimeout(armed); armed = 0;
    clearBtn.textContent = '清空';
    input.value = '';
    try { localStorage.removeItem(DRAFT_KEY); } catch {}
    render();
    input.focus();
  });

  try {
    input.value = localStorage.getItem(DRAFT_KEY) || '';
    targetInput.value = localStorage.getItem(TARGET_KEY) || '';
  } catch {}
  render();
})();
