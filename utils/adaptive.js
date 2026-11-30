// i+1 可理解输入筛选（illa-helper 的核心思想，本地实现，零后端）
//
// 理论：只推「比当前等级高一级」的素材。全 A1 会无聊，直接 B2 会劝退，
// A1 学完推 A2 的句子才是 i+1。当前等级按「练过的素材里已掌握的最高等级」算，
// 没练过就从 A1 起步（推 A2）。
//
// 这是纯函数：输入素材列表 + 进度表，输出筛选后的队列；页面负责 setData。

const LEVELS = ['A1', 'A2', 'B1', 'B2']

function levelAt(levels, index) {
  const i = Math.max(0, Math.min(index, levels.length - 1))
  return levels[i]
}

function nextLevel(level, levels) {
  const L = levels || LEVELS
  const i = L.indexOf(level)
  if (i < 0) return L[0]
  return levelAt(L, i + 1)
}

// 当前等级：练过的素材（progress 里有记录）里的最高等级；没有就返回 null（新手）
// items: [{ id, level }]；progress: { [id]: { reps|level|dueAt|seen } }
function currentLevel(items, progress, levels) {
  const L = levels || LEVELS
  const p = progress || {}
  let maxI = -1
  ;(items || []).forEach(function (it) {
    if (!it || !it.id || !p[it.id]) return
    const i = L.indexOf(it.level)
    if (i > maxI) maxI = i
  })
  return maxI >= 0 ? L[maxI] : null
}

// 目标等级：新手 → A1 的下一级（A2）；已练到最高级就停在最高级（不再硬拔高）
function targetLevel(items, progress, levels) {
  const L = levels || LEVELS
  const cur = currentLevel(items, progress, L)
  if (!cur) return nextLevel(L[0], L)
  const i = L.indexOf(cur)
  return i >= L.length - 1 ? cur : nextLevel(cur, L)
}

// 按 i+1 筛选：优先目标等级；不够 3 条时用「略低一级」补足（i-1 是可理解输入的锚点）。
// 返回 { level, items }，页面用它替换「全部等级」的默认队列。
function select(items, progress, levels, minCount) {
  const L = levels || LEVELS
  const target = targetLevel(items, progress, L)
  const ti = L.indexOf(target)
  const lower = ti > 0 ? L[ti - 1] : null
  const exact = (items || []).filter(function (it) { return it && it.level === target })
  const need = typeof minCount === 'number' && minCount > 0 ? minCount : 3
  const out = exact.slice()
  if (out.length < need && lower) {
    ;(items || []).forEach(function (it) {
      if (out.length >= need) return
      if (it && it.level === lower && out.indexOf(it) < 0) out.push(it)
    })
  }
  return { level: target, items: out }
}

module.exports = { LEVELS, levelAt, nextLevel, currentLevel, targetLevel, select }
