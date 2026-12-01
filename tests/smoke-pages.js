// 页面冒烟测试：把 17 个页面的 onLoad / onShow 真跑一遍。
//
// 为什么需要它：847 条单测里绝大多数是「读源码 + 正则断言」，能证明「代码里有这串字」，
// 但证明不了「这段代码跑得起来」。上一批（b78fd89）就出过一次事故——
// pages/today/today.js 用了 kidMode.allowedWords()，却漏了 require，
// 三处静态断言全部通过、CI 全绿，而用户点「今日待练」是白屏。
//
// 这个脚本用打桩的 wx 环境（未知 API 一律返回 noop）逐页 require + onLoad + onShow，
// 0.5 秒跑完 17 页，能把「少一行 require / 拼错方法名 / 拼错 data 字段」整类问题拦住。
//
// 单独运行：node tests/smoke-pages.js
// 跑测试时也会被 run-tests.js 调用（见 runSmoke()）。

const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const PAGES_DIR = path.join(ROOT, 'pages')

const noop = function () {}
const clone = function (v) { return JSON.parse(JSON.stringify(v)) }

// 造一份「什么都能调、调了不炸」的 wx 桩。
// 用 Proxy 兜底：页面里任何一个我没想到的 wx.xxx()，都不会因为不存在而抛错。
function makeWx(store) {
  const base = {
    getStorageInfoSync: function () { return { keys: Object.keys(store), currentSize: 1, limitSize: 10240 } },
    getStorageSync: function (k) { return store[k] === undefined ? '' : clone(store[k]) },
    setStorageSync: function (k, v) { store[k] = v },
    removeStorageSync: function (k) { delete store[k] },
    clearStorageSync: function () { Object.keys(store).forEach(function (k) { delete store[k] }) },
    getSystemInfoSync: function () {
      return { platform: 'devtools', pixelRatio: 2, SDKVersion: '3.5.0', windowWidth: 375, windowHeight: 667 }
    },
    getWindowInfo: function () { return { pixelRatio: 2, windowWidth: 375, windowHeight: 667 } },
    getDeviceInfo: function () { return { platform: 'devtools' } },
    getAppBaseInfo: function () { return { SDKVersion: '3.5.0' } },
    getCurrentPages: function () { return [] },
    getRealtimeLogManager: function () { return null },
    nextTick: function (f) { if (typeof f === 'function') f() },
    getNetworkType: function (o) { if (o && o.success) o.success({ networkType: 'wifi' }) },
    getRecorderManager: function () {
      return { start: noop, stop: noop, pause: noop, resume: noop, onStop: noop, onStart: noop, onError: noop, onFrameRecorded: noop }
    },
    getSetting: function (o) { if (o && o.success) o.success({ authSetting: {} }) },
    openSetting: function (o) { if (o && o.success) o.success({ authSetting: {} }) },
    getFileSystemManager: function () {
      return {
        readFile: function (o) { if (o && o.fail) o.fail({ errMsg: 'no file' }) },
        access: function (o) { if (o && o.fail) o.fail({ errMsg: 'no file' }) },
        stat: function (o) { if (o && o.fail) o.fail({ errMsg: 'no file' }) },
        unlink: function (o) { if (o && o.fail) o.fail({ errMsg: 'no file' }) },
        mkdir: function (o) { if (o && o.fail) o.fail({ errMsg: 'no dir' }) },
        writeFile: function (o) { if (o && o.fail) o.fail({ errMsg: 'no dir' }) },
        readdir: function (o) { if (o && o.success) o.success({ files: [] }) }
      }
    },
    // 录音大小：真机有 wx.getFileInfo，桩里缺了会让 recordings.fileSize 的 Promise
    // 永远不 resolve（Proxy 把未定义的 API 变成 noop，回调一个都不来）
    getFileInfo: function (o) { if (o && o.success) o.success({ size: 1024 }) },
    saveFile: function (o) { if (o && o.fail) o.fail({ errMsg: 'saveFile:fail' }) },
    getSavedFileList: function (o) { if (o && o.success) o.success({ fileList: [] }) },
    removeSavedFile: function (o) { if (o && o.fail) o.fail({ errMsg: 'rm:fail' }) },
    createInnerAudioContext: function () {
      return {
        play: noop, pause: noop, stop: noop, seek: noop, destroy: noop,
        onPlay: noop, onPause: noop, onStop: noop, onEnded: noop, onError: noop,
        onDuration: noop, onCanplay: noop, onWaiting: noop, onSeeking: noop
      }
    },
    // 统计页用来量 canvas 尺寸；返回一个什么都能链的对象
    createSelectorQuery: function () {
      const q = {
        select: function () { return q },
        selectAll: function () { return q },
        in: function () { return q },
        fields: function () { return q },
        boundingClientRect: function () { return q },
        exec: function (cb) { if (typeof cb === 'function') cb([null]) }
      }
      return q
    },
    createCanvasContext: function () {
      const c = {}
      ;['draw', 'fill', 'fillRect', 'clearRect', 'fillText', 'drawImage', 'setFillStyle',
        'setFontSize', 'setTextAlign', 'save', 'restore', 'beginPath', 'arc', 'closePath',
        'scale', 'translate', 'measureText'].forEach(function (k) {
        c[k] = function () { return { width: 10 } }
      })
      return c
    },
    canvasToTempFilePath: function (o) { if (o && o.success) o.success({ tempFilePath: 'wxfile://canvas.png' }) },
    request: function (o) { if (o && o.fail) o.fail({ errMsg: 'request:fail' }) },
    downloadFile: function (o) { if (o && o.fail) o.fail({ errMsg: 'downloadFile:fail' }) },
    showToast: noop, hideToast: noop, showLoading: noop, hideLoading: noop,
    showModal: noop, showActionSheet: noop,
    navigateTo: noop, navigateBack: noop, redirectTo: noop, switchTab: noop, reLaunch: noop,
    setNavigationBarTitle: noop, setNavigationBarColor: noop,
    setClipboardData: function (o) { if (o && o.success) o.success({}) },
    vibrateShort: noop, setInnerAudioOption: noop,
    login: function (o) { if (o && o.fail) o.fail({ errMsg: 'login:fail' }) },
    env: { USER_DATA_PATH: 'wxfile://usr' }
  }
  return new Proxy(base, {
    get: function (t, k) { return (k in t) ? t[k] : noop }
  })
}

