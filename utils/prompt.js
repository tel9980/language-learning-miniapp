// 统一的「弹框输入」封装（第十轮）
//
// 为什么要这个：wx.showModal 的 editable 模式全项目用了 7 处，
// 其中「设置每日目标」在 pages/index/index.js 与 pages/stats/stats.js 里
// 是两份一字不差的复制。校验规则、placeholder、toast 文案全一样，
// 改一处忘另一处就会不一致 —— 这种重复收进一个地方更稳。
//
// 只封装纯输入 + 校验 + 回调，不碰页面状态；页面拿到值自己 setData / refresh。

// S24-29：校验失败原来是 toast + 弹窗已关，用户刚打的字全丢，得从头再输一遍。
// 现在失败就用同一个弹窗重开一次，并把刚才的输入填回去（placeholderText）；
// 只重开一次（retry 参数），避免用户一直填错时陷入死循环。
function askNumber(opts, retry) {
  const o = opts || {}
  const min = o.min === undefined ? 1 : o.min
  const max = o.max === undefined ? 200 : o.max
  const title = o.title || '请输入数字'
  const base = o.content || ('请输入 ' + min + '-' + max + ' 的数字')
  const content = retry ? base + '（刚才填的不在范围内，再来一次）' : base
  const last = retry && retry.last !== undefined ? String(retry.last) : (o.value === undefined ? '' : String(o.value))
  wx.showModal({
    title: title,
    content: content,
    editable: true,
    placeholderText: last,
    success(res) {
      if (!res.confirm) return
      const raw = String(res.content === undefined ? '' : res.content).trim()
      const n = parseInt(raw, 10)
      if (!isNaN(n) && n >= min && n <= max) {
        if (o.done) o.done(n)
        return
      }
      if (!retry) {
        askNumber(o, { last: raw })
      } else {
        // 第二次还不对就认了，别再弹第三次
        wx.showToast({ title: '请输入 ' + min + '-' + max + ' 的数字', icon: 'none' })
      }
    }
  })
}

function askText(opts, retry) {
  const o = opts || {}
  const maxLen = o.maxLen || 20
  const title = o.title || '请输入'
  const base = o.content || ''
  const content = retry ? (retry.why ? retry.why + '，再来一次' : '再来一次') : base
  const last = retry && retry.last !== undefined ? String(retry.last) : (o.value === undefined ? '' : String(o.value))
  wx.showModal({
    title: title,
    content: content,
    editable: true,
    placeholderText: last,
    success(res) {
      if (!res.confirm) return
      const v = String(res.content || '').trim()
      const bad = !v ? '不能为空' : (v.length > maxLen ? '最多 ' + maxLen + ' 个字' : '')
      if (!bad) {
        if (o.done) o.done(v)
        return
      }
      // S24-29：同上，失败带原输入重开一次
      if (!retry) {
        askText(o, { last: v, why: bad })
      } else {
        wx.showToast({ title: bad, icon: 'none' })
      }
    }
  })
}

module.exports = { askNumber: askNumber, askText: askText }
