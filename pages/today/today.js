// 今日待练：把 FSRS 到期词、口语重点项、错词本合成一个清单，每天打开就知道练什么。
const shareCopy = require('../../utils/share-copy')
const theme = require('../../utils/theme')
const nav = require('../../utils/nav')
const storage = require('../../utils/storage')
const { getLangMeta } = require('../../utils/words')
const audio = require('../../utils/audio')
const pager = require('../../utils/pager')
// 儿童模式：待练清单要按适龄分类过滤（b78fd89 漏了这一行，导致整页 ReferenceError）
const kidMode = require('../../utils/kid-mode')
const practiceTimer = require('../../utils/practice-timer')
// 今日待练清单的唯一来源（第十五轮）：首页徽标也读它，两个数字不会再分叉
const todo = require('../../utils/todo')
const feedback = require('../../utils/feedback')
const speaking = require('../../utils/speaking')
const sentenceProgress = require('../../utils/sentence-progress')

// 首帧语言名（第十轮）：初始 data 原来写死 langName: '英语'，onShow 才覆盖，
// 学日语的用户每次进页面都会先闪一下「英语」。这里在模块加载时就按当前语种算好。
const _firstLangMeta = getLangMeta(storage.getCurrentLang())

Page({
  behaviors: [theme],
  data: {
    lang: storage.getCurrentLang(), langName: _firstLangMeta.name,
    items: [], total: 0,
    dueCount: 0, focusCount: 0, wrongCount: 0, sentDueCount: 0,
    // 第二十九轮：allDone 之外还需要知道「有没有开始过」，否则新用户一进来
    // 就是 🎉「今天全部完成！」（其实一个词都没学）
    allDone: false, started: false, hasMore: false,
    showUndo: false                 // S22-21：「✓ 会了」误触后的撤销条
  },

  // 完整清单留在实例上，setData 只传当前该渲染的片段（大清单不卡）
  _all: null,
  _pager: pager.create(30),

  onLoad() {
    const lang = storage.getCurrentLang()
    this.setData({ lang: lang, langName: getLangMeta(lang).name })
  },
  onShow() {
    this.syncTheme()
    const lang = storage.getCurrentLang()
    if (lang !== this.data.lang) this.setData({ lang: lang, langName: getLangMeta(lang).name })
    this.refresh()
    // 第九轮：儿童练习时长原来只统计口语/学习/测验三页，今日待练漏了，
    // 孩子一晚上都在这里点听，家长却看到「今天练了 0 分钟」。
    practiceTimer.start(!!this.data.isKid)
  },

  refresh() {
    // 第十五轮：清单原来是在这里现算的，首页为了显示徽标自己另算了一遍（只数到期词），
    // 两个数字对不上。现在统一走 utils/todo.js，首页的徽标也是它给的。
    const r = todo.build(this.data.lang, kidMode.isKidOf(this))
    this._all = r.items
    this._pager.reset(r.items.length)
    this.setData({
      items: this._pager.slice(r.items), total: r.total, hasMore: this._pager.hasMore,
      // S31-1：到期词在清单里封顶 40 行，但「待复习」这个数字要报真实总量
      dueCount: r.dueTotal != null ? r.dueTotal : r.dueCount, focusCount: r.focusCount, wrongCount: r.wrongCount,
      sentDueCount: r.sentDueCount,
      allDone: r.allDone, started: r.started
    })
  },

  // 清单里直接听一条：以前看到想听的内容必须跳去对应练习页才能听。
  // 带上素材 id 是为了让日语素材走随包离线音频（0 请求、断网可用）。
  playItem(e) {
    practiceTimer.touch()
    const ds = e.currentTarget.dataset
    const text = ds.text
    if (!text || !String(text).trim()) return
    this.stopPlay()
    this._player = audio.speak(text, false, {
      id: ds.id,
      lang: getLangMeta(this.data.lang).voice,
      onError() { wx.showToast({ title: '这句暂时读不出来，点一下再试', icon: 'none' }) }
    })
  },
  // 清单里直接标「会了」：按「记得」评一次，推到最远间隔，这条就不再出现在待练里。
  // 第二十轮：原来只认 due（单词），口语重点和到期句子必须在子页里练完一整轮才能消掉 ——
  // 「我在别处已经练过了，就想在这儿划掉」没有出口。现在三类都能就地标。
  knownItem(e) {
    practiceTimer.touch()
    const ds = e.currentTarget.dataset
    const type = ds.type
    // S24-3：清单里的行有一半是用合成 id 造出来的（'s_st_001' / 'f_en_001' / 'w_en_001' / 's_more'），
    // 真词条藏在 sayId 里。原来直接拿 ds.id 写库 → 进度表里凭空长出 level 5、dueAt +180 天的假词：
    // 已掌握数虚增、knownIds 被灌满、错词本清不掉，真词条反而一直没被标。
    const id = ds.sayId || ds.id
    if (!id) return
    // 溢出占位行（'还有 N 条到期句子'）不对应任何词条，没有进度可写。
    // 以前它也有「✓ 会了」，点下去就是往进度表里写 id 为 's_more' 的假词。
    // 现在这行的按钮已在 wxml 里去掉；这里再拦一道，给个明确的去向而不是静默失败。
    if (type === 'sentmore' || id === 's_more') {
      wx.showToast({ title: '句子要点进去练', icon: 'none' })
      return
    }
    // S22-21：标记前先留一份旧进度快照，误触时 undo 能原样恢复。
    const snap = {
      id: id, type: type,
      word: (storage.progressPeek || storage.getProgress)()[id] ? Object.assign({}, (storage.progressPeek || storage.getProgress)()[id]) : null,
      sent: (type === 'sent' || type === 'sentmore') ? sentenceProgress.get(id) : null,
      focus: type === 'focus' ? speaking.getRecords()[id] : null,
      focusFlag: type === 'focus' ? !!(speaking.getFocus()[id] > 0) : false
    }
    if (type === 'focus') {
      // 说流利了（q>=1）会把它移出重点清单，正是这里要的效果
      speaking.record(id, 2, 90)
    } else if (type === 'sent' || type === 'sentmore') {
      // 句子走自己的调度表；同一天重复标不会把间隔一下推到 30 天（见 sentence-progress）
      sentenceProgress.review(id, 3, 'today')
    } else {
      storage.review(id, 5)
    }
    feedback.success()
    storage.flushAll()
    wx.showToast({ title: '已标记会了', icon: 'success' })
    this._undoSnap = snap
    this.setData({ showUndo: true })
    if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null }
    this._undoTimer = setTimeout(() => {
      this._undoTimer = null
      this.setData({ showUndo: false })
    }, 5000)
    this.refresh()
  },

  // S22-21：撤销刚才的「✓ 会了」，把进度原样写回（含单词/句子/口语重点三张表）
  undoKnown() {
    const s = this._undoSnap
    if (!s) return
    if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null }
    if (s.type === 'focus') {
      const records = speaking.getRecords()
      const focus = speaking.getFocus()
      if (s.focus) records[s.id] = Object.assign({}, s.focus)
      else delete records[s.id]
      if (s.focusFlag) focus[s.id] = Math.max(1, focus[s.id] || 0)
      else delete focus[s.id]
      // speaking 没暴露单表 write，用 importData 整表回写（focus/records 是权威表）
      const d = speaking.exportData()
      d.records = records
      d.focus = focus
      speaking.importData(d)
    } else if (s.type === 'sent' || s.type === 'sentmore') {
      const all = sentenceProgress.all()
      if (s.sent) all[s.id] = Object.assign({}, s.sent)
      else delete all[s.id]
      sentenceProgress.replaceAll(all)
    } else {
      // S24-12：只回写这一个词所在的分片。以前是整表克隆 + 八片全写
      // （8 次同步写、31.6KB），撤销比评一次分还贵。
      storage.setProgressItem(s.id, s.word || null)
    }
    storage.flushAll()
    this._undoSnap = null
    this.setData({ showUndo: false })
    wx.showToast({ title: '已撤销', icon: 'none' })
    this.refresh()
  },
  stopPlay() {
    if (this._player) { try { this._player.destroy() } catch (e) {
      // 播放器可能已被系统回收（切页/自动释放）：停下或销毁失败不影响后续
    } this._player = null }
  },
  onHide() { this.stopPlay(); practiceTimer.stop(); this.clearUndoTimer() },
  onUnload() { this.stopPlay(); practiceTimer.stop(); this.clearUndoTimer() },
  clearUndoTimer() { if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null } },

  loadMore() {
    if (!this._pager.more()) return
    this.setData({
      items: this._pager.slice(this._all || []),
      hasMore: this._pager.hasMore
    })
  },

  // 点单项跳到对应练习页（tabBar 页走 switchTab + 意图传参）
  goItem(e) {
    const type = e.currentTarget.dataset.type
    // S31-1：到期词封顶后多出来的那一行，点它要去「待复习」，不能掉到最后那行的错词本
    if (type === 'due' || type === 'duemore') return this.goLearn()
    if (type === 'focus') return this.goSpeak()
    if (type === 'sent' || type === 'sentmore') return this.goSpeakDue()
    nav.go('/pages/wrong/wrong')
  },
  goLearn() { nav.go('/pages/learn/learn', { mode: 'due' }) },
  goSpeak() { nav.go('/pages/speak/speak', { focus: 1 }) },
  goSpeakDue() { nav.go('/pages/speak/speak', { due: 1 }) },
  goWrong() { nav.go('/pages/wrong/wrong') },
  onShareAppMessage() {
    const st = storage.getStats() || {}
    const lang = storage.getCurrentLang()
    return { title: shareCopy.title({ lang: lang, streak: st.streak, mastered: storage.getMasteredCount(lang) }), path: '/pages/today/today' }
  },
})
