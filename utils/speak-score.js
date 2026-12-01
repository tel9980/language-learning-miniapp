// 口语出分的「怎么读这个分」（第二十五轮 S25-5 从 pages/speak/speak.js 抽出来）
//
// 抽出来的理由：这些判断（分段、复习档位、历史最好怎么比、音素分行怎么排）都是纯函数，
// 塞在 1300 行的页面里既不好单测，也没法被别的页面复用。页面只该关心「什么时候调」。
//
// 分段口径：80 分以上算好（quality 5，按「记得」排下次复习）、60–79 算将就（quality 3）、
// 60 以下算没说出来（quality 0）。和 fsrs.normalize 的 0/1/2 是两套数，别混。

const fluency = require('./fluency')

const HIGH = 80
const MID = 60

function gradeOf(score) {
  const s = Number(score) || 0
  if (s >= HIGH) return 'high'
  if (s >= MID) return 'mid'
  return 'low'
}

// 机评分数 → FSRS 评分档位（0 不记得 / 3 模糊 / 5 记得）
function qualityOf(score) {
  const g = gradeOf(score)
  if (g === 'high') return 5
  if (g === 'mid') return 3
  return 0
}

// 历史最好只涨不跌：这次比上次高就记新的，低了保留旧的
function pickBest(oldBest, score) {
  const a = Number(oldBest) || 0
  const b = Number(score) || 0
  return b > a ? b : a
}

// 出分时那句「破纪录了 / 追平 / 历史最好」的提示；没有历史分或这次没出分就不说
function bestLine(best, score) {
  if (!best || !score) return ''
  if (score > best) return '🏔 破纪录了！上次最好 ' + best + ' 分'
  if (score >= best) return '🏔 追平历史最好 ' + best + ' 分'
  return '🏔 历史最好 ' + best + ' 分，这次 ' + score + ' 分'
}

// 一次评测结果 → 页面要的三块展示数据：
//   scoreDetail：准确度 / 流利度 / 完整度
//   wrongWords：音素分排成人话（「θ 34 分 / ð 52 分」），最多 6 条
//   fluency：机评分数 + 差音素词 → 等级 + 可执行建议
function resultOf(res) {
  const r = res || {}
  const wrong = r.wrongWords || []
  return {
    scoreDetail: { accuracy: r.accuracy, fluency: r.fluency, completion: r.completion },
    wrongWords: wrong.slice(0, 6).map(function (w) {
      return {
        word: w.word,
        tagText: w.tagText,
        phoneText: (w.phones || []).map(function (p) { return p.phone + ' ' + p.accuracy + ' 分' }).join(' / ')
      }
    }),
    fluency: fluency.summarize({
      score: r.score,
      wrongWords: wrong.slice(0, 3).map(function (w) { return { word: w.word, tagText: w.tagText } })
    })
  }
}

module.exports = {
  gradeOf: gradeOf,
  qualityOf: qualityOf,
  pickBest: pickBest,
  bestLine: bestLine,
  resultOf: resultOf,
  HIGH: HIGH,
  MID: MID
}
