// 听写用的文本归一化：只比「听到的内容」，不 punishing 大小写和标点。
// 例：'Could you help me, please?' 与 'could you help me please' 视为一致。
function normalizeAnswer(s) {
  return String(s == null ? '' : s)
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[.,!?;:"“”‘’()\[\]…—–-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// 判定：完全一致算对；单词允许漏掉所有格缩写差异（don't / dont）
function isAnswerRight(input, answer) {
  const a = normalizeAnswer(input)
  const b = normalizeAnswer(answer)
  if (!a) return false
  if (a === b) return true
  return a.replace(/'/g, '') === b.replace(/'/g, '')
}

// S24-19：差多少、差哪个词。
// 原来听写反馈写死「❌ 差一点」—— 对 5% 匹配和 95% 匹配说同一句话，
// 用户既不知道错在哪，也不知道离对有多近。这里按词做差集：
//   missing：答案里有、用户没写（漏词）
//   extra：  用户写了、答案里没有（多词）
//   sim：    与答案的相似度 0~1（命中词数 / 答案词数，封顶 1）
// 全部基于 normalizeAnswer 之后比对，大小写、标点、多余空格都不算错。
function diffAnswer(input, answer) {
  const got = normalizeAnswer(input).split(' ').filter(Boolean)
  const want = normalizeAnswer(answer).split(' ').filter(Boolean)
  const left = got.slice()
  const missing = []
  let hit = 0
  want.forEach(function (w) {
    const i = left.indexOf(w)
    if (i >= 0) { hit += 1; left.splice(i, 1) } else missing.push(w)
  })
  const extra = left
  const sim = want.length ? Math.min(1, hit / want.length) : (got.length ? 0 : 1)
  return { sim: Math.round(sim * 100) / 100, missing: missing, extra: extra, hit: hit, need: want.length }
}

module.exports = { normalizeAnswer, isAnswerRight, diffAnswer }
