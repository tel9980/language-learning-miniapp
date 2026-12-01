const theme = require('../../utils/theme')
const family = require('../../utils/family')
const nav = require('../../utils/nav') // S22-23：💬 跳录音墙

Page({
  behaviors: [theme],
  data: { rows: [], sortKey: 'todaySpeak' },
  onShow() { this.syncTheme(); this.refresh() },
  // S22-23：给每行挂上 👏 点赞数 / 💬 收到的点评数（都是本地只读聚合）
  // 第三十轮 S30-1：抽成函数，因为 setSort 也得走它 —— 原来只有 refresh 挂这两个字段，
  // 点一下「连续天数」重新从 family.leaderboard() 取数据，👏/💬 的数字就整列消失了。
  _decorate(rows) {
    return (rows || []).map(function (r) {
      return Object.assign({}, r, {
        cheers: family.cheerCount(r.id),
        comments: family.commentCount(r.id)
      })
    })
  },
  refresh() {
    this.setData({ rows: this._decorate(family.leaderboard()) })
  },
  setSort(e) {
    const key = e.currentTarget.dataset.key
    const rows = family.leaderboard()
    rows.sort(function (a, b) { return (b[key] - a[key]) || (b.streak - a.streak) })
    rows.forEach(function (r, i) { r.rank = i + 1 })
    this.setData({ rows: this._decorate(rows), sortKey: key })
  },
  // 第五十三轮：点家人这一行，看他的「近 7 天」（只读，不改对方数据）
  showMember(e) {
    const id = e.currentTarget.dataset.id
    const s = family.memberSummary(id)
    if (!s.ok) {
      wx.showToast({ title: '找不到这个档案', icon: 'none' })
      return
    }
    wx.showModal({
      title: s.name + ' · 近 7 天',
      content: s.line,
      showCancel: false,
      confirmText: '知道了'
    })
  },

  // S22-23：👏 给这位家人点赞，行内数字就地更新
  cheer(e) {
    const id = e.currentTarget.dataset.id
    const n = family.toggleCheer(id)
    const rows = this.data.rows.map(function (r) { return r.id === id ? Object.assign({}, r, { cheers: n }) : r })
    this.setData({ rows: rows })
    wx.showToast({ title: n ? '👏 已点赞' : '已取消点赞', icon: 'none' })
  },
  // S22-23：💬 进录音墙留言；进去即算已读，首页红点随之消失
  // 第三十轮 S30-3：带上这位家人的 id —— 全家七八条录音时，点谁的💬就该先看到谁的，
  // 以前一律推到整面墙，家长还得自己一条条找是谁的。
  goComments(e) {
    family.markCommentsSeen()
    const owner = (e && e.currentTarget && e.currentTarget.dataset) ? (e.currentTarget.dataset.owner || '') : ''
    nav.go('/pages/family-recordings/family-recordings' + (owner ? '?owner=' + encodeURIComponent(owner) : ''))
  },
  // 第二十五轮 S25-2：右上角「···」里的「转发」只认 onShareAppMessage ——
  // 以前这个页面没写，转发入口是灰的，用户想分享时没有任何出口。
  onShareAppMessage() {
    return { title: '和家人一起练外语：谁练了、谁偷懒，一眼看到', path: '/pages/family/family' }
  },
})
