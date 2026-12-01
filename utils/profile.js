// 多档案：一家人共用一台设备时，各人有各人独立的进度/统计/录音。
// 做法：所有业务数据的 Storage key 加 "@档案id" 命名空间；老数据自动迁移到默认档案。
//
// 性能：current()/list() 每次被调用原本都要同步读 Storage + JSON.parse，
// 而 nsKey()（所有业务读写的必经之路）又依赖 current()。这里做进程内缓存，
// 所有变更入口显式失效；外部直接写 KEY_LIST/KEY_CURRENT 的地方（全家包导入）
// 必须调用 invalidate()。缓存只省同步读，不缓存业务数据本身。
const logger = require('./logger')

const KEY_LIST = 'lp_profiles_v1'
const KEY_CURRENT = 'lp_profile_current_v1'
const DEFAULT_ID = 'p_default'

// darkMode 传 null = 不动用户的深色设置（儿童模式以前写死 false，晚上切过去屏幕会突然变白）
// kid: true 是给 theme.js 看的：它会加上 .theme-kid 类，整页放大（见 app.wxss）
const MODES = {
  normal: { name: '标准', fontScale: 1, darkMode: false },
  kid:    { name: '儿童', fontScale: 1, darkMode: null, kid: true },
  elder:  { name: '长辈', fontScale: 1.35, darkMode: false }
}

let _listCache = null
let _currentCache = null

function rawRead(key, fallback) {
  try { const v = wx.getStorageSync(key); return v ? JSON.parse(v) : fallback } catch (e) { return fallback }
}
function rawWrite(key, value) {
  try { wx.setStorageSync(key, JSON.stringify(value)) } catch (e) { logger.warn('[profile] 写档案失败', key, e) }
}

// 档案列表：首次自动建默认档案（命中缓存时零 Storage 读）
function list() {
  if (_listCache) return _listCache
  let arr = rawRead(KEY_LIST, null)
  if (!Array.isArray(arr) || arr.length === 0) {
    arr = [{ id: DEFAULT_ID, name: '我', avatar: '😀', mode: 'normal', createdAt: Date.now() }]
    rawWrite(KEY_LIST, arr)
  }
  _listCache = arr
  return arr
}

function current() {
  if (_currentCache && list().some(function (p) { return p.id === _currentCache })) return _currentCache
  let id = ''
  try { id = wx.getStorageSync(KEY_CURRENT) } catch (e) {
    // 读不到就当作没设过，下面会落回默认档案
  }
  if (!id || !list().some(function (p) { return p.id === id })) {
    id = DEFAULT_ID
    try { wx.setStorageSync(KEY_CURRENT, id) } catch (e) { logger.warn('[profile] 写当前档案失败', e) }
  }
  _currentCache = id
  return id
}

function get(id) {
  return list().find(function (p) { return p.id === (id || current()) }) || null
}
function currentProfile() { return get(current()) }

function switchTo(id) {
  if (!get(id)) return false
  if (id === current()) return true
  // 切档案前必须先把当前档案的延迟写入落盘、并清空所有进程内业务缓存。
  // 否则新档案会命中旧档案的 _progress/_cache/_cache（storage.js 的模块级单实例），
  // 读到别人的进度不说，一次 review() 还会把旧整表切片写进新档案的分片命名空间。
  // 顺序要命：invalidate() 里的 flush() 用 profile.nsKey() 取命名空间，
  // 所以必须在改 _currentCache 之前调；改完再 flush 就会把旧数据写错地方。
  try { require('./storage').invalidate() } catch (e) { logger.warn('[profile] 切档案落盘失败', e) }
  try { require('./speaking').invalidate() } catch (e) {
    // storage 缓存作废是尽力而为：循环依赖早期抢不到模块也不该拦住换档案
  }
  try { require('./practice-timer').reset() } catch (e) {
    // 同上（练时长计时器）
  }
  try { require('./badges').invalidate() } catch (e) {
    // 同上（徽章快照）
  }   // S22-8：徽章快照/seen 也按档案缓存
  try { wx.setStorageSync(KEY_CURRENT, id) } catch (e) { logger.warn('[profile] 写当前档案失败', e) }
  _currentCache = id
  applyMode(id)
  return true
}

