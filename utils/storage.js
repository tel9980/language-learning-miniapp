// 本地存储 + 复习调度（SM-2 风格动态间隔，见 utils/fsrs.js）
const { getWords } = require('./words')
const wordRank = require('./word-rank')
const fsrs = require('./fsrs')
const profile = require('./profile')
const logger = require('./logger')

const KEY_PROGRESS = 'lp_progress_v1'   // { [wordId]: { level, ef, reps, lapses, dueAt } }
const KEY_STATS    = 'lp_stats_v1'      // 累计统计
const KEY_SETTINGS = 'lp_settings_v1'   // 设置
const KEY_DAILY    = 'lp_daily_v1'      // { 'YYYY-MM-DD': { learned, reviewed, correct, total } }
// 每日数据只留这么多天（第十二轮）：以前一个 key 都不删，用一年就是 365 条、约 20KB，
// 而且只增不减。统计页的打卡日历最多看 28 天，留 400 天（一年多）足够复盘。
const DAILY_KEEP   = 400
const KEY_CUSTOM   = 'lp_custom_items_v1' // 用户自建跟读素材
const KEY_THEME    = 'lp_theme_v1'      // 无障碍主题状态（字号/深色）

// 复习间隔（天）：level 0..5，level 越高间隔越长

function todayKey(d) {
  const t = d || new Date()
  const y = t.getFullYear()
  const m = String(t.getMonth() + 1).padStart(2, '0')
  const day = String(t.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function defaults() {
  return {
    progress: {},
    stats: { totalLearned: 0, totalReviews: 0, totalCorrect: 0, streak: 0, lastActive: '', firstDay: '' },
    settings: { lang: 'en', dailyGoal: 20, feedbackEnabled: true, feedbackSound: true, guideSeen: false, onboarded: false, aiEvalAgreed: false, voiceprintAgreed: false, voiceprintAgreedAt: '', guardianAgreed: false, guardianAgreedAt: '', kidAiUnlocked: false, kidAiUnlockedAt: '', kidRest: '', firstTipClosed: false, lastBackupAt: 0, backupTipAt: 0 },
    daily: {},
    custom: [],
    theme: { fontScale: 1, darkMode: false }
  }
}

// 进程内缓存：read/write 是全部业务数据的必经点，命中后省掉重复的同步 Storage 读。
// key 用 nsKey 后的完整名（含档案id），切换档案天然隔离；write 时同步刷新，
// 外部绕过本模块直写 Storage 的地方（全家包导入/删档案）须显式调用 invalidate()。
const _cache = {}
// 拷贝一层嵌套：我们的数据结构都是「map → 条目对象」或「数组 → 条目对象」，
// 只拷外层的话条目仍然与缓存共享引用，调用方写 prog[id].level = x 会静默改脏缓存
// （改了却没落盘，下次读到的和磁盘上不一致）。所以对值/元素再拷一层。
function clone(v) {
  // 注意：这里原来对嵌套值只做 Object.assign({}, x)，数组会被摊成 {'0':…,'1':…}
  // 的普通对象 —— 于是 settings.knownIds 这类「对象里的数组」读出来就不是数组了，
  // Array.isArray 判假，表现为「写进去了但读不到」。改为递归，数组仍是数组。
  if (Array.isArray(v)) {
    return v.map(function (x) {
      return (x && typeof x === 'object') ? clone(x) : x
    })
  }
  if (v && typeof v === 'object') {
    const out = {}
    Object.keys(v).forEach(function (k) {
      const x = v[k]
      out[k] = (x && typeof x === 'object') ? clone(x) : x
    })
    return out
  }
  return v
}

// ---- 延迟落盘（写入合并） ----
// review()/quizAnswer() 每评一张卡要写 progress+stats+daily 三个 key，
// progress 是全量 map：学满 440 词时单次 30.9KB，每点一下卡片就同步重写一遍。
// 这里把热路径的写改成「内存立即生效、磁盘攒一批再落」：
//   · 读永远读缓存，所以写完全立刻可见，不会读到旧值；
//   · 1.5s 空闲、攒够 12 次、页面 onHide/onUnload、App 进后台、导入/导出前都会 flush；
//   · 最坏情况只丢最后 1.5s 内的评分（代价换掉每卡 31KB 的同步写）。
// 设置类、自建素材、导入这类「低频且必须马上生效」的写仍走 write() 立即落盘。
const _dirty = {}
// init() 是否已经为本档案跑过（见 init 注释）
let _initedFor = ''
let _flushTimer = null
let _flushDueAt = 0
let _pendingOps = 0
const FLUSH_DELAY = 1500
// 关键 key 用更短的等待：1.5 秒是一个「够久到能攒批、又短到不难受」的折中，
// 但对「统计/当日/进度分片」来说，进程在这 1.5 秒里被系统杀掉就等于这一卡白练。
// 这三类每次评分只多写几十字节，500ms 攒批仍然能把连点合并掉。
const FLUSH_DELAY_URGENT = 500
const FLUSH_MAX_OPS = 12

// ---- 进度表分片 ----
// review() 每评一张卡都要落一次 progress，而 progress 是全量 map：学满 440 词时
// 序列化 31.4KB（实测），整表重写就是一次 31KB 的同步写。
// 这里按 wordId 的哈希把进度表拆成 8 片，一次只写改动所在的那一片（约 4KB）。
// 内存里仍保留合并视图 _progress 作为唯一真相，读永远读它，所以对页面完全透明。
const progressKeys = require('./progress-keys')
const PROGRESS_SHARDS = progressKeys.SHARDS
const shardIndexOf = progressKeys.shardIndexOf
const shardKeyAt = progressKeys.shardKeyAt
let _progress = null            // 合并视图（null 表示还没从分片加载）
// S24-13：分片视图缓存。以前 shardSliceOf(index) 每次都 Object.keys(_progress) 全表扫一遍
// 再按哈希挑出属于这一片的 id —— 800 词时一次评分要扫 800 次、连评分十张就是 8000 次哈希。
// 现在维护一份「每片一个对象」的视图，加载/整表写入时重建一次，之后评分只改一个键。
let _byShard = null
let _rebuildCount = 0
function rebuildShards() {
  const out = new Array(PROGRESS_SHARDS)
  for (let i = 0; i < PROGRESS_SHARDS; i++) out[i] = {}
  const ids = Object.keys(_progress || {})
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]
    out[shardIndexOf(id)][id] = _progress[id]
  }
  _byShard = out
  _rebuildCount += 1
  return out
}
// 取某一片的当前内容（值仍是 _progress 里的同一批对象引用，改了会一起变）
function shardSliceOf(index) {
  if (!_byShard) rebuildShards()
  return _byShard[index] || {}
}
// 只改一个词时同步维护分片视图，避免为了拿一片而重建整张视图
function putItem(wordId, value) {
  if (!_progress) loadProgress()
  _progress[wordId] = value
  if (!_byShard) rebuildShards()
  else _byShard[shardIndexOf(wordId)][wordId] = value
}
function dropItem(wordId) {
  if (!_progress) loadProgress()
  delete _progress[wordId]
  if (!_byShard) rebuildShards()
  else delete _byShard[shardIndexOf(wordId)][wordId]
}
// 诊断用：重建了几次分片视图（测试盯着它，热路径上不该增长）
function shardRebuildCount() { return _rebuildCount }
// 不走 _cache 直读：分片只在启动时读一次，没必要在缓存里留一份 31KB 的副本
function readPlain(key, fallback) {
  try {
    const v = wx.getStorageSync(profile.nsKey(key))
    return v ? JSON.parse(v) : fallback
  } catch (e) { return fallback }
}
// 把整张表写成分片（导入、老数据迁移用；热路径走 writeDeferred 只写单片）
function writeProgressAll(map) {
  _progress = map || {}
  _byShard = null          // S24-13：整表换了，分片视图跟着重建
  for (let i = 0; i < PROGRESS_SHARDS; i++) {
    const slice = shardSliceOf(i)
    if (Object.keys(slice).length) write(shardKeyAt(i), slice)
    else {
      const k = profile.nsKey(shardKeyAt(i))
      if (k in _cache) delete _cache[k]
      try { wx.removeStorageSync(k) } catch (e) { logger.warn('[storage] 清理分片失败', k, e) }
    }
  }
  // 老版本的单表 key 必须清掉，否则下次启动会把它当老数据再并进来
  const legacyKey = profile.nsKey(KEY_PROGRESS)
  if (legacyKey in _cache) delete _cache[legacyKey]
  try { wx.removeStorageSync(legacyKey) } catch (e) { logger.warn('[storage] 清理老单表失败', e) }
}
// S24-3 · 进度表里不该出现「合成 id」。今日页 / 待办列表为了排版会造出
// 's_st_001'（句子行）、'f_en_001'（口语重点行）、'w_en_001'（错词行）、's_more'（溢出占位）
// 这类 id —— 它们对应的真词条是 'st_001' / 'en_001'。以前 knownItem 直接拿它们写库，
// 于是进度表里凭空长出 level 5、dueAt +180 天的假词：已掌握数虚增、knownIds 被灌满、
// 错词本清不掉，而且这些假 id 永远不可能被真词条覆盖。
// 这里做一次性清洗（老用户手机里已经有的脏数据），review() 里另有入口拦截防新增。
const SYNTH_ID_RE = /^(s_|f_|w_)/
function dropSyntheticIds(map) {
  let dropped = 0
  Object.keys(map).forEach(function (id) {
    // 只认「剥掉前缀后是个已知词条」的键。真词条的 id 形态是 en_001 / st_s001 / dl_x_01，
    // 没有一个以 s_ / f_ / w_ 开头（自建词是 cu_ 前缀），所以不会误删。
    const base = id.slice(2)
    if (!SYNTH_ID_RE.test(id) || !base || !lookupItemId(base)) return
    delete map[id]
    dropped++
  })
  return dropped
}
// 词库 4 门语言共 1790 条（1168 词 + 622 句/台词）加自建词，建一次索引常驻内存。
// 词库模块只依赖 lang / online-data，不依赖 storage，所以这里 require 不会成环。
let _realIds = null
function lookupItemId(id) {
  if (!_realIds) {
    _realIds = {}
    try {
      const LANG_KEYS = require('./lang').LANG_KEYS
      const sentences = require('./sentences')
      for (let i = 0; i < LANG_KEYS.length; i++) {
        const lang = LANG_KEYS[i]
        require('./words').getWords(lang).forEach(function (w) { _realIds[w.id] = true })
        sentences.getAllItems(lang).forEach(function (it) { _realIds[it.id] = true })
      }
      try {
        // 自建词 id 形如 cu_xxx，是本机词条的一部分，不能被当成合成 id 清掉
        getCustomItems().forEach(function (c) { _realIds[c.id] = true })
      } catch (e) { /* 自建词没有真进度记录，缺了也不影响判断 */ }
    } catch (e) {
      logger.warn('[storage] 建词条索引失败，跳过合成 id 清洗', e)
      _realIds = false
    }
  }
  return !!_realIds && !!_realIds[id]
}

