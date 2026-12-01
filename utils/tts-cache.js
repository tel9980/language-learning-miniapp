// 网络发音缓存：同一句话第二次要听，直接放本地文件，不再走网络。
//
// 真实场景：一句话练三遍（标准音 → 慢速 → AB 复读）就是 3~4 次请求，
// 弱网每次 200~400ms，用户听到的是「点了半天才出声」。缓存后除第一次外都是 0 请求。
//
// 只缓存网络源（有道 / 百度）下载到的 mp3；日语随包音频本来就在本地（utils/local-audio.js），
// 不经过这里。
//
// 缓存额度来自 utils/file-budget.js：本地文件空间是录音和缓存共用的一份 10MB，
// 录音分 6MB、这里分 2.5MB（大约 400 句短句），按最近最少使用淘汰。
// 两端共用一个账本，就不会再出现「两个模块各自按整份配额估算、谁后写谁静默失败」。
const budget = require('./file-budget')
const logger = require('./logger')
const MAX_BYTES = budget.TTS_BYTES
const KEY = 'lp_tts_cache_v1'   // 设备级缓存，不分档案（同一个设备上音源是共享的）
const DIR_NAME = 'tts'
let _index = null               // { [hash]: { path, size, at } }

function fs() {
  try { return wx.getFileSystemManager() } catch (e) { return null }
}
function dirPath() {
  const base = (wx.env && wx.env.USER_DATA_PATH) || ''
  return base ? base + '/' + DIR_NAME : ''
}
// 文件名用 URL 的 32 位哈希：URL 里含文本与语速，天然区分「同句不同速」
function hashOf(url) {
  const s = String(url || '')
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) & 0x7fffffff
  return h.toString(36) + '_' + s.length.toString(36)
}
function loadIndex() {
  if (_index) return _index
  let raw = ''
  try { raw = wx.getStorageSync(KEY) } catch (e) {
    // 读不出来就当没有缓存，全部重新下载（比崩掉强）
    raw = ''
  }
  try { _index = raw ? JSON.parse(raw) : {} } catch (e) { _index = {} }
  return _index
}

// 第二十四轮 S24-7：索引写不进去要能告诉调用方。
// 原来是空 catch：文件已经复制进目录、索引却没存下来，于是这个 mp3 成了「索引外孤儿」——
// trim() / totalBytes() / clear() 都只遍历索引，永远看不到它，也就永远淘汰不掉，
// 白白占着与录音共用的 10MB 文件配额（配额分配见 utils/file-budget.js）。
function saveIndex() {
  try {
    wx.setStorageSync(KEY, JSON.stringify(_index || {}))
    _indexDirty = false        // 已经落过盘，不用再因为「命中」补写一次
    return true
  } catch (e) {
    _indexDirty = false        // 内存里的索引仍是准的，下次有写入机会再落
    _mayHaveOrphans = true     // 这次很可能留下了索引外的文件，下次 store 要对账
    require('./logger').warn('[tts-cache] 缓存索引写不进去', e && e.message)
    return false
  }
}

// 目录对账：把「在磁盘上、却不在索引里」的文件删掉（索引写失败留下的孤儿）。
// 只在第一次 store 时做一次，不起定时器、不在启动路径上扫目录。
let _reconciled = false
let _mayHaveOrphans = false
function reconcileOnce() {
  // 正常情况只做一次；但索引曾经写失败过（可能留下孤儿）时要再做一次
  if (_reconciled && !_mayHaveOrphans) return 0
  _reconciled = true
  _mayHaveOrphans = false
  const f = fs()
  const dir = dirPath()
  if (!f || !dir || typeof f.readdirSync !== 'function') return 0
  const idx = loadIndex()
  const known = {}
  Object.keys(idx).forEach(function (k) {
    const p = idx[k] && idx[k].path
    if (p) known[p] = true
  })
  let dropped = 0
  let names = []
  try {
    names = f.readdirSync(dir) || []
  } catch (e) {
    // 目录还不存在（第一次用）：没什么可对账的
    return 0
  }
  names.forEach(function (name) {
    const full = dir + '/' + name
    if (known[full]) return
    try {
      f.unlinkSync(full)
      dropped += 1
    } catch (e) {
      // 删不掉就留着，下次启动再试
    }
  })
  if (dropped > 0) {
    require('./logger').warn('[tts-cache] 清掉 ' + dropped + ' 个索引外的孤儿文件')
  }
  return dropped
}
function ensureDir() {
  const f = fs()
  const dir = dirPath()
  if (!f || !dir) return false
  try { f.accessSync(dir) } catch (e) {
    try { f.mkdirSync(dir, true) } catch (e2) { return false }
  }
  return true
}
function exists(path) {
  const f = fs()
  if (!f || !path) return false
  try { f.accessSync(path); return true } catch (e) { return false }
}

