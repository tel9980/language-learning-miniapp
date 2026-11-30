// 统一流利度反馈（Immergo 三级的本地化）
//
// 把「机评分（智聆/同传）+ AI 听音（verdict/issues/tip）+ 自评（q）」归一成同一个出口：
//   { level:'Tiro'|'Proficiens'|'Peritus', label, tip } —— 三级 + 一条可执行建议。
//
// 命名沿用 immergo 的三级（拉丁词根：Tiro 新手 / Proficiens 进阶 / Peritus 熟练），
// 但文案对中文 learner 友好，不出现拉丁字母命令行，页面上显示中文标签。

const LEVELS = [
  { key: 'Tiro', label: '打个基础', desc: '先敢开口，把句子说完整' },
  { key: 'Proficiens', label: '渐入佳境', desc: '能说清楚，个别音再磨一磨' },
  { key: 'Peritus', label: '说得地道', desc: '流利自然，继续保持' }
]

function levelOf(score) {
  if (typeof score !== 'number' || !isFinite(score)) return LEVELS[0]
  if (score >= 85) return LEVELS[2]
  if (score >= 60) return LEVELS[1]
  return LEVELS[0]
}

// 一条可执行建议：优先用 AI 给的具体 tip，其次用机评分里的差音素词，最后按等级给通用建议。
// 要求「可执行」：告诉用户下一步做什么，而不是「继续加油」这种空话。
function advice(opts) {
  const o = opts || {}
  const aiTip = String(o.aiTip || '').trim()
  if (aiTip) return aiTip
  const wrong = o.wrongWords || []
  if (wrong.length) {
    const first = wrong[0]
    const word = first.word || ''
    const detail = first.tagText || first.phoneText || ''
    return '把 ' + word + (detail ? '（' + detail + '）' : '') + ' 单独慢速读三遍'
  }
  const score = o.score
  if (typeof score === 'number') {
    if (score >= 85) return '试着不看原文，整句连读一遍'
    if (score >= 60) return '把这句放慢一档，一词一词跟读两遍'
    return '先听标准音，再分两段跟读这句'
  }
  return '先听一遍标准发音，再开口跟读'
}

// 汇总：输入 { score, aiVerdict, aiTip, wrongWords, selfQ }
// 输出 { level, label, desc, tip }。selfQ 只在没有机评时兜底（0/1/2 → 40/75/95）。
function summarize(opts) {
  const o = opts || {}
  let score = typeof o.score === 'number' ? o.score : null
  if (score === null && typeof o.selfQ === 'number') score = [40, 75, 95][o.selfQ] || 40
  const lv = levelOf(score)
  return {
    level: lv.key,
    label: lv.label,
    desc: lv.desc,
    score: score,
    tip: advice(Object.assign({}, o, { score: score }))
  }
}

module.exports = { LEVELS, levelOf, advice, summarize }
