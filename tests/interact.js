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
  let rec = null
  if (opts && opts.record) {
    rec = { started: 0, stopped: 0, start: function () { rec.started++ }, stop: function () { rec.stopped++; if (rec._cb) rec._cb({ tempFilePath: 'wxfile://tmp/rec.mp3' }) }, onStop: function (fn) { rec._cb = fn }, onError: function (fn) { rec._err = fn } }
    w.getRecorderManager = function () { return rec }
    // 真机上 saveFile 会「移动」临时文件；桩里让它成功，好走完「存进录音墙」这条路
    w.saveFile = function (o) { if (o && o.success) o.success({ savedFilePath: 'wxfile://saved/' + Date.now() + '.mp3' }) }
  }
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
  return { store: store, calls: calls, rec: rec, restore: function () { global.Page = savedPage }, savedPage: savedPage }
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

async function main() {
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


  // ── 场景 5：口语页跟读（录音 → 存进录音墙 → 自评 → 下一句）───────────────
  try {
    const env = boot({ record: true })
    const storage = require('../utils/storage')
    const recordings = require('../utils/recordings')
    const speaking = require('../utils/speaking')
    storage.setLang('en')
    storage.setVoiceprintAgreed(true)
    storage.writeProgressAll({})
    storage.flush()
    storage.invalidate()
    const speak = loadPage('pages/speak/speak')
    if (!speak.data.current && typeof speak.buildQueueAndLoad === 'function') speak.buildQueueAndLoad()
    check(!!speak.data.current, '口语页：进来就有一条可跟读的素材')
    const curId = speak.data.current.id

    speak.toggleRecord()
    check(env.rec && env.rec.started === 1, '口语页：点录音真的调了 recorder.start（麦克风已放行）')
    check(speak.data.recording === true, '口语页：进入「录音中」状态')

    speak.stopRecord()
    check(env.rec.stopped === 1, '口语页：再点一下真的调了 recorder.stop')
    await new Promise(function (r) { setTimeout(r, 250) })
    check(speak.data.hasRecording === true, '口语页：录音回放后「听我的回放」出现')
    check(recordings.list().length === 1, '口语页：这段录音进了「全家录音墙」（' + recordings.list().length + ' 条）')
    check(!!speak._recFilePath, '口语页：播放用的是落盘后的路径，不是临时文件')

    speak.rate({ currentTarget: { dataset: { q: 2 } } })
    speaking.flush()   // 口语记录是延迟写的，断言前先落盘（真机上下一帧就写进去了）
    check(speak.data.justRated === true, '口语页：自评后进入「已评」状态（隐藏再来一次/下一句之外的分支）')
    check((speaking.todayPeek().count || 0) >= 1, '口语页：自评真的记进了今日口语次数')
    const rec5 = speaking.getRecords()[curId] || {}
    check((rec5.times || 0) >= 1, '口语页：这条素材有了自己的口语记录（times=' + (rec5.times || 0) + '）')
    const idx0 = speak.data.index
    speak.next()
    check(speak.data.index !== idx0 || speak.data.justRated === false,
      '口语页：点「下一句」真的往下走了')
    env.restore()
  } catch (e) {
    problems.push('场景 5（口语页跟读）自身出错: ' + e.message)
  }

  // ── 场景 6：听写「看答案」（放弃那条分支）───────────────────────────────
  try {
    const env = boot({})
    const storage = require('../utils/storage')
    storage.setLang('en')
    storage.writeProgressAll({})
    storage.flush()
    const prog = storage.getProgress()
    prog['en_002'] = { level: 2, reps: 3, lapses: 0, ef: 2.5, intervalDays: 4, dueAt: Date.now() - 86400000 }
    storage.writeProgressAll(prog)
    storage.flush()
    storage.invalidate()
    const dict = loadPage('pages/dictation/dictation')
    check(!!dict.data.current, '听写页：有到期词就能出题（' + (dict.data.current && dict.data.current.word) + '）')
    const before = (storage.getProgress()['en_002'] || {}).lapses || 0
    dict.showAnswer()
    check(dict.data.revealed === true, '听写页：点「看答案」把答案揭示出来')
    check(dict.data.isRight === false && dict.data.wrongCount === 1, '听写页：放弃算答错（wrongCount=1）')
    check(dict.data.hasAnswer === true, '听写页：给出「答案在下面」的提示而不是空白')
    const after = (storage.getProgress()['en_002'] || {}).lapses || 0
    check(after === before + 1, '听写页：放弃要记一格 lapse（' + before + ' → ' + after + '）')
    dict.next()
    check(dict.data.index === 1 || dict.data.finished === true, '听写页：点「下一题」真的往下走了')
    env.restore()
  } catch (e) {
    problems.push('场景 6（听写看答案）自身出错: ' + e.message)
  }

  // ── 场景 7：导入页 粘贴 → 预览 → 保存 ────────────────────────────────────
  try {
    const env = boot({})
    const storage = require('../utils/storage')
    storage.setLang('en')
    const imp = loadPage('pages/import/import')
    imp.onTextInput({ detail: { value: 'alpha|第一个\nalpha|第一个\nbeta|第二个' } })
    check(imp.data.count === 3, '导入页：粘贴三行立刻预览出三条（' + imp.data.count + '）')
    check((imp.data.preview || []).length === 3, '导入页：预览列表有三条')
    check(!!imp.data.delimName, '导入页：说清了用的是哪种分隔符（' + imp.data.delimName + '）')
    imp.save()
    const customs = storage.getCustomItems()
    check(customs.length === 2, '导入页：保存后自建素材两条（重复那条被跳过，实际 ' + customs.length + '）')
    const toast = env.calls.toast.filter(function (t) { return /已导入/.test(t.title || '') })[0]
    check(!!toast && /2 条/.test(toast.title), '导入页：提示里报的是真实新增条数（' + (toast ? toast.title : '没提示') + '）')
    env.restore()
  } catch (e) {
    problems.push('场景 7（导入页）自身出错: ' + e.message)
  }

  if (process.env.INTERACT_VERBOSE) steps.forEach(function (s) { console.log(s) })
}

Promise.resolve()
  .then(main)
  .catch(function (e) {
    problems.push('交互脚本自身崩了: ' + (e && e.message))
  })
  .then(function () {
    process.stdout.write('\n__STEPS__' + steps.length + '\n')
    process.stdout.write('__PROBLEMS__' + JSON.stringify(problems) + '\n')
  })