function loadProgress() {
  if (_progress) return _progress
  const merged = {}
  let shardSeen = false
  for (let i = 0; i < PROGRESS_SHARDS; i++) {
    const part = readPlain(shardKeyAt(i), null)
    if (part && typeof part === 'object') {
      shardSeen = true
      Object.assign(merged, part)
    }
  }
  // 老版本把整张表存在一个 key 里：读出来合并进分片，然后删掉旧 key 腾出空间（一次性）
  const legacy = readPlain(KEY_PROGRESS, null)
  if (legacy && typeof legacy === 'object') {
    Object.assign(merged, legacy)
    _progress = merged
    _byShard = null
    writeProgressAll(merged)
    return _progress
  }
  _progress = merged
  rebuildShards()       // S24-13：加载时就把分片视图建好，之后每次评分只改一个键
  if (shardSeen) {
    // 只在这一条路径上清洗：磁盘上确实有分片 = 有历史数据要收拾。
    // 清掉了就把清洗后的分片写回去，否则下次启动又洗一遍（白跑一次 Object.keys）。
    const dropped = dropSyntheticIds(_progress)
    if (dropped > 0) {
      logger.warn('[storage] 清掉 ' + dropped + ' 条合成 id 写出来的假进度')
      writeProgressAll(_progress)
    }
  }
  return _progress
}

// 真正落盘。写失败（空间满 / 序列化异常）不能静默吞掉：否则用户以为进度存上了，
// 下次打开却回退。这里只提示一次，避免每写一次弹一次。
//
// 第二十轮补两件事：
// ① 失败的值进重试队列，下一次 flush（评分后/切页/onHide）先重试它们，成功就把「已提示」复位。
//    以前只弹一次 modal 就永久吞掉 —— 存储真满时，之后**所有**写入都静默失败，
//    用户完全不知道，下次打开全部回退。这是数据完整性级别的洞。
// ② 同 key 在队列里只留最新一次（值会被后写覆盖，留旧的没意义），队列上限 50 条，
//    超出丢最旧的并记数，避免无限增长。
let _writeWarned = false
const _retryQueue = []
const RETRY_MAX = 50
let _retryDropped = 0

// 同 key 在重试队列里只留最新一次，成功后必须把该 key 从队列里摘掉。
// 第二十二轮 S22-2：以前 write() 成功只删 _dirty[k]，队列里的旧快照还留着；
// 下一次 flush() 先落新值、再 retryPending() 把旧值写回去，等于静默回退。
function dropRetry(k) {
  for (let i = _retryQueue.length - 1; i >= 0; i--) {
    if (_retryQueue[i].k === k) _retryQueue.splice(i, 1)
  }
}

function _persist(k, value) {
  // S24-4：档案已经被删掉 → 这个命名空间是孤儿，落盘只会永久占配额（用户看不见也清不掉）。
  // 各模块的脏值是按「写入时算好的完整 key」缓存的，切档案/删档案后仍可能被 flush 写回来。
  if (!profile.isLiveKey(k)) { dropRetry(k); return true }
  try {
    wx.setStorageSync(k, JSON.stringify(value))
    dropRetry(k)   // 新值已落盘，队列里同 key 的旧快照一律作废
    return true
  } catch (e) {
    logger.error('[storage] 写入失败', k, e)
    for (let i = 0; i < _retryQueue.length; i++) {
      if (_retryQueue[i].k === k) { _retryQueue[i].value = value; _enqueueHint(); return false }
    }
    if (_retryQueue.length >= RETRY_MAX) { _retryQueue.shift(); _retryDropped++ }
    _retryQueue.push({ k: k, value: value })
    _enqueueHint()
    return false
  }
}

// 失败提示只在「第一次」弹，但只要有成功重试就复位，下次再满还能提醒到人
function _enqueueHint() {
  if (_writeWarned) return
  _writeWarned = true
  try {
    if (typeof wx.showModal === 'function') {
      wx.showModal({
        title: '保存失败',
        content: '本地存储写入失败（可能是空间已满）。这次的学习记录可能没保存上，建议先到「统计 → 导出进度」备份，再清理一些旧录音。',
        showCancel: false
      })
    }
  } catch (e) {
    // 连弹窗都失败（页面已卸载等）：提示发不出去就算了，写失败已记日志并进了重试队列
  }
}

// 重试上次没写进去的 key，返回成功条数
function retryPending() {
  if (!_retryQueue.length) return 0
  const total = _retryQueue.length
  const still = []
  for (let i = 0; i < total; i++) {
    const it = _retryQueue[i]
    // S24-4：档案删了就不再重试它的旧快照（见 _persist 里同一条规则）
    if (!profile.isLiveKey(it.k)) continue
    try {
      wx.setStorageSync(it.k, JSON.stringify(it.value))
    } catch (e) {
      still.push(it)
    }
  }
  _retryQueue.length = 0
  for (let i = 0; i < still.length; i++) _retryQueue.push(still[i])
  const ok = total - still.length
  if (ok > 0) _writeWarned = false
  return ok
}

