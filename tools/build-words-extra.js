// 英语词库「增强信息」生成器
//
// 数据来源：TypeWords（github.com/zyronon/TypeWords，GPL-3.0）的 CET4_T.json。
// 只取**可核实的事实字段**：
//   - us   美式音标（仅当与项目现有英式音标不同才收， IPA 是事实，不受著作权保护）
//   - root 词根/词源词（仅当与词形是「完全相同 / 一方包含另一方」才收 —— 见下）
//   - fam  同根词（词形 + 词性，方便联想记忆）
//
// 【为什么不收 etymology 中文长文】
// TypeWords 的 etymology[].d 是从第三方词典搬来的中文词源故事，质量参差、
// 且中文表述可能有著作权/再分发限制；本项目是上架小程序，只收事实数据更稳。
//
// 【为什么 root 要过滤】
// 实测 CET4_T.json 里 relWords.root 有相当比例是错的：
//   ability → background、agenda → bath、anxiety → assassin …
// 用「词形互为子串」这道闸过滤后，保留 210 个精确匹配 + 28 个包含匹配，
// 剔掉 59 个明显跑偏的，宁缺毋滥。
//
// 用法：
//   node tools/build-words-extra.js <CET4_T.json 路径>   # 生成 utils/words-extra.en.js
//   node tools/build-words-extra.js --check               # 只校验已生成文件
//
// 生成物 `utils/words-extra.en.js` 是要提交进仓库的；本脚本只是保证可复现、可审计。
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const OUT = path.join(ROOT, 'utils', 'words-extra.en.js')
const SRC_ARG = process.argv[2]

// 词形是否算「同根」：完全相同，或一方是另一方的一部分（大小写不敏感）
function rootOk(word, root) {
  if (!root) return false
  const a = String(word).toLowerCase()
  const b = String(root).toLowerCase()
  return a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0
}

function famLine(rels) {
  if (!Array.isArray(rels)) return ''
  const parts = []
  rels.forEach(function (r) {
    const pos = String(r.pos || '').replace(/[.．]$/, '').trim()
    const forms = (r.words || []).map(function (x) { return x.c }).filter(Boolean).slice(0, 3)
    if (!forms.length) return
    parts.push(forms.join('/') + (pos ? '（' + pos + '）' : ''))
  })
  return parts.slice(0, 4).join(' · ')
}

function loadSrc() {
  if (!SRC_ARG || SRC_ARG.charAt(0) === '-') {
    console.error('用法：node tools/build-words-extra.js <CET4_T.json 路径>')
    process.exit(1)
  }
  try {
    const d = JSON.parse(fs.readFileSync(SRC_ARG, 'utf8'))
    if (!Array.isArray(d)) throw new Error('不是数组')
    return d
  } catch (e) {
    console.error('读不到词库 JSON：' + SRC_ARG + '（' + e.message + '）')
    process.exit(1)
  }
}

function buildRows(src, words) {
  const map = {}
  src.forEach(function (e) { map[String(e.word || '').toLowerCase()] = e })
  const rows = []
  words.forEach(function (w) {
    const t = map[String(w.word || '').toLowerCase()]
    if (!t) return
    const us = (t.phonetic1 && t.phonetic0 !== t.phonetic1) ? String(t.phonetic1) : ''
    const rawRoot = (t.relWords && t.relWords.root) || ''
    const root = rootOk(w.word, rawRoot) ? rawRoot : ''
    const fam = root ? famLine(t.relWords && t.relWords.rels) : ''
    if (!us && !root && !fam) return
    rows.push([w.id, us, root, fam])
  })
  return rows
}

function emit(rows) {
  const lines = []
  lines.push('// 英语词库增强信息（由 tools/build-words-extra.js 从 TypeWords CET4_T.json 生成）')
  lines.push('// 来源：github.com/zyronon/TypeWords（GPL-3.0），只取可核实事实字段：')
  lines.push('//       us 美式音标 / root 词根（仅保留与词形精确或包含匹配的）/ fam 同根词。')
  lines.push('// 不含中文词源长文（质量参差 + 再分发风险）。列式编码与 words.en.js 一致。')
  lines.push('const K = ["id","us","root","fam"]')
  lines.push('const R = [')
  rows.forEach(function (r, i) {
    lines.push('  ' + JSON.stringify(r) + (i === rows.length - 1 ? '' : ','))
  })
  lines.push(']')
  lines.push('')
  lines.push('function hydrate() {')
  lines.push('  const n = R.length, out = new Array(n)')
  lines.push('  for (let i = 0; i < n; i++) {')
  lines.push('    const r = R[i], o = {}')
  lines.push('    for (let j = 0; j < K.length; j++) o[K[j]] = r[j]')
  lines.push('    out[i] = o')
  lines.push('  }')
  lines.push('  return out')
  lines.push('}')
  lines.push('const byId = {}')
  lines.push('hydrate().forEach(function (e) { byId[e.id] = e })')
  lines.push('')
  lines.push('module.exports = { rows: byId, size: R.length }')
  lines.push('')
  return lines.join('\n')
}

function check() {
  const text = fs.readFileSync(OUT, 'utf8')
  const mod = require(OUT)
  const n = mod.size
  if (!/const K = \["id","us","root","fam"\]/.test(text)) throw new Error('列定义不对')
  if (!(n > 200 && n < 400)) throw new Error('条目数异常：' + n)
  // 逐条校验 root 与 fam 一致：有 fam 必有 root
  const bad = []
  Object.keys(mod.rows).forEach(function (id) {
    const e = mod.rows[id]
    if (e.fam && !e.root) bad.push(id + '（有同根词但无词根）')
    if (e.root && e.fam && e.fam.indexOf('undefined') >= 0) bad.push(id + '（同根词串含 undefined）')
  })
  if (bad.length) throw new Error('数据自检失败：' + bad.slice(0, 8).join('、'))
  console.log('CHECK 词库增强信息 OK：' + n + ' 条，' + Math.round(Buffer.byteLength(text) / 1024) + 'KB')
}

function main() {
  if (SRC_ARG === '--check') { check(); return }
  const src = loadSrc()
  const words = require(path.join(ROOT, 'utils', 'words.en.js')).words
  const rows = buildRows(src, words)
  const text = emit(rows)
  fs.writeFileSync(OUT, text)
  console.log('WROTE ' + OUT + '：' + rows.length + ' 条，' + Math.round(Buffer.byteLength(text) / 1024) + 'KB')
  check()
}

main()
