const theme = require('../../utils/theme')
const family = require('../../utils/family')
const nav = require('../../utils/nav') // S22-23：💬 跳录音墙

Page({
  behaviors: [theme],
  data: { rows: [], sortKey: 'todaySpeak' },
  onShow() { this.syncTheme(); this.refresh() },
  refresh() {
    // S22-23：给每行挂上 👏 点赞数 / 💬 收到的点评数（都是本地只读聚合）
    const rows = family.leaderboard().map(function (r) {
      return Object.assign({}, r, {
        cheers: family.cheerCount(r.id),
        comments: family.commentCount(r.id)
      })
    })
    this.setData({ rows: rows })
  },
  setSort(e) {
    const key = e.currentTarget.dataset.key
    const rows = family.leaderboard()
    rows.sort(function (a, b) { return (b[key] - a[key]) || (b.streak - a.streak) })
    rows.forEach(function (r, i) { r.rank = i + 1 })
    this.setData({ rows: rows, sortKey: key })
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
  goComments() {
    family.markCommentsSeen()
    nav.go('/pages/family-recordings/family-recordings')
  },
  // 第二十五轮 S25-2：右上角「···」里的「转发」只认 onShareAppMessage ——
  // 以前这个页面没写，转发入口是灰的，用户想分享时没有任何出口。
  onShareAppMessage() {
    return { title: '和家人一起练外语：谁练了、谁偷懒，一眼看到', path: '/pages/family/family' }
  },
})
