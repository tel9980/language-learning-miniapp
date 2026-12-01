const theme = require('../../utils/theme')
const audio = require('../../utils/audio')
const storage = require('../../utils/storage')
const { getWords, getLangMeta } = require('../../utils/words')
const pager = require('../../utils/pager')
const practiceTimer = require('../../utils/practice-timer')
const feedback = require('../../utils/feedback')
const kidMode = require('../../utils/kid-mode')
const textFit = require('../../utils/text-fit')
const badges = require('../../utils/badges')
const nav = require('../../utils/nav')

// 第三十四轮：这张表原来直接读 storage.INTERVALS —— 第三十三轮清理死导出时
// 把它从 storage 的 exports 里摘掉了（当时全库扫描漏了 `storage.INTERVALS` 这种写法），
// 结果进错词本必抛 `Cannot read properties of undefined (reading 'length')`，整页白屏。
// 现在表放在本页，且优先用 S24-5 起真正落盘的 intervalDays。
const LEVEL_INTERVALS = [0, 1, 2, 4, 7, 15, 30]
const wrongPick = require('../../utils/wrong-pick')
const reviewFacts = require('../../utils/review-facts')

// 首帧语言名（第十轮）：初始 data 原来写死 langName: '英语'，onShow 才覆盖，
// 学日语的用户每次进页面都会先闪一下「英语」。这里在模块加载时就按当前语种算好。
const _firstLangMeta = getLangMeta(storage.getCurrentLang())

