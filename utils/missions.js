// 情景对话「任务制」（Immergo Missions 的本地化）
//
// 原来的对话是「把台词念一遍」，没有目标。这里给每组对话配一个小任务：
// 例如咖啡店点餐 → 「成功说出你想点的东西」。练完一组后按已练台词数判定过关。
// 任务文案按场景名映射，未收录场景给一条通用任务；不依赖后端、不下载数据。

// 场景关键词 → { goal, success }：goal 中文小目标，success 过关口径（给人看的）
const SCENE_MISSIONS = [
  { match: /咖啡|点餐|餐厅|点菜|Ordering|restaurant|cafe/i,
    goal: '用一句话说清你想点什么',
    success: '说出完整的一句点餐或答谢' },
  { match: /问路|方向|方向|museum|station|问.*路/i,
    goal: '问到目的地并听懂回答',
    success: '完整问一句路并接住对方回答' },
  { match: /购物|退货|shopping|return/i,
    goal: '说明来意并说清诉求',
    success: '说出一句完整的购物/退货表达' },
  { match: /机场|值机|旅行|flight|airport|check.?in/i,
    goal: '办完手续并确认关键信息',
    success: '说清航班/行李等关键信息' },
  { match: /看医生|就医|doctor|medical/i,
    goal: '说清哪里不舒服',
    success: '完整说出一句话描述症状' },
  { match: /预约|电话|appointment|phone/i,
    goal: '约到时间并确认',
    success: '说出一句带时间的预约表达' },
  { match: /见面|介绍|约会|meet|introduce|date/i,
    goal: '开口打招呼并接住话题',
    success: '完整说出一句话介绍或回应' },
  { match: /工作|office|work|business/i,
    goal: '把工作事项说清楚',
    success: '完整说出一句话表达工作意见' },
  { match: /闲聊|chat|small talk/i,
    goal: '接住对方的话并往下聊',
    success: '完整说出一句话回应对方' }
]

function missionFor(scene) {
  const name = String(scene || '')
  for (let i = 0; i < SCENE_MISSIONS.length; i++) {
    if (SCENE_MISSIONS[i].match.test(name)) {
      return { scene: name, goal: SCENE_MISSIONS[i].goal, success: SCENE_MISSIONS[i].success }
    }
  }
  return { scene: name, goal: '把这段对话完整说下来', success: '每一句都完整开口' }
}

// 过关判定：这一组里「练过」的台词条数 >= 总条数的一半（向上取整），
// 且至少有一句达到「顺利」。
// 质量分用 sentence-progress 的 lastQ 口径：0 忘了 / 1 勉强 / 2 顺利（见 utils/fsrs.js）。
// 「顺利」= 2，所以 fluent 阈值是 2 不是 3 —— 以前写 3 是按单词表的 0/1/3/5
// 尺度想当然，台词表根本没有 3，导致「已达成」永远亮不起来。
function check(lines, progress, reviews) {
  const list = lines || []
  const p = progress || {}
  const r = reviews || {}
  const FLUENT_MIN = 2
  let spoken = 0
  let fluent = 0
  list.forEach(function (line) {
    if (!line || !line.id) return
    const rec = p[line.id]
    if (rec) spoken++
    const q = r[line.id]
    if (typeof q === 'number' && q >= FLUENT_MIN) fluent++
  })
  const need = Math.ceil(list.length / 2)
  return {
    spoken: spoken,
    need: need,
    fluent: fluent,
    passed: list.length > 0 && spoken >= need && fluent >= 1
  }
}

module.exports = { SCENE_MISSIONS, missionFor, check }
