const storage = require('../../utils/storage')
const speaking = require('../../utils/speaking')
const sentences = require('../../utils/sentences')
const recordings = require('../../utils/recordings')
const backupFile = require('../../utils/backup-file')
const weekly = require('../../utils/weekly')
const csvUtil = require('../../utils/csv')
const diagnostics = require('../../utils/diagnostics')
const health = require('../../utils/health')
const feedback = require('../../utils/feedback')
const achievements = require('../../utils/achievements')
const shareCopy = require('../../utils/share-copy')
const prompt = require('../../utils/prompt')
const theme = require('../../utils/theme')
const familyBackup = require('../../utils/family-backup')
const ttsCache = require('../../utils/tts-cache')
const audio = require('../../utils/audio')
const onlineData = require('../../utils/online-data')
const aiLookup = require('../../utils/ai-lookup')
const logger = require('../../utils/logger')
const { getWords } = require('../../utils/words')
const modePicker = require('../../utils/mode-picker')
const pageTimers = require('../../utils/page-timers')
const chartPalette = require('../../utils/chart-palette')
const { langOfId, getLangMeta } = require('../../utils/lang')
const sentenceProgress = require('../../utils/sentence-progress')
const badgeStories = require('../../utils/badges')
const nav = require('../../utils/nav')

const app = getApp()

// 备份导入的长度上限（字符数）。一份 821 词的备份约 58KB，
// wx.showModal 的可编辑输入框粘到 20K 字以上在真机上就开始卡。
const IMPORT_MAX_CHARS = 200 * 1024

