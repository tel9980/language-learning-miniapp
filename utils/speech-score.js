// 发音评测
//
// 主路径：智聆口语评测插件（ihearing-eval, provider wx63d6102e26f0a3f8）
//   它自己录音 + 直接返回发音准确度/流畅度/完整度，以及逐词的匹配情况，
//   比「先识别成文字、再在本地算文字相似度」准得多——后者只要识别器猜对了词
//   就给满分，发音含糊也照样高分，本质是「识别准确率」不是「发音准确度」。
//
// 备用路径：微信同声传译（WechatSI）实时转文字 + 本地 Levenshtein 相似度。
//
// 两者都不可用（未添加插件 / 该语种不支持 / 调用失败）→ 静默降级为纯自评，
// 绝不阻断练习。

// ---------- 智聆口语评测 ----------
const MAX_CONTENT_WORDS = 15 // 插件限制：content 不超过 15 个词
const DEFAULT_SCORE_COEFF = 1.5 // [1.0, 4.0]，1.0 最宽松；对学习者偏宽松一点更友好

let evalPlugin = null
let evalState = 'unknown' // unknown | ready | unavailable

// ---------- 单例归属（第二十轮） ----------
// 两个插件的 record recognition manager 都是**全局单例**：谁最后创建，就把
// onStart/onStop/onError 挂到同一个对象上。之前 createEvaluator 和 createRecognizer
// 各自裸赋值，于是「跟读评测 → 进对练 → 再跟读」这条路径上，前一个实例的回调会被
// 后一个静默顶掉；反过来 stop() 时插件触发的是别人的回调，音频就送错了地方
// （最坏情况：跟读录音被当成对练录音上传到境外 AI）。
//
// 修法：每次 start 抢占归属，回调里先自检还是不是自己，不是就直接 return。
// 这样「谁在录，结果就只归谁」，不会被静默串台。
let _activeOwner = null

function releaseAll() {
  _activeOwner = null
}

function getEvalPlugin() {
  if (evalPlugin) return evalPlugin
  if (evalState === 'unavailable') return null
  try {
    // 插件名必须写成字面量：小程序后台的「代码质量」扫描靠静态匹配 requirePlugin('xxx')
    // 来判断插件有没有被使用，写成变量会被判成「引用了无使用的插件」。
    evalPlugin = requirePlugin('ihearing-eval') // 未添加插件时这里会抛错
    evalState = evalPlugin ? 'ready' : 'unavailable'
    return evalPlugin
  } catch (e) {
    evalState = 'unavailable'
    return null
  }
}

// 智聆目前只提供中英文评测：日语、越南语都不支持 → 走自评
// 智聆只支持中英文：日语、越南语、韩语都拿不到客观分，只能自评
const NO_EVAL_LANGS = { ja: 1, vi: 1, ko: 1 }
function supportsLang(lang) {
  return !NO_EVAL_LANGS[lang]
}

