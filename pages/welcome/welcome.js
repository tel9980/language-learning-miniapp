// 首次配置向导（第四十六轮）。
//
// 为什么要有这一页：语言和每日目标原来藏在「统计」页最下面，新用户走完第一课
// 都不知道能改；儿童模式更是只在「家人档案」里才能设。第一次打开的人根本不知道
// 这个 app 支持四门语言 —— 他们只会按默认的英语学下去，然后对着日语词库发愣。
//
// 三条设计原则：
//   1. 最多三步，每步一个决定，不填表；
//   2. 随时能跳过 —— 跳过等于「用默认设置」，不是「没配好」（写 onboarded，不再弹）；
//   3. 只在真的没有学习痕迹时出现（老用户升级后不会被挡住去路）。
const storage = require('../../utils/storage')
const profile = require('../../utils/profile')
const { LANGS, LANG_KEYS } = require('../../utils/lang')
const theme = require('../../utils/theme')
const feedback = require('../../utils/feedback')

const GOALS = [
  { n: 10, tip: '3 分钟，通勤路上就能做完' },
  { n: 20, tip: '约 6 分钟，最省力的节奏' },
  { n: 30, tip: '约 10 分钟，想快一点' },
  { n: 40, tip: '约 13 分钟，赶考试用' }
]

Page({
  behaviors: [theme],
  data: {
    step: 0,
    total: 3,
    langs: [],
    lang: 'en',
    goals: GOALS,
    goal: 20,
    modepick: '',       // 'adult' | 'kid'
    langName: ''
  },

  onLoad() {
    const s = storage.getSettings()
    const cur = s.lang || 'en'
    const langs = LANG_KEYS.map(function (k) {
      return { key: k, flag: LANGS[k].flag, name: LANGS[k].name }
    })
    this.setData({
      langs: langs,
      lang: cur,
      langName: (LANGS[cur] || LANGS.en).name,
      goal: s.dailyGoal || 20
    })
  },

  onShow() { this.syncTheme() },

  pickLang(e) {
    const k = e.currentTarget.dataset.key
    if (!LANGS[k]) return
    feedback.tap()
    this.setData({ lang: k, langName: LANGS[k].name })
  },

  pickGoal(e) {
    const n = Number(e.currentTarget.dataset.n)
    if (!n) return
    feedback.tap()
    this.setData({ goal: n })
  },

  pickMode(e) {
    const m = e.currentTarget.dataset.mode
    if (m !== 'adult' && m !== 'kid') return
    feedback.tap()
    this.setData({ modepick: m })
  },

  next() {
    if (this.data.step < this.data.total - 1) {
      this.setData({ step: this.data.step + 1 })
      return
    }
    this.finish()
  },

  prev() {
    if (this.data.step > 0) this.setData({ step: this.data.step - 1 })
  },

  // 跳过：用当前默认值收尾，但**记成已完成** —— 否则每次打开都弹，比不弹更烦
  skip() {
    storage.setOnboarded(true)
    wx.switchTab({ url: '/pages/learn/learn' })
  },

  finish() {
    const d = this.data
    storage.setLang(d.lang)
    storage.setDailyGoal(d.goal)
    if (d.modepick === 'kid') {
      // setMode 会顺手 applyMode（字号/深色跟着切换），失败也不挡流程
      try { profile.setMode(profile.current(), 'kid') } catch (e) { /* 家庭成员模式设不上就用默认 */ }
    } else if (d.modepick === 'adult') {
      // 第四十八轮修正：档案模式的合法值是 normal / kid / elder，没有 'adult'。
      // 传 'adult' 会静默返回 false —— 儿童档案选「我自己」时切不回来，而且不报错。
      try { profile.setMode(profile.current(), 'normal') } catch (e) { /* 同上 */ }
    }
    storage.setOnboarded(true)
    wx.showToast({ title: '开始吧：' + (LANGS[d.lang] || LANGS.en).name + ' · 每天 ' + d.goal + ' 个', icon: 'none' })
    wx.switchTab({ url: '/pages/learn/learn' })
  },

  // 第二十五轮起的规矩：每个页面都要有转发出口，否则右上角「···」里的转发是灰的
  onShareAppMessage() {
    return {
      title: '语伴：英语 / 日语 / 韩语 / 越南语，每天 5 分钟',
      path: '/pages/index/index'
    }
  }
})
