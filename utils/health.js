// 自检（第四十四轮）：把「诊断信息」从「贴一段日志等人看」升级成「点一下就有结论」。
//
// 为什么要做：前面十几轮修的 bug 有一个共同点 —— 它们在用户那边表现成
// 「今天的数不对」「录音不见了」「进度全 0」，而不是报错。用户没法描述，
// 开发者只能靠猜；`copyDiagnostics()` 虽然能拿到日志，但它是一堆原始行，
// 得懂代码的人才能读出病灶。
//
// 这里做的是「把已知的自毁模式逐条查一遍」，每条给出：等级（ok/warn/bad）、
// 一句人话结论、以及「该怎么办」。所有检查都是只读，不改任何数据。
//
// 三条原则：
//   1. 每条都能算出数字，不说「可能有问题」这种空话；
//   2. 检查本身绝不能抛 —— 任何一条查不了就降级成 ok（别把自检做成新的故障源）；
//   3. 结论要和门禁对得上：这里查的每一条，测试里都有对应的造数据用例。
const storage = require('./storage')
const logger = require('./logger')
const recordings = require('./recordings')
const onlineData = require('./online-data')

// 存储占用：微信给每个小程序每个用户 10MB Storage + 10MB 本地文件目录。
// 70% 开始提醒（还来得及导出备份），90% 已经是「下一批徽章/进度就可能写不进」。
const STORE_WARN_PCT = 70
const STORE_BAD_PCT = 90
// 多久没备份就提醒一次。备份只有 3 份、按时间轮换，所以「上次备份」
// 直接看 backup-*.json 的文件名，不额外存字段（少一个会写坏的状态）。
const BACKUP_STALE_DAYS = 30

function kb(bytes) {
  return Math.round((bytes || 0) / 1024)
}

function dayMs() {
  return 24 * 3600 * 1000
}

// 三档判定只给「存储占用」用（它有明确的红线）。其余检查都是「正常 / 留意」两档：
// 录音有孤立文件、备份旧了、词库缺释义、运行中有 error —— 这些都不影响现在用，不该报成「异常」，
// 报成异常只会让用户以为坏了。
function levelOf(ok, warn) {
  if (!ok) return 'bad'
  if (warn) return 'warn'
  return 'ok'
}

// —— 1. Storage 占用 ——
function checkStorage() {
  let info = null
  try {
    info = typeof wx.getStorageInfoSync === 'function' ? wx.getStorageInfoSync() : null
  } catch (e) {
    info = null
  }
  if (!info || !info.limitSize) {
    return { id: 'storage', label: '存储占用', level: 'ok', value: '读不到（不影响使用）', hint: '' }
  }
  const used = info.currentSize || 0
  const limit = info.limitSize || 0
  const pct = limit > 0 ? Math.round(used / limit * 100) : 0
  const keys = (info.keys || []).length
  return {
    id: 'storage',
    label: '存储占用',
    level: levelOf(pct < STORE_BAD_PCT, pct >= STORE_WARN_PCT),
    value: pct + '%（' + used + 'KB / ' + limit + 'KB，' + keys + ' 个键）',
    hint: pct >= STORE_BAD_PCT
      ? '快满了：先导出备份，再到「我的录音」删几条不常听的'
      : (pct >= STORE_WARN_PCT ? '偏多：建议导出一次备份' : '')
  }
}

// —— 2. 录音：条数 / 占用 / 孤儿文件 ——
// 孤儿 = 文件在目录里、录音表里没有对应条目（S24-8 那类「文件在表里没有」的残留），
// 它会永久占着和录音共用的 10MB 配额，且从界面上永远删不掉。
function checkRecordings() {
  let list = []
  try { list = recordings.list() || [] } catch (e) { list = [] }
  let usage = { bytes: 0, count: 0 }
  try { usage = recordings.usage() || usage } catch (e) { usage = { bytes: 0, count: 0 } }

  const orphans = countOrphans().length

  const text = list.length ? (list.length + ' 条 / ' + kb(usage.bytes) + 'KB') : '还没录过'
  return {
    id: 'recordings',
    label: '录音',
    level: orphans > 0 ? 'warn' : 'ok',
    value: text + (orphans > 0 ? '，另有 ' + orphans + ' 个孤立文件' : ''),
    hasFix: orphans > 0,
    hint: orphans > 0 ? '有录音文件没记在表里（多半是以前存满时留下的），占着配额且删不掉；不影响现在使用' : ''
  }
}

