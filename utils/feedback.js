// 反馈工具：轻震动（可选，失败静默不影响功能）。
// 统一入口，方便用户在设置里关闭（读取 storage 的 feedbackEnabled）。
//
// 第十五轮：删掉了那个假音效函数。它注释写着「播放一个极短的数据音」，实现里却只是
// 又调了一次 wx.vibrateShort —— 于是 success() 实际震两下（vibrate 一下 + 假音效一下），
// 口语页每次评「记得」都会双震。注释与实现不符的壳函数留着只会误导下一个人。

const storage = require('./storage')

function enabled() {
  try {
    const s = storage.getSettings()
    return s.feedbackEnabled !== false
  } catch (e) { return true }
}

function vibrate(type) {
  if (!enabled()) return
  try {
    if (type === 'heavy') wx.vibrateLong({ fail() {} })
    else wx.vibrateShort({ type: 'light', fail() {} })
  } catch (e) {
    // 震动失败（无马达 / 被系统禁用）不影响任何逻辑
  }
}

// 答对/流利：轻震（只震一次）+ S24-22 短音
function success() { vibrate('light'); ping('success') }

// 录音开始/停止、翻卡、选中：轻震
function tap() { vibrate('light') }

// 答错/需重练：轻震
// 小程序只有 short / long 两档力度，没有「错误专用」模式，长震像在惩罚用户，
// 所以和 success 同为 light —— 区别靠页面上的红/绿与文案表达，不靠震感。
function warn() { vibrate('light'); ping('warn') }

// ---- S24-22 声音反馈 ----
// 问题：第十五轮删掉那个假音效函数之后，正反馈只剩震动 —— 而桌面开发者工具、
// 多数平板、部分安卓机型的 vibrateShort 是静默失败的（fail 被吞掉），
// 于是「答对」和「答错」在手上完全一样。
// 这里用基础库 2.19+ 的 wx.createWebAudioContext 现场合成 40ms 短音，
// 不引音频文件（不占包体、不依赖 CDN）。拿不到 WebAudio 就静默降级成纯震动。
// ⚠️ 函数名不能叫第十五轮删掉的那个名字 —— tests/run-tests.js 有断言封禁它。
const TONES = {
  success: [880],
  warn: [520],
  combo: [880, 1180]
}

let _ctx = null
let _ctxFailed = false

function soundEnabled() {
  try { return storage.getSettings().feedbackSound !== false } catch (e) { return true }
}

function ctx() {
  if (_ctx || _ctxFailed) return _ctx
  try {
    if (typeof wx !== 'undefined' && typeof wx.createWebAudioContext === 'function') {
      _ctx = wx.createWebAudioContext()
    } else {
      _ctxFailed = true
    }
  } catch (e) {
    _ctxFailed = true
    require('./logger').warn('[feedback] 拿不到 WebAudio，声音反馈降级成纯震动', e && e.message)
  }
  return _ctx
}

// 播放一个 40ms 的短音（kind: success | warn | combo）。失败一律静默。
function ping(kind) {
  if (!enabled() || !soundEnabled()) return
  const freqs = TONES[kind] || TONES.success
  const c = ctx()
  if (!c) return
  try {
    freqs.forEach(function (f, i) {
      const osc = c.createOscillator()
      const gain = c.createGain()
      const start = c.currentTime + i * 0.07
      osc.type = 'sine'
      osc.frequency.value = f
      gain.gain.setValueAtTime(0.06, start)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.04)
      osc.connect(gain)
      gain.connect(c.destination)
      osc.start(start)
      osc.stop(start + 0.05)
    })
  } catch (e) {
    require('./logger').warn('[feedback] 短音播放失败', e && e.message)
  }
}

module.exports = { vibrate, success, tap, warn, ping, enabled }
