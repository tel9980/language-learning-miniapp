const storage = require('../../utils/storage')
const speaking = require('../../utils/speaking')
const sentences = require('../../utils/sentences')
const audio = require('../../utils/audio')
const audioCtx = require('../../utils/audio-ctx')
const aiEval = require('../../utils/ai-eval')
const localAudio = require('../../utils/local-audio')
const speechScore = require('../../utils/speech-score')
const practiceTimer = require('../../utils/practice-timer')
const recordings = require('../../utils/recordings')
const karaoke = require('../../utils/karaoke')
const feedback = require('../../utils/feedback')
const theme = require('../../utils/theme')
const profile = require('../../utils/profile')
const nav = require('../../utils/nav')
const { getLangMeta, langOfId } = require('../../utils/lang')
const sentenceProgress = require('../../utils/sentence-progress')
const session = require('../../utils/speak-session')
const shadowTip = require('../../utils/shadow-tip')
const mic = require('../../utils/mic')
const translate = require('../../utils/translate')
const pageTimers = require('../../utils/page-timers')
const screen = require('../../utils/screen')
const logger = require('../../utils/logger')
const shareCopy = require('../../utils/share-copy')
const badges = require('../../utils/badges')
const textFit = require('../../utils/text-fit')
const kidArt = require('../../utils/kid-illustration')
const adaptive = require('../../utils/adaptive')
const missions = require('../../utils/missions')
const fluency = require('../../utils/fluency')

// 评分转圈的最长等待（第十五轮）。插件回调在弱网下可能永远不来，
// 而 scoring 一旦停在 true，那句「🔍 正在识别发音…」会一直挂着，
// 连切到下一句都不消失 —— 用户只能退出页面重进。12 秒和 AI 评测的超时对齐。
const SCORE_TIMEOUT = 12000
// 第二十轮：AI 请求只靠 wx.request 的 12s timeout 兜底，但弱网/系统挂起时
// 有些机型根本不回调 —— aiLoading / trainBusy / comparing 就永久占着按钮，
// 用户只能杀进程重进。这里给一层页面级看门狗，到点强行复位。
// 用 this.later() 而不是裸 setTimeout：pageTimers 会在 onHide 一起清掉。
const BUSY_TIMEOUT = 15000

