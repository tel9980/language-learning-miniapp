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

const INTERVALS = storage.INTERVALS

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
    mode: 'list', // list | review
    reviewIndex: 0,
    reviewTotal: 0,
    showAnswer: false,
    current: null,
    longWord: false,
    doneCount: 0,
    clearCelebrate: false,   // S24-25：这一轮把错词清空了才亮
    hasMore: false,
    hasRemaining: false, remainingCount: 0   // S22-17：完成页「继续重练剩余」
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
          interval: INTERVALS[Math.min(p.level, INTERVALS.length - 1)]
        })
      }
    })
    items.sort(function (a, b) { return b.lapses - a.lapses })
    this._all = items
    this._pager.reset(items.length)
    this.setData({
      items: this._pager.slice(items), total: items.length,
      hasMore: this._pager.hasMore, expandedId: ''
    })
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

  startReview() {
    if (!this.data.total) return
    this.setData({ mode: 'review', reviewIndex: 0, doneCount: 0, showAnswer: false, clearCelebrate: false })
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
    const cleared = doneCount >= 3 && left === 0
    this.setData({
      mode: 'done', hasRemaining: left > 0, remainingCount: left,
      clearCelebrate: cleared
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
    this.setData({ mode: 'list', expandedId: '', hasRemaining: false }, this.refresh)
  },

  onHide() { practiceTimer.stop() },

  onUnload() {
    practiceTimer.stop()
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
