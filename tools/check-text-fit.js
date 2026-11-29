#!/usr/bin/env node
/**
 * 文字溢出检查：用真实字体度量算最坏情况，不靠肉眼。
 *
 * 为什么有这个工具
 * ----------------
 * 第十二轮发现「超大字号下 accommodation 顶出卡片」，是靠临时手算才算出来的：
 * 可用宽 606rpx，而 accommodation 在 97rpx 下要 744rpx。这类问题只会在
 * 「最大字号 + 最长单词」这个组合上出现，日常看开发工具根本看不见。手算一次
 * 就过去了，下次改字号又得重新算一遍——所以这里把它固化成可重复运行的检查。
 *
 * 思路参考 word-atlas 的 compose_cards.py：教学文字一律由确定性系统按真实
 * 字体 advance 排版，图片模型（或这里的 CSS）不许"差不多就行"。它用
 * PIL 的 textbbox 拿到真实度量做降字号；这里没有字体文件可用，所以用一张
 * Arial Bold 的 advance 表（每千分之一 em 的宽度）来估，并且**故意取偏宽的
 * 那一侧**：iOS 上英文实际落到 SF Pro，SF 比 Arial Bold 略窄，用 Arial Bold
 * 算是保守估计，算得下就一定放得下。
 *
 * 已核对：accommodation = 7.668em，与第十二轮手算的 7.67em 一致，说明表是对的。
 *
 * 用法
 * ----
 *   node tools/check-text-fit.js          # 打印对照表，有问题则退出码 1
 *   node tools/check-text-fit.js --quiet  # 只打印结论
 */
'use strict'

const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')