// 命中返回本地路径，否则返回 ''
function fileOf(url) {
  const idx = loadIndex()
  const hit = idx[hashOf(url)]
  if (!hit || !hit.path) return ''
  if (!exists(hit.path)) {
    delete idx[hashOf(url)]      // 文件被系统清掉了，顺手把索引也清干净
    saveIndex()
    return ''
  }
  // 记录使用时间，供 LRU 淘汰。
  // 第二十轮：以前只改内存不落盘 —— 反复听已缓存的句子（最常见场景）重启后
  // 全部回到旧时间，高频老条目反而先被淘汰，命中率慢慢塌下来。
  // 又不能每次命中都同步写一次索引（听一句就写一次 40 条 JSON），所以标脏 + 节流。
  hit.at = Date.now()
  _indexDirty = true
  _touchHit()
  return hit.path
}

// 节流落盘：攒够 20 次命中或过 10 秒写一次；app.onHide 会调 flushIndex() 兜底
let _indexDirty = false
let _hitCount = 0
let _flushTimer = null
const HIT_FLUSH_COUNT = 20
const HIT_FLUSH_MS = 10000

function _touchHit() {
  _hitCount += 1
  if (_hitCount >= HIT_FLUSH_COUNT) { flushIndex(); return }
  if (_flushTimer || typeof setTimeout !== 'function') return
  _flushTimer = setTimeout(function () { _flushTimer = null; flushIndex() }, HIT_FLUSH_MS)
}

function flushIndex() {
  if (_flushTimer) { clearTimeout(_flushTimer); _flushTimer = null }
  _hitCount = 0
  if (!_indexDirty) return false
  _indexDirty = false
  saveIndex()
  return true
}

function totalBytes() {
  const idx = loadIndex()
  let n = 0
  Object.keys(idx).forEach(function (k) { n += idx[k].size || 0 })
  return n
}

// 按「最久未使用」淘汰到上限以内。
// limit 可选：录音写失败时会被要求压到更小的额度（见 utils/recordings.js），
// 此时不能只看默认上限，否则「压过了但没压够」。
function trim(limit) {
  const cap = typeof limit === 'number' && limit >= 0 ? limit : MAX_BYTES
  const idx = loadIndex()
  const keys = Object.keys(idx)
  let total = 0
  keys.forEach(function (k) { total += idx[k].size || 0 })
  if (total <= cap) return 0
  const f = fs()
  const ordered = keys.slice().sort(function (a, b) { return (idx[a].at || 0) - (idx[b].at || 0) })
  let dropped = 0
  for (let i = 0; i < ordered.length && total > cap; i++) {
    const k = ordered[i]
    const e = idx[k]
    if (f && e && e.path) {
      try { f.unlinkSync(e.path) } catch (err) {
        // 文件可能已经被系统清掉了，索引删掉即可
      }
    }
    total -= (e && e.size) || 0
    delete idx[k]
    dropped += 1
  }
  saveIndex()
  return dropped
}

// 把下载到的临时文件复制进缓存目录。
// 注意必须「复制」不能「移动」（wx.saveFile / saveFileSync 都是移动语义）：
// 传进来的临时文件正在被播放器播放，移走就等于把正在播的文件删掉。
function store(url, tempFilePath) {
  const f = fs()
  if (!f || !tempFilePath || !ensureDir()) return ''
  reconcileOnce()
  const hash = hashOf(url)
  const idx = loadIndex()
  const target = dirPath() + '/' + hash + '.mp3'
  let size = 0
  try {
    f.copyFileSync(tempFilePath, target)
    try { size = f.statSync(target).size || 0 } catch (e) {
      // 拿不到体积就当 0：只影响 LRU 的字节统计，不影响能不能播
      size = 0
    }
  } catch (e) {
    logger.warn('[tts-cache] 缓存写入失败', e)
    return ''
  }
  idx[hash] = { path: target, size: size, at: Date.now() }
  // S24-7：索引存不下来就把刚复制的文件回滚掉，宁可不缓存也不留孤儿
  if (!saveIndex()) {
    delete idx[hash]
    try { f.unlinkSync(target) } catch (e) {
      // 删不掉的话下次 store 的目录对账还会清掉它
      _mayHaveOrphans = true
    }
    return ''
  }
  trim()
  return target
}

// 丢掉单条（缓存文件损坏 / 播放失败时用）：删文件 + 删索引
function forget(url) {
  const idx = loadIndex()
  const hash = hashOf(url)
  const e = idx[hash]
  if (!e) return
  const f = fs()
  if (f && e.path) {
    try { f.unlinkSync(e.path) } catch (err) {
      // 文件可能已经被系统清掉了，索引删掉即可
    }
  }
  delete idx[hash]
  saveIndex()
}

function clear() {
  const idx = loadIndex()
  const f = fs()
  Object.keys(idx).forEach(function (k) {
    if (f && idx[k].path) { try { f.unlinkSync(idx[k].path) } catch (e) { logger.warn('[tts-cache] 清理文件失败', e) } }
  })
  _index = {}
  saveIndex()
}

module.exports = { fileOf, store, forget, trim, clear, totalBytes, flushIndex, MAX_BYTES }