// 「这条进度是不是坏的」—— 检查与修复共用同一把尺子。
// 分开写两遍就容易修完还报异常（或者把好数据删掉），这是最容易出的第二种 bug。
function badProgressReason(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'not-object'
  if (typeof p.level !== 'number' || p.level < 0 || p.level > 8) return 'bad-level'
  if (typeof p.dueAt !== 'number' || !(p.dueAt > 0)) return 'bad-dueAt'
  if (p.intervalDays != null && typeof p.intervalDays !== 'number') return 'bad-interval'
  return ''
}

// —— 3. 进度表一致性 ——
// 只查「会让界面算错」的三类：坏条目（不是对象）、level 越界、dueAt/intervalDays 不是数字。
// 注意 progressPeek() 是只读视图，别拿它改东西（拿返回值改不会落盘）。
function checkProgress() {
  let prog = {}
  try { prog = storage.progressPeek() || {} } catch (e) { prog = {} }
  const ids = Object.keys(prog)
  let broken = 0
  let badLevel = 0
  let badTime = 0
  ids.forEach(function (id) {
    const why = badProgressReason(prog[id])
    if (why === 'not-object') broken += 1
    else if (why === 'bad-level') badLevel += 1
    else if (why === 'bad-dueAt' || why === 'bad-interval') badTime += 1
  })
  const bad = broken + badLevel + badTime
  return {
    id: 'progress',
    label: '学习进度',
    level: bad ? 'bad' : 'ok',
    value: ids.length + ' 个词' + (bad ? '，其中 ' + bad + ' 条数据异常' : ''),
    hasFix: bad > 0,
    hint: bad ? '异常条目会让「今天该复习什么」算错；到「统计 → 导出进度」备份一份，再重新导入可自动修复' : ''
  }
}

// —— 4. 备份新鲜度 ——
function checkBackup(now) {
  const t = now || Date.now()
  let names = []
  try {
    const m = wx.getFileSystemManager && wx.getFileSystemManager()
    const dir = (wx.env && wx.env.USER_DATA_PATH) || ''
    if (m && dir && typeof m.readdirSync === 'function') names = m.readdirSync(dir) || []
  } catch (e) { names = [] }
  const backs = names.filter(function (n) { return n.indexOf('backup-') === 0 }).sort()
  if (!backs.length) {
    return {
      id: 'backup', label: '备份', level: 'warn', value: '还没导出过备份',
      hint: '换手机 / 误删 / 存储满都会丢进度，导出一份放着最稳（统计页「导出进度」）'
    }
  }
  const last = backs[backs.length - 1]
  // backup-20261128-221530.json
  const m2 = last.match(/^backup-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/)
  let days = 0
  if (m2) {
    const when = new Date(+m2[1], +m2[2] - 1, +m2[3], +m2[4], +m2[5], +m2[6]).getTime()
    days = Math.floor((t - when) / dayMs())
  }
  const stale = m2 ? days > BACKUP_STALE_DAYS : false
  return {
    id: 'backup',
    label: '备份',
    level: stale ? 'warn' : 'ok',
    value: m2 ? (days <= 0 ? '今天备份过' : days + ' 天前备份过') + '（共 ' + backs.length + ' 份）' : '有 ' + backs.length + ' 份备份',
    hint: stale ? '超过 ' + BACKUP_STALE_DAYS + ' 天没备份了，建议再导出一份' : ''
  }
}

