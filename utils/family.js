// 家庭聚合：跨档案读取统计做排行榜；录音点评存全局 key（录音 id 全局唯一）。
const profile = require('./profile')
const logger = require('./logger')
const weekly = require('./weekly')

const KEY_COMMENTS = 'lp_family_comments_v1'
const KEY_SEEN = 'lp_family_comments_seen_v1' // 每个档案上次查看录音墙的时间

function rawRead(key, fallback) {
  try { const v = wx.getStorageSync(key); return v ? JSON.parse(v) : fallback } catch (e) { return fallback }
}
function rawWrite(key, value) {
  try { wx.setStorageSync(key, JSON.stringify(value)) } catch (e) { logger.warn('[family] 写排行榜缓存失败', key, e) }
}

// 家庭排行榜：读每个档案的累计统计 + 今日口语
function leaderboard() {
  const tk = (function () {
    const t = new Date()
    return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0')
  })()
  const rows = profile.list().map(function (p) {
    let stats = {}, speakDaily = {}, speakRecords = {}
    try { stats = JSON.parse(wx.getStorageSync(profile.nsKey('lp_stats_v1', p.id)) || '{}') } catch (e) {
      // 某个家人的统计表坏掉 / 不存在：当 0 算，别让整张排行榜崩
    }
    try { speakDaily = JSON.parse(wx.getStorageSync(profile.nsKey('lp_speak_daily_v1', p.id)) || '{}') } catch (e) {
      // 同上（口语日报）
    }
    try { speakRecords = JSON.parse(wx.getStorageSync(profile.nsKey('lp_speak_records_v1', p.id)) || '{}') } catch (e) {
      // 同上（口语记录）
    }
    const sd = speakDaily[tk] || {}
    let speakTimes = 0
    Object.keys(speakRecords).forEach(function (k) { speakTimes += (speakRecords[k].times || 0) })
    return {
      id: p.id, name: p.name, avatar: p.avatar,
      streak: stats.streak || 0,
      learned: stats.totalLearned || 0,
      speaks: speakTimes,
      todaySpeak: sd.count || 0,
      isCurrent: p.id === profile.current()
    }
  })
  // 默认按今日口语次数排，其次连续天数
  rows.sort(function (a, b) { return (b.todaySpeak - a.todaySpeak) || (b.streak - a.streak) || (b.learned - a.learned) })
  rows.forEach(function (r, i) { r.rank = i + 1 })
  return rows
}

// 汇总所有档案的录音（带所属档案名 + 点评数），最新在前
function familyRecordings() {
  const comments = rawRead(KEY_COMMENTS, {})
  const out = []
  profile.list().forEach(function (p) {
    let recs = []
    try { recs = JSON.parse(wx.getStorageSync(profile.nsKey('lp_recordings_v1', p.id)) || '[]') } catch (e) {
      // 同上：坏掉的录音表当空列表，其他人照常显示
    }
    recs.forEach(function (r) {
      out.push(Object.assign({}, r, {
        ownerId: p.id,
        ownerName: p.name, ownerAvatar: p.avatar,
        commentCount: (comments[r.id] || []).length
      }))
    })
  })
  out.sort(function (a, b) { return b.createdAt - a.createdAt })
  return out
}

function getComments(recordingId) {
  return (rawRead(KEY_COMMENTS, {})[recordingId] || [])
}

function addComment(recordingId, text) {
  if (!recordingId || !text || !text.trim()) return false
  const all = rawRead(KEY_COMMENTS, {})
  const p = profile.currentProfile() || { name: '家人' }
  const arr = all[recordingId] || []
  arr.push({ id: 'c_' + Date.now() + '_' + Math.floor(Math.random() * 1000), profileId: p.id, name: p.name, avatar: p.avatar, text: String(text).trim().slice(0, 100), at: Date.now() })
  all[recordingId] = arr
  rawWrite(KEY_COMMENTS, all)
  return true
}

// 删除一条点评：只有写这条点评的那个档案能删（第十六轮）。
// 以前这个函数谁都能删、而且根本没有入口——写错一句话就永远留在孩子录音下面。
// 返回 true = 删掉了；false = 找不到，或者不是自己写的。
function removeComment(recordingId, commentId) {
  if (!recordingId || !commentId) return false
  const all = rawRead(KEY_COMMENTS, {})
  const arr = all[recordingId] || []
  const myId = profile.current()
  const target = arr.filter(function (c) { return c.id === commentId })[0]
  if (!target || target.profileId !== myId) return false
  const left = arr.filter(function (c) { return c.id !== commentId })
  if (left.length) all[recordingId] = left
  else delete all[recordingId]
  rawWrite(KEY_COMMENTS, all)
  return true
}

