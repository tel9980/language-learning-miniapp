// 原生外观（第十四轮）：底部 tabBar 与窗口背景是**原生层**，不吃 wxss。
// app.json 里的 tabBar.backgroundColor / window.backgroundColor / page{background}
// 都是静态值，所以深色模式以前只管页面内部——页面全黑、底栏一条白、下拉回弹闪浅灰。
//
// 为什么放在这里而不是只放 app.js 的 applyTheme：
// onLaunch 时 tabBar 可能还没建好，那时调 setTabBarStyle 有概率不生效；
// 页面每次 onShow 都会走 theme Behavior 的 syncTheme，从这里再兜一次最稳。
// 用 _applied 记住上次的值，重复调用直接返回，不会每页都发一次跨线程调用。
//
// 第二十四轮 S24-10：`_applied` 只对**全局层**（tabBar / 窗口背景）成立。
// setNavigationBarColor 作用的是「当前页」的导航条，换页后新页面用的还是 app.json 的
// 静态亮蓝 —— 于是深色模式下切一页顶栏就回退成 #4A6CF7。导航条必须每页都发，
// 所以拆出 applyNav()，由 apply() 每次调用（apply 只被 syncTheme 调，天然一页一次）。
const DARK_BG = '#1A1F2B'   // 与 app.wxss 的 .theme-dark 底色一致
const DARK_NAV = '#262D3D'  // 深色下的导航条：比页面底浅一点，才有层次
const LIGHT_NAV = '#4A6CF7' // 浅色下的导航条：品牌蓝（与 app.json 一致）
const LIGHT_BG = '#F5F7FB'  // 与 app.json 的 window.backgroundColor / page 背景一致
const DARK_ON = '#8FA8FF'   // #4A6CF7 压在 #1A1F2B 上对比度只有 3.13，深色下提亮
const LIGHT_ON = '#4A6CF7'

let _applied = null

// 导航条：**当前页**的原生层，每页都要发一次，不能去重
function applyNav(dark) {
  const on = !!dark
  if (typeof wx === 'undefined') return
  if (typeof wx.setNavigationBarColor !== 'function') return
  // frontColor 只接受 #ffffff / #000000
  try {
    wx.setNavigationBarColor({ frontColor: '#ffffff', backgroundColor: on ? DARK_NAV : LIGHT_NAV })
  } catch (e) {
    // 导航条失败不该影响页面本身，但也不该一声不响
    try { require('./logger').warn('[chrome] 设置导航条颜色失败', e && e.message) } catch (e2) {
      // logger 自己起不来（极早期 / 模块环）时连日志也只能放弃
    }
  }
}

function apply(dark) {
  const on = !!dark
  // S24-10：导航条在去重**之前**发，换页时新页面才会重新上色
  applyNav(on)
  if (_applied === on) return
  _applied = on
  if (typeof wx === 'undefined') return
  if (typeof wx.setTabBarStyle === 'function') {
    try {
      wx.setTabBarStyle({
        backgroundColor: on ? DARK_BG : '#FFFFFF',
        color: '#8A94A6',
        selectedColor: on ? DARK_ON : LIGHT_ON,
        borderStyle: 'black'
      })
    } catch (e) {
      try { require('./logger').warn('[chrome] 设置 tabBar 样式失败', e && e.message) } catch (e2) {
        // 同上
      }
    }
  }
  if (typeof wx.setBackgroundColor === 'function') {
    const bg = on ? DARK_BG : LIGHT_BG
    try {
      // backgroundColorTop/Bottom 要一起给，iOS 下拉回弹露出的是这两个
      wx.setBackgroundColor({ backgroundColor: bg, backgroundColorTop: bg, backgroundColorBottom: bg })
    } catch (e) {
      try { require('./logger').warn('[chrome] 设置窗口背景失败', e && e.message) } catch (e2) {
        // 同上
      }
    }
  }
}

// 测试用：清掉缓存，让下一次 apply 真的发调用
function reset() { _applied = null }

module.exports = { apply, applyNav, reset, DARK_BG, LIGHT_BG, DARK_NAV }
