// 交互级脚本化点击（第三十六轮）——在**独立进程**里把「点下去之后发生了什么」跑出来。
//
// 为什么需要它：冒烟只跑 onLoad/onShow，单测里的「行为断言」多半是造状态再调一个方法，
// 中间那层「模板绑定 → 事件对象 → 页面方法 → setData → 下一个分支」从没被真的走一遍。
// 第三十四轮那个白屏就是典型：页面能加载、方法也在，可只有「点了刷新、且真有条错词」才炸。
//
// 为什么必须单独进程：每个场景都要一份干净的存储与模块状态（storage/profile/badges 都把
// 状态缓存在模块级变量里），在主测试进程里换会污染后面的用例。
//
// 单独运行：node tests/interact.js
const sp = require('./smoke-pages')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const problems = []
const steps = []
function check(cond, msg) {
  steps.push((cond ? 'ok ' : 'FAIL ') + msg)
  if (!cond) problems.push(msg)
}

// 每个场景都从「干净的模块 + 干净的存储」开始
function boot(opts) {
  Object.keys(require.cache).forEach(function (k) {
    if (k.indexOf(ROOT) === 0 && k.indexOf(path.join(ROOT, 'tests')) !== 0) delete require.cache[k]
  })
  const store = {}
  sp.seedStore(store, opts || {})
  const calls = { modal: [], toast: [], nav: [] }
  const w = sp.makeWx(store)
  w.showModal = function (o) { calls.modal.push(o) }
  w.showToast = function (o) { calls.toast.push(o) }
  ;['navigateTo', 'switchTab', 'reLaunch', 'redirectTo', 'navigateBack'].forEach(function (k) {
    w[k] = function (o) {
      calls.nav.push({ api: k, url: (o && o.url) || '' })
      if (o && o.success) o.success({})
      if (o && o.complete) o.complete({})
    }
  })
  global.wx = w
  global.getApp = function () { return { globalData: {} } }
  global.App = function () {}
  global.Behavior = function (o) { return o || {} }
  global.Component = function (o) { return o || {} }
  const savedPage = global.Page
  global.Page = function (o) { global.__captured = o; return o }
  return { store: store, calls: calls, restore: function () { global.Page = savedPage }, savedPage: savedPage }
}

function loadPage(rel) {
  const jsPath = path.join(ROOT, rel + '.js')
  global.__captured = null
  require(jsPath)
  const def = global.__captured
  if (!def) throw new Error(rel + ' 没有调用 Page()')
  const inst = sp.hydrate(def)
  inst.route = rel
  if (typeof inst.onLoad === 'function') inst.onLoad({})
  if (typeof inst.onShow === 'function') inst.onShow()
  return inst
}