// 把攒着的脏 key 一次性落盘
function flush() {
  if (_flushTimer) { clearTimeout(_flushTimer); _flushTimer = null }
  _flushDueAt = 0
  _pendingOps = 0
  // S22-2：先重试队列、再落脏值，让内存里的最新值拥有最终写权限。
  // 反过来做的话，队列中同 key 的旧快照会在最后一步覆盖刚落的新值。
  retryPending()
  const keys = Object.keys(_dirty)
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    delete _dirty[k]
    _persist(k, _cache[k])
  }
  return keys.length
}

function invalidate() {
  // 换档案 / 导入 / 删档案前先把脏数据落盘，否则缓存清掉就永久丢失
  flush()
  try { require('./sentence-progress').invalidate() } catch (e) {
    // 句子表没有缓存可作废时不该拦住整轮 invalidate
  }
  Object.keys(_cache).forEach(function (k) { delete _cache[k] })
  _progress = null      // 分片的合并视图一并作废，下次读会重新加载
  _byShard = null
  _initedFor = ''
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

// 只读视图（第二十轮）：缓存命中时 read() 每次都要深拷贝整表 ——
// 440 词的 progress 一张卡翻页就拷一遍，学习页计时器里还会再拷。
// 只在**确定不会改返回值**的地方用 peek()，省掉这次拷贝；写路径仍旧走 read()，
// 保持「改到的永远是副本」这条不可变语义（否则改了忘了写，缓存和磁盘就悄悄分叉了）。
function peek(key, fallback) {
  const k = profile.nsKey(key)
  if (Object.prototype.hasOwnProperty.call(_cache, k)) return _cache[k]
  return read(key, fallback)
}

// 立即落盘：设置、主题、自建素材、导入导出这类低频但必须马上生效的写走这里
function write(key, value) {
  const k = profile.nsKey(key)
  _cache[k] = value
  delete _dirty[k]      // 已经有更新的值了，别让之前攒的旧值盖回来
  _persist(k, value)
}

// 延迟落盘：只给「每点一下卡片就写一次」的热路径用
// 关键 key（统计 / 当日 / 进度分片）用 500ms，其余仍 1.5s。
// 已经挂了一个更早的定时器就不动它，避免每次写都把倒计时往后推（那会永远不落盘）。
function _isUrgentKey(key) {
  return key === KEY_STATS || key === KEY_DAILY ||
    String(key).indexOf('lp_progress_v1_s') === 0
}

function writeDeferred(key, value) {
  const k = profile.nsKey(key)
  _cache[k] = value
  _dirty[k] = true
  _pendingOps += 1
  if (_pendingOps >= FLUSH_MAX_OPS) { flush(); return }
  if (typeof setTimeout !== 'function') return
  const delay = _isUrgentKey(key) ? FLUSH_DELAY_URGENT : FLUSH_DELAY
  const due = Date.now() + delay
  if (_flushTimer && _flushDueAt && _flushDueAt <= due) return
  if (_flushTimer) clearTimeout(_flushTimer)
  _flushDueAt = due
  _flushTimer = setTimeout(flush, delay)
}

function rawHas(key) {
  try { return !!wx.getStorageSync(profile.nsKey(key)) } catch (e) { return false }
}

// init() 要连着问 5 个 key「在不在」。以前是 5 次 getStorageSync（跨线程桥调用，
// 真机每次约 0.05–0.3ms）。wx.getStorageInfoSync 一次就能拿到全部 key 名，
// 1 次调用换 5 次 —— 名字对了就说明在，不必再读值。
// 取不到（老基础库 / 测试桩没实现）就退回逐条读。
function keyChecker() {
  try {
    const info = wx.getStorageInfoSync && wx.getStorageInfoSync()
    const keys = (info && info.keys) || null
    if (!keys) return rawHas
    const set = {}
    keys.forEach(function (k) { set[k] = true })
    return function (key) { return !!set[profile.nsKey(key)] }
  } catch (e) {
    return rawHas
  }
}

// init() 会被首页 onShow 反复调用（每次切回首页都会走一遍）。它做的事
// （扫老 key、补默认值、补设置字段）都是幂等的「第一次才需要」的活，
// 所以按档案 id 记住是否已初始化，重复调用直接返回，省掉每次十几条同步 Storage 读。
function init() {
  const pid = profile.current()
  if (_initedFor === pid) return
  _initedFor = pid
  // 把升级前的老数据搬到默认档案，只做一次
  profile.migrateLegacy([KEY_PROGRESS, KEY_STATS, KEY_SETTINGS, KEY_DAILY, KEY_CUSTOM, KEY_THEME,
    'lp_speak_records_v1', 'lp_speak_focus_v1', 'lp_speak_daily_v1', 'lp_recordings_v1'])
  profile.list() // 确保默认档案存在
  const d = defaults()
  d.stats.firstDay = todayKey()
  const has = keyChecker()
  if (!has(KEY_SETTINGS)) write(KEY_SETTINGS, d.settings)
  if (!has(KEY_STATS)) write(KEY_STATS, d.stats)
  if (!has(KEY_DAILY)) write(KEY_DAILY, d.daily)
  loadProgress()   // 进度表按分片懒加载，老版本单表在这里自动拆片
  if (!has(KEY_CUSTOM)) write(KEY_CUSTOM, d.custom)
  if (!has(KEY_THEME)) write(KEY_THEME, d.theme)
  // 老用户补齐新增设置字段
  const s = getSettings()
  let changed = false
  if (s.feedbackEnabled == null) { s.feedbackEnabled = true; changed = true }
  if (s.feedbackSound == null) { s.feedbackSound = true; changed = true }
  if (s.guideSeen == null) { s.guideSeen = false; changed = true }
  // 第四十六轮：引导向导。老用户（已经练过任何东西）一律视为「引导过」——
  // 不能因为他们升级后第一次打开就弹三页向导挡住去路。
  if (s.onboarded == null) {
    const trained = !!(s.guideSeen || s.firstTipClosed ||
      Object.keys(loadProgress() || {}).length > 0 ||
      (getStats().totalLearned || 0) > 0)
    s.onboarded = trained
    changed = true
  }
  if (changed) write(KEY_SETTINGS, s)
}

function getSettings() { return read(KEY_SETTINGS, defaults().settings) }
function setLang(lang) { const s = getSettings(); s.lang = lang; write(KEY_SETTINGS, s) }
function getCurrentLang() { return getSettings().lang || 'en' }
function setDailyGoal(n) { const s = getSettings(); s.dailyGoal = n; write(KEY_SETTINGS, s) }
function setFeedbackEnabled(v) { const s = getSettings(); s.feedbackEnabled = !!v; write(KEY_SETTINGS, s) }
// S24-22：声音反馈单独一个开关（震动与声音是两种手感，有人要一个不要另一个）
function setFeedbackSound(v) { const s = getSettings(); s.feedbackSound = !!v; write(KEY_SETTINGS, s) }
function getFeedbackSound() { return getSettings().feedbackSound !== false }
function setGuideSeen(v) { const s = getSettings(); s.guideSeen = !!v; write(KEY_SETTINGS, s) }
// 第四十六轮：首次配置向导走完了（或用户主动跳过）
function getOnboarded() { return getSettings().onboarded === true }
function setOnboarded(v) { const s = getSettings(); s.onboarded = !!v; write(KEY_SETTINGS, s) }
// 首页新手提示条（第十三轮）：只在「刚开始用」的那几天出现，点一次永久关掉
function getFirstTipClosed() { return !!getSettings().firstTipClosed }
// 儿童模式「零上传」确认卡（第二十轮）：以前这条承诺散在三个地方（对练区脚注、
// AI 听音的弹窗、kid-mode 里关掉的入口），家长拼不起来。改成进页弹一次卡片，
// 点过就记住；换档案各自独立（存在本档案的 settings 里，不跨档案串）。
function getKidPrivacySeen() { return !!getSettings().kidPrivacySeen }
function setKidPrivacySeen(v) { const s = getSettings(); s.kidPrivacySeen = !!v; write(KEY_SETTINGS, s) }
function setFirstTipClosed(v) { const s = getSettings(); s.firstTipClosed = !!v; write(KEY_SETTINGS, s) }
// 练过的天数 = daily 里有记录的天数（不等于连续打卡，断签也算练过）
function getPracticeDayCount() { return Object.keys(getDaily()).length }
// 备份时间（第十六轮）：导出/存成文件成功时记一笔，统计页据此显示「上次备份 N 天前」。
// 小程序 storage 会被「清理缓存/换手机/卸载重装」清掉，可用户从来不知道上次备份是什么时候。
function getLastBackupAt() { return Number(getSettings().lastBackupAt) || 0 }
function setLastBackupAt(ts) {
  const s = getSettings()
  s.lastBackupAt = Number(ts) || Date.now()
  write(KEY_SETTINGS, s)
}
// 上次提醒备份的时间——30 天后再提一次，不是每次开 app 都弹
function getBackupTipAt() { return Number(getSettings().backupTipAt) || 0 }
function setBackupTipAt(ts) {
  const s = getSettings()
  s.backupTipAt = Number(ts) || Date.now()
  write(KEY_SETTINGS, s)
}
// 断签召回卡（S22-10）：记「上次是哪次断签」+「上次提示时间」。
// 同一断签只提示一次（comebackFor === lastActive 就不再弹），且 7 天内不重复骚扰。
function getComebackFor() { return getSettings().comebackFor || '' }
function getComebackTipAt() { return Number(getSettings().comebackTipAt) || 0 }
function setComebackSeen(last) {
  const s = getSettings()
  s.comebackFor = String(last || '')
  s.comebackTipAt = Date.now()
  write(KEY_SETTINGS, s)
}
// S22-13：每轮练习的「上次答对数」，供测验/听写结果页做纵向对比
// （「比上次多对 N 题」）。存在本档案 settings 里，跨档案不串。
function getRoundLast(kind) { return Number(getSettings()['roundLast_' + kind]) || 0 }
function setRoundLast(kind, n) {
  const s = getSettings()
  s['roundLast_' + kind] = Math.max(0, Number(n) || 0)
  write(KEY_SETTINGS, s)
}
// AI 听音评测需要把录音上传，必须用户亲口同意一次才记下来（问过一次就不再问）
function setAiEvalAgreed(v) { const s = getSettings(); s.aiEvalAgreed = !!v; write(KEY_SETTINGS, s) }
// 声纹授权：微信审核要求「独立的《声纹授权协议》+ 取得用户授权同意后才能采集」。
// 同意时间一起记下来（审核方可能要看「何时取得同意」），撤回时清空。
function getVoiceprintAgreed() { return !!getSettings().voiceprintAgreed }
function setVoiceprintAgreed(v) {
  const s = getSettings()
  s.voiceprintAgreed = !!v
  s.voiceprintAgreedAt = v ? todayKey() : ''
  write(KEY_SETTINGS, s)
}
function setLearnCat(cat) { const s = getSettings(); s.learnCat = cat || ''; write(KEY_SETTINGS, s) }
// S24-31：导入页的场景（如「旅行用语」）每次进页都被重置成「我的素材」，
// 连着录几批同一场景时每次都要重打一遍。记在设置里，按档案隔离。
function setImportScene(v) { const s = getSettings(); s.importScene = String(v || ''); write(KEY_SETTINGS, s) }
function getImportScene() { const s = getSettings(); return s.importScene || '' }

// 无障碍主题
function getTheme() { return read(KEY_THEME, defaults().theme) }
function setFontScale(scale) { const t = getTheme(); t.fontScale = scale; write(KEY_THEME, t) }
function setDarkMode(on) { const t = getTheme(); t.darkMode = !!on; write(KEY_THEME, t) }

// 自建跟读素材：{ id, text, cn, scene, lang, createdAt }
function getCustomItems(lang) {
  const all = read(KEY_CUSTOM, [])
  return lang ? all.filter(function (x) { return x.lang === lang }) : all
}
// 自建素材上限（第十四轮）：单条约 140 字节，300 条约 43KB。
// 之前完全没有上限——一次导入 3000 条就是单个 key 430KB，之后每次 getCustomItems() 要 6ms
// （正常 0.0x ms），而口语页每次进页都要 clone 一遍这个数组。
const CUSTOM_MAX = 300

// 内容指纹：语种 + 规整过的正文。
// **不能用 id 判重**——id 是当场用 Date.now()+随机数新生成的，原来的 `if (seen[id]) return`
// 永远为假，同一份内容导入两次就存两条（第十四轮实测：2 条重复，学习/口语里同一个词出现两遍）。
function customKey(x) {
  return String((x && x.lang) || 'en') + '|' + String((x && x.text) || '').trim().replace(/\s+/g, ' ')
}

// 返回 { added, skipped, capped }：新增几条、因为重复跳过几条、因为超上限没存几条。
// 调用方要把后两个数字如实告诉用户，否则「导入成功」和实际条数对不上。
function addCustomItems(items) {
  const all = read(KEY_CUSTOM, [])
  const seen = {}
  all.forEach(function (x) { seen[customKey(x)] = true })
  let added = 0
  let skipped = 0
  let capped = 0
  const list = items || []
  for (let i = 0; i < list.length; i++) {
    const it = list[i]
    if (!it || !String(it.text || '').trim()) continue
    const k = customKey(it)
    if (seen[k]) { skipped++; continue }
    if (all.length >= CUSTOM_MAX) { capped++; continue }
    seen[k] = true
    all.unshift({
      id: 'cu_' + Date.now() + '_' + (added + Math.floor(Math.random() * 1000)),
      text: String(it.text).trim(), cn: it.cn || '', scene: it.scene || '我的素材',
      lang: it.lang || 'en', createdAt: Date.now()
    })
    added++
  }
  if (added) write(KEY_CUSTOM, all)
  return { added: added, skipped: skipped, capped: capped }
}
function removeCustomItem(id) {
  write(KEY_CUSTOM, read(KEY_CUSTOM, []).filter(function (x) { return x.id !== id }))
}
// 清空某个语种的全部素材（第十六轮）。以前只能一条条删，上限 300 条，导错一批要点 300 次。
// 只清这个语种：素材列表本来就是按语种展示的，别把别的语种的也带走。
// 返回清掉的条数，0 表示本来就没有。
function clearCustomItems(lang) {
  const key = lang || 'en'
  const all = read(KEY_CUSTOM, [])
  const kept = all.filter(function (x) { return (x.lang || 'en') !== key })
  const removed = all.length - kept.length
  if (removed) write(KEY_CUSTOM, kept)
  return removed
}

function getProgress() { return clone(loadProgress()) }
// 只读引用：getProgress() 每次都要深拷贝 440 条进度（一张卡翻一次就拷一次，
// 学习页计时器里还会再来一遍）。判定「有没有练过 / 什么质量」这类只读场景用这个，
// 千万别拿返回值去改 —— 改了也不会落盘，缓存和磁盘会悄悄分叉。
function progressPeek() { return loadProgress() }
// 第三十三轮 S33-1：清空「这个档案学过的所有东西」——进度、统计、每日。
// 设置与主题不在这里：用户想重来的是学习内容，不是字号和深色。
// 分片必须真的删 key（writeProgressAll 会逐片 removeStorageSync），只清内存的话
// 下次启动 loadProgress 又把老分片读回来，表现为「清了个寂寞」。
function resetLearningData() {
  writeProgressAll({})
  const st = defaults().stats
  st.firstDay = todayKey()
  write(KEY_STATS, st)
  write(KEY_DAILY, {})
  // 「早就认识」那批词记在 settings.knownIds 里（不是进度表），
  // 不清的话清空之后它们照样被跳过，用户会以为「没清干净」。
  try {
    const s = getSettings()
    if (s && s.knownIds && s.knownIds.length) {
      s.knownIds = []
      write(KEY_SETTINGS, s)
    }
  } catch (e) { logger.warn('[storage] 清空 knownIds 失败', e && e.message) }
  return true
}

function getStats() { return read(KEY_STATS, defaults().stats) }
function getDaily() { return read(KEY_DAILY, {}) }

// 超过 DAILY_KEEP 天就删最老的。键是 'YYYY-MM-DD'，字典序就是时间序，不用转 Date。
// 平时只有一次 Object.keys 的开销；真超过 400 条才排序，所以热路径不受影响。
function trimDaily(daily) {
  const keys = Object.keys(daily)
  if (keys.length <= DAILY_KEEP) return daily
  keys.sort()
  const drop = keys.length - DAILY_KEEP
  for (let i = 0; i < drop; i++) delete daily[keys[i]]
  return daily
}

// 取待复习词：已学过且 dueAt <= 现在
// 第二十二轮 S22-6：以下三个只读热路径改用 progressPeek()，省掉 clone 全表。
// 它们只判断 p.dueAt / p.level / p 是否存在，绝不修改返回值，换成 peek 不改变语义。
// 写路径（review/quizAnswer/markKnown）仍走 getProgress() 的不可变副本。
// 第二十七轮：一次最多排多少张复习卡。
// 按「每天新学 20 个、答对率 85%」实测：第 30 天有 101 张到期，第 45 天 539 张。
// 539 张一次全塞进队列，用户看一眼数字就放弃了 —— 而放弃会让第二天积压更多。
const DUE_BATCH = 60

function getDueWords(lang) {
  const prog = progressPeek()
  const words = getWords(lang)
  const now = Date.now()
  const out = words.filter(w => {
    const p = prog[w.id]
    return p && p.dueAt <= now
  })
  // 第二十七轮：按到期时间升序。以前直接返回词库顺序（字母序），
  // 最该先复习的（逾期最久）反而可能排在最后，用户永远见不到。
  out.sort(function (a, b) { return (prog[a.id].dueAt || 0) - (prog[b.id].dueAt || 0) })
  return out
}

// 取新词：未学过的。传 category 时只取该分类（不传 = 全部）
// 不传分类时严格按词库数组顺序取，考试词会永远排在最前面；
// 想学「日常」「旅行」这类场景词，必须由页面传分类下来。
// 「新词按词频排序」的排序结果缓存。
// 以前每次进学习页/首页都对整张词库排一次序（480 条实测 0.61ms）。
// 词库数组是模块级单例（内置或在线替换后换新数组），所以用「同一个数组对象」
// 作为缓存键就够了：在线词库一旦替换整个数组，键就不相等，缓存自动失效。
let _rankCache = { src: null, order: null }
function rankedWords(words) {
  if (_rankCache.src === words && _rankCache.order) return _rankCache.order
  // 高频优先：词库数组是字母序，直接 slice 会让新用户第一天撞上 abandon / accommodate
  // 这种低频难词。按 ECDICT 词频排名升序（数字越小越常用），表里没有的（日语词、
  // 超低频词）rankOf 返回 Infinity，稳定排序后仍保持词库原顺序。
  const order = words.slice().sort((a, b) => wordRank.rankOf(a.id) - wordRank.rankOf(b.id))
  _rankCache = { src: words, order: order }
  return order
}

function getNewWords(lang, limit, category) {
  const prog = progressPeek()   // S22-6：只读 prog[id] 存在性
  const words = getWords(lang)
  const out = []
  const ordered = rankedWords(words)   // 已按词频排好，这里只是过滤，O(n) 不再排序
  for (let i = 0; i < ordered.length; i++) {
    const w = ordered[i]
    if (prog[w.id]) continue
    if (category && w.category !== category) continue
    out.push(w)
    if (limit && out.length >= limit) break
  }
  return out
}

// 「早就认识」：不是「这次记得」，而是「这词我压根不用学」。
// 学新词的时候给一个不评分的出口 —— 800 词里 book/keep/street 这类词，
// 用户必须点一次「记得」才能过卡，等于被迫做无意义的复习，这也是「学不下去」的主因之一。
// 做法：直接推到最远间隔，并记进 settings.knownIds 以便撤销。
// 这个入口只在新词模式出现，所以被标记的词一定还没被考过，撤销时删掉进度是安全的。
const KNOWN_AHEAD_DAYS = 180
const KNOWN_MAX = 3000

function knownIdsOf(settings) {
  const ids = (settings && settings.knownIds)
  return Array.isArray(ids) ? ids : []
}

function markKnown(wordId) {
  if (!wordId) return null
  const prog = loadProgress()
  const old = prog[wordId] || { level: 0, reps: 0, lapses: 0, ef: 2.5, dueAt: Date.now() }
  const p = Object.assign({}, old)
  p.level = 5
  p.known = true
  p.dueAt = Date.now() + KNOWN_AHEAD_DAYS * 24 * 3600 * 1000
  // 第二十八轮：标「早就认识」必须把累积的错次一起清掉。
  // 以前只改 level 与 dueAt，lapses 原样留着 —— 错词本按 lapses > 0 过滤，
  // 于是一个被标成「认识」的词还赖在错词本里；而 dueAt 又推到 180 天后，
  // 学习队列再也不给它机会，只能靠用户在错词本里反复撞见它。
  p.lapses = 0
  p.leech = false
  putItem(wordId, p)

  // 进度仍然只写改动所在的那一片（与 review 同一条热路径策略）
  const shard = shardIndexOf(wordId)
  writeDeferred(shardKeyAt(shard), shardSliceOf(shard))

  const s = getSettings()
  const ids = knownIdsOf(s)
  if (ids.indexOf(wordId) < 0) ids.push(wordId)
  while (ids.length > KNOWN_MAX) ids.shift()
  s.knownIds = ids
  write(KEY_SETTINGS, s)      // 设置类必须马上生效，否则退出页面再进来会看不到撤销入口
  return p
}

function getKnownIds() {
  return knownIdsOf(getSettings()).slice()
}

// 撤销「早就认识」：把标记过的词退回「没学过」，下次学新词会重新出现。
function restoreKnown() {
  const s = getSettings()
  const ids = knownIdsOf(s)
  if (!ids.length) return 0
  const prog = loadProgress()
  const touched = {}
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]
    if (prog[id]) {
      dropItem(id)
      touched[shardIndexOf(id)] = true
    }
  }
  // 只重写动过的分片；某一片被清空时要把 key 删掉，留个 "{}" 会白占空间
  Object.keys(touched).forEach(function (k) {
    const index = Number(k)
    const slice = shardSliceOf(index)
    const full = profile.nsKey(shardKeyAt(index))
    if (Object.keys(slice).length) {
      write(shardKeyAt(index), slice)
    } else {
      delete _cache[full]
      delete _dirty[full]
      try { wx.removeStorageSync(full) } catch (e) { logger.warn('[storage] 删除空分片失败', full, e) }
    }
  })
  s.knownIds = []
  write(KEY_SETTINGS, s)
  return ids.length
}

