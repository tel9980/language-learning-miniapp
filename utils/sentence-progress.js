// 句子 / 台词 / 自建素材的复习调度（与单词进度分开存）。
//
// 为什么单独一个模块、而不是塞进 storage 的 progress 表：
//   1. 单词进度是按 id 分 8 片存的（见 progress-keys.js），句子 id 长得多、条数少，
//      塞进去会让分片函数和备份格式都跟着改；
//   2. 句子的评分来源和单词不同（口语评测的发音分 / 测验的答题对错），
//      两边混在一张表里以后不好查「为什么这句明天就要复习」。
//
// 写法沿用 storage 的「延迟落盘」：一次练习要写的内容很少，但用户在口语页
// 连续点「再练一次」时会连着写好几次，攒 1.2 秒一起落盘更划算。
const profile = require('./profile')
const fsrs = require('./fsrs')
const storage = require('./storage')   // S22-4：写失败时共用 storage 的用户提示
const logger = require('./logger')

const KEY = 'lp_sent_progress_v1'
const FLUSH_DELAY = 1200

let _cache = null
let _dirty = false
let _timer = null

function nsKey() { return profile.nsKey(KEY) }

function clone(v) {
  const out = {}
  Object.keys(v || {}).forEach(function (k) { out[k] = Object.assign({}, v[k]) })
  return out
}

function load() {
  if (_cache) return _cache
  let raw = null
  try { raw = wx.getStorageSync(nsKey()) } catch (e) { raw = null }
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw) } catch (e) { raw = null }
  }
  _cache = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {}
  return _cache
}

function persist() {
  if (_timer) { clearTimeout(_timer); _timer = null }
  if (!_dirty) return 0
  try {
    wx.setStorageSync(nsKey(), JSON.stringify(load()))
    _dirty = false   // S22-4：脏标记移到写入成功之后再清
    return 1
  } catch (e) {
    // S22-4：失败时保留脏标记，下一次 flush 会再试；并给出一次用户提示。
    // 以前这里先清 _dirty 再写、catch 只 console.error，评分就永久丢了。
    logger.error('[sentence-progress] 写入失败', e)
    try { storage.enqueueHint() } catch (e2) {
      // 同上：提示失败不影响脏标记，也改变不了返回值
    }
    return 0
  }
}

function schedule() {
  _dirty = true
  if (_timer || typeof setTimeout !== 'function') return
  _timer = setTimeout(function () { _timer = null; persist() }, FLUSH_DELAY)
}

function get(id) {
  const p = load()[id]
  return p ? Object.assign({}, p) : null
}

function all() { return clone(load()) }

// 只读视图：给只是「看一眼进度、不过关判定」的调用方用，省掉整表深拷贝。
// 严禁拿返回的引用直接改 —— 要改请走 review() / replaceAll()。
function peek() { return load() }

// 评分来源的可信度：写出来 / 选对了是硬信号，机评有识别误差，纯自评最宽松。
// 权重只影响间隔缩放（见 utils/fsrs.js 的 opts.weight），不改「记什么档位」。
const SOURCE_WEIGHT = { quiz: 1, dictation: 1, manual: 1, 'speak-score': 0.85, speak: 0.7 }

function sameDay(a, b) {
  const x = new Date(a)
  const y = new Date(b)
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate()
}

// quality: 0 忘了 / 1 勉强 / 2 顺利（和 fsrs.normalize 的口径一致）
// from: 'speak' 自评 / 'speak-score' 机评 / 'quiz' 测验 / 'dictation' 听写 / 'manual' 手动
function review(id, quality, from) {
  if (!id) return null
  const map = load()
  const now = Date.now()
  const old = map[id] || { level: 0, reps: 0, lapses: 0, ef: 2.5, dueAt: now }
  const weight = SOURCE_WEIGHT[from] == null ? 1 : SOURCE_WEIGHT[from]
  // 同一天重复练不晋级：连着点「很流利」不该把间隔从 1 天推到 30 天
  const sched = fsrs.schedule(old, quality, { weight: weight, sameDay: !!(old.at && sameDay(old.at, now)) })
  const p = {
    level: sched.level,
    ef: sched.ef,
    reps: sched.reps,
    lapses: sched.lapses,
    intervalDays: sched.intervalDays,
    dueAt: fsrs.dueAt(sched.intervalDays),
    lastQ: sched.quality,
    lastFrom: from || 'manual',
    at: now
  }
  map[id] = p
  schedule()
  // S31-2：练句子也算当天打卡（以前只有复习单词才会写 lastActive/streak）。
  // 用 try 兜住：句子调度是独立模块，不能因为统计表写不进去就把评分丢掉。
  try { require('./storage').touchStreak() } catch (e) { /* 打卡失败不影响本次评分 */ }
  return p
}

function dueIds(items, now) {
  const map = load()
  const t = now || Date.now()
  const out = []
  ;(items || []).forEach(function (it) {
    const id = it && it.id
    if (!id) return
    const p = map[id]
    if (p && p.dueAt && p.dueAt > t) return
    out.push(id)
  })
  return out
}

// 汇总：学过多少条、现在到期多少条（页面顶部展示用）
function summary(items, now) {
  const map = load()
  const t = now || Date.now()
  let learned = 0, due = 0
  ;(items || []).forEach(function (it) {
    const p = it && it.id ? map[it.id] : null
    if (!p) { due++; return }
    learned++
    if (!p.dueAt || p.dueAt <= t) due++
  })
  return { learned: learned, due: due, total: (items || []).length }
}

// 整表替换（备份恢复用）。第十一轮补上：之前只有读没有写，导致单档案备份
// 导出的数据里没有句子进度，换机后练过的句子全变回「没练过」。
function replaceAll(map) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return false
  const clean = {}
  Object.keys(map).forEach(function (k) {
    const v = map[k]
    if (!v || typeof v !== 'object') return
    clean[k] = Object.assign({}, v)
  })
  _cache = clean
  _dirty = true
  return persist() > 0
}

function flush() { return persist() }

function invalidate() {
  if (_timer) { clearTimeout(_timer); _timer = null }
  _cache = null
  _dirty = false
}

module.exports = {
  KEY: KEY, FLUSH_DELAY: FLUSH_DELAY,
  review: review, SOURCE_WEIGHT: SOURCE_WEIGHT, get: get, all: all, peek: peek, dueIds: dueIds, summary: summary,
  replaceAll: replaceAll, flush: flush, invalidate: invalidate
}