function add(name, mode) {
  const arr = list().slice()
  const id = 'p_' + Date.now() + '_' + Math.floor(Math.random() * 1000)
  arr.push({
    id: id,
    name: (name || ('成员' + (arr.length + 1))).slice(0, 12),
    avatar: ['😀', '🐱', '🦊', '🐼', '🐯', '🌸'][arr.length % 6],
    mode: MODES[mode] ? mode : 'normal',
    createdAt: Date.now()
  })
  rawWrite(KEY_LIST, arr)
  _listCache = arr
  return id
}

function rename(id, name) {
  const arr = list().slice()
  const p = arr.find(function (x) { return x.id === id })
  if (!p || !name) return false
  p.name = String(name).slice(0, 12)
  rawWrite(KEY_LIST, arr)
  _listCache = arr
  return true
}

function setMode(id, mode) {
  const arr = list().slice()
  const p = arr.find(function (x) { return x.id === id })
  if (!p || !MODES[mode]) return false
  p.mode = mode
  rawWrite(KEY_LIST, arr)
  _listCache = arr
  if (id === current()) applyMode(id)
  return true
}

// 切换"标准/儿童/长辈"时给该档案预设字号与深色
function applyMode(id) {
  const p = get(id)
  if (!p) return
  const m = MODES[p.mode] || MODES.normal
  try {
    const theme = require('./storage')
    theme.setFontScale(m.fontScale)
    if (typeof m.darkMode === 'boolean') theme.setDarkMode(m.darkMode)
  } catch (e) { logger.warn('[profile] 应用档案模式失败', id, e) }
}

// 删除档案：清理其命名空间下的数据与录音文件；默认档案/最后一个不可删
function remove(id) {
  const arr = list().slice()
  if (id === DEFAULT_ID || arr.length <= 1) return { ok: false, reason: '默认档案不能删除' }
  const p = arr.find(function (x) { return x.id === id })
  if (!p) return { ok: false, reason: '档案不存在' }
  // S24-4：这两句必须排在删 key 之前。
  // 各业务模块的脏数据是按「写入时算好的完整 key」缓存的，invalidate 会先 flush 落盘。
  // 原来顺序是 删 key → 改档案列表 → 最后才 invalidate，于是 flush 把刚删掉的档案又写回来：
  // 实测删一个档案后 _store 里还剩 3 个 `@p_xxx` 的 key，而它已经不在 KEY_LIST 里，
  // 之后任何清理路径都不会再遍历到它 = 永久占 10MB 配额的孤儿数据。
  try { require('./storage').invalidate() } catch (e) {
    // S24-4 的两道保险：抢不到模块时至少别把「删档案」整个搞挂
  }
  try { require('./speaking').invalidate() } catch (e) {
    // 同上
  }
  // 进度表按分片存放（见 utils/progress-keys.js），删档案时要连分片一起清，
  // 否则每次删档案都会留下 8 个分片占着 10MB 配额不放。
  const baseKeys = ['lp_progress_v1'].concat(require('./progress-keys').shardKeys()).concat([
    'lp_stats_v1', 'lp_settings_v1', 'lp_daily_v1',
    'lp_custom_items_v1', 'lp_theme_v1', 'lp_speak_records_v1', 'lp_speak_focus_v1',
    'lp_speak_daily_v1', 'lp_recordings_v1', 'lp_sent_progress_v1',
    // 第二十九轮 S29-8：徽章三张表也按档案存（seen/near/story），删档案时一并清掉，
    // 否则每个删掉的家人档案都会留 3 个孤儿键占着 10MB 配额。
    'lp_badges_seen_v1', 'lp_badges_near_v1', 'lp_badges_story_v1'])
  baseKeys.forEach(function (k) {
    try { wx.removeStorageSync(nsKey(k, id)) } catch (e) { logger.warn('[profile] 清理档案数据失败', k, e) }
  })
  // 录音物理文件
  try {
    const recs = rawRead(nsKey('lp_recordings_v1', id), [])
    recs.forEach(function (r) { if (r.filePath) wx.removeSavedFile({ filePath: r.filePath, fail() {} }) })
  } catch (e) {
    // 删录音物理文件失败（已被系统回收 / 权限变化）：元数据已经删了，不必让整个删除失败
  }
  rawWrite(KEY_LIST, arr.filter(function (x) { return x.id !== id }))
  _listCache = arr.filter(function (x) { return x.id !== id })
  if (current() === id) {
    try { wx.setStorageSync(KEY_CURRENT, DEFAULT_ID) } catch (e) { logger.warn('[profile] 重置当前档案失败', e) }
    _currentCache = DEFAULT_ID
    applyMode(DEFAULT_ID)
  }
  // 作废被删档案的业务数据值缓存（此时脏数据已经在上面 flush 过了）
  try { require('./storage').invalidate() } catch (e) {
    // 同上（删的是当前档案时也一样）
  }
  try { require('./speaking').invalidate() } catch (e) {
    // 同上
  }
  return { ok: true }
}

