const theme = require('../../utils/theme')
const profile = require('../../utils/profile')
const prompt = require('../../utils/prompt')
const storage = require('../../utils/storage')
const pageTimers = require('../../utils/page-timers')

const MODE_NAMES = { normal: '标准', kid: '儿童', elder: '长辈' }

Page({
  behaviors: [theme],
  data: {
    profiles: [],
    currentId: '',
    modes: [],
    modeNames: MODE_NAMES
  },

  onShow() {
    this.syncTheme()
    this.refresh()
  },
  // 定时器登记（第十一轮）：切换/新增档案后 600ms reLaunch 回首页。
  // 用户在这 600ms 里自己按了返回，原来还会被拽走一次。
  later(fn, ms) { return pageTimers.later(this, fn, ms) },
  onHide() { pageTimers.clear(this) },
  onUnload() { pageTimers.clear(this) },

  noop() {},

  refresh() {
    const cur = profile.current()
    const modes = Object.keys(profile.modes()).map(k => ({ key: k, name: MODE_NAMES[k] || k }))
    const profiles = profile.list().map(p => {
      let stats = {}
      try {
        stats = JSON.parse(wx.getStorageSync(profile.nsKey('lp_stats_v1', p.id)) || '{}')
      } catch (e) {
        // 某个档案的统计表坏掉 / 不存在：当 0 显示，别让档案列表整个白屏
      }
      return Object.assign({}, p, {
        modeName: MODE_NAMES[p.mode] || '标准',
        streak: stats.streak || 0,
        learned: stats.totalLearned || 0,
        isCurrent: p.id === cur
      })
    })
    this.setData({ profiles, currentId: cur, modes })
  },

  choose(e) {
    const that = this
    const id = e.currentTarget.dataset.id
    if (id === this.data.currentId) return
    if (!profile.switchTo(id)) return
    wx.showToast({ title: '已切换档案', icon: 'success' })
    that.later(function () { wx.reLaunch({ url: '/pages/index/index' }) }, 600)
  },

  addProfile() {
    const that = this
    prompt.askText({
      title: '新增档案',
      content: '给家人起个名字（最多 12 个字）',
      value: '',
      maxLen: 12,
      done(name) {
        wx.showActionSheet({
          itemList: ['标准模式', '儿童模式（字更大、只留基础分类）', '长辈模式（超大字）'],
          success(r) {
            const mode = ['normal', 'kid', 'elder'][r.tapIndex] || 'normal'
            const id = profile.add(name, mode)
            profile.switchTo(id)
            wx.showToast({ title: '已创建并切换', icon: 'success' })
            that.later(function () { wx.reLaunch({ url: '/pages/index/index' }) }, 600)
          }
        })
      }
    })
  },

  rename(e) {
    const id = e.currentTarget.dataset.id
    const p = profile.get(id)
    if (!p) return
    const that = this
    prompt.askText({
      title: '重命名档案',
      content: '',
      value: p.name,
      maxLen: 12,
      done(name) {
        profile.rename(id, name)
        that.refresh()
        wx.showToast({ title: '已保存', icon: 'success' })
      }
    })
  },

  // 三个 chip 直接点，不再走 ActionSheet（旧的还写着「字大、简单」，而“简单”并不存在）
  pickMode(e) {
    const id = e.currentTarget.dataset.id
    const mode = e.currentTarget.dataset.mode
    if (!profile.get(id) || !mode) return
    if (profile.get(id).mode === mode) return
    profile.setMode(id, mode)
    this.syncTheme()
    this.refresh()
    wx.showToast({ title: '已设为' + (MODE_NAMES[mode] || '') + '模式', icon: 'none' })
  },

  remove(e) {
    const id = e.currentTarget.dataset.id
    const p = profile.get(id)
    if (!p) return
    const that = this
    wx.showModal({
      title: '删除档案',
      content: '确定删除「' + p.name + '」吗？该档案的进度、统计和录音都会一起删除，无法恢复。',
      confirmText: '删除',
      confirmColor: '#E5484D',
      success(res) {
        if (!res.confirm) return
        const r = profile.remove(id)
        if (!r.ok) { wx.showToast({ title: r.reason, icon: 'none' }); return }
        that.refresh()
        // S30-2：删掉的可能是儿童/长辈模式档案，删完当前档案会切回默认档案 ——
        // 字号与深色要跟着回到默认档案的设置，否则页面还停在已删档案的字号上。
        that.syncTheme()
        wx.showToast({ title: '已删除', icon: 'success' })
      }
    })
  },
  // 第二十五轮 S25-2：右上角「···」里的「转发」只认 onShareAppMessage ——
  // 以前这个页面没写，转发入口是灰的，用户想分享时没有任何出口。
  onShareAppMessage() {
    return { title: '一个手机，全家人的学习进度各算各的', path: '/pages/profiles/profiles' }
  },
})
