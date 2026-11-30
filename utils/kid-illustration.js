// 儿童版「大插画」：把一个词 / 一条句子变成一个大 emoji + 一句中文提示。
//
// 为什么不用真图片（2026-11-30 第二十一轮决定）：
//   主包 1124KB / 2048KB，几百张 WebP 即使走 CDN 也要先建素材生成与发布链路；
//   而本项目本来就用 emoji 当视觉语言（tabBar 之外全是 emoji），儿童模式尤其自然。
//   这里做的是**零体积、离线可用、不联网、不上传**的插画位：按分类/关键词映射一个大 emoji，
//   没有命中的词给一个通用的「📖 新词」兜底。成人模式完全不渲染，行为一字不改。
//
// 纯逻辑模块：不依赖 wx，不依赖 storage —— 只在页面 setData 前算好 art 对象塞进去。

// 分类 → 插画。覆盖儿童模式可见的全部 17 个分类（KID_HIDE 之外的）。
const CATEGORY_ART = {
  '日常':   { emoji: '🏠', hint: '生活里的小事' },
  '情绪':   { emoji: '😊', hint: '心里的感觉' },
  '旅行':   { emoji: '✈️', hint: '出门去看看' },
  '健康':   { emoji: '🩺', hint: '照顾好自己' },
  '饮食':   { emoji: '🍎', hint: '好吃好喝' },
  '社交':   { emoji: '🤝', hint: '和朋友相处' },
  '形容词': { emoji: '🌈', hint: '形容它的样子' },
  '家庭':   { emoji: '👨‍👩‍👧', hint: '我的家人' },
  '学校':   { emoji: '🎒', hint: '在学校里' },
  '动词':   { emoji: '🏃', hint: '做一个动作' },
  '交通':   { emoji: '🚌', hint: '怎么去那里' },
  '天气':   { emoji: '☀️', hint: '今天什么天' },
  '购物':   { emoji: '🛍️', hint: '买东西' },
  '动物':   { emoji: '🐶', hint: '小动物' },
  '食物':   { emoji: '🍜', hint: '好吃的东西' },
  '颜色':   { emoji: '🎨', hint: '五颜六色' },
  '数字':   { emoji: '🔢', hint: '数一数' },
  '身体':   { emoji: '🖐️', hint: '我的身体' },
  '衣服':   { emoji: '👕', hint: '穿什么' },
  '运动':   { emoji: '⚽', hint: '动起来' },
  '音乐':   { emoji: '🎵', hint: '听一听' },
  '自然':   { emoji: '🌳', hint: '大自然' }
}

// 高频小词的「专属插画」：分类兜底太笼统时，这些词一眼就该联想到具体画面。
// 只列儿童词库里最常见的，不做穷举 —— 没命中的走分类，再兜底 📖。
const WORD_ART = {
  'apple': '🍎', 'banana': '🍌', 'orange': '🍊', 'milk': '🥛', 'water': '💧',
  'bread': '🍞', 'rice': '🍚', 'egg': '🥚', 'cake': '🍰', 'fish': '🐟',
  'cat': '🐱', 'dog': '🐶', 'bird': '🐦', 'horse': '🐴', 'tiger': '🐯',
  'sun': '☀️', 'rain': '🌧️', 'snow': '❄️', 'wind': '💨', 'cloud': '☁️',
  'mom': '👩', 'mother': '👩', 'dad': '👨', 'father': '👨', 'family': '👨‍👩‍👧',
  'teacher': '👩‍🏫', 'student': '🧑‍🎓', 'school': '🏫', 'book': '📚', 'pen': '🖊️',
  'bus': '🚌', 'car': '🚗', 'train': '🚆', 'bike': '🚲', 'plane': '✈️',
  'run': '🏃', 'jump': '🦘', 'swim': '🏊', 'sleep': '😴', 'eat': '🍽️', 'drink': '🥤',
  'red': '🔴', 'blue': '🔵', 'green': '🟢', 'yellow': '🟡', 'happy': '😄', 'sad': '😢',
  'home': '🏠', 'friend': '🧑‍🤝‍🧑', 'hello': '👋', 'thanks': '🙏', 'love': '❤️',
  'apple tree': '🌳', 'rainbow': '🌈', 'birthday': '🎂', 'gift': '🎁'
}

const FALLBACK = { emoji: '📖', hint: '看看这是什么' }

function keyOf(word) {
  return String(word || '').trim().toLowerCase()
}

// 返回 {emoji, hint, from} —— from 只给测试与排查用：'word' | 'category' | 'fallback'
function forWord(word, category, isKid) {
  if (!isKid) return null // 成人模式一个字都不渲染
  const w = keyOf(word)
  const byWord = WORD_ART[w]
  if (byWord) return { emoji: byWord, hint: '看图想一想', from: 'word' }
  const byCat = CATEGORY_ART[category]
  if (byCat) return { emoji: byCat.emoji, hint: byCat.hint, from: 'category' }
  return { emoji: FALLBACK.emoji, hint: FALLBACK.hint, from: 'fallback' }
}

// 句子：按句子里的关键词找第一张图；找不到就给「说话」图标。
// 只取第一个命中的词，避免一句话堆五个 emoji 反而看不清重点。
function forSentence(text, isKid) {
  if (!isKid) return null
  const s = keyOf(text)
  if (!s) return { emoji: '💬', hint: '试着说一说', from: 'fallback' }
  const keys = Object.keys(WORD_ART)
  // 长词优先，避免 'car' 抢在 'card' 前面之类
  keys.sort(function (a, b) { return b.length - a.length })
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    if (s.indexOf(k) >= 0) return { emoji: WORD_ART[k], hint: '这句话在说什么？', from: 'word' }
  }
  return { emoji: '💬', hint: '试着说一说', from: 'fallback' }
}

// 页面统一入口：传当前条目 + isKid，自动按有无 category 分流
function artOf(item, isKid) {
  if (!isKid || !item) return null
  if (item.category) return forWord(item.word, item.category, true)
  return forSentence(item.word || item.text, true)
}

module.exports = {
  CATEGORY_ART: CATEGORY_ART,
  WORD_ART: WORD_ART,
  FALLBACK: FALLBACK,
  forWord: forWord,
  forSentence: forSentence,
  artOf: artOf
}
