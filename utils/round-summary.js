// 本轮小结（第四十七轮）
// 一整轮练完只弹一句「练完了」，用户其实想知道三件事：练了多少 / 哪几个最难 / 明天先复习什么。
// 这里只做计算，不碰 storage —— 输入什么就算什么，方便单测直接喂数字。
const HARD_MAX = 3
const TOMORROW_MAX = 3

// stats: { total, right, wrong }；wrongWords: 本轮答错的词对象；dueWords: 当前到期的词
function build(stats, wrongWords, dueWords, now) {
  const s = stats || {}
  const total = s.total || 0
  const right = s.right || 0
  const wrong = s.wrong || 0
  const accuracy = total > 0 ? Math.round(right / total * 100) : 0

  const hard = []
  const seen = {}
  ;(wrongWords || []).forEach(function (w) {
    if (!w || !w.id || seen[w.id]) return
    seen[w.id] = true
    if (hard.length < HARD_MAX) hard.push({ id: w.id, word: w.word || '' })
  })

  // 明天先复习哪几个：按 dueAt 从早到晚（逾期最久的排前面，和 getDueWords 的口径一致）
  const t = typeof now === 'number' ? now : Date.now()
  const list = (dueWords || []).filter(function (w) {
    return w && w.word && typeof w.dueAt === 'number' && w.dueAt > t
  })
  list.sort(function (a, b) { return a.dueAt - b.dueAt })
  const tomorrow = list.slice(0, TOMORROW_MAX).map(function (w) {
    return { id: w.id, word: w.word }
  })

  const line = total > 0
    ? '这一轮练了 ' + total + ' 个，记得 ' + right + ' 个（' + accuracy + '%）'
    : '这一轮没有练习记录'

  return {
    total: total,
    right: right,
    wrong: wrong,
    accuracy: accuracy,
    hard: hard,
    tomorrow: tomorrow,
    tomorrowCount: list.length,
    line: line
  }
}

module.exports = { build, HARD_MAX, TOMORROW_MAX }
