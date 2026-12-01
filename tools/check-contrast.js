// 对比度守门（第十九轮）。
//
// 起因：第十八轮我一次补了 46 处深色规则，检查标准只是「有没有 .theme-dark 规则」，
// 结果漏掉了「补了底没补字」——口语页 .theme-dark .tab.on 把背景改成 #4A6CF7，
// 字色还是 #4A6CF7，蓝底蓝字，对比度 1.00，那三个 tab 上的字完全消失。
// 这类问题肉眼在浅色下永远发现不了，只能靠算。
//
// 所以这里做两件事：
//   1. 把「深色规则给了背景 → 前景必须在这个底色上看得见」变成一次断言；
//   2. 顺手把浅色下的文字对比度也过一遍（品牌蓝 4.39、灰字 3.06 都不达 AA 的 4.5）。
//
// 阈值按 WCAG 2.1：
//   - 正文（<18pt / <14pt 粗）要 4.5
//   - 大字（≥18pt 或 ≥14pt 粗）与图形/控件要 3.0
// 第二十四轮收尾把存量 51 处 3.0–4.5 全收到了 4.5 以上（改令牌 + 收口硬编码色），
// 于是现在 4.5 也成了硬线：低于 4.5 直接算失败，别再往回攒。
// 装饰性元素（开关滑块、进度条填充、头像底）不承载文字，白名单跳过。
//
// 第二十四轮顺手修了这个工具自己的两个洞：
//   1) 只读第一个 page{} 块，而设计令牌在第二个 → 所有 var(--x) 都退到兜底值，
//      报出来的数字是兜底色算的；
//   2) 只按选择器建索引，不同页面的同名类（.share-btn / .play-btn）互相覆盖，
//      stats 页的 .share-btn 顶着 share 页的名字受检，真问题被藏住。
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')

// 装饰性选择器：不承载文字，跳过
const DECOR = /\.(dot|knob|avatar|icon|track|line|divider|bar|fill|mask|shadow|overlay|badge-dot|ring|circle|thumb|handle|indicator|spinner|star|emoji|scene-picker|cat-picker|filter-picker)$/

// 白字、自己没有底色，但父容器是渐变/图片底（父容器本身就算不了对比度）。
// 不豁免的话会被当成「白底白字 1.00」报假失败——它其实压在 .face.front 的渐变上。
const ON_UNCOMPUTABLE_PARENT = /^\.kid-art-hint$/

function parseHex(v) {
  if (!v) return null
  const m = /^#([0-9a-fA-F]{3,8})\b/.exec(v.trim())
  if (!m) return null
  let h = m[1]
  if (h.length === 3) h = h.split('').map(function (c) { return c + c }).join('')
  if (h.length !== 6) return null
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

function luminance(c) {
  function f(x) { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4) }
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2])
}

function contrast(a, b) {
  const la = luminance(a), lb = luminance(b)
  const hi = Math.max(la, lb), lo = Math.min(la, lb)
  return (hi + 0.05) / (lo + 0.05)
}

function cssFiles() {
  const out = ['app.wxss']
  const pagesDir = path.join(ROOT, 'pages')
  fs.readdirSync(pagesDir).forEach(function (d) {
    const f = 'pages/' + d + '/' + d + '.wxss'
    if (fs.existsSync(path.join(ROOT, f))) out.push(f)
  })
  return out
}

// 从 app.wxss 读变量真值，不在工具里另抄一份（抄一份就会和样式漂移）
function readVars(src) {
  const vars = { light: {}, dark: {} }
  function grab(block, bucket) {
    const re = /--([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,6})/g
    let m
    while ((m = re.exec(block))) bucket[m[1]] = parseHex(m[2])
  }
  // app.wxss 里有**两个** page{} 块：第一个放背景/字体，第二个才放设计令牌。
  // 早先这里只取第一个（exec 不带 g），于是所有 var(--x) 都退到各自的兜底值，
  // 报出来的偏淡数字其实是兜底色算的（.btn-share 报 3.89 就是拿 #4A6CF7 算的）。
  // 现在把每个 page{} / .theme-dark{} 块都并进来。
  const pageRe = /(?:^|\n)page\s*\{([\s\S]*?)\}/g
  let pm
  while ((pm = pageRe.exec(src))) grab(pm[1], vars.light)
  const darkRe = /\.theme-dark\s*\{([\s\S]*?)\}/g
  let dm
  while ((dm = darkRe.exec(src))) grab(dm[1], vars.dark)
  // 深色没覆盖的变量沿用浅色
  Object.keys(vars.light).forEach(function (k) {
    if (!vars.dark[k]) vars.dark[k] = vars.light[k]
  })
  return vars
}