Page({
  behaviors: [theme],
  data: {
    lang: storage.getCurrentLang(),
    langName: _firstLangMeta.name,
    items: [],
    total: 0,
    expandedId: '',
    // 第四十八轮：今天建议先练的几个（列表顶部那条提示用）
    suggestLine: '', suggestIds: [],
    suggestOnly: false,
    tomorrowDue: 0,
    mode: 'list', // list | review
    reviewIndex: 0,
    reviewTotal: 0,
    showAnswer: false,
    current: null,
    longWord: false,
    doneCount: 0,
    clearCelebrate: false,   // S24-25：这一轮把错词清空了才亮
    hasMore: false,
    hasRemaining: false, remainingCount: 0,  // S22-17：完成页「继续重练剩余」
    showUndo: false, undoText: ''            // S34：清错词后的 5 秒撤销条
  },

  // 完整错词表留在实例上，setData 只传当前片段
  _all: null,
  _pager: pager.create(30),

  onLoad() {
    const lang = storage.getCurrentLang()
    this.setData({ lang: lang, langName: getLangMeta(lang).name })
    // 不在 onLoad 里 refresh：首次进入 onShow 紧跟其后，原来错词表要扫两遍
  },

  onShow() {
    this.syncTheme()
    const lang = storage.getCurrentLang()
    if (lang !== this.data.lang) {
      this.setData({ lang: lang, langName: getLangMeta(lang).name })
    }
    if (this.data.mode === 'list') this.refresh()
    // 第九轮：错词本也是练习，计时也要算上
    practiceTimer.start(!!this.data.isKid)
  },

  refresh() {
    const prog = storage.getProgress()
    // 儿童模式也要过滤：错词是本机所有档案共用的（大人做错的四级/考研词
    // lapses 也会大于 0），不过滤就会出现在孩子的错词本里。
    const words = kidMode.allowedWords(getWords(this.data.lang), !!this.data.isKid)
    const items = []
    words.forEach(function (w) {
      const p = prog[w.id]
      if (p && p.lapses > 0) {
        items.push({
          id: w.id, word: w.word, phonetic: w.phonetic,
          meaning: w.meaning, example: w.example, exampleCn: w.exampleCn,
          lapses: p.lapses, level: p.level, leech: !!p.leech,
          // 第四十八轮：判断「该不该今天练」要用到期时间与上次练习时间
          dueAt: p.dueAt || 0, lastAt: p.at || 0,
          // 第五十二轮：把「依据」摊开给用户看（上次什么时候练的、给了哪一档、何时到期）
          facts: reviewFacts.facts(p, Date.now()),
          interval: p.intervalDays != null
            ? Math.round(p.intervalDays)
            : LEVEL_INTERVALS[Math.min(p.level || 0, LEVEL_INTERVALS.length - 1)]
        })
      }
    })
    // 第四十八轮：原来只按「错几次」排，于是「昨天刚错 3 次」永远压着「半个月没碰、错 2 次」。
    // 现在按「逾期天数 + 错误次数」的综合分排，并标出今天建议先练的那几个。
    const ranked = wrongPick.rank(items, Date.now())
    const pk = wrongPick.pick(ranked, Date.now())
    const mark = {}
    pk.ids.forEach(function (id) { mark[id] = true })
    ranked.forEach(function (it) {
      it.suggested = !!mark[it.id]
      it.why = it.suggested ? wrongPick.why(it, Date.now()) : ''
    })
    items.length = 0
    ranked.forEach(function (it) { items.push(it) })
    this._all = items
    this._pager.reset(items.length)
    this.setData({
      items: this._pager.slice(items), total: items.length,
      hasMore: this._pager.hasMore, expandedId: '',
      suggestLine: pk.line, suggestIds: pk.ids
    })
  },

  // 第三十四轮：错词本原来只有「重练答对一次销一格」这一个出口，
  // 错 3 次就要答对 3 次才出本。对「其实看错了 / 这词我早就会」的词，
  // 用户没有别的办法，只能一遍遍重练 —— 错词本因此只涨不落。
  // 这里给三个出口：单个移出、整本清空、5 秒撤销。
  clearItem(e) {
    const id = e.currentTarget.dataset.id
    if (!id) return
    const before = storage.clearLapses(id)
    if (!before) return
    this._undoSnap = { ids: [{ id: id, lapses: before }] }
    this._armUndo('这个词不再计入错词')
    this.refresh()
  },

  clearAll() {
    const total = this.data.total
    if (!total) return
    const that = this
    wx.showModal({
      title: '清空错词本',
      content: '这 ' + total + ' 个词不再计入错词。等级和复习进度都不动；之后再答错还会重新记进来。',
      confirmText: '清空',
      confirmColor: '#C93A3A',
      success: function (res) {
        if (!res.confirm) return
        const snap = storage.clearAllLapses()
        if (!snap.length) return
        that._undoSnap = { ids: snap }
        that._armUndo('错词本已清空')
        that.refresh()
      }
    })
  },

  _armUndo(text) {
    const that = this
    if (this._undoTimer) clearTimeout(this._undoTimer)
    this.setData({ showUndo: true, undoText: text })
    this._undoTimer = setTimeout(function () {
      that._undoTimer = null
      that._undoSnap = null
      that.setData({ showUndo: false })
    }, 5000)
  },

  undoClear() {
    const snap = this._undoSnap
    if (!snap || !snap.ids.length) return
    snap.ids.forEach(function (it) { storage.restoreLapses(it.id, it.lapses) })
    this._undoSnap = null
    if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null }
    this.setData({ showUndo: false })
    this.refresh()
    wx.showToast({ title: '已撤销', icon: 'none' })
  },

  loadMore() {
    if (!this._pager.more()) return
    this.setData({ items: this._pager.slice(this._all || []), hasMore: this._pager.hasMore })
  },

  toggleDetail(e) {
    const id = e.currentTarget.dataset.id
    this.setData({ expandedId: this.data.expandedId === id ? '' : id })
  },

  playWord(e) {
    const word = e.currentTarget.dataset.word
    if (!word) return
    const lang = storage.getCurrentLang()
    if (this._audio && this._audio.destroy) this._audio.destroy()
    this._audio = audio.speak(word, false, { id: e.currentTarget.dataset.id, lang: getLangMeta(lang).voice })
  },

  // 第四十九轮：只练「今天建议先练」的那几个。
  // 不新建队列字段 —— 直接把 items 换成这几个，复习模式本来就按 items 走，
  // 返回列表时 refresh() 会重新拼回完整的列表（否则用户会以为错词少了一半）。
  startSuggested() {
    const picked = (this._all || []).filter(function (it) { return it.suggested })
    if (!picked.length) {
      wx.showToast({ title: '今天没有特别该补的', icon: 'none' })
      return
    }
    this._suggestOnly = true
    this._pager.reset(picked.length)
    this.setData({
      items: picked, total: picked.length, mode: 'review',
      reviewIndex: 0, doneCount: 0, showAnswer: false, clearCelebrate: false
    })
    this.loadCurrent()
  },

  // 第五十轮：两个入口合并成一个。原来「开始重练」（整本）与「只练今天这 5 个」并排，
  // 用户得先分辨差别再决定点哪个；现在只有一个「开始重练」，点开先问练哪一批。
  startReview() {
    if (!this.data.total) return
    const allN = this.data.total
    const suggestN = (this.data.suggestIds || []).length
    const st = require('../../utils/wrong-pick')
    const n3 = st.countFor(3 * 60000, allN)
    const n10 = st.countFor(10 * 60000, allN)
    // 第五十一轮：选项按「你可能有多少时间」排，数字直接写在标签上。
    // 只有一种选择时不再问（多问一句纯属打扰）。
    const opts = []
    if (n3 < allN) opts.push({ kind: 'budget', ms: 3 * 60000, label: '约 3 分钟（' + n3 + ' 个）' })
    if (n10 < allN && n10 !== n3) opts.push({ kind: 'budget', ms: 10 * 60000, label: '约 10 分钟（' + n10 + ' 个）' })
    if (suggestN > 0 && suggestN < allN) opts.push({ kind: 'suggest', label: '今天建议的 ' + suggestN + ' 个' })
    opts.push({ kind: 'all', label: '整本 ' + allN + ' 个' })
    if (opts.length <= 1) { this._startAll(); return }

    const that = this
    wx.showActionSheet({
      itemList: opts.map(function (o) { return o.label }),
      success(res) {
        const o = opts[res.tapIndex]
        if (!o || o.kind === 'all') that._startAll()
        else if (o.kind === 'suggest') that.startSuggested()
        else that._startBudget(o.ms)
      },
      // 被来电/切后台打断也要能进复习，不能出现「点了没反应」
      fail() { that._startAll() }
    })
  },

  // 按时间预算练：列表换成挑出来的那一批，返回列表时 refresh() 复原
  _startBudget(ms) {
    const st = require('../../utils/wrong-pick')
    const plan = st.minutesPlan(ms, this._all, Date.now())
    if (!plan.list.length) { this._startAll(); return }
    this._suggestOnly = false
    this._pager.reset(plan.list.length)
    this.setData({
      items: plan.list, total: plan.list.length, mode: 'review',
      reviewIndex: 0, doneCount: 0, showAnswer: false, clearCelebrate: false, suggestOnly: false
    })
    this.loadCurrent()
  },

  _startAll() {
    this._suggestOnly = false
    if (!this.data.total) return
    this.setData({ mode: 'review', reviewIndex: 0, doneCount: 0, showAnswer: false, clearCelebrate: false, suggestOnly: false })
    this.loadCurrent()
  },

  loadCurrent() {
    const item = this.data.items[this.data.reviewIndex]
    if (!item) { this.finishReview(); return }
    this.setData({
      current: item,
      longWord: textFit.wrongNeedsSmall(item.word),
      showAnswer: false,
      reviewTotal: this.data.items.length
    })
  },

  showAnswer() {
    this.setData({ showAnswer: true })
  },

  grade(e) {
    practiceTimer.touch()
    const q = Number(e.currentTarget.dataset.q)
    const cur = this.data.current
    if (!cur) return
    storage.review(cur.id, q)
    // 错词本里答对（q>=1）就销掉一格，减到 0 这个词就毕业、下次刷新不再出现
    if (q >= 1) storage.clearLapse(cur.id)
    // 第十五轮：答对/答错给一下触觉反馈
    if (q === 0) feedback.warn(); else feedback.success()
    badges.check()
    const next = this.data.reviewIndex + 1
    if (next >= this.data.items.length) {
      this.setData({ doneCount: this.data.items.length })
      this.finishReview()
    } else {
      this.setData({ reviewIndex: next, showAnswer: false })
      this.loadCurrent()
    }
  },

  finishReview() {
    // S22-17：本轮做完后，看还有没有「仍带 lapses」的错词，决定要不要给
    // 「继续重练剩余」出口。答对已 clearLapse 的词自然不再算进来。
    const prog = storage.getProgress()
    const left = (this._all || []).filter(function (it) {
      const p = prog[it.id]
      return p && p.lapses > 0
    }).length
    // S24-25：清掉 3 个以上、且本子一个不剩 —— 这是「清零」的时刻，值得庆祝一下。
    // 只清 1~2 个就放礼花会显得廉价，所以门槛定在 3。
    const doneCount = this.data.doneCount || (this.data.items || []).length
    // 第五十轮：完成页给一句「明天还有 N 个到期」——让用户知道节奏，不用自己猜
    let tomorrowDue = 0
    try {
      const now0 = Date.now()
      const end0 = now0 + 24 * 3600 * 1000
      Object.keys(prog || {}).forEach(function (id) {
        const p = prog[id]
        if (p && typeof p.dueAt === 'number' && p.dueAt > now0 && p.dueAt <= end0) tomorrowDue += 1
      })
    } catch (e) { tomorrowDue = 0 }
    const cleared = doneCount >= 3 && left === 0
    this.setData({
      mode: 'done', hasRemaining: left > 0, remainingCount: left,
      clearCelebrate: cleared,
      // 第四十九轮：只练今日建议的这几个时，完成页换一句更贴合的话
      suggestOnly: !!this._suggestOnly,
      tomorrowDue: tomorrowDue
    })
  },

  // S22-17 完成页出口：去口语页跟读
  goSpeak() { nav.go('/pages/speak/speak') },

  // S22-17 完成页出口：把还没消掉的错词再练一轮（留在错词本，不跳页）
  retrainRemaining() {
    this.refresh()
    this.setData({ mode: 'list' }, () => this.startReview())
  },

  backToList() {
    // 第四十九轮：只练建议的几个时 items 被换成了子集，返回列表必须重新 refresh，
    // 否则列表只剩这几行、错词看起来「少了一大半」
    this._suggestOnly = false
    this.setData({ mode: 'list', expandedId: '', hasRemaining: false, suggestOnly: false }, this.refresh)
  },

  onHide() { practiceTimer.stop() },

  onUnload() {
    practiceTimer.stop()
    if (this._undoTimer) { clearTimeout(this._undoTimer); this._undoTimer = null }
    if (this._audio) {
      this._audio.destroy()
      this._audio = null
    }
  },
  // 第二十五轮 S25-2：右上角「···」里的「转发」只认 onShareAppMessage ——
  // 以前这个页面没写，转发入口是灰的，用户想分享时没有任何出口。
  onShareAppMessage() {
    return { title: '背单词总会忘？我用「语伴」把错词反复练到记住', path: '/pages/wrong/wrong' }
  },
})