// S24-12：只改一个词的进度（今日页撤销「✓ 会了」用）。
// 以前撤销走 getProgress()（整表克隆）+ writeProgressAll()（8 片全写）= 8 次同步写、31.6KB，
// 而单卡评分只要 3 次写、4.3KB —— 撤销一个词比评一次分还贵 7.4 倍。
// value 传 null 表示「这个词不该有进度」（撤销误标 / 撤销「早就认识」）。
function setProgressItem(wordId, value) {
  if (!wordId) return false
  if (value == null) dropItem(wordId)
  else putItem(wordId, Object.assign({}, value))
  const shard = shardIndexOf(wordId)
  writeDeferred(shardKeyAt(shard), shardSliceOf(shard))
  return true
}

// 复习打分：quality 0=不记得 3=模糊 5=记得（兼容口语三档 0/1/2）
// 错词本毕业（第十二轮）：lapses 以前只增不减，答错一次就永远挂在错词本里，
// 答对 20 次也出不来，用久了错词本等于「所有曾经错过的词」。
// 这里答对一次减一，减到 0 就毕业。只在「真答对」的地方调（测验 / 听写 / 错词本复习），
// 学习页的自评「记得」不算——那是用户自己说的，信号弱，不该用来销账。
// 返回剩余 lapses（0 表示已毕业）。
function clearLapse(wordId) {
  const prog = loadProgress()
  const p = prog[wordId]
  if (!p || !(p.lapses > 0)) return 0
  const next = Object.assign({}, p, { lapses: p.lapses - 1 })
  // 第二十六轮 S26-2：销掉一格 lapses 后要重新判定还算不算顽固词
  next.leech = next.lapses >= fsrs.LEECH_LAPSES
  putItem(wordId, next)
  const shard = shardIndexOf(wordId)
  writeDeferred(shardKeyAt(shard), shardSliceOf(shard))
  return next.lapses
}

