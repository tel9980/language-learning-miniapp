// 全量校验：JSON 合法性、JS 语法、页面四件套、tabBar、主包/分包体积
//
// 用法：node tools/validate.js
//
// 微信开发者工具会做同样的事，但真机上传前的「主包超 2MB」「分包超 2MB」
// 这两条最好在本地就卡住——这类问题只在最后一步报错，很浪费时间。
const fs = require('fs')
const path = require('path')
const cp = require('child_process')

const root = path.join(__dirname, '..')
const bad = []

function walk(d, out) {
  fs.readdirSync(d).forEach(function (f) {
    if (f === 'node_modules' || f === '.git') return
    const p = path.join(d, f)
    if (fs.statSync(p).isDirectory()) walk(p, out)
    else if (/\.(json|js|wxml|wxss)$/.test(f)) out.push(p)
  })
  return out
}

const files = walk(root, [])
const rel = function (f) { return path.relative(root, f).replace(/\\/g, '/') }

// 1 JSON 合法性
const jsons = files.filter(function (f) { return f.endsWith('.json') })
jsons.forEach(function (f) {
  try { JSON.parse(fs.readFileSync(f, 'utf8')) } catch (e) { bad.push('JSON 非法: ' + rel(f) + ' — ' + e.message) }
})

// 2 JS 语法（tools/ 下是脚本，同样要过）
files.filter(function (f) { return f.endsWith('.js') }).forEach(function (f) {
  const r = cp.spawnSync('node', ['--check', f])
  if (r.status !== 0) bad.push('JS 语法: ' + rel(f))
})

const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'))

// 3 页面四件套（主包 + 每个分包）
function checkPages(pages, prefix, label) {
  pages.forEach(function (p) {
    const base = prefix ? prefix + '/' + p : p
    ;['js', 'json', 'wxml', 'wxss'].forEach(function (ext) {
      if (!fs.existsSync(path.join(root, base + '.' + ext))) bad.push('缺文件: ' + base + '.' + ext)
    })
  })
}
checkPages(app.pages || [], '', '主包')
const subs = app.subpackages || app.subPackages || []
subs.forEach(function (s) {
  if (!s.pages || !s.pages.length) bad.push('分包没有页面（微信要求分包必须有页面）: ' + s.root)
  checkPages(s.pages || [], s.root, s.root)
})

// 4 tabBar
const tab = (app.tabBar && app.tabBar.list ? app.tabBar.list : []).map(function (x) { return x.pagePath })
if (!tab.length) bad.push('tabBar 为空')

// 5 navigateTo 不能指向 tabBar 页面（要用 switchTab）
;(app.pages || []).forEach(function (p) {
  const f = path.join(root, p + '.js')
  if (!fs.existsSync(f)) return
  const src = fs.readFileSync(f, 'utf8')
  tab.forEach(function (t) {
    const re = new RegExp("navigateTo\\(\\{[^}]*url:\\s*['\"]/?" + t.replace(/\//g, '\\/') + "['\"]")
    if (re.test(src)) bad.push('navigateTo 指向 tabBar: ' + p + ' → ' + t)
  })
})

// 6 体积：主包排除 tools/tests/deploy、*.md、audio-src（音频源文件，发 CDN 不进包）、以及分包目录
const subRoots = subs.map(function (s) { return s.root.replace(/\/$/, '') + '/' })
function inSub(r) { return subRoots.some(function (s) { return r.indexOf(s) === 0 }) }
// 体积要算上 mp3 等二进制资源，所以单独走全量文件列表（files 只收四类文本）
function allFiles(d, out) {
  fs.readdirSync(d).forEach(function (f) {
    if (f === 'node_modules' || f === '.git') return
    const p = path.join(d, f)
    if (fs.statSync(p).isDirectory()) allFiles(p, out)
    else out.push(p)
  })
  return out
}
const everyFile = allFiles(root, [])
function kb(limitFilter) {
  let size = 0
  everyFile.forEach(function (f) {
    const r = rel(f)
    if (!limitFilter(r)) return
    size += fs.statSync(f).size
  })
  return size / 1024
}
const mainKb = kb(function (r) {
  if (/^(\.github|tools|tests|deploy|audio-src)\//.test(r)) return false   // .github 已在 packOptions.ignore 里排除
  if (r.endsWith('.md')) return false
  if (inSub(r)) return false
  return true
})
console.log('JSON ' + jsons.length + ' / JS ' + files.filter(function (f) { return f.endsWith('.js') }).length +
  ' / 页面 ' + (app.pages || []).length + ' + 分包页 ' +
  subs.reduce(function (a, s) { return a + (s.pages || []).length }, 0) + ' / tabBar ' + tab.length)
console.log('主包 ' + mainKb.toFixed(0) + 'KB（上限 2048KB）')
if (mainKb > 2048) bad.push('主包超过 2MB: ' + mainKb.toFixed(0) + 'KB')
subs.forEach(function (s) {
  const rootPrefix = s.root.replace(/\/$/, '') + '/'
  const size = kb(function (r) { return r.indexOf(rootPrefix) === 0 })
  console.log('分包 ' + s.root + ' ' + size.toFixed(0) + 'KB（单个上限 2048KB）')
  if (size > 2048) bad.push('分包超过 2MB: ' + s.root + ' = ' + size.toFixed(0) + 'KB')
})

// 5 发布产物与词库同步
// deploy/cf/worker.js 与 deploy/cf/data.json 是 .gitignore 的生成物（内联/复制了
// deploy/data.json），别人克隆下来没有，所以缺失就跳过；但只要在，版本号必须一致——
// 否则「跳过 build-worker.js 直接 push-worker.js」会把旧词库推到 Cloudflare 备用源。
// （2026-12-01 实测撞到过：cf/worker.js 里还是 2026-11-19 的 440 词，线上已是 828 词。）
let dataVersion = ''
try {
  dataVersion = JSON.parse(fs.readFileSync(path.join(root, 'deploy', 'data.json'), 'utf8')).version
} catch (e) {
  bad.push('deploy/data.json 读不出: ' + e.message)
}
if (dataVersion) {
  const cfData = path.join(root, 'deploy', 'cf', 'data.json')
  if (fs.existsSync(cfData)) {
    try {
      const v = JSON.parse(fs.readFileSync(cfData, 'utf8')).version
      if (v !== dataVersion) bad.push('deploy/cf/data.json 是 ' + v + '，落后 deploy/data.json 的 ' + dataVersion + '（跑 node deploy/cf/build-worker.js 或 bash deploy/cf/deploy.sh）')
    } catch (e) { bad.push('deploy/cf/data.json 非法: ' + e.message) }
  }
  const cfWorker = path.join(root, 'deploy', 'cf', 'worker.js')
  if (fs.existsSync(cfWorker)) {
    const m = /const VERSION = "([^"]+)"/.exec(fs.readFileSync(cfWorker, 'utf8'))
    if (!m) bad.push('deploy/cf/worker.js 里找不到 VERSION 常量')
    else if (m[1] !== dataVersion) bad.push('deploy/cf/worker.js 内联的是 ' + m[1] + '，落后 deploy/data.json 的 ' + dataVersion + '（跑 node deploy/cf/build-worker.js）')
    else console.log('CF 备用源 ' + m[1] + '（与 deploy/data.json 一致）')
  }
}

if (bad.length) {
  console.log('❌ 问题:')
  bad.forEach(function (b) { console.log(' - ' + b) })
  process.exit(1)
}
console.log('✅ 全量校验通过')