// 按文本判断能不能评测：素材是英文、用户却把语言切到日语时，仍然应该能评测
const KANA_RE = /[\u3040-\u309f\u30a0-\u30ff]/
// 越南语特有的字母（ă â đ ê ô ơ ư）与声调符号：智聆不认识越南语，送进去只会白跑一次请求
const VI_RE = /[ăâđêôơưĂÂĐÊÔƠƯ]|[àáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i
// 韩语谚文：智聆不认识韩语，送进去只会白跑一次请求
const HANGUL_RE = /[\uac00-\ud7a3\u1100-\u11ff\u3130-\u318f]/
function canEvaluateText(text) {
  const t = String(text || '')
  if (KANA_RE.test(t)) return false
  if (VI_RE.test(t)) return false
  if (HANGUL_RE.test(t)) return false
  return getEvalPlugin() != null
}

function canEvaluate(lang) {
  if (!supportsLang(lang)) return false
  return getEvalPlugin() != null
}

// ---------- 微信同声传译（备用） ----------
let plugin = null
let pluginState = 'unknown' // unknown | ready | unavailable

function getPlugin() {
  if (plugin) return plugin
  if (pluginState === 'unavailable') return null
  try {
    plugin = requirePlugin('WechatSI') // 未添加插件时这里会抛错
    pluginState = plugin ? 'ready' : 'unavailable'
    return plugin
  } catch (e) {
    pluginState = 'unavailable'
    return null
  }
}

// 任意一种评测方式可用即返回 true。
// 传 lang 时按语种判断：智聆只认中英文，日语只能靠同声传译（不挑语种）。
function isSupported(lang) {
  if (lang) {
    if (canEvaluate(lang)) return true
    return getPlugin() != null
  }
  return getEvalPlugin() != null || getPlugin() != null
}

// 归一化：小写、去标点、去多余空格
function normalizeText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[.,!?;:'"()\[\]{}，。！？；：、]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function countWords(s) {
  const t = normalizeText(s)
  return t ? t.split(' ').length : 0
}

// Levenshtein 相似度 0..1
function similarity(a, b) {
  a = normalizeText(a); b = normalizeText(b)
  if (!a || !b) return 0
  if (a === b) return 1
  const m = a.length, n = b.length
  let prev = new Array(n + 1)
  for (let j = 0; j <= n; j++) prev[j] = j
  for (let i = 1; i <= m; i++) {
    const cur = new Array(n + 1); cur[0] = i
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return Math.max(0, 1 - prev[n] / Math.max(m, n))
}

// 插件返回的分数字段偶尔缺失或为字符串，统一成 0..100 的数字
function num(v) {
  const n = Number(v)
  if (!isFinite(n)) return 0
  return Math.max(0, Math.min(100, n))
}

// 单词模式看准确度；句子模式再掺入完整度和流畅度（漏词、卡顿都该扣分）
// result 可能为空（插件回调前出错误、或插件没装），一律当 0 分而不是抛异常——
// 这个函数在页面渲染路径上，抛一次就是白屏。
function scoreOf(result, mode) {
  if (!result || typeof result !== 'object') return 0
  const acc = num(result.pron_accuracy)
  if (mode === 'word') return Math.round(acc)
  const comp = num(result.pron_completion)
  const flu = num(result.pron_fluency)
  return Math.round(acc * 0.7 + comp * 0.2 + flu * 0.1)
}

// tag: 0 匹配 / 1 插入 / 2 删除 / 3 替代 / 4 oov / 5 unknown
const TAG_TEXT = { 1: '多读', 2: '漏读', 3: '读错', 4: '生词', 5: '未识别' }

// 音素低于这个分就点名（智聆 phone_info 里每个音素都有独立 pron_accuracy）。
// 60 分是「明显没读对」的体感线：再高会把正常口音也标成错，用户就不看了。
const LOW_PHONE = 60
const MAX_PHONES = 3

// 从 words[].phone_info[] 里挑出读得最差的几个音素。
// 智聆的 phone 是音素符号（θ、s、r 这种），不是字母，页面直接显示即可。
function badPhonesOf(w) {
  const list = Array.isArray(w && w.phone_info) ? w.phone_info : []
  return list
    .filter(p => p && p.phone && num(p.pron_accuracy) < LOW_PHONE)
    .map(p => ({ phone: String(p.phone), accuracy: Math.round(num(p.pron_accuracy)) }))
    .sort((a, b) => a.accuracy - b.accuracy)
    .slice(0, MAX_PHONES)
}

// 需要练的词：tag 非 0（多读/漏读/读错/生词）的词，外加「单词整体分低」的词。
// 两项都带上最差音素，页面就能说清「是哪个音没读对」，而不是只说这个词有问题。
function wrongWordsOf(result) {
  const words = Array.isArray(result && result.words) ? result.words : []
  return words
    .filter(w => w && (Number(w.tag) !== 0 || num(w.pron_accuracy) < LOW_PHONE))
    .map(w => ({
      word: w.word || '',
      tag: Number(w.tag),
      tagText: TAG_TEXT[Number(w.tag)] || '音不准',
      accuracy: Math.round(num(w.pron_accuracy)),
      phones: badPhonesOf(w)
    }))
}

// 创建一个评测器：{ supported, start, stop, evalMode }
// opts: { text, lang, scoreCoeff, onStart, onResult({score, accuracy, fluency, completion, filePath, wrongWords}), onError(res) }
//
// ⚠️ 插件内部自己调用 wx.getRecorderManager()（全局单例）来录音，会给它挂
// onStop/onStart/onError。所以走插件时**不要**再自己开 RecorderManager，
// 否则两边的回调会互相覆盖。录音文件从 onResult 的 filePath 拿。
function createEvaluator(opts) {
  opts = opts || {}
  const unsupported = { supported: false, evalMode: 'word', start() {}, stop() {} }
  const p = getEvalPlugin()
  if (!p || typeof p.getRecordRecognitionManager !== 'function') return unsupported

  const text = String(opts.text || '')
  if (!text.trim()) return unsupported
  if (countWords(text) > MAX_CONTENT_WORDS) return unsupported // 太长插件不收，交给自评

  let manager
  try { manager = p.getRecordRecognitionManager() } catch (e) { return unsupported }
  if (!manager || typeof manager.start !== 'function') return unsupported

  const evalMode = countWords(text) <= 1 ? 'word' : 'sentence'
  const owner = {}                 // 本次评测的归属标记，见文件顶部 _activeOwner
  const mine = function () { return _activeOwner === owner }

  manager.onStart = function () {
    if (!mine()) return
    if (opts.onStart) opts.onStart()
  }
  manager.onStop = function (res) {
    if (!mine()) return
    const result = (res && res.result) || {}
    const score = scoreOf(result, evalMode)
    if (opts.onResult) {
      opts.onResult({
        score: score,
        accuracy: Math.round(num(result.pron_accuracy)),
        fluency: Math.round(num(result.pron_fluency)),
        completion: Math.round(num(result.pron_completion)),
        filePath: (res && res.tempFilePath) || '',
        wrongWords: wrongWordsOf(result)
      })
    }
  }
  manager.onError = function (res) {
    if (!mine()) return
    if (opts.onError) opts.onError(res)
  }

  return {
    supported: true,
    evalMode: evalMode,
    start() {
      // 抢归属：这一刻起，这个 manager 的回调只往我这里送
      _activeOwner = owner
      try {
        manager.start({
          content: text,
          evalMode: evalMode,
          scoreCoeff: opts.scoreCoeff || DEFAULT_SCORE_COEFF,
          duration: 60000
        })
      } catch (e) {
        if (mine()) _activeOwner = null
        if (opts.onError) opts.onError(e)
      }
    },
    stop() {
      // 不是自己开的就什么都不做：盲调 manager.stop() 会把别人正在录的那段掐掉
      if (!mine()) return
      try { manager.stop() } catch (e) {
        // 声纹识别器可能已经收尾：再 stop 一次会抛，忽略
      }
    }
  }
}

// 同声传译的实时识别器（备用路径）：{ start, stop, supported }
// 重要：WechatSI 的识别管理器是从麦克风"实时录音识别"，不能识别已有录音文件。
// opts: { targetText, lang, onResult({score, recognized}), onError() }
function createRecognizer(opts) {
  opts = opts || {}
  const p = getPlugin()
  if (!p || typeof p.getRecordRecognitionManager !== 'function') {
    return { supported: false, start() {}, stop() {} }
  }
  let manager
  try { manager = p.getRecordRecognitionManager() } catch (e) {
    return { supported: false, start() {}, stop() {} }
  }
  let stopped = false
  const owner = {}
  const mine = function () { return _activeOwner === owner }
  manager.onStop = function (res) {
    if (!mine()) return
    const text = (res && res.result) || ''
    const score = opts.targetText ? Math.round(similarity(text, opts.targetText) * 100) : null
    if (opts.onResult) opts.onResult({ score, recognized: text })
  }
  manager.onError = function () {
    if (!mine()) return
    if (opts.onError) opts.onError()
  }
  return {
    supported: true,
    start() {
      stopped = false
      _activeOwner = owner
      try {
        manager.start({
          lang: opts.lang || 'en_US',
          duration: 60000
        })
      } catch (e) {
        if (mine()) _activeOwner = null
        if (opts.onError) opts.onError()
      }
    },
    stop() {
      if (stopped) return
      stopped = true
      if (!mine()) return
      try { manager.stop() } catch (e) {
        // 同上
      }
    }
  }
}

// 同声传译 TTS 是否可用（智聆只有评测、没有合成，所以单独判断）
function canTts() {
  const p = getPlugin()
  return !!(p && typeof p.textToSpeech === 'function')
}

// 同声传译 TTS 合成：文字 → 本地临时音频文件，作为外链发音全挂时的最终备用发音源
// cb({ok, filename})；插件未添加/合成失败一律 ok:false，调用方静默降级
function tts(text, lang, cb) {
  const p = getPlugin()
  if (!p || typeof p.textToSpeech !== 'function') { cb && cb({ ok: false }); return }
  try {
    p.textToSpeech({
      lang: lang || 'en_US',
      ttsContent: String(text || ''),
      success(res) { cb && cb({ ok: true, filename: res && res.filename }) },
      fail() { cb && cb({ ok: false }) }
    })
  } catch (e) {
    cb && cb({ ok: false })
  }
}

module.exports = { releaseAll, isSupported, canEvaluate, canEvaluateText, supportsLang, countWords, normalizeText, similarity, scoreOf, wrongWordsOf, LOW_PHONE, createEvaluator, createRecognizer, canTts, tts }
