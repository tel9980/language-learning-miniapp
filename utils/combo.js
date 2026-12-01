// 连对反馈（S22-13）：单词学习 / 测验 / 听写三页共用一套 Combo 口径。
// 之前只有学习页有「🔥 N 连对」，测验和听写答对了安静得像没点上。
// 纯本机计数，按当前页面生命周期存在，不落盘、不上传。
// 用法：combo.bump(page, right) 返回当前连对数；page.setData({ combo }) 由调用方做，
// 这样每页可以把提示条放在自己布局里，不必强行统一 wxml。

function bump(page, right) {
  const n = right ? ((page._combo || 0) + 1) : 0
  page._combo = n
  // 5 的倍数给一次轻提示；shaking 靠各页的红/绿文案，不靠震动强度
  if (n > 0 && n % 5 === 0) {
    try { wx.showToast({ title: n + ' 连对！手感正好 🔥', icon: 'none' }) } catch (e) {
      // toast 弹不出来（页面正在切换）不影响连对计数
    }
  }
  return n >= 2 ? n : 0
}

function reset(page) { page._combo = 0 }

module.exports = { bump, reset }