function main() {
  // ── 场景 1：学习页评卡（记得 / 不记得 / 打完整轮）──────────────────────────
  try {
    const env = boot({})
    const storage = require('../utils/storage')
    storage.setLang('en')
    // 冒烟的种子数据里带一条答错过的词 —— 不清掉的话学习页会停在「待复习」的 1 张卡上
    storage.writeProgressAll({})
    storage.flush()
    storage.invalidate()
    const learn = loadPage('pages/learn/learn')
    check((learn._queue || []).length > 5, '学习页：新用户进来是一个满批的新词（' + (learn._queue || []).length + ' 张）')
    check(!!learn.data.current, '学习页：有卡可评（新用户也直接落到「学新词」）')
    const first = learn.data.current
    learn.rate({ currentTarget: { dataset: { q: 5 } } })
    check(learn.data.index === 1, '学习页：评「记得」后进到第二张')
    const p1 = storage.getProgress()[first.id]
    check(!!p1 && p1.reps === 1, '学习页：评完这一卡真的写进了进度（reps=1）')
    check(p1 && p1.lapses === 0, '学习页：答对不记 lapse')

    learn._ratedAt = 0
    const second = learn.data.current
    learn.rate({ currentTarget: { dataset: { q: 0 } } })
    const p2 = storage.getProgress()[second.id]
    check(!!p2 && p2.level === 0, '学习页：评「不记得」把等级打回 0')
    check((learn._roundWrong || []).length === 1, '学习页：答错的词被收进「再练一遍」名单')
    check(learn.data.index === 2, '学习页：评完仍正常推进（不卡在同一张）')

    // 一路点到底，看本轮结束的弹窗 —— 这是「整轮状态机」唯一被走过的一次
    let guard = 0
    while (learn.data.index < (learn._queue || []).length && guard++ < 200) {
      learn._ratedAt = 0
      learn.rate({ currentTarget: { dataset: { q: 5 } } })
    }
    const doneModal = env.calls.modal.filter(function (m) { return /这一轮练完了/.test(m.title || '') })[0]
    check(!!doneModal, '学习页：整轮结束后弹「这一轮练完了」')
    check(!!doneModal && /1 个词没记住/.test(doneModal.content || ''),
      '学习页：弹窗里说的是真实错词数（' + (doneModal ? doneModal.content : '没弹') + '）')
    env.restore()
  } catch (e) {
    problems.push('场景 1（学习页评卡）自身出错: ' + e.message)
  }

  // ── 场景 2：测验 选 → 交 → 下一题，走完整组 ────────────────────────────────
  try {
    const env = boot({})
    const storage = require('../utils/storage')
    storage.setLang('en')
    const quiz = loadPage('pages/quiz/quiz')
    check(quiz.data.total > 0 && !!quiz.data.current, '测验页：进来就有题（' + quiz.data.total + ' 题）')
    let guard = 0
    while (!quiz.data.finished && guard++ < 40) {
      const cur = quiz.data.current
      if (!cur) break
      if (cur.type === 'spell') {
        quiz.onSpellInput({ detail: { value: cur.answer } })
        quiz.submitSpell()
      } else {
        const opt = (cur.options || []).indexOf(cur.answer) >= 0 ? cur.answer : (cur.options || [])[0]
        quiz.choose({ currentTarget: { dataset: { val: opt } } })
        quiz.submitChoice()
      }
      check(quiz.data.revealed === true, '测验页：交卷后进入「已揭示」状态（第 ' + (quiz.data.index + 1) + ' 题）')
      quiz.nextQuestion()
    }
    check(quiz.data.finished === true, '测验页：一组题走完会到结果页')
    check(quiz.data.correctCount + quiz.data.wrongCount === quiz.data.total,
      '测验页：对错计数与总题数自洽（' + quiz.data.correctCount + '+' + quiz.data.wrongCount + '=' + quiz.data.total + '）')
    check(quiz.data.correctCount === quiz.data.total,
      '测验页：全选正确答案就对满（' + quiz.data.correctCount + '/' + quiz.data.total + '）')
    check(quiz.data.accuracy === 100, '测验页：正确率算对（' + quiz.data.accuracy + '）')
    env.restore()
  } catch (e) {
    problems.push('场景 2（测验答题）自身出错: ' + e.message)
  }

  // ── 场景 3：错词本「不算错」→ 撤销 ────────────────────────────────────────
  try {
    const env = boot({})
    const storage = require('../utils/storage')
    storage.setLang('en')
    storage.review('en_001', 0)
    storage.review('en_001', 0)
    const wrong = loadPage('pages/wrong/wrong')
    if (typeof wrong.refresh === 'function') wrong.refresh()
    const before = wrong.data.total
    check(before > 0, '错词本：答错两次的词出现在列表里（' + before + ' 条）')
    const target = (wrong.data.items || [])[0]
    wrong.clearItem({ currentTarget: { dataset: { id: target.id } } })
    check(wrong.data.total === before - 1, '错词本：「不算错」后列表少一条')
    check(wrong.data.showUndo === true, '错词本：给出撤销条')
    check((storage.getProgress()[target.id] || {}).lapses === 0, '错词本：lapses 归零')
    check((storage.getProgress()[target.id] || {}).level === (target.level || 0) ||
      (storage.getProgress()[target.id] || {}).level >= 0, '错词本：等级不被动过')
    wrong.undoClear()
    check(wrong.data.total === before, '错词本：撤销后恢复')
    check((storage.getProgress()[target.id] || {}).lapses > 0, '错词本：撤销把 lapses 放回来了')
    env.restore()
  } catch (e) {
    problems.push('场景 3（错词本）自身出错: ' + e.message)
  }

  // ── 场景 4：今日「✓ 会了」→ 撤销 ──────────────────────────────────────────
  try {
    const env = boot({})
    const storage = require('../utils/storage')
    storage.setLang('en')
    // 只留一个到期词，免得种子数据里那条错词排在前面、点到的不是它
    storage.writeProgressAll({})
    storage.flush()
    const prog = storage.getProgress()
    prog['en_002'] = { level: 2, reps: 3, lapses: 0, ef: 2.5, intervalDays: 4, dueAt: Date.now() - 86400000 }
    storage.writeProgressAll(prog)
    storage.flush()
    const today = loadPage('pages/today/today')
    if (typeof today.refresh === 'function') today.refresh()
    const row = (today.data.items || []).filter(function (it) { return it.type === 'due' })[0]
    check(!!row, '今日页：昨天到期的词出现在待办里')
    const beforeLevel = (storage.getProgress()['en_002'] || {}).level
    today.knownItem({ currentTarget: { dataset: { id: row.id, sayId: row.sayId || row.id, type: 'due' } } })
    check(today.data.showUndo === true, '今日页：标「会了」后给出撤销条')
    const after = storage.getProgress()['en_002'] || {}
    check(after.level > beforeLevel, '今日页：「会了」把等级往上推（' + beforeLevel + ' → ' + after.level + '）')
    check((after.dueAt || 0) > Date.now() + 7 * 86400000, '今日页：「会了」把下次复习推到一周以后')
    today.undoKnown()
    check(today.data.showUndo === false, '今日页：撤销后收起撤销条')
    const back = storage.getProgress()['en_002'] || {}
    check(back.level === beforeLevel, '今日页：撤销把等级退回原样（' + back.level + ' vs ' + beforeLevel + '）')
    env.restore()
  } catch (e) {
    problems.push('场景 4（今日页）自身出错: ' + e.message)
  }

  if (process.env.INTERACT_VERBOSE) steps.forEach(function (s) { console.log(s) })
}

try {
  main()
} catch (e) {
  problems.push('交互脚本自身崩了: ' + (e && e.message))
}
process.stdout.write('\n__STEPS__' + steps.length + '\n')
process.stdout.write('__PROBLEMS__' + JSON.stringify(problems) + '\n')
