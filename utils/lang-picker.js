// 语种切换面板（第二十四轮 S24-32）
//
// 为什么收进来：切语种原来只在首页有一个入口（index.js switchLang 的 ActionSheet），
// 口语页只有一处跨语种兜底。用户在测验页/学习页/查词页想换语言，只能先退回首页 ——
// 而这些页面上都明明白白写着当前语种名（「英语 · 分类」），看着像能点，其实点不动。
//
// 照 utils/mode-picker.js 的模式做：逻辑一份，页面只管在 langName 上挂 bindtap。
const storage = require('./storage')
const logger = require('./logger')
const { LANG_KEYS, getLangMeta } = require('./lang')

// items 里当前语种打勾（和首页原来那份一致）
function labels() {
  const cur = storage.getCurrentLang()
  return LANG_KEYS.map(function (k) {
    const m = getLangMeta(k) || {}
    return (k === cur ? '✓ ' : '') + (m.flag || '') + ' ' + (m.name || k)
  })
}

// done(lang) 在切换成功后回调；页面自己决定刷新哪块（不用重建整页时传这个）
function pick(done) {
  const cur = storage.getCurrentLang()
  const keys = LANG_KEYS
  wx.showActionSheet({
    itemList: labels(),
    success(res) {
      const next = keys[res.tapIndex]
      if (!next || next === cur) return
      storage.setLang(next)
      const meta = getLangMeta(next) || {}
      wx.showToast({ title: '已切换到 ' + (meta.name || next), icon: 'none' })
      if (done) {
        done(next)
        return
      }
      // 没给回调就重建当前页：词库、分类、句子全换了，局部刷新容易漏。
      // 延迟 400ms 让 toast 先露个面（和 mode-picker 一样）。
      let url = '/pages/index/index'
      try {
        const pages = getCurrentPages()
        const last = pages[pages.length - 1]
        if (last && last.route) url = '/' + last.route
      } catch (e) { logger.warn('[lang-picker] 取当前页面失败，回首页重建', e) }
      setTimeout(function () {
        try { wx.reLaunch({ url: url }) } catch (e) { logger.warn('[lang-picker] 重建页面失败', e) }
      }, 400)
    },
    fail(err) {
      // 用户点了取消会走 fail（errMsg 含 cancel），不是错误，不用记
      if (err && /cancel/.test(err.errMsg || '')) return
      logger.warn('[lang-picker] 打开语种面板失败', err)
    }
  })
}

module.exports = { pick: pick, labels: labels, LANG_KEYS: LANG_KEYS }