// —— 5. 在线词库 ——
// 在线词库是「覆盖」关系：拉到的条目会盖掉内置的。如果线上某条释义是空的，
// 覆盖之后这一条就变成没有释义 —— 用户只会觉得「这个词怎么什么都不显示」。
function checkVocab() {
  let cache = null
  try { cache = onlineData.getCache() } catch (e) { cache = null }
  if (!cache || !cache.data) {
    return { id: 'vocab', label: '词库', level: 'ok', value: '只用内置词库', hint: '' }
  }
  let holes = 0
  let total = 0
  try {
    // 缓存结构是 { version, data: { words: { en: [...] }, sentences: {...} } }
    // （与 utils/words.js 里 `od.words[lang]` 的读法一致）。两种形状都兜一下。
    const data = cache.data || {}
    const bag = data.words && !Array.isArray(data.words) ? data.words : {}
    Object.keys(bag).forEach(function (lang) {
      const arr = Array.isArray(bag[lang]) ? bag[lang] : []
      arr.forEach(function (w) {
        total += 1
        if (!w || !String(w.meaning || '').trim()) holes += 1
      })
    })
  } catch (e) { holes = 0 }
  return {
    id: 'vocab',
    label: '词库',
    level: holes > 0 ? 'warn' : 'ok',
    value: '在线版 ' + ((cache.data && cache.data.version) || '未知') + '（' + total + ' 词）' + (holes ? '，其中 ' + holes + ' 条缺释义' : ''),
    hasFix: holes > 0,
    hint: holes ? '线上词库有空白释义，会盖掉内置的；到「统计 → 立即检查更新」重拉一次' : ''
  }
}

// —— 6. 错误日志 ——
// S43 之后 error 不会被降级日志挤掉，所以「本次运行有 error」是个可用的信号。
function checkLogs() {
  let n = 0
  try { n = logger.errorCount() } catch (e) { n = 0 }
  return {
    id: 'logs',
    label: '错误日志',
    level: n > 0 ? 'warn' : 'ok',
    value: n === 0 ? '本次运行没有错误' : '本次运行有 ' + n + ' 条错误',
    hint: n > 0 ? '到「统计 → 复制诊断信息」把日志发出来，能直接定位' : ''
  }
}

// —— 修复 ——
// 只做三类「安全」的修复：删坏数据、删孤立文件、重拉词库。
// 都不碰用户的内容（进度条目里的好数据、录音、设置），也不做理解不了的事：
// 宁可少修，也不要为了「一键」把不该动的动了。
const FIXES = {
  progress: {
    label: '清理进度里的坏数据',
    detail: '只删掉 level / dueAt 不合法的条目，正常条目一条不动'
  },
  recordings: {
    label: '清理孤立录音文件',
    detail: '只删「录音表里没有、也不是备份」的文件；表里的录音一条不动'
  },
  vocab: {
    label: '重新拉一次在线词库',
    detail: '按主源 → 备源顺序重拉，失败就继续用现在这份'
  }
}

// 列出「这次检查里能修的东西」，给页面上做按钮用
function fixes(res, now) {
  const r = res || check(now)
  const out = []
  ;(r.items || []).forEach(function (it) {
    if (it.hasFix && FIXES[it.id]) {
      out.push({ id: it.id, label: FIXES[it.id].label, detail: FIXES[it.id].detail })
    }
  })
  return out
}

function countOrphans() {
  let list = []
  try { list = recordings.list() || [] } catch (e) { list = [] }
  const known = {}
  list.forEach(function (r) { if (r && r.filePath) known[String(r.filePath)] = true })
  const found = []
  try {
    const m = wx.getFileSystemManager && wx.getFileSystemManager()
    const dir = (wx.env && wx.env.USER_DATA_PATH) || ''
    if (!m || !dir || typeof m.readdirSync !== 'function') return found
    ;(m.readdirSync(dir) || []).forEach(function (n) {
      if (n === 'tts' || n.indexOf('backup-') === 0) return
      const full = dir + '/' + n
      if (known[full]) return
      found.push(full)
    })
  } catch (e) { /* 读不了目录就当没有孤儿 */ }
  return found
}

