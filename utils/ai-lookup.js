// 按需查词增强：词库里没有的词，问一次 deploy/ai 那个 Worker（Worker 再去问 Gemini）
//
// 三条铁律：
//   1. 只做「查词参考」，不写词库。AI 生成的内容可能有错，进词库必须走 git push + CI 测试；
//   2. 页面必须标「AI 生成，仅供参考」，别让用户以为是词典释义；
//   3. Key 不在客户端：小程序只认识 https://ai.qy663.de5.net，Gemini 的 Key 在 Worker secret 里。
//
// 缓存：本地留 40 条（同一个词反复查不再花钱），Worker 侧还有 KV 缓存 30 天。

const device = require('./device')
const net = require('./net')

const AI_URLS = ['https://ai.qy663.de5.net/lookup']
const CACHE_KEY = 'lp_ai_lookup_v1'
const MAX_CACHE = 40
// 第九轮：25s/15s 都太长——Gemini 正常 2–4 秒就回，等到 15 秒说明早挂了。
// 缩到 12 秒，配合 net.isOnline() 的断网预判，用户不用再干等。
// 第二十五轮 S25-4：既然失败会自己重试一次（见下），单次就不该再等 12 秒——
// 12 秒 + 12 秒 = 用户盯着「AI 正在查…」24 秒，比直接说没查到还糟。改成 8 秒 × 最多 2 次。
const TIMEOUT = 8000
// 重试前等一小会儿：立刻重发大概率撞上同一个抖动窗口
const RETRY_DELAY = 300

function configured() { return AI_URLS.length > 0 && /^https:/.test(AI_URLS[0] || '') }

function cacheAll() {
  try {
    const v = wx.getStorageSync(CACHE_KEY)
    return v && typeof v === 'object' ? v : {}
  } catch (e) {
    return {}
  }
}

function keyOf(word, lang) { return (lang || 'en') + ':' + String(word || '').trim().toLowerCase() }

function fromCache(word, lang) {
  const hit = cacheAll()[keyOf(word, lang)]
  return hit && hit.meaning ? hit : null
}

function saveCache(word, lang, payload) {
  const all = cacheAll()
  all[keyOf(word, lang)] = {
    word: payload.word, phonetic: payload.phonetic, meaning: payload.meaning,
    examples: payload.examples || [], tip: payload.tip, at: Date.now()
  }
  // 只裁超出部分：以前每次查词都对 40 条全量 sort，纯浪费
  const keys = Object.keys(all)
  if (keys.length > MAX_CACHE) {
    keys.sort(function (a, b) { return (all[a].at || 0) - (all[b].at || 0) })
    keys.slice(0, keys.length - MAX_CACHE).forEach(function (k) { delete all[k] })
  }
  try {
    wx.setStorageSync(CACHE_KEY, all)
  } catch (e) {
    // 第二十四轮 S24-6：缓存写不进去只影响「下次不用再查」，本次结果照常返回
    require('./logger').warn('[ai-lookup] 查词缓存写不进去', e && e.message)
  }
}

// 在途去重（第二十轮）：同一个词连点两次「AI 查一下」会并发两条 12s 请求，
// 既慢又白吃设备额度（Worker 按设备限流）。同 key 的请求只发一条，后来者挂同一条 Promise。
// 结束后留 500ms 再删，把「手抖双击」也吃掉。
const _inflight = new Map()

// 在途请求（第二十轮 S4）：查词页离开就把没回来的请求掐掉
const _live = new Set()
function abortAll() {
  _live.forEach(function (t) {
    try { t && t.abort && t.abort() } catch (e) {
      // 请求可能已经结束了，abort 抛错无所谓
    }
  })
  _live.clear()
}

function _dropSoon(key) {
  // 同上：settle 即删。连点两下的第二次请求，第一个还没回来，天然在合并窗口内。
  _inflight.delete(key)
}