// 第三十一轮 S31-2：连续打卡的口径原先只写在 review() 里 —— 只有「复习单词」才算打卡。
// 孩子只练口语、或者新用户第一轮做测验/听写（未学过的词走 quizAnswer）时，
// 今日统计里明明有练习次数，连续天数却停在 0，徽章「坚持一周」和排行榜也永远是 0 天。
// 现在把这一句抽出来，review / quizAnswer / 句子复习三处共用。
function applyStreak(stats, tk) {
  if (!stats || stats.lastActive === tk) return false
  const y = new Date(tk + 'T00:00:00'); y.setDate(y.getDate() - 1)
  stats.streak = (stats.lastActive === todayKey(y)) ? (stats.streak || 0) + 1 : 1
  stats.lastActive = tk
  if (!stats.firstDay) stats.firstDay = tk
  return true
}

// 给别的模块用（句子复习、口语页）—— 它们不写这张统计表，但练习同样要算打卡。
function touchStreak() {
  const stats = getStats()
  const tk = todayKey()
  if (!applyStreak(stats, tk)) return false
  writeDeferred(KEY_STATS, stats)
  return true
}

// 第三十四轮：错词本的「出口」。
// 原来错词只有一个离开方式 —— 重练时答对一次销一格 lapses
// （`clearLapse` 里是 `lapses - 1`），错 3 次就要答对 3 次才出本。
// 对「其实是自己看错 / 这词我早就会 / 不想再练」的词，用户没有任何办法，
// 只能一遍遍重练 —— 错词本于是只涨不落。
function clearLapses(wordId) {
  const prog = loadProgress()
  const p = prog[wordId]
  if (!p || !(p.lapses > 0)) return 0
  const before = p.lapses
  const next = Object.assign({}, p, { lapses: 0, leech: false })
  putItem(wordId, next)
  const shard = shardIndexOf(wordId)
  writeDeferred(shardKeyAt(shard), shardSliceOf(shard))
  return before
}