// 当前档案 id —— 录音墙据此决定哪些点评显示「删除」
function myId() {
  return profile.current()
}

// 未读点评数：当前档案之外的家人，在"我"的录音下留下的、晚于上次查看时间的点评
// 排行榜行内互动数：👏 = 给该档案的录音点赞（轻量计数），💬 = 该档案录音收到的点评数。
// 点赞是本地轻量互动，存全局 key（录音 id 全局唯一），只记「谁点过」防重复。
const KEY_CHEERS = 'lp_family_cheers_v1'

function cheerCount(profileId) {
  const all = rawRead(KEY_CHEERS, {})
  return (all[profileId] || []).length
}

function toggleCheer(profileId) {
  if (!profileId) return 0
  const all = rawRead(KEY_CHEERS, {})
  const arr = all[profileId] || []
  const myId = profile.current()
  const i = arr.indexOf(myId)
  if (i >= 0) arr.splice(i, 1)
  else arr.push(myId)
  if (arr.length) all[profileId] = arr
  else delete all[profileId]
  rawWrite(KEY_CHEERS, all)
  return arr.length
}

function commentCount(profileId) {
  // 跨档案统计：该档案名下所有录音的点评总数
  const comments = rawRead(KEY_COMMENTS, {})
  let recs = []
  try { recs = JSON.parse(wx.getStorageSync(profile.nsKey('lp_recordings_v1', profileId)) || '[]') } catch (e) {
    // 同上：点评数统计里坏数据当 0
  }
  let n = 0
  recs.forEach(function (r) { n += (comments[r.id] || []).length })
  return n
}

function unreadComments() {
  const all = rawRead(KEY_COMMENTS, {})
  const seen = rawRead(KEY_SEEN, {})
  const myId = profile.current()
  const lastSeen = seen[myId] || 0
  const myRecordingIds = {}
  let mine = []
  try { mine = JSON.parse(wx.getStorageSync(profile.nsKey('lp_recordings_v1', myId)) || '[]') } catch (e) {
    // 同上
  }
  mine.forEach(function (r) { myRecordingIds[r.id] = true })
  let n = 0
  Object.keys(all).forEach(function (recId) {
    if (!myRecordingIds[recId]) return
    ;(all[recId] || []).forEach(function (c) {
      if (c.profileId !== myId && c.at > lastSeen) n++
    })
  })
  return n
}

// 标记当前档案已查看录音墙
function markCommentsSeen() {
  const seen = rawRead(KEY_SEEN, {})
  seen[profile.current()] = Date.now()
  rawWrite(KEY_SEEN, seen)
}

// 第五十三轮：家长看某位家人的「近 7 天」（只读）。
// 以前家长只能看到排行榜上的三个数字，想知道「孩子这周到底练了多少、正确率多少」没有入口。
// 这里只读对方命名空间的日报表，不写、不缓存、不改任何东西 —— 关掉弹窗就什么也没发生。
function todayKeyLocal() {
  const t = new Date()
  return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0')
}

function memberSummary(id) {
  const p = profile.list().filter(function (x) { return x.id === id })[0]
  if (!p) return { ok: false, reason: 'missing' }
  let daily = {}
  let stats = {}
  try { daily = JSON.parse(wx.getStorageSync(profile.nsKey('lp_daily_v1', id)) || '{}') || {} } catch (e) {
    // 对方的日报表坏了：当空处理，别让家长看到一屏报错
  }
  try { stats = JSON.parse(wx.getStorageSync(profile.nsKey('lp_stats_v1', id)) || '{}') || {} } catch (e) {
    // 同上
  }
  const w = weekly.summarize(daily, todayKeyLocal(), 7)
  const has = (w.total || 0) > 0
  const line = has
    ? '近 7 天练了 ' + w.total + ' 次，答对 ' + w.correct + ' 次（' + w.accuracy + '%）；练了 ' + w.activeDays + ' 天，最长连着 ' + (w.streak || 0) + ' 天。'
    : '近 7 天还没有练习记录。'
  return {
    ok: true,
    id: id,
    name: p.name,
    total: w.total || 0,
    correct: w.correct || 0,
    accuracy: w.accuracy || 0,
    activeDays: w.activeDays || 0,
    streak: w.streak || stats.streak || 0,
    line: line
  }
}

module.exports = { leaderboard, memberSummary, familyRecordings, getComments, addComment, removeComment, myId, unreadComments, markCommentsSeen, cheerCount, toggleCheer, commentCount }
