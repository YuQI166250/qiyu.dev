// 圣诞小惊喜配置文件 —— 改完保存刷新页面即可看到效果

window.GIFT_CONFIG = {
  // 收件人与寄件人称呼（越自然越像平时说话越好）
  recipient: "蕊子",
  sender: "御子",

  // 暗号不写在这里：运行 node scripts/lock-gift-code.mjs 时输入，用来加密下面的支付宝口令。
  // 加密后信封上会出现暗号输入框，输对了才能拆开，口令也才会显示出来。
  passcodeHint: "输入我们的小暗号",

  // 节日过后自动收起：到这个时间后打开礼物页会跳回博客首页，搜索彩蛋也不再触发（北京时间）
  closeAfter: "2027-01-01T00:00:00+08:00",

  // 信封文案
  envelopeStamp: "12.25",
  envelopeTitle: "一份不占地方的圣诞小包裹",
  envelopeSubtitle: "星光、初雪和一点点暖意，都在这封信里等你拆开",
  openHintText: "轻触火漆印章，开启礼物",

  // 可选：天数小标签（如果不想显示，把 startDate 留空 "" 即可）
  startDate: "",
  dateLabel: "认识的第 {days} 天",

  // 第二幕：全屏 3D 圣诞树互动
  treeHint: "轻触圣诞树，把星光点亮",
  treeLitHint: "左右划动可转动视角 · 轻触夜空有星光",
  treeMessage:
    "虽然今天没办法一起出门凑热闹，但还是想把这棵亮晶晶的树和初雪留在你屏幕里。祝你今天顺顺利利、暖暖和和。",
  scrollNextText: "向下滑动 · 还有一杯热饮",

  // 第三幕：压轴「冬日热奶茶基金 + 支付宝口令红包」
  ticketSectionLabel: "对了，还有件更实在的小事",
  ticket: {
    shopName: "冬日限定补给站",
    orderNo: "NO. 1225-WARM",
    itemLabel: "今日份远程投喂",
    itemName: "暖冬热奶茶基金 × 1",
    specNote: "不限品牌与口味 · 记得喝热的",

    // 说明标签（纯展示用，表明这是喝奶茶的基金）
    tags: ["🧋 奶茶自由", "🔥 要喝热的", "🍬 甜度随你", "✨ 想买哪家买哪家"],

    scratchTip: "手指轻轻刮开奖券",

    // 刮开奖券后显示的金额与文案
    amount: "52.0",
    revealBadge: "冬日奶茶基金 · 支付宝红包",
    revealStamp: "已生效",
    revealText: "够买两杯热乎乎的奶茶啦，剩下的自己挑点小甜品",

    // ★ 真实口令不要直接写在这里（仓库公开，谁都能看到）。
    //   运行 node scripts/lock-gift-code.mjs，输入暗号和口令，会自动填好 alipayLocked。
    alipayCode: "",
    alipayLocked: "v1.H3w9gfNOwsPAquzeoUON5vHkfyn1az2JDl7cC8e+YOI2HSsAiZTtM0X7ET9JmC2NyrHjTA==",

    // 红包领完后的纪念版：填了 claimedDate 就不再显示口令和复制按钮，换成下面这几句
    // 想恢复成可以领的样子（比如换了新口令），把 claimedDate 留空 ""
    claimedDate: "2026.12.24 · 平安夜",
    claimedText: "这杯奶茶已经领走啦 ♡",
    claimedNote: "要趁热喝，喝完记得开心一点",

    copyButtonText: "点击复制支付宝红包口令",
    codeTipText: "打开支付宝 → 搜索「口令红包」，粘贴上面的口令就能领"
  },

  // 结尾落款
  footerNote: "圣诞快乐，今天也开心一点。",

  // 结尾彩蛋：刮开奖券后，红包券下面会出现这个按钮，点开会下一场金色的雪并浮出下面这段话
  // 她复制口令、去支付宝领完再回来时，雪也会自动落一次（纪念版没有复制按钮，点按钮看）
  // 用 \n 换行；不想要彩蛋就把 endingMessage 留空 ""
  endingButton: "❄ 看看最后那场雪",
  endingMessage: "谢谢你一直拆到了这里。\n愿这个冬天，\n你手里有热饮，抬头有星光，\n每一天都比昨天更开心一点。"
};