// 从页面实例里把 behaviors.methods 合并进来（theme Behavior 提供 syncTheme 等）
function hydrate(def) {
  const inst = Object.assign({}, def)
  ;(def.behaviors || []).forEach(function (b) {
    const m = (b && b.methods) || {}
    Object.keys(m).forEach(function (k) { if (inst[k] === undefined) inst[k] = m[k] })
    if (!b) return
    Object.keys(b).forEach(function (k) {
      if (k !== 'data' && k !== 'methods' && inst[k] === undefined) inst[k] = b[k]
    })
  })
  // Behavior 里也可能带 data（theme 就带 themeClass/fontScale/darkMode/isKid）
  const dataSeed = {}
  ;(def.behaviors || []).forEach(function (b) {
    Object.keys((b && b.data) || {}).forEach(function (k) { dataSeed[k] = b.data[k] })
  })
  Object.keys(def.data || {}).forEach(function (k) { dataSeed[k] = def.data[k] })
  inst.data = clone(dataSeed)
  inst._dataSeedKeys = Object.keys(dataSeed)
  inst._setDataKeys = []
  inst.setData = function (patch, cb) {
    Object.keys(patch || {}).forEach(function (k) {
      inst._setDataKeys.push(k)
      inst.data[k] = patch[k]
    })
    if (typeof cb === 'function') cb()
  }
  return inst
}

/**
 * 跑全部页面。
 * @param {(cond:boolean,msg:string)=>void} ok 断言函数
 * @returns {{ok:number, pages:number, problems:string[]}}
 */