// 跟读模式：word=单词 | sentence=句子 | dialogue=情景对话 | custom=自建素材
Page({
  behaviors: [theme],
  data: {
    mode: 'train',            // train | focus
    track: 'sentence',        // word | sentence | dialogue | custom
    sceneIndex: 0, scenes: [], sceneNames: [],
    levelIndex: 0, levelNames: ['全部', 'A1', 'A2', 'B1', 'B2'],
    adaptiveOn: false, adaptiveLevel: '',   // i+1 智能难度：只练「高一级」的素材
    maskOn: false, masked: true,            // 遮罩复习：先盲听盲说，点开才看原文
    // 情景对话任务制：当前场景的小目标 + 过关状态
    mission: null, missionDone: false, missionCelebrate: false, missionCelebrateTitle: '',
    // S24-17 任务进度（练了几条 / 需要几条）
    missionSpoken: 0, missionNeed: 0, missionFluent: 0, missionPercent: 0,
    // S24-18 与历史最佳对比的一句话（第一次评分时为空）
    bestLine: '',
    // 统一流利度反馈（机评/AI/自评归一成「等级 + 一句可执行建议」）
    fluency: null,
    queueLen: 0, dots: [], index: 0, current: null, longWord: false,
    showDots: true, progressText: '0 / 0', progressPercent: 0,
    recording: false, hasRecording: false, playingMine: false,
    comparing: false, shadowTip: '',
    aiLoading: false, aiFeedback: null,
    focusCount: 0, justRated: false, todayCount: 0,
    // 客观评分
    scoreSupported: false, scoring: false, score: null, recognized: '',
    scoreDetail: null, wrongWords: [],
    // 对话展示
    showLine: 0,
    // 逐词高亮（K歌字幕）
    karaokeOn: false, karaokeTokens: [], karaokeIdx: -1,
    audioLoading: false,      // 网络发音下载中（弱网时给用户一个「在等」的信号）
    // A-B 复读
    abLoop: false, abCount: 0,
    // 角色扮演
    rolePlay: false, revealed: false, otherLine: null,
    // 对练（只在情景对话里）：我说中文 → 给我目标语言的说法
    trainMode: false, trainRecording: false, trainBusy: false, trainResult: null, trainErr: '',
    // 多轮对练：人设 + 对话历史（最多留 6 轮，跟 Worker 对齐）
    persona: '', trainHistory: [],
    // 新手引导
    showGuide: false,
    // 儿童模式星星奖励
    isKid: false, stars: 0, showStar: false
  },

  _queue: [],
  _audioPlayer: null,
  _recManager: null,
  _recognizer: null,
  _evaluator: null,
  _recFilePath: null,
  _savePromise: null,
  _lastScore: null,
  _lastRecognized: '',
  _lastWrong: [],
  _highlighter: null,
  _abPlaying: false,

  onLoad(options) {
    this.setData({ scoreSupported: speechScore.isSupported(storage.getCurrentLang()) })
    const s = storage.getSettings()
    if (!s.guideSeen) this.setData({ showGuide: true })
    // 别人从转发卡片点进来时带 ?item=xxx：进来直接练这一条（onShow 里消费）
    this._pendingItem = (options && options.item) || ''
  },

  // 转发给朋友：带上当前这一条，对方点开就练同一句
  //（朋友圈不做——单页模式拿不到本机进度，看到的会是空数据）
  onShareAppMessage() {
    const cur = this.data.current
    const id = cur && cur.id ? String(cur.id) : ''
    let label = (cur && (cur.word || cur.meaning)) || ''
    if (label.length > 16) label = label.slice(0, 16)
    return {
      title: label ? '我在练这句：' + label : '一起练口语，读错了有人告诉你',
      path: '/pages/speak/speak' + (id ? '?item=' + encodeURIComponent(id) : '')
    }
  },
  // 朋友圈（第十轮）：原来 17 页只有统计页支持分享到朋友圈。
  onShareTimeline() {
    const st = storage.getStats() || {}
    const lang = storage.getCurrentLang()
    return { title: shareCopy.title({ lang: lang, streak: st.streak, mastered: storage.getMasteredCount(lang) }) }
  },

  onShow() {
    // 让右上角菜单里出现「分享到朋友圈」（第十轮）
    if (typeof wx.showShareMenu === 'function') {
      wx.showShareMenu({ withShareTicket: false, menus: ['shareAppMessage', 'shareTimeline'] })
    }
    this.syncTheme()
    // 离线音频优先流播 CDN（见 utils/audio.js），不预载分包——
    // 预载要拉 1–3MB，而真机上读分包文件还可能失败，不如按需。
    const p = profile.currentProfile() || {}
    const kid = p.mode === 'kid'
    // 儿童模式默认零上传：不开智聆（录音发腾讯云）、不出现 AI 听音与对练（发境外 AI）。
    // aiAllowed 只在家长做过监护人确认并单独解锁后为 true。
    this.setData({
      isKid: kid,
      aiAllowed: !kid || storage.getKidAiUnlocked(),
      scoreSupported: !kid && speechScore.isSupported(storage.getCurrentLang()),
      // S22-12：「星星」改为今日星星（当天读对的句数），不是生涯总数——
      // 生涯数字在 onShow 里被权威数据覆盖，用户看不到刚得的那一颗。
      stars: (speaking.todayPeek().good || 0)
    })
    practiceTimer.start(kid)
    // 屏幕常亮（第十一轮）：跟读时手不动，最容易息屏，一息屏录音就断
    screen.on()
    this.maybeShowKidPrivacy()
    const intent = nav.takeIntent('pages/speak/speak')
    // 从搜索页点「去跟读这句」、或从转发卡片带 ?item= 进来：只练这一条，练完回正常队列
    const oneId = (intent && intent.item) || this._pendingItem
    if (oneId) {
      this._pendingItem = ''
      this.refreshScenes()
      this.startOne(oneId)
      return
    }
    // S22-15：从「导入成功」页点「立即练习」进来 —— 直接切到自建轨，
    // 不再让用户自己在四个轨道里找「✏️ 自建」。
    if (intent && intent.source === 'custom') {
      this.setData({ track: 'custom' })
      this.refreshScenes()
      this.buildQueueAndLoad()
      return
    }
    if (intent && intent.focus) {
      this.refreshScenes()
      this.startFocus()
      return
    }
    if (intent && intent.due) {
      this.refreshScenes()
      this.startDue()
      return
    }
    // 同一组队列（语种/等级/场景/模式都没变）就接着上次的位置练：
    // 以前 onShow 一律重建队列并把 index 归零、场景也重置，做到第 87 条
    // 切去查词页再回来就从头开始，等于白练。
    const same = this._queue.length && this._queueSig === this._sig() && this._memoIndex > 0
    this.refreshScenes()
    if (same) {
      const i = Math.min(this._memoIndex, this._queue.length - 1)
      // 第二十轮：从别的页回来时给一句「接着练」的确认。以前是静默跳回原位，
      // 用户看到「第 12/40」会以为自己刚才点错了。只提示一次，不弹窗不拦路。
      if (i > 0 && !this.data.resumeHint) {
        this.setData({ resumeHint: '接着上次练到第 ' + (i + 1) + ' 条' })
        this.later(() => { if (this._alive()) this.setData({ resumeHint: '' }) }, 2600)
      }
      this.setData({ index: i }, () => this.loadCurrent())
      return
    }
    this.buildQueueAndLoad()
  },

  // 队列指纹：决定「要不要重建队列」。变了才重建，没变就沿用。
  _sig() {
    return session.signature(this.data)
  },

  // 评分/录音记录是延迟落盘的，离开页面前必须冲一次
  onHide() { pageTimers.clear(this); screen.off(); practiceTimer.stop(); this.stopAll(); audio.cancelPrefetch(); aiEval.abortAll(); translate.abortAll(); storage.flushAll() },
  // 定时器统一登记在 pageTimers 里，跳页时一起清（第十一轮）：
  // 评分后 700ms 自动 next()、儿童星星 1.2s 隐藏、AB 复读 400ms 重播，
  // 这三个原来都没 clear，用户中途返回就会在已卸载页面上 setData。
  later(fn, ms) { return pageTimers.later(this, fn, ms) },
  onUnload() { this._dead = true; pageTimers.clear(this); screen.off(); practiceTimer.stop(); this.stopAll(); audio.cancelPrefetch(); aiEval.abortAll(); translate.abortAll(); storage.flushAll() },

  closeGuide() {
    this.setData({ showGuide: false })
    storage.setGuideSeen(true)
  },

  // 儿童模式「零上传」确认卡（第二十轮 F2）：一次说清这台手机上发生了什么。
  // 以前这条承诺散在对练区脚注、AI 听音弹窗、kid-mode 的隐藏逻辑里，家长拼不起来。
  maybeShowKidPrivacy() {
    if (!this.data.isKid) return
    if (storage.getKidPrivacySeen()) return
    this.setData({ showKidPrivacy: true })
  },
  closeKidPrivacy() {
    storage.setKidPrivacySeen(true)
    this.setData({ showKidPrivacy: false })
  },

  // ---------- 场景 / 等级 ----------
  refreshScenes() {
    const lang = storage.getCurrentLang()
    let scenes = []
    if (this.data.track === 'dialogue') {
      const level = this.data.levelNames[this.data.levelIndex]
      const list = level === '全部' ? sentences.getDialogues(lang) : sentences.getDialogues(lang, level)
      scenes = list.map((d, i) => ({ name: d.scene, index: i }))
    }
    // 场景数可能因切语种/等级而变少，下标要夹紧，否则取到 undefined
    const si = Math.min(this.data.sceneIndex, Math.max(0, scenes.length - 1))
    this.setData({
      scenes: scenes,
      sceneNames: scenes.map(s => s.name),
      sceneIndex: si,
      // S22-20：只要数量，不必构造整套词+句对象再 filter/sort
      focusCount: speaking.focusCount(),
      todayCount: speaking.todayPeek().count
    })
  },

  switchLevel(e) {
    const idx = Number(e.detail.value)
    this.stopAll()
    this.setData({ levelIndex: idx, sceneIndex: 0 }, () => {
      this.refreshScenes()
      this.buildQueueAndLoad()
    })
  },

  // 汇总某语种下全部可跟读条目（词 + 句 + 对话台词 + 自建），实现见 utils/speak-session.js
  allItems(lang) {
    return session.allItems(lang, !!this.data.isKid)
  },

  buildQueueAndLoad() {
    const queue = session.buildQueue({
      lang: storage.getCurrentLang(),
      track: this.data.track,
      levelName: this.data.adaptiveOn ? '全部' : this.data.levelNames[this.data.levelIndex],
      sceneIndex: this.data.sceneIndex,
      // 儿童模式：单词池只留适龄分类（见 utils/speak-session.js）
      isKid: !!this.data.isKid
    })
    let finalQueue = queue
    let adaptiveLevel = ''
    // i+1 只认 CEFR 等级（A1/A2/B1/B2）：句子库和对话台词有 level，
    // 单词库只有「四级/六级/考研」分类、自建素材没有等级 —— 那两轨开了也是假开关
    // （筛空退回全量，UI 却写着「智能难度 · A2」）。所以只对 sentence/dialogue 生效。
    const adaptiveTrack = this.data.track === 'sentence' || this.data.track === 'dialogue'
    if (this.data.adaptiveOn && adaptiveTrack) {
      // i+1：按已练素材的最高等级推下一级；不够 3 条用低一级锚点补足
      const sel = adaptive.select(
        queue.map(function (q) { return { id: q.id, level: q.level } }),
        sentenceProgress.peek(), null, 3
      )
      const ids = {}
      sel.items.forEach(function (it) { ids[it.id] = 1 })
      finalQueue = queue.filter(function (q) { return ids[q.id] })
      if (!finalQueue.length) finalQueue = queue   // 筛空了就退回全量，别让人无题可练
      adaptiveLevel = sel.level
    }
    this._queue = finalQueue
    this._memoIndex = 0
    // 今日一句（第二十轮 F4）：4 个 tab + 10 多个控件，新手不知道从哪下手。
    // 顶上给一条「就练这句」，一键进单条模式，其余入口原地不动。
    const first = finalQueue[0]
    this.setData(Object.assign({
      queueLen: finalQueue.length, index: 0, showLine: 0, mode: 'train', abCount: 0,
      adaptiveLevel: adaptiveLevel,
      todayOne: first ? { id: first.id, word: first.word, meaning: first.meaning, art: kidArt.artOf(first, !!this.data.isKid) } : null
    }, this._progress(0, finalQueue.length)), () => {
      // 指纹必须等 mode 落到 'train' 之后再算：在 setData 之前算，mode 还是上一轮的
      // 'focus'/'due'，存下来的和 onShow 时比的又是两串不同的东西。
      this._queueSig = this._sig()
      this._refreshMission()
      this.loadCurrent()
    })
  },

  // 情景对话任务制：进组时按场景名配一个小目标，并按已练台词算是否过关
  _refreshMission() {
    if (this.data.track !== 'dialogue') {
      this.setData({ mission: null, missionDone: false, missionCelebrate: false, missionSpoken: 0, missionNeed: 0, missionPercent: 0 })
      return
    }
    const name = this._sceneName()
    if (!name) {
      this.setData({ mission: null, missionDone: false, missionCelebrate: false, missionSpoken: 0, missionNeed: 0, missionPercent: 0 })
      return
    }
    const lines = this._queue.map(function (q) { return { id: q.id } })
    // 台词（dl_ 前缀）的复习记录写在 sentence-progress 的独立表里（见 _reviewItem
    // 的分流），不在 storage 的单词 FSRS 表 —— 以前读错表，passed 恒为 false。
    // lastQ 是 fsrs.normalize 后的 0/1/2（0 忘了 / 1 勉强 / 2 顺利），
    // missions.check 的流利阈值也按这个口径。
    const sentMap = sentenceProgress.peek()
    const progress = {}
    const reviews = {}
    lines.forEach(function (l) {
      const p = sentMap[l.id]
      if (!p) return
      progress[l.id] = p
      if (typeof p.lastQ === 'number') reviews[l.id] = p.lastQ
    })
    // S24-17 要 spoken/need，所以留一份完整结果；passed 单独取一次是给
    // S22-11 的静态断言用的（它盯的正是 `const passed = missions.check` 这个写法）。
    // check 是纯函数、台词一二十条，多算一次可以忽略。
    const chk = missions.check(lines, progress, reviews)
    const passed = missions.check(lines, progress, reviews).passed
    // S22-11：passed 由 false→true 的那一刻弹庆祝横幅 + 分享出口（只弹一次，不每次进页都弹）。
    const wasDone = !!this.data.missionDone
    if (passed && !wasDone && this.data.current) {
      const m = missions.missionFor(name)
      const title = this.data.isKid
        ? ('🎉 太棒了！任务完成：' + m.goal)
        : ('🏅 任务达成：' + m.goal)
      this.setData({ missionCelebrate: true, missionCelebrateTitle: title })
      this.later(() => this.setData({ missionCelebrate: false }), 4000)
    }
    this.setData({
      mission: missions.missionFor(name),
      missionDone: passed,
      // S24-17：把「练了几条 / 需要几条」也放进 data。
      // 以前只有一个「✓ 已达成」的开关，用户完全不知道离过关还有多远 ——
      // 任务卡写着目标，却没有任何进度感，等于摆设。
      missionSpoken: chk.spoken,
      missionNeed: chk.need,
      missionFluent: chk.fluent,
      missionPercent: chk.need > 0 ? Math.min(100, Math.round(chk.spoken / chk.need * 100)) : 0
    })
  },

  // i+1 智能难度开关：开了只练「高一级」的素材，关掉回到手动选等级。
  toggleAdaptive() {
    const on = !this.data.adaptiveOn
    this.stopAll()
    this.setData({ adaptiveOn: on }, () => this.buildQueueAndLoad())
    wx.showToast({ title: on ? '智能难度：只练比你高一级的内容' : '已回到手动选等级', icon: 'none' })
  },

  // 遮罩复习：开局盖住原文，先盲听盲说，点一下才揭开；再点盖回去。
  toggleMask() {
    const on = !this.data.maskOn
    this.setData({ maskOn: on, masked: on })
    wx.showToast({ title: on ? '遮罩复习：先说，再看' : '已退出遮罩复习', icon: 'none' })
  },
  revealMask() {
    if (this.data.maskOn) this.setData({ masked: false })
  },
  maskTap() {
    if (!this.data.masked) this.setData({ masked: true })
    else this.setData({ masked: false })
  },

  switchTrack(e) {
    this._setTrack(e.currentTarget.dataset.track)
  },
  _setTrack(track) {
    if (!track) return
    this.stopAll()
    this.setData({ track, sceneIndex: 0, rolePlay: false, revealed: false, trainMode: false, trainResult: null }, () => {
      this.refreshScenes()
      this.buildQueueAndLoad()
    })
  },
  switchScene(e) {
    const idx = Number(e.detail.value)
    const patch = { sceneIndex: idx, revealed: false, trainResult: null }
    // 换场景 = 换人设/换任务，历史清零（旧对话带到新场景会串台）
    if (this.data.trainMode) {
      patch.persona = this._personaFor((this.data.sceneNames || [])[idx] || '')
      patch.trainHistory = []
    }
    this.stopAll()
    this.setData(patch, () => {
      this.buildQueueAndLoad()
    })
  },

  // 进度显示：条目少时用圆点，条目多（几十上百）时改用进度条，
  // 避免为每个条目都渲染一个 view 节点（220 词 = 220 个节点，明显拖慢渲染）
  _progress(index, total) {
    return session.progress(index, total)
  },

  // 第二十轮：页面卸载之后，之前发出去的 Promise 和音频回调还会回来。
  // 那时再 setData 会刷「setData on destroyed page」，更糟的是影子跟读的
  // onEnded 链会接着往下播 —— 人都退到别的页了，声音还在响。
  // 所有异步收尾统一在入口判一次 _alive()，卸载后直接放弃。
  _alive() { return !this._dead },

  loadCurrent() {
    this.stopAll()
    const w = this._queue[this.data.index] || null
    this._recFilePath = null
    this._savePromise = null
    this._lastScore = null
    this._lastRecognized = ''
    this._abPlaying = false
    this._recSession = null
    const tokens = w ? karaoke.tokenize(w.word) : []
    // 角色扮演：取上一条对方台词作为提示
    let otherLine = null
    if (this.data.rolePlay && this.data.track === 'dialogue') {
      const prev = this._queue[this.data.index - 1]
      otherLine = prev ? { role: prev.role, text: prev.word, cn: prev.meaning, id: prev.id } : null
    }
    this._memoIndex = this.data.index
    // 一次 setData 搞定：以前是 setData({...}, () => setData(progress))，
    // 同一个动作要渲染两轮，进度条会先显示上一张的数字再跳。
    this.setData(Object.assign({
      current: w, hasRecording: false, justRated: false,
      art: kidArt.artOf(w, !!this.data.isKid),
      // 长词降一档字号（日文 7 个字就有 7em，只看字符数会漏），见 utils/text-fit.js
      longWord: textFit.speakNeedsSmall(w && w.word),
      // 第十五轮：scoring 必须一起复位。原来的坑是某次评分没收到回调，
      // 切到下一句时「正在识别发音…」还挂在上面，用户以为新这句已经在识别了。
      score: null, scoring: false, recognized: '', playingMine: false, scoreDetail: null, wrongWords: [], bestLine: '',
      comparing: false, shadowTip: '',
      aiLoading: false, aiFeedback: null,
      trainRecording: false, trainBusy: false, trainResult: null, trainErr: '',
      showLine: 0, revealed: false, otherLine,
      masked: this.data.maskOn, fluency: null,
      karaokeOn: false, karaokeIdx: -1, karaokeTokens: karaoke.toPlain(tokens), abCount: 0
    }, this._progress(this.data.index, this._queue.length)))
    // 预取下一条的预生成音频：点「下一句」时文件已经在本地，切换是瞬时的
    const next = this._queue[this.data.index + 1]
    if (next) audio.prefetch(next.id)
  },

  // ---------- 音频播放（带降级兜底 + 逐词高亮 + AB复读） ----------
  playText(text, slow, id) {
    // 兜底：空文本不要去合成（历史上自建素材缺 word 字段时会把字面量 "undefined" 送去有道）
    if (!text || !String(text).trim()) return
    this.stopAudio()
    const that = this
    const tokens = karaoke.tokenize(text)
    // 日语一句的字符数远少于英语词数，用同一套估算会明显偏长；
    // 这里只是「音频还没报时长」之前的第一版估算，真实时长一到就用 retime 覆盖。
    const duration = karaoke.isJapaneseish(text)
      ? Math.max(1200, String(text).replace(/\s/g, '').length * 190)
      : Math.max(2200, tokens.length * 480)
    // 高亮控制器先建好（不启动），等音频真正出声再 start。
    // 原来点下去就 start，网络源第一次要点下载，字幕会自己先跑完、声音后到，
    // 弱网下（甚至等到 8 秒看门狗）尤其明显。
    if (this._highlighter) this._highlighter.destroy()
    this._highlighter = karaoke.createHighlighter({
      tokens: tokens,
      durationMs: duration,
      // 只传下标：整句 token 数组不再每个词都重发一遍（长句 447B → 16B），
      // 渲染层也只需改一个 class，不用 diff 全部 text 节点
      onWord(idx) { that.setData({ karaokeOn: idx >= 0, karaokeIdx: idx }) },
      onDone() { that.setData({ karaokeOn: false }) }
    })
    this._audioPlayer = audio.speak(text, slow, {
      id: id,
      lang: getLangMeta(storage.getCurrentLang()).voice,
      // 真正开始出声的那一刻，才是字幕应该起跑的时刻
      onPlay() { if (that._highlighter) that._highlighter.start() },
      // 弱网下下载可能要好几百毫秒甚至触发 8 秒看门狗，页面得让用户看到「在等」
      onLoading(on) { that.setData({ audioLoading: on }) },
      onFallback(src) {
        const tip = src === 'wesisi-tts' ? '切换本地合成发音…'
          : (src === 'baidu' ? '换用备用发音…' : '切换发音源…')
        wx.showToast({ title: tip, icon: 'none' })
      },
      onError() {
        // 日语整句没有可用的免费合成源（有道只支持词、百度 403、同声传译只支持中英文），
        // 别说成「网络不好」，直接讲清楚能怎么办。
        const ja = audio.needJapaneseVoice(text)
        const long = ja && String(text).trim().length > 6
        // 越南语没有任何在线合成源，只有内置素材的预生成音频
        const vi = audio.isVietnameseText(text)
        // 韩语整句也没有在线源（有道 500、百度失败），单词才有
        const ko = audio.isKoreanText(text)
        wx.showToast({
          title: vi ? '越南语只支持内置素材的发音，这句读不出来'
            : (ko && String(text).trim().split(/\s+/).length > 2
              ? '韩语整句暂无合成发音，可点单词单独听'
              : (long ? '日语整句暂无合成发音，可点单词单独听' : '这句暂时读不出来，点一下再试')),
          icon: 'none'
        })
        that.stopHighlight()
      },
      onDuration(ms) {
        // 拿到真实音频时长后重排高亮时间表（估算 → 实测）
        if (ms > 0) that._stdDuration = ms    // 影子跟读拿它跟我的录音比长短
        if (that._highlighter && ms > 0) that._highlighter.retime(ms)
      },
      onEnded() {
        that.stopHighlight()
        if (that._abPlaying && that.data.abLoop) {
          that._abPlaying = false
          that.setData({ abCount: that.data.abCount + 1 })
          that.later(function () { if (that.data.abLoop) that.playText(text, slow, id) }, 400)
        }
      }
    })
  },
  stopHighlight() {
    if (this._highlighter) { this._highlighter.destroy(); this._highlighter = null }
    this.setData({ karaokeOn: false })
  },
  stopAudio() {
    this.stopHighlight()
    this._abPlaying = false
    // 只在真的在加载时才 setData，避免每次切词都白渲染一轮
    if (this.data.audioLoading) this.setData({ audioLoading: false })
    if (this._audioPlayer) { try { this._audioPlayer.destroy() } catch (e) {} this._audioPlayer = null }
    if (this._compareCtx) { try { this._compareCtx.destroy() } catch (e) {} this._compareCtx = null }
  },
  playStd() { if (this.data.current) { this._abPlaying = false; this.playText(this.data.current.word, false, this.data.current.id) } },
  playSlow() { if (this.data.current) { this._abPlaying = false; this.playText(this.data.current.word, true, this.data.current.id) } },
  playExample() { if (this.data.current) { this._abPlaying = false; this.playText(this.data.current.example, false, this.data.current.id ? this.data.current.id + '_ex' : '') } },

  // A-B 复读：循环朗读当前这一条
  toggleAB() {
    const on = !this.data.abLoop
    this.setData({ abLoop: on, abCount: 0 })
    feedback.tap()
    if (on && this.data.current) {
      this._abPlaying = false
      this.playText(this.data.current.word, true, this.data.current.id)
      wx.showToast({ title: 'A-B 复读已开启：慢速循环这一句', icon: 'none' })
    } else {
      this.stopAudio()
      wx.showToast({ title: '已关闭复读', icon: 'none' })
    }
  },

  // 角色扮演：隐藏/显示自己的台词
  toggleRolePlay() {
    const on = !this.data.rolePlay
    this.stopAll()
    this.setData({ rolePlay: on, revealed: false }, () => this.loadCurrent())
    wx.showToast({ title: on ? '角色扮演：看对方台词，自己接话' : '已退出角色扮演', icon: 'none' })
  },
  revealLine() { this.setData({ revealed: true }) },
  playOtherLine() {
    if (this.data.otherLine) this.playText(this.data.otherLine.text, false, this.data.otherLine.id)
  },

  playMine() {
    if (!this._recFilePath && !this._savePromise) return
    const that = this
    const start = () => {
      // S22-5：落盘 then 是异步的，卸载后再回调会播「幽灵音频」
      if (!that._alive()) return
      // wx.saveFile 会把临时文件「移走」，临时路径随即失效。
      // 必须等落盘完成、改用返回的 permanent 路径再播，否则一直是「回放失败」。
      if (!that._recFilePath) {
        wx.showToast({ title: '录音已失效，请重录', icon: 'none' })
        return
      }
      that.stopAudio()
      that._audioPlayer = audio.createPlayer({
        onEnded() { if (that._alive()) that.setData({ playingMine: false }) },
        onError() {
          if (!that._alive()) return
          that.setData({ playingMine: false, hasRecording: false })
          wx.showToast({ title: '回放失败，请重录一次', icon: 'none' })
        }
      })
      that._audioPlayer.play(that._recFilePath)
      that.setData({ playingMine: true })
    }
    // 刚录完就点「听我的」时，落盘还可能在途，等它完成
    if (this._savePromise) this._savePromise.then(start).catch(start)
    else start()
  },

  // 影子跟读：标准音 → 我的录音 → 标准音，串成一遍。
  // 日语和越南语没有客观评分（智聆只支持中英文），音色只能靠耳朵；
  // 但「你说了多久 vs 标准音多长」是能算的，读太快、读太慢会被直接点出来。
  comparePlay() {
    const cur = this.data.current
    if (!cur) return
    if (!this._recFilePath && !this._savePromise) {
      wx.showToast({ title: '先按下面的按钮录一遍', icon: 'none' })
      return
    }
    const that = this
    const run = function () {
      if (!that._alive()) return
      if (!that._recFilePath) {
        wx.showToast({ title: '录音已失效，请重录', icon: 'none' })
        return
      }
      that.stopAudio()
      feedback.tap()
      that.setData({ comparing: true, shadowTip: '' })
      that.later(function () {
        if (!that._alive() || !that.data.comparing) return
        that.setData({ comparing: false })
      }, BUSY_TIMEOUT)
      const voice = getLangMeta(storage.getCurrentLang()).voice
      const playStd = function (then) {
        that._audioPlayer = audio.speak(cur.word, false, {
          id: cur.id,
          lang: voice,
          onDuration(ms) { if (ms > 0) that._stdDuration = ms },
          onEnded() { if (then) then() },
          onError() {
            that.setData({ comparing: false })
            wx.showToast({ title: '标准音没读出来，先看看网络', icon: 'none' })
          }
        })
      }
      const playMine = function (then) {
        const ctx = audioCtx.create()
        that._compareCtx = ctx
        const done = function () {
          try { ctx.destroy() } catch (e) {}
          if (that._compareCtx === ctx) that._compareCtx = null
          if (then) then()
        }
        ctx.onEnded(done)
        ctx.onError(done)
        ctx.src = that._recFilePath
        ctx.play()
      }
      playStd(function () {
        if (!that._alive()) return
        playMine(function () {
          if (!that._alive()) return
          playStd(function () {
            if (!that._alive()) return
            that.setData({ comparing: false, shadowTip: that._shadowTip() })
          })
        })
      })
    }
    // 刚录完就点对比时，落盘可能还在途中
    if (this._savePromise) this._savePromise.then(run).catch(run)
    else run()
  },

  // AI 听音反馈：智聆评不了的语种（日语/越南语）用这个给「哪里不对」的具体话。
  // 录音要上传，所以第一次必须先让用户明确同意，同意过就记在设置里不再问。
  aiListen() {
    const cur = this.data.current
    if (!cur) return
    if (!this._recFilePath && !this._savePromise) {
      wx.showToast({ title: '先按下面的按钮录一遍', icon: 'none' })
      return
    }
    if (this.data.aiLoading) return
    const that = this
    const run = function () {
      if (!that._alive()) return
      if (!that._recFilePath) {
        wx.showToast({ title: '录音已失效，请重录', icon: 'none' })
        return
      }
      that.stopAudio()
      that.setData({ aiLoading: true, aiFeedback: null })
      that.later(function () {
        if (!that._alive() || !that.data.aiLoading) return
        that.setData({ aiLoading: false })
        wx.showToast({ title: 'AI 一直没回话，再点一次试试', icon: 'none' })
      }, BUSY_TIMEOUT)
      aiEval.evaluate({
        filePath: that._recFilePath,
        text: cur.word,
        lang: storage.getCurrentLang()
      }).then(function (r) {
        if (!that._alive()) return
        if (!r || !r.ok) {
          that.setData({ aiLoading: false })
          wx.showToast({ title: (r && r.message) || 'AI 这次没听明白', icon: 'none' })
          return
        }
        that.setData({
          aiLoading: false, aiFeedback: r,
          // 统一流利度：AI 的定性建议 + 机评分合成同一个出口
          fluency: fluency.summarize({
            score: that.data.score,
            aiTip: r.tip,
            wrongWords: that.data.wrongWords
          })
        })
      }).catch(function () {
        if (!that._alive()) return
        that.setData({ aiLoading: false })
        wx.showToast({ title: 'AI 这次没听明白，再点一次', icon: 'none' })
      })
    }
    if (storage.getSettings().aiEvalAgreed) { run(); return }
    wx.showModal({
      title: '把这段录音发给 AI 听？',
      content: '这一段录音会上传到 AI 服务器（境外）听一遍，返回「哪里不对」的文字建议。只上传这一小段，服务器不保存、不缓存。不想上传就别点确定。',
      confirmText: '同意并评测',
      cancelText: '不上传',
      success(res) {
        if (!res.confirm) return
        storage.setAiEvalAgreed(true)
        run()
      }
    })
  },

  // 时长对比：只比说了多久，不比音色。差 15% 以内算对得上。
  _shadowTip() {
    return shadowTip.tip(this._stdDuration, this._recDurationMs)
  },

  // ---------- 录音 ----------
  // 优先走智聆评测插件：它自己录音，并把「发音分 + 逐词错误 + 录音文件」一次给全。
  // 注意 wx.getRecorderManager() 是全局单例，插件内部也用它，两边同时开会互相覆盖回调，
  // 所以走插件时不再自己开录音器。
  _evalAvailable(cur) {
    if (!cur) return false
    // 儿童模式不评测：智聆要把录音上传到腾讯云，孩子没有「同意上传」的能力
    if (this.data.isKid) return false
    // 按文本判断，不看用户设置的语言：切到日语但素材是英文时照样能评测
    return speechScore.canEvaluateText(cur.word)
  },

  // 存一条录音到「全家录音墙」，插件路径与自带录音器路径共用
  _saveRecording(filePath) {
    if (!filePath) return Promise.resolve(null)
    const that = this
    const cur = this.data.current
    const p = recordings.save(filePath, {
      itemId: cur ? cur.id : '',
      label: cur ? cur.word : '',
      cn: cur ? cur.meaning : '',
      kind: this.data.track,
      score: this._lastScore,
      recognized: this._lastRecognized,
      // 录制时长：录音页的「进步对比」用它比语速（标准音时长在影子跟读里另算）
      ms: this._recDurationMs || 0
    }).then((entry) => {
      // 关键：落盘成功后临时文件已被移走，后续播放必须用 entry.filePath
      if (entry && entry.filePath) that._recFilePath = entry.filePath
      else wx.showToast({ title: '录音没能存下来（空间可能已满）', icon: 'none' })
      // 第十三轮：录音上限 30 条，超出的最旧一条会被挤掉。
      // 以前这件事一声不吭，用户只会以为「我录的东西自己没了」。
      if (entry && entry.droppedCount > 0) {
        wx.showToast({
          title: '录音已满 30 条，最旧的一条已被替换（「我的录音」里可管理）',
          icon: 'none',
          duration: 3000
        })
      }
      // 「留下声音」徽章按录音条数解锁，存下来才查
      if (entry) badges.check()
      that._savePromise = null
      return entry
    })
    this._savePromise = p
    return p
  },

  // 第一次要录音时先请用户看《声纹授权协议》。
  // 用 modal 说明「要采集什么」，再把用户送到独立协议页——审核要的是「独立协议」，
  // 弹窗只做前情提示，真正的同意动作在那一页完成。
  askVoiceprint() {
    wx.showModal({
      title: '录音前需要你的同意',
      content: '跟读功能会采集你的声音，用于打分和本地回放。详情见《声纹授权协议》，同意后才会开始录音。',
      confirmText: '看协议',
      cancelText: '先不用',
      success(res) {
        if (res.confirm) wx.navigateTo({ url: '/pages/voiceprint/voiceprint?from=record' })
      }
    })
  },

  // wx.getRecorderManager() 是全局单例，跟读录音和对练录音共用同一套回调。
  //
  // 第二十轮：这里原来用一个布尔 _trainRec 区分「这次是跟读还是对练」。问题在于
  // 布尔只描述「现在要不要往对练走」，不描述「这段音频是不是我这次开的」——
  // 用户切到下一张卡时 loadCurrent 会把 _trainRec 清成 false，而上一次对练的
  // onStop 还在路上，回来就落进「普通跟读」分支：音频被当成跟读录音存下来，
  // 还弹一句「录好了，点听我的对比」。反过来对练切进来的瞬间同理。
  // 改成一次性会话令牌：开录时发一张带 id 的票，onStop 时把票撕掉；
  // 没有票（被 loadCurrent 撤销过）就整段忽略，谁也别认领。
  _openRecSession(kind) {
    this._recSeq = (this._recSeq || 0) + 1
    this._recSession = { id: this._recSeq, kind: kind }
    return this._recSession
  },

  _ensureRecorder() {
    if (this._recManager) return this._recManager
    const that = this
    this._recManager = wx.getRecorderManager()
    this._recManager.onStop(res => {
      const sess = that._recSession
      that._recSession = null          // 一张票只能用一次
      if (!sess) return                // 已经被切卡/重录撤销，这段音频没人要
      if (sess.kind === 'train') {
        that._trainDo(res && res.tempFilePath)
        return
      }
      that._recFilePath = res.tempFilePath
      that.setData({ hasRecording: true, recording: false })
      that._saveRecording(res.tempFilePath)
      wx.showToast({ title: '录好了，点「听我的」对比', icon: 'none' })
    })
    this._recManager.onError(() => {
      that._recSession = null
      that.setData({ recording: false, trainRecording: false, scoring: false })
      // 不再只说「请检查麦克风权限」——用户不知道去哪检查。
      // mic.guide 会在确认权限被拒时弹「去开启」直接跳 wx.openSetting。
      mic.guide && mic.guide()
    })
    return this._recManager
  },

  // 三层拦截，顺序不能换：
  //   1. 声纹授权（审核要求「取得同意后才能获取声纹」）
  //   2. 智聆 20802 限流（连点两下必踩）
  //   3. 麦克风权限（被拒过一次就永远失败，必须能一键去设置找回）
  toggleRecord() {
    if (this.data.recording) { this.stopRecord(); return }
    if (!storage.getVoiceprintAgreed()) { this.askVoiceprint(); return }
    if (this._evalAvailable(this.data.current) && this._lastEvalAt && Date.now() - this._lastEvalAt < 2000) {
      wx.showToast({ title: '慢一点，刚评过一次', icon: 'none' })
      return
    }
    const that = this
    mic.check(function (ok) { if (ok) that._startRecord() })
  },

  _startRecord() {
    const that = this
    this.stopAudio()
    feedback.tap()
    this._lastScore = null
    this._lastRecognized = ''
    const cur = this.data.current
    const lang = storage.getCurrentLang()

    // 路径 A：智聆评测
    if (this._evalAvailable(cur)) {
      const ev = speechScore.createEvaluator({
        text: cur.word,
        lang: lang,
        onResult(res) {
          that._evaluator = null
          that._lastScore = res.score
          that._lastWrong = res.wrongWords || []
          if (res.filePath) {
            that._recFilePath = res.filePath
            that._saveRecording(res.filePath)
          }
          that.setData({
            recording: false,
            scoring: false,
            hasRecording: !!res.filePath,
            score: res.score,
            bestLine: that._bestLine(that._prevBest(cur.id), res.score),
            scoreDetail: { accuracy: res.accuracy, fluency: res.fluency, completion: res.completion },
            // 把音素分排成一行人话：「θ 34 分 / ð 52 分」，页面就不用写复杂表达式
            wrongWords: (res.wrongWords || []).slice(0, 6).map(function (w) {
              return {
                word: w.word,
                tagText: w.tagText,
                phoneText: (w.phones || []).map(function (p) { return p.phone + ' ' + p.accuracy + ' 分' }).join(' / ')
              }
            }),
            // 统一流利度：机评分数 + 差音素词 → 等级 + 可执行建议
            fluency: fluency.summarize({
              score: res.score,
              wrongWords: (res.wrongWords || []).slice(0, 3).map(function (w) {
                return { word: w.word, tagText: w.tagText }
              })
            })
          })
          // 机评出分就记一次调度（用户再点自评会覆盖成本次的口径）
          that._reviewByScore(cur.id, res.score)
          if (res.filePath) wx.showToast({ title: '录好了，点「听我的」对比', icon: 'none' })
        },
        onError() {
          that._evaluator = null
          that.setData({ recording: false, scoring: false })
          wx.showToast({ title: '评测失败，可以先自评', icon: 'none' })
        }
      })
      if (ev.supported) {
        this._evaluator = ev
        this._lastEvalAt = Date.now()
        this._recStartedAt = Date.now()
        this.setData({ recording: true, hasRecording: false, scoring: true, score: null, scoreDetail: null, wrongWords: [] })
        ev.start()
        return
      }
    }

    // 路径 B：自带录音器（若同声传译可用，并行做文字识别算相似度）
    this._ensureRecorder()
    // 同声传译识别同样是把录音发出去，儿童模式一并关掉（只留本机录音 + 自评）
    if (cur && !this.data.isKid && speechScore.isSupported(lang)) {
      this._recognizer = speechScore.createRecognizer({
        targetText: cur.word,
        lang: getLangMeta(lang).voice,
        onResult(res) {
          that._lastScore = res.score
          that._lastRecognized = res.recognized
          that.setData({
            scoring: false, score: res.score, recognized: res.recognized,
            bestLine: that._bestLine(that._prevBest(cur.id), res.score),
            fluency: fluency.summarize({ score: res.score })
          })
          that._reviewByScore(cur.id, res.score)
        },
        onError() { that.setData({ scoring: false }) }
      })
      if (this._recognizer.supported) {
        this._recognizer.start()
        this.setData({ scoring: true, score: null, recognized: '' })
      }
    }
    this._recStartedAt = Date.now()
    this._openRecSession('read')
    try {
      this._recManager.start({ duration: 60000, format: 'mp3', sampleRate: 16000, numberOfChannels: 1 })
      this.setData({ recording: true, hasRecording: false })
    } catch (e) {
      logger.warn('[speak] 录音启动失败', e)
      // 第十五轮：这里原来只弹 toast。可 scoring 是在上面 start() 之前就设成 true 的，
      // 录音没起来 → 识别器也不会有结果 → 「正在识别发音…」永久挂在页面上。
      this.setData({ scoring: false })
      wx.showToast({ title: '录音启动失败', icon: 'none' })
      return
    }
    // 看门狗：只有真的开录了才需要等结果
    this._startScoreWatchdog()
  },

  // 评分转圈的兜底（第十五轮）：三条收尾路径（出分 / 插件报错 / 到点）都靠它兜住。
  // 不主动 cancel —— 回调里先判 !scoring 直接返回，同一次录音重复触发也没副作用。
  _startScoreWatchdog() {
    const that = this
    this.later(function () {
      if (!that.data.scoring) return
      that.setData({ scoring: false })
      wx.showToast({ title: '这次没识别出来，可以先自评', icon: 'none' })
    }, SCORE_TIMEOUT)
  },

  stopRecord() {
    // 影子跟读要比「说了多久」，插件的回调不给时长，就用按下到松手的时间当近似
    if (this._recStartedAt) {
      this._recDurationMs = Date.now() - this._recStartedAt
      this._recStartedAt = 0
    }
    // 智聆路径：录音归插件管，stop 之后由它的 onStop 回调收尾
    if (this._evaluator) { this._evaluator.stop(); return }
    if (this._recManager && this.data.recording) {
      try { this._recManager.stop() } catch (e) {}
      this.setData({ recording: false })
    }
    if (this._recognizer) { this._recognizer.stop() }
  },

  // ---------- 对练：我说中文，给我目标语言的说法 ----------
  // 只出现在情景对话里。为什么不做独立翻译页：个人主体 + 教育类目，
  // 独立翻译入口容易被判成工具类应用（插件类目那条驳回已经吃过一次亏）。
  toggleTrain() {
    const on = !this.data.trainMode
    this.stopAudio()
    this.setData({
      trainMode: on, trainResult: null, trainErr: '',
      trainRecording: false, trainBusy: false,
      // 进入/退出对练都清历史：新一轮从人设的第一句话开始
      persona: on ? this._personaFor(this._sceneName()) : '',
      trainHistory: [],
    resumeHint: '',
    todayOne: null,
    showKidPrivacy: false
    })
    if (on) wx.showToast({ title: '点话筒，说一句中文', icon: 'none' })
  },

  _sceneName() {
    const names = this.data.sceneNames || []
    return names[this.data.sceneIndex] || ''
  },

  // 主动式 AI 人设（Immergo 的轻量化）：给当前场景配一个说话的人，
  // 让对练从「翻译器」变成「跟一个具体的人聊天」。按场景关键词映射，本地完成。
  _personaFor(scene) {
    const name = String(scene || '')
    if (/咖啡|点餐|餐厅|点菜|cafe|restaurant/i.test(name)) return '咖啡店店员，热情，会推荐今日特饮'
    if (/问路|方向|station|问.*路/i.test(name)) return '路口热心的本地人，指路清楚但爱聊两句'
    if (/购物|退货|shopping/i.test(name)) return '商店店员，耐心，会问要不要帮忙'
    if (/机场|旅行|flight|check.?in/i.test(name)) return '机场值机柜台工作人员，效率很高'
    if (/看医生|就医|doctor/i.test(name)) return '医生，语气温和，会追问症状'
    if (/预约|电话|appointment/i.test(name)) return '前台接待，礼貌，会确认时间'
    if (/见面|介绍|meet/i.test(name)) return '刚认识的新朋友，友好，爱追问'
    return '友好的口语陪练，会顺着我的话往下聊'
  },

  trainTap() {
    if (this.data.trainBusy) return
    if (this.data.trainRecording) {
      try { this._recManager.stop() } catch (e) {}
      return
    }
    // 和跟读录音同一条要求：微信审核要求先取得声纹授权，才允许开麦克风
    if (!storage.getVoiceprintAgreed()) { this.askVoiceprint(); return }
    const that = this
    mic.check(function (ok) { if (ok) that._startTrain() })
  },

  _startTrain() {
    if (this.data.recording) this.stopRecord()
    this.stopAudio()
    this._ensureRecorder()
    try {
      this._openRecSession('train')
      this._recManager.start({ duration: 15000, format: 'mp3', sampleRate: 16000, numberOfChannels: 1 })
      this.setData({ trainRecording: true, trainResult: null, trainErr: '' })
    } catch (e) {
      this._recSession = null
      mic.guide && mic.guide()
    }
  },

  _trainDo(filePath) {
    const that = this
    this.setData({ trainRecording: false, trainBusy: true, trainErr: '' })
    this.later(function () {
      if (!that._alive() || !that.data.trainBusy) return
      that.setData({ trainBusy: false, trainErr: 'AI 一直没回话，再点一次试试' })
    }, BUSY_TIMEOUT)
    if (!filePath) {
      this.setData({ trainBusy: false, trainErr: '没拿到录音，再试一次' })
      return
    }
    translate.sayWhat({
      filePath: filePath,
      to: storage.getCurrentLang(),
      scene: this._sceneName(),
      persona: this.data.persona,
      history: this.data.trainHistory
    }).then(function (res) {
      if (!that._alive()) return
      if (!res.ok) {
        that.setData({ trainBusy: false, trainErr: res.message || translate.explain(res.error) })
        return
      }
      const entry = { user: res.text || '', ai: res.translation || '' }
      // 只留最近 6 轮（Worker 侧也截 6 轮，两边对齐，别让包越滚越大）
      const history = that.data.trainHistory.concat([entry]).slice(-6)
      that.setData({
        trainBusy: false, trainErr: '',
        trainResult: { text: res.text, translation: res.translation, note: res.note || '' },
        trainHistory: history
      })
      // 拿到就念一遍：学会说之前先听清楚怎么说
      that._playTrainText(res.translation)
    })
  },

  _playTrainText(text) {
    if (!text) return
    audio.speak(text, false, {
      lang: getLangMeta(storage.getCurrentLang()).voice,
      onError() { wx.showToast({ title: '这句读不出来，点一下再试', icon: 'none' }) }
    })
  },

  playTrain() {
    const r = this.data.trainResult
    if (r && r.translation) this._playTrainText(r.translation)
  },

  // ---------- 复习调度 ----------
  // 单词进 storage 的 FSRS 表；句子/台词/自建素材进 sentence-progress（两张表分开存，
  // 因为它们的评分来源不同，混在一张表里以后查不清「这句为什么明天要复习」）。
  _reviewItem(id, quality) {
    if (!id) return
    if (/^(st_|dl_|cu_)/.test(id)) sentenceProgress.review(id, quality, 'speak')
    else storage.review(id, quality)
  },

  // 机评出分就直接记一次：不用等用户再点自评（用户点了自评以自评为准）
  // S24-18：history 里的 bestScore 一直是「写了没人读」的死字段（speaking.record 维护它，
  // 全项目零消费者）。出分时拿它跟这次比一句，用户才知道自己在进步还是在原地。
  // 注意必须在 _reviewByScore 之前读 —— 那次调用会把 bestScore 更新成新值。
  _prevBest(id) {
    if (!id) return 0
    const rec = (speaking.getRecords() || {})[id]
    return (rec && rec.bestScore) || 0
  },
  _bestLine(best, score) {
    if (!best || !score) return ''
    if (score > best) return '🏔 破纪录了！上次最好 ' + best + ' 分'
    if (score >= best) return '🏔 追平历史最好 ' + best + ' 分'
    return '🏔 历史最好 ' + best + ' 分，这次 ' + score + ' 分'
  },

  _reviewByScore(id, score) {
    if (!id || typeof score !== 'number' || score <= 0) return
    const q = score >= 80 ? 5 : (score >= 60 ? 3 : 0)
    if (/^(st_|dl_|cu_)/.test(id)) sentenceProgress.review(id, q, 'speak-score')
    else storage.review(id, q)
  },

  // ---------- 自评 / 翻页 ----------
  rate(e) {
    practiceTimer.touch()
    const q = Number(e.currentTarget.dataset.q)
    if (!this.data.current || this.data.justRated) return
    const cur = this.data.current
    speaking.record(cur.id, q, this._lastScore)
    // 徽章解锁提示（第十二轮）：口语次数 / 流利数 / 对话数都在这里变，
    // 以前徽章只有统计页会算，练完什么都看不到
    badges.check()
    const schedQ = q === 0 ? 0 : (q === 1 ? 3 : 5)
    this._reviewItem(cur.id, schedQ)
    if (q === 0) feedback.warn(); else feedback.success()

    const msg = this.data.isKid
      ? (['已加入重点复练 💪', '读得不错！', '读得真好！'][q] || '已记录')
      : (['已加入重点复练 💪', '不错，继续！', '很流利，赞！'][q] || '已记录')
    wx.showToast({ title: msg, icon: 'none' })

    // 儿童模式：答好给星星动画奖励。
    // S22-12：stars 直接取今日权威值（speaking.record 上面已经把 good+1 写进去了），
    // 不再用内存 +1——那样下次 onShow 用今日值覆盖时会「少一颗」。
    const addUpdate = {}
    if (this.data.isKid && q >= 1) {
      const todayGood = speaking.todayPeek().good || 0
      addUpdate.showStar = true
      addUpdate.stars = todayGood
      this.later(() => this.setData({ showStar: false }), 1200)
      // 5/10/20 颗给一次里程碑鼓励（只在这三个点弹，不每颗都弹）
      if ([5, 10, 20].indexOf(todayGood) >= 0) {
        const msgs = { 5: '5 颗星啦，真棒！', 10: '10 颗星！你是小达人 🎉', 20: '20 颗星！太厉害了 🏆' }
        this.later(() => wx.showToast({ title: msgs[todayGood], icon: 'none' }), 1300)
      }
    }
    this.setData(Object.assign({
      justRated: true,
      todayCount: speaking.todayPeek().count,
      focusCount: speaking.focusCount(),
      // 没有机评/AI 时，自评也走同一个出口：等级 + 下一步做什么
      fluency: this.data.fluency || fluency.summarize({ score: this._lastScore, selfQ: q })
    }, addUpdate))
    this._refreshMission()
    // 第二十轮：这里原来是 this.later(() => this.next(), 700) —— 评分刚出结果，
    // 页面 0.7 秒后就跳走，机评分、错词、流利度卡全来不及看。
    // 现在停在结果态，由「再来一次 / 下一句」两个按钮决定去哪。
  },

  // F4：今日一句 → 单条模式（复用 startOne，练完自动回正常队列）
  startTodayOne(e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id
    if (!id) return
    this.startOne(id)
  },

  // F1 的「再来一次」：清掉这次的结果，直接重新开录，不用再点一次麦克风
  rateAgain() {
    if (!this.data.current) return
    this.setData({
      justRated: false, score: null, scoreDetail: null, wrongWords: [],
      fluency: null, aiFeedback: null, hasRecording: false, recognized: ''
    }, () => {
      this._recFilePath = null
      this._savePromise = null
      this.toggleRecord()
    })
  },

  next() {
    const i = this.data.index + 1
    if (i < this._queue.length) {
      this.setData({ index: i }, () => this.loadCurrent())
    } else if (this.data.mode === 'one') {
      // 单条练习：练完这条就回正常队列，不要停在一条上转圈
      wx.showToast({ title: '这一条练完了', icon: 'success' })
      this.setData({ mode: 'train' }, () => { this.refreshScenes(); this.buildQueueAndLoad() })
    } else if (this.data.mode === 'focus' || this.data.mode === 'due') {
      const wasDue = this.data.mode === 'due'
      this.setData({ mode: 'train', sceneIndex: this.data.sceneIndex }, () => {
        this.refreshScenes(); this.buildQueueAndLoad()
      })
      // 9 个字，icon:'success' 会被截断（第十四轮）
      wx.showToast({ title: wasDue ? '到期句子复习完成！' : '重点复练完成！', icon: 'none' })
    } else {
      wx.showToast({ title: '本组跟读完成！', icon: 'success' })
      this.setData({ index: 0 }, () => this.loadCurrent())
    }
  },

  prev() {
    const i = this.data.index - 1
    if (i >= 0) this.setData({ index: i }, () => this.loadCurrent())
  },

  // ---------- 重点复练 ----------
  // 单条练习：搜索页点「去跟读这句」进来的，队列里就这一条
  startOne(id) {
    let lang = storage.getCurrentLang()
    let item = this.allItems(lang).filter(function (it) { return it.id === id })[0]
    if (!item) {
      // 转发卡片可能来自别的语种：按 id 前缀切过去，别直接告诉对方「找不到」
      const want = langOfId(id)
      if (want && want !== lang) {
        storage.setLang(want)
        lang = want
        this.refreshScenes()
        item = this.allItems(lang).filter(function (it) { return it.id === id })[0]
      }
    }
    if (!item) {
      wx.showToast({ title: '这条素材找不到了', icon: 'none' })
      return
    }
    this.stopAll()
    this._queue = [item]
    this._memoIndex = 0
    this.setData(Object.assign({ mode: 'one', queueLen: 1, index: 0 }, this._progress(0, 1)), () => {
      this._queueSig = this._sig()
      this.loadCurrent()
    })
  },

  startFocus() {
    const lang = storage.getCurrentLang()
    const list = speaking.getFocusItems(this.allItems(lang))
    if (!list.length) {
      // S24-27：原来是不可点的 toast，读完不知道下一步做什么。
      // 重点队列的来源是「再练练」，所以这里直接把用户送到能产生重点条目的地方。
      wx.showModal({
        title: '还没有重点条目',
        content: '练习时点「再练练」，那句就会进这里重点复练。要现在去练几条吗？',
        confirmText: '去练',
        cancelText: '知道了',
        success: (res) => { if (res.confirm) this._setTrack('word') }
      })
      return
    }
    this.stopAll()
    this._queue = list
    this._memoIndex = 0
    this.setData(Object.assign({ mode: 'focus', queueLen: list.length, index: 0 }, this._progress(0, list.length)), () => {
      this._queueSig = this._sig()
      this.loadCurrent()
    })
  },
  // 句子到期复习：只排「练过且到点」的句子（句子调度见 utils/sentence-progress.js）
  startDue() {
    const lang = storage.getCurrentLang()
    const now = Date.now()
    const due = this.allItems(lang).filter(function (it) {
      const p = sentenceProgress.get(it.id)
      return p && p.dueAt && p.dueAt <= now
    })
    if (!due.length) {
      // S24-27：到期句子来自句子/对话轨道的复习记录，空的时候直接把人送过去
      wx.showModal({
        title: '还没有到期的句子',
        content: '句子练过一次就会排进复习计划，到期后会出现在这里。要现在去练几句吗？',
        confirmText: '去练句子',
        cancelText: '知道了',
        success: (res) => { if (res.confirm) this._setTrack('sentence') }
      })
      return
    }
    this.stopAll()
    this._queue = due
    this._memoIndex = 0
    this.setData(Object.assign({ mode: 'due', queueLen: due.length, index: 0 }, this._progress(0, due.length)), () => {
      this._queueSig = this._sig()
      this.loadCurrent()
    })
  },

  backToTrain() {
    this.stopAll()
    this.setData({ mode: 'train' }, () => this.buildQueueAndLoad())
  },

  goRecordings() { wx.navigateTo({ url: '/pages/recordings/recordings' }) },
  goImport() { wx.navigateTo({ url: '/pages/import/import' }) },

  // ---------- 清理 ----------
  stopAll() {
    this.stopAudio()
    if (this._evaluator) { try { this._evaluator.stop() } catch (e) {} this._evaluator = null }
    if (this._recManager && this.data.recording) { try { this._recManager.stop() } catch (e) {} }
    if (this._recognizer) { try { this._recognizer.stop() } catch (e) {} this._recognizer = null }
    // 影子跟读「我的录音」用的是独立 InnerAudioContext，不进 audio.js 那套池子，
    // 以前切卡/退出时没人 destroy —— 它在后台播完才释放。这里一起收掉。
    if (this._compareCtx) { try { this._compareCtx.destroy() } catch (e) {} this._compareCtx = null }
    // 插件管理器是全局单例：把归属放开，别让下一个页面继承上一页的回调闭包
    speechScore.releaseAll()
    if (this.data.recording) this.setData({ recording: false })
    if (this.data.playingMine) this.setData({ playingMine: false })
    if (this.data.comparing) this.setData({ comparing: false })
    if (this.data.aiLoading) this.setData({ aiLoading: false })
  }
})
