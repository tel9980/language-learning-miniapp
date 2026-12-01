const theme = require('../../utils/theme')
const shareCopy = require('../../utils/share-copy')
const storage = require('../../utils/storage')
const { getWords } = require('../../utils/words')
const quiz = require('../../utils/quiz')
const sentences = require('../../utils/sentences')
const sentenceProgress = require('../../utils/sentence-progress')
const practiceTimer = require('../../utils/practice-timer')
const feedback = require('../../utils/feedback')
const comboUtil = require('../../utils/combo')
const kidMode = require('../../utils/kid-mode')
const badges = require('../../utils/badges')
const aiQuiz = require('../../utils/ai-quiz')
const nav = require('../../utils/nav')
const net = require('../../utils/net')
const audio = require('../../utils/audio')
const logger = require('../../utils/logger')

Page({
  behaviors: [theme],
  data: {
    queue: [], index: 0, total: 10, current: null,
    selected: '', spellInput: '', revealed: false, isRight: false,
    correctCount: 0, wrongCount: 0, finished: false, accuracy: 0,
    progress: 0, indexLetters: ['A', 'B', 'C', 'D'], learnedCount: 0,
    combo: 0,               // S22-13 连对（与学习页/听写页共用 utils/combo.js）
    lastDelta: null,        // S22-13 结果页「比上次多对 N 题」
    aiQuiz: false,          // 本次是否愿意混 AI 动态题（用户主动点，尊重隐私）
    aiBusy: false,
    aiTip: '',              // AI 出题失败时的降级说明
    // 答错的题按原样留一份，结果页可以「重做错的这 N 题」。
    // 注意这跟「进错词本」是两件事：错词已经在 record() 里写回复习计划了，
    // 这里只是把刚才那几道题再摆一遍，让人当场把它纠正过来（短时记忆窗口内重练最有效）。
    wrongList: [],
    wrongSentCount: 0
  },
  onShow() {
    this._dead = false
    // 让右上角菜单里出现「分享到朋友圈」（第十轮）
    if (typeof wx.showShareMenu === 'function') {
      wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] })
    }
    this.syncTheme()
    // 儿童模式统计练习时长（15 / 30 分钟休息提醒），只计前台时间
    practiceTimer.start(this.data.isKid)
    // 做了一半就接着做：以前每次 onShow 都 buildQuiz() 重新随机 10 题，
    // 做完 9 题切去查词页再回来，题目全换成新的，等于白做。
    // 但「接着做」只在模式没变时成立：切到儿童模式后，上一轮排好的成年题
    // 不能再继续考，必须按新范围重出一套。
    // 语种也要算进「接着做」的条件（第十二轮）：以前只看 isKid，
    // 做到第 5 题切到日语再回来，还是那 10 道英语题。
    const lang = storage.getCurrentLang()
    if (this.data.queue.length && !this.data.finished &&
        this._quizKid === !!this.data.isKid && this._quizLang === lang) { this._speakIfHear(); return }
    this.buildQuiz()
  },
  onHide() { this._dead = true; aiQuiz.abortAll(); practiceTimer.stop(); storage.flushAll() },
  onUnload() { this._dead = true; aiQuiz.abortAll(); practiceTimer.stop(); storage.flushAll() },
  _alive() { return !this._dead },
  buildQuiz() {
    const lang = storage.getCurrentLang()
    // 记下这套题是按哪种模式 + 哪个语种出的（见 onShow 的「接着做」判断）
    this._quizKid = !!this.data.isKid
    this._quizLang = lang
    const self = this
    // 每次组题（含 toggleAiQuiz / restart）作废旧请求：旧题回填到新一局会串题。
    const seq = (this._buildSeq || 0) + 1
    this._buildSeq = seq
    this._buildLocalQuiz()
    // AI 动态题：只替换「今天到期的词」出的题，不动句子题和本地兜底。
    // 用户主动点才联网（尊重隐私）；没网/限流时本地题原样继续，不打断练习。
    if (this.data.aiQuiz && aiQuiz.enabled() && net.isOnline()) {
      this.setData({ aiBusy: true })
      const dueWords = (this._dueWords || []).slice(0, aiQuiz.MAX_WORDS)
      aiQuiz.generate({ lang: lang, words: dueWords }).then(function (res) {
        // S22-3：卸载/切后台、或中途重新组题后，旧请求结果一律丢弃
        if (seq !== self._buildSeq || !self._alive()) return
        if (!res.ok || !res.items || !res.items.length) {
          self.setData({ aiBusy: false, aiTip: aiQuiz.explain(res.error || '') })
          return
        }
        const local = self.data.queue.slice()
        const replaceable = local.map(function (q, idx) { return { q: q, idx: idx } })
          .filter(function (e) { return e.q && e.q.kind !== 'sentence' && e.q.kind !== 'ai' })
        let replaced = 0
        res.items.forEach(function (aiq) {
          if (replaced >= replaceable.length) return
          // 只替换到期词对应的本地题；AI 题本身也可能 answer 不在到期词里，保守起见按位置换
          const e = replaceable[replaced]
          if (!e) return
          local[e.idx] = aiq
          replaced++
        })
        const idx = Math.min(self.data.index, Math.max(0, local.length - 1))
        self.setData({
          queue: local, current: local[idx] || null, index: idx, aiBusy: false, aiTip: '',
          learnedCount: local.filter(function (q) { return q && q.learned }).length
        })
      })
    }
  },
  _buildLocalQuiz() {
    const lang = storage.getCurrentLang()
    // 儿童模式不考四级/六级/考研/财务/工作/科技那些词，出题范围跟学习页保持一致
    const all = kidMode.allowedWords(getWords(lang), this.data.isKid)
    const prog = storage.getProgress()
    const now = Date.now()
    // 句子题占 3 题（有句子素材时才出），其余是单词题：
    // 以前测验只考单词，练过的句子永远不会被考。
    const sentAll = sentences.getAllItems(lang)
    const sentProg = sentenceProgress.all()
    const SENT_Q = sentAll.length >= 4 ? 3 : 0
    const pickedSent = SENT_Q ? quiz.pickSentences(sentAll, sentProg, now, SENT_Q) : []
    const sentQueue = quiz.buildSentenceItems(pickedSent, sentAll, sentProg)
    // 优先考「今天到期的词」，其次学过没到期的，最后才是没学过的新词
    // （组题规则在 utils/quiz.js，有单元测试兜着）
    const picked = quiz.pickWords(all, prog, now, 10 - sentQueue.length)
    // 给 AI 动态题留一份到期词清单（词组题在 utils/quiz.js 里按 due 优先）
    // 必须带 id —— normalize 要把它写回 sourceId，答完才知道复习哪个真词。
    this._dueWords = picked.map(function (p) {
      return { id: p.id, word: p.word || p.text, meaning: p.meaning || p.cn || '' }
    })
    // 句子题混在单词题中间，别让它们全堆在开头或结尾
    const queue = quiz.shuffle(quiz.buildItems(picked, all, prog).concat(sentQueue))
    // 结果页要用：这组题里有多少是「学过的内容」（答完会写回复习计划）
    const learnedCount = queue.filter(q => q.learned).length
    this.setData({
      queue, total: queue.length, index: 0, current: queue[0] || null,
      selected: '', spellInput: '', revealed: false, isRight: false,
      correctCount: 0, wrongCount: 0, finished: false, accuracy: 0, progress: 0,
      learnedCount, wrongList: [], wrongSentCount: 0
    })
    this._speakIfHear()
  },
  // S24-24 听音辨义题：题目不给单词，进题就把单词念出来。
  // 放在 setData 回调之后调用（这里 setData 是同步落 data 的），
  // 这样切题、重做错题、接着做都能走到同一处，不用在每个入口各写一遍。
  _speakIfHear() {
    const cur = this.data.current
    if (!cur || cur.type !== 'hear' || !cur.speakText) return
    try {
      audio.speak(cur.speakText, false, { onError: function () {} })
    } catch (e) {
      // 发音失败不影响答题：题面本来就没写字，用户还能靠选项形状判断
      logger.warn('[quiz] 听力题发音失败', e && e.errMsg)
    }
  },
  // 用户点了「🔊 再听一遍」
  replayHear() {
    this._speakIfHear()
  },
  // 用户点「AI 出题」：重新组题并带上 AI 语境题。关掉时恢复本地题。
  toggleAiQuiz() {
    const on = !this.data.aiQuiz
    this.setData({ aiQuiz: on, aiTip: '' })
    this.buildQuiz()
  },
  choose(e) {
    practiceTimer.touch()
    if (this.data.revealed) return
    this.setData({ selected: e.currentTarget.dataset.val })
  },
  onSpellInput(e) { this.setData({ spellInput: e.detail.value }) },
  submitChoice() {
    if (this.data.revealed || !this.data.selected) return
    const right = this.data.selected === this.data.current.answer
    this.record(right)
  },
  submitSpell() {
    if (this.data.revealed) return
    const val = (this.data.spellInput || '').trim().toLowerCase()
    if (!val) return
    const right = val === this.data.current.answer.toLowerCase()
    this.record(right)
  },
  record(right) {
    // 学过的词：写回复习计划（改到期时间、记错词本 lapses、累计统计），
    // 以前只调 quizAnswer() 加了个总计数器 —— 答错 10 个词，错词本一条都不会多。
    // 没学过的词只记总统计，不替「学新词」把它标成已学，否则今日待练会少一块。
    const cur = this.data.current
    if (cur && cur.kind === 'sentence') {
      // 句子写进句子调度表（utils/sentence-progress.js），不进单词的 FSRS 表
      if (cur.learned) sentenceProgress.review(cur.id, right ? 5 : 0, 'quiz')
    } else if (cur && cur.kind === 'ai') {
      // AI 语境题：答案词来自本地词库，用 sourceId（真 id）写回复习计划/错词本。
      // 以前用 cur.answer（词形文本）当 key，错词本里多出一条假词，真词没更新。
      const reviewId = cur.sourceId || cur.id
      if (cur.learned && reviewId) {
        // S24-1：档位口径必须和上一行的句子分支一致（0 / 5），不能再传 2。
        // fsrs.normalize 原来把 2 落到「其余 → 0」那行，于是「答对」被算法判成「答错」：
        // level 归 0、10 分钟后又回到今日、还白记一格 lapse。
        storage.review(reviewId, right ? 5 : 0)
        if (right) storage.clearLapse(reviewId)
      } else {
        storage.quizAnswer(right)
      }
    } else if (cur && cur.learned && cur.id) {
      storage.review(cur.id, right ? 5 : 0)
      // 答对一次就把错词本的「错 N 次」销掉一格（第十二轮）：以前 lapses 只增不减，
      // 一个词答错一次就永远留在错词本里，答对 20 次也出不来。
      if (right) storage.clearLapse(cur.id)
    } else {
      storage.quizAnswer(right)
    }
    // 第十五轮：答对/答错给一下触觉反馈
    if (right) feedback.success(); else feedback.warn()
    // S22-13：连对反馈（与学习页/听写页共用 utils/combo.js 口径）
    const combo = comboUtil.bump(this, right)
    // 徽章解锁提示（第十二轮）：以前只有统计页会算，解锁了当时看不到
    badges.check()
    const patch = {
      revealed: true, isRight: right,
      combo: combo,
      correctCount: this.data.correctCount + (right ? 1 : 0),
      wrongCount: this.data.wrongCount + (right ? 0 : 1)
    }
    if (!right) {
      const prev = this.data.wrongList || []
      // 同一题重做又错，不要重复塞进去
      const dup = prev.some(function (q) { return q && cur && q.type === cur.type && q.id === cur.id })
      if (!dup) patch.wrongList = prev.concat([cur])
    }
    this.setData(patch)
  },
  nextQuestion() {
    const i = this.data.index + 1
    if (i < this.data.total) {
      this.setData({
        index: i, current: this.data.queue[i], selected: '', spellInput: '',
        revealed: false, isRight: false,
        progress: Math.round(i / this.data.total * 100)
      })
      this._speakIfHear()
    } else {
      const acc = Math.round(this.data.correctCount / this.data.total * 100)
      // 只有错题里有句子类条目，才给「去跟读」这个出口 —— 否则点了没东西练
      const sentWrong = (this.data.wrongList || []).filter(function (q) {
        return q && q.kind === 'sentence'
      }).length
      // S22-13：与上次同类型测验的答对数做纵向对比（先读旧值再写新值）
      const last = storage.getRoundLast('quiz')
      const correct = this.data.correctCount
      const delta = correct - last
      storage.setRoundLast('quiz', correct)
      this.setData({ finished: true, accuracy: acc, progress: 100, wrongSentCount: sentWrong, lastDelta: delta, lastCorrect: last })
    }
  },
  restart() { this.buildQuiz() },

  // 错句直接进口语页「到期句子」那一队（startDue），不用让用户自己再挑一遍
  goSpeakWrong() { nav.go('/pages/speak/speak', { due: 1 }) },

  // 只重做刚才答错的题，不再随机（重新随机等于把错的那几道又丢了）
  retryWrong() {
    const list = (this.data.wrongList || []).slice()
    if (!list.length) return
    this.setData({
      queue: list, total: list.length, index: 0, current: list[0],
      selected: '', spellInput: '', revealed: false, isRight: false,
      correctCount: 0, wrongCount: 0, finished: false, accuracy: 0, progress: 0,
      wrongList: [],
      learnedCount: list.filter(function (q) { return q && q.learned }).length
    })
    this._speakIfHear()
  },
  goStats() { wx.switchTab({ url: '/pages/stats/stats' }) },
  // S24-26：空态的文案一直指着「导入」，但导入入口只有口语页有 —— 这里补上
  goImport() { nav.go('/pages/import/import') },
  goLearn() { wx.switchTab({ url: '/pages/learn/learn' }) },
  onShareAppMessage() {
    const st = storage.getStats() || {}
    const lang = storage.getCurrentLang()
    return { title: shareCopy.title({ lang: lang, streak: st.streak, mastered: storage.getMasteredCount(lang) }), path: '/pages/quiz/quiz' }
  },
  // 朋友圈（第十轮）：原来 17 页只有统计页支持分享到朋友圈。
  onShareTimeline() {
    const st = storage.getStats() || {}
    const lang = storage.getCurrentLang()
    return { title: shareCopy.title({ lang: lang, streak: st.streak, mastered: storage.getMasteredCount(lang) }) }
  },
})
