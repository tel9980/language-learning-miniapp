const theme = require('../../utils/theme')
const shareCopy = require('../../utils/share-copy')
const nav = require('../../utils/nav')
const storage = require('../../utils/storage')
const { getWords, getLangMeta, getExamCategories } = require('../../utils/words')
const audio = require('../../utils/audio')
const localAudio = require('../../utils/local-audio')
const kidMode = require('../../utils/kid-mode')
const practiceTimer = require('../../utils/practice-timer')
const feedback = require('../../utils/feedback')
const comboUtil = require('../../utils/combo')
const pageTimers = require('../../utils/page-timers')
const badges = require('../../utils/badges')
const textFit = require('../../utils/text-fit')
const reviewFacts = require('../../utils/review-facts')
const kidArt = require('../../utils/kid-illustration')
const langPicker = require('../../utils/lang-picker')
const roundSummary = require('../../utils/round-summary')

// 首帧语言名（第十轮）：初始 data 原来写死 langName: '英语'，onShow 才覆盖，
// 学日语的用户每次进页面都会先闪一下「英语」。这里在模块加载时就按当前语种算好。
const _firstLangMeta = getLangMeta(storage.getCurrentLang())

Page({
  // S24-32：切语种（共用 utils/lang-picker，切完重建当前页 —— 词库/分类/队列全变）
  switchLang() {
    langPicker.pick()
  },

  behaviors: [theme],
  data: {
    mode: 'due', dueCount: 0, current: null, longWord: false, flipped: false,
    queueLen: 0, index: 0, langName: _firstLangMeta.name, tts: _firstLangMeta.tts, totalWords: 0, art: null,
    catNames: ['全部分类'], catIndex: 0, catValue: '', catEmpty: false,
    knownCount: 0, nextDue: 0, combo: 0,
    // 第二十七轮：这张卡「这批做几张」，dueShown < dueCount 时页面提示「做完接着来」
    dueShown: 0,
    // 第四十七轮：一轮练完的小结（练了几个 / 记得几个 / 哪几个最难 / 明天先复习什么）
    roundSummary: null
  },
  onShow() {
    // 让右上角菜单里出现「分享到朋友圈」（第十轮）
    if (typeof wx.showShareMenu === 'function') {
      wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] })
    }
    this.syncTheme()
    // 复位上一次可能残留的触摸状态：在 touchend 之前就切页的话，_touch0 会留着一个旧起点，
    // 下次抬手算出来的位移是假的，会被当成滑动。
    this._touch0 = null
    // 儿童模式要统计练习时长（15 / 30 分钟休息提醒），只计前台时间
    practiceTimer.start(this.data.isKid)
    // 离线音频优先流播 CDN（见 utils/audio.js），不预载分包——
    // 预载要拉 1–3MB，而真机上读分包文件还可能失败，不如按需。
    const intent = nav.takeIntent('pages/learn/learn')
    if (intent && intent.mode && intent.mode !== this.data.mode) {
      this.setData({ mode: intent.mode })
    }
    // 这一轮还没学完就接着学：以前 onShow 一律 load() → 队列重置、index 归零，
    // 学到第 40 张切去查词页再回来又从第 1 张开始。
    // 只刷新计数（可能在别的页面做了题，到期数变了），不动队列与当前卡。
    if (this._queue && this._queue.length && this.data.current && this._roundSig === this._sig()) {
      this.setData({ dueCount: storage.getDueWords(storage.getCurrentLang()).length })
      return
    }
    this.load()
  },
  // 一轮的范围指纹：模式 / 语种 / 分类 / 是否儿童模式，任一变了才重新排队列。
  // 儿童模式必须算进指纹：tabBar 页面实例是常驻的，在「家人档案 / 首页 / 统计」
  // 里切到儿童模式再回到学习页，onShow 会走上面的「接着学」分支而跳过 load()，
  // 结果分类下拉还摆着四级/六级/考研、右上角还写着「共 828 词」、
  // 队列里还是上一轮排好的考试词——「字库没跟着切换」说的就是这个。
  _sig() {
    return [this.data.mode, storage.getCurrentLang(), this.data.catValue || '', this.data.isKid ? 'kid' : 'std'].join('|')
  },
  load() {
    // 新一轮开始，上一轮的小结要收起来（否则会叠在新卡片下面）
    if (this.data.roundSummary) this.setData({ roundSummary: null })
    this._roundStats = { total: 0, right: 0, wrong: 0 }
    const lang = storage.getCurrentLang()
    const meta = getLangMeta(lang)
    // 第二十九轮：新用户第一次点进「学习」，看到的是「🎉 暂无待复习单词」。
    // 默认模式是 due，而新用户一个到期词都没有 —— 第一屏就把人堵在空态里，
    // 还得自己发现底部的「去学新词」按钮。没学过任何词时直接落到「学新词」。
    if (this.data.mode === 'due' && !Object.keys(storage.getProgress()).length) {
      this.setData({ mode: 'new' })
    }
    // 到期队列也要过儿童模式：大人学过四级/考研词，切到儿童档案后那些词会一直排在
    // 「待复习」里，首页还显示「N 待复习」，点进去却一条都不该给孩子看。
    const dueWords = kidMode.allowedWords(storage.getDueWords(lang), !!this.data.isKid)
    // 分类下拉：全部 + 当前语种的词库分类（新词可以按类学，不用从头排到尾）
    // 儿童模式只留适龄分类：四级/六级/考研/雅思托福/财务/工作/科技 全藏起来。
    // 之前孩子一进来排在最前面的是 abandon / accommodate，纯粹是被分类顺序坑了。
    const isKid = !!this.data.isKid
    const cats = isKid ? kidMode.filterCategories(getExamCategories(lang)) : getExamCategories(lang)
    const catNames = ['全部分类'].concat(cats.map(c => c.name + '(' + c.count + ')'))
    this._catValues = [''].concat(cats.map(c => c.name))
    const saved = storage.getSettings().learnCat || ''
    let catIndex = this._catValues.indexOf(saved)
    // S29-6：saved 是空串（这个档案从没选过分类）时 indexOf('') 返回 0，
    // 会被当成「全部分类」通过检查 —— 下面那条「退回日常」永远不触发。
    // 于是孩子档案一进来就是全部 828 词，头一批就有 state/六级。空串在儿童模式下按「没选」处理。
    if (isKid && !saved) catIndex = -1
    if (catIndex < 0) {
      // 儿童模式默认落在「日常」；家长以前存过的分类若被藏掉，也退回日常而不是全部
      const pref = isKid ? kidMode.KID_DEFAULT_CAT : ''
      const i = this._catValues.indexOf(pref)
      catIndex = i >= 0 ? i : 0
    }
    this.setData({
      langName: meta.name, tts: meta.tts,
      // 儿童模式下总数也要跟着分类过滤走，否则会显示「共 800 词」但只学得到一半
      totalWords: kidMode.allowedWords(getWords(lang), isKid).length,
      dueCount: dueWords.length,
      dueShown: Math.min(dueWords.length, storage.DUE_BATCH),
      catNames: catNames, catIndex: catIndex, catValue: this._catValues[catIndex],
      knownCount: storage.getKnownIds().length,
      nextDue: dueWords.length,
      queueLen: 0, index: 0, current: null, flipped: false, art: null
    })
    this.buildQueue()
  },
  onCatChange(e) {
    const idx = Number(e.detail.value) || 0
    const value = (this._catValues || [''])[idx] || ''
    storage.setLearnCat(value)
    this.setData({ catIndex: idx, catValue: value }, () => this.buildQueue())
  },
  buildQueue() {
    const lang = storage.getCurrentLang()
    // 带初值：冒烟测试的「未声明模块引用」检查按 `let x =` 认声明，裸 `let list` 会被当成外部模块
    let list = []
    if (this.data.mode === 'due') {
      // 第二十七轮：一批最多 DUE_BATCH 张。到期的词留在 dueAt 不动，
      // 这批做完再进页面就是下一批 —— 不丢词，只是不把 539 张一次怼到脸上。
      list = kidMode.allowedWords(storage.getDueWords(lang), !!this.data.isKid).slice(0, storage.DUE_BATCH)
    } else {
      // S26-1：一轮学几个新词由「今日目标剩下多少」决定（1–20），
      // 以前固定 5 个 —— 用户把目标设成 10 或 30，行为一模一样，目标等于摆设。
      const wantNew = storage.newWordTarget()
      // S29-5：学新词也要过适龄过滤。「待复习」那条一直过滤着，新词这条漏了 ——
      // 孩子档案第一轮 20 个词里就有 work/工作、state/六级（实测）。
      // 多要一倍的量再筛，免得筛完不够目标数。
      const rawNew = storage.getNewWords(lang, this.data.isKid ? wantNew * 2 : wantNew, this.data.catValue || '')
      list = this.data.isKid ? kidMode.allowedWords(rawNew, true).slice(0, wantNew) : rawNew
    }
    // S26-2：把「这个词错了几次 / 是不是顽固词」带在卡片上，页面不用自己再查进度表
    const _prog = storage.progressPeek() || {}
    list = list.map(function (w) {
      const p = _prog[w.id] || {}
      // 第五十三轮：复习过的词在背面给一行「上次练 / 间隔 / 错过」——同一套事实，
      // 让 SRS 的节奏在背单词的时候就能看见，而不是只在错词本里。
      return Object.assign({}, w, {
        leech: !!p.leech,
        lapses: p.lapses || 0,
        factLine: p.reps ? reviewFacts.short(p, Date.now()) : ''
      })
    })
    // 队列只在页面内部流转，不进 data：400 词的队列约 60KB，
    // 每次都塞进 setData 会让切页明显发卡，页面其实只需要「当前」和「共几条」。
    this._queue = list
    this._roundWrong = []
    this._roundSig = this._sig()
    this.setData({
      queueLen: list.length,
      index: 0,
      current: list[0] || null,
      art: kidArt.artOf(list[0], !!this.data.isKid),
      // 长词降一档字号：不能只看字符数（日文 7 个字就有 7em），见 utils/text-fit.js
      longWord: textFit.learnNeedsSmall((list[0] || {}).word),
      flipped: false,
      catEmpty: this.data.mode === 'new' && !list.length
    })
    // 预取下一条的预生成音频（单词的 mp3 也是 CDN 上的，见 utils/audio.js 的 prefetch）
    if (list[1]) audio.prefetch(list[1].id)
  },
  setMode(e) {
    this.setData({ mode: e.currentTarget.dataset.mode }, () => this.buildQueue())
  },
  // 第九轮：学完新词后的下一步出口
  goSpeak() { nav.go('/pages/speak/speak') },
  goStats() { nav.go('/pages/stats/stats') },
  flip() {
    // 第十五轮：翻卡也算「在练」，否则一直翻卡不算操作、休息计时会被判成空闲
    practiceTimer.touch()
    // 刚滑动过就不要当成点击（同一次抬手会先 touchend 再 tap）。
    // 第十四轮：这里原来靠一个 300ms 的定时器复位 _swiped，而 onHide 会 pageTimers.clear(this)
    // 把它清掉 → 滑一下再切页，_swiped 永远为 true，卡片永久点不动（tabBar 页实例常驻，
    // 除非杀小程序）。改成记时间戳，没有定时器就没有回收问题。
    if (Date.now() - (this._swipedAt || 0) < 300) return
    this.setData({ flipped: !this.data.flipped })
  },
  speak() {
    const w = this.data.current
    // 一轮已经结束（小结卡片立着）时不再评卡：否则同一张卡会被反复记进进度
    if (!w || this.data.roundSummary) return
    const lang = storage.getCurrentLang()
    if (this._player && this._player.destroy) this._player.destroy()
    this._player = audio.speak(w.word, false, {
      id: w.id,
      lang: getLangMeta(lang).voice,
      onError: function () {
        wx.showToast({ title: '朗读需联网或配置同声传译插件', icon: 'none' })
      }
    })
  },
  // 防连点（第十四轮）：setData 是同步更新 this.data 的，评完一张 _advance() 之后
  // this.data.current 已经是下一张卡了。手快连点两下，第二下会把一张**根本没看到**的卡
  // 也评掉（实测：队列 5 张，连点后进度多 2 个词，第 2 张被标成「记得」，之后很久不再出现）。
  // 250ms 足够挡住连点，又不影响正常节奏——人看一张卡不可能比这更快。
  // 第二十七轮：还剩多少个到期（过儿童模式过滤，和队列口径一致）
  _dueRest() {
    const lang = storage.getCurrentLang()
    try {
      return kidMode.allowedWords(storage.getDueWords(lang), !!this.data.isKid).length
    } catch (e) { return 0 }
  },

  _tooFast() {
    const now = Date.now()
    if (now - (this._ratedAt || 0) < 250) return true
    this._ratedAt = now
    return false
  },
  rate(e) {
    practiceTimer.touch()
    const q = Number(e.currentTarget.dataset.q)
    const w = this.data.current
    if (!w) return
    if (this._tooFast()) return
    // S24-5：学习页是「自己说会了」的自评，没有客观对错，权重打八折；
    // sameDay 交给 review 自己按上次 dueAt 判断（同一天反复自评只外推 1.2 倍，不重复晋级）
    storage.review(w.id, q, { weight: 0.8 })
    // 第四十七轮：本轮小结要「练了几个、记得几个」，所以按动作累加（重练的那几遍也算，
    // 因为用户确实又过了一遍；想看单轮干净数字的话看 accuracy 而不是计数）
    const rs = this._roundStats || (this._roundStats = { total: 0, right: 0, wrong: 0 })
    rs.total += 1
    if (q === 0) rs.wrong += 1; else rs.right += 1
    // 第十五轮：记下这一轮答错的词，练完可以立刻重练（见 _advance）
    if (q === 0) {
      // 存的是词对象本身，不是 id —— 重练时队列要直接能被 setData 拿去渲染
      const rw = this._roundWrong || (this._roundWrong = [])
      let dup = false
      for (let i = 0; i < rw.length; i++) { if (rw[i] && rw[i].id === w.id) { dup = true; break } }
      if (!dup) rw.push(w)
    }
    // 第十五轮：答对/答错给一下触觉反馈（以前只有口语页有，安静地评完一张卡像没点上）
    if (q === 0) feedback.warn(); else feedback.success()
    // Combo（第二十轮 F6 / S22-13 抽公共模块）：连对只是静默翻卡，手感全无。
    // 累计连续「记得」，答错归零；5 / 10 / 20 连对弹一次轻提示。
    // 计数与文案现在由 utils/combo.js 统一，测验/听写也接同一个出口。
    const combo = comboUtil.bump(this, q !== 0)
    this.setData({ combo: combo })
    // 徽章解锁提示（第十二轮）：以前只有统计页会算徽章，解锁了当时看不到
    badges.check()
    this._advance()
  },
  // 「早就认识」：这词不用学，直接推到最远间隔，别再当新词推给我
  markKnown() {
    practiceTimer.touch()
    const w = this.data.current
    if (!w) return
    if (this._tooFast()) return
    storage.markKnown(w.id)
    wx.showToast({ title: '已标记认识，不再出现在新词里', icon: 'none' })
    this._advance()
  },
  // 撤销：把标记过的词退回没学过（统计页的入口也调这里）
  restoreKnown() {
    const n = storage.restoreKnown()
    if (!n) { wx.showToast({ title: '没有标记过的词', icon: 'none' }); return }
    wx.showToast({ title: '已恢复 ' + n + ' 个词', icon: 'none' })
    this.load()
  },
  _advance() {
    const queue = this._queue || []
    const nextIndex = this.data.index + 1
    if (nextIndex < queue.length) {
      this.setData({
        index: nextIndex,
        current: queue[nextIndex],
        art: kidArt.artOf(queue[nextIndex], !!this.data.isKid),
        longWord: textFit.learnNeedsSmall((queue[nextIndex] || {}).word),
        flipped: false
      })
      if (queue[nextIndex + 1]) audio.prefetch(queue[nextIndex + 1].id)
    } else {
      // 第十五轮：原来这里只有一句「本轮完成！」的 toast。答错的词按 FSRS 要 10 分钟后
      // 才到期，也就是说刚练完根本没法马上重练一遍 —— 想巩固只能去错词本里翻。
      // 现在直接给出「再练这 N 个」，走的是同一套队列，不改任何进度数据。
      const wrong = this._roundWrong || []
      if (!wrong.length) {
        // 第二十七轮：这批做完了但还有到期的 —— 直接说清楚，别让用户以为「没词了」
        const rest = this._dueRest()
        if (rest > 0) {
          const that0 = this
          wx.showModal({
            title: '这批做完了',
            content: '还有 ' + rest + ' 个词到期，接着来一批吗？',
            confirmText: '接着来',
            cancelText: '先歇会儿',
            success(res) { if (res.confirm) that0.load() },
            fail() {}
          })
          return
        }
        // 第四十七轮：以前这里直接 toast「本轮完成」再自动重开一轮，用户看不到任何数字。
        // 现在停在本页给个小结（练了几个 / 哪几个最难 / 明天先复习什么），由用户点「再来一轮」。
        // current 也要收起来：不然卡片还立在那儿，用户再点一下「记得」会把同一张卡又评一遍
        this.setData({ roundSummary: this._buildSummary(), current: null, queueLen: 0 })
        wx.showToast({ title: '本轮完成！', icon: 'success' })
        return
      }
      const that = this
      const sm = this._buildSummary()
      this.setData({ roundSummary: sm, current: null, queueLen: 0 })
      const hardWords = sm.hard.map(function (x) { return x.word }).filter(Boolean).join('、')
      wx.showModal({
        title: '这一轮练完了',
        content: '有 ' + wrong.length + ' 个词没记住。要不要现在再过一遍？' +
          (hardWords ? '\n最难的：' + hardWords : ''),
        confirmText: '再练一遍',
        cancelText: '先歇会儿',
        success(res) {
          if (res.confirm) { that._retryRound(wrong); return }
          that.load()
        },
        // 弹窗被系统打断（来电、切后台）时也要把页面恢复成「可以继续」的状态
        fail() { that.load() }
      })
    }
  },
  // 第四十七轮：本轮小结。到期词从当前语种里取，按 dueAt 从早到晚排（逾期最久的最该先复习）
  _buildSummary() {
    let due = []
    try {
      const lang = storage.getCurrentLang()
      const prog = storage.getProgress() || {}
      const now = Date.now()
      due = (getWords(lang) || []).filter(function (w) {
        const p = prog[w.id]
        return p && typeof p.dueAt === 'number' && p.dueAt > now
      }).map(function (w) {
        return { id: w.id, word: w.word, dueAt: prog[w.id].dueAt }
      })
    } catch (e) {
      // 小结只是锦上添花，取不到就少一块，不能因此让整轮结束流程失败
      due = []
    }
    return roundSummary.build(this._roundStats, this._roundWrong, due, Date.now())
  },
  // 小结卡上的「再来一轮」
  startNextRound() {
    this.setData({ roundSummary: null })
    this.load()
  },
  // 只把这一轮答错的词排成新一轮，不写进度、不动到期时间
  _retryRound(wrong) {
    this._queue = wrong.slice()
    this._roundWrong = []
    this._roundStats = { total: 0, right: 0, wrong: 0 }
    this._roundSig = this._sig()
    this.setData({
      queueLen: this._queue.length,
      index: 0,
      current: this._queue[0],
      art: kidArt.artOf(this._queue[0], !!this.data.isKid),
      longWord: textFit.learnNeedsSmall((this._queue[0] || {}).word),
      flipped: false,
      catEmpty: false,
      roundSummary: null
    })
    if (this._queue[1]) audio.prefetch(this._queue[1].id)
    wx.showToast({ title: '再过一遍这 ' + this._queue.length + ' 个', icon: 'none' })
  },
  // ---- 滑动手势 ----
  // 没翻面时左右滑 = 翻面（都表示「让我看看答案」）；
  // 翻面后右滑 = 记得，左滑 = 不记得。和下面的三个按钮等价。
  onTouchStart(e) {
    const t = e.touches && e.touches[0]
    this._touch0 = t ? { x: t.clientX, y: t.clientY } : null
  },
  onTouchEnd(e) {
    const t0 = this._touch0
    this._touch0 = null
    const t = e.changedTouches && e.changedTouches[0]
    if (!t0 || !t) return
    const dx = t.clientX - t0.x
    const dy = t.clientY - t0.y
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy)) return   // 竖着划 / 幅度太小，当点击
    // 只记时间，不用定时器：onHide 会 pageTimers.clear(this)，定时器一被清掉这个标志就再也回不去
    this._swipedAt = Date.now()
    if (!this.data.flipped) { this.setData({ flipped: true }); return }
    this.rate({ currentTarget: { dataset: { q: dx > 0 ? 5 : 0 } } })
  },
  onHide() { pageTimers.clear(this); practiceTimer.stop(); storage.flushAll() },
  // 定时器登记（第十一轮）：切分类后 600ms 重新 load、滑动 300ms 复位
  later(fn, ms) { return pageTimers.later(this, fn, ms) },
  onUnload() {
    pageTimers.clear(this)
    practiceTimer.stop()
    // 评分是延迟落盘的，离开页面前必须冲一次，否则最后几张卡会丢
    storage.flushAll()
    if (this._player && this._player.destroy) this._player.destroy()
    this._player = null
  },
  onShareAppMessage() {
    const st = storage.getStats() || {}
    const lang = storage.getCurrentLang()
    return { title: shareCopy.title({ lang: lang, streak: st.streak, mastered: storage.getMasteredCount(lang) }), path: '/pages/learn/learn' }
  },
  // 朋友圈（第十轮）：原来 17 页只有统计页支持分享到朋友圈。
  onShareTimeline() {
    const st = storage.getStats() || {}
    const lang = storage.getCurrentLang()
    return { title: shareCopy.title({ lang: lang, streak: st.streak, mastered: storage.getMasteredCount(lang) }) }
  },
})
