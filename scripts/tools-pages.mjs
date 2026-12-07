// 小工具（除模拟考试倒计时以外）的登记表：标题、简介、图标和页面结构。
// 生成器会给每个工具生成 site/tools/<slug>/index.html，并只在该页加载 /<slug>.js 和 /tools-extra.css，
// 所以加一个工具不会让首页或其他页面变慢。

const icon = (inner) => `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;

export const EXTRA_TOOLS = [
  {
    slug: 'focus-timer',
    title: '番茄专注钟',
    badge: '专注',
    date: '2026-12-08',
    summary: '25 分钟专注 + 5 分钟休息的番茄工作法计时器：每 4 个番茄来一次长休息，自动记录今天完成了几个番茄、专注了多少分钟，切到别的标签页也准时响铃。',
    tags: ['番茄工作法', '自动循环', '今日统计', '提示音'],
    cta: '开始专注',
    hint: '快捷键：空格 开始/暂停 · R 重置本段',
    icon: icon('<circle cx="24" cy="27" r="15" fill="currentColor" fill-opacity=".1"/><circle cx="24" cy="27" r="15"/><path d="M24 12c0-4 2-6 5-7M19 12.5c2 1.5 7 1.5 10 0"/><path d="M24 20v7l4.5 3"/>'),
    main: `<section class="page-card exam-stage focus-stage" id="focus-stage" data-mode="focus" aria-labelledby="focus-heading">
    <h1 class="sr-only" id="focus-heading">番茄专注钟</h1>
    <div class="preset-chips tool-tabs" role="group" aria-label="切换阶段">
      <button type="button" class="preset-chip is-active" data-mode="focus">专注</button>
      <button type="button" class="preset-chip" data-mode="short">短休息</button>
      <button type="button" class="preset-chip" data-mode="long">长休息</button>
    </div>
    <div class="exam-clock-wrap">
      <p class="focus-label" id="focus-label">专注时间</p>
      <div class="exam-digits" id="focus-digits" aria-live="off">25:00</div>
      <div class="exam-progress-track" aria-hidden="true"><div class="exam-progress-bar" id="focus-bar"></div></div>
      <div class="focus-dots" id="focus-dots" aria-label="本轮已完成 0 / 4 个番茄"><i></i><i></i><i></i><i></i></div>
    </div>
    <div class="exam-controls">
      <button type="button" class="exam-btn exam-btn-primary" id="focus-start">开始专注</button>
      <button type="button" class="exam-btn exam-btn-lap" id="focus-skip">跳过这段</button>
      <button type="button" class="exam-btn exam-btn-ghost" id="focus-reset" hidden>重置</button>
    </div>
    <p class="tool-note" id="focus-alert" role="status" aria-live="polite"></p>
    <div class="summary-metrics tool-metrics-3">
      <div class="metric-box"><span class="metric-label">今天完成</span><strong class="metric-value" id="focus-count">0 个番茄</strong></div>
      <div class="metric-box"><span class="metric-label">今天专注</span><strong class="metric-value" id="focus-minutes">0 分钟</strong></div>
      <div class="metric-box"><span class="metric-label">本轮进度</span><strong class="metric-value" id="focus-round">0 / 4</strong></div>
    </div>
    <div class="exam-setup">
      <div class="setup-row">
        <span class="setup-label">专注时长</span>
        <div class="preset-chips tool-tabs" role="group" aria-label="专注时长">
          <button type="button" class="preset-chip is-active" data-min="25">25 分钟</button>
          <button type="button" class="preset-chip" data-min="45">45 分钟</button>
          <button type="button" class="preset-chip" data-min="60">60 分钟</button>
        </div>
      </div>
      <label class="setup-row setup-row-inline tool-check"><span class="setup-label">一段结束后自动开始下一段</span><input type="checkbox" id="focus-auto" checked></label>
      <label class="setup-row setup-row-inline tool-check"><span class="setup-label">结束时播放提示音</span><input type="checkbox" id="focus-bell" checked></label>
    </div>
  </section>`,
  },
  {
    slug: 'word-count',
    title: '字数统计',
    badge: '写作',
    date: '2026-12-08',
    summary: '写作文、申请材料、论文摘要时用：按 Word 的口径统计字数（汉字和中文标点各算 1 字，英文单词和数字各算 1 字），还能设目标字数、估算阅读和朗读时间。',
    tags: ['中英文混排', '目标字数', '阅读时间', '自动保存草稿'],
    cta: '开始统计',
    hint: '草稿只保存在你自己的浏览器里',
    icon: icon('<path d="M13 6h16l8 8v28H13z" fill="currentColor" fill-opacity=".1"/><path d="M13 6h16l8 8v28H13z"/><path d="M29 6v8h8M19 22h12M19 28h12M19 34h7"/>'),
    main: `<section class="page-card exam-stage" aria-labelledby="wc-heading">
    <h1 class="tool-title" id="wc-heading">字数统计</h1>
    <label class="sr-only" for="wc-input">要统计的文字</label>
    <textarea id="wc-input" class="tool-textarea" placeholder="把文字粘贴或输入到这里，下面会实时统计…" spellcheck="false"></textarea>
    <div class="summary-metrics tool-metrics-4" id="wc-metrics">
      <div class="metric-box is-main"><span class="metric-label">字数</span><strong class="metric-value" id="wc-words">0</strong></div>
      <div class="metric-box"><span class="metric-label">汉字</span><strong class="metric-value" id="wc-han">0</strong></div>
      <div class="metric-box"><span class="metric-label">英文单词</span><strong class="metric-value" id="wc-latin">0</strong></div>
      <div class="metric-box"><span class="metric-label">数字</span><strong class="metric-value" id="wc-num">0</strong></div>
      <div class="metric-box"><span class="metric-label">标点</span><strong class="metric-value" id="wc-punct">0</strong></div>
      <div class="metric-box"><span class="metric-label">字符（含空格）</span><strong class="metric-value" id="wc-chars">0</strong></div>
      <div class="metric-box"><span class="metric-label">字符（不含空格）</span><strong class="metric-value" id="wc-chars-ns">0</strong></div>
      <div class="metric-box"><span class="metric-label">段落</span><strong class="metric-value" id="wc-paras">0</strong></div>
    </div>
    <p class="tool-note" id="wc-time">阅读约 0 分钟 · 朗读约 0 分钟</p>
    <div class="exam-setup">
      <div class="setup-row setup-row-inline">
        <label class="setup-label" for="wc-target">目标字数（选填）</label>
        <input type="number" id="wc-target" class="tool-input tool-input-short" min="1" max="1000000" inputmode="numeric" placeholder="例如 800">
      </div>
      <div class="tool-target" id="wc-target-wrap" hidden>
        <div class="exam-progress-track" aria-hidden="true"><div class="exam-progress-bar" id="wc-target-bar"></div></div>
        <p class="tool-note" id="wc-target-text" role="status" aria-live="polite"></p>
      </div>
    </div>
    <div class="exam-controls">
      <button type="button" class="exam-btn exam-btn-lap" id="wc-copy">复制统计结果</button>
      <button type="button" class="exam-btn exam-btn-ghost" id="wc-clear">清空</button>
    </div>
  </section>`,
  },
  {
    slug: 'date-calc',
    title: '倒数日 · 日期计算',
    badge: '生活',
    date: '2026-12-08',
    summary: '离考试、生日、纪念日还有几天？算两个日期之间隔了多少天、几周几个月，或者从某天往后推 N 天是几月几号、星期几。',
    tags: ['倒数日', '日期间隔', '往后推算', '星期几'],
    cta: '算一算',
    hint: '日期按你设备的本地时间计算',
    icon: icon('<rect x="8" y="10" width="32" height="30" rx="4" fill="currentColor" fill-opacity=".1"/><rect x="8" y="10" width="32" height="30" rx="4"/><path d="M8 19h32M17 6v8M31 6v8"/><path d="M18 30l4 4 8-8"/>'),
    main: `<section class="page-card exam-stage" aria-labelledby="dc-heading">
    <h1 class="tool-title" id="dc-heading">倒数日 · 日期计算</h1>
    <div class="exam-setup">
      <div class="setup-row">
        <span class="setup-label">距离某一天</span>
        <div class="tool-row">
          <label class="sr-only" for="dc-target">目标日期</label>
          <input type="date" id="dc-target" class="tool-input">
          <label class="sr-only" for="dc-name">名称</label>
          <input type="text" id="dc-name" class="tool-input" maxlength="20" placeholder="名称，例如：期末考试">
        </div>
      </div>
      <div class="tool-result" id="dc-countdown" role="status" aria-live="polite"></div>
    </div>
    <div class="exam-setup">
      <div class="setup-row">
        <span class="setup-label">两个日期之间</span>
        <div class="tool-row">
          <label class="sr-only" for="dc-from">开始日期</label><input type="date" id="dc-from" class="tool-input">
          <span class="tool-row-sep" aria-hidden="true">→</span>
          <label class="sr-only" for="dc-to">结束日期</label><input type="date" id="dc-to" class="tool-input">
        </div>
        <label class="tool-check-inline"><input type="checkbox" id="dc-inclusive"> 首尾两天都算（比如请假、行程天数）</label>
      </div>
      <div class="tool-result" id="dc-between" role="status" aria-live="polite"></div>
    </div>
    <div class="exam-setup">
      <div class="setup-row">
        <span class="setup-label">从某天往后（或往前）推</span>
        <div class="tool-row">
          <label class="sr-only" for="dc-base">起始日期</label><input type="date" id="dc-base" class="tool-input">
          <label class="sr-only" for="dc-offset">天数</label><input type="number" id="dc-offset" class="tool-input tool-input-short" value="100" min="-100000" max="100000" inputmode="numeric">
          <span class="tool-row-sep">天</span>
        </div>
      </div>
      <div class="tool-result" id="dc-shift" role="status" aria-live="polite"></div>
    </div>
  </section>`,
  },
  {
    slug: 'password',
    title: '密码生成器',
    badge: '安全',
    date: '2026-12-08',
    summary: '用浏览器自带的加密级随机数生成高强度密码或好记的口令，可选长度和字符类型，自动避开容易看错的字符，并估算强度。全程在本地生成，不会上传。',
    tags: ['加密随机数', '可读口令', '强度估算', '一键复制'],
    cta: '生成密码',
    hint: '密码只在你的浏览器里生成，不会发送到任何地方',
    icon: icon('<rect x="10" y="21" width="28" height="20" rx="4" fill="currentColor" fill-opacity=".1"/><rect x="10" y="21" width="28" height="20" rx="4"/><path d="M16 21v-5a8 8 0 0 1 16 0v5M24 29v5"/>'),
    main: `<section class="page-card exam-stage" aria-labelledby="pw-heading">
    <h1 class="tool-title" id="pw-heading">密码生成器</h1>
    <div class="preset-chips tool-tabs" role="group" aria-label="密码类型">
      <button type="button" class="preset-chip is-active" data-kind="random">随机字符</button>
      <button type="button" class="preset-chip" data-kind="words">好记口令</button>
    </div>
    <div class="pw-output-wrap">
      <output class="pw-output" id="pw-output" aria-live="polite"></output>
      <div class="pw-strength" id="pw-strength"><span class="pw-meter"><i id="pw-meter"></i></span><span id="pw-strength-text"></span></div>
    </div>
    <div class="exam-controls">
      <button type="button" class="exam-btn exam-btn-primary" id="pw-copy">复制</button>
      <button type="button" class="exam-btn exam-btn-lap" id="pw-new">换一个</button>
    </div>
    <div class="exam-setup">
      <div class="setup-row">
        <label class="setup-label" for="pw-length"><span id="pw-length-label">长度</span>：<strong id="pw-length-value">16</strong></label>
        <input type="range" id="pw-length" class="tool-range" min="8" max="64" value="16">
      </div>
      <div class="pw-options" id="pw-options">
        <label class="tool-check-inline"><input type="checkbox" id="pw-upper" checked> 大写字母</label>
        <label class="tool-check-inline"><input type="checkbox" id="pw-lower" checked> 小写字母</label>
        <label class="tool-check-inline"><input type="checkbox" id="pw-digit" checked> 数字</label>
        <label class="tool-check-inline"><input type="checkbox" id="pw-symbol" checked> 符号</label>
        <label class="tool-check-inline"><input type="checkbox" id="pw-clear" checked> 避开 0 O l 1 I 等易混字符</label>
      </div>
    </div>
  </section>`,
  },
  {
    slug: 'json',
    title: 'JSON 格式化',
    badge: '开发',
    date: '2026-12-08',
    summary: '把一行挤在一起的 JSON 排成好读的缩进格式，或者压缩成一行；格式不对时指出出错的行和列。数据只在本地处理。',
    tags: ['格式化', '压缩', '错误定位', '键名排序'],
    cta: '打开',
    hint: '快捷键：Ctrl + Enter 格式化',
    icon: icon('<rect x="6" y="8" width="36" height="32" rx="5" fill="currentColor" fill-opacity=".1"/><path d="M19 15c-3 0-4 1.5-4 4v2c0 1.5-1 3-3 3 2 0 3 1.5 3 3v2c0 2.5 1 4 4 4M29 15c3 0 4 1.5 4 4v2c0 1.5 1 3 3 3-2 0-3 1.5-3 3v2c0 2.5-1 4-4 4"/>'),
    main: `<section class="page-card exam-stage" aria-labelledby="js-heading">
    <h1 class="tool-title" id="js-heading">JSON 格式化</h1>
    <label class="sr-only" for="js-input">JSON 内容</label>
    <textarea id="js-input" class="tool-textarea tool-mono" placeholder='把 JSON 粘贴到这里，例如 {"name":"QIYU","tags":["sea","cat"]}' spellcheck="false"></textarea>
    <div class="tool-toolbar">
      <div class="preset-chips tool-tabs tool-tabs-auto" role="group" aria-label="缩进">
        <button type="button" class="preset-chip is-active" data-indent="2">缩进 2</button>
        <button type="button" class="preset-chip" data-indent="4">缩进 4</button>
        <button type="button" class="preset-chip" data-indent="tab">Tab</button>
      </div>
      <label class="tool-check-inline"><input type="checkbox" id="js-sort"> 键名按字母排序</label>
    </div>
    <div class="exam-controls">
      <button type="button" class="exam-btn exam-btn-primary" id="js-format">格式化</button>
      <button type="button" class="exam-btn exam-btn-lap" id="js-minify">压缩成一行</button>
      <button type="button" class="exam-btn exam-btn-ghost" id="js-copy">复制结果</button>
    </div>
    <p class="tool-note" id="js-status" role="status" aria-live="polite"></p>
  </section>`,
  },
  {
    slug: 'picker',
    title: '随机抽签',
    badge: '做决定',
    date: '2026-12-08',
    summary: '中午吃什么、谁先讲、抽几个人上台？每行写一个选项，一键随机抽出一个或几个，可以设成抽过的不再抽；用的是加密级随机数，公平不偏心。',
    tags: ['一键抽取', '多人抽取', '不重复', '公平随机'],
    cta: '去抽签',
    hint: '选项会保存在你的浏览器里，下次打开还在',
    icon: icon('<rect x="9" y="9" width="30" height="30" rx="7" fill="currentColor" fill-opacity=".1"/><rect x="9" y="9" width="30" height="30" rx="7"/><circle cx="18" cy="18" r="1.6" fill="currentColor"/><circle cx="30" cy="18" r="1.6" fill="currentColor"/><circle cx="24" cy="24" r="1.6" fill="currentColor"/><circle cx="18" cy="30" r="1.6" fill="currentColor"/><circle cx="30" cy="30" r="1.6" fill="currentColor"/>'),
    main: `<section class="page-card exam-stage" aria-labelledby="pk-heading">
    <h1 class="tool-title" id="pk-heading">随机抽签</h1>
    <div class="pk-result" id="pk-result" role="status" aria-live="polite"><span class="pk-placeholder">点「抽一下」看看结果</span></div>
    <div class="exam-controls">
      <button type="button" class="exam-btn exam-btn-primary" id="pk-draw">抽一下</button>
      <button type="button" class="exam-btn exam-btn-ghost" id="pk-reset" hidden>重新开始</button>
    </div>
    <div class="exam-setup">
      <div class="setup-row">
        <label class="setup-label" for="pk-input">选项（每行一个）<span class="tool-count" id="pk-count"></span></label>
        <textarea id="pk-input" class="tool-textarea tool-textarea-short" spellcheck="false">火锅
麻辣烫
拉面
盖浇饭
沙拉
饺子</textarea>
      </div>
      <div class="setup-row setup-row-inline">
        <label class="setup-label" for="pk-n">一次抽几个</label>
        <input type="number" id="pk-n" class="tool-input tool-input-short" value="1" min="1" max="100" inputmode="numeric">
      </div>
      <label class="setup-row setup-row-inline tool-check"><span class="setup-label">抽过的不再抽（适合点名）</span><input type="checkbox" id="pk-unique"></label>
      <p class="tool-note tool-note-left" id="pk-history"></p>
    </div>
  </section>`,
  },
].map((t) => ({ ...t, url: `/tools/${t.slug}/` }));
