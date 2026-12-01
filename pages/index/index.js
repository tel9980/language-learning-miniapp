const theme = require('../../utils/theme')
const nav = require('../../utils/nav')
const langPicker = require('../../utils/lang-picker')
const storage = require('../../utils/storage')
const speaking = require('../../utils/speaking')
const profile = require('../../utils/profile')
const family = require('../../utils/family')
const { getLangMeta, LANG_KEYS } = require('../../utils/lang')
const modePicker = require('../../utils/mode-picker')
const kidMode = require('../../utils/kid-mode')
// 今日待练清单（第十五轮）：徽标的数字必须和点进去看到的条数一致，
// 所以两边都读 utils/todo.js，不在首页另算一遍。
const todo = require('../../utils/todo')
const shareCopy = require('../../utils/share-copy')
const prompt = require('../../utils/prompt')
const kidArt = require('../../utils/kid-illustration')

const app = getApp()

// 首帧语言名（第十轮）：初始 data 原来写死 langName: '英语'，onShow 才覆盖，
// 学日语的用户每次进页面都会先闪一下「英语」。这里在模块加载时就按当前语种算好。
const _firstLangMeta = getLangMeta(storage.getCurrentLang())

Page({
  behaviors: [theme],
  data: {
    stats: {}, today: {}, mastered: 0, dueCount: 0, todoCount: 0,
    lang: storage.getCurrentLang(), langName: _firstLangMeta.name, langFlag: _firstLangMeta.flag,
    dailyGoal: 20, goalPercent: 0, goalTip: '',
    speakCount: 0, focusCount: 0, unreadComments: 0,
    myName: '我', myAvatar: '😀', modeName: '标准',
    // 新手提示条（第十三轮）：首页有 11 个入口卡平铺，第一次打开的人不知道点哪个。
    // 只在「练过的天数 ≤ 3 天 且 没关过」时出现，点「知道了」永久不再出现。
    showFirstTip: false,
    // 备份提醒条（第十六轮）：学了 50 个词以上、又 30 天没备份（或从没备份）才出现，
    // 关一次 30 天后再提。数据丢了才想起备份是最常见的后悔。
    showBackupTip: false,
    // 儿童版大插画（第二十一轮）：一进首页就看到「下一个要学的词」的大图
    kidHero: null
  },
  // 第九轮：首页的「今日复习目标」卡片原来点不动，改目标要进「统计 → 使用设置」，
  // 而这张卡是每天都要看一眼的地方。现在点一下就能改。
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
        that.refresh()
        wx.showToast({ title: '已保存', icon: 'success' })
      }
    })
  },

  onShow() {
    this.syncTheme()
    storage.init()
    this.refresh()
    this.maybeOnboard()
  },
  // 第四十六轮：第一次打开走一遍三页向导（语言 / 每日目标 / 谁用）。
  // 判定在 storage 侧：老用户（练过任何东西）init 时就记成「已引导」，不会被打扰。
  // 每次进首页最多拉一次 —— 用户点「跳过」或回来后 onShow 会再触发，
  // 但那次 onboarded 已经是 true，自然不再拉。
  maybeOnboard() {
    if (this._askedOnboard) return
    try {
      if (storage.getOnboarded()) return
    } catch (e) { return }
    this._askedOnboard = true
    wx.navigateTo({ url: '/pages/welcome/welcome' })
  },
  // 首页直接改当前档案的显示模式（儿童模式找不到入口，就因为它只在「家人档案」里）
  openMode() {
    const that = this
    modePicker.pick(function () {
      that.syncTheme()
      that.refresh()
    })
  },

  refresh() {
    const p = profile.currentProfile() || { name: '我', avatar: '😀', mode: 'normal' }
    const modeNames = { normal: '标准', kid: '儿童', elder: '长辈' }
    const lang = storage.getCurrentLang()
    const meta = getLangMeta(lang)
    const stats = storage.getStats()
    const today = storage.getToday()
    // 儿童模式下首页的「N 待复习」要和学习页真正能练到的数量一致，
    // 否则会写「5 待复习」、点进去一条都没有（见 utils/kid-mode.js）
    // 单词学习入口的「N 待复习」：只对到期词负责，所以还是只数词。
    // S22-7：getDueWords 全量扫描只做一次，下面 dueCount 和儿童插画共用同一数组。
    const dueWords = kidMode.allowedWords(storage.getDueWords(lang), !!this.data.isKid)
    const dueCount = dueWords.length
    // 今日待练入口的「N 项待办」：到期词 + 错词 + 口语重点 + 到期句子，去重后。
    // S22-7：首页只要数字，用 countOnly 不再拼完整 items（原来 build 要构造并排序整表）。
    const todoCount = todo.countOnly(lang, !!this.data.isKid).total
    const mastered = storage.getMasteredCount(lang)
    // S26-1：目标改成「新学 + 复习」都算。以前只数 reviewed，
    // 学了一整轮新词进度条却纹丝不动，用户以为没算进去。
    const goal = storage.todayProgress()
    const dailyGoal = goal.goal
    const goalPercent = goal.percent
    const goalTip = goalPercent >= 100 ? '🎉 今日目标已达成，太棒了！' : `再练 ${goal.left} 个就完成今日目标啦`
    // S24-14：只要两个数字，不用把 200 天的口语记录整表克隆、也不用构造 800 个词对象
    const speakCount = speaking.todayPeek().count
    const focusCount = speaking.focusCount(lang)
    app.globalData.lang = lang
    const showFirstTip = !storage.getFirstTipClosed() && storage.getPracticeDayCount() <= 3
    // 断签召回卡（S22-10）：streak 被静默重置（storage.js review()）之前，用户完全无感。
    // 在「上次连签断掉、今天还没重新练」的窗口里，把曾连签多少天摆回首页，给一个回来的理由。
    // 用 lastActive + streak 判定；同一次断签只提示一次（comebackFor），7 天内不重复骚扰。
    const DAY = 86400000
    let showComeback = false
    let comeback = null
    const lastActive = (stats && stats.lastActive) || ''
    const streakBefore = (stats && stats.streak) || 0
    if (lastActive && streakBefore >= 2 && !showFirstTip) {
      const t0 = new Date(); t0.setHours(0, 0, 0, 0)
      const l0 = new Date(lastActive + 'T00:00:00')
      const gapDays = Math.round((t0 - l0) / DAY)
      const sameBreak = storage.getComebackFor() === lastActive
      const cooled = (Date.now() - storage.getComebackTipAt()) > 7 * DAY
      if (gapDays >= 2 && !sameBreak && cooled) {
        showComeback = true
        comeback = { days: streakBefore, last: lastActive, gap: gapDays }
        // 展示即记为已提示：同一断签再次进首页不再弹（防骚扰）
        storage.setComebackSeen(lastActive)
      }
    }
    // 备份提醒：学过 50 个词才值得提醒（刚上手没什么可丢的），
    // 上次备份超过 30 天或从没备份过，且距上次提醒也已满 30 天
    const learnedTotal = (stats && stats.totalLearned) || 0
    const lastBk = storage.getLastBackupAt()
    const bkDays = lastBk ? Math.floor((Date.now() - lastBk) / DAY) : -1
    const stale = bkDays < 0 || bkDays >= 30
    const tipGapOk = Date.now() - storage.getBackupTipAt() > 30 * DAY
    // 召回卡和备份卡不同时出现，避免首屏堆两张提示
    const showBackupTip = !showFirstTip && learnedTotal >= 50 && !showComeback && stale && tipGapOk
    // 下一步（第二十轮）：上面这些东西都算出来了，但页面只是把它们平铺成 11 个入口，
    // 新用户首屏看不到「我现在该干什么」。这里按优先级归纳成**一句话 + 一个按钮**，
    // 不折叠既有入口（那会改动导航结构、动到老用户的肌肉记忆）。
    let nextStep = null
    if (dueCount > 0) {
      // S31-1：到期数是总量，但「待复习」一次只做 DUE_BATCH 个，文案别再说「一轮」
      nextStep = { icon: '📚', text: '有 ' + dueCount + ' 个词到期了，先做一批（' + (storage.DUE_BATCH || 60) + ' 个）最划算', btn: '去复习', action: 'learn' }
    } else if (focusCount > 0) {
      nextStep = { icon: '🗣', text: '今天的 ' + focusCount + ' 个口语重点还没过', btn: '去跟读', action: 'speak' }
    } else if (todoCount > 0) {
      nextStep = { icon: '✅', text: '今日待练还剩 ' + todoCount + ' 项', btn: '去待办', action: 'today' }
    } else {
      nextStep = { icon: '✨', text: '今天的都练完了，学几个新词？', btn: '学新词', action: 'learnNew' }
    }
    // 儿童版大插画（第二十一轮）：只给儿童模式看，取第一条待复习词（没有就取新词），
    // 走同一套 kid-illustration 映射；成人模式 kidHero 永远是 null，整块不渲染。
    let kidHero = null
    if (this.data.isKid) {
      // S22-7：复用上面已算好的 dueWords（儿童模式下过滤条件相同），不再扫第二遍
      const first = dueWords[0] || (storage.getNewWords(lang, 1) || [])[0] || null
      if (first) {
        const art = kidArt.artOf(first, true)
        kidHero = { id: first.id, word: first.word, emoji: art.emoji, hint: art.hint }
      }
    }
    this.setData({ stats, today, dueCount, todoCount, mastered, lang, langName: meta.name, langFlag: meta.flag, dailyGoal, goalPercent, goalTip, speakCount, focusCount, nextStep, unreadComments: family.unreadComments(), myName: p.name, myAvatar: p.avatar, modeName: modeNames[p.mode] || '标准', showFirstTip, showBackupTip, kidHero, showComeback, comeback })
  },
  // 「下一步」卡片的按钮：四个去向都走现有的页面，不新开路由
  goNext(e) {
    const action = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.action) || 'learn'
    if (action === 'speak') { wx.switchTab({ url: '/pages/speak/speak' }); return }
    if (action === 'today') { wx.navigateTo({ url: '/pages/today/today' }); return }
    if (action === 'learnNew') {
      // 直接进「学新词」：learn 页认 mode 参数，省掉用户进去再点一次模式
      wx.switchTab({
        url: '/pages/learn/learn',
        success() { nav.go('/pages/learn/learn', { mode: 'new' }) }
      })
      return
    }
    wx.switchTab({ url: '/pages/learn/learn' })
  },

  // 新手提示条：关掉就永久记住（不是「今天不再显示」——这条只对头几天有用）
  closeFirstTip() {
    storage.setFirstTipClosed(true)
    this.setData({ showFirstTip: false })
  },
  goLearnFromTip() {
    this.closeFirstTip()
    wx.switchTab({ url: '/pages/learn/learn' })
  },
  // 备份提示：点「去备份」直接进统计页，不常驻、不挡操作。
  // S22-16：原来只 switchTab 到统计页，备份卡在页面中部，用户还得自己找。
  // 改成带一次性 intent（scroll=backup），统计页 onShow 取走后滚到备份卡。
  goBackup() {
    storage.setBackupTipAt(Date.now())
    this.setData({ showBackupTip: false })
    nav.go('/pages/stats/stats', { scroll: 'backup' })
  },
  closeBackupTip() {
    storage.setBackupTipAt(Date.now())
    this.setData({ showBackupTip: false })
  },
  // 断签召回卡：点「今天继续」直接进学习页（学一个词就会重新点亮 streak）；
  // 「以后再说」记一下不再弹（setComebackSeen 在 refresh 里展示时已调用）。
  goComeback() {
    this.setData({ showComeback: false })
    wx.switchTab({ url: '/pages/learn/learn' })
  },
  closeComeback() {
    this.setData({ showComeback: false })
  },
  // 语言切换：第二十轮改成四选一 ActionSheet，第二十四轮 S24-32 把逻辑收进
  // utils/lang-picker，首页/学习页/查词页共用一份（三处的文案与打勾规则不能再各写一套）。
  switchLang() {
    langPicker.pick()
  },
  // 首页也能转发：带上打卡天数，比干巴巴的「一个学外语的小程序」更容易被点开。
  // 语种名要跟着当前语种走——学日语的用户分享出去写「练英语口语」，
  // 对方点开是日语界面，两边对不上（见 utils/share-copy.js）。
  onShareAppMessage() {
    const st = storage.getStats() || {}
    const lang = storage.getCurrentLang()
    const mastered = storage.getMasteredCount(lang)
    return { title: shareCopy.title({ lang: lang, streak: st.streak, mastered: mastered }), path: '/pages/index/index' }
  },

  goSpeak() { nav.go('/pages/speak/speak') },
  goToday() { nav.go('/pages/today/today') },
  goLearn() { nav.go('/pages/learn/learn') },
  // 儿童插画卡：点大图直接进学习页，并把这条词设为「接着练」的目标
  goKidHero() {
    const h = this.data.kidHero
    if (h && h.id) nav.go('/pages/learn/learn', { focus: h.id })
    else nav.go('/pages/learn/learn')
  },
  goQuiz()  { nav.go('/pages/quiz/quiz') },
  goDictation() { nav.go('/pages/dictation/dictation') },
  goStats() { nav.go('/pages/stats/stats') },
  goSearch() { nav.go('/pages/search/search') },
  goWrong() { nav.go('/pages/wrong/wrong') },
  goRecordings() { nav.go('/pages/recordings/recordings') },
  goImport() { nav.go('/pages/import/import') },
  goProfiles() { nav.go('/pages/profiles/profiles') },
  goFamily() { nav.go('/pages/family/family') },
  goFamilyRecordings() { nav.go('/pages/family-recordings/family-recordings') },
  goShare() { nav.go('/pages/share/share') },
  goReminder() { nav.go('/pages/reminder/reminder') }
})
