// 文字宽度估算：判断一个词要不要降一档字号，才不会被卡片裁掉。
//
// 为什么不能只看字符数
// --------------------
// 第十二轮用 `word.length > 10` 当阈值，那个 10 是照着英文字母算出来的
// （accommodation 13 个字母 ≈ 7.67em）。但日语/中文一个字就是 1em，
// 「おやすみなさい」只有 7 个字符，却有 7em —— 在大字号（85rpx）下是 607rpx，
// 刚好比学习页卡片的可用宽 606rpx 多 1rpx；超大字号（97rpx）下是 691rpx，
// 顶出卡片 85rpx。这个 bug 是 tools/check-text-fit.js 跑出来的，不是肉眼看出来的。
//
// 所以这里按「估算宽度」判断，阈值来自真实可用宽：
//   学习页卡片 .word   可用 606rpx，最大字号 97rpx → 最多 606/97 ≈ 6.25em
//   口语页大词 .stage-word 可用 686rpx，最大字号 86rpx → 686/86 ≈ 7.98em
// 降到长词字号后（74rpx / 68rpx）分别能放到 8.19em / 10.09em；
// 再长还有 CSS 的 overflow-wrap: break-word 兜底硬断。
//
// 这张表同时被 tools/check-text-fit.js 用来做全量校验——**同一个函数、同一张表**，
// 免得「代码里的判定」和「检查器里的判定」各算一套又互相不一致。

// Arial Bold 的 advance 宽度，单位 1/1000 em。
// 只收本项目会出现的字符；未收录的按 0.56em 保守处理（略宽于平均值）。
const ADV = {
  ' ': 278,
  a: 556, b: 611, c: 556, d: 611, e: 556, f: 333, g: 611, h: 611, i: 278,
  j: 278, k: 556, l: 278, m: 889, n: 611, o: 611, p: 611, q: 611, r: 389,
  s: 556, t: 333, u: 611, v: 556, w: 778, x: 556, y: 556, z: 500,
  A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278,
  J: 556, K: 722, L: 611, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722,
  S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  '-': 333, '.': 278, ',': 278, "'": 238, ':': 333, ';': 333, '/': 278,
  '?': 611, '!': 333, '(': 333, ')': 333, '0': 556, '1': 556, '2': 556,
  '3': 556, '4': 556, '5': 556, '6': 556, '7': 556, '8': 556, '9': 556
}

// 全角字符（CJK 汉字、假名、谚文、全角标点）在等宽中文里占 1em。
const WIDE = /[\u1100-\u115F\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]/

function charEm(ch) {
  const a = ADV[ch]
  if (a !== undefined) return a / 1000
  if (WIDE.test(ch)) return 1
  return 0.56
}

/** 一段文字占多宽，单位 em。 */
function emWidth(text) {
  let em = 0
  for (const ch of String(text || '')) em += charEm(ch)
  return em
}

/** 一段文字在给定字号下占多宽（含字间距；单位与字号一致）。 */
function textWidth(text, size, letterSpacing) {
  const s = String(text || '')
  if (!s) return 0
  const ls = letterSpacing || 0
  return emWidth(s) * size + ls * Math.max(0, s.length - 1)
}

/**
 * 学习页卡片正面的大单词：超过这个宽度就改用 .long 那一档字号。
 * 6.25em 是理论上限（606/97），这里取 5.8 留 5% 余量 ——
 * depreciation 是 5.95em，97rpx 下 599rpx，只剩 7rpx，太贴边了。
 */
const LEARN_MAX_EM = 5.8

/** 口语页舞台上的大单词：可用宽更宽，阈值也更大。 */
const SPEAK_MAX_EM = 7.6

/** 这个单词在学习页卡片上要不要降字号。 */
function learnNeedsSmall(text) {
  return emWidth(text) > LEARN_MAX_EM
}

/** 这个单词在口语页舞台上要不要降字号。 */
function speakNeedsSmall(text) {
  return emWidth(text) > SPEAK_MAX_EM
}

/**
 * 错词本复习卡上的大单词。
 * 可用宽 638rpx（750 − 容器 24×2 − 卡片 32×2），超大字号下是 64×1.35 = 86.4rpx，
 * 理论上限 638/86.4 = 7.38em，取 6.9 留 6% 余量。
 * 第十八轮之前这个类根本不跟字号走，所以从来没溢出过；接入 --fs 之后
 * accommodation（7.668em）在超大档会到 663rpx，必须给它一条降档路径。
 */
const WRONG_MAX_EM = 6.9

/** 这个单词在错词本复习卡上要不要降字号。 */
function wrongNeedsSmall(text) {
  return emWidth(text) > WRONG_MAX_EM
}

module.exports = {
  ADV,
  charEm,
  emWidth,
  textWidth,
  learnNeedsSmall,
  speakNeedsSmall,
  wrongNeedsSmall,
  LEARN_MAX_EM,
  SPEAK_MAX_EM,
  WRONG_MAX_EM
}
