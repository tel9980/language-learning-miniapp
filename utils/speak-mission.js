// 情景对话的任务进度（第二十五轮 S25-5 从 pages/speak/speak.js 抽出来）
//
// 两块纯计算：
//   1. progressOf：把「本组台词」和句子进度表对成 missions.check 要的 progress/reviews 两个 map。
//      台词（dl_ 前缀）的复习记录在 sentence-progress 的独立表里，不在 storage 的单词 FSRS 表 ——
//      以前读错表，passed 恒为 false。
//   2. missionOf：练了几条 / 需要几条 → 百分比 + 还差几条。
//      以前页面只有一个「✓ 已达成」的开关，用户不知道离过关还有多远。

function progressOf(lines, sentMap) {
  const progress = {}
  const reviews = {}
  const map = sentMap || {}
  ;(lines || []).forEach(function (l) {
    const p = map[l.id]
    if (!p) return
    progress[l.id] = p
    if (typeof p.lastQ === 'number') reviews[l.id] = p.lastQ
  })
  return { progress: progress, reviews: reviews }
}

function missionOf(spoken, need) {
  const s = Math.max(0, Number(spoken) || 0)
  const n = Math.max(0, Number(need) || 0)
  if (n <= 0) return { spoken: s, need: 0, percent: 0, left: 0 }
  return {
    spoken: s,
    need: n,
    percent: Math.min(100, Math.round(s / n * 100)),
    left: Math.max(0, n - s)
  }
}

module.exports = { progressOf: progressOf, missionOf: missionOf }