// 第三十四轮：以前 store 是空的 —— 页面里「有数据才走」的分支一条都没跑到
// （错词本列表、复习队列、句子进度、口语记录全在 if 里面）。
// 结果第三十三轮清理死导出时，wrong.js 里 `storage.INTERVALS` 被摘掉，
// 进错词本必抛 TypeError、整页白屏，而冒烟测试和 2243 条单测全绿。
// 这里撒一份最小但真实的数据，把「有数据的分支」也跑起来。
function seedStore(store, opts) {
  opts = opts || {}
  let shardIndexOf = function () { return 0 }
  try { shardIndexOf = require(path.join(ROOT, 'utils', 'progress-keys')).shardIndexOf } catch (e) {}
  const NS = '@p_default'
  const now = Date.now()
  const day = 86400000
  store['lp_profiles_v1'] = JSON.stringify([{ id: 'p_default', name: '我', mode: opts.kid ? 'kid' : 'adult', createdAt: 1 }])
  store['lp_profile_current_v1'] = 'p_default'
  store['lp_migrated_v1'] = '1'
  // opts.empty：连学习数据都不撒，专门跑「全新用户」的那一遍
  if (opts.empty) return
  // 一个错两次的词（错词本列表 + 重练队列都吃它）。
  // opts.heavy：300 个到期词 —— 分页、封顶、排序、批量清空这些都只在「多」的时候才出问题。
  const prog = {
    en_001: { level: 2, ef: 2.5, reps: 3, lapses: 2, intervalDays: 2, dueAt: now - day, at: now - day * 3 },
    en_002: { level: 5, ef: 2.5, reps: 6, lapses: 1, intervalDays: 15, dueAt: now + day, at: now - day }
  }
  const extraN = opts.heavy ? 300 : 0
  for (let i = 1; i <= extraN; i++) {
    const id = 'en_' + String(i).padStart(3, '0')
    if (prog[id]) continue
    prog[id] = { level: i % 9, ef: 2.5, reps: 3, lapses: i % 4 === 0 ? i % 3 + 1 : 0, intervalDays: 2, dueAt: now - day, at: now - day * 2 }
  }
  const shards = {}
  Object.keys(prog).forEach(function (id) {
    const k = shardIndexOf(id)
    shards[k] = shards[k] || {}
    shards[k][id] = prog[id]
  })
  Object.keys(shards).forEach(function (k) { store['lp_progress_v1_s' + k + NS] = JSON.stringify(shards[k]) })
  store['lp_stats_v1' + NS] = JSON.stringify({
    totalLearned: 2, totalReviews: 9, streak: 3, lastActive: '2026-12-01', firstDay: '2026-11-28', mastered: 0
  })
  store['lp_settings_v1' + NS] = JSON.stringify({ feedbackEnabled: true, guideSeen: true, knownIds: [], learnCat: '', dailyGoal: 20, lang: opts.lang || 'en', darkMode: opts.dark ? true : null })
  store['lp_daily_v1' + NS] = JSON.stringify({
    '2026-12-01': { learned: 2, reviewed: 2, correct: 2, total: 4 }
  })
  // 一条到期的句子（今日待办的句子行 + 口语页句子轨道）
  store['lp_sent_progress_v1' + NS] = JSON.stringify({
    st_s001: { level: 1, ef: 2.5, reps: 1, lapses: 0, intervalDays: 1, dueAt: now - day, at: now - day * 2 }
  })
  // 一条口语记录 + 一个重点条目（口语页、录音墙、统计页都读）
  store['lp_speak_records_v1' + NS] = JSON.stringify({
    st_s001: { best: 82, last: 78, count: 3, at: now - day }
  })
  store['lp_speak_focus_v1' + NS] = JSON.stringify({ st_s001: 2 })
  store['lp_speak_daily_v1' + NS] = JSON.stringify({ '2026-12-01': { count: 3, good: 1 } })
  store['lp_recordings_v1' + NS] = JSON.stringify([])
  store['lp_custom_items_v1' + NS] = JSON.stringify([])
}