// cb({ ok, found, word, phonetic, meaning, examples: [{text, cn}], tip, cached, reason })
function lookup(word, lang, cb) {
  const q = String(word || '').trim()
  if (!q) { cb({ ok: false, reason: 'empty' }); return }
  if (!configured()) { cb({ ok: false, reason: 'not-configured' }); return }
  // 断网就别发了：等 12 秒超时的体验比立刻说「现在没网」差得多
  if (!net.isOnline()) { cb({ ok: false, reason: 'offline' }); return }

  const hit = fromCache(q, lang)
  if (hit) {
    cb({ ok: true, found: true, cached: true, word: hit.word, phonetic: hit.phonetic,
      meaning: hit.meaning, examples: hit.examples, tip: hit.tip })
    return
  }

  const ikey = keyOf(q, lang)
  const pending = _inflight.get(ikey)
  if (pending) { pending.push(cb); return }

  const waiters = [cb]
  _inflight.set(ikey, waiters)
  const finish = function (r) {
    _inflight.delete(ikey)
    _dropSoon(ikey)
    waiters.forEach(function (f) {
      try { f(r) } catch (e) {
        // 某一条挂着的回调自己抛错，不能连累同 key 的其它回调
        require('./logger').warn('[ai-lookup] 查词回调抛错', e && e.message)
      }
    })
  }

  // 第二十五轮 S25-4：网络抖动 / 上游 5xx / 429 自动重试一次。
  // 以前第一次失败就直接告诉用户「没查到」，用户得自己再点一遍；
  // 而 Worker 侧的失败大头是 Gemini 超时返回的 502，重试一次基本都能回来。
  // 不重试的两种情况：found:false（真的查了，只是没这个词）、其它 4xx（请求本身不对，重发也一样）。
  const retry = function (attempt) {
    setTimeout(function () { send(attempt + 1) }, RETRY_DELAY)
  }
  const send = function (attempt) {
    // 先声明再赋值：测试桩里的 wx.request 是同步回调的，回调跑到时 task 还没完成初始化
    let task
    try {
      task = wx.request({
        url: AI_URLS[0] + '?q=' + encodeURIComponent(q) + '&lang=' + (lang || 'en'),
        method: 'GET',
        timeout: TIMEOUT,
        // 设备标识：服务端用它分摊额度（同一 WiFi 下几台手机不至于互相挤占）
        header: { 'x-device-id': device.scopedId() },
        success(res) {
          _live.delete(task)
          const d = res && res.data
          if (res.statusCode !== 200 || !d || !d.ok) {
            const retryable = res.statusCode >= 500 || res.statusCode === 429
            if (retryable && attempt === 0) { retry(attempt); return }
            finish({ ok: false, reason: (d && d.error) || 'bad-response', status: res.statusCode })
            return
          }
          if (d.found) saveCache(q, lang, d)
          finish(d)
        },
        fail() {
          _live.delete(task)
          if (attempt === 0) { retry(attempt); return }
          finish({ ok: false, reason: 'network' })
        }
      })
      if (task && task.abort) _live.add(task)
    } catch (e) {
      if (attempt === 0) { retry(attempt); return }
      finish({ ok: false, reason: 'network' })
    }
  }
  send(0)
}

// 本地缓存现状（第十六轮）：统计页要显示「N 条 · 清理」，只给 clearCache 没有读数不直观
function cacheInfo() {
  const all = cacheAll()
  const keys = Object.keys(all)
  let bytes = 0
  try { bytes = JSON.stringify(all).length } catch (e) { bytes = 0 }
  return { count: keys.length, bytes: bytes }
}

function clearCache() {
  try { wx.removeStorageSync(CACHE_KEY) } catch (e) {
    // 删不掉时内存里的缓存已经清了，下次仍会重新查
    require('./logger').warn('[ai-lookup] 查词缓存删不掉', e && e.message)
  }
  return true
}

module.exports = { lookup: lookup, configured: configured, clearCache: clearCache, cacheInfo: cacheInfo, abortAll: abortAll, AI_URLS: AI_URLS, MAX_CACHE: MAX_CACHE, TIMEOUT: TIMEOUT, RETRY_DELAY: RETRY_DELAY }