// 撤销：把 lapses 放回原值（连同 leech 的判定一起复原）
function restoreLapses(wordId, lapses) {
  const n = Number(lapses) || 0
  if (!wordId || n <= 0) return false
  const prog = loadProgress()
  const p = prog[wordId]
  if (!p) return false
  const next = Object.assign({}, p, { lapses: n })
  next.leech = n >= fsrs.LEECH_LAPSES
  putItem(wordId, next)
  const shard = shardIndexOf(wordId)
  writeDeferred(shardKeyAt(shard), shardSliceOf(shard))
  return true
}

// 整本清零：返回快照 [{ id, lapses }]，撤销时原样放回。
// 只写「真的被改动的分片」，不是 8 片全写。
function clearAllLapses() {
  const prog = loadProgress()
  const snap = []
  const dirty = {}
  Object.keys(prog).forEach(function (id) {
    const p = prog[id]
    if (!p || !(p.lapses > 0)) return
    snap.push({ id: id, lapses: p.lapses })
    putItem(id, Object.assign({}, p, { lapses: 0, leech: false }))
    dirty[shardIndexOf(id)] = true
  })
  Object.keys(dirty).forEach(function (k) {
    const shard = Number(k)
    writeDeferred(shardKeyAt(shard), shardSliceOf(shard))
  })
  return snap
}

function review(wordId, quality, opts) {
  // S24-3 兜底：今日页的合成行（'s_xxx' / 'f_xxx' / 'w_xxx' / 's_more'）不是真词条。
  // 以前 knownItem 拿它直接 review → 进度表里凭空长出一条 level 5、dueAt +180 天的假词，
  // getMasteredCount 虚增、knownIds 被灌满、错词本永远清不掉。这里直接拦住。
  if (!wordId || /^(s_|f_|w_)|^s_more$/.test(wordId)) {
    logger.warn('[storage] review 收到合成 id，已拦下', wordId)
    return null
  }
  const prog = loadProgress()   // 直接用合并视图，避免 440 条整表克隆
  const stats = getStats()
  const daily = getDaily()
  const tk = todayKey()
  const old = prog[wordId] || { level: 0, reps: 0, lapses: 0, ef: 2.5, dueAt: Date.now() }
  const p = Object.assign({}, old)

  // 用 fsrs 计算动态间隔。
  // S24-5：单词以前不传 opts —— fsrs 为「同日只按 1.2 倍前移」写的保护和
  // 「自评只算八成」的折扣对单词永久失效（句子侧 utils/sentence-progress.js 一直在传）。
  // 同日判断连 review 的时间都没有，只能从 dueAt 反推：上一次到期就在今天 = 今天已经练过。
  const o = opts || {}
  // 单词侧没有存「上次复习时间」，用 dueAt - intervalDays 反推；
  // 新词（reps 0）一定不是同日，否则第一次评分就被 sameDay 拦成 level 0（S24-13 的测试抓到的）。
  const lastAt = (old.reps > 0 && old.intervalDays > 0) ? old.dueAt - old.intervalDays * fsrs.DAY : 0
  const sameDay = o.sameDay != null ? !!o.sameDay : (lastAt > 0 && todayKey(new Date(lastAt)) === tk)
  const sched = fsrs.schedule(old, quality, { weight: o.weight, sameDay: sameDay })
  p.level = sched.level
  p.ef = sched.ef
  p.reps = sched.reps
  p.lapses = sched.lapses
  // S24-2 第二道锁：真答对（满分档）一律不许留下新的 lapse，不依赖 fsrs 内部怎么写。
  // 以前 fsrs 把测验的「答对」判成「不记得」（quality 2 落进 return 0 那行），
  // 于是 review 白记一格 lapse，紧跟着 clearLapse 又销一格 —— 净效果 0，
  // 第十二轮承诺的「答对一次销一格、减到 0 毕业」在测验/听写路径其实从未发生。
  if (quality >= 4 && p.lapses > (old.lapses || 0)) p.lapses = old.lapses || 0
  // S24-5：间隔本身要落盘。以前算完就扔（只留 dueAt），
  // 于是「上次间隔几天」这个信息永久丢失，同日再练无法按前次外推。
  p.intervalDays = sched.intervalDays
  p.dueAt = fsrs.dueAt(sched.intervalDays)
  // 第二十六轮 S26-2：顽固词标记跟着 lapses 走，页面与待办直接读这一个字段
  p.leech = (p.lapses || 0) >= fsrs.LEECH_LAPSES
  putItem(wordId, p)

  // 累计统计
  stats.totalReviews += 1
  if (sched.quality >= 1) stats.totalCorrect += 1
  if (sched.quality >= 1 && old.reps === 0) stats.totalLearned += 1

  // 连续打卡（S31-2：口径收进 applyStreak，测验与句子也走它）
  applyStreak(stats, tk)

  // 当日统计
  const d = daily[tk] || { learned: 0, reviewed: 0, correct: 0, total: 0 }
  d.reviewed += 1
  d.total += 1
  if (sched.quality >= 1) d.correct += 1
  if (sched.quality >= 1 && old.reps === 0) d.learned += 1
  daily[tk] = d

  // 热路径：延迟落盘（见 writeDeferred 注释），读到的仍是内存里的最新值。
  // 进度只写改动所在的那一片：整表 31.4KB，单片约 4KB。
  const shard = shardIndexOf(wordId)
  writeDeferred(shardKeyAt(shard), shardSliceOf(shard))
  writeDeferred(KEY_STATS, stats)
  trimDaily(daily)
  writeDeferred(KEY_DAILY, daily)
  return p
}

