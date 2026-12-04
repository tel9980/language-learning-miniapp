// 日语词库扩充：OpenJLPT（github.com/evanclan/OpenJLPT，CC BY-SA 4.0）
//
// 只取**事实字段**：词形、假名、罗马音、JLPT 等级、日文例句 + 英文翻译。
// 中文释义不做机翻：OpenJLPT 只有英文释义，而且部分英文自带偏差（kind→厚い、
// day after tomorrow→あさって），拿 ECDICT 反查中文会教错词（实测「厚い→种类」）。
// 所以中文位置显示「(英) <原义>」，明确标注来源，不造假。
//
// 用法：
//   node tools/build-jlpt-words.js <jlpt-n5.json> <jlpt-n4.json> <jlpt-n3.json>
//   node tools/build-jlpt-words.js --check
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const OUT = path.join(ROOT, 'utils', 'words-extra.ja.js')
const ARGS = process.argv.slice(2)
const MAX_EX_EN = 90

function loadSrc() {
  const out = []
  ARGS.forEach(function (p) {
    if (!fs.existsSync(p)) throw new Error('找不到 ' + p)
    const arr = JSON.parse(fs.readFileSync(p, 'utf8'))
    if (!Array.isArray(arr)) throw new Error(p + ' 不是数组')
    arr.forEach(function (it) {
      if (!it.word || !it.reading) return
      out.push(it)
    })
  })
  return out
}

function clean(s, max) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, max || 120)
}

function buildRows(items) {
  const rows = []
  const seen = {}
  const seq = { N5: 0, N4: 0, N3: 0, N2: 0, N1: 0 }
  items.forEach(function (it) {
    const w = clean(it.word, 24), kana = clean(it.reading, 32)
    if (!w || !kana) return
    const key = w + '|' + kana
    if (seen[key]) return
    seen[key] = true
    const lv = clean(it.level, 4) || 'N5'
    seq[lv] = (seq[lv] || 0) + 1
    const id = (lv.toLowerCase() + '_' + String(seq[lv]).padStart(4, '0'))
    const ex = (it.examples || [])[0] || {}
    const ja = clean(ex.ja, 80)
    const en = clean(ex.en, MAX_EX_EN)
    const meaning = (it.meanings || []).map(function (m) { return clean(m, 36) }).filter(Boolean).slice(0, 2).join(' / ')
    // 列：id(短号) / word / kana / romaji / level / meaningEn / exJa / exEn
    // 早期版本 id 用 word|kana，中文字符 UTF-8 三字节，光 id 列就多占 100KB+；
    // 改成等级+序号后体积从 484KB 降到 ~380KB，主包余量更安全（id 不参与查询，只做去重）。
    rows.push([
      id, w, kana, clean(it.romaji, 28), lv,
      meaning, ja, en
    ])
  })
  return rows
}

function emit(rows) {
  const lines = []
  lines.push('// 日语扩充词库（由 tools/build-jlpt-words.js 从 OpenJLPT CC BY-SA 4.0 生成）')
  lines.push('// 来源：github.com/evanclan/OpenJLPT（CC BY-SA 4.0），使用了 JMdict/KANJIDIC2（EDRDG）、')
  lines.push('// Jonathan Waller JLPT 列表、Tatoeba 例句。保留原许可与署名；衍生数据同样按 CC BY-SA 4.0 共享。')
  lines.push('// 只取事实字段；meaningEn 是英文原义，没有伪造中文释义。')
  lines.push('const K = ["id","word","kana","romaji","level","meaningEn","exJa","exEn"]')
  lines.push('const R = [')
  rows.forEach(function (r, i) {
    lines.push('  ' + JSON.stringify(r) + (i === rows.length - 1 ? '' : ','))
  })
  lines.push(']')
  lines.push('const byId = {}')
  lines.push('R.forEach(function (r) { byId[r[0]] = r })')
  lines.push('module.exports = { rows: byId, list: R, size: R.length }')
  lines.push('')
  return lines.join('\n')
}

function check() {
  const text = fs.readFileSync(OUT, 'utf8')
  const mod = require(OUT)
  if (!(mod.size > 800)) throw new Error('条目数太少：' + mod.size)
  if (!Array.isArray(mod.list) || mod.list.length !== mod.size) throw new Error('list 与 size 不一致')
  const bad = mod.list.filter(function (r) { return r.length !== 8 || !r[1] || !r[2] })
  if (bad.length) throw new Error('字段不全：' + bad.length)
  const ex = mod.list.filter(function (r) { return r[6] && r[7] }).length
  console.log('CHECK 日语扩充 OK：' + mod.size + ' 条 / ' + ex + ' 条带例句 / ' + Math.round(Buffer.byteLength(text) / 1024) + 'KB')
}

function main() {
  if (ARGS[0] === '--check') { check(); return }
  const items = loadSrc()
  const rows = buildRows(items)
  fs.writeFileSync(OUT, emit(rows))
  console.log('WROTE ' + OUT + '：' + rows.length + ' 条')
  check()
}

main()
