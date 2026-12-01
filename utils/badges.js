// 徽章解锁提示（第十二轮）
//
// 问题：utils/achievements.js 的 compute() 以前全项目只有 pages/stats 一处调用。
// 用户连续打卡 7 天、掌握 50 个词，徽章确实解锁了，但**当时什么都看不到**，
// 只能自己想起来去统计页翻——徽章做了，却没有「解锁瞬间」。
//
// 这里负责三件事：
//   1. 把各模块的原始数据拼成 achievements.compute() 要的形状；
//   2. 和上次记下的已解锁集合比对，找出新解锁的；
//   3. 弹一条 toast，并把新的集合写回。
//
// 为什么不放在 utils/storage.js 的 review() 里：badges 依赖 storage，
// storage 再反过来 require badges 就成了循环依赖。所以由页面在动作成功之后调一次。
//
// 为什么不放在 app.onShow：那要等下次切回前台才提示，等于延迟一整天。
const storage = require('./storage')
const speaking = require('./speaking')
const recordings = require('./recordings')
const achievements = require('./achievements')
const sentences = require('./sentences')
const { getWords } = require('./words')

const profile = require('./profile')

const KEY = 'lp_badges_seen_v1'

// 「哪些徽章已经提示过」必须按档案隔离（第十四轮）：以前直接用 KEY 读写，
// 家人共用一台手机时，第一个人解锁过的徽章，第二个人达成时系统以为他早知道了，不弹提示。
// 同项目 utils/speaking.js 一直是正确写法（profile.nsKey(key)）。
function seenKey() {
  try { return profile.nsKey(KEY) } catch (e) { return KEY }
}

// seen 列表也内存化（S22-8）：原来每次 check() 都同步 getStorageSync 一次。
// 只在首次读取或切档案后读盘；有新解锁才写回。
function readSeen() {
  const k = seenKey()
  if (_seenKey === k && _seenCache !== null) return _seenCache
  try {
    const v = wx.getStorageSync(k)
    let arr = null
    if (Array.isArray(v)) arr = v
    else if (typeof v === 'string' && v) {
      const parsed = JSON.parse(v)
      if (Array.isArray(parsed)) arr = parsed
    }
    _seenKey = k
    _seenCache = arr
    return arr
  } catch (e) {
    // 读不出来就当没看过，下面会重建（最多重复弹一次徽章提示）
    _seenCache = null
  }
  _seenKey = k
  _seenCache = null
  return null   // null = 从来没记过（首次运行）
}

// 清掉「看过哪些徽章」的记录，回到「首次运行」状态（导入一份没有徽章历史的备份时用）
function clearSeen() {
  try { wx.removeStorageSync(seenKey()) } catch (e) { /* 删不掉就下次再删 */ }
  _seenCache = null
  _seenKey = ''
}

function writeSeen(ids) {
  _seenKey = seenKey()
  _seenCache = ids
  try { wx.setStorageSync(_seenKey, ids) } catch (e) {
    require('./logger').warn('[badges] 已见徽章写不进去', e && e.message)
  }
}

// 第三十三轮 S33-1：清掉这个档案的徽章痕迹（已见 / 差一点 / 解锁故事），
// 回到「一枚都还没见过」。清空学习数据时调用，否则清完进度还会看到一堆已解锁的徽章。
function reset() {
  try { wx.removeStorageSync(seenKey()) } catch (e) { /* 删不掉就下次再删 */ }
  try { wx.removeStorageSync(nearKey()) } catch (e) { /* 同上 */ }
  try { wx.removeStorageSync(storyKey()) } catch (e) { /* 同上 */ }
  _seenCache = null
  _seenKey = ''
  _snapCache = null
  _snapKey = ''
}

// 档案切换 / 数据导入后作废内存缓存（snapshot 与 seen 都跟档案走）
function invalidate() {
  _snapCache = null
  _snapKey = ''
  _seenCache = null
  _seenKey = ''
}

// 第二十二轮 S22-8：snapshot() 里有 getMasteredCount（全表深拷贝）+ getSummary +
// recordings.list，而翻 20 张卡每个评分路径都会调 check() 一次。四个徽章数值
// 在两次评分之间几乎不变，没必要每次重算。按 achievements.compute 实际读的
// 6 个字段拼缓存键：键没变直接复用上次快照和解锁判定结果。
let _snapCache = null
let _snapKey = ''
let _seenCache = null
let _seenKey = ''