Page({
  behaviors: [theme],
  data: {
    stats: {}, mastered: 0, accuracy: 0, dailyGoal: 20,
    levels: [], days: [], speak: {},
    calendar: [], unlockedCount: 0, badges: [], shareTitle: '',
    feedbackEnabled: true, feedbackSound: true, fontScale: 1, darkMode: false, ttsCacheKb: 0, voiceprintAgreed: false,
    recCount: 0, recKb: 0, recMaxMb: 6, recText: '还没录过', aiCacheCount: 0, backupText: '',
    langNote: '',
    // S24-20 儿童星星罐（近 7 天，纯展示，不新增存储）
    starCups: [], starTotal: 0,
    // S24-23 各语种投入分布（纯 DOM 横条，不动 canvas）
    langBars: [],
    // 第二十九轮：是不是一次都还没练过（决定要不要显示起步卡）
    everStudied: true,
    // 第四十四轮：自检结果（默认空 —— 不点就不跑，省得每次进页面都算一遍）
    healthItems: [], healthSummary: '', healthAt: 0, healthFixes: []
  },
  // 第二十九轮：起步卡上的出口
  goLearn() { wx.switchTab({ url: '/pages/learn/learn' }) },
  // 定时器登记（第十一轮）：导入成功后 800/900ms reLaunch
  later(fn, ms) { return pageTimers.later(this, fn, ms) },
  onHide() { pageTimers.clear(this) },
  onUnload() { pageTimers.clear(this) },
  onShow() {
    this.syncTheme()
    // S22-9：以前这里在 refresh() 之后又发 6 次独立 setData（ttsCache/aiCache/
    // backup/录音占用），一次进页就是 7 次 setData。改成先算好辅助数据交给
    // refresh()，由它合并成一次大 setData。
    this.refresh(this._auxData())
    // S22-16：首页「去备份」带来的一次性意图，滚到备份卡。
    // nav.takeIntent 取走即删，普通进入统计页不会触发。
    const intent = nav.takeIntent('pages/stats/stats')
    if (intent && intent.scroll === 'backup') {
      this.later(function () {
        wx.pageScrollTo({ selector: '.data-card', offset: -20, duration: 300 })
      }, 120)
    }
  },
  // 与页面主数据无关的「本地占用」类只读信息（S22-9 从 onShow 抽出）
  _auxData() {
    const out = {}
    try { out.ttsCacheKb = Math.round(ttsCache.totalBytes() / 1024) } catch (e) { out.ttsCacheKb = 0 }
    try {
      out.aiCacheCount = aiLookup.cacheInfo().count
    } catch (e) {
      out.aiCacheCount = 0
    }
    out.backupText = this.buildBackupText()
    try {
      const ru = recordings.usage()
      // wxml 里不能用方法调用（{{x.toFixed(1)}} 会被编译成「unexpected token .」），
      // 所有格式化都在这里算好，模板只做字符串拼接。
      const mb = ru.bytes / 1048576
      const size = mb >= 1 ? mb.toFixed(1) : (ru.bytes / 1024).toFixed(2)
      out.recCount = ru.count
      out.recKb = Math.round(ru.bytes / 1024)
      out.recMaxMb = Math.round(ru.maxBytes / 1048576)
      // 条数上限也要露出来（第十三轮）：超出 30 条会挤掉最旧的一条，
      // 但界面上从来没说过有 30 条这个上限，用户只会觉得录音自己消失了。
      out.recText = ru.count > 0
        ? ru.count + ' / ' + ru.maxKeep + ' 条 · ' + size + ' MB / ' + Math.round(ru.maxBytes / 1048576) + ' MB'
        : '还没录过（上限 ' + ru.maxKeep + ' 条）'
    } catch (e) { logger.warn('[stats] 读取录音占用失败', e) }
    return out
  },
  // 数据没变就不重画 canvas（S22-9）：原来每次 onShow 都无条件 drawChart +
  // drawFluencyChart，两遍全量重绘，进一次统计页就画一次，即使一条数据没变。
  // 主题切换也要重画（配色变了），所以把 darkMode 并进哈希键。
  _sig(arr) { return (this.data.darkMode ? 'd|' : 'l|') + JSON.stringify(arr) },
  refresh(aux) {
    const lang = storage.getCurrentLang()
    const stats = storage.getStats()
    const prog = storage.getProgress()
    const words = getWords(lang)
    const allSpeakingItems = words.concat(sentences.getAllItems(lang))
    const settings = storage.getSettings()
    const daily = storage.getDaily()
    const speakDaily = speaking.getDaily()

    // 总正确率
    // 第十五轮：stats.totalReviews / totalCorrect 是按「档案」累加的，不分语种；
    // 而同一页的「掌握分布」「词汇分布」是按 getWords(lang) 算的当前语种。
    // 学了英语又练过日语的用户，等于把两门语言的正确率压在一张只有一门语言的图上面。
    // 这里不改表结构（要迁移老数据），只把口径说清楚。
    const accuracy = stats.totalReviews > 0
      ? Math.round(stats.totalCorrect / stats.totalReviews * 100) : 0
    const learnedLangs = {}
    Object.keys(prog).forEach(function (id) {
      const l = langOfId(id)
      if (l) learnedLangs[l] = true
    })
    Object.keys(sentenceProgress.all()).forEach(function (id) {
      const l = langOfId(id)
      if (l) learnedLangs[l] = true
    })
    const langCount = Object.keys(learnedLangs).length
    const langNote = langCount > 1
      ? '「总正确率」是 ' + langCount + ' 个语种合计的；下面的词汇分布只看「' + getLangMeta(lang).name + '」。'
      : ''

    // S24-23：把「学了哪几门」从一句备注升级成能看的分布。
    // 只统计学过的条目（词 + 句子），level >= 4 算掌握；percent 相对最多的那门，
    // 所以横条永远有一根是满的 —— 比按总词数算更直观（看得出精力花在哪）。
    const langAgg = {}
    function aggLang(id, lvl) {
      const l = langOfId(id)
      if (!l) return
      const a = langAgg[l] || (langAgg[l] = { learned: 0, mastered: 0 })
      a.learned += 1
      if (lvl >= 4) a.mastered += 1
    }
    Object.keys(prog).forEach(function (id) { aggLang(id, prog[id].level || 0) })
    Object.keys(sentenceProgress.all()).forEach(function (id) { aggLang(id, 0) })
    const langKeys = Object.keys(langAgg)
    const langMax = langKeys.reduce(function (m, k) { return Math.max(m, langAgg[k].learned) }, 0)
    const langBars = langKeys
      .map(function (k) {
        const a = langAgg[k]
        const meta = getLangMeta(k)
        return {
          lang: k,
          name: (meta && meta.name) || k,
          learned: a.learned,
          mastered: a.mastered,
          percent: langMax > 0 ? Math.max(4, Math.round(a.learned / langMax * 100)) : 0
        }
      })
      .sort(function (x, y) { return y.learned - x.learned })

    // S24-20：儿童星星罐 —— 近 7 天每天「说得不错」的个数，一眼看出这周练得匀不匀。
    const jar = achievements.starJar(speakDaily, new Date(), 7)

    // 掌握分布：按 level 0..6 分桶
    const names = ['生词', '初识', '熟悉', '巩固', '掌握', '熟练', '精通']
    const colors = ['#E4E8F2', '#C9D4FF', '#A9BCFF', '#7E9BFF', '#4A6CF7', '#2E52E0', '#1B35A8']
    const counts = [0, 0, 0, 0, 0, 0, 0]
    words.forEach(w => {
      const p = prog[w.id]
      if (!p) { counts[0] += 1 }
      else { counts[Math.min(p.level, 6)] += 1 }
    })
    const max = Math.max.apply(null, counts.concat([1]))
    const levels = names.map((name, i) => ({
      name, count: counts[i], color: colors[i],
      percent: Math.round(counts[i] / max * 100)
    }))

    // 近 7 天
    const days = []
    for (let i = 6; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      const key = storage.todayKey(d)
      // 第二十八轮：取 total（练了几张卡）而不是 reviewed（含第一次学的那一次，
      // 而且按次累加会把同一天重复练的算进去，图上数值偏大且和「这 7 天」卡对不上）
      days.push({ label: (d.getMonth() + 1) + '/' + d.getDate(), value: (daily[key] && daily[key].total) || 0 })
    }

    // 口语汇总 + 打卡日历
    const speak = speaking.getSummary(lang, allSpeakingItems)
    const cal = achievements.calendar(daily, speakDaily, 28)

    // S22-14：累计三级流利度分布（生疏/一般/流利），统计页给出占比条。
    // 三段口径与单句卡的 fluency 三级一致，数据由 speaking.record 写入 daily。
    const tiers = speaking.getFluencyTiers()
    const tierTotal = tiers.tiro + tiers.proficiens + tiers.peritus
    const fluencyTiers = {
      tiro: tiers.tiro, proficiens: tiers.proficiens, peritus: tiers.peritus,
      total: tierTotal,
      tiroPct: tierTotal ? Math.round(tiers.tiro / tierTotal * 100) : 0,
      proficiensPct: tierTotal ? Math.round(tiers.proficiens / tierTotal * 100) : 0,
      peritusPct: tierTotal ? Math.round(tiers.peritus / tierTotal * 100) : 0
    }
    // 升级横幅：流利（peritus）首次过半时给一句鼓励（只展示，不做存档）
    const tierBanner = tierTotal >= 5 && tiers.peritus / tierTotal >= 0.5
      ? '🏆 说流利的比例过半啦，继续保持！'
      : ''

    // 近 14 天口语流利度趋势：每天 流利数/练习数
    const fluency = []
    for (let i = 13; i >= 0; i--) {
      const d = new Date()
      d.setDate(d.getDate() - i)
      const key = storage.todayKey(d)
      const rec = speakDaily[key] || { count: 0, good: 0 }
      fluency.push({
        label: (d.getMonth() + 1) + '/' + d.getDate(),
        count: rec.count || 0,
        rate: rec.count ? Math.round((rec.good || 0) / rec.count * 100) : 0
      })
    }

    // 掌握数（只算一次，下面复用）
    const mastered = storage.getMasteredCount(lang)

    // 成就徽章
    const badges = achievements.compute({
      speakTimes: speak.speakTimes,
      fluent: speak.fluent,
      streak: stats.streak || 0,
      mastered: mastered,
      dialogues: speak.dialogues,
      recordings: recordings.list().length
    })
    const unlockedCount = badges.filter(b => b.unlocked).length
    // 分享文案用真实数据拼，不做假徽章（没有记录就退化成邀请文案）。
    // 语种名跟当前语种走，不再写死「英语」（文案模板见 utils/share-copy.js）
    const shareTitle = shareCopy.title({
      lang: storage.getCurrentLang(),
      streak: stats.streak || 0,
      mastered: mastered,
      badges: unlockedCount
    })

    const shareSen = this._pickShareSentence(storage.getCurrentLang())
    const practiceMin = Math.round(storage.getPracticeSeconds() / 60)
    // S22-9：把 onShow 抽出的辅助数据（ttsCache/aiCache/backup/录音占用）
    // 合并进这一次 setData，进页从 7 次 setData 降到 1 次。
    // 其他 refresh() 调用点（:431/:445/:456）不传 aux，用空对象兜底。
    this.setData(Object.assign({
      stats, accuracy, levels, days, speak, fluency,
      fluencyTiers: fluencyTiers, tierBanner: tierBanner,
      calendar: cal, badges, unlockedCount, shareTitle: shareTitle,
      shareSentenceText: shareSen ? shareSen.text : '',
      shareSentenceCn: shareSen ? (shareSen.cn || '') : '',
      mastered: mastered,
      dailyGoal: settings.dailyGoal || 20,
      feedbackEnabled: settings.feedbackEnabled !== false,
      feedbackSound: settings.feedbackSound !== false,
      voiceprintAgreed: !!settings.voiceprintAgreed,
      practiceMin: practiceMin, langNote: langNote,
      langBars: langBars, starCups: jar.cups, starTotal: jar.total,
      todayLearned: (storage.getToday() || {}).learned || 0,
      // 第二十九轮：全新用户打开统计页看到的是一排 0 和空图。给一个起步卡，
      // 而不是让人对着一屏「0 / 0 / 0%」猜是不是坏了。
      everStudied: Object.keys(storage.getProgress()).length > 0,
      weekly: weekly.summarize(storage.getDaily(), storage.todayKey(), 7),
      kidAiUnlocked: storage.getKidAiUnlocked(),
      kidTip: practiceMin >= 30 ? '今天够啦，休息一下，明天再来。'
        : (practiceMin >= 15 ? '已经 15 分钟了，看看远处，让眼睛歇一会儿。'
          : '慢慢来，每天十分钟就很好。')
    }, aux || {}), () => {
      // S22-9：canvas 全量重绘很贵，数据没变就跳过。主题切换靠 _sig 里的 darkMode 触发。
      const barSig = this._sig(days)
      const fluSig = this._sig(fluency)
      if (barSig !== this._barSig) { this._barSig = barSig; this.drawChart() }
      if (fluSig !== this._fluSig) { this._fluSig = fluSig; this.drawFluencyChart() }
    })
  },
  // 设备像素比只取一次：wx.getSystemInfoSync 已废弃，且每次重画都调一次是浪费。
  // 新版基础库有 wx.getWindowInfo / wx.getDeviceInfo，老版本回退到 getSystemInfoSync。
  dpr() {
    if (this._dpr) return this._dpr
    let v = 2
    try {
      if (wx.getWindowInfo) v = wx.getWindowInfo().pixelRatio || 2
      else if (wx.getDeviceInfo) v = wx.getDeviceInfo().pixelRatio || 2
      else v = wx.getSystemInfoSync().pixelRatio || 2
    } catch (e) { v = 2 }
    this._dpr = v
    return v
  },

  drawFluencyChart() {
    const query = wx.createSelectorQuery()
    query.select('#fluencyChart').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) return
      const canvas = res[0].node
      const ctx = canvas.getContext('2d')
      const dpr = this.dpr()
      const W = res[0].width, H = res[0].height
      canvas.width = W * dpr
      canvas.height = H * dpr
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, W, H)

      const pal = chartPalette.palette(!!this.data.darkMode)
      const pts = this.data.fluency || []
      const padL = 36, padB = 30, padT = 16, padR = 12
      const chartH = H - padB - padT
      const chartW = W - padL - padR
      const slot = chartW / Math.max(pts.length - 1, 1)

      // 网格线 0/50/100%（配色跟主题走，见 utils/chart-palette.js）
      ctx.strokeStyle = pal.grid
      ctx.lineWidth = 1
      ;[0, 50, 100].forEach(function (rate) {
        const y = padT + chartH - (rate / 100) * chartH
        ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(W - padR, y); ctx.stroke()
        ctx.fillStyle = pal.label; ctx.font = '16px sans-serif'; ctx.textAlign = 'right'
        ctx.fillText(rate + '%', padL - 6, y + 5)
      })

      // 折线（只连有练习的天，无练习天跳过）
      ctx.strokeStyle = pal.line
      ctx.lineWidth = 3
      ctx.beginPath()
      let drawing = false
      const coords = []
      pts.forEach(function (p, i) {
        const x = padL + slot * i
        const y = padT + chartH - (p.rate / 100) * chartH
        coords.push({ x: x, y: y, p: p })
        if (p.count > 0) {
          if (!drawing) { ctx.moveTo(x, y); drawing = true }
          else ctx.lineTo(x, y)
        }
      })
      ctx.stroke()

      // 数据点 + 标签（每 3 天标一次）
      coords.forEach(function (c, i) {
        if (c.p.count > 0) {
          ctx.fillStyle = pal.line
          ctx.beginPath(); ctx.arc(c.x, c.y, 4, 0, Math.PI * 2); ctx.fill()
        }
        if (i % 3 === 0 || i === coords.length - 1) {
          ctx.fillStyle = pal.label; ctx.font = '14px sans-serif'; ctx.textAlign = 'center'
          ctx.fillText(c.p.label, c.x, H - 8)
        }
      })
    })
  },
  drawChart() {
    const query = wx.createSelectorQuery()
    query.select('#barChart').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) return
      const canvas = res[0].node
      const ctx = canvas.getContext('2d')
      const dpr = this.dpr()
      const W = res[0].width, H = res[0].height
      canvas.width = W * dpr
      canvas.height = H * dpr
      ctx.scale(dpr, dpr)
      ctx.clearRect(0, 0, W, H)

      const pal = chartPalette.palette(!!this.data.darkMode)
      const days = this.data.days
      const max = Math.max.apply(null, days.map(d => d.value).concat([1]))
      const padL = 30, padB = 40, padT = 20
      const chartH = H - padB - padT
      const chartW = W - padL - 10
      const slot = chartW / days.length
      const barW = Math.min(slot * 0.5, 36)

      // 网格线（配色跟主题走）
      ctx.strokeStyle = pal.grid
      ctx.lineWidth = 1
      for (let i = 0; i <= 4; i++) {
        const y = padT + chartH - (chartH / 4) * i
        ctx.beginPath()
        ctx.moveTo(padL, y)
        ctx.lineTo(W - 10, y)
        ctx.stroke()
        ctx.fillStyle = pal.label
        ctx.font = '18px sans-serif'
        ctx.textAlign = 'right'
        ctx.fillText(String(Math.round(max / 4 * i)), padL - 6, y + 6)
      }

      days.forEach((d, i) => {
        const h = max ? (d.value / max) * chartH : 0
        const x = padL + slot * i + (slot - barW) / 2
        const y = padT + chartH - h
        // 柱
        const grad = ctx.createLinearGradient(0, y, 0, padT + chartH)
        grad.addColorStop(0, pal.barTop)
        grad.addColorStop(1, pal.barBottom)
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.roundRect ? ctx.roundRect(x, y, barW, Math.max(h, 2), 6) : ctx.rect(x, y, barW, Math.max(h, 2))
        ctx.fill()
        // 数值
        if (d.value > 0) {
          ctx.fillStyle = pal.line
          ctx.font = 'bold 18px sans-serif'
          ctx.textAlign = 'center'
          ctx.fillText(String(d.value), x + barW / 2, y - 6)
        }
        // 日期
        ctx.fillStyle = pal.label
        ctx.font = '18px sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText(d.label, x + barW / 2, H - 12)
      })
    })
  },
  // ---------- 分享 ----------
  // 分享卡片带真实数据（连续打卡 / 掌握词数 / 徽章数），别人点进来直接到首页。
  // 第二十轮 F5：优先分享「我今天真正练过的那一句」，
  // 没练过就按当天日期固定挑一句（同一天刷几次页面不会换来换去，否则分享出去
  // 的三条消息各是不同句子，像随机广告）。
  _pickShareSentence(lang) {
    try {
      const sp = sentenceProgress.all()
      const ids = Object.keys(sp)
      let best = null
      for (let i = 0; i < ids.length; i++) {
        const rec = sp[ids[i]]
        if (!rec || !rec.at) continue
        if (!best || rec.at > best.at) best = { id: ids[i], at: rec.at }
      }
      const dayStart = new Date().setHours(0, 0, 0, 0)
      if (best && best.at >= dayStart) {
        const hit = sentences.getSentences(lang).filter(function (x) { return x.id === best.id })[0]
        if (hit) return hit
      }
      const pool = sentences.getSentences(lang)
      if (!pool.length) return null
      const t = new Date()
      const seed = t.getFullYear() * 1000 + (t.getMonth() + 1) * 40 + t.getDate()
      return pool[seed % pool.length]
    } catch (e) { return null }
  },

  onShareAppMessage() {
    const lang = storage.getCurrentLang()
    const sen = this._pickShareSentence(lang)
    if (sen && sen.text) {
      return {
        title: shareCopy.inviteSentence({ lang: lang, text: sen.text, cn: sen.cn }),
        path: '/pages/index/index'
      }
    }
    return {
      title: this.data.shareTitle || shareCopy.title({ lang: lang }),
      path: '/pages/index/index'
    }
  },
  onShareTimeline() {
    return { title: this.data.shareTitle || shareCopy.title({ lang: storage.getCurrentLang() }) }
  },
  copyShare() {
    const that = this
    wx.setClipboardData({
      data: (that.data.shareTitle || shareCopy.title({ lang: storage.getCurrentLang() })) + '（微信小程序「语伴」）',
      success() { wx.showToast({ title: '分享文案已复制', icon: 'success' }) }
    })
  },

  editGoal() {
    const that = this
    prompt.askNumber({
      title: '设置每日目标',
      content: '请输入每天要复习的单词数（1-200）',
      min: 1,
      max: 200,
      value: this.data.dailyGoal,
      done(n) {
        storage.setDailyGoal(n)
        that.setData({ dailyGoal: n })
        wx.showToast({ title: '已保存', icon: 'success' })
      }
    })
  },

  // 儿童模式的 AI 开关：默认关闭，要家长亲手确认一次才解锁（孩子点不出来）
  openKidAi() {
    const that = this
    if (!this.data.isKid) {
      wx.showModal({
        title: 'AI 功能默认开启',
        content: 'AI 查词、AI 听音、对练会把文字或一段录音发到境外服务器。切到儿童模式后会自动关闭。',
        showCancel: false, confirmText: '知道了'
      })
      return
    }
    if (this.data.kidAiUnlocked) {
      wx.showModal({
        title: '关掉儿童模式的 AI 功能',
        content: '关掉后 AI 听音与对练会从口语页消失，只剩本机录音和自评。',
        confirmText: '关掉', cancelText: '留着',
        success(r) {
          if (!r.confirm) return
          storage.setKidAiUnlocked(false)
          that.refresh()
          wx.showToast({ title: '已关闭', icon: 'none' })
        }
      })
      return
    }
    wx.showModal({
      title: '请家长确认',
      content: '开启后，孩子在口语页可以用 AI 听音与对练：会把一段录音发到境外 AI 服务，不保存、不用于训练。请确认你是孩子的家长或监护人。',
      confirmText: '我是家长', cancelText: '不开启',
      success(r) {
        if (!r.confirm) return
        storage.setGuardianAgreed(true)
        const ok = storage.setKidAiUnlocked(true)
        that.refresh()
        wx.showToast({ title: ok ? '已解锁，去口语页试试' : '没能解锁，再点一次', icon: 'none' })
      }
    })
  },

  // 当前档案的显示模式（儿童模式入口就放在设置里，和字体大小挨着）
  openMode() {
    const that = this
    modePicker.pick(function () {
      that.syncTheme()
      that.refresh()
      // 儿童/长辈模式也会改字号，图表要跟着重算尺寸
      that.later(function () { that.drawChart(); that.drawFluencyChart() }, 60)
    })
  },

  toggleFeedback() {
    const v = !this.data.feedbackEnabled
    storage.setFeedbackEnabled(v)
    this.setData({ feedbackEnabled: v })
    wx.showToast({ title: v ? '反馈已开启' : '反馈已关闭', icon: 'none' })
  },

  // S24-22：震动之外再加一路声音（无震动设备上正反馈为零，只有声音能补）
  toggleSound() {
    const v = !this.data.feedbackSound
    storage.setFeedbackSound(v)
    this.setData({ feedbackSound: v })
    if (v) require('../../utils/feedback').ping('success')
    wx.showToast({ title: v ? '提示音已开启' : '提示音已关闭', icon: 'none' })
  },

  setFontSize() {
    const that = this
    wx.showActionSheet({
      itemList: ['标准', '大', '超大', '小'],
      success(res) {
        const scales = [1, 1.18, 1.35, 0.9]
        storage.setFontScale(scales[res.tapIndex])
        app.refreshTheme()
        that.syncTheme()
        // 字号变了，卡片高度跟着变 → canvas 尺寸要重算，否则图会被拉伸
        that.later(function () { that.drawChart(); that.drawFluencyChart() }, 60)
        wx.showToast({ title: '字号已调整', icon: 'success' })
      }
    })
  },

  toggleDarkMode() {
    const self = this
    const v = !this.data.darkMode
    storage.setDarkMode(v)
    app.refreshTheme()
    this.syncTheme()
    // canvas 是个独立绘制层：换配色后必须重画，否则深色下还是浅色图表。
    // setData 是异步的，等这一帧渲染完再画，不然拿到的是旧底色。
    this.later(function () { self.drawChart(); self.drawFluencyChart() }, 60)
    wx.showToast({ title: v ? '已开启深色模式' : '已关闭深色模式', icon: 'none' })
  },

  // 清掉发音缓存：听力靠它提速，但占本地文件配额，空间紧张时用户得能自己清
  // 平时启动后 6 小时内不再联网查词库（省掉每次启动白拉 134KB），想马上更新点这里
  checkOnline() {
    if (!onlineData.configured()) {
      wx.showToast({ title: '这一版没配在线词库', icon: 'none' })
      return
    }
    wx.showLoading({ title: '检查中…', mask: true })
    onlineData.checkUpdate(function (r) {
      wx.hideLoading()
      if (!r.ok) {
        wx.showToast({ title: r.reason === 'network' ? '连不上服务器，稍后再试' : '词库数据有问题', icon: 'none' })
        return
      }
      if (r.updated) {
        wx.showModal({ title: '词库已更新', content: '拉到新版本了，新素材会在下次打开页面时生效。', showCancel: false })
        return
      }
      wx.showToast({ title: '已经是最新版本', icon: 'success' })
    }, { force: true })
  },

  // 声纹授权入口：协议必须「随时可查看、可撤回」，所以放在使用设置里常驻
  openVoiceprint() {
    wx.navigateTo({ url: '/pages/voiceprint/voiceprint' })
  },

  goRecordings() { wx.navigateTo({ url: '/pages/recordings/recordings' }) },

  // AI 查词缓存清理（第十六轮）
  clearAiCache() {
    const that = this
    const n = this.data.aiCacheCount
    if (!n) {
      wx.showToast({ title: '还没有 AI 查词缓存', icon: 'none' })
      return
    }
    wx.showModal({
      title: '清掉 AI 查词缓存？',
      content: '会清掉本地 ' + n + ' 条 AI 查词结果。清理后再查同一个词会重新联网（结果可能有变化）。',
      success(res) {
        if (!res.confirm) return
        aiLookup.clearCache()
        that.setData({ aiCacheCount: 0 })
        wx.showToast({ title: '已清理', icon: 'none' })
      }
    })
  },

  clearTtsCache() {
    const that = this
    const kb = Math.round(ttsCache.totalBytes() / 1024)
    if (kb <= 0) {
      wx.showToast({ title: '还没有缓存的发音', icon: 'none' })
      return
    }
    wx.showModal({
      title: '清掉发音缓存？',
      content: '会释放约 ' + kb + 'KB 空间。清理后第一次听同一句话会重新联网下载，之后又快起来。',
      success(res) {
        if (!res.confirm) return
        ttsCache.clear()
        // 第二十轮：清完缓存顺手把「本地文件播不了」的标记复位 ——
        // 用户清缓存本来就是在自救，别再让他额外点一次
        audio.resetLocal()
        wx.showToast({ title: '已清理', icon: 'none' })
        that.setData({ ttsCacheKb: 0 })
      }
    })
  },

  // 第二十轮 F3：点徽章看故事。未解锁的给「还差多少」而不是空弹窗。
  badgeStory(e) {
    const ds = e.currentTarget.dataset
    const id = ds.id
    if (!id) return
    const list = this.data.badges || []
    let b = null
    for (let i = 0; i < list.length; i++) { if (list[i].id === id) { b = list[i]; break } }
    if (!b) return
    const title = b.icon ? b.icon + ' ' + b.name : b.name
    let content = ''
    if (b.unlocked) {
      content = badgeStories.storyOf(id) || '这枚徽章已经解锁了。'
      if (b.desc) content += '\n' + b.desc
    } else {
      content = (b.desc || '继续练习就能解锁') + (b.progress ? '\n当前：' + b.progress : '')
    }
    wx.showModal({ title: title, content: content, showCancel: false, confirmText: '知道了' })
  },

  // 第二十轮：某些环境（开发者工具、个别机型）一开始读不了本地缓存文件，
  // 于是整场都走「从 CDN 流播」。这个标记以前本次运行内永久有效、没有出口，
  // 用户只能杀掉小程序重进。给一个手动「再试一次」的入口，别让人只能重启。
  retryLocal() {
    audio.resetLocal()
    wx.showToast({ title: '已重新尝试本地发音', icon: 'none' })
  },

  // ---- 备份：复制 or 存成文件（第十三轮） ----
  //
  // 原来只有「复制到剪贴板」一条路。828 词全学完的备份约 60KB，
  // 换手机时得粘进备忘录、再整段复制回来，错一个字符就整包失败 ——
  // 备份功能是有的，但真正要用的时候用不上。所以多给一条「存成文件」。
  // 「上次备份：今天 / N 天前 / 还没备份过」，超过 30 天加一句建议
  buildBackupText() {
    const ts = storage.getLastBackupAt()
    if (!ts) return '还没备份过'
    const days = Math.floor((Date.now() - ts) / 86400000)
    if (days <= 0) return '上次备份：今天'
    return '上次备份：' + days + ' 天前' + (days >= 30 ? ' · 建议再备份一次' : '')
  },

  // 只在「真的拿到手」的时候记：复制成功、或文件分享成功（取消不算）
  markBackupDone() {
    storage.setLastBackupAt(Date.now())
    this.setData({ backupText: this.buildBackupText() })
  },

  copyText(text, tip) {
    const that = this
    wx.setClipboardData({
      data: text,
      success() {
        that.markBackupDone()
        wx.showModal({ title: '已复制到剪贴板', content: tip, showCancel: false })
      },
      fail() { wx.showToast({ title: '复制失败', icon: 'none' }) }
    })
  },

  // 写成本地 json 再交给 wx.shareFileMessage，用户可以直接发给「文件传输助手」
  shareBackup(text, label) {
    const that = this
    const r = backupFile.save(text)
    if (!r.ok) {
      // 老基础库没有文件系统 / 写失败：退回剪贴板，别让用户卡在这一步
      that.copyText(text, '这个环境不支持存成文件，已改为复制到剪贴板。')
      return
    }
    backupFile.share(r.filePath, r.name, function (res) {
      if (res.ok) { that.markBackupDone() }
      if (res.ok || res.reason === 'cancelled') return
      if (res.reason === 'unsupported') {
        that.copyText(text, '这个版本的微信不支持分享文件，已改为复制到剪贴板。')
        return
      }
      wx.showModal({
        title: '文件已生成',
        content: '已存成 ' + r.name + '，但分享没成功。可以改用「复制到剪贴板」。',
        showCancel: false
      })
    })
  },

  exportProgress() {
    const that = this
    const data = storage.exportData()
    const text = JSON.stringify(data)
    wx.showActionSheet({
      itemList: ['复制到剪贴板', '存成文件发给微信（换手机用这个）', '导出 CSV（Excel 打开）'],
      success(res) {
        if (res.tapIndex === 0) {
          that.copyText(text, '备份数据已复制。粘贴到备忘录或微信收藏保存，换设备时用「导入进度」恢复。')
        } else if (res.tapIndex === 2) {
          // S26-5：JSON 备份是给「导入」用的，CSV 是给人看的（Excel 里排序、筛选）
          that.exportCsv()
        } else {
          that.shareBackup(text, '学习数据备份')
        }
      },
      fail() {}
    })
  },

  // S26-5：导出 CSV（Excel 双击就开）。只导当前语种「练过的词」，没练过的不占篇幅。
  exportCsv() {
    const that = this
    const lang = storage.getCurrentLang()
    const meta = getLangMeta(lang)
    const out = csvUtil.wordsCsv(storage.getProgress(), getWords(lang), meta.name || '单词')
    if (!out.count) {
      wx.showToast({ title: '这个语种还没练过词', icon: 'none' })
      return
    }
    const r = backupFile.save(out.text, 'csv')
    if (!r.ok) {
      that.copyText(out.text, '共 ' + out.count + ' 个词，已复制 CSV 文本。粘到记事本存成 .csv 就能用 Excel 打开。')
      return
    }
    backupFile.share(r.filePath, r.name, function (res) {
      if (res.ok) { that.markBackupDone(); return }
      if (res.reason === 'cancelled') return
      that.copyText(out.text, '共 ' + out.count + ' 个词，已复制 CSV 文本。粘到记事本存成 .csv 就能用 Excel 打开。')
    })
  },

  // 第四十四轮：自检。把已知的自毁模式逐条查一遍，直接给结论 + 该怎么办。
  // 与「复制诊断信息」的分工：那个是原始材料（给开发者看），这个是结论（给用户看）。
  runHealth() {
    let res = null
    try { res = health.check() } catch (e) { res = null }
    if (!res) {
      wx.showToast({ title: '自检没跑起来', icon: 'none' })
      return
    }
    // 第四十五轮：把「这一项能修」标到条目上，页面才好只给能修的那几行出按钮
    let fixes = []
    try { fixes = health.fixes(res) } catch (e) { fixes = [] }
    const byId = {}
    fixes.forEach(function (f) { byId[f.id] = f })
    const items = (res.items || []).map(function (it) {
      const f = byId[it.id]
      return f ? Object.assign({}, it, { fixLabel: f.label }) : it
    })
    this.setData({
      healthItems: items, healthSummary: health.summary(res), healthAt: res.at, healthFixes: fixes
    })
    feedback.tap()
  },

  // 修一项：先讲清会动什么，再动手；修完自动重跑自检，让结论跟着变
  fixOne(e) {
    const id = e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id
    if (!id) return
    const meta = health.FIXES[id]
    if (!meta) return
    const that = this
    wx.showModal({
      title: meta.label + '？',
      content: meta.detail + '。这一步只改上面这一项，别的数据不动。',
      confirmText: '修复',
      success(res) {
        if (!res.confirm) return
        health.repair(id, function (r) {
          wx.showToast({ title: (r && r.msg) || '已处理', icon: 'none' })
          that.runHealth()
        })
      }
    })
  },

  // 一键修复：把这次能修的按顺序都跑一遍（词库是网络操作，放最后，不挡前两个）
  fixAll() {
    const list = this.data.healthFixes || []
    if (!list.length) return
    const names = list.map(function (f) { return '· ' + f.label }).join('\n')
    const that = this
    wx.showModal({
      title: '修复这 ' + list.length + ' 项？',
      content: names + '\n\n都不碰学习内容和录音本身，只清坏数据与孤立文件。',
      confirmText: '修复',
      success(res) {
        if (!res.confirm) return
        const sync = list.filter(function (f) { return f.id !== 'vocab' })
        const net = list.filter(function (f) { return f.id === 'vocab' })
        const msgs = []
        sync.forEach(function (f) {
          const r = health.repair(f.id)
          if (r && r.msg) msgs.push(r.msg)
        })
        if (!net.length) {
          wx.showToast({ title: msgs.join('；') || '已处理', icon: 'none' })
          that.runHealth()
          return
        }
        health.repair('vocab', function (r) {
          if (r && r.msg) msgs.push(r.msg)
          wx.showToast({ title: msgs.join('；') || '已处理', icon: 'none' })
          that.runHealth()
        })
      }
    })
  },
  copyHealth() {
    let res = null
    try { res = health.check() } catch (e) { res = null }
    if (!res) return
    this.copyText(health.text(res), '自检结果已复制，发给开发者就能定位。')
  },

  // S26-6：把「版本 + 机型 + 进度概况 + 最近日志」拼成一段，一键复制。
  // 用户报问题时不用截图、不用来回问，粘一段就能定位。
  copyDiagnostics() {
    const text = diagnostics.report(storage, onlineData)
    this.copyText(text, '诊断信息已复制。发给开发者就能定位问题，不含任何学习内容与个人信息。')
  },

  // 第三十三轮 S33-1：清空这个档案的学习数据（进度/统计/句子/口语记录/徽章）。
  // 两道确认：第一道讲清「清什么、留什么、建议先备份」，第二道才是真的不可逆操作。
  // 不清设置与主题 —— 想重来的是学习内容，不是字号和每日目标。
  resetData() {
    const that = this
    wx.showModal({
      title: '清空学习数据？',
      content: '会清空这个档案的学习进度、统计、句子与口语记录、徽章。设置、素材和录音会保留。建议先「导出进度」备份一份。',
      confirmText: '继续',
      cancelText: '先去导出',
      success(res) {
        if (!res.confirm) return
        wx.showModal({
          title: '确定清空？',
          content: '清空后无法恢复（除非你有备份）。',
          confirmText: '清空',
          confirmColor: '#C93A3A',
          success(r2) {
            if (!r2.confirm) return
            try {
              require('../../utils/reset-data').resetAll({ withRecordings: false })
            } catch (e) {
              logger.warn('[stats] 清空学习数据失败', e && e.message)
              wx.showToast({ title: '清空失败，再试一次', icon: 'none' })
              return
            }
            wx.showToast({ title: '已清空', icon: 'success' })
            that.refresh()
          }
        })
      }
    })
  },

  importProgress() {
    const that = this
    wx.showActionSheet({
      itemList: ['从聊天记录选备份文件（推荐）', '手动粘贴文本'],
      success(res) {
        if (res.tapIndex === 0) that.importFromFile()
        else that.importByPaste()
      },
      fail() {}
    })
  },

  // 从聊天记录里选一份备份 json 读回来。比粘贴可靠得多：文件不会被输入框截断。
  importFromFile() {
    const that = this
    backupFile.pick(function (r) {
      if (!r.ok) {
        if (r.reason === 'cancelled') return
        wx.showToast({ title: that.pickErrorText(r.reason), icon: 'none' })
        return
      }
      let data
      try {
        data = JSON.parse(r.text)
      } catch (e) {
        wx.showToast({ title: '这个文件不是备份数据', icon: 'none' })
        return
      }
      that.applyBackup(data)
    })
  },

  // 导入成功后的公共收尾：换档 / 校验都走 storage.importData
  applyBackup(data) {
    const that = this
    const result = storage.importData(data)
    if (!result.ok) {
      wx.showToast({ title: result.reason, icon: 'none' })
      return
    }
    wx.showToast({ title: '导入成功', icon: 'success' })
    that.later(function () { wx.reLaunch({ url: '/pages/index/index' }) }, 800)
  },

  importByPaste() {
    const that = this
    wx.showModal({
      title: '导入进度',
      content: '请粘贴之前导出的备份数据（以 {"format":"yuban-lang-backup" 开头）',
      editable: true,
      success(res) {
        if (!res.confirm || !res.content) return
        const text = String(res.content).trim()
        // 一份 821 词的备份约 58KB。wx.showModal 的可编辑输入框粘这么长会明显卡顿，
        // 真机上还可能被截断——截断后 JSON.parse 报错，用户看到的是「格式错误」，
        // 会以为是备份文件坏了。所以先量长度，超了直接给能行动的提示。
        if (text.length > IMPORT_MAX_CHARS) {
          that.tipTooLong('导入进度')
          return
        }
        let data
        try {
          data = JSON.parse(text)
        } catch (e) {
          wx.showToast({ title: '数据格式不对，检查是否粘完整', icon: 'none' })
          return
        }
        that.applyBackup(data)
      }
    })
  },

  // 备份太长时给一条能走通的路，而不是只报错
  tipTooLong(title) {
    wx.showModal({
      title: '内容太长',
      content: '粘贴的备份超过 ' + Math.round(IMPORT_MAX_CHARS / 1024) + 'K 字，真机输入框粘不下这么长。\n\n建议改用「导出全家包 / 导入全家包」：它同样复制到剪贴板，但恢复时不用把整段贴进输入框（可直接从剪贴板读）。',
      showCancel: false
    })
  },

  // ---- 全家包备份（跨设备搬一家人） ----
  exportFamily() {
    const that = this
    const data = familyBackup.exportAll()
    const text = JSON.stringify(data)
    wx.showActionSheet({
      itemList: ['复制到剪贴板', '存成文件发给微信（换手机用这个）'],
      success(res) {
        if (res.tapIndex === 0) {
          that.copyText(text, '已包含全部 ' + data.profiles.length + ' 位家人的进度。发到微信收藏，换设备时用「导入全家包」恢复。注意：录音需到新设备重录。')
        } else {
          that.shareBackup(text, '全家包备份')
        }
      },
      fail() {}
    })
  },

  importFamily() {
    const that = this
    wx.showActionSheet({
      itemList: ['从聊天记录选全家包文件（推荐）', '手动粘贴文本'],
      success(res) {
        if (res.tapIndex === 0) that.importFamilyFromFile()
        else that.importFamilyByPaste()
      },
      fail() {}
    })
  },

  importFamilyFromFile() {
    const that = this
    backupFile.pick(function (r) {
      if (!r.ok) {
        if (r.reason === 'cancelled') return
        wx.showToast({ title: that.pickErrorText(r.reason), icon: 'none' })
        return
      }
      let data
      try { data = JSON.parse(r.text) } catch (e) {
        wx.showToast({ title: '这个文件不是全家包数据', icon: 'none' }); return
      }
      that.applyFamilyBackup(data)
    })
  },

  // 选文件失败的各种原因，翻译成人话
  pickErrorText(reason) {
    const map = {
      unsupported: '这个版本的微信不支持选文件，请改用「手动粘贴文本」',
      'too-big': '这个文件太大了，不像是备份数据',
      empty: '这个文件是空的',
      'read-failed': '文件读不出来，换一个试试',
      'no-file': '没有选到文件'
    }
    return map[reason] || '没能读到备份文件'
  },

  // 导入全家包后的公共收尾：让用户选合并还是覆盖
  applyFamilyBackup(data) {
    const that = this
    wx.showActionSheet({
      itemList: ['合并（保留现有 + 导入）', '覆盖（清空后恢复）'],
      success(choice) {
        const mode = choice.tapIndex === 0 ? 'merge' : 'overwrite'
        const result = familyBackup.importAll(data, mode)
        if (!result.ok) { wx.showToast({ title: result.reason, icon: 'none' }); return }
        wx.showToast({ title: '导入 ' + result.count + ' 位家人', icon: 'success' })
        that.later(function () { wx.reLaunch({ url: '/pages/index/index' }) }, 900)
      }
    })
  },

  importFamilyByPaste() {
    const that = this
    wx.showModal({
      title: '导入全家包',
      content: '粘贴全家包数据（以 {"format":"yuban-family-backup" 开头）',
      editable: true,
      success(res) {
        if (!res.confirm || !res.content) return
        const text = String(res.content).trim()
        if (text.length > IMPORT_MAX_CHARS) {
          that.tipTooLong('导入全家包')
          return
        }
        let data
        try { data = JSON.parse(text) } catch (e) {
          wx.showToast({ title: '数据格式不对，检查是否粘完整', icon: 'none' }); return
        }
        that.applyFamilyBackup(data)
      }
    })
  }
})
