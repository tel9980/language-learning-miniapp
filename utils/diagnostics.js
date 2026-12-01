// 诊断信息一键复制（第二十六轮 S26-6）
//
// 背景：用户报「卡住了 / 白屏 / 导入失败」时，能给的只有一句描述。
// 版本号、词库版本、机型、基础库、最近几条错误 —— 这些都在本机，
// 但用户不知道去哪看，也没法截图截全。所以做成「一个按钮 → 一段文本」，
// 粘给开发者就能定位，不用来回问。
//
// 只放「不含隐私」的东西：不取 openid、不取手机号、不取任何词表内容。

const logger = require('./logger')

function safe(fn, dflt) {
  try {
    const v = fn()
    return v === undefined || v === null ? dflt : v
  } catch (e) {
    return dflt
  }
}

// 小程序版本信息（开发版 / 体验版 / 正式版 + 版本号）
function appInfo() {
  const info = safe(function () {
    return typeof wx.getAccountInfoSync === 'function' ? wx.getAccountInfoSync() : null
  }, null)
  const mp = info && info.miniProgram ? info.miniProgram : {}
  return {
    env: mp.envVersion || 'unknown',
    version: mp.version || '',
    appId: mp.appId || ''
  }
}

function deviceInfo() {
  const s = safe(function () { return wx.getSystemInfoSync() }, {}) || {}
  return {
    brand: s.brand || '',
    model: s.model || '',
    system: s.system || '',
    sdk: s.SDKVersion || '',
    wx: s.version || '',
    screen: (s.windowWidth || 0) + 'x' + (s.windowHeight || 0),
    pixelRatio: s.pixelRatio || 0
  }
}

// 拼一段可以直接粘给人看的文本。storage / onlineData 通过参数传进来，
// 避免本模块反向依赖它们（也方便单测喂假数据）。
function report(storage, onlineData) {
  const st = storage || {}
  const od = onlineData || {}
  const app = appInfo()
  const dev = deviceInfo()
  const settings = safe(function () { return st.getSettings() }, {}) || {}
  const prog = safe(function () { return st.getProgress() }, {}) || {}
  const ids = Object.keys(prog)
  let leech = 0
  let wrong = 0
  ids.forEach(function (id) {
    const p = prog[id] || {}
    if (p.leech) leech += 1
    if ((p.lapses || 0) > 0) wrong += 1
  })
  const cache = safe(function () { return od.getCache ? od.getCache() : null }, null)
  const dataVersion = (cache && cache.data && cache.data.version) || ''
  const today = safe(function () { return st.getToday() }, {}) || {}

  const lines = []
  lines.push('【语伴 · 诊断信息】')
  lines.push('小程序：' + app.env + (app.version ? ' ' + app.version : '') + (app.appId ? ' (' + app.appId + ')' : ''))
  lines.push('设备：' + [dev.brand, dev.model, dev.system].filter(Boolean).join(' / '))
  lines.push('基础库：' + dev.sdk + ' · 微信 ' + dev.wx + ' · 窗口 ' + dev.screen + ' @' + dev.pixelRatio + 'x')
  lines.push('语种：' + (settings.lang || '') + ' · 每日目标 ' + (settings.dailyGoal || 0))
  lines.push('进度：' + ids.length + ' 个词有记录（错词 ' + wrong + ' / 顽固词 ' + leech + '）')
  lines.push('今日：新学 ' + (today.learned || 0) + ' / 复习 ' + (today.reviewed || 0))
  lines.push('词库版本：' + (dataVersion || '内置'))
  lines.push('日志（最近 ' + logger.recent().length + ' 条）：')
  // 第四十三轮：错误单独计数 —— 降级类的 warn 再多，也不会把 error 挤掉，
  // 所以「错误 N 条」这句话在有噪音的情况下依然可信。
  lines.push('错误：' + (typeof logger.errorCount === 'function' ? logger.errorCount() : 0) + ' 条（error 不会被降级日志挤掉）')
  const rec = logger.recent()
  if (!rec.length) lines.push('  （没有记录）')
  for (let i = 0; i < rec.length; i++) lines.push('  ' + rec[i])
  return lines.join('\n')
}

module.exports = { report }
