// 开口导入（第二十三轮 R23-3）：把「说完一批句子」变成可预览的素材行。
// 复用 utils/translate.js 的成熟形态：同一套 base64 读取、错误话术、abortAll、
// 请求在途去重。区别只有一处——/dictate 的结果是「一行一句」，不是单句翻译。
//
// 为什么走服务器而不是端侧识别：本项目主包已经 1170KB，任何端侧 ASR 模型都会顶穿
// 2048KB 上限；而 Worker 的 dictatePrompt 会先「去掉口头语再拆句」——这正是
// Chatterfly「不必想好，开口就好」里「整理」那一步（见 优化方案-第二十三轮.md）。
// 录音不落 KV、结果不缓存（handleDictate 全程 no-store）。
const device = require('./device')
const net = require('./net')

const ENDPOINT = 'https://ai.qy663.de5.net/dictate'
const MAX_B64 = 400 * 1024        // 与 Worker 的 DC_MAX_B64 保持一致
const MAX_TEXT = 2400             // 与 DC_MAX_TEXT 一致：粘贴长文拆分的上限
const TIMEOUT = 15000             // 一批句子的整理比单句翻译慢，超时放宽到 15s

const MIME = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  webm: 'audio/webm',
  ogg: 'audio/ogg'
}

function mimeOf(filePath) {
  const m = String(filePath || '').match(/\.([a-z0-9]+)(?:\?|$)/i)
  return (m && MIME[m[1].toLowerCase()]) || 'audio/mpeg'
}

function readBase64(filePath) {
  return new Promise(function (resolve) {
    let fsx = null
    try { fsx = wx.getFileSystemManager() } catch (e) { fsx = null }
    if (!fsx || !filePath) { resolve(''); return }
    fsx.readFile({
      filePath: filePath,
      encoding: 'base64',
      success(res) { resolve(res.data || '') },
      fail() { resolve('') }
    })
  })
}

function explain(code, fallback) {
  if (code === 'rate-limited') return '今天开口导入的次数用完了，明天再来'
  if (code === 'audio-too-long') return '这段太长了，一次说一分钟以内的'
  if (code === 'text-too-long') return '粘贴的内容太长了，分批来'
  if (code === 'unclear') return fallback || '没听清，靠近一点再说一次'
  if (code === 'not-configured') return 'AI 服务暂未开启'
  if (code === 'offline') return '当前离线，连网后再试'
  if (code === 'timeout') return '整理超时，再试一次或改用手打'
  return '没听清，再试一次'
}

// 请求在途登记（对齐 utils/ai-quiz.js / utils/translate.js）：离页时 abortAll 掐掉。
const _live = new Set()
function abortAll() {
  _live.forEach(t => { try { t && t.abort && t.abort() } catch (e) {
    // 同上
  } })
  _live.clear()
}

// dictate({ filePath } | { text }, lang) → { ok, lines: [...] } | { ok:false, error, message }
function dictate(opts) {
  const o = opts || {}
  const lang = o.lang || 'en'
  const plain = String(o.text || '').trim()

  if (!net.isOnline()) {
    return Promise.resolve({ ok: false, error: 'offline', message: explain('offline') })
  }

  function send(payload) {
    return new Promise(function (resolve) {
      // 先声明再赋值：测试桩的 success 是同步回调，直接 task = wx.request(...)
      // 会在回调里撞 TDZ（第二十轮踩过的坑）。
      let task = null
      task = wx.request({
        url: ENDPOINT,
        method: 'POST',
        timeout: TIMEOUT,
        header: { 'content-type': 'application/json', 'x-device-id': device.scopedId() },
        data: payload,
        success(res) {
          _live.delete(task)
          const d = res && res.data
          if (d && d.ok && Array.isArray(d.lines) && d.lines.length) {
            resolve({ ok: true, lines: d.lines })
          } else {
            resolve({ ok: false, error: (d && d.error) || 'network', message: explain(d && d.error, d && d.message) })
          }
        },
        fail(err) {
          _live.delete(task)
          const msg = String((err && err.errMsg) || '')
          const code = /timeout/i.test(msg) ? 'timeout' : 'network'
          resolve({ ok: false, error: code, message: explain(code) })
        }
      })
      if (task && typeof task.abort === 'function') _live.add(task)
    })
  }

  if (o.filePath) {
    return readBase64(o.filePath).then(function (b64) {
      if (!b64) return { ok: false, error: 'network', message: '录音读不出来，再试一次' }
      if (b64.length > MAX_B64) return { ok: false, error: 'audio-too-long', message: explain('audio-too-long') }
      return send({ audio: b64, mime: mimeOf(o.filePath), lang: lang })
    })
  }
  if (plain) {
    if (plain.length > MAX_TEXT) return Promise.resolve({ ok: false, error: 'text-too-long', message: explain('text-too-long') })
    return send({ text: plain, lang: lang })
  }
  return Promise.resolve({ ok: false, error: 'empty', message: '先说几句或粘贴一段素材' })
}

module.exports = { dictate, explain, mimeOf, abortAll, ENDPOINT, MAX_B64, MAX_TEXT }