// 命名空间 key：业务模块统一通过它读写，做到档案间数据隔离
function nsKey(baseKey, profileId) {
  return baseKey + '@' + (profileId || current())
}

// 老数据迁移：把无命名空间的旧 key 搬到默认档案（只搬一次，之后删除旧 key）
// 迁移完打一个标记：否则 storage.init() 每次被调用都要扫 10 个老 key，
// 而首页每次 onShow 都会调 init()，等于每次回首页 10 次白读。
const KEY_MIGRATED = 'lp_migrated_v1'
function migrateLegacy(baseKeys) {
  try { if (wx.getStorageSync(KEY_MIGRATED)) return false } catch (e) {
    // 读不到迁移标记就当作没迁过：迁移本身幂等，重跑一次没有副作用
  }
  const keys = baseKeys || ['lp_progress_v1', 'lp_stats_v1', 'lp_settings_v1', 'lp_daily_v1',
    'lp_custom_items_v1', 'lp_theme_v1', 'lp_speak_records_v1', 'lp_speak_focus_v1',
    'lp_speak_daily_v1', 'lp_recordings_v1']
  keys.forEach(function (k) {
    try {
      const old = wx.getStorageSync(k)
      if (!old) return
      const target = nsKey(k, DEFAULT_ID)
      if (!wx.getStorageSync(target)) wx.setStorageSync(target, old)
      wx.removeStorageSync(k)
    } catch (e) { logger.warn('[profile] 迁移老数据失败', k, e) }
  })
  try { wx.setStorageSync(KEY_MIGRATED, '1') } catch (e) { logger.warn('[profile] 写迁移标记失败', e) }
  return true
}

function modes() { return MODES }

// 当前档案是不是儿童模式（页面用它决定隐藏 AI 入口、过滤分类）
function isKid(id) {
  const p = get(id || current())
  return !!(p && p.mode === 'kid')
}

// 外部（全家包导入等）直接改了 KEY_LIST / KEY_CURRENT 后必须调用，避免缓存陈旧
function invalidate() { _listCache = null; _currentCache = null }

// S24-4 兜底：这个带命名空间的 key 还属于某个活档案吗？
// 档案被删掉之后，任何模块内存里没落盘的脏值都可能把它写回来（storage.flush / speaking.flush /
// retryPending 都是按「写入时算好的完整 key」落盘的）。KEY_LIST 是唯一权威：
// 不在里面的档案后缀就是孤儿数据，落盘只会永久占配额，用户看不见也清不掉。
function isLiveKey(key) {
  const k = String(key || '')
  const at = k.lastIndexOf('@')
  if (at < 0) return true                       // 没命名空间（迁移前的老 key），不归这里管
  const pid = k.slice(at + 1)
  if (!pid) return true
  if (pid === DEFAULT_ID) return true
  const arr = list()
  for (let i = 0; i < arr.length; i++) if (arr[i].id === pid) return true
  return false
}

module.exports = {
  list, current, get, currentProfile, switchTo, add, rename, setMode, remove, isKid,
  nsKey, migrateLegacy, modes, DEFAULT_ID, invalidate, isLiveKey
}