// 测验记录一道题（不改 dueAt，独立统计正确率）
function quizAnswer(correct) {
  const stats = getStats()
  const daily = getDaily()
  const tk = todayKey()
  stats.totalReviews += 1
  if (correct) stats.totalCorrect += 1
  // S31-2：做一道题也是练习，同样点亮当天（以前只有复习单词才算）
  applyStreak(stats, tk)
  const d = daily[tk] || { learned: 0, reviewed: 0, correct: 0, total: 0 }
  d.total += 1
  if (correct) d.correct += 1
  daily[tk] = d
  writeDeferred(KEY_STATS, stats)
  trimDaily(daily)
  writeDeferred(KEY_DAILY, daily)
}

function getToday() {
  const d = getDaily()
  return d[todayKey()] || { learned: 0, reviewed: 0, correct: 0, total: 0 }
}

// 第二十六轮 S26-1：今日目标进度。目标以前只是首页的一个数字 ——
// 设 20 也照样一轮学 5 个新词、到期 300 条照样全排，目标根本不驱动行为。
// 这里把「新学 + 复习」合成一个「今天过了几个词」，页面和学习队列都读它。
// 今天的练习进度（第二十六轮引入，第二十八轮修正口径）
//
// 坑在这里：daily.reviewed 统计的是「每一次评分动作」，学一个新词也会 +1，
// 同时 learned 也 +1 —— 于是「新学 + 复习」会把新学的词数两遍。
// 实测学 3 个新词后 total 显示 6、进度条 30%，而实际只练了 3 个。
// d.total 才是「今天练了几张卡」（review 与 quizAnswer 各记一次），用它算进度。
function todayProgress() {
  const d = getToday()
  const goal = getSettings().dailyGoal || 20
  const learned = d.learned || 0
  // reviewed 减掉 learned 才是「真复习」的量（否则「复习 20」可能全是新学的）
  const reviewed = Math.max(0, (d.reviewed || 0) - learned)
  const total = d.total != null ? d.total : (learned + (d.reviewed || 0) - learned)
  return {
    learned: learned,
    reviewed: reviewed,
    total: total,
    goal: goal,
    percent: goal > 0 ? Math.min(100, Math.round(total / goal * 100)) : 100,
    left: Math.max(0, goal - total)
  }
}

// 一轮排几个新词：目标还剩多少就排多少（一次最多 20 个），至少 1 个 ——
// 学习页总得有内容，目标完成后点「学新词」也不该给一张白页。
function newWordTarget() {
  const left = todayProgress().left
  return Math.max(1, Math.min(20, left))
}

// 第二十六轮 S26-2：顽固词（累计答错 ≥ fsrs.LEECH_LAPSES 次）
function getLeechWords(lang) {
  const prog = progressPeek()
  return getWords(lang).filter(function (w) {
    const p = prog[w.id]
    return !!(p && p.leech)
  })
}

// ---------- 练习时长（儿童模式的休息提醒要用） ----------
// 每日数据里原来只有 learned/reviewed/correct/total，没有时长，所以做不了「练了多久」。
// 只累加秒数，不记任何内容；写入同样走延迟落盘，不新增同步写。
function addPracticeSeconds(sec) {
  const n = Math.max(0, Math.round(Number(sec) || 0))
  if (!n) return 0
  const daily = getDaily()
  const tk = todayKey()
  const d = daily[tk] || { learned: 0, reviewed: 0, correct: 0, total: 0 }
  d.practiceSec = (d.practiceSec || 0) + n
  daily[tk] = d
  trimDaily(daily)
  writeDeferred(KEY_DAILY, daily)
  return d.practiceSec
}

function getPracticeSeconds() {
  const d = getDaily()[todayKey()]
  return (d && d.practiceSec) || 0
}

// ---------- 儿童模式的边界 ----------
// 默认零上传：儿童模式不碰智聆评测、不做语音识别、不用 AI 听音/对练。
// 家长确实要用，得先做「监护人确认」再单独解锁（见 pages/stats 的设置行）。
function getGuardianAgreed() {
  return !!getSettings().guardianAgreed
}
function setGuardianAgreed(v) {
  const s = getSettings()
  s.guardianAgreed = !!v
  s.guardianAgreedAt = v ? todayKey() : ''
  if (!v) { s.kidAiUnlocked = false; s.kidAiUnlockedAt = '' }
  write(KEY_SETTINGS, s)
}
function getKidAiUnlocked() {
  const s = getSettings()
  return !!(s.kidAiUnlocked && s.guardianAgreed)
}
function setKidAiUnlocked(v) {
  const s = getSettings()
  if (v && !s.guardianAgreed) return false
  s.kidAiUnlocked = !!v
  s.kidAiUnlockedAt = v ? todayKey() : ''
  write(KEY_SETTINGS, s)
  return true
}
// 休息提醒今天是否已经弹过（'15' / '30' 两个节点各弹一次）
//
// ⚠️ 这里原来只存一个 "日期:节点" 字符串，于是「每天各弹一次」根本做不到：
// 弹完 30 分钟档会把 15 分钟档的记录覆盖掉，下一轮 restDue() 发现 15 还没弹过，
// 又弹一次；再下一轮又发现 30 没了……两个档位来回弹，能弹到用户关掉小程序。
// 现在存成 "日期:15,30"，旧数据（"日期:15"）也能照原样读。
function _restStepsOf(s) {
  const raw = s && s.kidRest
  const tk = todayKey()
  if (typeof raw !== 'string') return []
  if (raw === tk) return ['15', '30']          // 兼容「当天全部弹完」的极简写法
  if (raw.indexOf(tk + ':') !== 0) return []   // 不是今天的记录
  return raw.slice(tk.length + 1).split(',').filter(Boolean)
}
function kidRestSeen(step) {
  return _restStepsOf(getSettings()).indexOf(String(step)) >= 0
}
function markKidRestSeen(step) {
  const s = getSettings()
  const steps = _restStepsOf(s)
  if (steps.indexOf(String(step)) < 0) steps.push(String(step))
  steps.sort()
  s.kidRest = todayKey() + ':' + steps.join(',')
  writeDeferred(KEY_SETTINGS, s)
}

// 掌握度：level>=4 视为掌握
function getMasteredCount(lang) {
  const prog = progressPeek()   // S22-6：只读 p.level
  return getWords(lang).filter(w => prog[w.id] && prog[w.id].level >= 4).length
}

// 页面/App 只需要调这一个：把两个模块攒的脏数据一起落盘
function flushAll() {
  flush()
  try { require('./speaking').flush() } catch (e) { logger.warn('[storage] 口语数据落盘失败', e) }
  // 句子进度是独立模块（utils/sentence-progress.js），一并落盘
  try { require('./sentence-progress').flush() } catch (e) { logger.warn('[storage] 句子进度落盘失败', e) }
}

// 备份格式版本。改了导出字段就要 +1，导入端按版本判断能认出哪些字段。
//   1 = 只有进度/统计/设置
//   2 = 加口语数据（speak）
//   3 = 加自建素材、主题（custom / theme）
//   4 = 加句子复习表（sentences）与提醒偏好（reminder）
//       —— 第十一轮补：v3 之前单档案备份是残缺的，句子进度只进「全家备份」。
const BACKUP_VERSION = 4

