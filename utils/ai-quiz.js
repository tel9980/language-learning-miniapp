// AI 动态出题（B6）：把「今天到期的词」交给 Worker 现场生成一道语境题。
//
// 边界（必须守住）：
//   1. AI 只出「语境选择题」——给一个真实场景，选哪个词最合适；
//      不出拼写题（拼写判分不能靠模型），也不改复习计划；
//   2. 只有当次请求成功且结构完整才入队；失败/限流时测验照常出本地题（降级）；
//   3. 题目里所有选项必须来自本地词库（防止模型造出不存在或超纲的词）。
//   4. Worker 侧配额独立（quiz 池），不和查词/对练抢额度。

const device = require('./device')
const net = require('./net')

const ENDPOINT = 'https://ai.qy663.de5.net/quiz'
const TIMEOUT = 12000
const MAX_WORDS = 8        // 一次最多带 8 个到期词，控制 prompt 和返回体
const MAX_PER_REQUEST = 2  // 一次测验最多混 2 道 AI 题，其余是本地题

function enabled() { return /^https:/.test(ENDPOINT) }

// 在途请求（第二十二轮 S22-3）：离开测验页 / 重新组题时掐掉旧请求，
// 否则第 5 题才回填的旧题会覆盖新一组题。与 ai-eval/ai-lookup 同一套模式。
const _live = new Set()
function abortAll() {
  _live.forEach(function (t) { try { t && t.abort && t.abort() } catch (e) {} })
  _live.clear()
}

function fail(code, message) { return { ok: false, error: code, message: message || '' } }

function explain(code) {
  if (code === 'rate-limited') return '今天的 AI 出题次数用完了，先用本地题练。'
  if (code === 'offline') return '现在没网，先用本地题练。'
  if (code === 'network' || code === 'timeout') return 'AI 这会儿没答上，先用本地题练。'
  return 'AI 出题没成功，先用本地题练。'
}

// 把 Worker 返回的对象校验、归一成测验页认识的题型（type:'choice', kind:'ai'）。
// options 必须是 4 个字符串且包含 answer；answer 必须属于传入的词表。
function normalize(raw, pool, rnd) {
  const d = raw || {}
  const q = String(d.question || '').trim()
  const answer = String(d.answer || '').trim()
  const validWords = (pool || []).map(function (w) {
    return String((w && (w.word || w.text)) || '').trim()
  }).filter(Boolean)
  // answer 对应的本地词条目，拿它的 id 给页面写回复习计划
  const answerEntry = (pool || []).find(function (w) {
    return String((w && (w.word || w.text)) || '').trim() === answer
  })
  const poolId = answerEntry && answerEntry.id ? String(answerEntry.id) : ''
  if (!q || !answer || validWords.indexOf(answer) < 0) return null
  let options = Array.isArray(d.options) ? d.options.map(function (x) { return String(x || '').trim() }).filter(Boolean) : []
  // 选项去重、限制 4 个、确保答案在内；缺的从词表里补（都在本地词表范围内）
  const seen = {}
  const uniq = []
  options.forEach(function (x) {
    if (!seen[x] && validWords.indexOf(x) >= 0) { seen[x] = 1; uniq.push(x) }
  })
  if (uniq.indexOf(answer) < 0) uniq.push(answer)
  for (let i = 0; i < validWords.length && uniq.length < 4; i++) {
    const w = validWords[i]
    if (!seen[w]) { seen[w] = 1; uniq.push(w) }
  }
  if (uniq.length < 2) return null
  // 打乱（用传入的 rnd 便于测试）
  const r = typeof rnd === 'function' ? rnd : Math.random
  for (let i = uniq.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    const t = uniq[i]; uniq[i] = uniq[j]; uniq[j] = t
  }
  // 带上原词的 id：quiz 页答完要用它写回复习计划 / 错词本（storage.review 以 id 为 key）。
  // 以前只传 word/meaning，normalize 生成不了 id，页面拿词形文本当 id 写 —— 错词本
  // 里多出一条不存在的假词，真词的复习计划却没更新。
  return {
    id: 'ai_' + (d.id || answer),
    sourceId: poolId,   // 本地词库里的真 id（如 en_001），页面复习用它
    kind: 'ai',
    type: 'choice',
    question: q.slice(0, 160),
    answer: answer,
    options: uniq.slice(0, 4),
    example: String(d.example || '').slice(0, 200),
    learned: true
  }
}

// opts: { words:[{word,meaning}], lang:'en', scene } → Promise<{ok, items:[]}>
// words 调用方传「今天到期」的条目，这里截断到 MAX_WORDS。
function generate(opts) {
  const o = opts || {}
  const words = (o.words || []).slice(0, MAX_WORDS)
  if (!words.length) return Promise.resolve({ ok: false, error: 'no-words' })
  if (!enabled()) return Promise.resolve({ ok: false, error: 'not-configured' })
  if (!net.isOnline()) return Promise.resolve(fail('offline', explain('offline')))
  return new Promise(function (resolve) {
    let task = null
    task = wx.request({
      url: ENDPOINT,
      method: 'POST',
      timeout: TIMEOUT,
      header: { 'content-type': 'application/json', 'x-device-id': device.scopedId() },
      data: {
        lang: String(o.lang || 'en'),
        words: words.map(function (w) {
          return { word: String(w.word || ''), meaning: String(w.meaning || '') }
        })
      },
      success(res) {
        _live.delete(task)
        const d = res && res.data
        if (res.statusCode !== 200 || !d || !d.ok) {
          resolve(fail((d && d.error) || ('http-' + res.statusCode), explain((d && d.error) || '')))
          return
        }
        const raw = Array.isArray(d.items) ? d.items : (d.item ? [d.item] : [])
        const items = raw.map(function (x) { return normalize(x, words) }).filter(Boolean)
          .slice(0, MAX_PER_REQUEST)
        resolve(items.length ? { ok: true, items: items } : fail('bad-items', explain('bad-items')))
      },
      fail() { _live.delete(task); resolve(fail('network', explain('network'))) }
    })
    if (task && typeof task.abort === 'function') _live.add(task)
  })
}

module.exports = { ENDPOINT, enabled, explain, normalize, generate, abortAll, MAX_WORDS, MAX_PER_REQUEST }
