// 反馈工具：轻震动（可选，失败静默不影响功能）。
// 统一入口，方便用户在设置里关闭（读取 storage 的 feedbackEnabled）。
//
// 第十五轮：删掉了 playTone()。它注释写着「播放一个极短的数据音」，实现里却只是
// 又调了一次 wx.vibrateShort —— 于是 success() 实际震两下（vibrate 一下 + playTone 一下），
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
  } catch (e) {}
}

// 答对/流利：轻震（只震一次）
function success() { vibrate('light') }

// 录音开始/停止、翻卡、选中：轻震
function tap() { vibrate('light') }

// 答错/需重练：轻震
// 小程序只有 short / long 两档力度，没有「错误专用」模式，长震像在惩罚用户，
// 所以和 success 同为 light —— 区别靠页面上的红/绿与文案表达，不靠震感。
function warn() { vibrate('light') }

module.exports = { vibrate, success, tap, warn, enabled }
