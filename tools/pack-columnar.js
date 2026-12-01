// 词库/句子数据文件 → 列式编码（第二十四轮 S24-11）
//
// 为什么：原来的对象数组写法里，"id"/"word"/"meaning"/"example"/"category"…
// 这些键名在**每一行**都重复一遍。8 个数据文件合计多占 108KB，
// 而 setting.minified 不会 mangle 属性名，这些字节上传后照样存在、照样要下载。
// 改成「键名只写一次 + 值按行排」后实测省 110738B（36.8%），对外形状完全不变。
//
// 用法：node tools/pack-columnar.js         # 重写 8 个数据文件
//       node tools/pack-columnar.js --check # 只报告是否已是列式
//
// 幂等：已经是列式（文件里有 `const K = [`）的会跳过。
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const LANGS = ['en', 'ja', 'vi', 'ko']

function headerOf(src, marker) {
  const i = src.indexOf(marker)
  return i < 0 ? '' : src.slice(0, i)
}

function colsOf(rows) {
  const keys = Object.keys(rows[0] || {})
  rows.forEach(function (r) {
    const k = Object.keys(r)
    if (k.length !== keys.length || k.some(function (v, i) { return v !== keys[i] })) {
      throw new Error('字段不整齐，不能列式编码')
    }
  })
  return keys
}

function emit(K, R, tail) {
  const lines = []
  lines.push('const K = ' + JSON.stringify(K))
  lines.push('const R = [')
  R.forEach(function (row, i) {
    lines.push('  ' + JSON.stringify(row) + (i === R.length - 1 ? '' : ','))
  })
  lines.push(']')
  lines.push('')
  lines.push('// 把列式数据还原成对象数组：对外与旧的 `[{ id, word, ... }]` 逐字段相等，键序也一致')
  lines.push('function hydrate() {')
  lines.push('  const n = R.length, out = new Array(n)')
  lines.push('  for (let i = 0; i < n; i++) {')
  lines.push('    const r = R[i], o = {}')
  lines.push('    for (let j = 0; j < K.length; j++) o[K[j]] = r[j]')
  lines.push('    out[i] = o')
  lines.push('  }')
  lines.push('  return out')
  lines.push('}')
  lines.push('')
  return lines.join('\n') + tail
}

function packWords(lang, check) {
  const file = path.join(ROOT, 'utils/words.' + lang + '.js')
  const src = fs.readFileSync(file, 'utf8')
  if (src.indexOf('const K = [') >= 0) return { file, skipped: true }
  const mod = require(file)
  const rows = mod.words
  const K = colsOf(rows)
  const R = rows.map(function (r) { return K.map(function (k) { return r[k] }) })
  const head = headerOf(src, 'const words = [') ||
    ('// ' + lang + ' 词库（数据文件；由 utils/words.js 按语种懒加载）\n')
  const header = head +
    '// 列式编码（第二十四轮 S24-11）：键名只写一次，值按行排成数组。\n' +
    '// 旧的「每行都写一遍键名」写法在 8 个数据文件上合计多占 108KB。\n' +
    '// 对外仍是 { words: [...] }，hydrate 后与旧写法逐字段相等。\n'
  const out = header + emit(K, R, 'const words = hydrate()\n\nmodule.exports = { words }\n')
  if (!check) fs.writeFileSync(file, out)
  return { file, before: src.length, after: out.length }
}

function packSentences(lang, check) {
  const file = path.join(ROOT, 'utils/sentences.' + lang + '.js')
  const src = fs.readFileSync(file, 'utf8')
  if (src.indexOf('const K = [') >= 0) return { file, skipped: true }
  const mod = require(file)
  const rows = mod.sentences || []
  const K = colsOf(rows)
  const R = rows.map(function (r) { return K.map(function (k) { return r[k] }) })
  const head = headerOf(src, 'const sentences = [') ||
    ('// ' + lang + ' 口语素材：句子跟读 + 情景对话\n')
  const header = head +
    '// 句子用列式编码（第二十四轮 S24-11），对话条数少、结构嵌套，仍按对象写。\n' +
    '// 对外仍是 { sentences: [...], dialogues: [...] }。\n'
  const body = emit(K, R, 'const sentences = hydrate()\n\nconst dialogues = ' +
    JSON.stringify(mod.dialogues || [], null, 2) + '\n\nmodule.exports = { sentences, dialogues }\n')
  const out = header + body
  if (!check) fs.writeFileSync(file, out)
  return { file, before: src.length, after: out.length }
}

const check = process.argv.indexOf('--check') >= 0
let saved = 0
LANGS.forEach(function (l) {
  ;[packWords, packSentences].forEach(function (fn) {
    const r = fn(l, check)
    if (r.skipped) {
      console.log('skip ' + path.basename(r.file) + '（已是列式）')
      return
    }
    saved += r.before - r.after
    console.log(path.basename(r.file) + ' ' + r.before + 'B → ' + r.after + 'B  省 ' +
      (r.before - r.after) + 'B')
  })
})
console.log((check ? '[check] ' : '') + '合计省 ' + saved + 'B = ' + (saved / 1024).toFixed(1) + 'KB')
