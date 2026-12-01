// 口语练习数据层：练习记录、重点复练清单、口语统计、每日打卡（纯本地 Storage）
// 支持单词 id、句子 id（st_/dl_ 前缀）统一记录。多档案：key 经 profile 命名空间隔离。
const { getWords } = require('./words')
const profile = require('./profile')
const logger = require('./logger')

const KEY_RECORDS  = 'lp_speak_records_v1'
const KEY_FOCUS    = 'lp_speak_focus_v1'
const KEY_DAILY    = 'lp_speak_daily_v1'   // { 'YYYY-MM-DD': { count, good } }

// 进程内缓存（key 经 nsKey 含档案id，切换档案天然隔离）
const _cache = {}

// 和 utils/storage.js 保持一致：读出的是「一层嵌套的拷贝」。
// 原来这里直接返回缓存本体，调用方写 getRecords()[id].times++ 会静默改脏缓存
// （内存变了但没落盘，下次读到的和磁盘上不一致），两个模块语义不一致本身就是坑。
function clone(v) {
  if (Array.isArray(v)) {
    return v.map(function (x) { return (x && typeof x === 'object') ? Object.assign({}, x) : x })
  }
  if (v && typeof v === 'object') {
    const out = {}
    Object.keys(v).forEach(function (k) {
      const x = v[k]
      out[k] = (x && typeof x === 'object') ? Object.assign({}, x) : x
    })
    return out
  }
  return v
}

function read(key, fallback) {
  const k = profile.nsKey(key)
  if (k in _cache) return _cache[k] == null ? fallback : clone(_cache[k])
  try {
    const v = wx.getStorageSync(k)
    const val = v ? JSON.parse(v) : fallback
    _cache[k] = val
    return clone(val)
  } catch (e) {
    return fallback
  }
}

// S24-14：只读一个数字时的裸读。read() 会把整张表克隆一遍（daily 有 180~200 天，
// 每次 getToday() 就克隆 200 个对象），而调用方只是要 today.count。
// 这个函数返回缓存本体，只允许「立刻取值、不持有引用」的用法。
function raw(key, fallback) {
  const k = profile.nsKey(key)
  if (k in _cache) return _cache[k] == null ? fallback : _cache[k]
  try {
    const v = wx.getStorageSync(k)
    const val = v ? JSON.parse(v) : fallback
    _cache[k] = val
    return val == null ? fallback : val
  } catch (e) {
    return fallback
  }
}

// ---- 延迟落盘（与 utils/storage.js 同一套策略）----
// record() 每练一条要写 records+focus+daily 三个 key，records 会随练习量增长到几十 KB，
// 攒一批再落盘，避免每练一句就同步重写整张表。
const _dirty = {}
let _flushTimer = null
let _pendingOps = 0
const FLUSH_DELAY = 1500
const FLUSH_MAX_OPS = 12

function _persist(k, value) {
  try {
    wx.setStorageSync(k, JSON.stringify(value))
    return true
  } catch (e) {
    // S22-4：写失败时返回 false，让调用方保留脏标记；并给一次用户提示。
    // 以前只 console.error 且调用方无条件删脏标记，口语记录静默丢失。
    logger.error('[speaking] 写入失败', k, e)
    try { require('./storage').enqueueHint() } catch (e2) {
      // 提示本身失败就算了：写失败已经 console.error，脏标记也留着等下次 flush
    }
    return false
  }
}
function flush() {
  if (_flushTimer) { clearTimeout(_flushTimer); _flushTimer = null }
  _pendingOps = 0
  const keys = Object.keys(_dirty)
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    // S22-4：只有真正写成功才清脏标记，失败留到下次 flush 重试
    if (_persist(k, _cache[k])) delete _dirty[k]
  }
  return keys.length
}
function write(key, value) {
  const k = profile.nsKey(key)
  _cache[k] = value
  if (!_persist(k, value)) _dirty[k] = true   // S22-4：失败留脏，下次 flush 重试
}
function writeDeferred(key, value) {
  const k = profile.nsKey(key)
  _cache[k] = value
  _dirty[k] = true
  _pendingOps += 1
  if (_pendingOps >= FLUSH_MAX_OPS) { flush(); return }
  if (!_flushTimer && typeof setTimeout === 'function') _flushTimer = setTimeout(flush, FLUSH_DELAY)
}
function invalidate() {
  flush()
  Object.keys(_cache).forEach(function (k) { delete _cache[k] })
}
function todayKey(d) {
  const t = d || new Date()
  const m = String(t.getMonth() + 1).padStart(2, '0')
  const day = String(t.getDate()).padStart(2, '0')
  return `${t.getFullYear()}-${m}-${day}`
}