// 把 var(--x) 换成实际色值；支持 var(--x, #fff) 的兜底
function resolveColor(val, vars) {
  if (!val) return null
  const v = val.trim()
  const m = /^var\(\s*--([a-z0-9-]+)\s*(?:,\s*([^)]+))?\)$/i.exec(v)
  if (m) {
    const hit = vars[m[1]]
    if (hit) return hit
    return parseHex(m[2] || '')
  }
  return parseHex(v)
}

function parseRules(src) {
  const out = []
  const clean = src.replace(/\/\*[\s\S]*?\*\//g, '')
  const re = /([^{}]+)\{([^{}]*)\}/g
  let m
  while ((m = re.exec(clean))) {
    const decls = {}
    m[2].split(';').forEach(function (d) {
      const i = d.indexOf(':')
      if (i < 0) return
      const k = d.slice(0, i).trim().toLowerCase()
      const v = d.slice(i + 1).trim()
      if (k) decls[k] = v
    })
    m[1].split(',').forEach(function (raw) {
      const sel = raw.trim().replace(/\s+/g, ' ')
      if (!sel || /^@/.test(sel)) return
      out.push({ sel: sel, decls: decls })
    })
  }
  return out
}

function buildIndex(files) {
  const idx = {}
  files.forEach(function (f) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8')
    function slot(sel) {
      // 按「文件 + 选择器」建键：不同页面常有同名类（.share-btn / .play-btn /
      // .mode-tab.active），早先只按选择器建键，后读的文件会把前一个覆盖掉，
      // 于是 stats 页的 .share-btn 顶着 share 页的名字去检查，真问题被藏住。
      const key = f + '|' + sel
      return idx[key] || (idx[key] = { file: f, sel: sel, light: {}, dark: null })
    }
    parseRules(src).forEach(function (r) {
      // .theme-dark .x 这条规则要挂到 .x 身上去，否则它只会成为一个独立的、
      // 谁也对不上的选择器（第一版就是这么写的，结果深色检查永远 0 命中）
      if (r.sel.indexOf('.theme-dark ') === 0) {
        const cur = slot(r.sel.slice('.theme-dark '.length))
        cur.dark = Object.assign(cur.dark || {}, r.decls)
        return
      }
      Object.assign(slot(r.sel).light, r.decls)
    })
  })
  return idx
}

// 只认纯色底：渐变 / 图片算不了对比度，返回 null 跳过（不是放水——
// .hero / .front 那种渐变卡上的白字本来就在深色端，肉眼可见）
function rawBg(decls) {
  if (!decls) return null
  const v = decls['background-color'] || decls['background'] || null
  return v ? v.trim() : null
}

