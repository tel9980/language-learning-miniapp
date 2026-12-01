// 今日待练清单的唯一来源（第十五轮）。
//
// 为什么抽出来：这段逻辑原来只写在 pages/today/today.js 里，首页为了显示
// 「N 项待办」自己另算了一遍 —— 而且只数了到期词：
//
//   const dueCount = kidMode.allowedWords(storage.getDueWords(lang), isKid).length
//   <view class="cta-badge" wx:if="{{dueCount > 0}}">{{dueCount}} 项待办</view>
//
// 于是「当天没有到期词、但有 5 个错词」的人，首页徽标整块不渲染（wx:if 为假），
// 看到的「今日待练」入口干干净净，他根本不会点进去 —— 而里面其实有 5 条该做的事。
// 实测：dueCount 0 / 今日待练实际 2 项。
//
// 现在清单只由这里算，首页要的计数也从这里拿，两个数字不可能再分叉。
const storage = require('./storage')
const speaking = require('./speaking')
const sentences = require('./sentences')
const sentenceProgress = require('./sentence-progress')
const kidMode = require('./kid-mode')
const { getWords } = require('./words')

// 清单里最多直接列出 10 条到期句子，超出的补一条「还有 N 条」
const SENT_SHOW_MAX = 10
// 第三十一轮 S31-1：到期词同样要封顶。句子这栏早就限了 10 条，词那栏一直是一个没限的
// forEach —— 三个月没练的人 540 个到期就是 540 行清单（实测 todo.build 4ms、540 项）。
// 而且它按词库顺序扫，列出来的前几十条是字母序，最该先复习的（逾期最久）反而在后面。
// 现在走 getDueWords（已按 dueAt 升序）并封顶 40 条，剩下的一条行内出口指到「待复习」。
const DUE_SHOW_MAX = 40

// 同一个词可能既到期、又答错过，于是同时进「到期」和「错词」两栏。
// 按优先级只留一条：到期 > 错词 > 口语重点 > 句子。
const PRIORITY = { due: 0, wrong: 1, focus: 2, sent: 3, sentmore: 9 }
// 注意不能写 `PRIORITY[t] || 9`：due 的优先级是 0，会被 || 当成假值抬到 9，
// 结果「错词」反而压过「到期」。
function rank(t) { const v = PRIORITY[t]; return v === undefined ? 9 : v }

// 返回 { items, total, dueCount, wrongCount, focusCount, sentDueCount, allDone }
// lang：当前语种；isKid：是否儿童档案（词与句子都按适龄分类过滤）
function build(lang, isKid) {
  const words = kidMode.allowedWords(getWords(lang), !!isKid)
  const prog = storage.getProgress()
  const now = Date.now()
  const items = []

  // 1) FSRS 到期词（学过且 dueAt<=now）
  //    顺序走 storage.getDueWords（按到期时间升序，逾期最久的排最前），但这里已经算好了
  //    适龄过滤后的 words 集合，所以再按 id 收一遍，儿童档案不会从这栏漏出考试词。
  const allowIds = {}
  words.forEach(function (w) { allowIds[w.id] = true })
  const dueAll = storage.getDueWords(lang).filter(function (w) { return allowIds[w.id] })
  dueAll.slice(0, DUE_SHOW_MAX).forEach(function (w) {
    items.push({
      id: w.id, say: w.word, sayId: w.id, label: w.word, sub: w.meaning,
      type: 'due', typeName: '复习', target: '/pages/learn/learn?mode=due'
    })
  })
  const dueRest = dueAll.length - Math.min(dueAll.length, DUE_SHOW_MAX)
  if (dueRest > 0) {
    items.push({
      id: 'due_more', say: '', sayId: '', label: '还有 ' + dueRest + ' 个到期词',
      sub: '去「待复习」按批做，每批 ' + (storage.DUE_BATCH || 60) + ' 个',
      type: 'duemore', typeName: '复习', target: '/pages/learn/learn?mode=due'
    })
  }

  // 2) 句子到期复习（句子/台词有自己的调度表，见 utils/sentence-progress.js）
  //    只把「练过且到点」的句子放进来，没练过的句子不刷屏。
  const sentItems = sentences.getAllItems(lang)
  const sentProg = sentenceProgress.all()
  const sentDue = []
  sentItems.forEach(function (it) {
    const p = sentProg[it.id]
    if (p && p.dueAt && p.dueAt <= now) sentDue.push({ item: it, p: p })
  })
  sentDue.slice(0, SENT_SHOW_MAX).forEach(function (x) {
    const it = x.item
    items.push({
      id: 's_' + it.id, say: it.word, sayId: it.id, label: it.word,
      sub: '句子复习' + (x.p.lapses > 0 ? ' · 错过 ' + x.p.lapses + ' 次' : ''),
      type: 'sent', typeName: '句子', target: 'due'
    })
  })
  if (sentDue.length > SENT_SHOW_MAX) {
    items.push({
      id: 's_more', say: '', sayId: '', label: '还有 ' + (sentDue.length - SENT_SHOW_MAX) + ' 条到期句子',
      sub: '点这里按顺序练完', type: 'sentmore', typeName: '句子', target: 'due'
    })
  }

  // 3) 口语重点项（词 + 句 + 对话台词）
  //    范围必须和统计页/徽章一致：getWords(lang) + sentences.getAllItems(lang)
  speaking.getFocusItems(words.concat(sentItems)).forEach(function (it) {
    items.push({
      id: 'f_' + it.id, say: it.word, sayId: it.id, label: it.word,
      sub: '重点复练 ×' + it.focusCount, type: 'focus', typeName: '口语',
      target: '/pages/speak/speak?focus=1'
    })
  })

  // 4) 错词本（lapses>0）
  words.forEach(function (w) {
    const p = prog[w.id]
    if (p && p.lapses > 0) {
      items.push({
        id: 'w_' + w.id, say: w.word, sayId: w.id, label: w.word,
        sub: (p.leech ? '🔥 顽固词 · ' : '') + '答错 ' + p.lapses + ' 次',
        type: 'wrong', typeName: p.leech ? '顽固词' : '错词',
        target: '/pages/wrong/wrong'
      })
    }
  })

  // 去重（第十二轮）：按优先级每个 sayId 只留一条，顺序按首次出现
  const best = {}
  items.forEach(function (it) {
    if (!it.sayId) return
    const cur = best[it.sayId]
    if (!cur || rank(it.type) < rank(cur.type)) best[it.sayId] = it
  })
  const seen = {}
  const list = []
  items.forEach(function (it) {
    if (!it.sayId) { list.push(it); return }
    if (seen[it.sayId]) return
    seen[it.sayId] = true
    list.push(best[it.sayId])
  })

  // 三个数字也要跟着去重后的清单走，否则「待复习 3 + 错词 3」但列表只有 3 条
  let dueCount = 0, wrongCount = 0, focusCount = 0
  list.forEach(function (it) {
    if (it.type === 'due') dueCount++
    else if (it.type === 'wrong') wrongCount++
    else if (it.type === 'focus') focusCount++
  })

  return {
    items: list,
    total: list.length,
    // dueCount 是「清单里有几行到期」，封顶后最多 40；dueTotal 才是真的有几个词到期。
    // 页面上「待复习 540」这个数字要的是后者，否则三个月回来的人会看到「待复习 40」。
    dueCount: dueCount,
    dueTotal: dueAll.length,
    wrongCount: wrongCount,
    focusCount: focusCount,
    sentDueCount: sentDue.length,
    allDone: list.length === 0,
    // 第二十九轮：allDone 只说明「现在没有待办」，分不出「练完了」和「从没开始」。
    // 新用户一进「今日」看到的是 🎉「今天全部完成！」，其实一个词都没学过。
    // started = 有没有留下过任何练习痕迹：学过词（进度表）、练过句子、录过音。
    // 只看进度表的话，「只练口语没学词」的人也会被判成新用户。
    started: Object.keys(prog).length > 0 ||
      Object.keys(sentProg).length > 0 ||
      Object.keys(speaking.getRecords() || {}).length > 0
  }
}

