// 线上日志：真机上 console.error 只有在开了 vConsole 或接着调试器时才看得见。
// 用户白屏不会专门来告诉你，所以必须有地方把错误留下来。
//
// 走微信自带的「实时日志」：日志进小程序后台 → 运维中心 → 实时日志，
// 不需要自己的服务器、不需要域名备案，也不占本地存储（保留 7 天，每天有配额）。
// 基础库 2.7.3+ 才有这个 API，老版本自动退化成只有 console，不影响功能。
const MAX_LEN = 400
// 第二十六轮 S26-6：最近 20 条留在内存里，供「复制诊断信息」用。
// 实时日志在微信后台，用户没法自己捞；出问题时要的是「现在这几条」，所以本地也留一份。
const RECENT_MAX = 20
// 第四十三轮：错误单独留一份配额。
// 起因：日志统一到 logger 之后写入方变多，一次「发音全失败」会连写七八条 warn，
// 把更早那条真正的 error（比如「录音没保存」）挤出环形缓冲 —— 用户来报问题时，
// 诊断文本里恰好剩一堆「改为直接流播」，最关键的那行没了。
// 所以：error 最多留 ERROR_KEEP 条，且「满了要淘汰」时优先淘汰 warn/info。
const ERROR_KEEP = 10
const _recent = []
let _lm = null

function lm() {
  if (_lm) return _lm
  // 第四十二轮：只在「真的拿到了」之后才缓存。
  // 以前拿不到也缓存成 false，于是一旦早期（模块加载阶段）调用过一次，
  // 后面就算 wx.getRealtimeLogManager 变得可用（或测试/开发者工具里后装桩），
  // 也永远写不进实时日志了 —— 表现就是「诊断里一条日志都没有」。
  try {
    const m = wx.getRealtimeLogManager && wx.getRealtimeLogManager()
    if (m) _lm = m
  } catch (e) {
    _lm = null
  }
  return _lm
}

// 日志参数可能是 Error、对象、数组：一次只能传字符串，所以先拼成一行
function flatten(args) {
  const out = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    let s
    if (a instanceof Error) s = a.message + (a.stack ? ' | ' + a.stack.split('\n').slice(0, 3).join(' ') : '')
    else if (typeof a === 'string') s = a
    else {
      try { s = JSON.stringify(a) } catch (e) { s = String(a) }
    }
    out.push(s === undefined ? '' : String(s))
  }
  const line = out.join(' ')
  return line.length > MAX_LEN ? line.slice(0, MAX_LEN) + '…' : line
}

function write(level, args) {
  const line = flatten(args)
  try {
    _recent.push(level + ' ' + line)
    trimRecent()
  } catch (e) {
    // 环形缓冲自身出问题也不能把日志变成异常源
  }
  try {
    if (typeof console !== 'undefined' && console[level]) console[level].apply(console, args)
  } catch (e) {
    // console 被替换 / 不存在时放弃输出，但调用方不该因此失败
  }
  const m = lm()
  if (!m) return
  try {
    const fn = m[level] || m.info
    if (typeof fn === 'function') fn.call(m, line)
  } catch (e) {
    // 订阅回调抛错不能影响其它订阅者与写盘
  }
}

// 淘汰时先丢最旧的 warn/info，实在没有可丢的才丢最旧的 error；
// 另外 error 总数超过 ERROR_KEEP 时先削到 ERROR_KEEP。
function trimRecent() {
  while (_recent.length > RECENT_MAX) {
    let cut = -1
    for (let i = 0; i < _recent.length; i++) {
      if (_recent[i].indexOf('error ') !== 0) { cut = i; break }
    }
    if (cut < 0) cut = 0
    _recent.splice(cut, 1)
  }
  let errors = 0
  for (let i = _recent.length - 1; i >= 0; i--) {
    if (_recent[i].indexOf('error ') === 0) {
      errors += 1
      if (errors > ERROR_KEEP) _recent.splice(i, 1)
    }
  }
}

function errorCount() {
  let n = 0
  for (let i = 0; i < _recent.length; i++) if (_recent[i].indexOf('error ') === 0) n += 1
  return n
}

function info() { write('info', Array.prototype.slice.call(arguments)) }
function warn() { write('warn', Array.prototype.slice.call(arguments)) }
function error() { write('error', Array.prototype.slice.call(arguments)) }

// 给每条日志带上页面路径：后台里一堆「未捕获错误」时，先要知道是哪个页面
function withPage(page, msg) {
  return (page ? '[' + page + '] ' : '') + msg
}

// 最近日志（旧 → 新）
function recent() { return _recent.slice() }

module.exports = { info, warn, error, withPage, recent, errorCount, ERROR_KEEP, RECENT_MAX, available: function () { return !!lm() } }
