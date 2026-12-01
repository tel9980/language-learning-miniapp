// 第三十三轮 S33-1：把「学习数据」清回初始状态（当前档案）。
//
// 为什么要单开一个模块：清空要同时动四张表（进度/统计、句子进度、口语记录、徽章），
// 而它们各自维护内存缓存。分散写在页面里，漏掉任何一个就会「清了但还在」。
//
// 口径（和用户确认过的）：清的是「学过的东西」，不是「我的偏好」——
// 每日目标、字号、深色、语言、收藏素材、录音都保留。录音要清得显式传 withRecordings，
// 因为那是用户主动录下的内容，误删不可恢复。

const storage = require('./storage')
const sentenceProgress = require('./sentence-progress')
const speaking = require('./speaking')
const badges = require('./badges')
const logger = require('./logger')

// 返回真正清过的那几项，测试与页面都据此说明
function resetAll(opts) {
  const o = opts || {}
  const done = []

  try {
    storage.resetLearningData()      // 进度（含 8 个分片）+ 统计 + 每日
    done.push('progress')
  } catch (e) { logger.warn('[reset] 清进度失败', e && e.message) }

  try {
    sentenceProgress.replaceAll({})
    done.push('sentences')
  } catch (e) { logger.warn('[reset] 清句子进度失败', e && e.message) }

  try {
    speaking.importData({ records: {}, focus: {}, daily: {} })
    done.push('speak')
  } catch (e) { logger.warn('[reset] 清口语记录失败', e && e.message) }

  try {
    badges.reset()
    done.push('badges')
  } catch (e) { logger.warn('[reset] 清徽章失败', e && e.message) }

  if (o.withRecordings) {
    try {
      require('./recordings').clear()
      done.push('recordings')
    } catch (e) { logger.warn('[reset] 清录音失败', e && e.message) }
  }

  try { storage.flushAll() } catch (e) { /* 前面几步各自已落盘，这里只是兜底 */ }
  return done
}

module.exports = { resetAll }
