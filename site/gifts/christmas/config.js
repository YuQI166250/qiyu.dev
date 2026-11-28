// 圣诞小惊喜配置文件 —— 改完保存刷新页面即可看到效果

window.GIFT_CONFIG = {
  // 收件人与寄件人称呼（越自然越像平时说话越好）
  recipient: "蕊子",
  sender: "御子",

  // 可选：打开暗号（留空 "" 则不用输密码；需要时填暗号即可开启输入门禁）
  passcode: "",
  passcodeHint: "输入我们的小暗号",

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

    // ★ 重点：把你准备好的【支付宝口令红包码】填在这里（发给她之前记得换成真实口令！）
    alipayCode: "请在config.js填入支付宝口令",
    copyButtonText: "点击复制支付宝红包口令",
    codeTipText: "打开支付宝 → 搜索「红包」粘贴上面口令就能领"
  },

  // 结尾落款
  footerNote: "圣诞快乐，今天也开心一点。"
};