function bgOf(decls) {
  const t = rawBg(decls)
  if (!t) return null
  if (/gradient|url\(|image/i.test(t)) return null
  return t
}

// 渐变 / 图片底：算不出对比度，整条跳过（不是放水 —— .hero / .front 的白字
// 压在 #4A6CF7→#6E8BFF 的渐变上，肉眼很清楚，只是没法用公式算）
function uncomputableBg(decls) {
  const t = rawBg(decls)
  return !!t && !bgOf(decls)
}

function isLight(hex) {
  if (!hex) return false
  return (hex[0] + hex[1] + hex[2]) / 3 > 190
}

// 主检查。返回 { checks, fail, warn, problems }
function check() {
  const files = cssFiles()
  const vars = readVars(fs.readFileSync(path.join(ROOT, 'app.wxss'), 'utf8'))
  const idx = buildIndex(files)
  const WHITE = parseHex('#FFFFFF')
  const LIGHT_BG = parseHex('#F5F7FB')
  const DARK_CARD = parseHex('#262D3D')
  const DARK_BG = parseHex('#1A1F2B')

  const problems = []
  let checks = 0, warn = 0

  Object.keys(idx).forEach(function (key) {
    const rec = idx[key]
    const sel = rec.sel
    if (sel.indexOf('.theme-dark') === 0) return
    if (sel === 'page' || sel === '.theme-dark') return
    if (DECOR.test(sel)) return
    if (ON_UNCOMPUTABLE_PARENT.test(sel)) return
    // 自己的底算不了（渐变）→ 跳过
    if (uncomputableBg(rec.light)) return
    // 白字但没有自己的底，而 .x.变体 里有背景 → 是彩色按钮，交给变体类各自看
    const lc = (rec.light.color || '').trim().toLowerCase()
    if ((lc === '#fff' || lc === '#ffffff') && !bgOf(rec.light)) {
      const hasVariantBg = Object.keys(idx).some(function (k2) {
        const r2 = idx[k2]
        return r2.file === rec.file && r2.sel.indexOf(sel + '.') === 0 && bgOf(r2.light)
      })
      if (hasVariantBg) return
    }
    const dk = rec.dark
    const lightColor = resolveColor(rec.light.color, vars.light)
    const darkColor = resolveColor((dk && dk.color) || rec.light.color, vars.dark)

    // ① 深色：只有「深色规则给了背景」才校验，那是「补了底」的地方
    const darkBgRaw = bgOf(dk)
    const darkBg = resolveColor(darkBgRaw, vars.dark)
    if (darkBg && darkColor) {
      checks++
      const r = contrast(darkBg, darkColor)
      if (r < 3.0) {
        problems.push({
          level: 'fail',
          where: rec.file,
          sel: sel,
          msg: '深色下看不清：底色 ' + darkBgRaw + ' 配字色 ' + ((dk && dk.color) || rec.light.color) + '，对比度 ' + r.toFixed(2) + '（要 ≥3.0）'
        })
      } else if (r < 4.5) {
        warn++
        problems.push({
          level: 'warn',
          where: rec.file,
          sel: sel,
          msg: '深色下偏淡：对比度 ' + r.toFixed(2) + '（正文要 ≥4.5）'
        })
      }
    }

    // ② 浅色：有色没底 → 按白底与浅底各算一次，取更差的
    if (lightColor) {
      let bgRaw = bgOf(rec.light)
      let bg = resolveColor(bgRaw, vars.light)
      const bases = bg ? [bg] : [WHITE, LIGHT_BG]
      checks++
      let worst = Infinity, worstBg = null, worstRaw = ''
      bases.forEach(function (b) {
        const r = contrast(b, lightColor)
        if (r < worst) { worst = r; worstBg = b; worstRaw = bgRaw || '#FFFFFF' }
      })
      if (worst < 3.0) {
        problems.push({
          level: 'fail',
          where: rec.file,
          sel: sel,
          msg: '浅色下看不清：底色 ' + worstRaw + ' 配字色 ' + (rec.light.color || '') + '，对比度 ' + worst.toFixed(2) + '（要 ≥3.0）'
        })
      } else if (worst < 4.5) {
        warn++
        problems.push({
          level: 'warn',
          where: rec.file,
          sel: sel,
          msg: '浅色下偏淡：对比度 ' + worst.toFixed(2) + '（正文要 ≥4.5）'
        })
      }
    }
  })

  const fail = problems.filter(function (p) { return p.level === 'fail' }).length
  return { checks: checks, fail: fail, warn: warn, problems: problems }
}

function report(res, opts) {
  const quiet = opts && opts.quiet
  const fails = res.problems.filter(function (p) { return p.level === 'fail' })
  const warns = res.problems.filter(function (p) { return p.level === 'warn' })
  if (fails.length) {
    console.log('❌ 对比度不足（< 3.0，用户会看不见）：')
    fails.forEach(function (p) {
      console.log('   ' + p.where + '  ' + p.sel + '\n     ' + p.msg)
    })
  }
  if (!quiet) {
    if (warns.length) {
      console.log('\n· 3.0–4.5 偏淡（正文要 4.5，逐步收）：' + warns.length + ' 处')
      warns.slice(0, 20).forEach(function (p) { console.log('   ' + p.where + '  ' + p.sel + '  ' + p.msg) })
      if (warns.length > 20) console.log('   …还有 ' + (warns.length - 20) + ' 处')
    }
    console.log('\n检查组合 ' + res.checks + ' · 失败 ' + res.fail + ' · 偏淡 ' + res.warn)
  }
  // 第二十四轮收尾后全库都到 4.5 了，于是把「3.0–4.5 偏淡」也算失败：
  // 门禁只卡 3.0 时，新加一个 4.3 的灰字照样能过，攒到几十处就是这么来的。
  const okAll = res.fail === 0 && res.warn === 0
  console.log(okAll
    ? '✅ 对比度全部达标（正文 ≥4.5、图形 ≥3.0），没有偏淡项'
    : (res.fail === 0
      ? '❌ 有 ' + res.warn + ' 处 3.0–4.5 的偏淡项（正文要 ≥4.5）'
      : '❌ 有 ' + res.fail + ' 处低于 3.0'))
  return okAll
}

if (require.main === module) {
  const ok = report(check(), { quiet: process.argv.indexOf('--quiet') >= 0 })
  process.exit(ok ? 0 : 1)
}

module.exports = { check, report, contrast, parseHex, parseRules, readVars, resolveColor, luminance }