function run(ok) {
  const saved = {
    wx: global.wx, getApp: global.getApp, App: global.App,
    Behavior: global.Behavior, Component: global.Component, Page: global.Page,
    setTimeout: global.setTimeout, setInterval: global.setInterval
  }
  // 页面里常见 setTimeout(() => this.play(), 300) 这种延迟动作。
  // 真让它 300ms 后触发，跑完 run() 之后 wx 已经还原，回调就会炸在测试框架里。
  // 所以把定时器收集起来，等所有页面都跑完、wx 还装着的时候再统一排空——
  // 这样既不会漏测「延迟动作」，也不会在测试结束后留一个野回调。
  const pending = []
  global.setTimeout = function (fn) { pending.push(fn); return pending.length }
  global.setInterval = function () { return 0 }
  const store = {}
  seedStore(store)
  let captured = null
  const problems = []
  let checked = 0

  global.wx = makeWx(store)
  global.getApp = function () { return { globalData: {} } }
  global.App = function () {}
  // 页面里 behaviors: [theme]，theme 是 Behavior({ data, methods })——原样返回即可
  global.Behavior = function (o) { return o || {} }
  global.Component = function (o) { captured = o; return o }
  global.Page = function (o) { captured = o; return o }

  let dirs = []
  try {
    dirs = fs.readdirSync(PAGES_DIR)
  } catch (e) {
    problems.push('读不到 pages 目录: ' + e.message)
  }

  dirs.forEach(function (name) {
    const rel = 'pages/' + name + '/' + name
    const jsPath = path.join(ROOT, rel + '.js')
    if (!fs.existsSync(jsPath)) return
    checked++

    captured = null
    try {
      require(jsPath)
    } catch (e) {
      problems.push(rel + ' 加载失败: ' + e.message)
      return
    }
    const def = captured
    if (!def) { problems.push(rel + ' 没有调用 Page()'); return }

    const inst = hydrate(def)
    inst.route = rel
    if (ok) ok(true, '页面可加载: ' + rel)

    try {
      if (typeof inst.onLoad === 'function') inst.onLoad({})
      if (typeof inst.onShow === 'function') inst.onShow()
      if (ok) ok(true, 'onLoad/onShow 不抛异常: ' + rel)
    } catch (e) {
      problems.push(rel + ' 运行时报错: ' + e.message)
      if (ok) ok(false, 'onLoad/onShow 不抛异常: ' + rel + ' → ' + e.message)
      return
    }

    // 注意：不检查「setData 的键是否在初始 data 里」——微信允许 setData 新增键，
    // 项目里也有页面这么用（themeClass、isKid 等由 Behavior 注入），强查只会误报。
  })

  // 排空页面排下的延迟动作（最多 300 个，防相互递归套娃）
  let drained = 0
  while (pending.length && drained < 300) {
    const fn = pending.shift()
    drained++
    try {
      if (typeof fn === 'function') fn()
    } catch (e) {
      problems.push('延迟动作报错: ' + e.message)
    }
  }

  // 恢复现场，别污染其它用例
  global.setTimeout = saved.setTimeout
  global.setInterval = saved.setInterval
  global.wx = saved.wx
  global.getApp = saved.getApp
  global.App = saved.App
  global.Behavior = saved.Behavior
  global.Component = saved.Component
  global.Page = saved.Page

  // 第三十五轮：单环境跑完再扫七个变体环境（儿童/深色/三种语言/海量/全新）。
  // 必须另起一个进程：换环境要清掉 utils/* 的模块缓存，而在本进程里清缓存会把
  // 后面所有用例的模块实例一起换掉（实测会让 runRound34 的页面实例读到另一份 store）。
  const swept = sweepInChild()
  if (ok) ok(swept.ok, '多环境冒烟（' + SCENARIOS.length + ' 个环境 × 17 页）：' + (swept.ok ? '都跑过了' : swept.err))
  swept.problems.forEach(function (p) { problems.push(p) })

  return { pages: checked, problems: problems, scenarios: SCENARIOS.length }
}



// 第三十五轮：把「一个环境跑一遍」升级成「多个环境各跑一遍」。
//
// 起因是第三十四轮那个白屏：冒烟只跑 adult/en/有数据这一种环境，
// 而错词本那行 INTERVALS.length 恰恰只在「有错词」时才求值 ——
// 空数据跑了 17 页全绿，线上却白屏。
// 现在按「会影响页面分支的变量」各跑一遍：儿童模式 / 深色 / 三种语言 /
// 300 个到期词 / 全新用户。一个页面分支写错，只要它在某个环境里被走到，这里就会红。
const SCENARIOS = [
  { name: '儿童模式', opts: { kid: true } },
  { name: '深色模式', opts: { dark: true } },
  { name: '日语', opts: { lang: 'ja' } },
  { name: '韩语', opts: { lang: 'ko' } },
  { name: '越南语', opts: { lang: 'vi' } },
  { name: '300 个到期词', opts: { heavy: true } },
  { name: '全新用户', opts: { empty: true } }
]