function snapKeyOf(s) {
  return [s.speakTimes, s.fluent, s.streak, s.mastered, s.dialogues, s.recordings].join('|')
}
function rawSnapshot() {
  const stats = storage.getStats()
  const lang = storage.getCurrentLang()
  // 和 pages/stats/stats.js 的组法完全一致（那里是 getWords(lang) + sentences.getAllItems(lang)）。
  // 必须一致：fluent / dialogues 依赖 allItems 的范围，两边算得不一样就会出现
  // 「统计页显示已解锁、这里却不提示」。
  const allSpeakingItems = getWords(lang).concat(sentences.getAllItems(lang))
  const speak = speaking.getSummary(lang, allSpeakingItems)
  return {
    speakTimes: speak.speakTimes,
    fluent: speak.fluent,
    streak: stats.streak || 0,
    mastered: storage.getMasteredCount(lang),
    dialogues: speak.dialogues,
    recordings: recordings.list().length
  }
}
function snapshot() {
  const s = rawSnapshot()
  const k = snapKeyOf(s)
  if (_snapKey === k && _snapCache) return _snapCache
  _snapKey = k
  _snapCache = s
  return s
}

// 检查并提示。返回新解锁的徽章数组（给测试用）。
// quiet=true 只记录不弹（首次运行时用，避免把历史上已解锁的一口气弹出来）。
function check(quiet) {
  let badges
  try { badges = achievements.compute(snapshot()) } catch (e) { return [] }
  const unlocked = badges.filter(function (b) { return b.unlocked }).map(function (b) { return b.id })
  const seen = readSeen()
  // 首次运行：把当前已解锁的全记下来，不弹。否则老用户一更新就被十几条 toast 淹没。
  if (seen === null) { writeSeen(unlocked); return [] }
  const fresh = badges.filter(function (b) {
    return b.unlocked && seen.indexOf(b.id) < 0
  })
  // S24-16：没有新解锁时，看看有没有「差一点就拿到」的（还差 ≤3）。
  // 以前练到第 49 次口语毫无临门一脚信号，练到第 50 次才突然弹一条。
  if (!fresh.length) {
    const near = nearMiss(badges, seen)
    fresh.near = near
    if (near.length && !quiet) toastNear(near)
    return fresh
  }
  writeSeen(seen.concat(fresh.map(function (b) { return b.id })))
  // 解锁快照（第二十轮 F3）：toast 只活 2.2 秒，用户事后完全不知道这枚徽章是怎么来的。
  // 记下「什么时候、当时的数字是多少」，统计页可以点开看回放。
  try { writeStories(fresh) } catch (e) {
    // 解锁快照只是「回放」用的附加信息，写不进去不影响徽章本身
    require('./logger').warn('[badges] 解锁快照写不进去', e && e.message)
  }
  if (!quiet) {
    const title = fresh.length === 1
      ? '🏅 解锁徽章：' + fresh[0].name
      : '🏅 解锁 ' + fresh.length + ' 枚新徽章'
    try { wx.showToast({ title: title, icon: 'none', duration: 2200 }) } catch (e) {
      // toast 弹不出来不影响徽章解锁，静默跳过（页面自己还有徽章列表）
    }
  }
  fresh.near = nearMiss(badges, seen)
  return fresh
}

// ---- S24-16 「差一点就拿到」----
// 同一枚徽章每天最多提示一次：练 10 句口语会调 10 次 check()，
// 不去重就会连弹 10 条「再 1 次解锁」，比不提示更烦。
const NEAR_KEY = 'lp_badges_near_v1'
const NEAR_GAP = 3

function nearKey() {
  try { return profile.nsKey(NEAR_KEY) } catch (e) { return NEAR_KEY }
}
function todayText() {
  const d = new Date()
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0')
}
function readNearSeen() {
  try {
    const v = wx.getStorageSync(nearKey())
    return v && typeof v === 'object' ? v : {}
  } catch (e) { return {} }
}
function nearMiss(badges, seen) {
  const done = readNearSeen()
  const tk = todayText()
  const out = []
  ;(badges || []).forEach(function (b) {
    if (b.unlocked) return
    if (typeof b.remaining !== 'number' || b.remaining > NEAR_GAP) return
    if ((seen || []).indexOf(b.id) >= 0) return
    if (done[b.id] === tk) return        // 今天已经提示过这枚
    out.push(b)
  })
  return out
}
function toastNear(near) {
  const b = near[0]
  const done = readNearSeen()
  const tk = todayText()
  near.forEach(function (x) { done[x.id] = tk })
  try { wx.setStorageSync(nearKey(), done) } catch (e) {
    require('./logger').warn('[badges] 临门一脚记录写不进去', e && e.message)
  }
  let isKid = false
  try { isKid = !!require('./kid-mode').isKidOf({ data: {} }) } catch (e) { isKid = false }
  const title = isKid
    ? '还差 ' + b.remaining + ' 次就有新徽章啦！'
    : '🎯 再 ' + b.remaining + ' 次解锁「' + b.name + '」'
  try { wx.showToast({ title: title, icon: 'none', duration: 2000 }) } catch (e) {
    require('./logger').warn('[badges] 临门一脚提示弹不出来', e && e.message)
  }
}

