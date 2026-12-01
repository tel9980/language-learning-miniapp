// 对练（AI 口语搭子）里不依赖页面状态的那部分：人设、历史裁剪、错误翻译、结果整形。
//
// 第三十九轮从 pages/speak/speak.js 抽出来。抽的标准是「输入输出都是纯数据」——
// 页面里剩下的只有 setData 与录音器，逻辑都能单独测。抽之前这几段藏在 1300 行的页面里，
// 只能靠「跑起来点一遍」才知道人设对不对、历史有没有截断。
const BUSY_TIMEOUT = 15000      // AI 一直不回话时的兜底时长（有些机型根本不回调）
const HISTORY_KEEP = 6          // 只留最近 6 轮：和 Worker 侧的截断对齐，别让请求包越滚越大

// 主动式 AI 人设（Immergo 的轻量化）：给当前场景配一个「说话的人」，
// 让对练从「翻译器」变成「跟一个具体的人聊天」。按场景关键词映射，本地完成，不花额度。
function personaFor(scene) {
  const name = String(scene || '')
  if (/咖啡|点餐|餐厅|点菜|cafe|restaurant/i.test(name)) return '咖啡店店员，热情，会推荐今日特饮'
  if (/问路|方向|station|问.*路/i.test(name)) return '路口热心的本地人，指路清楚但爱聊两句'
  if (/购物|退货|shopping/i.test(name)) return '商店店员，耐心，会问要不要帮忙'
  if (/机场|旅行|flight|check.?in/i.test(name)) return '机场值机柜台工作人员，效率很高'
  if (/看医生|就医|doctor/i.test(name)) return '医生，语气温和，会追问症状'
  if (/预约|电话|appointment/i.test(name)) return '前台接待，礼貌，会确认时间'
  if (/见面|介绍|meet/i.test(name)) return '刚认识的新朋友，友好，爱追问'
  return '友好的口语陪练，会顺着我的话往下聊'
}

// 一轮对练存进历史的样子。只留「我说的」和「对方回的」两句，
// note（讲评）不进历史 —— 它会随轮次变长，塞进历史只会把请求包撑大。
function entryOf(res) {
  const r = res || {}
  return { user: r.text || '', ai: r.translation || '' }
}

function appendHistory(history, entry) {
  const list = Array.isArray(history) ? history : []
  const next = list.concat([entry])
  return next.slice(-HISTORY_KEEP)
}

// 界面要显示的那一条结果
function resultOf(res) {
  const r = res || {}
  return { text: r.text || '', translation: r.translation || '', note: r.note || '' }
}

// 失败时的措辞：优先用 Worker/translate 给的人话，其次才退回错误码翻译。
// 这里不直接引 translate，是怕 utils 之间绕成环 —— 调用方把 explain 传进来。
function errText(res, explain) {
  const r = res || {}
  if (r.message) return r.message
  if (typeof explain === 'function') return explain(r.error)
  return 'AI 没接上，再试一次'
}

module.exports = {
  BUSY_TIMEOUT,
  HISTORY_KEEP,
  personaFor,
  entryOf,
  appendHistory,
  resultOf,
  errText
}
