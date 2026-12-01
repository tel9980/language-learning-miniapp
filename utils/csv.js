// 导出 CSV（第二十六轮 S26-5）
//
// 背景：导出通道早就有了（复制到剪贴板 / 存成文件发给文件传输助手），但格式是 JSON ——
// 用户想拿 Excel 看一眼「哪些词错得多、什么时候到期」，得先想办法把 JSON 转成表格。
// 这里直接给一份 Excel 双击就能打开的 CSV。
//
// 两个坑必须处理：
//   1. Excel 打开无 BOM 的 UTF-8 会乱码 → 文本开头加 \ufeff；
//   2. 释义里有逗号、引号、换行（"v. 放弃；抛弃，舍弃"）→ 每个字段都按 RFC 4180 加引号转义。

const BOM = '\ufeff'

// 一个单元格：包双引号，内部的双引号翻倍
function cell(v) {
  const s = v == null ? '' : String(v)
  return '"' + s.replace(/"/g, '""') + '"'
}

function row(arr) {
  return arr.map(cell).join(',')
}

function dayOf(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const p = function (n) { return n < 10 ? '0' + n : String(n) }
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
}

// progress: { [id]: { level, reps, lapses, dueAt, leech, ... } }
// words: getWords(lang) 的结果
function wordsCsv(progress, words, langName) {
  const prog = progress || {}
  const list = words || []
  const lines = []
  lines.push(row([langName || '单词', '释义', '音标', '等级', '错次', '顽固词', '下次复习', '练过']))
  let n = 0
  list.forEach(function (w) {
    const p = prog[w.id]
    if (!p) return
    n += 1
    lines.push(row([
      w.word, w.meaning, w.phonetic || '', p.level || 0, p.lapses || 0,
      p.leech ? '是' : '', dayOf(p.dueAt), p.reps || 0
    ]))
  })
  return { text: BOM + lines.join('\r\n'), count: n }
}

module.exports = { BOM, cell, row, wordsCsv }
