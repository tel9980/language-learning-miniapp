const theme = require('../../utils/theme')
const family = require('../../utils/family')
const audioCtx = require('../../utils/audio-ctx')
const prompt = require('../../utils/prompt')

Page({
  behaviors: [theme],
  data: { list: [], commentCounts: {}, playingId: '', expandedId: '', comments: [] },
  _player: null,

  onShow() { this.syncTheme(); this.refresh(); family.markCommentsSeen() },
  onHide() { this.stopPlay() },
  onUnload() { this.stopPlay() },

  refresh() {
    const list = family.familyRecordings().map(r => Object.assign({}, r, {
      timeText: this.formatTime(r.createdAt)
    }))
    this.setData({ list })
  },

  formatTime(ts) {
    const d = new Date(ts)
    const p = n => String(n).padStart(2, '0')
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
  },

  play(e) {
    const id = e.currentTarget.dataset.id
    const item = this.data.list.find(x => x.id === id)
    if (!item || !item.filePath) return
    this.stopPlay()
    const that = this
    this._player = audioCtx.create()
    this._player.src = item.filePath
    this._player.onEnded(() => that.setData({ playingId: '' }))
    this._player.onError(() => { wx.showToast({ title: '这条录音可能已过期，请重录', icon: 'none' }); that.setData({ playingId: '' }) })
    this._player.play()
    this.setData({ playingId: id })
  },

  stopPlay() {
    if (this._player) { try { this._player.stop(); this._player.destroy() } catch (e) {} this._player = null }
    this.setData({ playingId: '' })
  },

  comments(e) {
    const id = e.currentTarget.dataset.id
    // 点开/收起内联点评列表（第十六轮）。
    // 以前点评是在 showModal 里拼成一整段文本，弹窗里放不了删除按钮，
    // 所以「写错了想撤回」这件事在界面上根本做不到。
    if (this.data.expandedId === id) { this.setData({ expandedId: '', comments: [] }); return }
    this.setData({ expandedId: id })
    this.loadComments(id)
  },

  loadComments(id) {
    const myId = family.myId()
    const list = family.getComments(id).map(c => Object.assign({}, c, {
      mine: c.profileId === myId,
      timeText: this.formatTime(c.at)
    }))
    this.setData({ comments: list })
  },

  delComment(e) {
    const that = this
    const rid = e.currentTarget.dataset.rid
    const cid = e.currentTarget.dataset.cid
    wx.showModal({
      title: '删除这条点评？',
      content: '删掉后家人都看不到了，不能再恢复。',
      confirmText: '删除',
      confirmColor: '#E24A4A',
      success(res) {
        if (!res.confirm) return
        const ok = family.removeComment(rid, cid)
        if (!ok) { wx.showToast({ title: '只能删自己写的点评', icon: 'none' }); return }
        that.loadComments(rid)
        that.refresh()
        wx.showToast({ title: '已删除', icon: 'none' })
      }
    })
  },

  askComment(id) {
    const that = this
    prompt.askText({
      title: '写点评',
      content: '给这段录音一句鼓励或建议',
      value: '',
      maxLen: 40,
      done(text) {
        family.addComment(id, text)
        that.loadComments(id)
        that.refresh()
        wx.showToast({ title: '已点评', icon: 'none' })
      }
    })
  },

  // 第二十五轮 S25-2：右上角「···」里的「转发」只认 onShareAppMessage ——
  // 以前这个页面没写，转发入口是灰的，用户想分享时没有任何出口。
  onShareAppMessage() {
    return { title: '听听家人的口语练习，还能点评一句', path: '/pages/family-recordings/family-recordings' }
  },
})
