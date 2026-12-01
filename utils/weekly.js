// 周报汇总（第二十六轮 S26-3）
//
// 背景：daily 表已经存了 400 天（utils/storage.js DAILY_KEEP），但页面上只展示「今天」。
// 用户练了两周，看不到任何「这两周怎么样」的视图 —— 数据都在，只是没人算。
//
// 这里只做纯函数：传进 daily 表和今天，算出最近 7 天的汇总。
// 不读 wx、不读 storage，方便单测直接喂数据。

function pad(n) { return n < 10 ? '0' + n : String(n) }

function keyOf(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

// 'YYYY-MM-DD' → 前一天的同格式字符串（按本地时区，跨月跨年由 Date 自己算）
function dayBefore(key) {
  const p = String(key).split('-')
  const d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
  d.setDate(d.getDate() - 1)
  return keyOf(d)
}

// 最近 days 天（含今天）的键，从早到晚
function lastKeys(todayKey, days) {
  const n = days || 7
  const keys = []
  let k = todayKey
  for (let i = 0; i < n; i++) { keys.unshift(k); k = dayBefore(k) }
  return keys
}

// 汇总。daily 形如 { '2026-12-01': { learned, reviewed, correct, total } }
function summarize(daily, todayKey, days) {
  const map = daily || {}
  const keys = lastKeys(todayKey, days)
  let learned = 0, reviewed = 0, correct = 0, total = 0, activeDays = 0
  let bestKey = '', bestTotal = 0
  keys.forEach(function (k) {
    const d = map[k]
    if (!d) return
    const l = d.learned || 0
    const r = d.reviewed || 0
    const c = d.correct || 0
    const t = d.total || 0
    learned += l; reviewed += r; correct += c; total += t
    const todayCount = l + r
    if (todayCount > 0) activeDays += 1
    if (todayCount > bestTotal) { bestTotal = todayCount; bestKey = k }
  })

  // 连续天数：从今天往前数，今天没练就从昨天开始数（今天还有一整天可以练）
  let streak = 0
  let k = todayKey
  const todayHas = map[k] && ((map[k].learned || 0) + (map[k].reviewed || 0)) > 0
  if (!todayHas) k = dayBefore(k)
  for (let i = 0; i < 400; i++) {
    const d = map[k]
    if (!d) break
    if (((d.learned || 0) + (d.reviewed || 0)) <= 0) break
    streak += 1
    k = dayBefore(k)
  }

  return {
    days: keys.length,
    keys: keys,
    learned: learned,
    reviewed: reviewed,
    correct: correct,
    total: total,
    accuracy: total > 0 ? Math.round(correct / total * 100) : 0,
    activeDays: activeDays,
    bestKey: bestKey,
    bestTotal: bestTotal,
    streak: streak
  }
}

module.exports = { summarize, lastKeys, dayBefore, keyOf }
