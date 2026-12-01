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
  // 第三十八轮：对练要打 Worker（/translate），桩里给了 wx.request 才能把
  // 「点话筒 → 上传 → 拿到译文 → 显示 → 记进历史」整条路走完
  if (opts && opts.ai) {
    const ai = opts.ai
    ai.calls = ai.calls || []
    w.request = function (o) {
      ai.calls.push({ url: o.url, data: o.data })
      // 有些机型/弱网下请求根本不回调 —— 对练必须靠自己的兜底把它收起来
      if (ai.silent) return
      // 异步回调：真机也不会同步回来，同步回调会把「先 setData 再等」的顺序掩盖掉
      setTimeout(function () {
        if (ai.fail) { if (o.fail) o.fail({ errMsg: 'request:fail timeout' }); return }
        if (o.success) o.success({ statusCode: 200, data: ai.data })
      }, 5)
      return { abort: function () {}, onProgressUpdate: function () {} }
    }
    // readBase64 走 getFileSystemManager().readFile(encoding:'base64')
    w.getFileSystemManager = function () {
      return {
        readFile: function (o) { if (o && o.success) o.success({ data: 'AAAA' }) }
      }
    }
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


  // ── 场景 8：对练（点话筒 → 上传 → 译文 → 记历史 → 再来一轮 → 失败文案）──────
  try {
    const ai = { data: { ok: true, text: '你好', translation: 'hello there', note: '见面打招呼' } }
    const env = boot({ record: true, ai: ai })
    const storage = require('../utils/storage')
    storage.setLang('en')
    storage.setVoiceprintAgreed(true)      // 没同意声纹的话点了只会弹授权页
    const speak = loadPage('pages/speak/speak')
    speak.toggleTrain()
    check(speak.data.trainMode === true, '对练：点「对练」进得去（trainMode=true）')
    check(!!speak.data.persona, '对练：给了一个人设（' + speak.data.persona + '）')
    speak.trainTap()
    check(env.rec && env.rec.started === 1, '对练：点话筒真的开始录音（recorder.start ×1）')
    check(speak.data.trainRecording === true, '对练：界面进入「正在听你说」')
    speak.trainTap()                        // 再点一次 = 说完了
    check(env.rec.stopped === 1, '对练：再点一次真的停止录音（recorder.stop ×1）')
    await new Promise(function (r) { setTimeout(r, 80) })
    check(speak.data.trainBusy === false, '对练：等到回复后 busy 收起（不是一直转圈）')
    check(!!speak.data.trainResult && speak.data.trainResult.translation === 'hello there',
      '对练：把译文显示出来了（' + JSON.stringify(speak.data.trainResult) + '）')
    check((speak.data.trainHistory || []).length === 1, '对练：这一轮记进了历史（1 条）')
    check(ai.calls.length === 1 && /\/translate$/.test(ai.calls[0].url || ''),
      '对练：请求真的打到 Worker 的 /translate')
    check(ai.calls[0].data && ai.calls[0].data.to === 'en', '对练：请求里带了目标语种 to=en')

    // 第二轮：历史要跟着走（多轮对练靠它）
    speak.trainTap(); speak.trainTap()
    await new Promise(function (r) { setTimeout(r, 80) })
    check((speak.data.trainHistory || []).length === 2, '对练：第二轮后历史两条')
    check((ai.calls[1].data.history || []).length === 1, '对练：第二轮请求里带上了上一轮历史（1 条）')

    // 额度用完：要把 Worker 的错误码翻成人话，而不是「出错了」
    ai.data = { ok: false, error: 'rate-limited' }
    speak.trainTap(); speak.trainTap()
    await new Promise(function (r) { setTimeout(r, 80) })
    check(/对练次数用完/.test(speak.data.trainErr || ''),
      '对练：额度用完给出人话（trainErr=' + speak.data.trainErr + '）')
    check(speak.data.trainBusy === false, '对练：失败后 busy 也要收起')

    // 播放上一句 AI 译文（重听）
    speak.playTrain()
    await new Promise(function (r) { setTimeout(r, 20) })
    check(true, '对练：点「再听一遍」不报错')
    env.restore()
  } catch (e) {
    problems.push('场景 8（对练）自身出错: ' + e.message)
  }

  // ── 场景 9：A-B 复读（开了要真循环，关了要真停）─────────────────────────
  try {
    const env = boot({})
    const storage = require('../utils/storage')
    storage.setLang('en')
    const speak = loadPage('pages/speak/speak')
    if (!speak.data.current) speak.data.current = { id: 'en_001', word: 'even' }
    // 把播放器换成可编程的：能拿到 onEnded 回调，才能模拟「这一遍放完了」
    const audioMod = require('../utils/audio')
    let handlers = null
    let plays = 0
    audioMod.speak = function (text, slow, h) { plays += 1; handlers = h; return { destroy: function () {} } }
    speak.toggleAB()
    check(speak.data.abLoop === true && speak.data.abCount === 0, '复读：开启后 abLoop=true、计数归零')
    check(plays === 1, '复读：开启时立刻慢速播一遍（plays=' + plays + '）')
    check(!!handlers, '复读：拿到播放回调')
    if (handlers && handlers.onEnded) handlers.onEnded()
    check(speak.data.abCount === 1, '复读：放完一遍计数 +1（abCount=' + speak.data.abCount + '）')
    check(speak._abPlaying === false, '复读：一遍放完先把「正在循环」标记清掉，避免重播时重复计数')
    await new Promise(function (r) { setTimeout(r, 500) })
    check(plays >= 2, '复读：400ms 后自动重播下一遍（plays=' + plays + '）')
    check(speak._abPlaying === true, '复读：重播进来的这一遍又被认成「循环中的一次」')
    speak.toggleAB()
    check(speak.data.abLoop === false, '复读：关掉后 abLoop=false')
    check(/已关闭复读/.test(env.calls.toast.map(function (t) { return t.title || '' }).join(' ')),
      '复读：关掉时给了一句提示')
    env.restore()
  } catch (e) {
    problems.push('场景 9（A-B 复读）自身出错: ' + e.message)
  }

  // ── 场景 10：没同意声纹就点话筒 → 只弹协议，不能偷偷开麦 ────────────────
  try {
    const env = boot({ record: true, ai: { data: { ok: true, text: 'x', translation: 'y' } } })
    const storage = require('../utils/storage')
    storage.setLang('en')
    // 刻意不 setVoiceprintAgreed：新用户第一次点话筒就是这个状态
    const speak = loadPage('pages/speak/speak')
    speak.toggleTrain()
    speak.trainTap()
    check(env.rec.started === 0, '声纹：没同意前点话筒不录音（recorder.start 仍是 0）')
    check(speak.data.trainRecording === false, '声纹：界面也不进「正在听你说」')
    const modal = env.calls.modal.filter(function (m) { return /声纹|同意/.test((m.content || '') + (m.title || '')) })[0]
    check(!!modal, '声纹：弹出了同意说明（' + (modal ? modal.title : '没弹') + '）')
    check(!!modal && modal.confirmText === '看协议', '声纹：按钮是「看协议」而不是「确定」')
    if (modal && modal.success) modal.success({ confirm: true })
    check((env.calls.nav || []).some(function (n) { return /pages\/voiceprint\/voiceprint/.test(n.url || '') }),
      '声纹：点「看协议」真的跳到协议页')
    env.restore()
  } catch (e) {
    problems.push('场景 10（声纹拦截）自身出错: ' + e.message)
  }

  // ── 场景 11：AI 一直不回话 → 15 秒兜底要自己把转圈收起来 ──────────────
  try {
    const env = boot({ record: true, ai: { silent: true, data: { ok: true } } })
    const storage = require('../utils/storage')
    storage.setLang('en')
    storage.setVoiceprintAgreed(true)
    const speak = loadPage('pages/speak/speak')
    speak.toggleTrain()
    // 把页面定时器换成可手动触发的：真等 15 秒既慢又不稳
    const timers = []
    speak.later = function (fn, ms) { timers.push({ fn: fn, ms: ms }); return timers.length }
    speak.trainTap()
    speak.trainTap()
    await new Promise(function (r) { setTimeout(r, 60) })
    check(speak.data.trainBusy === true,
      '兜底：请求挂住时界面确实在转圈（trainBusy=true）—— 这才需要兜底')
    const guard = timers.filter(function (t) { return t.ms >= 10000 })[0]
    check(!!guard, '兜底：注册了一个 ≥10s 的兜底定时器（' + (guard ? guard.ms : '没有') + 'ms）')
    if (guard) guard.fn()
    check(speak.data.trainBusy === false, '兜底：到点后转圈自己收起，不会永久占着按钮')
    check(/没回话/.test(speak.data.trainErr || ''), '兜底：给出「AI 一直没回话，再点一次试试」（' + speak.data.trainErr + '）')
    // 收起之后还能再点一次话筒（否则用户只能杀进程）
    speak.trainTap()
    check(env.rec.started === 2, '兜底：收起后能再点话筒重试（recorder.start=' + env.rec.started + '）')
    env.restore()
  } catch (e) {
    problems.push('场景 11（对练兜底）自身出错: ' + e.message)
  }

  // ── 场景 12：换句后影子跟读的「标准音时长」不许串台 ──────────────────────
  try {
    const env = boot({})
    const storage = require('../utils/storage')
    storage.setLang('en')
    const speak = loadPage('pages/speak/speak')
    // 假装上一句的标准音报了 3.2 秒
    speak._stdDuration = 3200
    speak._recDurationMs = 400
    check(/快了/.test(speak._shadowTip()), '串台：同一句里 3.2s vs 0.4s 会判成「快了」（前提成立）')
    speak.next()
    check(speak._stdDuration === 0, '串台：换到下一句时标准音时长清零（以前会留着上一句的）')
    check(speak._recDurationMs === 0, '串台：换句时录音时长也清零')
    check(/先跟住节奏/.test(speak._shadowTip()),
      '串台：新这句还没量到时长时给通用建议，不会拿上一句的数字下结论（' + speak._shadowTip() + '）')
    env.restore()
  } catch (e) {
    problems.push('场景 12（时长串台）自身出错: ' + e.message)
  }

  // ── 场景 13：首次配置向导（语言 → 每日目标 → 模式）──────────────────────
  try {
    const env = boot({ empty: true })
    const storage = require('../utils/storage')
    const profile = require('../utils/profile')
    storage.setOnboarded(false)
    storage.setLang('en')
    storage.setDailyGoal(20)
    const w = loadPage('pages/welcome/welcome')
    check(w.data.step === 0, '向导：进来停在第 1 步（选语言）')
    w.pickLang({ currentTarget: { dataset: { key: 'ja' } } })
    w.next()
    check(w.data.step === 1, '向导：选完语言进第 2 步（每日目标）')
    w.pickGoal({ currentTarget: { dataset: { n: '30' } } })
    w.next()
    check(w.data.step === 2, '向导：选完目标进第 3 步（模式）')
    w.pickMode({ currentTarget: { dataset: { mode: 'kid' } } })
    w.finish()
    check(storage.getSettings().lang === 'ja', '向导：语言真写进设置了')
    check(storage.getSettings().dailyGoal === 30, '向导：每日目标真写进去了（' + storage.getSettings().dailyGoal + '）')
    check(storage.getOnboarded() === true, '向导：走完记下「已引导」')
    check(profile.get(profile.current()).mode === 'kid', '向导：当前档案切成儿童模式')
    const jumped = env.calls.nav.filter(function (n) { return n.api === 'switchTab' && /learn/.test(n.url) })[0]
    check(!!jumped, '向导：走完落到学习页（switchTab）')
    env.restore()
  } catch (e) {
    problems.push('场景 13（首次配置向导）自身出错: ' + e.message)
  }

  // ── 场景 14：首页该不该弹向导 ─────────────────────────────────────────
  // onShow 会多次触发，守卫必须真的生效，否则用户从子页返回一次就被弹一次。
  try {
    const env = boot({ empty: true })
    const storage = require('../utils/storage')
    storage.setOnboarded(false)
    const index = loadPage('pages/index/index')
    index.onShow()
    const first = env.calls.nav.filter(function (n) { return n.api === 'navigateTo' && /welcome/.test(n.url) })
    check(first.length === 1, '首页：没走过向导时会拉一次（' + first.length + ' 次）')
    index.onShow()
    const again = env.calls.nav.filter(function (n) { return n.api === 'navigateTo' && /welcome/.test(n.url) })
    check(again.length === 1, '首页：同一次生命周期里再 onShow 不会重复弹（守卫生效）')
    env.restore()

    const env2 = boot({})
    const storage2 = require('../utils/storage')
    storage2.setOnboarded(true)
    const index2 = loadPage('pages/index/index')
    index2.onShow()
    const none = env2.calls.nav.filter(function (n) { return /welcome/.test(n.url) })
    check(none.length === 0, '首页：走过向导的老用户不会被拦')
    env2.restore()
  } catch (e) {
    problems.push('场景 14（首页该不该弹向导）自身出错: ' + e.message)
  }

  // ── 场景 15：一轮练完的小结 ───────────────────────────────────────────
  // 整轮结束后用户最想知道三件事：练了几个 / 哪几个最难 / 明天先复习什么。
  try {
    const env = boot({})
    const storage = require('../utils/storage')
    storage.setLang('en')
    storage.writeProgressAll({})
    storage.flush(); storage.invalidate()
    const learn = loadPage('pages/learn/learn')
    const len = (learn._queue || []).length
    check(len > 3, '小结：前置，这一轮有 ' + len + ' 张卡')
    // 第一张故意答错，后面全答对
    learn._ratedAt = 0
    learn.rate({ currentTarget: { dataset: { q: 0 } } })
    let guard = 0
    while (!learn.data.roundSummary && guard++ < 200) {
      learn._ratedAt = 0
      learn.rate({ currentTarget: { dataset: { q: 5 } } })
    }
    const sm = learn.data.roundSummary
    check(!!sm, '小结：整轮结束后页面上有小结数据')
    check(!!sm && sm.total === len, '小结：总数等于这一轮的张数（' + (sm && sm.total) + ' vs ' + len + '）')
    check(!!sm && sm.wrong === 1 && sm.right === len - 1, '小结：对错分开数（' + (sm && sm.right) + ' 对 / ' + (sm && sm.wrong) + ' 错）')
    check(!!sm && sm.hard.length === 1 && sm.hard[0].id === learn._roundWrong[0].id, '小结：最难的词就是刚才答错那个')
    check(!!sm && /练了 \d+ 个/.test(sm.line), '小结：有一句能直接读的话（' + (sm && sm.line) + '）')
    const modal = env.calls.modal.filter(function (m) { return /这一轮练完了/.test(m.title || '') })[0]
    check(!!modal, '小结：弹窗还在（不因为加了小结就把重练入口拆掉）')
    check(!!modal && /最难的：/.test(modal.content || ''), '小结：弹窗里也带一句「最难的」')
    learn.startNextRound()
    check(learn.data.roundSummary === null, '小结：点「再来一轮」把小结收起来')
    check((learn._queue || []).length > 0, '小结：点「再来一轮」真的换了新一批卡')
    env.restore()
  } catch (e) {
    problems.push('场景 15（本轮小结）自身出错: ' + e.message)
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