// 解锁故事：{ [id]: { at, name, when } }，上限 40 条（超出丢最老的）
// 第二十九轮 S29-8：这一份原来叫 'lp_badges_seen_v1'，和上面「看过哪些徽章」的 KEY 同名，
// 而且读写都没走 profile.nsKey —— 家人共用一台手机时，孩子会在统计页看到家长解锁的徽章故事。
// 键名改成独立的，并按档案命名空间读写；老版本留下的裸键读一次做迁移。
const STORY_KEY = 'lp_badges_story_v1'
const STORY_KEY_LEGACY = 'lp_badges_seen_v1'
const STORY_MAX = 40

function storyKey() {
  try { return profile.nsKey(STORY_KEY) } catch (e) { return STORY_KEY }
}

function readStories() {
  try {
    const v = wx.getStorageSync(storyKey())
    if (v && typeof v === 'object' && !Array.isArray(v)) return v
  } catch (e) { /* 落到下面的老键迁移 */ }
  // 老键（裸 key，不分档案）：只在「它确实是故事表」时迁移一条进来，
  // 免得把老版本「看过哪些徽章」的数组当成故事表搬错地方。
  try {
    const old = wx.getStorageSync(STORY_KEY_LEGACY)
    if (old && typeof old === 'object' && !Array.isArray(old)) {
      const ids = Object.keys(old)
      const looksLikeStories = ids.length > 0 && old[ids[0]] && typeof old[ids[0]] === 'object' && old[ids[0]].at
      if (looksLikeStories) return old
    }
  } catch (e) { /* 迁移失败就当没有 */ }
  return {}
}

function writeStories(fresh) {
  const all = readStories()
  const now = Date.now()
  fresh.forEach(function (b) {
    all[b.id] = { at: now, name: b.name || b.id, desc: b.desc || '', when: dayText(now) }
  })
  const keys = Object.keys(all).sort(function (a, b) { return (all[a].at || 0) - (all[b].at || 0) })
  if (keys.length > STORY_MAX) {
    keys.slice(0, keys.length - STORY_MAX).forEach(function (k) { delete all[k] })
  }
  // S32-3：这里原来写的是裸 STORY_KEY，而 readStories() 读的是 storyKey()（按档案命名空间）。
  // 读写不同键 → 解锁的故事写进去以后永远读不出来，统计页的故事卡一直是空的。
  try { wx.setStorageSync(storyKey(), all) } catch (e) {
    require('./logger').warn('[badges] 徽章故事写不进去', e && e.message)
  }
}

function dayText(ts) {
  const d = new Date(ts)
  return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日'
}

// 统计页点徽章时用：拿到「哪一天、因为什么」这句话
function storyOf(id) {
  const s = readStories()[id]
  if (!s) return ''
  return '你在 ' + (s.when || '') + ' 解锁了「' + (s.name || id) + '」'
}

// S32-2：备份用。以前备份里没有徽章这两张表，「换手机导入」之后解锁过的故事、
// 以及「已经很熟的徽章别再弹」的记录全丢，一进统计页所有徽章又当成新的弹一遍。
function exportData() {
  try { return { seen: readSeen() || [], stories: readStories() || {} } } catch (e) { return null }
}

function importData(v) {
  if (!v || typeof v !== 'object') return false
  // S32-2：空数组 = 这份备份里没有徽章历史（新用户导出的就是空的）。
  // 写成 [] 会让 readSeen() 认为「已经记录过」，首次 check 就不再静默建档、
  // 下次练完一口气弹一堆 toast；所以空的时候要把键删掉，回到首次运行状态。
  if (Array.isArray(v.seen) && v.seen.length) writeSeen(v.seen)
  else if (Array.isArray(v.seen)) clearSeen()
  if (v.stories && typeof v.stories === 'object' && !Array.isArray(v.stories)) {
    try { wx.setStorageSync(storyKey(), v.stories) } catch (e) {
      require('./logger').warn('[badges] 导入徽章故事失败', e && e.message)
    }
  }
  invalidate()
  return true
}

module.exports = { check, snapshot, storyOf, invalidate, reset, KEY, STORY_KEY, exportData, importData }
