// 错词本「为什么是它」的依据（第五十二轮）
// 上一轮之前，错词本只说「错过 3 次」「12 天没碰」，但用户没法核对 —— 这些数字从哪来？
// 这里把它们摊开：上次什么时候练的、当时给的是哪一档、下次什么时候复习、当前间隔几天。
//
// 只用进度里已经存在的字段，不新增任何存储：加历史数组会让每个词的体积翻几倍，
// 而存储空间本来就要被录音和词库缓存挤着用（health.js 里有 70% 预警）。
const fsrs = require('./fsrs')

const DAY = 24 * 3600 * 1000

// storage.review() 记的 from：哪个入口给的评分
const FROM_LABEL = {
  quiz: '测验',
  dictation: '听写',
  today: '今日待办',
  speak: '口语页',
  'speak-score': '口语打分',
  manual: '手动'
}

// 档位名委托给 fsrs —— 口径只能有一处（第五十三轮把这里原来抄的表删掉了）

function md(ts) {
  const n = Number(ts) || 0
  if (n <= 0) return ''
  const d = new Date(n)
  return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日'
}

// 「一天前 / 3 天前 / 今天」这种人话，比绝对日期更容易读
function ago(ts, now) {
  const n = Number(ts) || 0
  if (n <= 0) return ''
  const diff = Math.max(0, (Number(now) || Date.now()) - n)
  const d = Math.floor(diff / DAY)
  if (d <= 0) return '今天'
  if (d === 1) return '昨天'
  return d + ' 天前'
}

function fromLabel(from) {
  return FROM_LABEL[from] || ''
}

function qLabel(q) {
  return fsrs.labelOf(q)
}

// 返回 [{ k, label, value }]，全部是可以核对的事实
function facts(p, now) {
  const t = typeof now === 'number' ? now : Date.now()
  const prog = p || {}
  const out = []
  const at = prog.at || 0
  if (!at && !prog.reps) {
    out.push({ k: 'none', label: '记录', value: '还没有练习记录' })
    return out
  }
  if (at) {
    out.push({ k: 'last', label: '上次练', value: md(at) + '（' + ago(at, t) + '）' })
  }
  const q = qLabel(prog.lastQ)
  if (q) {
    const from = fromLabel(prog.lastFrom)
    out.push({ k: 'q', label: '上次评分', value: from ? q + '（' + from + '）' : q })
  }
  out.push({ k: 'lapses', label: '错过', value: (prog.lapses || 0) + ' 次' })
  out.push({ k: 'reps', label: '记住', value: (prog.reps || 0) + ' 次' })
  const iv = prog.intervalDays != null ? Math.round(prog.intervalDays) : 0
  if (iv > 0) out.push({ k: 'iv', label: '当前间隔', value: iv + ' 天' })
  const due = prog.dueAt || 0
  if (due > 0) {
    const late = t - due
    const tail = late > 0 ? '（已逾期 ' + Math.max(1, Math.floor(late / DAY)) + ' 天）' : ''
    out.push({ k: 'due', label: '下次到期', value: md(due) + tail })
  }
  return out
}

// 一行摘要，用在不需要展开的地方
function brief(p, now) {
  const list = facts(p, now)
  return list.map(function (f) { return f.label + ' ' + f.value }).join(' · ')
}

// 卡片上用的短摘要：只留两个最有信息量的（上次多久前、当前间隔）。
// 全量六条塞进学习卡会把背面挤爆，那是展开区的活。
function short(p, now) {
  const t = typeof now === 'number' ? now : Date.now()
  const prog = p || {}
  const parts = []
  if (prog.at) parts.push('上次练 ' + ago(prog.at, t))
  if (prog.intervalDays != null && prog.intervalDays > 0) parts.push('间隔 ' + Math.round(prog.intervalDays) + ' 天')
  if (prog.lapses > 0) parts.push('错过 ' + prog.lapses + ' 次')
  return parts.join(' · ')
}

module.exports = { facts, brief, short, fromLabel, qLabel, md, ago, FROM_LABEL, Q_LABEL: fsrs.Q_LABEL }