// 宽度表与判定函数都在 utils/text-fit.js —— **和页面用的是同一个函数**。
// 如果两边各算一套，就会出现「检查器说没事、真机上顶出去了」。
const textFit = require(path.join(ROOT, 'utils', 'text-fit.js'))
const charEm = textFit.charEm
const textWidth = textFit.textWidth
const WIDE = /[\u1100-\u115F\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/

// ------------------------------------------------------------------ 样式解析
/**
 * 把一份 wxss 解析成 [{ selector, decls: { 'font-size': 72, ... } }]。
 * 只关心 font-size / letter-spacing / overflow-wrap，其余忽略。
 */
function parseWxss(src) {
  const out = []
  const clean = src.replace(/\/\*[\s\S]*?\*\//g, '')
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m
  while ((m = re.exec(clean))) {
    const selector = m[1].trim().replace(/\s+/g, ' ')
    const body = m[2]
    const decls = {}
    const fsMatch = body.match(/font-size\s*:\s*([\d.]+)rpx/)
    if (fsMatch) decls['font-size'] = parseFloat(fsMatch[1])
    const lsMatch = body.match(/letter-spacing\s*:\s*(-?[\d.]+)rpx/)
    if (lsMatch) decls['letter-spacing'] = parseFloat(lsMatch[1])
    if (/overflow-wrap\s*:\s*break-word/.test(body)) decls['overflow-wrap'] = 'break-word'
    if (/word-break\s*:\s*break-all/.test(body)) decls['word-break'] = 'break-all'
    if (Object.keys(decls).length) out.push({ selector, decls })
  }
  return out
}

/** 在规则表里找「选择器完全等于 sel」的那条。 */
function ruleFor(rules, sel) {
  for (const r of rules) if (r.selector === sel) return r.decls
  return null
}

// ------------------------------------------------------------------ 检查项
/**
 * 每一项描述「一个渲染单词/短语的节点」：
 *  - page/pageCss：字号定义在哪（页面 wxss 给基准值）
 *  - sel / longSel：基础选择器与长文本变体
 *  - avail：这个节点真正可用的宽度（rpx）。来源写进 note，别让它变成魔法数。
 *  - wxml + longGuard：wxml 里必须出现的长文本类名（证明变体真的被用上）
 */
const SLOTS = [
  {
    key: 'learn.word',
    label: '学习页卡片大单词',
    pageCss: 'pages/learn/learn.wxss',
    wxml: 'pages/learn/learn.wxml',
    sel: '.word',
    longSel: '.word.long',
    // 判定用 utils/text-fit.js 的 learnNeedsSmall()，页面里必须真的用它
    needsSmall: 'learnNeedsSmall',
    wxmlFlag: /\{\{longWord \? 'long' : ''\}\}/,
    // 750 - .container padding 32×2 - .face padding 40×2 = 606rpx
    avail: 606,
    note: '750 − 容器 64 − 卡片 80',
    data: 'words'
  },
  {
    key: 'speak.stage-word',
    label: '口语页大单词',
    pageCss: 'pages/speak/speak.wxss',
    wxml: 'pages/speak/speak.wxml',
    sel: '.stage-word',
    longSel: '.stage-word.long',
    needsSmall: 'speakNeedsSmall',
    // 句子/对话 track 的 current.word 是整句，必须带 track==='word' 守卫
    wxmlFlag: /track==='word' && longWord \? 'long' : ''/,
    // 750 - .container padding 32×2 - .stage padding 0（.stage 只做上下留白）
    avail: 686,
    note: '750 − 容器 64',
    data: 'words'
  },
  {
    key: 'wrong.review-word',
    label: '错词本大单词',
    pageCss: 'pages/wrong/wrong.wxss',
    wxml: 'pages/wrong/wrong.wxml',
    sel: '.review-word',
    longSel: null,
    needsSmall: null,
    // 750 - .container padding 24×2 - .review-card padding 32×2 = 638rpx
    avail: 638,
    note: '750 − 容器 48 − 卡片 64',
    data: 'words'
  },
  {
    key: 'learn.word-small',
    label: '学习页翻面小单词',
    pageCss: 'pages/learn/learn.wxss',
    wxml: 'pages/learn/learn.wxml',
    sel: '.word-small',
    longSel: null,
    needsSmall: null,
    avail: 606,
    note: '同学习页卡片',
    data: 'words'
  }
]

// .flashcard 固定 640rpx 高，.face padding 40rpx 上下各一份 → 内容区只有 560rpx
const CARD_INNER_H = 640 - 80

const THEMES = [
  { key: 'default', cls: null, label: '正常' },
  { key: 'sm', cls: '.theme-sm', label: '小' },
  { key: 'lg', cls: '.theme-lg', label: '大' },
  { key: 'xl', cls: '.theme-xl', label: '超大' },
  { key: 'kid', cls: '.theme-kid', label: '儿童' }
]

// ------------------------------------------------------- 学习页卡片背面高度
/**
 * 学习页的卡片是**固定高度**（.flashcard height: 640rpx，.face padding 40rpx），
 * 所以背面文字一多不会"撑高卡片"，而是直接漫出白色圆角矩形、压到下面的按钮上。
 * 这里按真实换行逐段累加高度，跟 560rpx 的内容区比。
 *
 * 字段顺序与 pages/learn/learn.wxml:24-31 一致。
 */
const BACK_FIELDS = [
  { key: 'word', cls: '.word-small', text: 'word', lh: 1.2 },
  { key: 'meaning', cls: '.meaning', text: 'meaning', lh: 1.2, marginTop: 24 },
  { key: 'divider', cls: '.divider', fixed: 4, marginTop: 32, marginBottom: 32 },
  { key: 'example', cls: '.example', text: 'example', lh: 1.6 },
  { key: 'exampleCn', cls: '.example-cn', text: 'exampleCn', lh: 1.6, marginTop: 12 },
  { key: 'extraTop', cls: '.extra', fixed: 0, marginTop: 20 },
  { key: 'col', cls: '.col', text: 'col', lh: 1.2, paddingY: 6 },
  { key: 'ex2', cls: '.ex2', text: 'ex2', lh: 1.5, marginTop: 16 },
  { key: 'ex2c', cls: '.ex2-cn', text: 'ex2c', lh: 1.5, marginTop: 6 }
]

/** 按词断行（拉丁）／按字断行（CJK），返回行数与每行宽度。 */
function wrapLines(text, size, spacing, maxW) {
  const t = String(text || '')
  if (!t) return { lines: 0, widths: [] }
  // 中文/日文按字断，英文按空格断；混合时逐字符累积并优先在空格处断
  const tokens = []
  let buf = ''
  for (const ch of t) {
    if (WIDE.test(ch)) {
      if (buf) { tokens.push(buf); buf = '' }
      tokens.push(ch)
    } else if (ch === ' ') {
      buf += ch
      tokens.push(buf)
      buf = ''
    } else {
      buf += ch
    }
  }
  if (buf) tokens.push(buf)

  const widths = []
  let cur = ''
  for (const tk of tokens) {
    const cand = cur + tk
    if (cur && textWidth(cand.trim(), size, spacing) > maxW) {
      widths.push(textWidth(cur.trim(), size, spacing))
      cur = tk
    } else {
      cur = cand
    }
  }
  if (cur.trim()) widths.push(textWidth(cur.trim(), size, spacing))
  return { lines: widths.length, widths }
}

function loadWords() {
  const out = []
  for (const lang of ['en', 'ja', 'vi', 'ko']) {
    const mod = require(path.join(ROOT, 'utils', `words.${lang}.js`))
    const arr = Array.isArray(mod) ? mod : mod.words || mod.default || []
    for (const w of arr) {
      if (w && w.word) out.push({ text: w.word, lang })
    }
  }
  return out
}

// ------------------------------------------------------------------ 主流程
function check() {
  const appRules = parseWxss(read('app.wxss'))
  const words = loadWords()

  const problems = []
  const rows = []

  for (const slot of SLOTS) {
    const pageRules = parseWxss(read(slot.pageCss))
    const base = ruleFor(pageRules, slot.sel) || {}
    if (base['font-size'] === undefined) {
      problems.push(`${slot.key}: 在 ${slot.pageCss} 里找不到 ${slot.sel} 的 font-size`)
      continue
    }
    const longBase = slot.longSel ? ruleFor(pageRules, slot.longSel) || {} : {}
    const wrapOk = base['overflow-wrap'] === 'break-word' || base['word-break'] === 'break-all'

    // 长文本变体必须在 wxml 里真的被用上，否则等于没有
    if (slot.longSel && slot.wxmlFlag) {
      const wxml = read(slot.wxml)
      if (!slot.wxmlFlag.test(wxml)) {
        problems.push(`${slot.key}: ${slot.wxml} 里没有按要求挂 'long' 变体（正则 ${slot.wxmlFlag}）`)
      }
    } else if (!slot.longSel && !wrapOk) {
      problems.push(`${slot.key}: 既没有长文本变体，也没有 overflow-wrap: break-word`)
    }

    for (const theme of THEMES) {
      const themeSel = theme.cls ? `${theme.cls} ${slot.sel}` : null
      const themeDecl = themeSel ? ruleFor(appRules, themeSel) : null
      const size = (themeDecl && themeDecl['font-size']) || base['font-size']
      const ls = (themeDecl && themeDecl['letter-spacing'] !== undefined)
        ? themeDecl['letter-spacing']
        : base['letter-spacing']

      let sizeLong = size
      let lsLong = ls
      if (slot.longSel) {
        const longThemeSel = theme.cls ? `${theme.cls} ${slot.longSel}` : null
        const longThemeDecl = longThemeSel ? ruleFor(appRules, longThemeSel) : null
        sizeLong = (longThemeDecl && longThemeDecl['font-size']) || longBase['font-size'] || size
        lsLong = (longThemeDecl && longThemeDecl['letter-spacing'] !== undefined)
          ? longThemeDecl['letter-spacing']
          : (longBase['letter-spacing'] !== undefined ? longBase['letter-spacing'] : ls)
      }

      // 逐个词算：超过 10 个字符且该槽位有 long 变体时，用 long 字号。
      // 判"溢出"看的是**最长不可断片段**（越南语 "rất vui được gặp bạn" 这种
      // 含空格的短语可以在空格处折行，不算溢出）；整段占几行另外报出来。
      let worst = null
      let overflow = 0
      for (const w of words) {
        const isLong = slot.longSel && slot.needsSmall ? textFit[slot.needsSmall](w.text) : false
        const px = isLong ? sizeLong : size
        const spacing = isLong ? lsLong : ls
        for (const tk of String(w.text).split(/[\s\-–—/]+/)) {
          if (!tk) continue
          const width = textWidth(tk, px, spacing)
          if (!worst || width > worst.width) worst = { text: tk, width, px }
          if (width > slot.avail) overflow++
        }
      }

      rows.push({
        key: slot.key,
        label: slot.label,
        theme: theme.label,
        size,
        sizeLong,
        avail: slot.avail,
        worst: worst.text,
        worstWidth: Math.round(worst.width),
        ratio: worst.width / slot.avail,
        overflow
      })

      if (overflow > 0) {
        problems.push(
          `${slot.key} @ ${theme.label}字号: ${overflow} 个词超出可用宽 ` +
          `${slot.avail}rpx（最宽 ${worst.text} = ${Math.round(worst.width)}rpx @ ${worst.px}rpx）`
        )
      }
    }
  }

  // ---------------------------------------------------- 学习页卡片背面高度预算
  const learnRules = parseWxss(read('pages/learn/learn.wxss'))
  const heightRows = []

  // 四语种全量：日语的释义/例句字段里也有中文，越南语的例句是长句子，
  // 只测英语会漏掉最挤的那一条。
  const allWords = (() => {
    const out = []
    for (const lang of ['en', 'ja', 'vi', 'ko']) {
      const mod = require(path.join(ROOT, 'utils', `words.${lang}.js`))
      const arr = Array.isArray(mod) ? mod : mod.words || mod.default || []
      for (const w of arr) if (w && w.word) out.push(w)
    }
    return out
  })()

  for (const theme of THEMES) {
    let worstWord = null
    for (const w of allWords) {
      let total = 0
      let extraLines = 0
      for (const f of BACK_FIELDS) {
        const pageDecl = ruleFor(learnRules, f.cls) || {}
        const themeSel = theme.cls ? `${theme.cls} ${f.cls}` : null
        const themeDecl = themeSel ? ruleFor(appRules, themeSel) : null
        const size = (themeDecl && themeDecl['font-size']) || pageDecl['font-size'] || 0
        const spacing = pageDecl['letter-spacing']
        total += (f.marginTop || 0) + (f.marginBottom || 0) + (f.paddingY || 0) * 2
        if (f.fixed !== undefined) {
          total += f.fixed
          continue
        }
        const text = w[f.text]
        if (!text) continue
        const lh = f.lh || 1.2
        const { lines } = wrapLines(text, size, spacing, 606)
        total += lines * size * lh
        if (lines > 1) extraLines += lines - 1
      }
      if (!worstWord || total > worstWord.total) worstWord = { word: w.word, total, extraLines }
    }
    heightRows.push({ theme: theme.label, ...worstWord })
    if (worstWord.total > CARD_INNER_H) {
      problems.push(
        `学习页卡片背面 @ ${theme.label}字号: 最高 ${Math.round(worstWord.total)}rpx，` +
        `超出卡片内容区 ${CARD_INNER_H}rpx（${worstWord.word}，多出 ${Math.round(worstWord.total - CARD_INNER_H)}rpx）`
      )
    }
  }

  return { rows, heightRows, problems }
}

function report(rows, heightRows) {
  {
    const pad = (s, n) => String(s).padEnd(n, ' ')
    const padL = (s, n) => String(s).padStart(n, ' ')
    console.log('文字溢出检查（用 Arial Bold advance 估宽，SF Pro 更窄，属保守估计）')
    console.log('')
    console.log(pad('节点', 26) + pad('字号', 8) + padL('可用宽', 8) + padL('最宽', 8) + padL('占比', 8) + '  最宽的词')
    for (const r of rows) {
      const sized = r.sizeLong !== r.size ? `${r.size}/${r.sizeLong}` : String(r.size)
      console.log(
        pad(r.label + '·' + r.theme, 26) + pad(sized, 8) +
        padL(r.avail, 8) + padL(r.worstWidth, 8) +
        padL(Math.round(r.ratio * 100) + '%', 8) + '  ' + r.worst
      )
    }
    console.log('')
    console.log('（像 56/74 这样写的是「正常字号/长单词字号」）')
    console.log('')

    // 背面高度：卡片是固定高，字大了不会撑高卡片，只会漫出去压到按钮
    console.log('学习页卡片背面高度（.flashcard 640rpx − .face padding 80rpx = ' + CARD_INNER_H + 'rpx 可用）')
    console.log(pad('字号档', 12) + padL('内容高', 10) + padL('余量', 10) + '  最挤的词')
    for (const r of heightRows) {
      const left = CARD_INNER_H - r.total
      console.log(
        pad(r.theme, 12) + padL(Math.round(r.total), 10) +
        padL((left >= 0 ? '+' : '') + Math.round(left), 10) + '  ' + r.word
      )
    }
    console.log('')
  }
}

function main() {
  const quiet = process.argv.includes('--quiet')
  const res = check()
  if (!quiet) report(res.rows, res.heightRows)
  if (res.problems.length) {
    console.log('❌ 有 ' + res.problems.length + ' 个问题：')
    for (const p of res.problems) console.log('  - ' + p)
    process.exitCode = 1
    return
  }
  console.log('✅ 文字溢出检查通过：' + SLOTS.length + ' 个节点 × ' + THEMES.length + ' 档字号，最坏情况都放得下')
}

if (require.main === module) main()

module.exports = { check, textWidth, parseWxss, SLOTS, THEMES, charEm }
