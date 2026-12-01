// 统一跳转：tabBar 页面只能用 wx.switchTab（navigateTo 会静默失败），
// 而 switchTab 又不支持 query 参数，所以用「意图」暂存的方式跨 tab 传参。
const INTENT_KEY = 'lp_nav_intent_v1'

// 意图的有效期（第十四轮）：以前只在「目标页正好取走」时才删，目标页没被打开
// （switchTab 失败、用户中途改主意）时这个意图会永久留着——很久以后用户进那个 tab，
// 会突然跳到一个陌生词，完全没有上下文。超过这个时间就当没说过。
const INTENT_TTL = 60 * 1000
// 「续练」类意图要留久一点（第二十轮）：家长去设置里待了两分钟再回来，
// 想直接练刚才那批重点句，60 秒早过期了 —— 意图没了，人只能自己再翻一遍。
// 这类意图的共同点是有明确目标（focus/due/mode），留 30 分钟也不会「误导」；
// 其余（比如分享进来的单条 intent）保持 60 秒，避免很久以后突然跳走。
const INTENT_TTL_LONG = 30 * 60 * 1000
// C6 只把「续练类」放长：focus（错词重点）与 due（今日待办）都是「我待会儿再练」，
// 20 秒太短，用户切出去回个消息就丢了。
// 转发来的单条（item）与模式切换（mode）不能放长 —— 那种意图是「现在就看这一条」，
// 十分钟后再跳过去会让人莫名其妙（测试「过期意图不能用」守的就是这条）。
const LONG_TTL_KEYS = ['focus', 'due']

function ttlOf(intent) {
  if (!intent) return INTENT_TTL
  for (let i = 0; i < LONG_TTL_KEYS.length; i++) {
    if (intent[LONG_TTL_KEYS[i]]) return INTENT_TTL_LONG
  }
  return INTENT_TTL
}

// 必须在 app.json tabBar.list 里
const TAB_PAGES = [
  'pages/index/index',
  'pages/speak/speak',
  'pages/learn/learn',
  'pages/quiz/quiz',
  'pages/stats/stats'
]

function normalize(url) {
  return String(url || '').split('?')[0].replace(/^\//, '')
}

function isTabPage(url) {
  return TAB_PAGES.indexOf(normalize(url)) >= 0
}

// 跳转。url 可带 ?query（仅非 tabBar 页生效）；intent = { page, ... } 用于跨 tab 传参
function go(url, intent) {
  if (!url) return
  const path = normalize(url)
  if (isTabPage(url)) {
    if (intent) {
      try {
        intent.page = path
        intent.ts = Date.now()
        wx.setStorageSync(INTENT_KEY, intent)
      } catch (e) {
        // 第二十四轮 S24-6：跨 tab 传参丢了，目标页只会停在上次的样子，
        // 用户看到的是「点了没反应」。至少留一条日志，并提示一次保存失败。
        require('./logger').warn('[nav] 跨 tab 意图写不进去', e && e.message)
        try { require('./storage').enqueueHint() } catch (e2) { /* 提示本身失败就算了 */ }
      }
    }
    wx.switchTab({ url: '/' + path })
    return
  }
  wx.navigateTo({ url: url })
}

// 目标页在 onShow 里调用：取走属于自己的意图（只看一次，取完即删）
function takeIntent(page) {
  const key = String(page || '').replace(/^\//, '')
  try {
    const v = wx.getStorageSync(INTENT_KEY)
    if (!v) return null
    const intent = typeof v === 'string' ? JSON.parse(v) : v
    if (!intent) return null
    // 过期的（或者压根不是给我的）顺手清掉，免得一直躺在 storage 里
    if (intent.ts && Date.now() - intent.ts > ttlOf(intent)) {
      wx.removeStorageSync(INTENT_KEY)
      return null
    }
    if (intent.page !== key) return null
    wx.removeStorageSync(INTENT_KEY)
    return intent
  } catch (e) {
    return null
  }
}

// 兼容：不带意图的普通跳转
function to(url) { go(url, null) }

module.exports = { go, to, takeIntent, ttlOf, isTabPage, TAB_PAGES, INTENT_KEY, INTENT_TTL, INTENT_TTL_LONG }