// 导出全部学习数据：返回可序列化的普通对象
function exportData() {
  flush()
  let speak = null
  try { speak = require('./speaking').exportData() } catch (e) { logger.warn('[storage] 导出时读口语数据失败', e) }
  let sentences = null
  try { sentences = require('./sentence-progress').all() } catch (e) { logger.warn('[storage] 导出时读句子进度失败', e) }
  let reminder = null
  let badges = null
  try { badges = require('./badges').exportData() } catch (e) { badges = null }
  try {
    const raw = wx.getStorageSync('lp_reminder_v1')
    // 存的是 JSON 字符串，备份里放对象更好读；导入时再序列化回去
    reminder = typeof raw === 'string' ? JSON.parse(raw) : (raw || null)
  } catch (e) { reminder = null }
  return {
    format: 'yuban-lang-backup',
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    progress: getProgress(),
    stats: getStats(),
    settings: getSettings(),
    daily: getDaily(),
    custom: getCustomItems(),
    theme: getTheme(),
    speak: speak,
    sentences: sentences,
    reminder: reminder,
    // S32-2：v4 的可选字段（老版本读到会忽略，不拦；这里也不升 version，
    // 免得新版导出的备份被旧版直接拒掉「请先更新」）。
    badges: badges
  }
}

// 迁移：把 v1（无 ef 字段）的 progress 补齐 ef 默认值
function migrateProgress(prog) {
  if (!prog || typeof prog !== 'object' || Array.isArray(prog)) return {}
  dropSyntheticIds(prog)   // S24-3：导入的备份里也可能带着历史脏键
  Object.keys(prog).forEach(id => {
    // S32-1：单个条目也验一遍。备份被手工改过时这里是 `null` 或一个数字，
    // 直接读 .ef 会抛 TypeError，整次导入半路中断（前面的已经写进去了）。
    if (!prog[id] || typeof prog[id] !== 'object' || Array.isArray(prog[id])) { delete prog[id]; return }
    if (prog[id].ef == null) prog[id].ef = 2.5
    if (prog[id].level > 8) prog[id].level = 8
    // S24-5：老数据只存了 dueAt，没存 intervalDays。fsrs 的同日保护要读它
    // （fsrs.js:51 `old.intervalDays || 1`），缺了就退化成「同日再练只挪 1 天」。
    // 按 dueAt 反推一个近似值：够同日判断用，不影响首次正常评分（正常评分会重算覆盖）。
    if (prog[id].intervalDays == null) {
      const rest = (prog[id].dueAt || 0) - Date.now()
      prog[id].intervalDays = rest > 0 ? Math.max(1, Math.round(rest / fsrs.DAY)) : 1
    }
  })
  return prog
}

// 导入学习数据：校验格式 + 版本迁移后覆盖本地存储，返回 {ok, reason}
function importData(data) {
  if (!data || typeof data !== 'object') return { ok: false, reason: '数据格式不正确' }
  if (data.format !== 'yuban-lang-backup') return { ok: false, reason: '不是语伴的备份数据' }
  const isPlain = function (v) { return !!v && typeof v === 'object' && !Array.isArray(v) }
  if (!data.progress || !data.stats || !data.settings || !data.daily) {
    return { ok: false, reason: '备份内容不完整' }
  }
  // S32-1：只判「有没有」不判「是不是对象」，一份被改坏的备份（progress 写成数组）
  // 会一路写下去 —— 实测 30 条真进度被 3 条 {"0":1,"1":2,"2":3} 覆盖，且返回 ok。
  // 导入是「一锤子覆盖」，宁可拒掉，也不能把用户仅有的数据换成一堆垃圾。
  if (!isPlain(data.progress) || !isPlain(data.stats) || !isPlain(data.settings) || !isPlain(data.daily)) {
    return { ok: false, reason: '备份内容损坏，无法导入' }
  }
  if (data.custom != null && !Array.isArray(data.custom)) {
    return { ok: false, reason: '备份内容损坏，无法导入' }
  }
  if (data.theme != null && !isPlain(data.theme)) {
    return { ok: false, reason: '备份内容损坏，无法导入' }
  }
  // 新版本导出的备份里可能有旧版认不出的字段，硬吃会写出半坏的数据。
  // 宁可让用户先更新小程序，也不要把好数据写坏。
  const ver = Number(data.version) || 1
  if (ver > BACKUP_VERSION) {
    return { ok: false, reason: '备份来自更新版本的小程序，请先更新后再导入' }
  }
  writeProgressAll(migrateProgress(data.progress))
  write(KEY_STATS, data.stats)
  write(KEY_SETTINGS, data.settings)
  write(KEY_DAILY, data.daily)
  // v3：恢复自建素材与主题
  if (data.custom) write(KEY_CUSTOM, data.custom)
  if (data.theme) write(KEY_THEME, data.theme)
  // v2：恢复口语数据
  if (data.speak && ver >= 2) {
    try { require('./speaking').importData(data.speak) } catch (e) { logger.warn('[storage] 导入口语数据失败', e) }
  }
  // v4：恢复句子复习表与提醒偏好（旧备份没有这两个字段，跳过即可）
  if (data.sentences && ver >= 4) {
    try { require('./sentence-progress').replaceAll(data.sentences) } catch (e) { logger.warn('[storage] 导入句子进度失败', e) }
  }
  if (data.reminder && ver >= 4) {
    try { wx.setStorageSync('lp_reminder_v1', data.reminder) } catch (e) { logger.warn('[storage] 导入提醒偏好失败', e) }
  }
  // S32-2：徽章「看过的」与「解锁故事」也要跟着走，否则换手机后全丢
  if (data.badges) {
    try { require('./badges').importData(data.badges) } catch (e) { logger.warn('[storage] 导入徽章数据失败', e) }
  }
  // S22-8：导入会大幅改变掌握数/口语数，徽章快照缓存必须作废，否则解锁提示对不上
  try { require('./badges').invalidate() } catch (e) {
    // 徽章模块不可用（极少见）时不该让导入整体失败
  }
  return { ok: true, version: ver }
}

module.exports = {
  DUE_BATCH: DUE_BATCH, init, todayKey, getSettings, setLang, getCurrentLang,
  setDailyGoal, resetLearningData, setFeedbackEnabled, setFeedbackSound, setGuideSeen, getOnboarded, setOnboarded, setLearnCat,
  setImportScene, getImportScene, setAiEvalAgreed, getVoiceprintAgreed, setVoiceprintAgreed, getTheme,
  setFontScale, setDarkMode, addPracticeSeconds, getPracticeSeconds, setGuardianAgreed, getKidAiUnlocked,
  setKidAiUnlocked, kidRestSeen, markKidRestSeen, getFirstTipClosed, setFirstTipClosed, getKidPrivacySeen,
  setKidPrivacySeen, getPracticeDayCount, getLastBackupAt, setLastBackupAt, getBackupTipAt, setBackupTipAt,
  getComebackFor, getComebackTipAt, setComebackSeen, getRoundLast, setRoundLast, getCustomItems,
  addCustomItems, removeCustomItem, clearCustomItems, CUSTOM_MAX, getProgress, getStats,
  getDaily, getDueWords, getNewWords, getToday, review, quizAnswer,
  getMasteredCount, clearLapse, clearLapses, restoreLapses, clearAllLapses, setProgressItem, shardRebuildCount, markKnown, getKnownIds,
  restoreKnown, exportData, importData, migrateProgress, invalidate, flush,
  todayProgress, newWordTarget, getLeechWords, LEECH_LAPSES: fsrs.LEECH_LAPSES, peek, progressPeek,
  retryPending, enqueueHint: _enqueueHint, FLUSH_DELAY, flushAll, PROGRESS_SHARDS, writeProgressAll,
  touchStreak: touchStreak,
}
