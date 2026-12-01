// 错词本「今天先练哪几个」（第四十八轮）
// 原来只有一个排序依据：错了几次。于是「昨天刚错 3 次」永远排在「半个月没碰、错了 2 次」前面 ——
// 而后者才是真快忘掉的。这里把「多久没碰」也算进去，给出每天的建议名单。
//
// 只用进度里已有的字段：lapses（错几次）、dueAt（下次该复习的时间）、at（上次练习时间）。
const DAILY_PICK = 5
const DAY = 24 * 3600 * 1000
const OVERDUE_W = 2     // 每逾期一天折算 2 分
const LAPSE_W = 3       // 每错一次折算 3 分
const LEECH_BONUS = 6   // 顽固词（连错 4 次以上）额外加权
// 第五十一轮：按时间给量。一张卡（看清 → 回忆 → 评分）大约 20 秒，
// 用它把「你有几分钟」换算成「练几个」。固定 5 个对等电梯的 1 分钟太多、对睡前 10 分钟太少。
const CARD_MS = 20000

function days(ms) { return Math.max(0, Math.floor(ms / DAY)) }

// 逾期天数：dueAt 已过多久；没有 dueAt 时用「上次练习过去多久」兜底（越久越该练）
function overdueDays(item, now) {
  const due = item && typeof item.dueAt === 'number' ? item.dueAt : 0
  if (due > 0) return days(now - due)
  const last = item && typeof item.lastAt === 'number' ? item.lastAt : 0
  if (last > 0) return days(now - last)
  return 0
}

function score(item, now) {
  const it = item || {}
  const od = overdueDays(it, now)
  const lp = it.lapses || 0
  return od * OVERDUE_W + lp * LAPSE_W + (it.leech ? LEECH_BONUS : 0)
}

// 一句人话，说清「为什么是它」。两个因素都占就说两个，避免只报一半。
function why(item, now) {
  const od = overdueDays(item, now)
  const lp = (item && item.lapses) || 0
  const parts = []
  if (lp > 0) parts.push('错过 ' + lp + ' 次')
  if (od > 0) parts.push(od + ' 天没碰')
  if (!parts.length) parts.push('还没复习过')
  return parts.join('，')
}

// 按建议顺序排好；分数相同的按错得多的在前，再按 word 保稳定（不然每次进页面顺序都在跳）
function rank(items, now) {
  const t = typeof now === 'number' ? now : Date.now()
  return (items || []).slice().sort(function (a, b) {
    const d = score(b, t) - score(a, t)
    if (d !== 0) return d
    const l = (b.lapses || 0) - (a.lapses || 0)
    if (l !== 0) return l
    return String(a.word || '').localeCompare(String(b.word || ''))
  })
}

// 今天建议先练的几个：只从「分数 > 0」的里面挑（分数为 0 说明刚练过且没错过，不该插队）
function pick(items, now, n) {
  const t = typeof now === 'number' ? now : Date.now()
  const cap = n || DAILY_PICK
  const ranked = rank(items, t).filter(function (x) { return score(x, t) > 0 })
  const chosen = ranked.slice(0, cap)
  return {
    ids: chosen.map(function (x) { return x.id }),
    list: chosen,
    total: ranked.length,
    line: chosen.length
      ? '今天建议先练这 ' + chosen.length + ' 个（逾期最久、错得最多的排前面）'
      : '今天没有特别该补的词，随便挑几个巩固一下也行'
  }
}

// 几分钟够练几个：向下取整到整数张，至少 1 张，最多不超过可选词数
function countFor(ms, available) {
  const n = Math.floor((Number(ms) || 0) / CARD_MS)
  const cap = Number(available) || 0
  if (cap <= 0) return 0
  return Math.max(1, Math.min(n, cap))
}

// 按时间预算挑：先按建议顺序排，再取前 N 个
function minutesPlan(ms, items, now) {
  const t = typeof now === 'number' ? now : Date.now()
  const ranked = rank(items, t).filter(function (x) { return score(x, t) > 0 })
  const n = countFor(ms, ranked.length)
  const chosen = ranked.slice(0, n)
  return {
    ids: chosen.map(function (x) { return x.id }),
    list: chosen,
    total: ranked.length,
    n: n,
    minutes: Math.round((ms / 60000) * 10) / 10,
    line: chosen.length
      ? '按 ' + Math.round((ms / 60000) * 10) / 10 + ' 分钟挑了 ' + chosen.length + ' 个（先练最该练的）'
      : '今天没有特别该补的词，随便挑几个巩固一下也行'
  }
}

module.exports = { pick, rank, score, why, overdueDays, minutesPlan, countFor, DAILY_PICK, OVERDUE_W, LAPSE_W, LEECH_BONUS, CARD_MS }