// 记录一次口语练习：q 0=需重点练 1=基本流利 2=很流利
// 第三十七轮：老版本的每日打卡表存的是 { n, fluent }，而 record() 里直接 d.count += 1，
// 遇到这种老数据就变成 NaN —— 那一天之后不管练几次，「今日 N 次」都恒显示 0
// （NaN 序列化成 null，再读回来还是 0）。读的时候统一成 count/good，老键名当兜底。
function normalizeDailyEntry(d) {
  if (!d || typeof d !== 'object') return { count: 0, good: 0 }
  const count = d.count != null ? d.count : (d.n != null ? d.n : 0)
  const good = d.good != null ? d.good : (d.fluent != null ? d.fluent : 0)
  const out = { count: count, good: good }
  if (d.tiers) out.tiers = d.tiers
  return out
}

function record(itemId, q, score) {
  const records = read(KEY_RECORDS, {})
  const focus = read(KEY_FOCUS, {})
  const daily = read(KEY_DAILY, {})
  const old = records[itemId] || { times: 0, good: 0, lastAt: 0, bestScore: 0 }
  records[itemId] = {
    times: old.times + 1,
    good: old.good + (q >= 1 ? 1 : 0),
    lastAt: Date.now(),
    bestScore: Math.max(old.bestScore || 0, score || 0)
  }
  if (q === 0) focus[itemId] = (focus[itemId] || 0) + 1
  else delete focus[itemId]           // 说流利了就移出重点清单

  // 每日打卡
  const tk = todayKey()
  const d = normalizeDailyEntry(daily[tk])
  d.count += 1
  if (q >= 1) d.good += 1
  // S22-14：三级流利度分档累计（生疏/一般/流利），与单句卡的 fluency 三级同口径。
  // 存在 daily 里，统计页能汇总出「累计流利度」分布；旧记录没有 tiers 字段则忽略。
  const tiers = d.tiers || { tiro: 0, proficiens: 0, peritus: 0 }
  if (q === 0) tiers.tiro += 1
  else if (q === 1) tiers.proficiens += 1
  else tiers.peritus += 1
  d.tiers = tiers
  daily[tk] = d

  writeDeferred(KEY_RECORDS, records)
  writeDeferred(KEY_FOCUS, focus)
  writeDeferred(KEY_DAILY, daily)
  return records[itemId]
}

function getRecords() { return read(KEY_RECORDS, {}) }
function getFocus() { return read(KEY_FOCUS, {}) }
function getDaily() { return read(KEY_DAILY, {}) }

// S22-14：累计三级流利度分布（全时段），供统计页展示占比
function getFluencyTiers() {
  const daily = getDaily()
  const out = { tiro: 0, proficiens: 0, peritus: 0 }
  Object.keys(daily).forEach(function (k) {
    const t = daily[k] && daily[k].tiers
    if (!t) return
    out.tiro += t.tiro || 0
    out.proficiens += t.proficiens || 0
    out.peritus += t.peritus || 0
  })
  return out
}

