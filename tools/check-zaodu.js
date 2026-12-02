// 英语早读单文件工具的检查：node tools/check-zaodu.js
//
// 两件事：
// 1. 静态检查产物 —— 真的只有一个文件（没有外链 CSS/JS）、词表内联、发音用的是
//    有道 type=1 + en-GB 兜底、音标长音符有清理、短语读 5 遍。
// 2. 用最小 DOM 桩把页面脚本真跑一遍 —— 只做静态检查挡不住「getElementById 写错 id」
//    这类错误（第三十四轮白屏就是这么漏过去的）。桩里 innerHTML 赋值会清空子节点，
//    跟真浏览器一致，否则「切单元后顶部标签重复」这种 bug 会被掩盖。
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const root = path.join(__dirname, '..')
const htmlPath = path.join(root, 'deploy', 'zaodu', 'zaodu.html')
const tplPath = path.join(__dirname, 'zaodu-template.html')

const fails = []
function ok(cond, msg) {
  if (cond) console.log('  ✓ ' + msg)
  else { fails.push(msg); console.log('  ✗ ' + msg) }
}

// ---------- 1. 产物存在且是单文件 ----------
console.log('一、产物')
if (!fs.existsSync(htmlPath)) {
  console.log('  ✗ 没有 deploy/zaodu/zaodu.html，先跑 node tools/build-zaodu.js')
  process.exit(1)
}
const html = fs.readFileSync(htmlPath, 'utf8')
const sizeKb = Math.round(html.length / 1024)
ok(sizeKb < 600, '单文件体积 ' + sizeKb + 'KB（<600KB，手机打开不费流量）')
ok(!/<script[^>]+src=/i.test(html), '没有外链 JS（双击就能打开）')
ok(!/<link[^>]+stylesheet/i.test(html), '没有外链 CSS')
ok(!/@import/i.test(html), '没有 CSS @import')
ok(/<meta name="viewport"/i.test(html), '有 viewport，手机上不会缩成桌面版')

// ---------- 2. 词表内联 ----------
console.log('二、词表')
const dm = /const DATA = (\{[\s\S]*?\});\nconst BUILT/.exec(html)
ok(!!dm, 'DATA 内联在页面里（运行时不查词接口）')
let data = null
try { data = dm ? JSON.parse(dm[1]) : null } catch (e) { fails.push('DATA 不是合法 JSON: ' + e.message) }
ok(!!data, 'DATA 是合法 JSON')
if (data) {
  ok(data.units.length >= 10, '单元 ' + data.units.length + ' 个')
  const words = []
  data.units.forEach(function (u) { (u.words || []).forEach(function (w) { words.push(w) }) })
  ok(words.length === data.total, '词数 ' + words.length + ' 与 total 一致')
  ok(words.length >= 300, '词表规模 ' + words.length + ' 个（够一个学期的早读）')
  const noIpa = words.filter(function (w) { return !w.ipa })
  const noZh = words.filter(function (w) { return !w.zh })
  const noPh = words.filter(function (w) { return !w.ph })
  ok(noIpa.length === 0, '每个词都有音标（缺 ' + noIpa.length + ' 个）')
  ok(noZh.length === 0, '每个词都有中文释义（缺 ' + noZh.length + ' 个）')
  ok(noPh.length === 0, '每个词都有短语（缺 ' + noPh.length + ' 个）')
  const badPos = words.filter(function (w) { return w.pos && !/^[a-z]+\.(\s*\/\s*[a-z]+\.)*$/.test(w.pos) })
  ok(badPos.length === 0, '词性都拆出来了（异常 ' + badPos.length + ' 个）')
  const dup = {}
  let dupN = 0
  words.forEach(function (w) { if (dup[w.w]) dupN++; dup[w.w] = 1 })
  ok(dupN === 0, '单元内没有重复词（重复 ' + dupN + ' 个）')
}

// ---------- 3. 发音与交互的硬要求 ----------
console.log('三、发音与交互')
ok(/dict\.youdao\.com\/dictvoice\?audio=/.test(html), '单词发音走有道 dictvoice')
ok(/&type=1/.test(html), '用 type=1（英音）')
ok(/u\.lang = 'en-GB'/.test(html), '有 en-GB 系统语音兜底')
ok(/replace\(\/ː\/g, ':'\)/.test(html), '长音符 ː 清理成冒号（避免中文字体渲染成方框）')
ok(/readPhrase\(5\)/.test(html), '短语点一下读 5 遍')
ok(/i < 5; i\+\+/.test(html), '自动早读里短语也是 5 遍')
ok(/localStorage/.test(html), '进度存在本机')
ok(/function parseImport/.test(html), '能导入自己的词表（拿到教材词表后直接贴）')
ok(/第 ' \+ w\.page \+ ' 页/.test(html), '导入时给了页码就显示页码')