// 跑一个修复。progress / recordings 同步完成；vocab 是网络操作，用 cb 回报。
// 返回 { ok, done, msg }；vocab 那次同步返回 { ok: true, pending: true }，结果走 cb。
function repair(id, cb, now) {
  const done = typeof cb === 'function' ? cb : function () {}
  if (id === 'progress') {
    let prog = {}
    try { prog = storage.progressPeek() || {} } catch (e) { prog = {} }
    const kept = {}
    let dropped = 0
    Object.keys(prog).forEach(function (k) {
      const why = badProgressReason(prog[k])
      if (why) { dropped += 1; return }
      kept[k] = prog[k]
    })
    if (!dropped) { const r = { ok: true, done: 0, msg: '没有需要清理的条目' }; done(r); return r }
    try { storage.writeProgressAll(kept) } catch (e) {
      const r = { ok: false, done: 0, msg: '清理失败，数据没动' }
      done(r)
      return r
    }
    const r = { ok: true, done: dropped, msg: '清掉 ' + dropped + ' 条坏数据' }
    done(r)
    return r
  }
  if (id === 'recordings') {
    const found = countOrphans()
    if (!found.length) { const r = { ok: true, done: 0, msg: '没有孤立文件' }; done(r); return r }
    let m = null
    try { m = wx.getFileSystemManager() } catch (e) { m = null }
    let removed = 0
    found.forEach(function (f) {
      try { if (m && m.unlinkSync) { m.unlinkSync(f); removed += 1 } } catch (e) { /* 删不掉的留着，下次再试 */ }
    })
    const r = { ok: true, done: removed, msg: '删掉 ' + removed + ' 个孤立文件' }
    done(r)
    return r
  }
  if (id === 'vocab') {
    if (!onlineData.configured || !onlineData.configured()) {
      const r = { ok: false, done: 0, msg: '没有配置在线词库地址' }
      done(r)
      return r
    }
    onlineData.checkUpdate(function (res) {
      if (!res || !res.ok) { done({ ok: false, done: 0, msg: '重拉失败，继续用现在这份' }); return }
      done({ ok: true, done: 1, msg: res.updated ? '词库已更新' : '词库已是最新' })
    }, { force: true })
    return { ok: true, pending: true, msg: '正在重拉…' }
  }
  const bad = { ok: false, done: 0, msg: '这个项目不能自动修' }
  done(bad)
  return bad
}

// 跑全部检查。任何一条抛错都被兜住并降级成 ok —— 自检本身不能变成新的故障点。
function check(now) {
  const runners = [checkStorage, checkRecordings, checkProgress, checkBackup, checkVocab, checkLogs]
  const items = []
  runners.forEach(function (fn) {
    try {
      const it = fn(now)
      if (it && it.id) items.push(it)
    } catch (e) {
      items.push({ id: 'unknown', label: '某项检查', level: 'ok', value: '查不了（不影响使用）', hint: '' })
    }
  })
  let bad = 0
  let warn = 0
  let ok = 0
  items.forEach(function (it) {
    if (it.level === 'bad') bad += 1
    else if (it.level === 'warn') warn += 1
    else ok += 1
  })
  return { items: items, bad: bad, warn: warn, ok: ok, at: now || Date.now() }
}

// 一行话总结，给按钮下面那行用
function summary(res) {
  const r = res || check()
  if (r.bad > 0) return '发现 ' + r.bad + ' 个问题，建议按下面的提示处理'
  if (r.warn > 0) return '整体正常，' + r.warn + ' 项值得留意'
  return '全部正常（' + r.ok + ' 项检查通过）'
}

// 复制用文本：比 diagnostics.report() 短，只讲结论
function text(res) {
  const r = res || check()
  const lines = ['语伴自检 ' + new Date(r.at).toISOString()]
  r.items.forEach(function (it) {
    lines.push('[' + (it.level === 'bad' ? '异常' : (it.level === 'warn' ? '留意' : '正常')) + '] ' + it.label + '：' + it.value)
  })
  return lines.join('\n')
}

module.exports = {
  check,
  summary,
  text,
  // 单条检查也导出去，测试里可以逐条造场景，不用每次跑全套
  fixes,
  repair,
  badProgressReason,
  FIXES,
  checkStorage,
  checkRecordings,
  checkProgress,
  checkBackup,
  checkVocab,
  checkLogs,
  STORE_WARN_PCT,
  STORE_BAD_PCT,
  BACKUP_STALE_DAYS
}
