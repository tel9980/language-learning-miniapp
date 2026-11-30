// 分享文案：把「练英语口语」里的语种名跟着当前语种走。
//
// 以前 8 处都写死「英语」：学日语的用户连续打卡 30 天，分享出去是
// 「我在「语伴」连续打卡 30 天……一起来练英语口语吧」——对方点进来是日语界面，
// 两边对不上，对分享人自己的可信度也是折扣。
//
// 这里只做一件事：给一个语种码，返回该语种的「…口语」说法。
// 文案模板统一放这里，页面只管把数据递进来（见 pages/index、pages/stats、pages/share）。
const { getLangMeta } = require('./lang')

// 语种名 → 「练X口语」的 X。getLangMeta().name 已经是「英语/日语/越南语/韩语」，
// 直接拼即可；这里留一张表是为了以后要改说法（比如加「粤语」写成「广东话」）不用翻页面。
const SPOKEN = {
  en: '英语',
  ja: '日语',
  vi: '越南语',
  ko: '韩语'
}

function spokenOf(lang) {
  if (SPOKEN[lang]) return SPOKEN[lang]
  const m = getLangMeta(lang)
  return (m && m.name) || '外语'
}

/**
 * 拼分享标题。
 * @param {{lang?:string, streak?:number, mastered?:number, badges?:number}} opts
 * @returns {string}
 */
function title(opts) {
  const o = opts || {}
  const name = spokenOf(o.lang)
  const streak = o.streak || 0
  const mastered = o.mastered || 0
  const badges = o.badges || 0

  if (streak || mastered) {
    let t = '我在「语伴」连续打卡 ' + streak + ' 天，掌握了 ' + mastered + ' 个' + name + '词'
    if (badges) t += '，解锁 ' + badges + ' 枚徽章'
    return t + '，一起来练' + name + '口语吧'
  }
  return '来和我一起练' + name + '口语｜语伴'
}

/** 邀请页/朋友圈那种更短的版本 */
function invite(opts) {
  const o = opts || {}
  const name = spokenOf(o.lang)
  const who = o.name || '我'
  return who + '邀请你一起用「语伴」练' + name + '口语，点开就能试，免费～'
}

/** 截断成「前 n 个字 + …」，分享标题太长在微信里会被折成两行且后半截看不见 */
function clip(str, n) {
  const t = String(str || '').replace(/\s+/g, ' ').trim()
  if (!t) return ''
  const chars = Array.from(t)
  return chars.length > n ? chars.slice(0, n).join('') + '…' : t
}

/**
 * 第二十轮 F5：分享「我练的这一句」。
 * 以前分享只能给一句「我连续打卡 N 天」—— 收到的人不知道点开能干嘛。
 * 带上一句真实的句子（外语 + 中文），对方一眼就知道这是什么、难度如何。
 * @param {{lang?:string, text?:string, cn?:string, name?:string}} opts
 */
function inviteSentence(opts) {
  const o = opts || {}
  const name = spokenOf(o.lang)
  const text = clip(o.text, 18)
  if (!text) return invite({ lang: o.lang, name: o.name })
  const cn = clip(o.cn, 10)
  return '我在练' + name + '这句：' + text + (cn ? '（' + cn + '）' : '') + '｜来试试？'
}

module.exports = {
  title: title, invite: invite, inviteSentence: inviteSentence,
  spokenOf: spokenOf, SPOKEN: SPOKEN, clip: clip
}