// ---------- 4. 页面上的 id 与脚本里取的 id 对得上 ----------
// DOM 桩是按需造元素的，改坏一个 id 它也不会报错，所以这条必须静态查。
console.log('四、id 对得上')
const ids = {}
let mm
const idRe = /\sid="([^"]+)"/g
while ((mm = idRe.exec(html))) ids[mm[1]] = 1
const sm0 = /<script>([\s\S]*)<\/script>/.exec(html)
const used = {}
if (sm0) {
  const u1 = /\$\('([^']+)'\)/g
  while ((mm = u1.exec(sm0[1]))) used[mm[1]] = 1
  const u2 = /getElementById\('([^']+)'\)/g
  while ((mm = u2.exec(sm0[1]))) used[mm[1]] = 1
}
const missing = Object.keys(used).filter(function (k) { return !ids[k] })
ok(missing.length === 0, '脚本取的 id 都在 HTML 里（缺：' + (missing.join(',') || '无') + '）')
const unusedIds = Object.keys(ids).filter(function (k) { return !used[k] })
ok(unusedIds.length === 0, 'HTML 里的 id 都被脚本用到（多余：' + (unusedIds.join(',') || '无') + '）')

// ---------- 5. 用 DOM 桩真跑一遍 ----------
console.log('五、真跑一遍')
const sm = sm0
ok(!!sm, '脚本块能取出来')
if (sm) {
  function El(id) {
    return {
      id: id, _tc: '', _html: '', hidden: false, value: '', style: {}, attrs: {},
      children: [], onclick: null, onkeydown: null,
      classList: {
        _s: {}, add: function (c) { this._s[c] = 1 }, remove: function (c) { delete this._s[c] },
        contains: function (c) { return !!this._s[c] }
      },
      get textContent() { return this._tc },
      set textContent(v) { this._tc = String(v) },
      get innerHTML() { return this._html },
      set innerHTML(v) { this._html = String(v); if (v === '') this.children = [] },
      setAttribute: function (k, v) { this.attrs[k] = String(v) },
      appendChild: function (c) { this.children.push(c) },
      addEventListener: function () {}
    }
  }
  const els = {}
  const store = {}
  const sandbox = {
    console: console,
    document: {
      getElementById: function (id) { if (!els[id]) els[id] = El(id); return els[id] },
      createElement: function (t) { return El(t) },
      addEventListener: function () {}
    },
    localStorage: {
      getItem: function (k) { return k in store ? store[k] : null },
      setItem: function (k, v) { store[k] = String(v) },
      removeItem: function (k) { delete store[k] }
    },
    window: {},
    Audio: function () { this.play = function () { return Promise.reject(new Error('no audio')) }; this.pause = function () {} },
    SpeechSynthesisUtterance: function () {},
    setTimeout: function () { return 0 },
    clearTimeout: function () {},
    Promise: Promise
  }
  sandbox.globalThis = sandbox
  try {
    vm.runInNewContext(sm[1], sandbox, { timeout: 5000 })
    ok(true, '脚本加载不报错')
    const g = function (id) { return sandbox.document.getElementById(id) }
    ok(/child/.test(g('word').textContent), '首屏渲染出第一个词（' + g('word').textContent + '）')
    ok(g('ipa').textContent.indexOf('/') === 0, '音标渲染出来了（' + g('ipa').textContent + '）')
    ok(g('zh').textContent.length > 0, '释义渲染出来了（' + g('zh').textContent + '）')
    ok(g('phrase').hidden === false, '短语行是显示的')
    const n0 = g('units').children.length
    g('next').onclick()
    const w2 = g('word').textContent
    ok(w2 !== 'child', '点下一个换词（' + w2 + '）')
    g('units').children[1].onclick()
    ok(g('units').children.length === n0, '切单元后顶部标签没变多（' + g('units').children.length + ' 个）')
    const last = g('units').children[g('units').children.length - 1]
    ok(/导入/.test(last.textContent), '「＋ 导入」始终在最后一个（' + last.textContent + '）')
    g('importText').value = 'apple | /ˈæpl/ | n. 苹果 | a red apple | 12\nbanana|n. 香蕉'
    g('importOk').onclick()
    ok(g('srcBadge').textContent === '自建词表', '导入后标签变成「自建词表」')
    ok(g('word').textContent === 'apple', '导入后停在第一个词（' + g('word').textContent + '）')
    ok(/第 12 页/.test(g('no').textContent), '页码显示出来了（' + g('no').textContent + '）')
    ok(/苹果/.test(g('zh').textContent), '导入的词释义对（' + g('zh').textContent + '）')
    g('next').onclick()
    ok(g('word').textContent === 'banana', '第二个词也进来了（' + g('word').textContent + '）')
    ok(!!store['zaodu.v1'], '进度落盘了')
  } catch (e) {
    fails.push('脚本运行出错: ' + e.message)
    console.log('  ✗ 脚本运行出错: ' + e.message)
  }
}

// ---------- 5. 模板与产物同步 ----------
console.log("六、模板")
ok(fs.existsSync(tplPath), '模板 tools/zaodu-template.html 在')
if (fs.existsSync(tplPath)) {
  const tpl = fs.readFileSync(tplPath, 'utf8')
  ok(tpl.indexOf('__DATA__') >= 0, '模板留着 __DATA__ 占位（build 脚本靠它注入）')
  ok(tpl.length < html.length, '产物比模板大（说明词表真注进去了）')
}

console.log('')
if (fails.length) {
  console.log('早读工具检查：' + fails.length + ' 项不通过')
  fails.slice(0, 10).forEach(function (f) { console.log('  - ' + f) })
  process.exit(1)
}
console.log('早读工具检查：全部通过')
