// 导入分隔符嗅探（第二十六轮 S26-4）
//
// 背景：导入只认「英文|中文」这一种写法。用户从 Excel / 备忘录复制过来的是 Tab 或逗号，
// 整行会被当成一个词 —— 导入「成功」了，但词表里全是「abandon	放弃」这样的怪条目。
//
// 这里先看前 20 行，判断到底用的是哪种分隔符，再按它切。
// 顺序有讲究：竖线最不容易和内容冲突，Tab 次之（Excel 复制出来就是 Tab），
// 逗号放最后（释义里本来就可能带逗号）。

const SAMPLE = 20
const CANDIDATES = ['|', '\t', ';', ',']

function lines(text) {
  return String(text || '').split('\n').map(function (s) { return s.trim() }).filter(Boolean)
}

// 返回命中率最高的分隔符；都不到一半就当没有（整行都是一个词）
function sniff(list) {
  const arr = (list || []).slice(0, SAMPLE)
  if (!arr.length) return ''
  let best = ''
  let bestRate = 0
  for (let i = 0; i < CANDIDATES.length; i++) {
    const d = CANDIDATES[i]
    let hit = 0
    for (let j = 0; j < arr.length; j++) {
      if (arr[j].indexOf(d) >= 0) hit += 1
    }
    const rate = hit / arr.length
    if (rate > bestRate) { bestRate = rate; best = d }
  }
  return bestRate >= 0.6 ? best : ''
}

// 切成 { text, cn }
function split(line, delim) {
  const s = String(line || '')
  if (!delim) return { text: s.trim(), cn: '' }
  const i = s.indexOf(delim)
  if (i < 0) return { text: s.trim(), cn: '' }
  return {
    text: s.slice(0, i).trim(),
    cn: s.slice(i + delim.length).trim()
  }
}

// 一次性解析：返回 { items, delimiter, total }
function parse(text) {
  const list = lines(text)
  const delim = sniff(list)
  const items = list.map(function (line) { return split(line, delim) }).filter(function (x) { return x.text })
  return { items: items, delimiter: delim, total: list.length }
}

// 给人看的名字（页面提示「按 Tab 分隔识别到 12 条」）
function nameOf(delim) {
  if (delim === '|') return '竖线 |'
  if (delim === '\t') return 'Tab'
  if (delim === ';') return '分号 ;'
  if (delim === ',') return '逗号 ,'
  return '整行'
}

module.exports = { sniff, split, parse, lines, nameOf, SAMPLE, CANDIDATES }