// 今日口语统计：练习数、流利数
function getToday() {
  return normalizeDailyEntry(getDaily()[todayKey()])
}
// S24-14：只要「今天练了几句 / 流利几句」时用这个。
// 原来四处调用都走 getToday() → getDaily() → clone(整张 daily)（200 天 × 2 个字段）。
// 返回一个新建的小对象，调用方随便改都不会碰到缓存。
function todayPeek() {
  const daily = raw(KEY_DAILY, {})
  const d = daily[todayKey()]
  if (!d) return { count: 0, good: 0 }
  const n = normalizeDailyEntry(d)
  return { count: n.count, good: n.good }
}

// 重点复练条目表（词 + 句子），按重点次数降序，带对象。
// 传入 items 列表（单词与 getAllItems 句子的合并），按 id 匹配。
function getFocusItems(items) {
  const focus = getFocus()
  return (items || [])
    .filter(it => focus[it.id] > 0)
    .map(it => Object.assign({}, it, { focusCount: focus[it.id] }))
    .sort((a, b) => b.focusCount - a.focusCount)
}
// S22-20：只要「重点条目数」时不必构造整套词+句对象再 filter/map/sort。
// 直接读 focus 表数一下 >0 的 id，O(重点数)，不碰 allItems()。
// S24-14：加语种过滤 —— 首页要的是「这门语言的重点词数」，
// 原来调 getFocusWords(lang).length，等于先构造 800 个词对象、再 filter/map/sort，
// 只为拿一个数字（实测 0.034ms/次，每次 onShow 都跑）。
function focusCount(lang) {
  const focus = getFocus()
  let n = 0
  if (!lang) {
    Object.keys(focus).forEach(function (id) { if (focus[id] > 0) n++ })
    return n
  }
  const set = wordIdSet(lang)
  Object.keys(focus).forEach(function (id) { if (focus[id] > 0 && set[id]) n++ })
  return n
}
// 某语种词 id 的集合（记忆化）。只用来判断「这个重点 id 是不是本语种的词」。
const _idSets = {}
function wordIdSet(lang) {
  if (!_idSets[lang]) {
    const set = {}
    getWords(lang).forEach(function (w) { set[w.id] = 1 })
    _idSets[lang] = set
  }
  return _idSets[lang]
}
// S24-14：今日页只要「哪些条目在重点清单里」，不需要对象、不需要排序。
// 传入条目列表，按传入顺序回 id（原来是 getFocusItems：filter+map+sort 一整遍）。
function focusIds(items) {
  const focus = getFocus()
  const out = []
  ;(items || []).forEach(function (it) { if (it && focus[it.id] > 0) out.push(it.id) })
  return out
}
// 兼容旧调用：只返回单词重点表
function getFocusWords(lang) {
  return getFocusItems(getWords(lang))
}


// 统计汇总（words 之外的句子条目数由页面传入 allItems）
function getSummary(lang, allItems) {
  const records = getRecords()
  const items = allItems || getWords(lang)
  let practiced = 0, fluent = 0
  items.forEach(w => {
    const r = records[w.id]
    if (r) { practiced += 1; fluent += r.good > 0 ? 1 : 0 }
  })
  let speakTimes = 0
  Object.keys(records).forEach(k => { speakTimes += records[k].times || 0 })
  return {
    practiced, fluent,
    focus: Object.keys(getFocus()).length,
    speakTimes,
    dialogues: (allItems || []).filter(it => it.id.indexOf('dl_') >= 0 && records[it.id]).length
  }
}

// 导出/导入（供 storage.exportData v2 使用）
function exportData() {
  return { records: getRecords(), focus: getFocus(), daily: getDaily() }
}
function importData(data) {
  if (!data || !data.records) return
  write(KEY_RECORDS, data.records || {})
  write(KEY_FOCUS, data.focus || {})
  write(KEY_DAILY, data.daily || {})
}

module.exports = {
  record, getRecords, getFocus, getDaily, getToday, todayPeek, getFluencyTiers, getFocusItems, getFocusWords, focusCount, focusIds,
  getSummary, exportData, importData, invalidate, flush
}
