// 练习计时：只统计「真的在练」的时间，不记任何内容。
// 儿童模式用它做休息提醒（15 分钟一次、30 分钟一次，每天各一次）。
// 用法：页面 onShow → timer.start(isKid)；onHide / onUnload → timer.stop()；
//       用户做了真动作（评分、答题、播放）→ timer.touch()。
//
// 第十三轮重写：提醒时机从「离开页面时结算」改成「页内定时到点就弹」。
// 旧实现在 stop() 里才检查，于是孩子在口语页连着练 40 分钟一次提醒都没有；
// 等终于离开，又一次性补弹 15 分钟、30 分钟两条，说的还是已经过去的事。
//
// 第十五轮：加空闲跳过。原来只要页面停在前台就一直算，只有 3 秒的下限、没有上限：
// 手机开着口语页去吃饭，回来「儿童小结」写「练了 120 分钟」；平板挂一整晚就是十几小时。
// 现在按「相邻两次操作之间的间隔」累加，单段间隔超过 IDLE_MS 的部分不计。
// 一坐半小时一直在评卡照旧算满，只有「坐在那儿没动」不算。
const storage = require('./storage')
const kidMode = require('./kid-mode')

// 超过这么久没有任何操作，中间的空白就不算练习
const IDLE_MS = 90 * 1000

let _t0 = 0        // 本次前台开始的时间戳（0 = 当前不在前台）
let _acc = 0       // 本次前台已累计的毫秒数（已扣掉空闲段）
let _last = 0      // 最近一次操作（或 start）的时间戳
let _kid = false
let _timer = null  // 到点提醒的定时器
let _pendingStep = 0 // S22-24：已弹出但用户还没点「知道了」的档位（0 = 没有挂起弹窗）

const REST_TEXT = {
  15: { title: '休息一下 👀', content: '已经练了 15 分钟啦。看看远处，让眼睛歇一会儿，回来再练。' },
  30: { title: '练得够久了', content: '已经练了 30 分钟，今天很努力了。休息一下，明天再来接着练。' }
}

// 把「上一次打点到现在」这一段记进 _acc，单段封顶 IDLE_MS
function takeGap(now) {
  if (!_t0) return
  const from = _last || _t0
  const gap = now - from
  if (gap > 0) _acc += Math.min(gap, IDLE_MS)
  _last = now
}

// 已累计的练习秒数 = 今天落盘的 + 本次前台（扣掉空闲后）的
// 为什么不能只用 storage.getPracticeSeconds()：那是 stop() 时才落盘的，
// 一次长练习期间它一直停在进入页面那一刻的值，页内定时就永远等不到 15 分钟。
function elapsedSeconds() {
  const base = storage.getPracticeSeconds() || 0
  if (!_t0) return base
  const from = _last || _t0
  const pending = Math.min(Math.max(0, Date.now() - from), IDLE_MS)
  return base + (_acc + pending) / 1000
}

function disarm() {
  if (_timer) {
    try { clearTimeout(_timer) } catch (e) {
      // clearTimeout 对已触发的定时器会抛：这里只负责把句柄复位
    }
    _timer = null
  }
}

// 按「还剩多久到下一个没提示过的档位」设一个定时器
function arm() {
  disarm()
  if (!_kid) return
  const steps = kidMode.REST_STEPS
  const elapsed = elapsedSeconds()
  let target = 0
  for (let i = 0; i < steps.length; i++) {
    if (storage.kidRestSeen(String(steps[i]))) continue  // 今天这一档已经提示过
    if (steps[i] === _pendingStep) continue             // S22-24：弹了但没确认的档位，跳过它排下一档
    // 取第一个「今天还没提示过」的档位。已经过点的话 wait 会是 0，等于马上补一次 ——
    // 不能跳过去，否则这一档今天就再也不会出现了（例如上次小程序被系统杀掉、定时器没跑成）。
    target = steps[i]
    break
  }
  if (!target) return
  const wait = Math.max(0, target * 60 * 1000 - elapsed * 1000)
  _timer = setTimeout(function () {
    _timer = null
    fire(target)
  }, wait)
}

function fire(step) {
  if (!_kid) return
  if (storage.kidRestSeen(String(step))) { arm(); return }
  const t = REST_TEXT[step] || REST_TEXT[15]
  // S22-24：兜底排程不依赖 modal 的 complete —— 先排下一档，再弹窗。
  // 这样即使系统杀掉进程 / 用户不点确认就切走，下一档也已经在定时器里了。
  _pendingStep = step
  arm()
  try {
    wx.showModal({
      title: t.title,
      content: t.content,
      showCancel: false,
      confirmText: '知道了',
      complete: function () {
        if (_pendingStep === step) {
          _pendingStep = 0
          storage.markKidRestSeen(String(step)) // 确认后才记「今天提示过」，没确认下次还弹
          arm()
        }
      }
    })
  } catch (e) {
    if (_pendingStep === step) {
      _pendingStep = 0
      storage.markKidRestSeen(String(step))
      arm()
    }
  }
}

// 空闲被跳过之后，累计时长可能已经越过某个档位，而定时器还排在更晚的时间点。
// 每次操作顺手看一眼：真到点了就立刻补弹，不等那个已经不准的定时器。
function checkDue() {
  if (!_kid) return
  const steps = kidMode.REST_STEPS
  const elapsed = elapsedSeconds()
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]
    if (storage.kidRestSeen(String(step))) continue
    if (step === _pendingStep) return  // S22-24：这个档的弹窗还挂着，别重复弹
    if (elapsed >= step * 60) { disarm(); fire(step); return }
    return   // 第一个没提示过的档位都还没到，更远的更不用看
  }
}

// 用户做了真动作（评分 / 答题 / 播放）：打一个点
function touch() {
  if (!_t0) return
  takeGap(Date.now())
  checkDue()
}

function start(kid) {
  _kid = !!kid
  _t0 = Date.now()
  _acc = 0
  _last = 0
  arm()
}

function stop() {
  disarm()
  if (!_t0) return
  takeGap(Date.now())
  const sec = Math.round(_acc / 1000)
  _t0 = 0
  _acc = 0
  _last = 0
  // 3 秒以下多半是误触（切个语言又切回来），不值得记
  if (sec < 3) return
  storage.addPracticeSeconds(sec)
  // S22-24：如果还有「已弹出但没确认」的休息档，别让离开页面把下一档定时器一起清掉。
  // 已落盘的时长刚加进去，这里按新基准重排一次即可。
  if (_pendingStep) arm()
  // 注意：这里不再弹提醒 —— 提醒由页内定时器负责，见文件头。
}

// 给测试与「切换档案」用：把计时归零，不记时长
function reset() {
  disarm()
  _t0 = 0
  _acc = 0
  _last = 0
  _pendingStep = 0 // S22-24：切档案时清掉挂起弹窗，免得跨档案冒出来
}

module.exports = { start: start, stop: stop, reset: reset, touch: touch, elapsedSeconds: elapsedSeconds, IDLE_MS: IDLE_MS }