// 首页只要数字。单独留一个入口是为了让调用处读起来明确：
// 「今日待练的徽标」和「今日待练页的列表」是同一份口径。
function count(lang, isKid) {
  const r = build(lang, !!isKid)
  return { total: r.total, due: r.dueCount, wrong: r.wrongCount, focus: r.focusCount, sent: r.sentDueCount }
}

// 第二十二轮 S22-7：首页徽标只要 5 个数字，不需要拼出完整 items。
// 口径与 build() 完全一致（同样的去重优先级、同样的 sentmore +1），只是不构造
// label/say/sub 字符串，也不生成给列表用的对象。首页 refresh 从 build 换成它。
function countOnly(lang, isKid) {
  const words = kidMode.allowedWords(getWords(lang), !!isKid)
  const prog = storage.progressPeek ? storage.progressPeek() : storage.getProgress()
  const now = Date.now()
  const best = {}   // sayId -> 优先级最高的 type
  function add(id, type) {
    if (!id) return
    const cur = best[id]
    if (cur === undefined || rank(type) < rank(cur)) best[id] = type
  }
  // 1) 到期词
  words.forEach(function (w) {
    const p = prog[w.id]
    if (p && p.dueAt <= now) add(w.id, 'due')
  })
  // 2) 到期句子（只有前 SENT_SHOW_MAX 条进清单，与 build 一致）
  const sentItems = sentences.getAllItems(lang)
  const sentProg = sentenceProgress.all()
  let sentDue = 0
  sentItems.forEach(function (it) {
    const p = sentProg[it.id]
    if (p && p.dueAt && p.dueAt <= now) {
      sentDue++
      if (sentDue <= SENT_SHOW_MAX) add(it.id, 'sent')
    }
  })
  // 3) 口语重点
  // S24-14：这里只数条数，不用构造对象也不用排序
  speaking.focusIds(words.concat(sentItems)).forEach(function (id) { add(id, 'focus') })
  // 4) 错词
  words.forEach(function (w) {
    const p = prog[w.id]
    if (p && p.lapses > 0) add(w.id, 'wrong')
  })
  let due = 0, wrong = 0, focus = 0
  Object.keys(best).forEach(function (k) {
    const t = best[k]
    if (t === 'due') due++
    else if (t === 'wrong') wrong++
    else if (t === 'focus') focus++
  })
  return {
    total: Object.keys(best).length + (sentDue > SENT_SHOW_MAX ? 1 : 0),
    due: due, wrong: wrong, focus: focus, sent: sentDue
  }
}

module.exports = { build: build, count: count, countOnly: countOnly, SENT_SHOW_MAX: SENT_SHOW_MAX, PRIORITY: PRIORITY }