function sweepScenarios(problems, ok) {
  const saved = {
    wx: global.wx, getApp: global.getApp, App: global.App,
    Behavior: global.Behavior, Component: global.Component, Page: global.Page,
    setTimeout: global.setTimeout, setInterval: global.setInterval
  }
  // 这一轮只关心「onLoad/onShow 会不会抛」，页面排下的延迟动作一律不执行：
  // 换环境时它们指向的是上一个环境的实例，跑起来只会制造假问题。
  global.setTimeout = function () { return 0 }
  global.setInterval = function () { return 0 }
  try {
    SCENARIOS.forEach(function (sc) {
      // 换环境必须清模块缓存：storage/profile/badges 都把状态缓存在模块级变量里
      Object.keys(require.cache).forEach(function (k) {
        if (k.indexOf(ROOT) === 0 && k.indexOf('/tests/') < 0) delete require.cache[k]
      })
      const store = {}
      seedStore(store, sc.opts)
      global.wx = makeWx(store)
      global.getApp = function () { return { globalData: {} } }
      global.App = function () {}
      global.Behavior = function (o) { return o || {} }
      let captured = null
      global.Page = function (o) { captured = o; return o }
      global.Component = function (o) { captured = o; return o }

      fs.readdirSync(PAGES_DIR).forEach(function (name) {
        const rel = 'pages/' + name + '/' + name
        if (!fs.existsSync(path.join(ROOT, rel + '.js'))) return
        captured = null
        try {
          require(path.join(ROOT, rel + '.js'))
        } catch (e) {
          problems.push('[' + sc.name + '] ' + rel + ' 加载失败: ' + e.message)
          return
        }
        if (!captured) { problems.push('[' + sc.name + '] ' + rel + ' 没有调用 Page()'); return }
        const inst = hydrate(captured)
        inst.route = rel
        try {
          if (typeof inst.onLoad === 'function') inst.onLoad({})
          if (typeof inst.onShow === 'function') inst.onShow()
        } catch (e) {
          problems.push('[' + sc.name + '] ' + rel + ' 运行时报错: ' + e.message)
        }
      })
    })
  } finally {
    global.setTimeout = saved.setTimeout
    global.setInterval = saved.setInterval
    global.wx = saved.wx
    global.getApp = saved.getApp
    global.App = saved.App
    global.Behavior = saved.Behavior
    global.Component = saved.Component
    global.Page = saved.Page
    Object.keys(require.cache).forEach(function (k) {
      if (k.indexOf(ROOT) === 0 && k.indexOf('/tests/') < 0) delete require.cache[k]
    })
  }
  if (ok) ok(true, '多环境冒烟：' + SCENARIOS.length + ' 个环境 × 17 页都跑过了')
}

// 去掉注释再扫声明：否则被注释掉的 `// const kidMode = require(...)`
// 仍会被「声明」正则匹配到，静态守门就失效了（这正是要防的那种情况）。
function stripComments(src) {
  let out = ''
  let i = 0
  const n = src.length
  let quote = ''
  while (i < n) {
    const c = src[i]
    const next = src[i + 1]
    if (quote) {
      out += c
      if (c === '\\') { out += next || ''; i += 2; continue }
      if (c === quote) quote = ''
      i++
      continue
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; out += c; i++; continue }
    if (c === '/' && next === '/') {
      while (i < n && src[i] !== '\n') i++
      continue
    }
    if (c === '/' && next === '*') {
      i += 2
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++
      i += 2
      continue
    }
    out += c
    i++
  }
  return out
}

/**
 * 静态守门：每个页面用到的 `xxx.` 模块前缀，必须在本文件里 require / 声明过。
 * 这条专门用来防「漏写 require」——正是 b78fd89 那个事故的形态。
 */
