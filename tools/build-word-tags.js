// 英语词库「考试标签」生成器
//
// 数据来源：ECDICT（github.com/skywind3000/ECDICT，MIT）的 ecdict.csv。
// 只取**事实字段 tag**（zk 中考 / gk 高考 / cet4 / cet6 / ky 考研 / toefl / gre / ielts）。
//
// 【为什么只取 tag，不取音标】
// 实测 ECDICT 的 828 个命中词里，388 个音标用西里尔字母 ә、545 个用 ASCII 撇号
// 代替标准 IPA 的 ˈ、0 个用规范 IPA 重音符；而项目现有 828 词全是规范 IPA。
// 用 ECDICT 覆盖现有音标会把数据改坏，所以只取干净的考试标签。
//
// 用法：
//   node tools/build-word-tags.js <ecdict.csv 路径>   生成 utils/words-tags.en.js
//   node tools/build-word-tags.js --check             只校验已生成文件
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const OUT = path.join(ROOT, 'utils', 'words-tags.en.js')
const SRC_ARG = process.argv[2]

// ECDICT tag 代码 → 项目里显示的中文（由易到难 / 由常见到少见）
const TAGS = [
  ['zk', '中考'], ['gk', '高考'], ['cet4', '四级'], ['cet6', '六级'],
  ['ky', '考研'], ['ielts', '雅思'], ['toefl', '托福'], ['gre', 'GRE']
]

function loadSrc() {
  if (!SRC_ARG || SRC_ARG.charAt(0) === '-') {
    console.error('用法：node tools/build-word-tags.js <ecdict.csv 路径>')
    process.exit(1)
  }
  const text = fs.readFileSync(SRC_ARG, 'utf8')
  // ECDICT 的 translation 字段里有引号和换行，不能用简单 split(',')；
  // 但我们只需要 word（第 1 列）和 tag（第 8 列），逐行做轻量 CSV 解析。
  const out = {}
  const lines = text.split(/\r?\n/)
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i]
    if (!line) continue
    // word 是第一列（可能带引号），tag 是第 8 列；用状态机切到那两列
    const cols = []
    let cur = '', q = false
    for (let j = 0; j < line.length; j++) {
      const c = line[j]
      if (c === '"') { q = !q; continue }
      if (c === ',' && !q) { cols.push(cur); cur = ''; continue }
      cur += c
    }
    cols.push(cur)
    const w = (cols[0] || '').trim().toLowerCase()
    if (w && out[w] === undefined) out[w] = (cols[7] || '').trim()
  }
  return out
}

function buildRows(ecd, words) {
  const rows = []
  words.forEach(function (w) {
    const raw = ecd[String(w.word || '').toLowerCase()]
    if (raw === undefined) return
    const hits = []
    TAGS.forEach(function (pair) {
      if (new RegExp('(^|\\s)' + pair[0] + '(\\s|$)').test(raw)) hits.push(pair[1])
    })
    if (!hits.length) return
    rows.push([w.id, hits.join(' ')])
  })
  return rows
}

function emit(rows) {
  const lines = []
  lines.push('// 英语词库考试标签（由 tools/build-word-tags.js 从 ECDICT MIT 词库生成）')
  lines.push('// 来源：github.com/skywind3000/ECDICT（MIT），只取事实字段 tag。')
  lines.push('// 音标不用它的（ECDICT 大量用西里尔 ә / ASCII 撇号，不如项目现有规范 IPA）。')
  lines.push('const K = ["id","tags"]')
  lines.push('const R = [')
  rows.forEach(function (r, i) {
    lines.push('  ' + JSON.stringify(r) + (i === rows.length - 1 ? '' : ','))
  })
  lines.push(']')
  lines.push('const byId = {}')
  lines.push('R.forEach(function (r) { byId[r[0]] = r[1] })')
  lines.push('')
  lines.push('// tag → 中文映射（供页面把 "中考 四级" 显示成标签）')
  lines.push('const LABELS = ' + JSON.stringify(TAGS.map(function (p) { return [p[0], p[1]] })))
  lines.push('module.exports = { tags: byId, labels: LABELS, size: R.length }')
  lines.push('')
  return lines.join('\n')
}

function check() {
  const text = fs.readFileSync(OUT, 'utf8')
  const mod = require(OUT)
  if (!(mod.size > 600 && mod.size <= 828)) throw new Error('条目数异常：' + mod.size)
  if (!Array.isArray(mod.labels) || mod.labels.length !== 8) throw new Error('标签映射不是 8 条')
  const en = require(path.join(ROOT, 'utils', 'words.en.js')).words
  const ids = {}
  en.forEach(function (w) { ids[w.id] = true })
  const bad = Object.keys(mod.tags).filter(function (id) { return !ids[id] })
  if (bad.length) throw new Error('有不属于词库的 id：' + bad.slice(0, 5).join(','))
  console.log('CHECK 考试标签 OK：' + mod.size + ' 条，' + Math.round(Buffer.byteLength(text) / 1024) + 'KB')
}

function main() {
  if (SRC_ARG === '--check') { check(); return }
  const ecd = loadSrc()
  const words = require(path.join(ROOT, 'utils', 'words.en.js')).words
  const rows = buildRows(ecd, words)
  fs.writeFileSync(OUT, emit(rows))
  console.log('WROTE ' + OUT + '：' + rows.length + ' 条')
  check()
}

main()