function undeclaredModules() {
  // 这些不是模块：全局对象、内置、以及页面内的局部变量名（由声明处收进来）
  const GLOBALS = new Set([
    'wx', 'console', 'Math', 'JSON', 'Object', 'Array', 'String', 'Number', 'Boolean',
    'Date', 'Promise', 'this', 'module', 'exports', 'require', 'process', 'Set', 'Map',
    'RegExp', 'Error', 'parseInt', 'parseFloat', 'isNaN', 'encodeURIComponent',
    'decodeURIComponent', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'
  ])

  const bad = []
  fs.readdirSync(PAGES_DIR).forEach(function (name) {
    const rel = 'pages/' + name + '/' + name + '.js'
    const p = path.join(ROOT, rel)
    if (!fs.existsSync(p)) return
    const src = stripComments(fs.readFileSync(p, 'utf8'))

    const declared = new Set()
    let m
    const reAssign = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/g
    while ((m = reAssign.exec(src))) declared.add(m[1])
    const reDestruct = /(?:const|let|var)\s*\{([^}]*)\}\s*=/g
    while ((m = reDestruct.exec(src))) {
      m[1].split(',').forEach(function (s) {
        const n = s.split(':').pop().trim()
        if (n) declared.add(n)
      })
    }
    const reFn = /function\s+([A-Za-z_$][\w$]*)/g
    while ((m = reFn.exec(src))) declared.add(m[1])
    // Page({ ... }) 里的方法简写（两空格缩进的 name(）
    const reMethod = /^\s{2}([A-Za-z_$][\w$]*)\s*\(/gm
    while ((m = reMethod.exec(src))) declared.add(m[1])

    // 箭头函数参数：s => ... / (a, b) => ... / .map(line => ...)
    const reArrow = /(?:\(([^)]*)\)|(\b[A-Za-z_$][\w$]*))\s*=>/g
    let mm
    while ((mm = reArrow.exec(src))) {
      const group = mm[1] || mm[2] || ''
      group.split(',').forEach(function (x) {
        const n = x.trim()
        if (n && /^[A-Za-z_$][\w$]*$/.test(n)) declared.add(n)
      })
    }

    const used = new Set()
    const reUse = /(^|[^.\w$])([a-z][\w$]*)\.[A-Za-z_$][\w$]*\s*\(/g
    while ((m = reUse.exec(src))) used.add(m[2])

    const missing = []
    used.forEach(function (u) {
      if (!GLOBALS.has(u) && !declared.has(u)) missing.push(u)
    })
    if (missing.length) bad.push({ page: rel, missing: missing })
  })
  return bad
}

// 子进程里跑 sweepScenarios，把 problems 用一行 JSON 带回来
function sweepInChild() {
  const cp = require('child_process')
  const script = path.join(__dirname, 'smoke-envs.js')
  if (!fs.existsSync(script)) return { ok: false, err: '缺 tests/smoke-envs.js', problems: [] }
  try {
    const out = cp.execFileSync(process.execPath, [script], { encoding: 'utf8', timeout: 120000 })
    const line = out.split('\n').filter(function (l) { return l.indexOf('__PROBLEMS__') === 0 })[0]
    if (!line) return { ok: false, err: '子进程没有回报结果', problems: [] }
    const problems = JSON.parse(line.slice('__PROBLEMS__'.length))
    return { ok: problems.length === 0, err: problems.length + ' 个问题', problems: problems }
  } catch (e) {
    const errOut = (e && e.stdout) || ''
    const line = String(errOut).split('\n').filter(function (l) { return l.indexOf('__PROBLEMS__') === 0 })[0]
    if (line) {
      const problems = JSON.parse(line.slice('__PROBLEMS__'.length))
      return { ok: false, err: problems.length + ' 个问题', problems: problems }
    }
    return { ok: false, err: (e && e.message ? e.message.split('\n')[0] : '子进程失败'), problems: [] }
  }
}

module.exports = {
  run: run,
  undeclaredModules: undeclaredModules,
  sweepScenarios: sweepScenarios,
  SCENARIOS: SCENARIOS,
  makeWx: makeWx,
  hydrate: hydrate,
  seedStore: seedStore
}

// 单独执行时打印一份报告
if (require.main === module) {
  const res = run(null)
  const bad = undeclaredModules()
  console.log('冒烟页数：' + res.pages)
  if (res.problems.length) {
    console.log('\n运行问题：')
    res.problems.forEach(function (p) { console.log('  ✗ ' + p) })
  }
  if (bad.length) {
    console.log('\n未声明的模块引用：')
    bad.forEach(function (b) { console.log('  ✗ ' + b.page + ' → ' + b.missing.join(', ')) })
  }
  if (!res.problems.length && !bad.length) console.log('\n✅ 所有页面 onLoad/onShow 无异常，模块引用完整')
  else process.exit(1)
}
