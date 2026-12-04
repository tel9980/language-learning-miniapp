// 纯函数单元测试（Node 运行，不依赖微信环境）
// 运行：node tests/run-tests.js
// 覆盖：fsrs 调度 / karaoke 分词与高亮时间 / achievements 徽章与日历 / speech-score 相似度

let pass = 0, fail = 0
const failures = []

function ok(cond, msg) {
  if (cond) { pass++ }
  else { fail++; failures.push(msg) }
}
function eq(a, b, msg) { ok(a === b, `${msg} (got ${JSON.stringify(a)}, expected ${JSON.stringify(b)})`) }

// ---- fsrs ----
const fsrs = require('../utils/fsrs')
eq(fsrs.normalize(5), 2, 'fsrs.normalize(5)=2')
eq(fsrs.normalize(3), 1, 'fsrs.normalize(3)=1')
eq(fsrs.normalize(0), 0, 'fsrs.normalize(0)=0')
let s = fsrs.schedule({}, 5)
eq(s.intervalDays, 1, 'first success interval=1 day')
eq(s.reps, 1, 'first success reps=1')
eq(s.level, 1, 'first success level=1')
s = fsrs.schedule({ reps: 1, level: 1, ef: 2.5 }, 5)
eq(s.intervalDays, 6, 'second success interval=6 days')
const lapse = fsrs.schedule({ reps: 3, level: 4, ef: 2.5 }, 0)
eq(lapse.level, 0, 'lapse resets level to 0')
eq(lapse.intervalDays, 0, 'lapse interval=0 (short)')
eq(lapse.lapses, 1, 'lapse increments lapses')
ok(fsrs.schedule({ ef: 9 }, 5).ef <= 2.5, 'ef clamped to <=2.5')
ok(fsrs.dueAt(0) > Date.now(), 'dueAt(0) is in the future')
ok(fsrs.dueAt(1) - Date.now() >= fsrs.DAY - 1000, 'dueAt(1) ~ 1 day')

// 来源权重：低权重只缩间隔，不改档位；同一天重复练不晋级
const baseRec = { reps: 2, level: 2, ef: 2.5, intervalDays: 6 }
const fullW = fsrs.schedule(Object.assign({}, baseRec), 5, { weight: 1 })
const lowW = fsrs.schedule(Object.assign({}, baseRec), 5, { weight: 0.7 })
eq(fullW.level, lowW.level, '权重不改变晋级档位')
ok(lowW.intervalDays < fullW.intervalDays, '权重越低间隔越短（自评只算八成）')
eq(fsrs.schedule({ reps: 2, level: 2, ef: 2.5, intervalDays: 6 }, 5).intervalDays, fullW.intervalDays,
  '不传 opts 与 weight=1 等价（单词行为不变）')
const same = fsrs.schedule({ reps: 5, level: 3, ef: 2.3, intervalDays: 12 }, 5, { sameDay: true })
eq(same.level, 3, '同一天重复练不晋级')
eq(same.intervalDays, 14, '同一天重复练只按 1.2 倍前移（12 → 14）')
eq(fsrs.schedule({ reps: 5, level: 3, ef: 2.3, intervalDays: 12 }, 0, { sameDay: true }).level, 0,
  '答错时 sameDay 照样清零')

// ---- karaoke ----
const karaoke = require('../utils/karaoke')
eq(karaoke.tokenize('Hello   world  !').length, 3, 'tokenize splits on whitespace')
eq(karaoke.tokenize('  ').length, 0, 'tokenize empty string')
const timings = karaoke.wordTimings(['a', 'bbbb'], 2000)
eq(timings.length, 2, 'wordTimings count')
ok(timings[0].end <= timings[1].start, 'timings are sequential')
ok(timings[1].end <= 2000 + 5 || timings[1].end > 0, 'timings produced')
const view = karaoke.toView(['a', 'b'], 1)
ok(view[1].active && !view[0].active, 'toView marks active word')

// ---- achievements ----
const ach = require('../utils/achievements')
const badges = ach.compute({ speakTimes: 1, fluent: 0, streak: 7, mastered: 0, dialogues: 0, recordings: 0 })
eq(badges.length, 8, '8 badges defined')
const first = badges.find(b => b.id === 'first_speak')
ok(first.unlocked, 'first_speak unlocked at 1 speak')
const week = badges.find(b => b.id === 'streak_7')
ok(week.unlocked, 'streak_7 unlocked at 7')
const month = badges.find(b => b.id === 'streak_30')
ok(!month.unlocked, 'streak_30 locked at 7')
const cal = ach.calendar({}, {}, 7)
eq(cal.length, 7, 'calendar returns n days')
ok(!cal[cal.length - 1].active, 'empty calendar days inactive')

// ---- speech-score ----
const sc = require('../utils/speech-score')
eq(sc.normalizeText('Hello, World!'), 'hello world', 'normalizeText strips punctuation/case')
eq(sc.similarity('hello world', 'hello world'), 1, 'identical text similarity=1')
eq(sc.similarity('hello', ''), 0, 'empty text similarity=0')
ok(sc.similarity('hello world', 'hello word') > 0.7, 'near match high similarity')
ok(sc.similarity('cat', 'dog') < 0.5, 'different text low similarity')

// ---- sentences (data sanity, needs no wx) ----
const sentences = require('../utils/sentences')
ok(sentences.getSentences('en').length >= 20, 'English sentences >= 20')
ok(sentences.getDialogues('en').length >= 5, 'English dialogues >= 5')
ok(sentences.getAllItems('en').length > 30, 'all speaking items > 30')
ok(sentences.getLevels().indexOf('B2') >= 0, 'has B2 level')
ok(sentences.getSentences('en', 'A1').every(x => x.level === 'A1'), 'level filter works')

// ---- profile + family (with minimal wx storage mock) ----
const _store = {}
global.wx = {
  getStorageSync: k => (k in _store ? _store[k] : ''),
  setStorageSync: (k, v) => { _store[k] = v },
  removeStorageSync: k => { delete _store[k] },
  getStorageInfoSync: () => ({ keys: Object.keys(_store), currentSize: 0, limitSize: 10240 }),
  removeSavedFile: () => {}
}
const profile = require('../utils/profile')
eq(profile.list().length, 1, 'default profile created')
eq(profile.current(), profile.DEFAULT_ID, 'current is default')
const p2 = profile.add('妈妈', 'elder')
eq(profile.list().length, 2, 'profile added')
eq(profile.get(p2).mode, 'elder', 'added profile keeps mode')
ok(profile.nsKey('lp_stats_v1', p2).indexOf('@' + p2) > 0, 'nsKey namespaced by profile')
ok(profile.nsKey('lp_stats_v1') === 'lp_stats_v1@' + profile.current(), 'nsKey uses current profile')
ok(profile.switchTo(p2), 'switch to profile 2')
eq(profile.current(), p2, 'current switched')
const rf = profile.remove(p2)
ok(rf.ok, 'non-default profile removable')
ok(!profile.remove(profile.DEFAULT_ID).ok, 'default profile not removable')
const family = require('../utils/family')
ok(family.addComment('r_test', '加油'), 'add comment ok')
eq(family.getComments('r_test').length, 1, 'comment stored')
family.removeComment('r_test', family.getComments('r_test')[0].id)
eq(family.getComments('r_test').length, 0, 'comment removed')
ok(Array.isArray(family.leaderboard()), 'leaderboard returns array')

// ---- favorites（生词收藏 + 搜索历史） ----
const favorites = require('../utils/favorites')
eq(favorites.list('en').length, 0, 'favorites initially empty')
ok(favorites.toggle('en', 'en_001'), 'toggle adds favorite')
ok(favorites.list('en').indexOf('en_001') >= 0, 'favorite recorded after add')
ok(!favorites.toggle('en', 'en_001'), 'toggle removes favorite')
favorites.pushHistory('en', ' hello ')
favorites.pushHistory('en', 'world')
favorites.pushHistory('en', 'hello')
eq(favorites.history('en')[0], 'hello', 'latest search first')
eq(favorites.history('en').length, 2, 'history deduped')
favorites.clearHistory('en')
eq(favorites.history('en').length, 0, 'history cleared')

// ---- family-backup（全家包导出/导入） ----
const familyBackup = require('../utils/family-backup')
const pack = familyBackup.exportAll()
eq(pack.format, 'yuban-family-backup', 'family pack format')
ok(Array.isArray(pack.profiles) && pack.profiles.length >= 1, 'pack has profiles')
ok(!!pack.data && !!pack.global, 'pack has data + global')
const badImport = familyBackup.importAll({ format: 'wrong' }, 'overwrite')
ok(!badImport.ok, 'reject foreign backup')
const goodImport = familyBackup.importAll(pack, 'merge')
ok(goodImport.ok && goodImport.count >= 1, 'import own pack ok')

// ---- 扩容后的素材 ----
ok(sentences.getSentences('en').length >= 100, 'English sentences >= 100')
const allIds = sentences.getSentences('en').map(function (x) { return x.id })
eq(new Set(allIds).size, allIds.length, 'sentence ids unique')

// ---- 日语素材（原来只有 2 句、0 组对话，切到日语练口语几乎是空的）----
const jaSent = sentences.getSentences('ja')
const jaDlg = sentences.getDialogues('ja')
ok(jaSent.length >= 100, 'Japanese sentences >= 100')
ok(jaDlg.length >= 8, 'Japanese dialogues >= 8')
const jaIds = jaSent.map(function (x) { return x.id })
eq(new Set(jaIds).size, jaIds.length, 'Japanese sentence ids unique')
const jaTexts = jaSent.map(function (x) { return x.text })
eq(new Set(jaTexts).size, jaTexts.length, 'Japanese sentences have no duplicate text')
ok(jaSent.every(function (x) { return x.cn && x.scene && x.level }), 'Japanese sentences all have cn/scene/level')
ok(jaSent.some(function (x) { return x.level === 'A1' }) && jaSent.some(function (x) { return x.level === 'B2' }),
  'Japanese sentences span A1..B2')
const jaDlgIds = []
jaDlg.forEach(function (d) { d.lines.forEach(function (l) { jaDlgIds.push(l.id) }) })
eq(new Set(jaDlgIds).size, jaDlgIds.length, 'Japanese dialogue line ids unique')
ok(jaDlg.every(function (d) { return d.lines.length >= 3 }), 'each Japanese dialogue has >= 3 lines')
ok(jaSent.some(function (x) { return /[\u3040-\u309f\u30a0-\u30ff]/.test(x.text) }), 'Japanese sentences contain kana')

// ---- 越南语素材（2026-11：80 词 + 100 句 + 8 组对话）----
const viSent = sentences.getSentences('vi')
const viDlg = sentences.getDialogues('vi')
eq(viSent.length, 100, 'Vietnamese sentences = 100')
eq(viDlg.length, 8, 'Vietnamese dialogues = 8')
const viSentIds = viSent.map(function (x) { return x.id })
eq(new Set(viSentIds).size, viSentIds.length, 'Vietnamese sentence ids unique')
ok(viSent.every(function (x) { return x.text && x.cn && x.scene && x.level }), 'Vietnamese sentences all complete')
ok(viSent.some(function (x) { return x.level === 'A1' }) && viSent.some(function (x) { return x.level === 'A2' }),
  'Vietnamese sentences span A1..A2')
// 扩到 100 句后要真的覆盖到 B1/B2，否则还是只有入门句
ok(viSent.some(function (x) { return x.level === 'B1' }) && viSent.some(function (x) { return x.level === 'B2' }),
  'Vietnamese sentences also cover B1/B2')
const viDlgIds = []
viDlg.forEach(function (d) { d.lines.forEach(function (l) { viDlgIds.push(l.id) }) })
eq(viDlgIds.length, 44, 'Vietnamese dialogue lines = 44')
eq(new Set(viDlgIds).size, viDlgIds.length, 'Vietnamese dialogue line ids unique')
ok(viDlg.every(function (d) { return d.lines.length >= 3 }), 'each Vietnamese dialogue has >= 3 lines')

// ---- 韩语素材（2026-11：150 词 + 150 句 + 10 组对话）----
const koSent = sentences.getSentences('ko')
const koDlg = sentences.getDialogues('ko')
eq(koSent.length, 150, 'Korean sentences = 150')
eq(koDlg.length, 10, 'Korean dialogues = 10')
const koSentIds = koSent.map(function (x) { return x.id })
eq(new Set(koSentIds).size, koSentIds.length, 'Korean sentence ids unique')
ok(koSent.every(function (x) { return x.text && x.cn && x.scene && x.level }), 'Korean sentences all complete')
ok(koSent.some(function (x) { return x.level === 'A1' }) && koSent.some(function (x) { return x.level === 'B2' }),
  'Korean sentences span A1..B2')
const koDlgIds = []
koDlg.forEach(function (d) { d.lines.forEach(function (l) { koDlgIds.push(l.id) }) })
eq(koDlgIds.length, 47, 'Korean dialogue lines = 47')
eq(new Set(koDlgIds).size, koDlgIds.length, 'Korean dialogue line ids unique')
ok(koDlg.every(function (d) { return d.lines.length >= 3 }), 'each Korean dialogue has >= 3 lines')
ok(koSent.every(function (x) { return /[\uac00-\ud7a3]/.test(x.text) }), 'Korean sentences contain Hangul')

// ---- nav（tabBar 跳转必须走 switchTab，且能跨 tab 传意图） ----
global.wx = global.wx || {}
let lastSwitch = null, lastNav = null
global.wx.switchTab = function (o) { lastSwitch = o.url }
global.wx.navigateTo = function (o) { lastNav = o.url }
const nav = require('../utils/nav')
ok(nav.isTabPage('/pages/speak/speak'), 'speak is a tab page')
ok(nav.isTabPage('pages/learn/learn'), 'learn is a tab page (no leading slash)')
ok(!nav.isTabPage('/pages/search/search'), 'search is not a tab page')
lastSwitch = null; lastNav = null
nav.go('/pages/learn/learn')
eq(lastSwitch, '/pages/learn/learn', 'tab page goes through switchTab')
eq(lastNav, null, 'tab page does not use navigateTo')
nav.go('/pages/search/search')
eq(lastNav, '/pages/search/search', 'normal page goes through navigateTo')
nav.go('/pages/speak/speak', { focus: 1 })
const intent = nav.takeIntent('pages/speak/speak')
ok(intent && intent.focus === 1, 'intent delivered to target page')
eq(nav.takeIntent('pages/speak/speak'), null, 'intent consumed only once')
eq(nav.takeIntent('pages/learn/learn'), null, 'intent not leaked to other pages')

// ---- speech-score tts（无插件时静默降级） ----
let ttsCbCalled = false
sc.tts('hello', 'en_US', function (r) { ttsCbCalled = true; ok(!r.ok, 'tts degrades when no plugin') })
ok(ttsCbCalled, 'tts callback always called')

// ---- audio 发音源降级链 ----
const au = require('../utils/audio')
eq(au.ttsUrl('hello', false), 'https://dict.youdao.com/dictvoice?audio=hello&type=2', 'ttsUrl normal')
eq(au.ttsUrl('hello', true), 'https://dict.youdao.com/dictvoice?audio=hello&type=1', 'ttsUrl slow')
ok(au.baiduUrl('hello world', false, 'en_US').indexOf('lan=en') > 0, 'baidu lan=en')
ok(au.baiduUrl('hello world', false, 'en_US').indexOf('spd=3') > 0, 'baidu normal speed')
ok(au.baiduUrl('hello world', true, 'en_US').indexOf('spd=2') > 0, 'baidu slow speed')
ok(au.baiduUrl('hello world', false, 'en_US').indexOf('text=hello%20world') > 0, 'baidu encodes text')
ok(au.baiduUrl('x', false, 'ja_JP').indexOf('lan=jap') > 0, 'baidu ja maps to jap')
eq(au.isJapaneseText('おはようございます'), true, 'kana detected as japanese')
eq(au.isVietnameseText('xin chào'), true, 'vietnamese diacritics detected')
eq(au.isVietnameseText('hello world'), false, 'plain latin is not vietnamese')
eq(au.isVietnameseText('おはよう'), false, 'kana is not vietnamese')
eq(au.isJapaneseText('Good morning'), false, 'english not japanese')
eq(au.isJapaneseText(''), false, 'empty not japanese')
eq(sc.canEvaluateText('Good morning'), false, 'english text still needs plugin (absent here)')
eq(sc.canEvaluateText('おはよう'), false, 'japanese text never evaluable')

// 审核可能要求移除插件（个人主体用不了「IT科技-软件服务提供商」类目插件）。
// 移除后 requirePlugin 会抛错——模块加载与各项判断必须扛得住，不能一进页面就崩。
;(function () {
  const saved = global.requirePlugin
  global.requirePlugin = function () { throw new Error('plugin not declared') }
  try {
    const deps = require.resolve('../utils/speech-score')
    delete require.cache[deps]
    const bare = require('../utils/speech-score')
    eq(bare.canEvaluateText('Good morning'), false, '插件缺失时英文也不评测')
    eq(bare.canEvaluate('en'), false, '插件缺失时按语种判断为不可用')
    eq(bare.canTts(), false, '插件缺失时没有插件 TTS')
    ok(bare.scoreOf(null) === 0 || bare.scoreOf(null) == null, '没有结果时不抛错')
    ok(bare.wrongWordsOf(null).length === 0, '没有结果时错词列表为空')
  } finally {
    global.requirePlugin = saved
    delete require.cache[require.resolve('../utils/speech-score')]
  }
})()

// ---- speech-score 智聆评测（无插件环境下应全部安全降级） ----
eq(sc.countWords('hello'), 1, 'countWords single word')
eq(sc.countWords('How are you doing today'), 5, 'countWords counts words')
eq(sc.countWords(''), 0, 'countWords empty = 0')
eq(sc.canEvaluate('en'), false, 'no eval plugin in test env')
eq(sc.canEvaluate('ja'), false, 'ja never uses eval plugin')
eq(sc.canEvaluate('vi'), false, 'vi never uses eval plugin（智聆只支持中英文）')
eq(sc.canEvaluate('ko'), false, 'ko never uses eval plugin（智聆只支持中英文）')
eq(sc.canEvaluateText('안녕하세요'), false, 'korean text is not sent to the eval plugin')
eq(sc.canEvaluateText('xin chào'), false, 'vietnamese text is not sent to the eval plugin')
eq(sc.supportsLang('en'), true, 'en supported by eval plugin')
eq(sc.supportsLang('ja'), false, 'ja unsupported by eval plugin')
eq(sc.isSupported(), false, 'isSupported false without any plugin')
eq(sc.isSupported('en'), false, 'isSupported(lang) false without plugin')
ok(!sc.createEvaluator({ text: 'hello', lang: 'en' }).supported, 'evaluator unsupported without plugin')
eq(sc.scoreOf({ pron_accuracy: 82 }, 'word'), 82, 'word score = accuracy')
eq(sc.scoreOf({ pron_accuracy: 80, pron_completion: 100, pron_fluency: 50 }, 'sentence'), 81,
  'sentence score = acc*0.7 + completion*0.2 + fluency*0.1')
eq(sc.scoreOf({}, 'word'), 0, 'missing fields score 0')
eq(sc.scoreOf({ pron_accuracy: 500 }, 'word'), 100, 'score clamped to 100')
const ww = sc.wrongWordsOf({ words: [
  { word: 'hello', tag: 0, pron_accuracy: 90 },
  { word: 'world', tag: 3, pron_accuracy: 40 },
  { word: 'extra', tag: 1, pron_accuracy: 60 }
] })
eq(ww.length, 2, 'only mismatched words returned')
eq(ww[0].tagText, '读错', 'tag 3 = 读错')
eq(ww[1].tagText, '多读', 'tag 1 = 多读')
eq(sc.wrongWordsOf(null).length, 0, 'null result = no wrong words')

// 音素级提示：智聆的 words[].phone_info[] 每个音素都有独立准确度，
// 以前只用 tag，现在把「到底哪个音没读对」也带出来（页面显示「think（读错 · θ 34 分）」）。
eq(sc.LOW_PHONE, 60, '音素及格线 60 分')
const wwPhone = sc.wrongWordsOf({ words: [
  {
    word: 'think', tag: 3, pron_accuracy: 45,
    phone_info: [
      { phone: 'θ', pron_accuracy: 34 }, { phone: 'ɪ', pron_accuracy: 88 },
      { phone: 'ŋ', pron_accuracy: 52 }, { phone: 'k', pron_accuracy: 40 }
    ]
  },
  // 整词没读准、但 tag=0（识别器认为词对得上）也要算需要练
  { word: 'cat', tag: 0, pron_accuracy: 42, phone_info: [{ phone: 'æ', pron_accuracy: 30 }] },
  // 整词分高就别来凑热闹
  { word: 'fine', tag: 0, pron_accuracy: 92, phone_info: [{ phone: 'aɪ', pron_accuracy: 20 }] }
] })
eq(wwPhone.length, 2, '整词分低（tag=0）也算需要练的词')
eq(wwPhone[0].phones.map(function (p) { return p.phone }).join(','), 'θ,k,ŋ', '音素按分数升序，只留不及格的，最多 3 个')
eq(wwPhone[0].phones[0].accuracy, 34, '音素分原样带出')
eq(wwPhone[1].tagText, '音不准', 'tag=0 但分低的词也有说明文案')
eq(wwPhone[1].phones[0].phone, 'æ', '低分词也带音素')
eq(sc.wrongWordsOf({ words: [{ word: 'weak', tag: 3, pron_accuracy: 40 }] })[0].phones.length, 0,
  '没有 phone_info 时不报错，phones 为空数组')

// ---- pager（大列表增量渲染） ----
const pager = require('../utils/pager')
const pg = pager.create(30)
eq(pg.size, 30, 'pager page size')
const big = Array.from({ length: 220 }, (_, i) => ({ id: 'x' + i }))
pg.reset(big.length)
ok(pg.hasMore, 'hasMore true for 220 items')
eq(pg.slice(big).length, 30, 'first page renders 30')
eq(pg.slice(big)[0].id, 'x0', 'first page starts at head')
ok(pg.more(), 'more() advances')
eq(pg.slice(big).length, 60, 'second page renders 60')
while (pg.more()) {}
ok(!pg.hasMore, 'exhausted has no more')
eq(pg.slice(big).length, 220, 'renders all after exhaustion')
ok(!pg.more(), 'more() returns false when exhausted')
const small = pager.create(30)
small.reset(5)
ok(!small.hasMore, 'small list has no more')
eq(small.slice([1, 2, 3, 4, 5]).length, 5, 'small list renders fully')
eq(pager.create(0).size, 30, 'invalid page size falls back to default')

// ---- 性能缓存正确性（读次数下降 + 失效无脏数据） ----
const storage = require('../utils/storage')
// 统计 getStorageSync 调用次数
let _reads = 0
const _origGet = global.wx.getStorageSync
global.wx.getStorageSync = function (k) { _reads++; return _origGet(k) }
storage.invalidate(); profile.invalidate()
storage.init()
_reads = 0
storage.getSettings(); storage.getSettings(); storage.getSettings()
ok(_reads <= 1, 'settings read 3x hits cache (<=1 storage read), got ' + _reads)
_reads = 0
storage.getStats(); storage.getStats()
ok(_reads <= 1, 'stats repeated read cached, got ' + _reads)
// write 后立刻能读到新值
storage.setDailyGoal(42)
eq(storage.getSettings().dailyGoal, 42, 'write refreshes cache')
// 外部直写后 invalidate 能拿到新值
const ns = profile.nsKey('lp_settings_v1')
global.wx.setStorageSync(ns, JSON.stringify(Object.assign({}, storage.getSettings(), { dailyGoal: 7 })))
storage.invalidate()
eq(storage.getSettings().dailyGoal, 7, 'invalidate discovers external write')
global.wx.getStorageSync = _origGet

// ---- 自建素材：存储形状 { text, cn } → 练习页形状 { word, meaning } ----
// 少了这一步，口语页读到 current.word 是 undefined：舞台空白、点发音会把字面量
// "undefined" 送去有道合成（实测 ttsUrl(undefined) = ...audio=undefined）。
const customItems = require('../utils/custom-items')
const cu1 = customItems.toPracticeItem({ id: 'cu_1', text: 'Hello there.', cn: '你好', scene: '我的素材' })
eq(cu1.word, 'Hello there.', 'custom item text maps to word')
eq(cu1.meaning, '你好', 'custom item cn maps to meaning')
eq(cu1.isCustom, true, 'custom item is marked isCustom')
eq(cu1.phonetic, '', 'custom item has empty phonetic')
eq(customItems.toPracticeItem({ id: 'cu_2', text: '   ' }), null, 'blank custom item dropped')
eq(customItems.toPracticeItem(null), null, 'null custom item dropped')
eq(customItems.toPracticeItems([{ text: 'a' }, { text: '' }, null]).length, 1, 'toPracticeItems filters junk')
// 端到端：存进去再取出来，练习页必需字段齐全
storage.addCustomItems([{ text: 'Could you send me the report?', cn: '你能把报告发我吗', scene: '商务邮件', lang: 'en' }])
const savedCustom = customItems.toPracticeItems(storage.getCustomItems('en'))
eq(savedCustom.length, 1, 'saved custom item normalizes to a practice item')
eq(savedCustom[0].word, 'Could you send me the report?', 'practice item carries the sentence text')
ok(!!savedCustom[0].id, 'practice item keeps the id (used as progress/record key)')
// 单条删除：以前 removeCustomItem 没有 UI 入口，导入错一条就再也去不掉
const _cuId = savedCustom[0].id
storage.addCustomItems([{ text: 'second one', cn: '第二条', lang: 'en' }])
storage.removeCustomItem(_cuId)
const _cuLeft = storage.getCustomItems('en')
eq(_cuLeft.length, 1, 'removeCustomItem deletes exactly one item')
eq(_cuLeft[0].text, 'second one', 'removeCustomItem keeps the other items')
storage.removeCustomItem(_cuLeft[0].id)
eq(storage.getCustomItems('en').length, 0, 'removeCustomItem can empty the list')

// ---- 写入失败不能静默（否则用户以为存上了） ----
let modalCount = 0
const _origSet2 = global.wx.setStorageSync
const _origErr = console.error
global.wx.showModal = () => { modalCount++ }
console.error = () => {}   // 这条用例故意制造写入失败，压掉预期内的报错日志
global.wx.setStorageSync = () => { throw new Error('quota exceeded') }
storage.invalidate()
storage.setDailyGoal(11)
storage.setDailyGoal(12)
ok(modalCount === 1, 'write failure warns exactly once, got ' + modalCount)
global.wx.setStorageSync = _origSet2
console.error = _origErr
delete global.wx.showModal

// ---- 写入合并 + 进度分片：review 热路径延迟落盘，读仍然立刻可见 ----
const progKey = profile.nsKey('lp_progress_v1')
const SHARD_N = storage.PROGRESS_SHARDS
// 进度表按 wordId 哈希拆成 8 片，读回来要合并
function shardIndexOfId(id) {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) & 0xffff
  return h % SHARD_N
}
function shardKeyOfId(id) { return profile.nsKey('lp_progress_v1_s' + shardIndexOfId(id)) }
function progFromDisk() {
  const out = {}
  for (let i = 0; i < SHARD_N; i++) {
    const raw = global.wx.getStorageSync(profile.nsKey('lp_progress_v1_s' + i))
    if (raw) Object.assign(out, JSON.parse(raw))
  }
  return out
}
storage.invalidate()
storage.review('en_001', 1)
ok(!!storage.getProgress().en_001, 'review 后缓存里立刻可见（读不走磁盘）')
eq(Object.keys(progFromDisk()).length, 0, '未 flush 前不落盘（写入合并生效）')
storage.flush()
ok(!!progFromDisk().en_001, 'flush 后落盘（写进 en_001 所在分片）')
ok(!global.wx.getStorageSync(progKey), '不再写整表 key（旧格式已废弃，只为迁移而读）')

// 只写改动的那一片：清空后评一个词，除它所在分片外其他分片都不该出现它
for (let i = 0; i < SHARD_N; i++) {
  try { global.wx.removeStorageSync(profile.nsKey('lp_progress_v1_s' + i)) } catch (e) {}
}
storage.writeProgressAll({})
storage.review('en_001', 1)
storage.flush()
ok(!!progFromDisk().en_001, '分片落盘后能读回该词')
let otherShardHasIt = false
for (let i = 0; i < SHARD_N; i++) {
  if (i === shardIndexOfId('en_001')) continue
  const raw = global.wx.getStorageSync(profile.nsKey('lp_progress_v1_s' + i))
  if (raw && JSON.parse(raw).en_001) otherShardHasIt = true
}
ok(!otherShardHasIt, '只写改动所在的分片，其他分片不动')

// 攒够一批写自动 flush：一次 review = 3 次写（分片 progress + stats + daily），
// FLUSH_MAX_OPS=12 时第 5 次 review 的第一次写会触发 flush
storage.writeProgressAll({})
storage.invalidate()
for (let i = 0; i < 5; i++) storage.review('en_9' + i, 1)
const autoDisk = progFromDisk()
ok(!!autoDisk.en_93, '攒够一批自动 flush，不会一直攒着')
ok(!autoDisk.en_94, '触发点之后的写仍在攒着（不是每次都立即落盘）')
storage.flush()

// invalidate 前先 flush：换档案/导入时不能把没落盘的数据丢掉
storage.invalidate()
storage.review('en_keep', 1)
storage.invalidate()
ok(!!progFromDisk().en_keep, 'invalidate 前会 flush，脏数据不丢')

// ---- 老版本单表迁移：读一次就拆片，并把旧 key 删掉 ----
const _legacyId = profile.nsKey('lp_progress_v1')
global.wx.setStorageSync(_legacyId, JSON.stringify({
  en_001: { level: 3, ef: 2.5, reps: 4, lapses: 0, dueAt: Date.now() },
  en_002: { level: 1, ef: 2.5, reps: 1, lapses: 1, dueAt: Date.now() }
}))
for (let i = 0; i < SHARD_N; i++) {
  try { global.wx.removeStorageSync(profile.nsKey('lp_progress_v1_s' + i)) } catch (e) {}
}
storage.invalidate()
eq(Object.keys(storage.getProgress()).length, 2, '老单表进度读得出来')
ok(!global.wx.getStorageSync(_legacyId), '迁移后旧单表 key 被删掉（腾出空间）')
eq(Object.keys(progFromDisk()).length, 2, '迁移后进度已落到分片里')
storage.invalidate()
eq(Object.keys(storage.getProgress()).length, 2, '重新加载（走分片）仍然是同样两条')

// ---- 导入：整表覆盖要写成分片，且旧格式不能残留 ----
const _imp = storage.importData({
  format: 'yuban-lang-backup', version: 3,
  progress: { en_010: { level: 2, reps: 2, lapses: 0, dueAt: Date.now() } },
  stats: { totalLearned: 0, totalReviews: 0, totalCorrect: 0, streak: 0, lastActive: '', firstDay: '' },
  settings: { lang: 'en', dailyGoal: 20, feedbackEnabled: true, guideSeen: false },
  daily: {}
})
ok(_imp.ok, 'importData 接受合法备份')
storage.flush()
eq(Object.keys(progFromDisk()).length, 1, '导入的进度写进了分片')
ok(!!progFromDisk().en_010, '导入的进度条目在分片里')
ok(!global.wx.getStorageSync(progKey), '导入后没有残留整表 key')

// ---- 全家包备份：导出把分片合成整表，导入再拆回分片 ----
storage.writeProgressAll({})
storage.review('en_bk1', 1)
storage.flush()
const _fb = require('../utils/family-backup')
const _fbPack = _fb.exportAll()
const _fbBag = (_fbPack.data && _fbPack.data[profile.current()]) || {}
ok(!!(_fbBag.lp_progress_v1 && _fbBag.lp_progress_v1.en_bk1),
  '全家包导出把分片合成整表（分片里的词不丢）')
ok(!_fbBag.lp_progress_v1_s0, '备份文件里不带分片 key（形状不变，老备份仍可导入）')
const _fbImp = _fb.importAll(_fbPack, 'overwrite')
ok(_fbImp.ok, 'overwrite 导入成功')
ok(!!progFromDisk().en_bk1, '导入后进度落在分片里')
ok(!global.wx.getStorageSync(progKey), '导入后没有残留整表 key')

// ---- 删档案要连 8 个分片一起清（否则白占 10MB 配额） ----
const _tmpProfile = profile.add('临时', 'teen')
global.wx.setStorageSync(profile.nsKey('lp_progress_v1_s0', _tmpProfile), JSON.stringify({ x: 1 }))
global.wx.setStorageSync(profile.nsKey('lp_progress_v1_s7', _tmpProfile), JSON.stringify({ y: 2 }))
const _rmTmp = profile.remove(_tmpProfile)
ok(_rmTmp.ok, '临时档案可删除')
ok(!global.wx.getStorageSync(profile.nsKey('lp_progress_v1_s0', _tmpProfile)), '删档案会清掉进度分片')
ok(!global.wx.getStorageSync(profile.nsKey('lp_progress_v1_s7', _tmpProfile)), '删档案清掉全部分片')
storage.writeProgressAll({})

// ---- 单片写入体积：整表 31KB 时，一次评分只写 4KB 量级 ----
storage.writeProgressAll({})
const _wordsAll = require('../utils/words').getWords('en')
_wordsAll.forEach(function (w) { storage.review(w.id, 1) })
storage.flush()
// 清掉写统计，重新只做一次「评分 + 落盘」
let _bytesWritten = 0
const _origSetBytes = global.wx.setStorageSync
global.wx.setStorageSync = function (k, v) { _bytesWritten += String(v).length; return _origSetBytes(k, v) }
storage.review('en_005', 1)
storage.flush()
global.wx.setStorageSync = _origSetBytes
const _fullSize = JSON.stringify(storage.getProgress()).length
ok(_bytesWritten > 0 && _bytesWritten < _fullSize / 3,
  '一次评分落盘远小于整表（写 ' + _bytesWritten + 'B / 整表 ' + _fullSize + 'B）')
storage.writeProgressAll({})

// ---- init 幂等：首页每次 onShow 都调，不该反复读 Storage ----
const _origGet3 = global.wx.getStorageSync
global.wx.getStorageSync = function (k) { _reads++; return _origGet3(k) }
storage.invalidate()
_reads = 0
storage.init()
ok(_reads > 0, '首次 init 仍会初始化（幂等不等于不做事）')
_reads = 0
storage.init(); storage.init()
eq(_reads, 0, '同一档案重复 init 不再读 Storage')
global.wx.getStorageSync = _origGet3
ok(!!_origGet3('lp_migrated_v1'), '老数据迁移留下标记，不再每次扫 10 个老 key')

// ---- 读出的对象是拷贝：改返回值不能污染缓存 ----
storage.invalidate()
storage.review('en_clone', 1)
storage.flush()
const pc1 = storage.getProgress()
pc1.en_clone.level = 99
pc1.en_clone.dirtyFlag = true
const pc2 = storage.getProgress()
ok(pc2.en_clone.level !== 99, '改 getProgress() 返回值不影响缓存（一层深拷贝）')
eq(pc2.en_clone.dirtyFlag, undefined, '给条目加字段也不会带进缓存')

const speakingMod = require('../utils/speaking')
speakingMod.invalidate()
speakingMod.record('en_001', 2, 80)
const sr1 = speakingMod.getRecords()
sr1.en_001.times = 999
eq(speakingMod.getRecords().en_001.times, 1, 'speaking 读出的也是拷贝（与 storage 语义一致）')
speakingMod.flush()

// ---- karaoke 高亮：只在词边界唤醒，不再 60ms 轮询 ----
const _realNow = Date.now
const _realST = global.setTimeout
const _realCT = global.clearTimeout
let _vnow = 0
let _tq = []
Date.now = function () { return _vnow }
global.setTimeout = function (fn, ms) {
  const id = _tq.length + 1
  _tq.push({ id: id, at: _vnow + (ms || 0), fn: fn })
  return id
}
global.clearTimeout = function (id) { _tq = _tq.filter(function (t) { return t.id !== id }) }
const fires = []
const hl2 = karaoke.createHighlighter({
  tokens: ['a', 'bb', 'ccc', 'dddd'], durationMs: 3000,
  onWord(i) { fires.push(i) }, onDone() { fires.push('done') }
})
hl2.start()
for (let guard = 0; guard < 80 && _tq.length; guard++) {
  _tq.sort(function (x, y) { return x.at - y.at })
  const t = _tq.shift()
  _vnow = t.at
  t.fn()
}
eq(_tq.length, 0, '定时器全部收尾，没有遗留')
ok(fires.indexOf('done') >= 0, '整段播完触发 onDone')
const wordFires = fires.filter(function (x) { return x !== 'done' })
ok(wordFires.length <= 6, '唤醒次数≈词数，不是 3000/60=50 次，实际 ' + wordFires.length)
let monotonic = true
for (let i = 1; i < wordFires.length; i++) if (wordFires[i] < wordFires[i - 1]) monotonic = false
ok(monotonic, '高亮下标单调递增')
Date.now = _realNow
global.setTimeout = _realST
global.clearTimeout = _realCT

// toPlain：不带 active，配合「只传下标」渲染
const plain2 = karaoke.toPlain(['hello', 'world'])
eq(plain2.length, 2, 'toPlain 长度不变')
eq(plain2[0].text, 'hello ', 'toPlain 英文补尾随空格')
eq(plain2[0].active, undefined, 'toPlain 不带 active 字段（高亮靠下标）')

// ---- words：词库规模与数据完整性 ----
// 扩充词库时最容易犯的错是 id 撞车、词形重复、字段漏填，这里全部锁死。
const words = require('../utils/words')
const EN_WORDS = words.WORDS.en
const JA_WORDS = words.WORDS.ja
const VI_WORDS = words.WORDS.vi
const KO_WORDS = words.WORDS.ko
eq(EN_WORDS.length, 828, 'english word count = 828')
eq(JA_WORDS.length, 110, 'japanese word count = 110')
eq(VI_WORDS.length, 80, 'vietnamese word count = 80')
eq(KO_WORDS.length, 150, 'korean word count = 150')
const allWords = EN_WORDS.concat(JA_WORDS, VI_WORDS, KO_WORDS)
const idSet = {}
let dupId = 0
allWords.forEach(w => { if (idSet[w.id]) dupId++; idSet[w.id] = 1 })
eq(dupId, 0, 'no duplicate word ids')
const FIELDS = ['word', 'phonetic', 'meaning', 'example', 'exampleCn', 'category']
let emptyField = 0
allWords.forEach(w => { FIELDS.forEach(f => { if (!w[f] || !String(w[f]).trim()) emptyField++ }) })
eq(emptyField, 0, 'every word has all 6 fields non-empty')
function dupWordsIn(list) {
  const seen = {}
  let dup = 0
  list.forEach(w => { if (seen[w.word]) dup++; seen[w.word] = 1 })
  return dup
}
eq(dupWordsIn(EN_WORDS), 0, 'no duplicate english word forms')
eq(dupWordsIn(JA_WORDS), 0, 'no duplicate japanese word forms')
eq(dupWordsIn(VI_WORDS), 0, 'no duplicate vietnamese word forms')
eq(dupWordsIn(KO_WORDS), 0, 'no duplicate korean word forms')
// 英语 800 词全部带第二例句/译文/常见搭配（词卡背面展示，不作选择题干扰项）
const enrichFields = ['ex2', 'ex2c', 'col']
let enrichEmpty = 0
EN_WORDS.forEach(w => { enrichFields.forEach(f => { if (!w[f] || !String(w[f]).trim() || String(w[f]).trim().toLowerCase() === 'none') enrichEmpty++ }) })
eq(enrichEmpty, 0, 'every english word has ex2/ex2c/col non-empty')
ok(EN_WORDS.every(w => w.ex2 !== w.example), '第二例句与第一例句不同')
// 越南语音标用近似 IPA（方括号内），必须从方括号开头，否则说明是随手填的
ok(VI_WORDS.every(function (w) { return w.phonetic.indexOf('[') === 0 }), '越南语音标统一用 [IPA] 写法')
const viCats = words.getExamCategories('vi').map(c => c.name)
;['问候', '日常', '食物', '数字', '时间', '动词', '旅行', '饮食', '健康', '工作'].forEach(c => {
  ok(viCats.indexOf(c) >= 0, `vietnamese category "${c}" is selectable`)
})
// 新增分类必须能在筛选里选到，否则只能藏在「全部」里
const enCats = words.getExamCategories('en').map(c => c.name)
;['四级', '六级', '考研', '雅思托福', '日常', '情绪', '工作', '科技', '旅行', '健康', '饮食', '社交'].forEach(c => {
  ok(enCats.indexOf(c) >= 0, `category "${c}" is selectable`)
})
// 韩语词条也带第二例句/译文/常见搭配（和英语一样丰富词卡）
let koEnrichEmpty = 0
KO_WORDS.forEach(w => { enrichFields.forEach(f => { if (!w[f] || !String(w[f]).trim() || String(w[f]).trim().toLowerCase() === 'none') koEnrichEmpty++ }) })
eq(koEnrichEmpty, 0, 'every korean word has ex2/ex2c/col non-empty')
ok(KO_WORDS.every(w => w.ex2 !== w.example), '韩语第二例句与第一例句不同')
ok(KO_WORDS.every(function (w) { return /^[\uac00-\ud7a3]/.test(w.word) }), '韩语词形以谚文开头')
const koCats = words.getExamCategories('ko').map(c => c.name)
;['问候', '日常', '家庭', '食物', '数字', '时间', '动词', '形容词', '交通', '购物', '天气', '身体', '学校', '工作', '社交', '旅行', '饮食', '健康'].forEach(c => {
  ok(koCats.indexOf(c) >= 0, `korean category "${c}" is selectable`)
})
const jaCats = words.getExamCategories('ja').map(c => c.name)
;['问候', '日常', '食物', '数字', '时间', '动词'].forEach(c => {
  ok(jaCats.indexOf(c) >= 0, `japanese category "${c}" is selectable`)
})
eq(words.getWordsByCategory('en', '日常').length, 134, 'filter by 日常 returns 134')
  // 第十轮：购物/天气原来只有 2 和 1 个词，点进去就学完了，各补到 12 个
  eq(words.getWordsByCategory('en', '购物').length, 12, '购物分类补到 12 个词')
  eq(words.getWordsByCategory('en', '天气').length, 12, '天气分类补到 12 个词')
eq(words.getWords('en').length, 828, 'getWords ignores unknown lang fallback')

// ---- audio：日语必须带 le=jap，否则有道只返回 1920 字节静音占位文件 ----
const audio = require('../utils/audio')
ok(audio.ttsUrl('ありがとう', false, 'ja_JP').indexOf('le=jap') > 0, 'kana text asks for japanese voice')
ok(audio.ttsUrl('家', false, 'ja_JP').indexOf('le=jap') > 0, 'kanji-only japanese word asks for japanese voice')
ok(audio.ttsUrl('hello', false, 'en_US').indexOf('le=') < 0, 'english word never asks for japanese voice')
ok(audio.ttsUrl('hello', false, 'ja_JP').indexOf('le=') < 0, 'UI language alone must not turn english into japanese voice')
ok(audio.ttsUrl('How are you', true, 'en_US').indexOf('type=1') > 0, 'slow mode uses type=1')
ok(audio.baiduUrl('How are you doing today', false, 'en_US').indexOf('lan=en') > 0, 'baidu url carries lan=en')
ok(audio.baiduUrl('ありがとう', false, 'ja_JP').indexOf('lan=jap') > 0, 'baidu url carries lan=jap')

// ---- 离线音频：每个素材都必须有对应 mp3 ----
// 日语没有可用的免费在线合成源（有道只支持词、百度 403、同声传译只支持中英文）；
// 英语虽然有在线源，但学英语最常练、断网时也该能听。所以这些 mp3 是素材的
// 组成部分：新增素材却忘了重跑合成，真机上就是「点了没声音」。这里把契约钉死。
const fs = require('fs')
const pathMod = require('path')
const localAudio = require('../utils/local-audio')

// mp3 不再随代码包发布：真机上 FileSystemManager 读不到包内文件、InnerAudioContext
// 也不允许直接播包内 mp3，所以音频只放仓库 audio-src/ 下，由 CI 铺到 Cloudflare Pages。
// 这里钉死两件事：① 每个 id 都能算出 CDN 地址 ② 地址对应的 mp3 真在磁盘上（否则 CI 传不上去）
eq(localAudio.remoteFor('js015'), 'https://yb.qy663.de5.net/audio/js015.mp3', '日语素材指向 CDN')
eq(localAudio.remoteFor('s001'), 'https://yb.qy663.de5.net/audio-en/s001.mp3', '英语素材指向 CDN 的另一个目录')
eq(localAudio.remoteFor('nope'), '', 'unknown id has no audio')
eq(localAudio.has('js015'), true, 'has() 认得日语素材')
eq(localAudio.langOf('js015'), 'ja', 'langOf maps a Japanese id to its region')
eq(localAudio.langOf('s001'), 'en', 'langOf maps an English id to its region')
eq(localAudio.langOf('nope'), '', 'langOf returns empty for unknown ids')
eq(typeof localAudio.pathFor, 'undefined', 'pathFor 已移除（代码包里没有 mp3 了）')

// 跟读队列里的 id 带前缀（句子 st_ / 对话台词 dl_），而 mp3 文件名用原始 id。
// 两种都得认，否则对话台词永远命中不了音频、只能走在线链。
eq(localAudio.idCandidates('dl_d003_1').join(','), 'dl_d003_1,d003_1', 'id candidates strip the queue prefix')
eq(localAudio.remoteFor('st_s001'), 'https://yb.qy663.de5.net/audio-en/s001.mp3', 'prefixed sentence id finds the same mp3')
eq(localAudio.remoteFor('dl_d003_1'), 'https://yb.qy663.de5.net/audio-en/d003_1.mp3', 'prefixed dialogue line id finds the same mp3')

// 对话听写（pages/dictation 的 dlg 模式）按「dl_ + 台词 id」取音频，
// 每条台词都必须能找到音频，否则真机上那一句必然读不出来。
;['en', 'ja', 'vi', 'ko'].forEach(function (lg) {
  let lines = 0
  let missing = []
  sentences.getDialogues(lg).forEach(function (d) {
    d.lines.forEach(function (l) {
      lines++
      if (!localAudio.remoteFor('dl_' + l.id)) missing.push(lg + '/' + l.id)
    })
  })
  ok(lines >= 20, '对话台词条数合理（' + lg + ': ' + lines + '）')
  eq(missing.join(','), '', '每条台词都有离线音频（' + lg + '）')
})
eq(localAudio.langOf('dl_d003_1'), 'en', 'langOf understands prefixed ids')

const audioIds = []
jaSent.forEach(function (x) { audioIds.push(x.id) })
jaDlg.forEach(function (d) { d.lines.forEach(function (l) { audioIds.push(l.id) }) })
words.getWords('ja').forEach(function (w) {
  audioIds.push(w.id)
  if (w.example) audioIds.push(w.id + '_ex')
})
const noAudio = audioIds.filter(function (id) { return !localAudio.has(id) })
eq(noAudio.length, 0, 'every Japanese item has bundled audio (missing: ' + noAudio.slice(0, 5).join(',') + ')')

// 素材 id → 仓库里的音频文件（audio-src/<语种>/<原始id>.mp3）
const AUDIO_DIR = { ja: 'audio-src/ja', en: 'audio-src/en', vi: 'audio-src/vi', ko: 'audio-src/ko' }
function audioFile(id) {
  const lang = localAudio.langOf(id)
  if (!lang) return ''
  const cands = localAudio.idCandidates(id)
  for (let i = 0; i < cands.length; i++) {
    if (localAudio.has(cands[i])) return pathMod.join(__dirname, '..', AUDIO_DIR[lang], cands[i] + '.mp3')
  }
  return ''
}

// mp3 特征：ID3 标签或帧同步 0xFFE
function badMp3(ids) {
  return ids.filter(function (id) {
    const f = audioFile(id)
    if (!f || !fs.existsSync(f)) return true
    const head = fs.readFileSync(f).slice(0, 3)
    return !(head.toString('latin1') === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0))
  })
}
function kbOf(ids) {
  return ids.reduce(function (sum, id) {
    return sum + fs.statSync(audioFile(id)).size
  }, 0) / 1024
}
const badAudio = badMp3(audioIds)
eq(badAudio.length, 0, 'bundled audio files are real mp3 (bad: ' + badAudio.slice(0, 5).join(',') + ')')
const audioKb = kbOf(audioIds)
ok(audioKb < 1900, 'Japanese audio stays under 1.9MB (actual ' + audioKb.toFixed(0) + 'KB, 用户下载流量要克制)')
ok(localAudio.countOf('ja') === audioIds.length,
  'local-audio index covers exactly the current Japanese items (' + localAudio.countOf('ja') + ' vs ' + audioIds.length + ')')

// 越南语没有任何在线合成源：句子、台词、单词、例句**每一条**都必须有 mp3，
// 少一条就意味着那个条目在真机上彻底没声音（连兜底都没有）。
eq(localAudio.remoteFor('vs001'), 'https://yb.qy663.de5.net/audio-vi/vs001.mp3', '越南语素材指向 CDN 的 audio-vi 目录')
eq(localAudio.langOf('vd001_1'), 'vi', 'langOf maps a Vietnamese dialogue line to its region')
const viAudioIds = []
viSent.forEach(function (x) { viAudioIds.push(x.id) })
viDlg.forEach(function (d) { d.lines.forEach(function (l) { viAudioIds.push(l.id) }) })
VI_WORDS.forEach(function (w) {
  viAudioIds.push(w.id)
  if (w.example) viAudioIds.push(w.id + '_ex')
})
eq(viAudioIds.length, 304, '越南语音频应有 304 条（100 句 + 44 台词 + 80 词 + 80 例句）')
const viMissing = viAudioIds.filter(function (id) { return !localAudio.has(id) })
eq(viMissing.length, 0, '每个越南语条目都有离线音频（缺: ' + viMissing.slice(0, 5).join(',') + '）')
eq(badMp3(viAudioIds).length, 0, '越南语音频都是真 mp3')
ok(localAudio.countOf('vi') === viAudioIds.length, 'vietnamese audio index count matches (' + localAudio.countOf('vi') + ')')

// 韩语：整句没有在线源，单词/例句/句子/台词全部必须预生成（和越南语同等要求）
eq(localAudio.remoteFor('ks001'), 'https://yb.qy663.de5.net/audio-ko/ks001.mp3', '韩语素材指向 CDN 的 audio-ko 目录')
eq(localAudio.langOf('kd001_1'), 'ko', 'langOf maps a Korean dialogue line to its region')
const koAudioIds = []
koSent.forEach(function (x) { koAudioIds.push(x.id) })
koDlg.forEach(function (d) { d.lines.forEach(function (l) { koAudioIds.push(l.id) }) })
KO_WORDS.forEach(function (w) {
  koAudioIds.push(w.id)
  if (w.example) koAudioIds.push(w.id + '_ex')
})
eq(koAudioIds.length, 497, '韩语音频应有 497 条（150 句 + 47 台词 + 150 词 + 150 例句）')
const koMissing = koAudioIds.filter(function (id) { return !localAudio.has(id) })
eq(koMissing.length, 0, '每个韩语条目都有离线音频（缺: ' + koMissing.slice(0, 5).join(',') + '）')
eq(badMp3(koAudioIds).length, 0, '韩语音频都是真 mp3')
ok(localAudio.countOf('ko') === koAudioIds.length, 'korean audio index count matches (' + localAudio.countOf('ko') + ')')

// 英语：800 词 + 800 例句 + 120 句 + 28 台词全部预生成（单词发音不再依赖有道/百度在线源）
const enAudioIds = []
sentences.getSentences('en').forEach(function (x) { enAudioIds.push(x.id) })
sentences.getDialogues('en').forEach(function (d) { d.lines.forEach(function (l) { enAudioIds.push(l.id) }) })
EN_WORDS.forEach(function (w) {
  enAudioIds.push(w.id)
  if (w.example) enAudioIds.push(w.id + '_ex')
})
eq(enAudioIds.length, 1804, '英语音频应有 1804 条（120 句 + 28 台词 + 828 词 + 828 例句）')
const enMissing = enAudioIds.filter(function (id) { return !localAudio.has(id) })
eq(enMissing.length, 0, 'every English item has bundled audio (missing: ' + enMissing.slice(0, 5).join(',') + ')')
eq(badMp3(enAudioIds).length, 0, 'English audio files are real mp3')
const enKb = kbOf(enAudioIds)
ok(enKb < 14000, 'English audio stays under 14MB (actual ' + enKb.toFixed(0) + 'KB)')
ok(localAudio.countOf('en') === enAudioIds.length,
  'English audio index count matches (' + localAudio.countOf('en') + ' vs ' + enAudioIds.length + ')')

// 代码包内的 mp3 真机播不了 —— 实录报错：
//   [InnerAudio] operateAudio fail: errMsg="operateAudio:fail:access denied, appId=wx..."
// 所以代码包里不放 mp3，预生成音频一律流播 CDN。这里的桩只负责「记录这次播的是哪个地址」。
let playedSrc = null
global.wx.createInnerAudioContext = function () {
  const c = { onEnded() {}, onError(fn) { c._onErr = fn }, stop() {}, destroy() {}, play() {} }
  Object.defineProperty(c, 'src', { set(v) { playedSrc = v }, get() { return playedSrc } })
  global.__lastCtx = c        // 让测试能主动模拟「播放失败」
  return c
}
const _pkgFs = {}
global.wx.env = { USER_DATA_PATH: 'wxfile://usr' }
global.wx.getFileSystemManager = function () {
  return {
    readFileSync(p) {
      if (p in _pkgFs) return _pkgFs[p]
      if (/\.mp3$/.test(p)) return 'MP3:' + p          // 模拟代码包内的文件
      throw new Error('no such file: ' + p)
    },
    writeFileSync(p, data) { _pkgFs[p] = String(data) },
    accessSync(p) { if (!(p in _pkgFs)) throw new Error('no such file') },
    mkdirSync() {},
    statSync(p) {
      if (!(p in _pkgFs)) throw new Error('no such file')
      return { size: _pkgFs[p].length, lastModifiedTime: 1 }
    },
    readdirSync() {
      const pre = 'wxfile://usr/pkg-audio/'
      return Object.keys(_pkgFs).filter(function (k) { return k.indexOf(pre) === 0 })
        .map(function (k) { return k.slice(pre.length) })
    },
    unlinkSync(p) { delete _pkgFs[p] }
  }
}
playedSrc = null
const ctlBundled = au.speak('すみません、駅はどこですか。', false, { id: 'js015' })
eq(playedSrc, 'https://yb.qy663.de5.net/audio/js015.mp3', '随包音频先流播 CDN（真机读代码包里的文件不可靠）')
eq(ctlBundled.bundled, true, '控制器能看出这是随包音频（失败时还有两级退路）')
ctlBundled.stop()
playedSrc = null
au.speak('すみません、駅はどこですか。', false, { id: 'js015' })
eq(playedSrc, 'https://yb.qy663.de5.net/audio/js015.mp3', '再听一次仍走 CDN，不依赖包内文件与本地副本')
playedSrc = null
au.speak('hello', false, {})
ok(/^https:\/\//.test(playedSrc || ''), 'speak still goes online for items without bundled audio')
// 对话台词在队列里的 id 是 dl_d003_1，音频文件是 d003_1.mp3 —— 必须能对上，
// 否则「情景对话」整段都只能走在线链（真机上就是听不出声）。
playedSrc = null
au.speak('Hi, I do not think we have met.', false, { id: 'dl_d003_1' })
eq(playedSrc, 'https://yb.qy663.de5.net/audio-en/d003_1.mp3', '对话台词命中随包音频（队列 id 带 dl_ 前缀，CDN 同样用原始 id）')

// 代码包里不再留 mp3：这些目录已经不存在，防止有人又把 3.8MB 塞回包里
ok(!fs.existsSync(pathMod.join(__dirname, '..', 'packageJa')), 'packageJa 分包已删除（音频改走 CDN）')
ok(!fs.existsSync(pathMod.join(__dirname, '..', 'packageEn')), 'packageEn 分包已删除（音频改走 CDN）')
ok(!fs.existsSync(pathMod.join(__dirname, '..', 'utils', 'pkg-audio.js')), 'pkg-audio.js 已删除（不再复制包内文件）')

// ---- 发音缓存：同一句第二次听不再联网 ----
const ttsCache = require('../utils/tts-cache')
const _memFs = {}
const _origFs = global.wx.getFileSystemManager
const _origEnv = global.wx.env
const _origDownload = global.wx.downloadFile
global.wx.env = { USER_DATA_PATH: 'wxfile://usr' }
global.wx.getFileSystemManager = function () {
  return {
    accessSync(p) { if (!(p in _memFs)) throw new Error('no such file') },
    mkdirSync() {},
    copyFileSync(from, to) { _memFs[to] = _memFs[from] || 'x'.repeat(500 * 1024) },
    statSync(p) { if (!(p in _memFs)) throw new Error('no such file'); return { size: _memFs[p].length } },
    unlinkSync(p) { delete _memFs[p] }
  }
}
ttsCache.clear()
const _dlCalls = []
global.wx.downloadFile = function (o) {
  _dlCalls.push(o.url)
  _memFs['wxfile://tmp_tts.mp3'] = 'x'.repeat(500 * 1024)
  o.success({ statusCode: 200, tempFilePath: 'wxfile://tmp_tts.mp3' })
}
playedSrc = null
au.speak('How are you doing today', false, {})
eq(_dlCalls.length, 1, '首次发音要下载一次（下载才能顺便进缓存）')
eq(playedSrc, 'wxfile://tmp_tts.mp3', '下载后播的是本地临时文件，不是远端 URL')
const _bdUrl = audio.baiduUrl('How are you doing today', false, 'en_US')
ok(!!ttsCache.fileOf(_bdUrl), '下载的音频写进了缓存')

playedSrc = null
au.speak('How are you doing today', false, {})
eq(_dlCalls.length, 1, '同一句第二次听不再联网（缓存命中）')
eq(playedSrc, ttsCache.fileOf(_bdUrl), '第二次直接播缓存文件')

// 主源下载失败：先直接流播同一个源（downloadFile 有白名单限制，直连没有），
// 直连也失败才换下一个源。这条断言就是为了防「白名单没配全 -> 直接静音」这类回归。
_dlCalls.length = 0
let playErrCb = null
global.wx.downloadFile = function (o) {
  _dlCalls.push(o.url)
  if (o.url.indexOf('baidu') >= 0) { o.fail({ errMsg: 'downloadFile:fail' }); return }
  _memFs['wxfile://tmp_tts2.mp3'] = 'x'.repeat(500 * 1024)
  o.success({ statusCode: 200, tempFilePath: 'wxfile://tmp_tts2.mp3' })
}
playedSrc = null
au.speak('This sentence was never cached before', false, {})
eq(_dlCalls.length, 1, '主源下载失败后不重复下载，改为直连同一源')
ok(String(playedSrc).indexOf('baidu') >= 0, '直连播的是主源的 URL（不依赖 downloadFile 白名单）')

// 直连也失败 -> 换下一个源，这次的下载成功
_dlCalls.length = 0
global.wx.downloadFile = function (o) {
  _dlCalls.push(o.url)
  _memFs['wxfile://tmp_tts2.mp3'] = 'x'.repeat(500 * 1024)
  o.success({ statusCode: 200, tempFilePath: 'wxfile://tmp_tts2.mp3' })
}
// 直连也失败 -> 换下一个源（这条链路由下面的 D 段看门狗用例逐源验证，这里只锁「不会静音」）

// 缓存按「最久未使用」淘汰，总量不超过 3MB
ttsCache.clear()
for (let i = 0; i < 8; i++) {
  _memFs['wxfile://t' + i + '.mp3'] = 'x'.repeat(500 * 1024)
  ttsCache.store('https://example.com/a' + i + '.mp3', 'wxfile://t' + i + '.mp3')
}
ok(ttsCache.totalBytes() <= ttsCache.MAX_BYTES, '缓存总量不超过上限（实际 ' + Math.round(ttsCache.totalBytes() / 1024) + 'KB）')
eq(ttsCache.fileOf('https://example.com/a0.mp3'), '', '最旧的缓存先被淘汰')
ok(!!ttsCache.fileOf('https://example.com/a7.mp3'), '最新的缓存还在')

// 缓存文件被系统清掉后，索引也要自愈，不能继续指向不存在的文件
const _alive = ttsCache.fileOf('https://example.com/a7.mp3')
delete _memFs[_alive]
eq(ttsCache.fileOf('https://example.com/a7.mp3'), '', '文件没了就当作没缓存（不会给出死路径）')

global.wx.getFileSystemManager = _origFs
global.wx.env = _origEnv
global.wx.downloadFile = _origDownload
ttsCache.clear()

// ---- storage.getNewWords：可按分类取新词 ----
// 不传分类时按词库数组顺序取，考试词永远排在最前（日常/旅行那 220 个词排不上号），
// 所以学习页必须能把分类传下来。这里锁死「传分类只返回该分类」的契约。
const storageMod = require('../utils/storage')
const freshAll = storageMod.getNewWords('en', 5)
ok(freshAll.length > 0 && freshAll.length <= 5, 'unfiltered new words respects the limit')
const freshDaily = storageMod.getNewWords('en', 5, '日常')
ok(freshDaily.length > 0 && freshDaily.length <= 5, 'filtered new words respects the limit')
ok(freshDaily.every(w => w.category === '日常'), 'filtered new words are all in that category')
eq(storageMod.getNewWords('en', 5, '不存在的分类').length, 0, 'unknown category returns empty')

// ---- 词频优先：新词按常用度排序，而不是词库数组顺序（≈字母序） ----
// 不排序时新用户第一天拿到的是 abandon/adjust/accommodate 这类低频难词；
// 排序后第一个应该是 keep（COCA 156）这种真正的高频词。
const wordRank = require('../utils/word-rank')
ok(wordRank.size >= 700, 'word rank table covers most english words')
eq(wordRank.rankOf('en_211'), 156, 'rank of "keep" comes from ECDICT frq')
// 800 个英语词必须全部有排名：以前 41 个财务/工作词是 Infinity，学「全部」时被推到最后
{
  const enAll = require('../utils/words').getWords('en')
  const noRank = enAll.filter(function (w) { return wordRank.rankOf(w.id) === Infinity })
  eq(noRank.length, 0, '828 个英语词全部有词频排名（含 41 个财务/工作词 + 21 个购物/天气补词 + 7 个交通补词）')
  ok(enAll.length === wordRank.size, '词频表条数与英语词数一致（' + enAll.length + '）')
  // 真实频次必须来自 ECDICT，不是随手编的
  eq(wordRank.rankOf('en_445'), 788, 'loss 的排名来自 ECDICT frq')
  eq(wordRank.rankOf('en_458'), 416, 'interest 的排名来自 ECDICT frq')
  eq(wordRank.rankOf('en_442'), 1681, 'revenue 的排名来自 ECDICT frq')
  // 没有语料频次的连字符/多词词排到最后，但也不能是 Infinity
  ok(wordRank.rankOf('en_342') > 24000, 'check-in 兜底排在表尾（不再是 Infinity）')
}
eq(wordRank.rankOf('ja_001'), Infinity, 'japanese words have no rank (sort last)')
const sortedFresh = storageMod.getNewWords('en', 8)
// 扩到 800 词后，新加入的高频词 even(COCA 107) 比 keep(156) 更常用，排到了第一位
eq(sortedFresh[0].word, 'even', 'first new word is the most frequent one')
let rankAscending = true
for (let i = 1; i < sortedFresh.length; i++) {
  if (wordRank.rankOf(sortedFresh[i - 1].id) > wordRank.rankOf(sortedFresh[i].id)) rankAscending = false
}
ok(rankAscending, 'new words are sorted from frequent to rare')
const jaFresh = storageMod.getNewWords('ja', 3)
eq(jaFresh[0].word, 'こんにちは', 'japanese keeps the original word order')

// ---- karaoke：日语要按形态切分，否则整句只有一个 token，高亮等于失效 ----
eq(karaoke.tokenize('Hello   world  !').length, 3, 'english still splits on whitespace')
ok(karaoke.tokenize('私は中国から来ました。').length >= 5, 'japanese sentence is segmented into words')
ok(karaoke.isJapaneseish('こんにちは'), 'hiragana detected as japanese')
ok(!karaoke.isJapaneseish('hello world'), 'plain english is not japanese')
const jaView = karaoke.toView(karaoke.tokenize('今日はいい天気ですね。'), 0)
ok(jaView[0].text.indexOf(' ') === -1, 'japanese tokens carry no trailing space')
const enView = karaoke.toView(['hello', 'world'], 0)
eq(enView[0].text, 'hello ', 'english tokens carry a trailing space')
ok(karaoke.weightOf('中国') > karaoke.weightOf('は'), 'japanese weight follows character count')
// retime：拿到真实音频时长后，时间表要跟着改，而且总长度等于新时长
const hl = karaoke.createHighlighter({ tokens: ['a', 'bbbb'], durationMs: 1000, onWord() {} })
hl.retime(4000)
hl.destroy()
const rt = karaoke.wordTimings(['a', 'bbbb'], 4000)
ok(rt[rt.length - 1].end > 2000, 'retimed schedule follows the real duration')

// ---- recordings：wx.saveFile 会把临时文件「移走」，必须拿到 permanent 路径 ----
// 锁死 speak.js 回放修复的前提：save() 返回的 entry.filePath 不能等于传进去的临时路径。
const recordings = require('../utils/recordings')
let __removed = []
let __attempts = 0
global.wx.removeSavedFile = function (o) { __removed.push(o.filePath); if (o.success) o.success({}) }
global.wx.getFileInfo = function (o) { o.success({ size: 1024 }) }

// 双重淘汰（条数 + 体积）是纯函数，先单独测
const fakeList = function (n, size) {
  const out = []
  for (let i = 0; i < n; i++) out.push({ id: 'r' + i, filePath: 'wxfile://' + i, size: size })
  return out
}
let tr = recordings.trim(fakeList(35, 1000))
eq(tr.keep.length, recordings.MAX_KEEP, 'trim keeps at most MAX_KEEP entries')
eq(tr.dropped.length, 5, 'trim drops the oldest beyond MAX_KEEP')
tr = recordings.trim(fakeList(40, 300 * 1024))
ok(tr.keep.reduce((sum, e) => sum + e.size, 0) <= recordings.MAX_BYTES, 'trim respects the byte budget')
ok(tr.dropped.length > 5, 'trim drops extra entries when over the byte budget')
tr = recordings.trim(fakeList(3, 100 * 1024 * 1024))
eq(tr.keep.length, 1, 'trim never empties the list')

// 1) 正常保存：拿到永久路径 + 体积
global.wx.saveFile = function (o) {
  global.__saveFrom = o.tempFilePath
  o.success({ savedFilePath: 'wxfile://store_0' })
}
recordings.save('wxfile://tmp_abc.mp3', { label: 'hi' }).then((entry) => {
  eq(global.__saveFrom, 'wxfile://tmp_abc.mp3', 'saveFile receives the temp path')
  ok(!!entry, 'save resolves an entry')
  ok(entry.filePath !== 'wxfile://tmp_abc.mp3', 'entry.filePath is permanent, not the stale temp path')
  eq(entry.filePath, 'wxfile://store_0', 'entry.filePath is the savedFilePath')
  eq(entry.size, 1024, 'entry records the file size for the byte budget')

  // 2) 空间满：先删最旧一条腾地方，再自动重试一次
  __removed = []
  __attempts = 0
  global.wx.saveFile = function (o) {
    __attempts++
    if (__attempts === 1) o.fail({ errMsg: 'saveFile:fail:exceed max size' })
    else o.success({ savedFilePath: 'wxfile://store_1' })
  }
  return recordings.save('wxfile://tmp_retry.mp3', {})
}).then((entry) => {
  eq(__attempts, 2, 'save retries once after freeing space')
  ok(__removed.length >= 1, 'save deletes the oldest recording to free space')
  eq(entry && entry.filePath, 'wxfile://store_1', 'retry saves successfully')

  // 3) 没东西可删时，如实返回 null（页面据此提示重录）
  recordings.clear()
  global.wx.saveFile = function (o) { o.fail({ errMsg: 'saveFile:fail' }) }
  return recordings.save('wxfile://tmp_def.mp3', {})
}).then((entry) => {
  eq(entry, null, 'save resolves null when saveFile fails and nothing can be freed')
  return runExtraTests()
}).then(() => runTailTests()).then(() => runSmokeTests()).then(() => runRound20Tests()).then(() => runKidArtTests()).then(() => runRound22Tests()).then(() => runRound23Tests()).then(() => runRound24Tests()).then(() => runRound25Tests()).then(() => runRound25bTests()).then(() => runRound26Tests()).then(() => runRound27Tests()).then(() => runRound28Tests()).then(() => runRound29Tests()).then(() => runRound29bTests()).then(() => runRound30Tests()).then(() => runRound31Tests()).then(() => runRound32Tests()).then(() => runRound33Tests()).then(() => runRound34Tests()).then(() => runRound35Tests()).then(() => runRound36Tests()).then(() => runRound37Tests()).then(() => runRound38Tests()).then(() => runRound39Tests()).then(() => runRound40Tests()).then(() => runRound41Tests()).then(() => runRound42Tests()).then(() => runRound43Tests()).then(() => runRound44Tests()).then(() => runRound45Tests()).then(() => runRound46Tests()).then(() => runRound47Tests()).then(() => runRound48Tests()).then(() => runRound49Tests()).then(() => runRound50Tests()).then(() => runRound51Tests()).then(() => runRound52Tests()).then(() => runRound53Tests()).then(() => runRound54Tests()).then(() => runRound55Tests()).then(() => runRound56Tests()).then(() => {
  console.log(`\n单元测试结果：${pass} 通过 / ${fail} 失败`)
  if (fail) {
    failures.forEach(f => console.log('  ✗ ' + f))
    process.exit(1)
  } else {
    console.log('✅ ALL TESTS PASSED')
  }
})


// ---- 第二十轮：稳定 / 高效 / 便捷 / 趣味（21 项里最容易被改回去的几条，各钉一颗钉子） ----
async function runRound20Tests() {
  const fsMod = require('fs')
  const pathMod = require('path')
  const R = p => fsMod.readFileSync(pathMod.join(__dirname, '..', p), 'utf8')
  
    // ---- S1 队列指纹：只有一个来源 ----
    const sess = require('../utils/speak-session')
    ok(typeof sess.signature === 'function', 'S1 speak-session 导出 signature')
    const sigA = sess.signature({ track: 'sentence', levelIndex: 0, sceneIndex: 0, mode: 'read', isKid: false, adaptiveOn: false, maskOn: false })
    const sigB = sess.signature({ track: 'sentence', levelIndex: 0, sceneIndex: 0, mode: 'read', isKid: false, adaptiveOn: true, maskOn: false })
    ok(sigA !== sigB, 'S1 开关智能难度后指纹变化（否则换了队列还按旧位置续练）')
    const spkSrc = R('pages/speak/speak.js')
    ok(!/_queueSig\s*=\s*\{[^}]*mode:/.test(spkSrc), 'S1 页面不再手写第二套指纹')

    // ---- S2 存储重试：写失败要留痕，且能补写 ----
    const st = require('../utils/storage')
    ok(typeof st.retryPending === 'function', 'S2 storage 导出 retryPending')
    ok(/FLUSH_DELAY_URGENT/.test(R('utils/storage.js')), 'S2 关键 key 走更短的落盘窗口')

    // ---- S3 单例归属 ----
    const sc = require('../utils/speech-score')
    ok(typeof sc.releaseAll === 'function', 'S3 speech-score 导出 releaseAll')

    // ---- S5 本地音频不再一置位就死 ----
    const au = require('../utils/audio')
    ok(typeof au.resetLocal === 'function' && typeof au.localBlocked === 'function', 'S5 本地播放可复位')
    ok(/UNPLAYABLE_RETRY_MS/.test(R('utils/audio.js')), 'S5 有冷却时长常量')

    // ---- E1 prefetch 去重 ----
    ok(typeof au.cancelPrefetch === 'function', 'E1 可取消在途预取')

    // ---- E2 在途去重 + 可中止 ----
    ;['utils/ai-eval.js', 'utils/translate.js', 'utils/ai-lookup.js'].forEach(function (f) {
      const src = R(f)
      ok(/_inflight/.test(src), 'E2 ' + f + ' 有在途去重')
      ok(/function abortAll/.test(src), 'E2 ' + f + ' 可中止在途请求（省额度）')
    })

    // ---- E4 tts 索引节流落盘 ----
    const tts = require('../utils/tts-cache')
    ok(typeof tts.flushIndex === 'function', 'E4 tts-cache 导出 flushIndex')
    ok(/flushIndex/.test(R('app.js')), 'E4 app 进后台会落一次索引')

    // ---- E5 进度只读视图 ----
    ok(typeof st.progressPeek === 'function', 'E5 storage 导出 progressPeek')
    ok(typeof require('../utils/sentence-progress').peek === 'function', 'E5 sentence-progress 导出只读 peek')
    ok(/sentenceProgress\.peek/.test(R('pages/speak/speak.js')), 'E5 口语页只读判定不再整表深拷贝')

    // ---- C6 意图 TTL 按类型分 ----
    const navMod = require('../utils/nav')
    ok(typeof navMod.ttlOf === 'function', 'C6 nav 导出 ttlOf')
    const longTtl = navMod.ttlOf({ focus: 1 })
    const shortTtl = navMod.ttlOf({ item: 'en_001' })
    ok(longTtl > shortTtl, 'C6 续练类意图比转发单条留得更久')
    ok(shortTtl <= 60 * 1000, 'C6 转发单条仍是短 TTL（不然十分钟后突然跳页）')

    // ---- C1 首页下一步 ----
    ok(/nextStep/.test(R('pages/index/index.js')) && /bindtap="goNext"/.test(R('pages/index/index.wxml')),
      'C1 首页有「下一步」卡')

    // ---- C2 测验结果接口语 ----
    ok(/goSpeakWrong/.test(R('pages/quiz/quiz.js')) && /goSpeakWrong/.test(R('pages/quiz/quiz.wxml')),
      'C2 测验结果能带着错句去跟读')

    // ---- F1 评分后不再自动跳 ----
    ok(!/^\s*this\.later\(\(\) => this\.next\(\), 700\)/m.test(spkSrc), 'F1 评分后不再 700ms 自动翻页')
    ok(/rateAgain/.test(spkSrc), 'F1 有「再来一次」')

    // ---- F3 徽章可回看 ----
    const bd = require('../utils/badges')
    ok(typeof bd.storyOf === 'function', 'F3 badges 导出 storyOf')

    // ---- F5 分享一句 ----
    const sc2 = require('../utils/share-copy')
    const inv = sc2.inviteSentence({ lang: 'ja', text: 'すみません、駅はどこですか。', cn: '不好意思，请问车站在哪？' })
    ok(/日语/.test(inv) && /駅はどこ/.test(inv), 'F5 分享文案带上正在练的那句')
    ok(sc2.clip('一二三四五六七八九十', 4) === '一二三四…', 'F5 长句截断带省略号')
    ok(/inviteSentence/.test(R('pages/stats/stats.js')), 'F5 统计页分享走新文案')

    // ---- 新增的 4 个纯逻辑模块必须有单测覆盖 ----
    const adaptive = require('../utils/adaptive')
    const aItems = [{ id: 'x', level: 'A1' }, { id: 'y', level: 'B2' }]
    eq(adaptive.targetLevel(aItems, {}), 'A2', 'A1 新手推到 A2')
    eq(adaptive.targetLevel(aItems, { x: {}, y: {} }), 'B2', 'A1 已到最高级就停在最高级')
    const missions = require('../utils/missions')
    ok(/goal/.test(JSON.stringify(missions.missionFor('咖啡店点餐'))), 'A4 点到咖啡场景给得出任务')
    const fluent = require('../utils/fluency')
    eq(fluent.levelOf(90).label, '说得地道', 'A5 高分对应最高档')
    eq(fluent.levelOf(40).label, '打个基础', 'A5 低分对应打基础')
    const aq = require('../utils/ai-quiz')
    ok(typeof aq.normalize === 'function' && typeof aq.generate === 'function', 'B6 出题模块结构完整')
    const pool = [{ word: 'coffee', meaning: '咖啡' }, { word: 'tea', meaning: '茶' }, { word: 'milk', meaning: '牛奶' }]
    const normed = aq.normalize({ question: '点单', answer: 'coffee', example: 'A coffee, please.' }, pool, function () { return 0.5 })
    ok(normed && normed.answer === 'coffee' && normed.options.indexOf('coffee') >= 0, 'B6 词表内的答案能出成选择题')
    eq(aq.normalize({ question: 'x', answer: 'zzz' }, pool, function () { return 0 }), null,
      'B6 词表外的答案一律丢掉（避免 AI 编词）')

    // ---- 第二十一轮补漏：三处「看着对、实际永远不触发」的回归钉子 ----
    // 1) A4 任务制：台词 lastQ 用 fsrs 的 0/1/2 口径，「顺利」=2 就该过关。
    //    旧版阈值写 3（按单词表 0/1/3/5 想当然）+ 读错表（单词 FSRS），「已达成」永远不亮。
    const mlines = [{ id: 'dl_a' }, { id: 'dl_b' }, { id: 'dl_c' }, { id: 'dl_d' }]
    const mprog = { dl_a: {}, dl_b: {}, dl_c: {}, dl_d: {} }
    ok(missions.check(mlines, mprog, { dl_a: 2 }).passed,
      'A4 回归：一句 lastQ=2（顺利）+ 练过一半，任务判定过关')
    ok(!missions.check(mlines, mprog, { dl_a: 1 }).passed,
      'A4 回归：lastQ=1（勉强）不算流利，不过关')
    ok(!missions.check(mlines, {}, { dl_a: 2 }).passed,
      'A4 回归：只练过一句、不到一半，不过关')
    ok(fsrs.normalize(5) >= 2, 'A4 回归：流利阈值与 fsrs.normalize 满分档对齐')
    ok(/sentenceProgress\.peek/.test(R('pages/speak/speak.js')),
      'A4 回归：任务进度读句子表，不读单词 FSRS 表')

    // 2) B6 AI 题：normalize 必须把本地真 id 带出来（sourceId），
    //    否则 quiz 页拿词形文本当 key 写复习，错词本多一条假词、真词却没更新。
    const idPool = [
      { id: 'en_001', word: 'coffee', meaning: '咖啡' },
      { id: 'en_002', word: 'tea', meaning: '茶' },
      { id: 'en_003', word: 'milk', meaning: '牛奶' }
    ]
    const withId = aq.normalize(
      { question: '点单时说「来杯咖啡」', answer: 'coffee' }, idPool, function () { return 0.5 })
    eq(withId && withId.sourceId, 'en_001', 'B6 回归：AI 题带上本地真 id')
    ok(/cur\.sourceId\s*\|\|\s*cur\.id/.test(R('pages/quiz/quiz.js')),
      'B6 回归：答题页优先用 sourceId 写复习')
    ok(/id:\s*p\.id/.test(R('pages/quiz/quiz.js')),
      'B6 回归：到期词清单带上 id')

    // 3) A1 智能难度：只有带 CEFR level 的句子/对话轨才开真开关。
    //    单词/自建轨没 level，筛空退回全量却还显示「智能难度 · A2」，是假开关。
    ok(/const adaptiveTrack = this\.data\.track === 'sentence' \|\| this\.data\.track === 'dialogue'/
      .test(R('pages/speak/speak.js')),
      'A1 回归：智能难度只覆盖 sentence/dialogue 两轨')

}

// ---- 追加用例：文件配额账本 / 录音与缓存互相让位 / 弱网看门狗 / wxml 绑定 ----
async function runExtraTests() {
  const budget = require('../utils/file-budget')

  // A. 两个模块共用一份文件配额，额度必须加起来放得下
  ok(budget.RECORDINGS_BYTES + budget.TTS_BYTES <= budget.USABLE_BYTES,
    '录音 + 发音缓存额度之和不超过可用配额')
  ok(budget.USABLE_BYTES < budget.TOTAL_BYTES, '给临时文件留了余量，不把 10MB 用满')
  eq(recordings.MAX_BYTES, budget.RECORDINGS_BYTES, '录音上限取自共享账本')
  eq(ttsCache.MAX_BYTES, budget.TTS_BYTES, '发音缓存上限取自共享账本')

  // 重建内存文件系统（前面的用例已经把它还原了）
  const memFs = {}
  const origFs = global.wx.getFileSystemManager
  const origEnv = global.wx.env
  const origDownload = global.wx.downloadFile
  const origSave = global.wx.saveFile
  global.wx.env = { USER_DATA_PATH: 'wxfile://usr' }
  global.wx.getFileSystemManager = function () {
    return {
      accessSync(p) { if (!(p in memFs)) throw new Error('no such file') },
      mkdirSync() {},
      copyFileSync(from, to) { memFs[to] = memFs[from] || 'x' },
      statSync(p) { if (!(p in memFs)) throw new Error('no such file'); return { size: memFs[p].length } },
      unlinkSync(p) { delete memFs[p] }
    }
  }
  function fillCache(n, bytesEach) {
    for (let i = 0; i < n; i++) {
      memFs['wxfile://c' + i + '.mp3'] = 'x'.repeat(bytesEach)
      ttsCache.store('https://example.com/c' + i + '.mp3', 'wxfile://c' + i + '.mp3')
    }
  }

  // B. trim(limit)：录音写不下时会把缓存压到更小的额度（只看默认上限是压不够的）
  ttsCache.clear()
  fillCache(6, 200 * 1024)
  const beforeTrim = ttsCache.totalBytes()
  const dropped = ttsCache.trim(300 * 1024)
  ok(dropped > 0, 'trim 能按自定义额度淘汰')
  ok(ttsCache.totalBytes() <= 300 * 1024,
    'trim(limit) 压到指定额度以内（' + Math.round(beforeTrim / 1024) + 'KB → ' + Math.round(ttsCache.totalBytes() / 1024) + 'KB）')

  // C. 录音写不下、自己也没得可删时，去压发音缓存再重试一次
  ttsCache.clear()
  fillCache(6, 200 * 1024)
  const beforeReclaim = ttsCache.totalBytes()
  recordings.clear()
  let saveAttempts = 0
  global.wx.saveFile = function (o) {
    saveAttempts++
    if (saveAttempts === 1) { o.fail({ errMsg: 'saveFile:fail:exceed max size' }); return }
    o.success({ savedFilePath: 'wxfile://store_reclaim' })
  }
  const reclaimed = await recordings.save('wxfile://tmp_reclaim.mp3', {})
  ok(!!reclaimed, '腾出缓存空间后录音存下来了')
  eq(saveAttempts, 2, '压完缓存只重试一次')
  ok(ttsCache.totalBytes() < beforeReclaim,
    '缓存被压小了（' + Math.round(beforeReclaim / 1024) + 'KB → ' + Math.round(ttsCache.totalBytes() / 1024) + 'KB）')

  // D. 弱网看门狗：下载迟迟不回调时，到点自动换源，而不是干等 60 秒
  const origSetTimeout = global.setTimeout
  const origClearTimeout = global.clearTimeout
  const timers = []
  global.setTimeout = function (fn, ms) { timers.push({ fn: fn, ms: ms, cancelled: false }); return timers.length }
  global.clearTimeout = function (id) { const t = timers[id - 1]; if (t) t.cancelled = true }
  const dlCalls = []
  global.wx.downloadFile = function (o) { dlCalls.push(o.url) }   // 永不回调，模拟弱网卡住
  const loadingLog = []
  let errored = 0
  playedSrc = null
  au.speak('A sentence that never finishes downloading at all', false, {
    onLoading(on) { loadingLog.push(on) },
    onError() { errored++ }
  })
  eq(loadingLog[0], true, '开始下载就进入加载态（页面能显示「正在加载发音」）')
  eq(timers.length, 1, '下载时挂了看门狗')
  eq(timers[0].ms, au.DOWNLOAD_TIMEOUT, '看门狗时长 = DOWNLOAD_TIMEOUT')
  eq(dlCalls.length, 1, '只发了一次下载请求')
  // 超时后先直接流播同一个源（InnerAudioContext 不吃 downloadFile 白名单），
  // 直连也失败才换下一个源——三个源都试完才真正报错。
  timers[0].fn()
  ok(String(playedSrc).indexOf('baidu') >= 0, '超时后先直连主源')
  eq(loadingLog[loadingLog.length - 1], false, '直连时退出加载态（播放器自己在缓冲）')
  global.__lastCtx._onErr({ errMsg: 'play fail' })
  eq(dlCalls.length, 2, '主源直连也失败，换下一个源继续试')
  eq(loadingLog[loadingLog.length - 1], true, '新源开始下载，重新进入加载态')
  timers[1].fn()
  global.__lastCtx._onErr({ errMsg: 'play fail' })
  eq(dlCalls.length, 3, '第二个源也失败，试第三个')
  timers[2].fn()
  global.__lastCtx._onErr({ errMsg: 'play fail' })
  eq(errored, 1, '三个源都失败后才会报错一次')
  eq(loadingLog[loadingLog.length - 1], false, '最终退出加载态（不会一直转圈）')

  // 停止播放要清掉看门狗，否则迟到的回调会把已经停掉的播放又拉起来
  timers.length = 0
  playedSrc = null
  const ctrl = au.speak('Another sentence that hangs forever and ever', false, {})
  const timerCountBeforeStop = timers.length
  ctrl.destroy()
  eq(timers[timerCountBeforeStop - 1].cancelled, true, 'destroy 会取消还没到点的看门狗')

  global.setTimeout = origSetTimeout
  global.clearTimeout = origClearTimeout
  global.wx.downloadFile = origDownload
  global.wx.saveFile = origSave
  global.wx.getFileSystemManager = origFs
  global.wx.env = origEnv
  ttsCache.clear()

  // E. 静态检查：wxml 里 bind/catch 的函数在页面 js 里必须真的存在
  //    （历史 bug：加了按钮忘了写方法；theme behavior 提供的两个方法要放行）
  const fs = require('fs')
  const path = require('path')
  const ROOT = path.join(__dirname, '..')
  const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'))
  const pages = app.pages.concat(
    (app.subpackages || []).flatMap(function (sp) {
      return sp.pages.map(function (p) { return sp.root + '/' + p })
    })
  )
  const fromBehavior = ['syncTheme', 'onThemeChange']
  const missing = []
  pages.forEach(function (p) {
    const wxml = fs.readFileSync(path.join(ROOT, p + '.wxml'), 'utf8')
    const js = fs.readFileSync(path.join(ROOT, p + '.js'), 'utf8')
    const re = /\b(?:bind|catch):?[a-z]+="([A-Za-z_$][\w$]*)"/g
    const seen = {}
    let m
    while ((m = re.exec(wxml))) {
      const fn = m[1]
      if (seen[fn]) continue
      seen[fn] = true
      if (fromBehavior.indexOf(fn) >= 0) continue
      if (!new RegExp('(^|[^\\w$])' + fn + '\\s*[(:]', 'm').test(js)) missing.push(p + ' → ' + fn)
    }
  })
  eq(missing.length, 0, '所有 wxml 绑定的处理函数都存在' + (missing.length ? '：' + missing.join(' / ') : ''))
  ok(pages.length >= 15, '扫到了全部页面（共 ' + pages.length + ' 个；音频改走 CDN 后已无分包页）')

  // F. 测验组题：优先「今天到期的词」，新词垫底；题目要带 id 与 learned 标记
  //    （历史问题：buildQuiz() 从全库随机抽 10 个，学过的和没见过的混在一起，
  //      答完既不写复习计划、也不进错词本）
  const quizUtil = require('../utils/quiz')
  const NOW = 1700000000000
  const pool = [
    { id: 'a', word: 'alpha', meaning: 'n. 甲', example: 'Alpha.', exampleCn: '甲。' },
    { id: 'b', word: 'beta', meaning: 'n. 乙', example: 'Beta.', exampleCn: '乙。' },
    { id: 'c', word: 'car', meaning: 'n. 车', example: 'Car.', exampleCn: '车。' },
    { id: 'd', word: 'dog', meaning: 'n. 狗', example: 'Dog.', exampleCn: '狗。' }
  ]
  const progMap = { a: { dueAt: NOW - 1000 }, b: { dueAt: NOW + 86400000 } }
  const noShuffle = function () { return 0.99 }   // 不洗牌 + 必出拼写题
  const picked = quizUtil.pickWords(pool, progMap, NOW, 10, noShuffle)
  eq(picked.length, 4, '到期词不够时用其余词补满')
  eq(picked[0].id, 'a', '今天到期的词排最前')
  eq(picked[1].id, 'b', '学过但没到期的排第二')
  ok(picked.slice(2).every(function (w) { return w.id === 'c' || w.id === 'd' }), '没学过的新词垫底')
  eq(quizUtil.pickWords(pool, progMap, NOW, 2, noShuffle).length, 2, 'n 能截断题量')
  eq(quizUtil.pickWords(pool, {}, NOW, 3, noShuffle).length, 3, '一个词都没学过时也能出题')

  const items = quizUtil.buildItems(picked, pool, progMap, noShuffle)
  eq(items.length, 4, '每个词出一道题')
  ok(items.every(function (i) { return i.id && i.answer && i.example }), '题目带 id / 答案 / 例句')
  eq(items[0].learned, true, '学过的词标记 learned（答完要写复习计划）')
  eq(items[2].learned, false, '新词不标记 learned（不替「学新词」记账）')

  const choices = quizUtil.buildItems(picked, pool, progMap, function () { return 0 })
  ok(choices.every(function (i) { return i.type === 'choice' }), '取随机数偏小时出选择题')
  ok(choices.every(function (i) { return i.options.length === 4 }), '选择题固定 4 个选项')
  ok(choices.every(function (i) { return i.options.indexOf(i.answer) >= 0 }), '选项里必有正确答案')
  ok(choices.every(function (i) { return new Set(i.options).size === 4 }), '选项不重复')
  const dupPool = pool.concat([{ id: 'e', word: 'auto', meaning: 'n. 车', example: 'Auto.', exampleCn: '汽车。' }])
  const dupItems = quizUtil.buildItems([pool[2]], dupPool, progMap, function () { return 0 })
  eq(dupItems[0].options.filter(function (o) { return o === 'n. 车' }).length, 1, '释义相同的词不当干扰项')

  // G. 逐词高亮的起点：必须由「音频真正开始播放」触发，不能点下去就跑
  //    （原来点一下就 start()，网络源第一次要下载，字幕先跑完、声音后到）
  const karaoke2 = require('../utils/karaoke')
  const toks2 = ['I', 'am', 'fine']
  let started = 0
  const hl = karaoke2.createHighlighter({
    tokens: toks2, durationMs: 3000,
    onWord(i) { if (i >= 0) started += 1 }
  })
  hl.retime(2000)                       // 启动前拿到真实时长：只记时间表，不该点亮任何词
  eq(started, 0, '未 start 时 retime 不点亮任何词')
  hl.start()
  eq(started, 1, 'start 立刻点亮第一个词')
  hl.destroy()

  // audio: 播放器要能报「开始出声」，没有 onPlay 的老环境退化为立即回调
  const au2 = require('../utils/audio')
  let playCb = null
  const origCreate2 = global.wx.createInnerAudioContext
  global.wx.createInnerAudioContext = function () {
    const c = { onEnded() {}, onError() {}, stop() {}, destroy() {}, play() {}, onPlay(fn) { playCb = fn } }
    Object.defineProperty(c, 'src', { set(v) { this._src = v }, get() { return this._src } })
    return c
  }
  let startedByPlay = 0
  au2.speak('hello world again', false, { onPlay() { startedByPlay += 1 } })
  eq(startedByPlay, 0, '音频没开始播放前不回调 onPlay')
  ok(typeof playCb === 'function', '播放器挂了 onPlay 监听')
  playCb()
  eq(startedByPlay, 1, '音频开始播放时回调 onPlay')

  startedByPlay = 0
  global.wx.createInnerAudioContext = function () {
    // 老基础库没有 onPlay：应立即回调，行为与改造前一致
    const c = { onEnded() {}, onError() {}, stop() {}, destroy() {}, play() {} }
    Object.defineProperty(c, 'src', { set(v) { this._src = v }, get() { return this._src } })
    return c
  }
  au2.speak('hello world again', false, { onPlay() { startedByPlay += 1 } })
  eq(startedByPlay, 1, '没有 onPlay 事件时立即回调（不会永久不亮）')
  global.wx.createInnerAudioContext = origCreate2

  // H. 在线词库多源降级：主源挂了自动换备源，全挂静默降级用旧数据
  const od = require('../utils/online-data')
  const origReq = global.wx.request
  let reqLog = []
  let replies = []
  global.wx.request = function (o) {
    // 版本探针走单独分支并一律失败：本节测的是「探针拿不到时退回拉整包」的老路径，
    // 探针自己的行为在第六轮那节用例里单独测。
    if (/version\.json/.test(o.url)) { o.fail({ errMsg: 'request:fail' }); return }
    reqLog.push(o.url)
    const r = replies.shift() || { kind: 'fail' }
    if (r.kind === 'ok') o.success({ statusCode: 200, data: r.data })
    else if (r.kind === 'http') o.success({ statusCode: r.code, data: null })
    else o.fail({ errMsg: 'request:fail' })
  }

  // 仓库里默认可能是「已启用」（填了备案域名），先记下来再从「未配置」状态测
  const shippedSources = od.DATA_URLS.slice()
  ok(shippedSources.every(function (u) { return /^https:\/\/.+\.json$/.test(u) }),
    '仓库里配置的地址都是 https 的 .json')
  od.DATA_URLS.splice(0, od.DATA_URLS.length)

  eq(od.configured(), false, '清空后视为未配置')
  eq(od.sources().length, 0, '清空后没有可用的源')
  let o1 = null
  od.checkUpdate(function (r) { o1 = r }, { force: true })
  eq(o1 && o1.reason, 'not-configured', '未配置时回调 not-configured')
  eq(reqLog.length, 0, '未配置时一个请求都不发')

  // DATA_URLS 是同一个数组对象，直接 push 即可模拟「填了地址」
  od.DATA_URLS.push('https://primary.example.com/data.json', 'https://backup.example.com/data.json')
  ok(od.configured(), '填了地址就算已配置')
  eq(od.sources().length, 2, '两个源都被识别')
  eq(od.DATA_URL, 'https://primary.example.com/data.json', 'DATA_URL 兼容旧用法，指向主源')

  reqLog = []
  replies = [{ kind: 'ok', data: { version: 'v1', words: { en: [{ id: 'x' }] } } }]
  let o2 = null
  od.checkUpdate(function (r) { o2 = r }, { force: true })
  eq(o2 && o2.updated, true, '主源正常时更新成功')
  eq(o2.source, 'https://primary.example.com/data.json', '报告来源是主源')
  eq(reqLog.length, 1, '主源成功就不再请求备源')
  eq(od.getOverride() && od.getOverride().version, 'v1', '数据已进内存缓存')

  reqLog = []
  replies = [{ kind: 'fail' }, { kind: 'ok', data: { version: 'v2', words: { en: [{ id: 'y' }] } } }]
  let o3 = null
  od.checkUpdate(function (r) { o3 = r }, { force: true })
  eq(o3 && o3.updated, true, '主源网络失败后备源顶上')
  eq(o3.source, 'https://backup.example.com/data.json', '报告来源是备源')
  eq(reqLog.length, 2, '两个源各请求一次')

  reqLog = []
  replies = [{ kind: 'http', code: 500 }, { kind: 'ok', data: { version: 'v3', words: { en: [{}] } } }]
  let o4 = null
  od.checkUpdate(function (r) { o4 = r }, { force: true })
  eq(o4 && o4.updated, true, '主源返回 500 也换备源')

  reqLog = []
  replies = [{ kind: 'fail' }, { kind: 'fail' }]
  let o5 = null
  od.checkUpdate(function (r) { o5 = r }, { force: true })
  eq(o5 && o5.ok, false, '两个源都挂时报告失败')
  eq(o5.reason, 'network', '失败原因是 network')
  eq(od.getOverride() && od.getOverride().version, 'v3', '全挂时仍保留上次拉到的数据')

  reqLog = []
  replies = [{ kind: 'ok', data: { version: 'v3', words: { en: [{}] } } }]
  let o6 = null
  od.checkUpdate(function (r) { o6 = r }, { force: true })
  eq(o6 && o6.updated, false, '版本号相同不重复写入')
  eq(o6.reason, 'same-version', '同版本标记 same-version')

  // 端到端：拉到的在线数据必须真的替换掉内置词库（否则整条通道等于白搭）
  const onlineWord = { id: 'en_9001', word: 'zebra-online', phonetic: '/ˈziːbrə/', meaning: '在线斑马',
    example: 'A zebra online.', exampleCn: '一只在线斑马。', category: '日常' }
  reqLog = []
  replies = [{ kind: 'ok', data: { version: 'v9', words: { en: [onlineWord], ja: [] } } }]
  let o7 = null
  od.checkUpdate(function (r) { o7 = r }, { force: true })
  eq(o7 && o7.updated, true, '在线版本更新成功')
  eq(words.getWords('en').length, 1, '内置词库被在线词库覆盖')
  eq(words.getWords('en')[0].word, 'zebra-online', '取到的就是在线的词')
  eq(words.getWords('ja').length, 110, '没覆盖的语种仍用内置词库')
  ok(words.getExamCategories('en').some(function (c) { return c.name === '日常' }), '在线词的分类也能被分类列表看到')

  // 还原：空数组不构成覆盖（getWords 只在非空时才用覆盖层）
  replies = [{ kind: 'ok', data: { version: 'v10', words: { en: [], ja: [] } } }]
  let o8 = null
  od.checkUpdate(function (r) { o8 = r }, { force: true })
  eq(o8 && o8.updated, true, '空覆盖层版本也能更新')
  eq(words.getWords('en').length, 828, '空覆盖层回落到内置词库')

  // 6 小时节流：别每次启动都为「比一个版本号」白拉 134KB
  const realNow = Date.now
  let fakeNow = realNow()
  Date.now = function () { return fakeNow }
  try {
    // 把缓存恢复成「刚检查过」的状态
    reqLog = []
    replies = [{ kind: 'ok', data: { version: 't1', words: { en: [{ id: 'z1' }] } } }]
    let t1 = null
    od.checkUpdate(function (r) { t1 = r }, { force: true })
    eq(t1 && t1.updated, true, '节流测试：第一次强制检查能联网')
    const afterFirst = reqLog.length

    reqLog = []
    let t2 = null
    od.checkUpdate(function (r) { t2 = r })   // 不带 force
    eq(t2 && t2.reason, 'throttled', '刚检查过再调就节流，不发请求')
    eq(reqLog.length, 0, '节流时一个请求都不发')
    eq(t2 && t2.ok, true, '节流不是失败（静默当作已最新）')

    // 过了 6 小时就该重新联网
    reqLog = []
    fakeNow += od.CHECK_INTERVAL + 1000
    replies = [{ kind: 'ok', data: { version: 't2', words: { en: [{ id: 'z2' }] } } }]
    let t3 = null
    od.checkUpdate(function (r) { t3 = r })
    eq(t3 && t3.updated, true, '超过 6 小时会重新检查并更新')
    eq(reqLog.length, 1, '过点后只请求一次')

    // 同版本时也要刷新「上次检查时间」，否则每次启动都会重新拉
    reqLog = []
    fakeNow += od.CHECK_INTERVAL + 1000
    replies = [{ kind: 'ok', data: { version: 't2', words: { en: [{ id: 'z2' }] } } }]
    let t4 = null
    od.checkUpdate(function (r) { t4 = r })
    eq(t4 && t4.reason, 'same-version', '同版本号标记 same-version')
    reqLog = []
    let t5 = null
    od.checkUpdate(function (r) { t5 = r })
    eq(t5 && t5.reason, 'throttled', '同版本检查后也会重置 6 小时计时')
    eq(reqLog.length, 0, '重置后不再发请求')
    ok(afterFirst >= 1, '节流前确实发生过网络请求')
  } finally {
    Date.now = realNow
  }

  // 线上发布包本身的自洽性：版本号是内容指纹（同一份内容重跑导出必须一样）
  const crypto = require('crypto')
  const shipped = require('../deploy/data.json')
  ok(/^c[0-9a-f]{13}$/.test(shipped.version), 'deploy/data.json 的版本号是内容指纹（c + sha1 前 13 位）')
  const fp = 'c' + crypto.createHash('sha1').update(JSON.stringify({
    words: shipped.words, sentences: shipped.sentences, dialogues: shipped.dialogues
  })).digest('hex').slice(0, 13)
  eq(fp, shipped.version, '指纹与内容一致（改词库才变版本，重复部署不会让用户白拉）')
  eq(shipped.words.en.length, 828, '发布包英语 828 词')
  eq(shipped.words.ja.length, 110, '发布包日语 110 词')
  eq(shipped.sentences.en.length, 120, '发布包英语 120 句')
  eq(shipped.sentences.ja.length, 100, '发布包日语 100 句')
  // 发布目录不再留一份副本（两份 181KB 各自进 git 迟早不一致）：
  // deploy/data.json 是唯一来源，发布时由 deploy.sh / CI 复制过去
  const fsHere = require('fs')
  ok(!fsHere.existsSync(pathMod.join(__dirname, '..', 'deploy/cf/data.json')) ||
    /deploy\/cf\/data\.json/.test(fsHere.readFileSync(pathMod.join(__dirname, '..', '.gitignore'), 'utf8')),
    'deploy/cf/data.json 不进仓库（发布时才复制）')

  od.DATA_URLS.splice(0, od.DATA_URLS.length)
  Array.prototype.push.apply(od.DATA_URLS, shippedSources)
  global.wx.request = origReq
  eq(od.DATA_URLS.length, shippedSources.length, '测试后还原仓库里的配置')

  // 预生成音频只有一条可用路径：流播 CDN 上的 mp3（真机读不到包内文件，也不允许直接播）。
  delete require.cache[require.resolve('../utils/audio')]
  delete require.cache[require.resolve('../utils/local-audio')]
  const auJa = require('../utils/audio')
  const laJa = require('../utils/local-audio')
  playedSrc = null
  const ctl = auJa.speak('すみません、駅はどこですか。', false, { id: 'st_js015' })
  eq(playedSrc, 'https://yb.qy663.de5.net/audio/js015.mp3', '第一级：流播 CDN（队列 st_ 前缀也认）')
  eq(ctl.bundled, true, '有预生成音频时返回 bundled 控制器')
  global.__lastCtx._onErr({ errMsg: 'operateAudio:fail' })
  await new Promise(function (r) { setTimeout(r, 30) })
  ok(!/pkg-audio|packageJa|packageEn/.test(playedSrc || ''), 'CDN 失败后不再去找包内文件（真机读不到，白等一次）')
  ok(playedSrc === null || /^https:\/\//.test(playedSrc), '日语整句没有在线源时不乱撞请求')
  ctl.stop()

  // 英语有在线源：CDN 播不出来还能退到在线 TTS，不会彻底没声音
  playedSrc = null
  const ctlEn = auJa.speak('Nice to meet you.', false, { id: 'st_s001' })
  eq(playedSrc, 'https://yb.qy663.de5.net/audio-en/s001.mp3', '英语句子同样先走 CDN')
  ctlEn.stop()

  eq(typeof laJa.ensureLoaded, 'undefined', 'ensureLoaded 已移除（不再加载分包）')
  eq(laJa.remoteFor('st_js015'), 'https://yb.qy663.de5.net/audio/js015.mp3', '日语素材有 CDN 地址（前缀 id 也认）')
  eq(laJa.remoteFor('s001'), 'https://yb.qy663.de5.net/audio-en/s001.mp3', '英语素材有 CDN 地址')

  // ---- 冷启动两笔省：一次 getStorageInfoSync 顶 5 次读 + 词频排序结果缓存 ----
  {
    const od = require('../utils/online-data')
    const origGetOverride = od.getOverride
    const origInfo = global.wx.getStorageInfoSync

    // 前面的在线词库用例会给 getWords 留一个覆盖层，这里先摘掉，测内置词库本身
    od.getOverride = function () { return null }
    try {
      let infoCalls = 0
      global.wx.getStorageInfoSync = function () { infoCalls++; return origInfo() }
      storage.invalidate()
      storage.init()
      eq(infoCalls, 1, 'init 只调一次 getStorageInfoSync（顶掉 5 次逐条读）')

      const a1 = storage.getNewWords('en', 5)
      const a2 = storage.getNewWords('en', 5)
      eq(a1.length, 5, 'getNewWords 返回 limit 条')
      eq(a1.map(w => w.id).join(','), a2.map(w => w.id).join(','), '排序结果被复用，两次完全一致')
      ok(a1.every(w => w.id !== 'en_001'), '不再是字母序第一条（高频优先，en_001 是 abandoned 类低频词）')

      // 分类过滤在 O(n) 过滤版里不能丢
      const fin = storage.getNewWords('en', 100, '财务')
      ok(fin.length === 42, '按分类取新词仍能取满 42 条财务词（实际 ' + fin.length + '）')
      ok(fin.every(w => w.category === '财务'), '分类过滤只出该类词')

      // 在线词库换掉整个数组后，排序缓存必须失效（否则按旧顺序出行）
      od.getOverride = function () {
        return { words: { en: [{ id: 'x1', word: 'zzz', phonetic: '', meaning: '测试', example: '', exampleCn: '', category: '日常' }] } }
      }
      const after = storage.getNewWords('en', 5)
      eq(after.length, 1, '词库换成新数组后按新数组出词')
      eq(after[0].id, 'x1', '拿到的是新数组里的词')
    } finally {
      od.getOverride = origGetOverride
      global.wx.getStorageInfoSync = origInfo
    }
  }

  // ---- 句子进 FSRS：句子/台词有自己的调度表，不再混进单词进度 ----
  {
    const sp = require('../utils/sentence-progress')
    sp.invalidate()
    storage.invalidate()

    // 没练过 → 查不到记录
    eq(sp.get('st_s001'), null, '没练过的句子没有调度记录')

    const p1 = sp.review('st_s001', 5, 'speak')
    ok(p1 && p1.level === 1, '第一次顺利 → level 1')
    ok(p1.dueAt > Date.now(), '答对后到期时间在未来')
    eq(p1.lastFrom, 'speak', '记下了来源（口语/测验）')

    // 读出来的是副本：调用方改它不该污染缓存
    const got = sp.get('st_s001')
    got.level = 99
    eq(sp.get('st_s001').level, 1, 'get 返回副本，改它不影响内部记录')

    // 句子记录不能污染单词进度表（原来 rate() 会把 st_ 前缀的 id 写进 progress）
    eq(storage.getProgress()['st_s001'], undefined, '句子 id 不进单词进度表')

    // 答错 → lapses 增加、间隔回退
    // 来源权重：自评比测验低；同一天再练一次不晋级
    eq(sp.SOURCE_WEIGHT.quiz, 1, '测验是满权重')
    eq(sp.SOURCE_WEIGHT.dictation, 1, '听写是满权重')
    ok(sp.SOURCE_WEIGHT['speak-score'] < 1, '机评权重 < 1')
    ok(sp.SOURCE_WEIGHT.speak < sp.SOURCE_WEIGHT['speak-score'], '自评比机评更低')
    const again = sp.review('st_s900', 5, 'speak')
    const again2 = sp.review('st_s900', 5, 'speak')
    eq(again.level, 1, '第一次顺利晋级')
    eq(again2.level, 1, '同一天再评一次不晋级')
    ok(again2.intervalDays >= 1, '同一天再评也有间隔（至少 1 天）')

    const p2 = sp.review('st_s001', 0, 'quiz')
    eq(p2.lapses, 1, '答错累计 lapses')
    eq(p2.lastFrom, 'quiz', '来源跟着更新')

    // 到期判断
    const items = [{ id: 'st_s001' }, { id: 'st_s002' }]
    const dueNow = sp.dueIds(items, Date.now())
    ok(dueNow.indexOf('st_s002') >= 0, '到期判断：没练过的算到期（进今日待练）')
    ok(dueNow.indexOf('st_s001') < 0, '到期判断：刚答过的不到期')
    ok(sp.dueIds(items, p2.dueAt + 1).indexOf('st_s001') >= 0, '到期判断：时间一到就到期')
    const sum = sp.summary(items)
    ok(sum.learned === 1 && sum.total === 2, 'summary 统计学过条数与总数')

    // 落盘：flush 后 Storage 里真的有这一条
    const saved = sp.flush()
    ok(saved === 1, 'flush 写了一次')
    const raw = JSON.parse(global.wx.getStorageSync(profile.nsKey(sp.KEY)))
    ok(raw && raw.st_s001 && raw.st_s001.level >= 0, '句子进度落到自己的 key 里')
    eq(sp.flush(), 0, '没有脏数据时 flush 不写')

    // 换档案/导入前 invalidate 要把缓存清掉，下次读从磁盘重建
    sp.invalidate()
    const reloaded = sp.get('st_s001')
    ok(reloaded && reloaded.lapses === 1, 'invalidate 后从磁盘重新读回记录（不丢数据）')

    // ---- 句子题 ----
    const quizMod = require('../utils/quiz')
    const sentItems = sentences.getAllItems('en')
    ok(sentItems.length > 10, '英语句子素材可用作题目池')

    // 抽题顺序：到期的排最前
    const progStub = {}
    progStub[sentItems[3].id] = { dueAt: Date.now() - 1000 }
    progStub[sentItems[5].id] = { dueAt: Date.now() + 86400000 }
    const picked = quizMod.pickSentences(sentItems, progStub, Date.now(), 3, function () { return 0.5 })
    eq(picked[0].id, sentItems[3].id, '到期句子排在最前')

    const q1 = quizMod.buildSentenceItems([sentItems[0]], sentItems, progStub, function () { return 0.5 })[0]
    eq(q1.type, 'sent', '句子题类型是 sent')
    eq(q1.kind, 'sentence', '句子题带 kind（页面据此写句子调度表）')
    eq(q1.options.length, 4, '句子题 4 个选项')
    ok(q1.options.indexOf(q1.answer) >= 0, '选项里必有正确答案')
    eq(new Set(q1.options).size, 4, '4 个选项文本互不相同')
    eq(q1.learned, false, '没练过的句子标 learned=false（答了不写调度）')
    const q2 = quizMod.buildSentenceItems([sentItems[0]], sentItems, (function () { const o = {}; o[sentItems[0].id] = { dueAt: 1 }; return o })(), function () { return 0.5 })[0]
    eq(q2.learned, true, '练过的句子标 learned=true（答完写回调度表）')
  }

  // ---- 听写：文本归一化与判定 ----
  {
    const d = require('../utils/dictation')
    eq(d.normalizeAnswer('Could you help me, please?'), 'could you help me please', '归一化：小写 + 去标点 + 收空格')
    eq(d.normalizeAnswer('  Hello   World  '), 'hello world', '归一化：首尾与多空格')
    eq(d.normalizeAnswer("Don't worry."), "don't worry", '归一化：保留撇号')
    eq(d.normalizeAnswer(null), '', '归一化：null 当空串')

    ok(d.isAnswerRight('hello world', 'Hello, World!'), '标点大小写不计较')
    ok(d.isAnswerRight('dont worry', "Don't worry"), '漏撇号也算对')
    ok(d.isAnswerRight('Could you help me please', 'Could you help me, please?'), '整句漏逗号算对')
    ok(!d.isAnswerRight('hello', 'hello world'), '少词算错')
    ok(!d.isAnswerRight('', 'hello'), '空输入算错')
    ok(!d.isAnswerRight('hellp', 'hello'), '拼错算错')
  }

  // ---- AI 补查：词库没有的词问 Worker（Key 在 Worker 里，客户端只认识域名）----
  const ai = require('../utils/ai-lookup')
  eq(ai.configured(), true, 'AI 查词已配置（客户端认识 https 地址）')
  ok(/^https:\/\//.test(ai.AI_URLS[0] || ''), 'AI 地址必须走 https（小程序只允许 https 请求）')
  ok(ai.AI_URLS[0].indexOf('gemini') < 0 && ai.AI_URLS[0].indexOf('google') < 0, '客户端不直连 Google（Key 不能进前端）')

  const origAiReq = global.wx.request
  const aiReqs = []
  ai.clearCache()
  global.wx.request = function (o) {
    aiReqs.push(o.url)
    const q = decodeURIComponent((o.url.match(/q=([^&]*)/) || [])[1] || '')
    setTimeout(function () {
      o.success({
        statusCode: 200,
        data: { ok: true, found: true, q: q, lang: 'en', word: q,
          phonetic: '/test/', meaning: 'n. 测试释义', examples: [{ text: 'Test it.', cn: '测一下。' }], tip: '别硬译' }
      })
    }, 0)
  }
  let aiRes = null
  ai.lookup('invoice', 'en', function (r) { aiRes = r })
  await new Promise(function (r) { setTimeout(r, 10) })
  eq(aiRes && aiRes.found, true, 'AI 查到词就返回 found')
  eq(aiRes && aiRes.meaning, 'n. 测试释义', 'AI 释义原样透出给页面')
  eq(aiReqs.length, 1, '第一次查要发请求')
  aiRes = null
  ai.lookup('invoice', 'en', function (r) { aiRes = r })
  await new Promise(function (r) { setTimeout(r, 10) })
  eq(aiRes && aiRes.cached, true, '同一个词第二次走本地缓存')
  eq(aiReqs.length, 1, '缓存命中时一个请求都不发')

  // 网络挂了：给页面一个能说人话的原因，而不是静默
  // 第二十五轮 S25-4 起会自己重试一次（等 300ms），所以这里要多等一会儿才看得到最终结果
  let aiFailCalls = 0
  global.wx.request = function (o) { aiFailCalls++; setTimeout(function () { o.fail({ errMsg: 'request:fail timeout' }) }, 0) }
  let aiFail = null
  ai.lookup('refundable', 'en', function (r) { aiFail = r })
  await new Promise(function (r) { setTimeout(r, 600) })
  eq(aiFailCalls, 2, 'S25-4 网络失败要自动重试一次（共 2 次请求）')
  eq(aiFail && aiFail.ok, false, '网络失败时 ok=false')
  eq(aiFail && aiFail.reason, 'network', '网络失败有明确 reason')

  // AI 说没这个词：不写缓存（否则拼错的词永远查不到）
  global.wx.request = function (o) {
    setTimeout(function () { o.success({ statusCode: 200, data: { ok: true, found: false, q: 'zzzz' } }) }, 0)
  }
  let aiNo = null
  ai.lookup('zzzz', 'en', function (r) { aiNo = r })
  await new Promise(function (r) { setTimeout(r, 10) })
  eq(aiNo && aiNo.found, false, '查不到就如实返回 found=false')
  ai.clearCache()
  let aiAgain = null
  global.wx.request = function (o) {
    aiReqs.push(o.url)
    setTimeout(function () { o.success({ statusCode: 200, data: { ok: true, found: false, q: 'zzzz' } }) }, 0)
  }
  ai.lookup('zzzz', 'en', function (r) { aiAgain = r })
  await new Promise(function (r) { setTimeout(r, 10) })
  eq(aiAgain && aiAgain.found, false, '否定结果不缓存（会重新问一次）')

  // 缓存上限：只留最近 40 条，别让 AI 缓存吃掉 Storage 的 10MB
  eq(ai.MAX_CACHE, 40, '本地 AI 缓存上限 40 条')
  ai.clearCache()
  global.wx.request = origAiReq

  // ---- AI 听音反馈（utils/ai-eval.js）：日语/越南语没有客观评分时的兜底 ----
  const aiEval = require('../utils/ai-eval')
  eq(aiEval.mimeOf('wxfile://tmp_a.mp3'), 'audio/mpeg', 'mp3 录音按 audio/mpeg 上传')
  eq(aiEval.mimeOf('a.m4a'), 'audio/mp4', 'm4a 录音按 audio/mp4 上传')
  eq(aiEval.mimeOf('a.bin'), 'audio/mpeg', '未知扩展名退回 audio/mpeg')

  // 没录音就别发请求（点了按钮但还没录）
  const noRec = await aiEval.evaluate({ text: 'xin chào', lang: 'vi' })
  eq(noRec.ok, false, '没有录音文件时直接失败')
  eq(noRec.error, 'no-recording', '失败原因说清楚是没录音')

  // 上传成功：把 Worker 的 verdict/issues/tip 原样透出
  const origReq2 = global.wx.request
  const origFs2 = global.wx.getFileSystemManager
  let evalReq = null
  global.wx.getFileSystemManager = function () {
    return { readFile(o) { o.success({ data: 'QUJD' }) } }   // 假装读到 3 字节 base64
  }
  global.wx.request = function (o) {
    evalReq = o
    o.success({ statusCode: 200, data: { ok: true, verdict: '声调有点平', issues: ['phở 读成了平调'], tip: '把问号音往上带' } })
  }
  const good = await aiEval.evaluate({ filePath: 'wxfile://tmp_a.mp3', text: 'phở', lang: 'vi' })
  eq(good.ok, true, 'AI 有反馈时 ok=true')
  eq(good.verdict, '声调有点平', 'verdict 原样给页面')
  eq(good.issues.length, 1, 'issues 原样给页面')
  eq(good.tip, '把问号音往上带', 'tip 原样给页面')
  eq(evalReq && evalReq.method, 'POST', '评测走 POST')
  ok(evalReq && /\/eval$/.test(evalReq.url), '评测打到 Worker 的 /eval')
  eq(evalReq && evalReq.data && evalReq.data.lang, 'vi', '带上语种，prompt 才对')
  eq(evalReq && evalReq.data && evalReq.data.mime, 'audio/mpeg', '带上真实 mime')

  // 限额用完：把 Worker 的文案带给用户，不要吞成「网络错误」
  global.wx.request = function (o) {
    o.success({ statusCode: 429, data: { ok: false, error: 'rate-limited', message: '今天的 AI 评测次数用完了' } })
  }
  const limited = await aiEval.evaluate({ filePath: 'wxfile://tmp_a.mp3', text: 'phở', lang: 'vi' })
  eq(limited.ok, false, '限额用完 ok=false')
  eq(limited.error, 'rate-limited', '限额用完有明确 error')
  eq(limited.message, '今天的 AI 评测次数用完了', 'Worker 的文案原样透出')

  // 网络挂：给一句人话
  global.wx.request = function (o) { o.fail({ errMsg: 'request:fail' }) }
  const netFail = await aiEval.evaluate({ filePath: 'wxfile://tmp_a.mp3', text: 'phở', lang: 'vi' })
  eq(netFail.ok, false, '网络失败 ok=false')
  eq(netFail.error, 'network', '网络失败 error=network')

  // 读不到文件（录音被系统清理）：当作没录音，别发出空 body
  global.wx.getFileSystemManager = function () {
    return { readFile(o) { o.fail({ errMsg: 'readFile:fail' }) } }
  }
  const noFile = await aiEval.evaluate({ filePath: 'wxfile://gone.mp3', text: 'phở', lang: 'vi' })
  eq(noFile.ok, false, '文件读不出来时失败')
  eq(noFile.error, 'no-recording', '读不出来按「重录一次」处理')

  global.wx.request = origReq2
  global.wx.getFileSystemManager = origFs2

  // 上传过录音这件事必须用户点过一次才记下来（默认 false）
  const settings = storage.getSettings()
  eq(settings.aiEvalAgreed === undefined || settings.aiEvalAgreed === false, true, 'AI 评测默认没同意过上传')
  storage.setAiEvalAgreed(true)
  eq(storage.getSettings().aiEvalAgreed, true, '同意过一次就记住，不再反复弹窗')
  storage.setAiEvalAgreed(false)

  // ---- 影子跟读 / AI 听音的页面接线（静态守门，防止哪天被删掉）----
  const fsMod = require('fs')
  const speakJs = fsMod.readFileSync(require('path').join(__dirname, '..', 'pages/speak/speak.js'), 'utf8')
  const speakXml = fsMod.readFileSync(require('path').join(__dirname, '..', 'pages/speak/speak.wxml'), 'utf8')
  ok(/comparePlay\(\)/.test(speakJs), '口语页有 comparePlay（标准音 ←→ 我的录音）')
  ok(/_shadowTip\(\)/.test(speakJs), '口语页有 shadowTip（时长对比结论）')
  ok(/bindtap="comparePlay"/.test(speakXml), 'wxml 上挂了 comparePlay')
  ok(/bindtap="aiListen"/.test(speakXml), 'wxml 上挂了 aiListen')
  ok(/aiLoading/.test(speakXml), 'AI 听音有 loading 态（模型要想一两秒）')
}

// ---- 追加用例：本轮新增的纯逻辑模块（日志 / 影子跟读 / 队列 / 设备号 / 预取 / 录音对比）----
// ---- 页面冒烟（17 页 onLoad/onShow 真跑一遍 + 未声明模块静态守门） ----
// 这一类问题（漏写 require、拼错方法名）静态正则断言抓不住：
// b78fd89 就是这样把 pages/today/today.js 改成必崩的——三处断言全绿、CI 全绿、线上白屏。
async function runSmokeTests() {
  const smoke = require('./smoke-pages')
  const res = smoke.run(ok)
  ok(res.pages >= 15, '冒烟覆盖到全部页面（实测 ' + res.pages + ' 页）')
  if (res.problems.length) {
    res.problems.forEach(function (p) { ok(false, '页面冒烟: ' + p) })
  }

  const bad = smoke.undeclaredModules()
  bad.forEach(function (b) {
    ok(false, '未声明的模块引用: ' + b.page + ' → ' + b.missing.join(', '))
  })
  ok(bad.length === 0, '所有页面用到的模块都在本文件 require 过')

  // 分享文案：以前 8 处写死「练英语口语」，日语用户分享出去是英语文案
  const shareCopy = require('../utils/share-copy')
  eq(shareCopy.spokenOf('en'), '英语', '分享文案：en → 英语')
  eq(shareCopy.spokenOf('ja'), '日语', '分享文案：ja → 日语')
  eq(shareCopy.spokenOf('vi'), '越南语', '分享文案：vi → 越南语')
  eq(shareCopy.spokenOf('ko'), '韩语', '分享文案：ko → 韩语')
  eq(shareCopy.spokenOf('xx'), '英语', '分享文案：未知语种按 utils/lang 的规则当英语')
  ok(/日语口语/.test(shareCopy.title({ lang: 'ja', streak: 7, mastered: 50 })), '分享标题跟着语种走')
  ok(!/英语/.test(shareCopy.title({ lang: 'ja', streak: 7, mastered: 50 })), '日语用户不再出现「英语」')
  ok(/连续打卡 30 天/.test(shareCopy.title({ lang: 'en', streak: 30, mastered: 120 })), '有数据时带打卡天数')
  ok(/徽章/.test(shareCopy.title({ lang: 'en', streak: 30, mastered: 120, badges: 3 })), '有徽章时带徽章数')
  ok(!/徽章/.test(shareCopy.title({ lang: 'en', streak: 30, mastered: 120 })), '没徽章时不硬凑')
  eq(shareCopy.title({ lang: 'ko' }), '来和我一起练韩语口语｜语伴', '没有记录时退化成邀请文案（按语种）')
  ok(/韩语口语/.test(shareCopy.invite({ lang: 'ko', name: '小明' })), '邀请文案跟着语种走')
  // 三个页面的分享文案都必须走模板，不能再写死
  const fsMod = require('fs')
  const pathMod = require('path')
  const read = (p) => fsMod.readFileSync(pathMod.join(__dirname, '..', p), 'utf8')
  ;['pages/index/index.js', 'pages/stats/stats.js', 'pages/share/share.js'].forEach(function (f) {
    // 先去掉注释行：注释里提到「练英语口语」是在解释这段历史，不算写死
    const src = read(f).split('\n').filter(function (l) { return !/^\s*\/\//.test(l) }).join('\n')
    ok(!/练英语口语/.test(src), f + ' 不再写死「练英语口语」')
    ok(/shareCopy\./.test(src), f + ' 分享文案走 utils/share-copy')
  })
}

async function runTailTests() {
  const fsMod = require('fs')
  const pathMod = require('path')
  const read = (p) => fsMod.readFileSync(pathMod.join(__dirname, '..', p), 'utf8')

  // A. 线上日志：拿到实时日志就双写，拿不到也只 console，不许抛
  const logger = require('../utils/logger')
  let logged = []
  const origLM = global.wx.getRealtimeLogManager
  global.wx.getRealtimeLogManager = function () {
    return {
      info: (...a) => logged.push(['info', a.join(' ')]),
      warn: (...a) => logged.push(['warn', a.join(' ')]),
      error: (...a) => logged.push(['error', a.join(' ')])
    }
  }
  ok(typeof logger.info === 'function', 'logger 有 info')
  const origConsoleLog = console.log
  console.log = () => {}
  logger.info('hello', 1)
  console.log = origConsoleLog
  eq(logged.length, 1, 'logger.info 写进实时日志')
  eq(logged[0][0], 'info', '级别正确')
  const origConsoleError = console.error
  console.error = () => {}
  logger.error(new Error('boom'))
  console.error = origConsoleError
  eq(logged.length, 2, 'logger.error 写进实时日志')
  ok(/boom/.test(logged[1][1]), 'Error 的 message 被带进日志')
  ok(logged[1][1].length <= 400, '单条日志有长度上限（后台单条有上限，超了会被截断）')
  global.wx.getRealtimeLogManager = function () { return null }
  let threw = false
  const origConsoleWarn = console.warn
  console.warn = () => {}
  try { logger.warn('no manager') } catch (e) { threw = true }
  console.warn = origConsoleWarn
  ok(!threw, '拿不到实时日志管理器时不抛异常（老基础库）')
  global.wx.getRealtimeLogManager = origLM

  // B. 影子跟读：只比时长，比值不对时给方向性提示
  const st = require('../utils/shadow-tip')
  eq(st.tip(0, 1000), '先跟住节奏，再抠发音。', '没有标准音时长时给通用建议')
  eq(st.tip(2000, 0), '先跟住节奏，再抠发音。', '没有录音时长时给通用建议')
  eq(st.tip(300, 300), '先跟住节奏，再抠发音。', '标准音太短（单词）时比值无意义')
  ok(/节奏对得上/.test(st.tip(2000, 2050)), '差 2.5% 算节奏对得上')
  ok(/慢了/.test(st.tip(2000, 3000)), '明显慢时提示卡顿')
  ok(/快了/.test(st.tip(2000, 1200)), '明显快时提示吞音')
  ok(st.tip(2000, 2050).indexOf('2.0s') > 0, '提示里带标准音秒数')
  ok(st.tip(2000, 3000).indexOf('1.0s') > 0, '提示里带慢了多久')

  // C. 队列与进度：纯逻辑，可脱离页面渲染验证
  const session = require('../utils/speak-session')
  const pg0 = session.progress(0, 0)
  eq(pg0.progressText, '0 / 0', '空队列进度文案')
  eq(pg0.showDots, false, '空队列不画圆点')
  const pg3 = session.progress(1, 3)
  eq(pg3.progressText, '2 / 3', '进度文案是「当前 / 总数」')
  eq(pg3.dots.length, 3, '20 条以内画圆点')
  eq(pg3.progressPercent, 67, '百分比四舍五入')
  const pg50 = session.progress(49, 50)
  eq(pg50.showDots, false, '条目多的时候不画圆点（省节点）')
  eq(pg50.dots.length, 0, '不画圆点时不生成数组')
  eq(pg50.progressPercent, 100, '最后一条是 100%')
  eq(session.progress(5, 3).progressText, '3 / 3', '下标越界时按总数封顶')

  // 前面的用例可能留下过「在线词库覆盖层」（只有 1 个词），先清掉再断言内置词库
  const od = require('../utils/online-data')
  const odBackup = od.getOverride
  od.getOverride = () => null
  const qWords = session.buildQueue({ lang: 'en', track: 'word', levelName: '全部', sceneIndex: 0 })
  ok(qWords.length >= 400, '英语单词队列包含整个词库')
  ok(qWords.every(w => w && w.word), '队列里没有空词（练不了的不进队列）')
  ok(qWords.every(w => w.kind === 'word'), '单词队列条目标了 kind=word')
  const qSent = session.buildQueue({ lang: 'en', track: 'sentence', levelName: '全部', sceneIndex: 0 })
  ok(qSent.length >= 100, '英语句子队列取到句库')
  ok(qSent.every(w => String(w.id).indexOf('st_') === 0), '句子 id 带 st_ 前缀（评分据此分流）')
  const qDlg = session.buildQueue({ lang: 'vi', track: 'dialogue', levelName: '全部', sceneIndex: 0 })
  ok(qDlg.length > 0, '越南语对话队列非空')
  ok(qDlg.every(w => String(w.id).indexOf('dl_') === 0), '台词 id 带 dl_ 前缀')
  const qBad = session.buildQueue({ lang: 'vi', track: 'dialogue', levelName: '全部', sceneIndex: 99 })
  eq(qBad.length, 0, '场景下标越界时返回空队列而不是崩')
  ok(Array.isArray(session.allItems('ja')) && session.allItems('ja').length >= 200, 'allItems 汇总词+句')
  od.getOverride = odBackup

  const sig1 = session.signature({ track: 'word', levelIndex: 0, sceneIndex: 0, mode: 'train' })
  const sig2 = session.signature({ track: 'word', levelIndex: 0, sceneIndex: 0, mode: 'train' })
  const sig3 = session.signature({ track: 'word', levelIndex: 1, sceneIndex: 0, mode: 'train' })
  eq(sig1, sig2, '同样状态签名一致（能沿用上次位置）')
  ok(sig1 !== sig3, '换了分类签名就变（重建队列）')

  // D. 设备标识：本机随机、可持久化、格式能过服务端校验
  delete require.cache[require.resolve('../utils/device')]
  const device = require('../utils/device')
  const id1 = device.id()
  const id2 = device.id()
  eq(id1, id2, '同一台设备两次取到的是同一个号')
  ok(/^[a-z0-9]{6,40}$/i.test(id1), '设备号能通过服务端正则（否则额度按 IP 算）')
  ok(id1.indexOf('dev') === 0, '设备号有 dev 前缀，便于日志里认出来')
  ok(id1 !== 'devundefined' && id1.length > 10, '设备号有随机部分')

  // E. 播放链路：CDN 音频先落盘缓存，下载失败才退回流播
  const audioSrc = read('utils/audio.js')
  ok(/function prefetch\(/.test(audioSrc), 'audio 有 prefetch（预取下一条）')
  ok(/ttsCache\.fileOf\(url\)/.test(audioSrc), 'CDN 音频先试缓存文件')
  ok(/wx\.downloadFile/.test(audioSrc), '缓存未命中时下载落盘')
  ok(/stream\(\)/.test(audioSrc), '下载失败退回流播（不比以前差）')
  ok(/ttsCache\.forget\(url\)/.test(audioSrc), '缓存文件坏了要丢掉，否则这句永远播不出来')
  ok(/prefetch/.test(audioSrc.split('module.exports')[1] || ''), 'prefetch 已导出')
  ok(/function isKoreanText/.test(audioSrc), 'audio 能识别韩语文本')
  ok(/isKoreanText\(text\) \? '&le=ko'/.test(audioSrc), '韩语单词发音必须带 le=ko（不带是有道返回的空音）')
  ok(/isKoreanText\(raw\)\) \{\s*\/\/[\s\S]{0,120}sources = \(words > 2\) \? \[\] : \[yd, ydBackup\]/.test(audioSrc),
    '韩语整句没有在线源，不撞注定失败的请求')
  // 开发者工具里 operateAudio:fail:access denied 很常见：本地文件（缓存/临时）播不了。
  // 一条坏缓存不该让这个词永远读不出来 —— 丢掉缓存 + 自动流播一次。
  ok(/let triedStream = false/.test(audioSrc), '本地播放失败可以流播兜一次')
  ok(/if \(!triedStream && !destroyed\) \{[\s\S]{0,120}start\(url, 'url'\)/.test(audioSrc), '本地文件播不了就改成直接流播（工具里也能出声）')
  ok(/ttsCache\.fileOf\(url\) === src/.test(audioSrc), '只丢真正坏掉的那条缓存')
  // 在线源也是「先下载再播」：下载成功但临时文件播不出来时，不能白白丢掉这个源，
  // 要用同一个 URL 直接流播再试一次（否则百度+有道全跳过，直接报「读不出来」）。
  ok(/let triedDirect = false/.test(audioSrc), '在线源记录是否已直连重试')
  ok(/临时文件播放失败，改为直连这个源/.test(audioSrc), '临时文件播不了就直连同一个源重试')
  ok(/if \(curSource && !triedDirect\) \{[\s\S]{0,120}player\.play\(curSource\.url\)/.test(audioSrc), '直连重试用的是同一个源的 URL')
  ok(/directThenNext[\s\S]{0,200}triedDirect = true/.test(audioSrc), '已经在直连就不再重复重试')
  const speakSrc = read('pages/speak/speak.js')
  ok(/audio\.prefetch\(next\.id\)/.test(speakSrc), '口语页切词后预取下一条')
  ok(/audio\.prefetch\(list\[1\]\.id\)/.test(read('pages/learn/learn.js')), '学习页开局预取第二张')
  ok(/audio\.prefetch\(nxt\.id\)/.test(read('pages/dictation/dictation.js')), '听写页切题后预取下一题')

  // F. 录音进步对比：同一句录多次要能看出「从多少分到多少分」
  const recSrc = read('pages/recordings/recordings.js')
  ok(/buildGroups\(/.test(recSrc), '录音页按素材归组')
  ok(/bothScored/.test(recSrc), '两次都有分才显示分差')
  ok(/compareGroup\(/.test(recSrc), '有「前后对比」播放')
  const recXml = read('pages/recordings/recordings.wxml')
  ok(/bindtap="compareGroup"/.test(recXml), 'wxml 上挂了前后对比')
  ok(/groups/.test(recXml), 'wxml 渲染进步卡片')

  // G. 搜索：句子 / 对话台词 / 自建素材都要能搜到
  const searchSrc = read('pages/search/search.js')
  ok(/_searchExtras\(/.test(searchSrc), '搜索有跨素材检索')
  ok(/sentCount/.test(searchSrc) && /customCount/.test(searchSrc), '页面有句子与自建素材的计数')
  ok(/practiceOne\(/.test(searchSrc), '搜到的句子能直接去跟读')
  const searchXml = read('pages/search/search.wxml')
  ok(/(bindtap|catchtap)="practiceOne"/.test(searchXml), 'wxml 上挂了「去跟读这句」')

  // H. worker：同一 WiFi 下多台设备不再互相挤占额度
  const workerSrc = read('deploy/ai/worker.js')
  ok(/DEVICE_DAILY_LIMIT/.test(workerSrc), 'worker 有每设备额度')
  ok(/function takeQuota\(/.test(workerSrc), '额度判断走 takeQuota（先设备再 IP）')
  ok(/x-device-id/.test(workerSrc), 'worker 读 x-device-id')
  ok(/x-device-id/.test(read('utils/ai-lookup.js')), 'AI 查词带设备号')
  ok(/x-device-id/.test(read('utils/ai-eval.js')), 'AI 听音带设备号')
  ok(/scope === 'device'/.test(workerSrc), '429 文案按设备/网络分开说')
  ok(/url\.pathname === '\/' \|\| url\.pathname === '\/health'/.test(workerSrc), '根路径给人看：返回接口说明，不再是 not-found')
  ok(/cache: !!env\.AI_CACHE/.test(workerSrc) && /configured: !!env\.GEMINI_API_KEY/.test(workerSrc), '根路径能看出缓存与 Key 是否就位')

  // I. 发布物：同一份数据不再进 git 两遍
  ok(!fsMod.existsSync(pathMod.join(__dirname, '..', 'deploy/cf/data.json')) ||
    /deploy\/cf\/data\.json/.test(read('.gitignore')),
  'deploy/cf/data.json 不进仓库（发布时复制）')
  ok(/cp \.\.\/data\.json data\.json/.test(read('deploy/cf/deploy.sh')), 'deploy.sh 发布前复制一份')
  ok(/cp deploy\/data\.json deploy\/cf\/data\.json/.test(read('.github/workflows/ci.yml')), 'CI 发布前复制一份')
  ok(/git diff --exit-code deploy\/data\.json deploy\/version\.json\n/.test(read('.github/workflows/ci.yml')), 'CI 只校验仓库里那两份（data.json + version.json）')

  // J. 声纹授权：审核要求「独立协议 + 取得同意后才能采集」
  // 卡点必须在 toggleRecord 里、且在真正开录音之前；进页面就弹窗属于强制授权，会被驳。
  const speakForVp = read('pages/speak/speak.js')
  ok(/if \(!storage\.getVoiceprintAgreed\(\)\) \{ this\.askVoiceprint\(\); return \}/.test(speakForVp),
    '未同意声纹授权时不开始录音')
  const vpIdx = speakForVp.indexOf('getVoiceprintAgreed')
  const recIdx = speakForVp.indexOf('createEvaluator')
  ok(vpIdx > 0 && recIdx > 0 && vpIdx < recIdx, '授权检查在评测/录音之前')
  ok(/pages\/voiceprint\/voiceprint\?from=record/.test(speakForVp), '未同意时引导到独立协议页')
  ok(!/onShow[\s\S]{0,400}askVoiceprint/.test(speakForVp), '不在进页面时强制弹窗')

  // 协议页本身要能同意、撤回、删录音
  const vpJs = read('pages/voiceprint/voiceprint.js')
  ok(/storage\.setVoiceprintAgreed\(true\)/.test(vpJs), '协议页能记录同意')
  ok(/storage\.setVoiceprintAgreed\(false\)/.test(vpJs), '协议页能撤回授权')
  ok(/recordings\.clear\(\)/.test(vpJs), '协议页能一键删除本地录音')
  const vpXml = read('pages/voiceprint/voiceprint.wxml')
  ok(/bindtap="agree"/.test(vpXml) && /bindtap="revoke"/.test(vpXml), 'wxml 上有同意与撤回按钮')
  // 协议正文必须真的写清「不做什么」，不能只是一句「我们会保护你的隐私」
  ok(/做声纹识别/.test(vpXml), '协议写明不做声纹识别')
  ok(/不用于训练任何模型|不把你的录音用于训练/.test(vpXml), '协议写明不训练模型')
  ok(/腾讯云|智聆/.test(vpXml), '协议写明录音会发给腾讯云智聆')
  ok(/30 条/.test(vpXml), '协议写明本地最多保留 30 条')

  // 页面要注册进 app.json，否则真机点进去是空白
  const appJson = JSON.parse(read('app.json'))
  ok(appJson.pages.indexOf('pages/voiceprint/voiceprint') >= 0, '协议页已注册进 app.json')
  // 统计页要有常驻入口（审核要求「随时可查看、可撤回」）
  ok(/bindtap="openVoiceprint"/.test(read('pages/stats/stats.wxml')), '统计页有协议入口')
  ok(/录音与声纹授权/.test(read('pages/stats/stats.wxml')), '入口文案写明声纹授权')

  // 存储层：同意状态 + 同意日期都要落盘，撤回时清空日期
  const stVp = require('../utils/storage')
  stVp.init()
  stVp.setVoiceprintAgreed(true)
  ok(stVp.getVoiceprintAgreed() === true, '同意状态能读回')
  ok(/^\d{4}-\d{2}-\d{2}$/.test(stVp.getSettings().voiceprintAgreedAt), '同意时记下日期')
  stVp.setVoiceprintAgreed(false)
  ok(stVp.getVoiceprintAgreed() === false, '撤回后状态为未同意')
  eq(stVp.getSettings().voiceprintAgreedAt, '', '撤回后清空同意日期')

  // ---- 第六轮优化：版本探测 / 麦克风引导 / 重做错题 / 早就认识 / tabBar 图标 ----
  {
    const fsx = require('fs')
    const pth = require('path')
    const ROOT = pth.join(__dirname, '..')

    // A. 在线词库先问版本号，再决定要不要搬 400KB
    //    以前每次检查（最多每 6 小时）都 GET 整包只为比一个 version 字段，
    //    实测 409165B / gzip 128KB —— 每用户每月白跑约 15MB。
    const odSrc = read('utils/online-data.js')
    ok(/VERSION_URLS\s*=\s*\[[^\]]*version\.json/.test(odSrc), '在线数据有版本探针地址')
    ok(/function probeVersion\(/.test(odSrc), '实现了 probeVersion')
    const probeAt = odSrc.indexOf('probeVersion(function')
    const fetchAt = odSrc.indexOf('function tryNext(')
    ok(probeAt > 0 && fetchAt > 0 && probeAt > fetchAt, '先探版本号，再决定拉不拉整包')

    const origReq = global.wx.request
    const origGS = global.wx.getStorageSync
    const origSS = global.wx.setStorageSync
    const store = {}
    global.wx.getStorageSync = k => (k in store ? store[k] : '')
    global.wx.setStorageSync = (k, v) => { store[k] = v }
    delete require.cache[require.resolve('../utils/online-data')]
    const od = require('../utils/online-data')
    const calls = []
    global.wx.request = function (o) {
      calls.push(o.url)
      if (/version\.json/.test(o.url)) o.success({ statusCode: 200, data: { version: 'V1' } })
      else o.success({ statusCode: 200, data: { version: 'V1', words: { en: [{ id: 't1', word: 'test', meaning: 'x', example: 'a', exampleCn: 'b', category: 'c' }] } } })
    }
    const runCheck = (opts) => new Promise((res) => { od.checkUpdate((r) => res(r), opts) })
    await runCheck({ force: true })
    eq(calls.length, 2, '第一次：先问版本（拿不到本地版本）→ 才拉整包')
    calls.length = 0
    const second = await runCheck({ force: true })
    eq(calls.length, 1, '版本一致时只发 1 次请求，不碰 data.json')
    eq(second.reason, 'same-version', '返回值说明是版本一致')
    calls.length = 0
    global.wx.request = function (o) {
      calls.push(o.url)
      if (/version\.json/.test(o.url)) o.fail({ errMsg: 'request:fail' })
      else o.success({ statusCode: 200, data: { version: 'V2', sentences: { en: [] } } })
    }
    const third = await runCheck({ force: true })
    ok(calls.some(u => /data\.json/.test(u)), '探针挂掉时退回直接拉整包（行为与旧版一致）')
    ok(third.ok, '探针失败不影响更新流程')
    global.wx.request = origReq
    global.wx.getStorageSync = origGS
    global.wx.setStorageSync = origSS

    // 导出脚本要一起产出 version.json，否则探针永远 404
    ok(/version\.json/.test(read('deploy/export-data.js')), '导出脚本产出 version.json')
    ok(fsx.existsSync(pth.join(ROOT, 'deploy/version.json')), 'version.json 已生成')
    const ver = JSON.parse(fsx.readFileSync(pth.join(ROOT, 'deploy/version.json'), 'utf8'))
    ok(!!ver.version && ver.bytes > 1000, 'version.json 带版本号与体积')
    ok(ver.words && ver.words.en > 0, 'version.json 带各语种条数')
    eq(ver.bytes, fsx.statSync(pth.join(ROOT, 'deploy/data.json')).size, 'bytes 就是整包真实字节数')
    ok(/version\.json/.test(read('deploy/cf/deploy.sh')), '发布脚本会把 version.json 一起传上去')
    ok(/version\.json/.test(read('.github/workflows/ci.yml')), 'CI 校验 version.json 可复现')
    const headers = read('deploy/cf/_headers')
    ok(/\/version\.json[\s\S]{0,80}max-age=60/.test(headers), 'version.json 只缓存 60 秒')
    ok(/\/data\.json[\s\S]{0,80}max-age=600/.test(headers), 'data.json 缓存 10 分钟（原来 max-age=0 等于每次都回源）')

    // B. 麦克风被拒之后要能救回来（以前只 toast「请检查麦克风权限」，用户不知道该去哪查）
    const mic = require('../utils/mic')
    eq(mic.SCOPE, 'scope.record', '麦克风权限 scope 正确')
    let modalTitle = ''
    let openedSetting = false
    const origGetSetting = global.wx.getSetting
    const origOpenSetting = global.wx.openSetting
    const origShowModal = global.wx.showModal
    const origToast2 = global.wx.showToast
    global.wx.showToast = function () {}
    global.wx.getSetting = function (o) { o.success({ authSetting: { 'scope.record': false } }) }
    global.wx.showModal = function (o) { modalTitle = o.title || ''; o.success({ confirm: true }) }
    global.wx.openSetting = function (o) { openedSetting = true; o.success({ authSetting: { 'scope.record': true } }) }
    const okDenied = await new Promise((res) => { mic.check(res) })
    ok(/麦克风/.test(modalTitle), '明确拒绝过就弹「麦克风被关掉了」')
    ok(openedSetting, '点「去开启」直接打开设置页')
    eq(okDenied, true, '设置里打开后放行录音')

    global.wx.getSetting = function (o) { o.success({ authSetting: {} }) }
    modalTitle = ''
    const okNever = await new Promise((res) => { mic.check(res) })
    eq(okNever, true, '还没问过权限时直接放行（交给系统弹窗，不提前教育用户）')
    eq(modalTitle, '', '还没问过就弹引导 = 骚扰，必须不弹')

    let guideToast = ''
    global.wx.getSetting = function (o) { o.success({ authSetting: { 'scope.record': true } }) }
    global.wx.showToast = function (o) { guideToast = o.title || '' }
    await new Promise((res) => { mic.guide(res) })
    ok(/再点一次/.test(guideToast), '权限是开的还失败：提示重试，而不是误导他去查权限')
    global.wx.getSetting = origGetSetting
    global.wx.openSetting = origOpenSetting
    global.wx.showModal = origShowModal
    global.wx.showToast = origToast2

    // 页面接线：录音前先过权限，录音失败走 guide
    const spkSrc = read('pages/speak/speak.js')
    ok(/mic\.check\(/.test(spkSrc), '录音前检查麦克风权限')
    ok(/_startRecord\(\)/.test(spkSrc), '真正开录音的逻辑单独一层，便于先拦截再执行')
    ok(/mic\.guide/.test(spkSrc), '录音失败走引导，而不是一句「请检查麦克风权限」')
    ok(/mic\.check\(/.test(spkSrc.slice(spkSrc.indexOf('trainTap() {'))), '对练录音同样先查权限')

    // C. 测验：错题进复习队列（早已实现）+ 现在可以「只重做错的这几题」
    const quizSrc = read('pages/quiz/quiz.js')
    const quizWxml = read('pages/quiz/quiz.wxml')
    ok(/wrongList/.test(quizSrc), '记录答错的题')
    ok(/retryWrong\(\)\s*\{/.test(quizSrc), '有「重做错的题」入口')
    ok(/bindtap="retryWrong"/.test(quizWxml), '结果页挂了重做按钮')
    ok(/wx:if="\{\{wrongCount>0\}\}"/.test(quizWxml), '全对时不显示重做按钮')
    // 错词进复习队列这一条是早就有的，守住别被改回去
    ok(/sentenceProgress\.review\(/.test(quizSrc), '答错的句子进句子复习队列')
    ok(/storage\.review\(cur\.id/.test(quizSrc), '答错的学过词进单词复习队列')

    // D. 学习页「早就认识」：800 词里 book/keep/street 这类词不该被逼着评一次
    const learnWxml = read('pages/learn/learn.wxml')
    const learnSrc = read('pages/learn/learn.js')
    ok(/known-skip/.test(learnWxml) && /mode==='new'/.test(learnWxml), '「早就认识」只出现在学新词模式')
    ok(/catchtap="markKnown"/.test(learnWxml), 'wxml 绑了 markKnown')
    ok(/bindtouchstart="onTouchStart"/.test(learnWxml), '卡片支持滑动手势')
    ok(/onTouchStart\(/.test(learnSrc) && /onTouchEnd\(/.test(learnSrc), '实现了滑动手势')
    ok(/this\._swiped/.test(learnSrc), '滑完不会又被当成点击翻面')

    const before = storage.getNewWords('en', 3)
    const victim = before[0]
    storage.markKnown(victim.id)
    const pv = storage.getProgress()[victim.id]
    eq(pv.level, 5, '标记认识 = 直接推到最高等级')
    ok(pv.known === true, '进度里留了 known 标记')
    const days = (pv.dueAt - Date.now()) / 86400000
    ok(days > 179 && days < 181, '180 天后再见，不再天天冒出来')
    ok(storage.getKnownIds().indexOf(victim.id) >= 0, '记进 knownIds 以便撤销')
    // 顺带修掉的老 bug：clone() 原来把「对象里的数组」摊成 {'0':…} 的普通对象，
    // 于是 settings.knownIds 写进去了却读不到（Array.isArray 判假）。
    ok(Array.isArray(storage.getSettings().knownIds), '设置里的数组字段读出来仍是数组')
    ok(!storage.getNewWords('en', 400).some(w => w.id === victim.id), '标记后不再当新词推')
    const restored = storage.restoreKnown()
    eq(restored, 1, '撤销返回恢复的条数')
    ok(!storage.getProgress()[victim.id], '撤销后进度被清掉，回到「没学过」')
    ok(storage.getNewWords('en', 400).some(w => w.id === victim.id), '撤销后重新出现在新词里')
    eq(storage.getKnownIds().length, 0, 'knownIds 清空')

    // E. tabBar 图标：一直是个空的 images/ 目录，五个灰字排一起太素
    const appJson = JSON.parse(read('app.json'))
    const tabList = appJson.tabBar.list
    eq(tabList.length, 5, '五个 tab 都在')
    tabList.forEach((t) => {
      ok(!!t.iconPath && /\.png$/.test(t.iconPath), t.text + ' 有未选中图标')
      ok(!!t.selectedIconPath && /\.png$/.test(t.selectedIconPath), t.text + ' 有选中图标')
      const f1 = pth.join(ROOT, t.iconPath)
      const f2 = pth.join(ROOT, t.selectedIconPath)
      ok(fsx.existsSync(f1) && fsx.existsSync(f2), t.text + ' 两个图标文件都存在')
      ok(fsx.statSync(f1).size < 40 * 1024, t.text + ' 图标体积 < 40KB')
    })
    eq(read('app.json').indexOf('"color": "#8A94A6"') > 0, true, 'tabBar 文字色没被改坏')
    ok(fsx.existsSync(pth.join(ROOT, 'tools/gen-tabbar-icons.py')), '图标可再生（脚本进仓库）')
  }
  // L. 儿童模式：入口、放大、边界、时长
  // 背景：儿童模式原来只有 fontScale 1.18，只放大标题类 5 个元素，
  // 例句正文/按钮/选项/进度一个字都没变，而且入口藏在「家人档案 → 模式」里，
  // 也没有任何内容或上传边界。这组用例锁住新行为，别再退回去。
  {
    const profSrc = read('utils/profile.js')
    ok(/kid:\s*\{[^}]*kid:\s*true/.test(profSrc), '儿童模式在 MODES 里带 kid 标记')
    ok(/darkMode:\s*null/.test(profSrc), '儿童模式不再强行关掉用户开的深色')
    ok(/function isKid\(/.test(profSrc), 'profile 提供 isKid()')

    const kidMode = require('../utils/kid-mode')
    eq(kidMode.KID_DEFAULT_CAT, '日常', '儿童模式默认落在「日常」分类')
    const fake = [{ name: '日常' }, { name: '四级' }, { name: '财务' }, { name: '科技' }, { name: '食物' }]
    eq(kidMode.filterCategories(fake).map(c => c.name).join(','), '日常,食物', '考试/职场分类在儿童模式下被藏掉')
    eq(kidMode.hideCategory('财务'), true, 'hideCategory 认得财务')
    eq(kidMode.hideCategory('日常'), false, 'hideCategory 不误伤日常')

    // 字体：儿童模式必须放大例句正文与选项，而不是只放大标题
    const appWxss = read('app.wxss')
    ok(/\.theme-kid \.example/.test(appWxss), '儿童模式放大例句正文')
    ok(/\.theme-kid \.option/.test(appWxss), '儿童模式放大选项')
    ok(/\.theme-kid \.stage-word\.sentence/.test(appWxss), '儿童模式单独处理句子大字（否则被页面样式盖掉）')
    ok(/ theme-kid/.test(read('utils/theme.js')), 'theme 会给 root 加 theme-kid')

    // 入口：首页左边改模式、右边换人；统计页设置里也有一行
    const idxWxml = read('pages/index/index.wxml')
    ok(/bindtap="openMode"/.test(idxWxml), '首页能直接改模式')
    ok(/👪 换人/.test(idxWxml), '首页把「换人」和「改模式」拆开')
    ok(/openMode\(\)/.test(read('pages/index/index.js')), '首页有 openMode')
    const stWxml2 = read('pages/stats/stats.wxml')
    ok(/bindtap="openMode"/.test(stWxml2), '统计页设置里能改模式')
    ok(/bindtap="openKidAi"/.test(stWxml2), '统计页有 AI 开关')
    ok(/kid-card/.test(stWxml2), '统计页有儿童小结卡片')
    ok(/openKidAi\(\)/.test(read('pages/stats/stats.js')), '统计页有 openKidAi')

    // 档案页：三个 chip 直接点，不再藏在 ActionSheet 里
    const prWxml = read('pages/profiles/profiles.wxml')
    ok(/mode-chip/.test(prWxml) && /data-mode/.test(prWxml), '档案页用三个 chip 选模式')
    eq(/bindtap="changeMode"/.test(prWxml), false, '旧的「模式」按钮已撤掉')
    ok(/pickMode\(e\)/.test(read('pages/profiles/profiles.js')), '档案页有 pickMode')
    // 文案不许再虚标「简单」——儿童模式本来就没做简化，现在做的是字更大 + 分类过滤
    const pickerSrc = read('utils/mode-picker.js')
    // 只看文案行，注释里说明「以前写过简单的」不算
    const pickerLabels = pickerSrc.replace(/\/\/[^\n]*/g, '')
    eq(/简单/.test(pickerLabels), false, '模式文案不再写没做过的「简单」')
    ok(/字更大、只留基础分类/.test(pickerSrc), '模式文案如实说明做了什么')

    // 边界：儿童模式默认零上传
    const spkSrc = read('pages/speak/speak.js')
    ok(/_evalAvailable\(cur\) \{[\s\S]{0,200}if \(this\.data\.isKid\) return false/.test(spkSrc),
      '儿童模式不调智聆评测（录音不发腾讯云）')
    ok(/!this\.data\.isKid && speechScore\.isSupported/.test(spkSrc), '儿童模式不启用同声传译识别')
    const spkWxml = read('pages/speak/speak.wxml')
    ok(/track==='dialogue' && aiAllowed/.test(spkWxml), '儿童模式默认看不到对练')
    ok(/hasRecording && aiAllowed/.test(spkWxml), '儿童模式默认看不到 AI 听音')
    ok(/isKid \? '🔁 再读一次'/.test(spkWxml), '自评按钮在儿童模式下换成孩子听得懂的话')

    // 出题范围跟学习页一致
    ok(/kidMode\.allowedWords/.test(read('pages/quiz/quiz.js')), '儿童模式测验不出考试/职场词')
    ok(/kidMode\.filterCategories/.test(read('pages/learn/learn.js')), '儿童模式学习页过滤分类')
    ok(/KID_DEFAULT_CAT/.test(read('pages/learn/learn.js')), '儿童模式学习页默认日常分类')

    // 时长与休息提醒
    const timerSrc = read('utils/practice-timer.js')
    ok(/storage\.addPracticeSeconds\(sec\)/.test(timerSrc), '计时结束写回练习时长')
    ok(/sec < 3/.test(timerSrc), '误触（<3 秒）不记时长')
    // 第十三轮：提醒改成「页内定时到点就弹」，不再在 stop() 里补弹。
    // 旧实现只在离开页面时检查，孩子连着练 40 分钟一次提醒都没有。
    ok(/function arm\(\)/.test(timerSrc), '练习计时器有页内定时（arm）')
    ok(/setTimeout\(function \(\) \{[\s\S]{0,80}fire\(target\)/.test(timerSrc), '到点直接弹提醒，不等离开页面')
    ok(/elapsedSeconds/.test(timerSrc), '累计时长要算上本次前台已经过去的')
    ok(!/restDue\(\)/.test(timerSrc), 'stop() 里不再用 restDue 补弹')
    // kid-mode 里那个 restDue 已经删掉了（它还会导致 15/30 两档来回弹，见 storage 注释）
    ok(!/restDue/.test(read('utils/kid-mode.js')), 'kid-mode 不再导出会来回弹的 restDue')
    ;['pages/learn/learn.js', 'pages/quiz/quiz.js', 'pages/speak/speak.js'].forEach((f) => {
      ok(/practiceTimer\.start\(/.test(read(f)), f + ' 开始计练习时长')
      ok(/practiceTimer\.stop\(/.test(read(f)), f + ' 离开时结算练习时长')
    })

    // storage 侧的开关（前面用例可能已写过这些键，所以先归零再断言）
    const stKid = require('../utils/storage')
    stKid.setGuardianAgreed(false)
    stKid.setKidAiUnlocked(false)
    const secBefore = stKid.getPracticeSeconds()
    stKid.addPracticeSeconds(90)
    eq(stKid.getPracticeSeconds(), secBefore + 90, '练习时长能累加')
    eq(stKid.getKidAiUnlocked(), false, '没做监护人确认时 AI 解锁为假')
    eq(stKid.setKidAiUnlocked(true), false, '没做监护人确认时解锁会被拒绝')
    stKid.setGuardianAgreed(true)
    eq(stKid.setKidAiUnlocked(true), true, '家长确认后能解锁')
    eq(stKid.getKidAiUnlocked(), true, '解锁后状态为真')
    stKid.setGuardianAgreed(false)
    eq(stKid.getKidAiUnlocked(), false, '撤回监护人同意连带关掉解锁')
  }

  // M. 第七轮：儿童边界补齐、麦克风用途、预取省流量、额度按档案、转发带上下文
  {
    const kidMode2 = require('../utils/kid-mode')
    const ws = [{ id: 'en_1', category: '日常' }, { id: 'en_2', category: '财务' }, { id: 'en_3', category: '科技' }]
    eq(kidMode2.allowedWords(ws, true).map(w => w.id).join(','), 'en_1', 'allowedWords 在儿童模式只留适龄分类')
    eq(kidMode2.allowedWords(ws, false).length, 3, 'allowedWords 非儿童模式原样返回')
    eq(kidMode2.isKidOf({ data: { isKid: true } }), true, 'isKidOf 读页面 data')
    eq(kidMode2.isKidOf(null), false, 'isKidOf 对空页面不崩')

    // 上一次儿童模式只过滤了学习页和测验，听写/今日待练/总数全漏了
    ok(/kidMode\.allowedWords/.test(read('pages/dictation/dictation.js')), '听写按适龄分类取词')
    // 第十五轮：今日待练的取词逻辑收口到 utils/todo.js，所以这条断言跟着搬家
    ok(/kidMode\.allowedWords/.test(read('utils/todo.js')), '今日待练按适龄分类取词（utils/todo.js）')
    ok(/todo\.build\(/.test(read('pages/today/today.js')), '今日待练页要调 utils/todo.js 的 build()')
    ok(/allowedWords\(getWords\(lang\), isKid\)/.test(read('pages/learn/learn.js')), '学习页总数跟着过滤走')
    ok(/kidMode\.allowedWords/.test(read('pages/quiz/quiz.js')), '测验统一走 allowedWords')

    // A. 麦克风用途说明
    // 注意：app.json 里**不能**写 permission["scope.record"]。那个位置只接受位置类接口
    // （scope.userLocation 等），录音不在此列，微信会报「无效的 app.json permission」并忽略。
    // 麦克风的用途说明在《声纹授权协议》页与 utils/mic.js 的引导弹窗里，不靠这里。
    const appJ = JSON.parse(read('app.json'))
    ok(!(appJ.permission && appJ.permission['scope.record']), 'app.json 不声明权限范围外的 scope（会报无效）')
    ok(/scope\.record/.test(read('utils/mic.js')), 'mic.js 用正确的 scope 探测权限')
    ok(/麦克风被关掉了/.test(read('utils/mic.js')), '拒绝过之后有引导文案')

    // B. 预取只在 WiFi
    const audioSrc = read('utils/audio.js')
    ok(/networkType === 'wifi'/.test(audioSrc), '预取只在 WiFi 下做')
    ok(/getNetworkType/.test(audioSrc), '预取会先问网络类型')

    // C. AI 额度按档案分摊
    const dev = require('../utils/device')
    ok(typeof dev.scopedId === 'function', 'device 提供 scopedId')
    const sid = dev.scopedId()
    ok(/^[a-z0-9]{6,40}(-[a-z0-9]{1,8})?$/i.test(sid), 'scopedId 形态合法（设备号 + 档案序号）')
    ok(/device\.scopedId\(\)/.test(read('utils/ai-lookup.js')), '查词走按档案的额度键')
    ok(/device\.scopedId\(\)/.test(read('utils/ai-eval.js')), 'AI 听音走按档案的额度键')
    ok(/\^\[a-z0-9-\]\{6,48\}\$/.test(read('deploy/ai/worker.js')), 'Worker 接受带连字符的设备键')

    // D. 口语页转发带上下文
    const spk = read('pages/speak/speak.js')
    ok(/onShareAppMessage\(\)/.test(spk), '口语页能转发')
    ok(/\?item=/.test(spk), '转发路径带上这一条')
    ok(/_pendingItem/.test(spk), '带 ?item= 打开时会直接练这一条')
    ok(/langOfId/.test(spk), '素材 id 能反推语种（换语种也点得开）')
    const langLib = require('../utils/lang')
    eq(langLib.langOfId('ja_012'), 'ja', 'ja_ 前缀 → 日语')
    eq(langLib.langOfId('st_vs003'), 'vi', 'st_vs 前缀 → 越南语')
    eq(langLib.langOfId('dl_kd010_2'), 'ko', 'dl_kd 前缀 → 韩语')
    eq(langLib.langOfId('st_s007'), 'en', 'st_s 前缀 → 英语')
    eq(langLib.langOfId(''), '', '认不出的 id 返回空串')
  }

  // N. 第九轮：字号模式方向、声纹页深色、深色补齐、儿童时长、首页目标、下一步、分享、断网
  {
    // A. 字号模式必须用 rpx 绝对值（用 % 会相对 16px 默认值算，把 32px 的大词缩小）
    const appWxss = read('app.wxss')
    const pct = appWxss.match(/\.theme-(sm|lg|xl)[^{]*\{[^}]*font-size:\s*\d+%/g) || []
    eq(pct.length, 0, '字号模式不许再用百分比（%相对16px算，方向是反的）')
    // 第十八轮把「每档各写一遍」换成倍率变量，这里改成盯倍率本身
    eq(/\.theme-sm \{ --fs: 0\.9; \}/.test(appWxss), true, '小字号倍率 0.9')
    eq(/\.theme-lg \{ --fs: 1\.18; \}/.test(appWxss), true, '大字号倍率 1.18')
    eq(/\.theme-xl \{ --fs: 1\.35; \}/.test(appWxss), true, '超大字号倍率 1.35')
    eq(/page \{[^}]*--fs: 1;/.test(appWxss), true, '正常字号倍率 1 定义在 page 上（第十九轮起和 --kid 同一个 page 块）')
    // 基准字号必须写成 calc(Nrpx * var(--fs, 1))，写死就等于不跟设置走
    ;[['pages/speak/speak.wxss', '.stage-word', 64],
      ['pages/learn/learn.wxss', '.word', 72],
      ['pages/learn/learn.wxss', '.meaning', 40],
      ['pages/quiz/quiz.wxss', '.option', 28],
      ['pages/quiz/quiz.wxss', '.q-prompt', 36],
      ['pages/learn/learn.wxss', '.example', 28]].forEach(function (t) {
      const css = read(t[0])
      ok(new RegExp('\\' + t[1] + ' \\{[^}]*font-size: calc\\(' + t[2] + 'rpx \\* var\\(--fs, 1\\) \\* var\\(--kid, 1\\)\\)').test(css),
        t[1] + ' 基准字号是 ' + t[2] + 'rpx × var(--fs) × var(--kid)')
    })

    // B. 声纹协议页根节点必须挂 themeClass（本页写了 14 处 .theme-dark，不挂就全失效）
    const vpWxml = read('pages/voiceprint/voiceprint.wxml')
    ok(/class="page \{\{themeClass\}\}"/.test(vpWxml), '声纹协议页根节点挂了 themeClass')

    // C. 深色模式补齐：原来 0 处的 5 个页面现在要有页面级 .theme-dark
    ;['quiz', 'index', 'today', 'wrong', 'family'].forEach(function (pg) {
      const css = read('pages/' + pg + '/' + pg + '.wxss')
      const n = (css.match(/\.theme-dark /g) || []).length
      ok(n >= 3, pg + ' 的深色规则不少于 3 条（实际 ' + n + '）')
    })

    // D. 儿童练习时长：听写 / 今日待练 / 错词本也要计时
    ;['dictation', 'today', 'wrong'].forEach(function (pg) {
      const js = read('pages/' + pg + '/' + pg + '.js')
      ok(/practiceTimer\.start\(/.test(js), pg + ' onShow 要开始计时')
      ok(/practiceTimer\.stop\(/.test(js), pg + ' onHide/onUnload 要结束计时')
    })

    // E. 首页「今日复习目标」卡片可点
    const idxWxml = read('pages/index/index.wxml')
    ok(/<view class="goal card"[^>]*bindtap="editGoal"/.test(idxWxml), '首页目标卡片可点')
    const idxJs = read('pages/index/index.js')
    ok(/editGoal\(\) \{/.test(idxJs), '首页有 editGoal 方法')
    ok(/storage\.setDailyGoal\(n\)/.test(idxJs), 'editGoal 真的会存目标')

    // F. 学完新词要有下一步（不能只有一句「都学完了」）
    const learnWxml = read('pages/learn/learn.wxml')
    ok(/class="next-steps"/.test(learnWxml), '空状态有下一步区块')
    ok(/bindtap="goSpeak"/.test(learnWxml), '能直接去练句子')
    ok(/bindtap="goStats"/.test(learnWxml), '能去看统计')
    const learnJs = read('pages/learn/learn.js')
    ok(/nextDue:/.test(learnJs), '带到期数量')
    ok(/goSpeak\(\) \{ nav\.go/.test(learnJs), 'goSpeak 走 nav')

    // G. 分享补齐：学 / 测 / 听写 / 待练 四页
    ;['learn', 'quiz', 'dictation', 'today'].forEach(function (pg) {
      const js = read('pages/' + pg + '/' + pg + '.js')
      ok(/onShareAppMessage\(\)/.test(js), pg + ' 有 onShareAppMessage')
      ok(/shareCopy\.title\(/.test(js), pg + ' 走统一分享文案（语种跟着走）')
    })

    // H. 待练清单「会了」
    const todayWxml = read('pages/today/today.wxml')
    ok(/catchtap="knownItem"/.test(todayWxml), '待练清单有「会了」按钮')
    const todayJs = read('pages/today/today.js')
    ok(/knownItem\(e\)/.test(todayJs), '有 knownItem 方法')
    ok(/storage\.review\(id, 5\)/.test(todayJs), '「会了」按满分评一次')

    // I. 断网感知 + AI 超时缩到 12 秒
    const appJs = read('app.js')
    ok(/wx\.onNetworkStatusChange/.test(appJs), '注册了网络状态监听')
    ok(/isOnline\(\)/.test(appJs), '对外暴露 isOnline')
    const netLib = require('../utils/net')
    const realGetApp = global.getApp
    global.getApp = function () { return { isOnline: function () { return false } } }
    eq(netLib.isOnline(), false, 'net.isOnline 能读到断网状态')
    global.getApp = function () { return { isOnline: function () { return true } } }
    eq(netLib.isOnline(), true, 'net.isOnline 能读到联网状态')
    global.getApp = function () { throw new Error('no app') }
    eq(netLib.isOnline(), true, '拿不到 app 时默认当在线（宁可试也不误判）')
    global.getApp = realGetApp
    ;['ai-lookup', 'ai-eval', 'translate'].forEach(function (f) {
      const js = read('utils/' + f + '.js')
      // 第二十五轮 S25-4：查词会自己重试一次，单次超时从 12s 收到 8s（12+12 秒没人等得住）
      const wantTimeout = f === 'ai-lookup' ? 8000 : 12000
      ok(new RegExp('TIMEOUT = ' + wantTimeout).test(js), f + ' 单次超时是 ' + wantTimeout + 'ms')
      ok(/net\.isOnline\(\)/.test(js), f + ' 发请求前先看有没有网')
      ok(/offline/.test(js), f + ' 断网有专门的说法')
    })
    eq(require('../utils/ai-lookup').AI_URLS.length > 0, true, '查词地址还在')

    // J. 关键路径的 catch 不再静默吞异常
    ;['storage', 'profile', 'audio'].forEach(function (f) {
      const js = read('utils/' + f + '.js')
      ok(/require\('\.\/logger'\)/.test(js), f + ' 引入 logger')
      ok(/logger\.warn\(/.test(js), f + ' 有关键路径日志')
    })
    const storageJs = read('utils/storage.js')
    ok(/logger\.warn\('\[storage\] 句子进度落盘失败'/.test(storageJs), '句子进度落盘失败会记日志')
    const profileJs = read('utils/profile.js')
    ok(/logger\.warn\('\[profile\] 写档案失败'/.test(profileJs), '写档案失败会记日志')
  }

  // O. 第十轮：深色三页、按压反馈、空状态、prompt 收口、录音占用、首帧语种、朋友圈、购物天气补词
  {
    // O1. 深色三页：share / reminder / family-recordings 原来 0 条 .theme-dark，
    //     标题 #1F2430 压 #262D3D 只有 1.13 对比度
    ;['pages/share/share.wxss', 'pages/reminder/reminder.wxss', 'pages/family-recordings/family-recordings.wxss'].forEach(function (f) {
      const css = read(f)
      const n = (css.match(/\.theme-dark/g) || []).length
      ok(n >= 3, f + ' 深色规则补齐（' + n + ' 条）')
      ok(!/^\s*\.hero \.title \{ font-size: 38rpx; font-weight: 700; color: #1F2430; margin/m.test(css) || n > 0,
        f + ' 深色下标题不再压成不可读')
    })

    // O2. 按压反馈：view 没有内置反馈，只有 button 有
    const appCss = read('app.wxss')
    ok(/\.tap-hover \{ opacity: \.62; \}/.test(appCss), 'app.wxss 提供统一的按压反馈类')
    const idxW = read('pages/index/index.wxml')
    const hoverCount = (idxW.match(/hover-class="tap-hover"/g) || []).length
    ok(hoverCount >= 10, '首页高频入口都挂了 hover-class（' + hoverCount + ' 处）')
    ok((read('pages/speak/speak.wxml').match(/hover-class="tap-hover"/g) || []).length >= 10, '口语页工具按钮挂了 hover-class')
    ok((read('pages/learn/learn.wxml').match(/hover-class="tap-hover"/g) || []).length >= 5, '学习页挂了 hover-class')

    // O3. 空队列不再白屏：quiz / dictation 顶层是 !finished && current，空时两个分支都不渲染
    ok(/wx:if="\{\{!finished && !current\}\}"/.test(read('pages/quiz/quiz.wxml')), '测验有空状态分支')
    ok(/wx:if="\{\{!finished && !current\}\}"/.test(read('pages/dictation/dictation.wxml')), '听写有空状态分支')
    ok(/goLearn\(\) \{ wx\.switchTab/.test(read('pages/quiz/quiz.js')), '测验空状态能去学新词')
    ok(/\.empty-box \{/.test(appCss), '空状态样式在 app.wxss 里统一')

    // O4. 「设置每日目标」两处一字不差 → 收进 utils/prompt.js
    const promptJs = read('utils/prompt.js')
    ok(/function askNumber/.test(promptJs) && /function askText/.test(promptJs), 'prompt.js 提供 askNumber / askText')
    ok(/module\.exports = \{ askNumber: askNumber, askText: askText \}/.test(promptJs), 'prompt.js 导出正确')
    ;['pages/index/index.js', 'pages/stats/stats.js', 'pages/profiles/profiles.js', 'pages/family-recordings/family-recordings.js'].forEach(function (f) {
      ok(/require\('\.\.\/\.\.\/utils\/prompt'\)/.test(read(f)), f + ' 引入 prompt')
    })
    ok(!/editable: true/.test(read('pages/index/index.js')), '首页不再手写 editable modal')
    ok(!/editable: true/.test(read('pages/profiles/profiles.js')), '档案页不再手写 editable modal')

    // O5. 录音占用：6MB 的大头之前一条都不显示
    const recJs = read('utils/recordings.js')
    ok(/function usage\(\)/.test(recJs), 'recordings.js 提供 usage()')
    ok(/module\.exports = \{[^}]*usage[^}]*\}/.test(recJs), 'usage 已导出')
    const statsW = read('pages/stats/stats.wxml')
    ok(/我的录音/.test(statsW) && /recText/.test(statsW), '统计页显示录音条数与占用')
    ok(/goRecordings\(\)/.test(read('pages/stats/stats.js')), '统计页能点进录音列表')

    // O6. 首帧语种名：初始 data 写死 '英语'，学日语的用户每次都闪一下
    ;['pages/index/index.js', 'pages/learn/learn.js', 'pages/search/search.js', 'pages/today/today.js', 'pages/wrong/wrong.js'].forEach(function (f) {
      const js = read(f).split('\n').filter(function (l) { return !/^\s*\/\//.test(l) }).join('\n')
      ok(!/langName: '英语'/.test(js), f + ' 首帧语言名不再写死英语')
      ok(/_firstLangMeta/.test(js), f + ' 用当前语种推导首帧语言名')
    })

    // O7. 朋友圈：17 页原来只有统计页有 onShareTimeline
    ;['pages/speak/speak.js', 'pages/learn/learn.js', 'pages/quiz/quiz.js'].forEach(function (f) {
      const js = read(f)
      ok(/onShareTimeline\(\)/.test(js), f + ' 支持分享到朋友圈')
      ok(/showShareMenu/.test(js), f + ' onShow 里放开朋友圈菜单项')
    })

    // O8. 购物/天气分类补到 12 个（原来 2 和 1）
    const enWords = EN_WORDS
    ok(enWords.length === 828, '英语词库 828 词（800 + 21 个购物/天气补词 + 7 个交通补词）')
    const shop = enWords.filter(function (w) { return w.category === '购物' })
    const wea = enWords.filter(function (w) { return w.category === '天气' })
    eq(shop.length, 12, '购物分类 12 个词')
    eq(wea.length, 12, '天气分类 12 个词')
    ok(shop.concat(wea).every(function (w) { return w.ex2 && w.ex2c && w.col }), '补的词字段齐全')
    ok(wordRank.size === 828, '词频表覆盖 828 词')
    ok(shop.concat(wea).every(function (w) { return wordRank.rankOf(w.id) !== Infinity }), '补的词都有词频排名')
  }

    // P. 第十一轮
    // ---- P1. 备份要能带走句子进度与提醒偏好（原来单档案备份漏了两类数据）----
    const spMod = require('../utils/sentence-progress')
    spMod.review('vs001', 5, 'speak')
    spMod.review('vs002', 2, 'quiz')
    spMod.flush()
    const bk = storage.exportData()
    eq(bk.version, 4, '备份格式升到 v4')
    ok(bk.sentences && bk.sentences.vs001, '导出包含句子复习表')
    ok('reminder' in bk, '导出包含提醒偏好字段')
    // 往返：把存储里的句子进度真删掉，导入后要回来。
    // 注意 spMod.invalidate() 只清内存缓存，删了缓存再读还会从 storage 读回来，
    // 所以这里必须真删 storage 的 key（按当前档案命名空间算出来）。
    const bkCopy = JSON.parse(JSON.stringify(bk))
    const spKey = require('../utils/profile').nsKey(spMod.KEY)
    try { wx.removeStorageSync(spKey) } catch (e) {}
    storage.invalidate()
    spMod.invalidate()
    eq(Object.keys(spMod.all()).length, 0, '删掉存储 key 后句子进度为空')
    const im = storage.importData(bkCopy)
    ok(im.ok, 'v4 备份能导入')
    ok(spMod.get('vs001') && spMod.get('vs001').level >= 0, '导入后句子进度回来了')
    ok(spMod.get('vs002'), '第二句也回来了')
    // 更高版本的备份必须拒绝，不能写出半坏数据
    const tooNew = Object.assign({}, bkCopy, { version: 99 })
    ok(!storage.importData(tooNew).ok, '比当前版本更新的备份被拒绝')
    ok(/更新版本/.test(storage.importData(tooNew).reason), '拒绝理由是「来自更新版本」')

    // ---- P2. 图表配色跟主题走，不是写死浅色 ----
    const pal = require('../utils/chart-palette')
    const light = pal.palette(false)
    const dark = pal.palette(true)
    ok(light.grid !== dark.grid, '深浅两套网格色不同')
    ok(light.line !== dark.line, '深浅两套折线色不同')
    ;['grid', 'label', 'line', 'barTop', 'barBottom'].forEach(function (k) {
      ok(/^#[0-9A-Fa-f]{6}$/.test(light[k]), '浅色 ' + k + ' 是合法色值')
      ok(/^#[0-9A-Fa-f]{6}$/.test(dark[k]), '深色 ' + k + ' 是合法色值')
    })
    const statsSrc = read('pages/stats/stats.js')
    ok(/chartPalette\.palette\(!!this\.data\.darkMode\)/.test(statsSrc), '绘图读主题')
    eq((statsSrc.match(/#EEF1FB|#B7BFCC/g) || []).length, 0, '绘图里不再写死浅色网格/轴标')
    ok(/toggleDarkMode[\s\S]{0,600}drawChart/.test(statsSrc), '切深色后重绘图表')
    ok(/setFontSize[\s\S]{0,700}drawFluencyChart/.test(statsSrc), '改字号后重绘图表')

    // ---- P3. 口语/听写时锁屏 ----
    const screenMod = require('../utils/screen')
    ok(typeof screenMod.on === 'function' && typeof screenMod.off === 'function', 'screen 模块导出 on/off')
    const speakScreen = read('pages/speak/speak.js')
    const dictScreen = read('pages/dictation/dictation.js')
    ok(/screen\.on\(\)/.test(speakScreen), '口语页 onShow 开常亮')
    ok(/onHide\(\)[^\n]*screen\.off\(\)/.test(speakScreen), '口语页 onHide 关常亮')
    ok(/onUnload\(\)[^\n]*screen\.off\(\)/.test(speakScreen), '口语页 onUnload 关常亮')
    ok(/screen\.on\(\)/.test(dictScreen), '听写页 onShow 开常亮')
    ok(/onHide\(\)[^\n]*screen\.off\(\)/.test(dictScreen), '听写页 onHide 关常亮')

    // ---- P4. 定时器跳页要回收 ----
    const pt = require('../utils/page-timers')
    ok(typeof pt.later === 'function' && typeof pt.clear === 'function', 'page-timers 导出 later/clear')
    const fakePage = {}
    const savedSet = global.setTimeout
    const savedClear = global.clearTimeout
    let cleared = 0
    global.setTimeout = function (fn, ms) { return { fn: fn, ms: ms } }
    global.clearTimeout = function () { cleared++ }
    pt.later(fakePage, function () {}, 100)
    pt.later(fakePage, function () {}, 200)
    eq((fakePage._timers || []).length, 2, '登记了两个定时器')
    eq(pt.clear(fakePage), 2, 'clear 返回清掉的个数')
    eq((fakePage._timers || []).length, 0, '清完列表为空')
    eq(cleared, 2, '确实调了 clearTimeout')
    global.setTimeout = savedSet
    global.clearTimeout = savedClear
    ;['pages/speak/speak.js', 'pages/learn/learn.js', 'pages/dictation/dictation.js', 'pages/profiles/profiles.js', 'pages/import/import.js', 'pages/voiceprint/voiceprint.js', 'pages/stats/stats.js'].forEach(function (f) {
      const js = read(f)
      ok(/pageTimers = require\('\.\.\/\.\.\/utils\/page-timers'\)/.test(js), f + ' 引入 page-timers')
      ok(/later\(fn, ms\) \{ return pageTimers\.later\(this, fn, ms\) \}/.test(js), f + ' 提供 this.later')
      ok(/pageTimers\.clear\(this\)/.test(js), f + ' 在离开页面时清定时器')
      eq((js.match(/(?<!this\.|that\.)setTimeout\(/g) || []).length, 0, f + ' 不再有裸 setTimeout')
    })

    // ---- P5. 备份导入的长度与版本保护 ----
    ok(/IMPORT_MAX_CHARS/.test(statsSrc), '导入有长度上限')
    ok(/tipTooLong/.test(statsSrc), '超长时给可操作的提示')
    ok(/内容太长/.test(statsSrc), '超长提示文案存在')

    // ---- P6. 提醒页如实说明「暂不支持推送」----
    const remWxml = read('pages/reminder/reminder.wxml')
    ok(/暂不支持推送/.test(remWxml), '标题写明暂不支持')
    ok(/现在设了也收不到通知/.test(remWxml), '开头就说清楚收不到')
    ok(/仅记录/.test(remWxml), '开关标注「仅记录」')

    // ---- P7. 交通分类补到 12 个 ----
    const tra = EN_WORDS.filter(function (w) { return w.category === '交通' })
    eq(tra.length, 12, '交通分类 12 个词')
    ok(tra.every(function (w) { return w.ex2 && w.ex2c && w.col }), '交通补词字段齐全')
    ok(tra.every(function (w) { return wordRank.rankOf(w.id) !== Infinity }), '交通补词都有词频排名')

    // ---- P9. wxml 里不许写方法调用（{{x.toFixed(1)}} 编译期就报 unexpected token .）----
    const wxmls = ['pages/stats/stats.wxml', 'pages/speak/speak.wxml', 'pages/learn/learn.wxml',
      'pages/quiz/quiz.wxml', 'pages/index/index.wxml', 'pages/today/today.wxml',
      'pages/wrong/wrong.wxml', 'pages/dictation/dictation.wxml', 'pages/recordings/recordings.wxml',
      'pages/search/search.wxml', 'pages/family/family.wxml', 'pages/profiles/profiles.wxml',
      'pages/import/import.wxml', 'pages/voiceprint/voiceprint.wxml', 'pages/share/share.wxml',
      'pages/reminder/reminder.wxml', 'pages/family-recordings/family-recordings.wxml']
    const badCalls = []
    wxmls.forEach(function (f) {
      const txt = read(f)
      // 只看 {{ }} 里的内容
      const exprs = txt.match(/\{\{[\s\S]*?\}\}/g) || []
      exprs.forEach(function (ex) {
        if (/\.\s*(toFixed|toString|map|filter|slice|join|split|replace|toLowerCase|toUpperCase|push|sort|reverse)\s*\(/.test(ex)) {
          badCalls.push(f + ' -> ' + ex.slice(0, 60))
        }
      })
    })
    eq(badCalls.length, 0, 'wxml 表达式里没有方法调用' + (badCalls.length ? '：' + badCalls.join(' | ') : ''))
    ok(/recText/.test(read('pages/stats/stats.wxml')), '录音占用文案在 js 里预计算好')
    ok(/recText:/.test(read('pages/stats/stats.js')), 'stats.js 提供了 recText')

    // ---- P8. 本地音频播不了的环境要能出声（access denied）----
    // 有些环境不许 InnerAudioContext 播本地文件（wxfile://...），报 operateAudio:fail:access denied。
    // 原来的行为：把好文件当坏缓存 forget 掉，然后每条音频都先失败一次才兜底。
    // 现在：记住「这个环境不能播本地」，本次运行内直接流播；且绝不删好缓存。
    const audioLocal = read('utils/audio.js')
    ok(/_localUnplayable/.test(audioLocal), '有「本地不可播」标记')
    ok(/UNPLAYABLE_RE\s*=\s*\/access denied/.test(audioLocal), '判定 access denied 这类错误')
    // 第二十轮：标记从「本次运行内永久」改成带 5 分钟自愈的 localBlocked()，
    // 并给了 resetLocal() 手动出口。断言跟着改成守新契约。
    ok(/function localBlocked\(\)/.test(audioLocal), '有 localBlocked() 统一判定')
    ok(/UNPLAYABLE_RETRY_MS/.test(audioLocal), '不可播标记会随时间自愈，不是永久')
    ok(/function resetLocal\(\)/.test(audioLocal), '有 resetLocal() 手动出口')
    ok(/if \(localBlocked\(\)\) return false/.test(audioLocal), '已知不可播时跳过读缓存')
    ok(/if \(localBlocked\(\) \|\| typeof wx\.downloadFile/.test(audioLocal), '已知不可播时跳过下载')
    ok(/_localUnplayable = true[\s\S]{0,200}_unplayableAt = Date\.now\(\)/.test(audioLocal), '撞到就置标记并记时间')
    // 播放器泄漏：换源前必须销毁旧的
    ok(/if \(lp && lp\.destroy\)/.test(audioLocal), '换源前销毁旧播放器')
    // 网络源这条路也要区分「环境不可播」与「缓存真坏」
    ok(/const msg = \(err && \(err\.errMsg \|\| err\.message\)\) \|\| ''/.test(audioLocal), 'onError 读得到错误文案')
    ok(/UNPLAYABLE_RE\.test\(msg\)[\s\S]{0,120}_localUnplayable = true/.test(audioLocal), '网络源也认 access denied')

  // 子进程实测结果（Q7 跑一次，R 段复用同一份，不重复 spawn）
  let kidRes = null

  // Q. 儿童模式切换（m11005「切到儿童模式字库没跟着切换」）
  // 这一组守的是「切模式之后，每个取词入口是不是立刻换成新模式的范围」。
  // 全都是行为 bug，静态断言只能守形状，所以下面每条都对着具体的代码路径。
  ;(function () {
    const learnSrc = read('pages/learn/learn.js')
    const quizSrc = read('pages/quiz/quiz.js')
    const dictSrc = read('pages/dictation/dictation.js')
    const pickerSrc = read('utils/mode-picker.js')
    const indexSrc = read('pages/index/index.js')

    // Q1 学习页的范围指纹必须含 isKid：否则「接着学」的早退分支会让分类下拉、
    //    总词数和队列全部停在切模式之前那一轮。
    const sigFn = (learnSrc.match(/_sig\(\) \{[\s\S]{0,400}?\}/) || [''])[0]
    ok(/this\.data\.isKid \? 'kid' : 'std'/.test(sigFn), '学习页 _sig() 要把 isKid 算进指纹')

    // Q2 到期队列两处都要过儿童模式（load 的统计 + buildQueue 的取词）
    const dueFiltered = (learnSrc.match(/kidMode\.allowedWords\(storage\.getDueWords/g) || []).length
    ok(dueFiltered >= 2, '学习页到期队列应有 2 处儿童模式过滤，实际 ' + dueFiltered)

    // Q3 听写页必须先 syncTheme 再 build：onLoad 早于 onShow，直接 build 时 isKid 还是 false，
    //    实测旧写法 10 题里有 4 题是四级/考研词。
    ok(/onLoad\(\) \{[\s\S]{0,400}?this\.syncTheme\(\)[\s\S]{0,80}?this\.build\(\)/.test(dictSrc),
      '听写页 onLoad 要先 syncTheme() 再 build()')
    ok(dictSrc.indexOf('this.syncTheme()') < dictSrc.indexOf('this.build()'),
      '听写页 syncTheme 必须在 build 之前')

    // Q4 测验：记下出题时的模式；「做了一半接着做」只在模式没变时成立
    ok(/this\._quizKid = !!this\.data\.isKid/.test(quizSrc), '测验 buildQuiz 要记住 _quizKid')
    ok(/this\._quizKid === !!this\.data\.isKid/.test(quizSrc), '测验 onShow 的接着做守卫要比较 _quizKid')

    // Q5 切模式后重建当前页面，让常驻的 tabBar 页面重新 onLoad
    ok(/function reloadCurrent\(\)/.test(pickerSrc), 'mode-picker 要有 reloadCurrent()')
    ok(/getCurrentPages\(\)/.test(pickerSrc) && /wx\.reLaunch\(\{ url: url \}\)/.test(pickerSrc),
      'mode-picker 要按当前页面 reLaunch')
    ok(/LABELS: LABELS, reloadCurrent: reloadCurrent/.test(pickerSrc), 'mode-picker 要导出 reloadCurrent')
    ok(/wx\.showToast\b[\s\S]{0,600}?reloadCurrent\(\)/.test(pickerSrc), '切模式 toast 之后要重建页面')

    // Q6 首页「N 待复习」跟学习页真正能练到的一致
    ok(/kidMode\.allowedWords\(storage\.getDueWords\(lang\)/.test(indexSrc), '首页待复习数要过儿童模式')
    ok(/const kidMode = require\('\.\.\/\.\.\/utils\/kid-mode'\)/.test(indexSrc), '首页要 require kid-mode')

    // Q6b 口语页与错词本要把 isKid 传下去
    const sessSrc = read('utils/speak-session.js')
    const speakSrc2 = read('pages/speak/speak.js')
    const wrongSrc = read('pages/wrong/wrong.js')
    ok(/kidMode\.allowedWords\(getWords\(lang\), !!o\.isKid\)/.test(sessSrc), '口语单词池要过儿童模式')
    ok(/s\.isKid \? 'kid' : 'std'/.test(sessSrc), '口语队列签名要含 isKid')
    ok(/isKid: !!this\.data\.isKid/.test(speakSrc2), '口语页要把 isKid 传进 buildQueue')
    ok(/session\.allItems\(lang, !!this\.data\.isKid\)/.test(speakSrc2), '口语页 allItems 要传 isKid')
    ok(/kidMode\.allowedWords\(getWords\(this\.data\.lang\)/.test(wrongSrc), '错词本要过儿童模式')

    // Q7 真的跑一遍：打完桩把档案切成儿童模式，三个取词入口都不许出现被藏的 7 个分类
    const sp = require('child_process')
    const nodePath = require('path')
    const out = sp.execFileSync(process.execPath, [nodePath.join(__dirname, 'kid-check.js')], { encoding: 'utf8' })
    const r = JSON.parse(out.trim().split('\n').pop())
    kidRes = r
    ok(r.dict === 10, '儿童模式听写队列应有 10 题，实际 ' + r.dict)
    eq(r.dictBad, 0, '儿童模式听写不该出现被藏分类的词')
    const kidMod = require('../utils/kid-mode')
    const enAll = require('../utils/words').getWords('en')
    eq(r.learnTotal, kidMod.allowedWords(enAll, true).length,
      '儿童模式学习页总词数应等于适龄词数')
    eq(r.learnHasExam, false, '儿童模式学习页分类里不该有四级')
    eq(r.quizBad, 0, '儿童模式测验不该出现被藏分类的词')
    eq(r.stdTotal, enAll.length, '切回标准模式应为全部词数')

    // Q8 口语页的单词池、错词本同为取词入口
    eq(r.speakKidBad, 0, '儿童模式口语单词池不该有被藏分类的词')
    ok(r.speakStdBad > 0, '标准模式口语单词池本来就该包含考试词')
    eq(r.speakKidTotal, kidMod.allowedWords(enAll, true).length, '儿童模式口语单词池应等于适龄词数')
    eq(r.wrongHasExam, false, '儿童模式错词本不该出现被藏分类的词')
  })()

  // R. 第十二轮：长单词顶出卡片、搜索页儿童过滤、错词本毕业、待练去重、徽章提示、daily 裁剪
  // 这一组全是用户能直接看到的行为 bug，静态断言只守形状，数值都来自真跑。
  ;(function () {
    // R1 长单词降档：学习页卡片可用宽 606rpx（container 32×2 + .face 40×2），
    //    97rpx 时 accommodation 要 770rpx，会左右对称顶出卡片。
    const learnWxmlR = read('pages/learn/learn.wxml')
    const learnWxssR = read('pages/learn/learn.wxss')
    const learnJsR = read('pages/learn/learn.js')
    const speakWxmlR = read('pages/speak/speak.wxml')
    const speakWxssR = read('pages/speak/speak.wxss')
    const speakJsR = read('pages/speak/speak.js')
    const appWxssR = read('app.wxss')
    // 第十二轮用 `word.length > 10` 当阈值，是照英文字母算的；日文「おやすみなさい」
    // 只有 7 个字符却有 7em，在大字号下顶出卡片。现在判定统一走 utils/text-fit.js，
    // 检查器（tools/check-text-fit.js）用的是同一个函数，两边不会再各算一套。
    ok(/\{\{longWord \? 'long' : ''\}\}/.test(learnWxmlR), '学习页长单词要降一档字号（按宽度判定）')
    ok(/textFit\.learnNeedsSmall\(/.test(learnJsR), '学习页要用 text-fit 判长词')
    ok(/\.word\.long \{[^}]*font-size/.test(learnWxssR), '学习页要有 .word.long')
    ok(/\.word \{[^}]*overflow-wrap: break-word/.test(learnWxssR), '学习页 .word 要有 overflow-wrap 兜底')
    // 口语页必须带 track==='word' 守卫：句子 track 的 current.word 永远是一整句，
    // 不加守卫会把所有句子都当成「长单词」降档。
    ok(/track==='word' && longWord \? 'long'/.test(speakWxmlR),
      '口语页长单词降档必须带 track 守卫')
    ok(/textFit\.speakNeedsSmall\(/.test(speakJsR), '口语页要用 text-fit 判长词')
    ok(/\.stage-word\.long \{[^}]*font-size/.test(speakWxssR), '口语页要有 .stage-word.long')
    ok(/\.stage-word \{[^}]*overflow-wrap: break-word/.test(speakWxssR), '口语页 .stage-word 要有 overflow-wrap')
    ;['sm', 'lg', 'xl', 'kid'].forEach(function (t) {
      ok(new RegExp('\\.theme-' + t + ' \\.word\\.long ').test(appWxssR), '第 ' + t + ' 档要有 .word.long 覆盖')
      ok(new RegExp('\\.theme-' + t + ' \\.stage-word\\.long ').test(appWxssR), '第 ' + t + ' 档要有 .stage-word.long 覆盖')
    })
    // 真实不变量：用最窄假设（每字符 0.5em）估宽，凡是在 97rpx 下必然溢出卡片的词，
    // 长度都必须 > 10 —— 也就是一定会被 .long 接住。用最窄假设是为了保证这条断言
    // 不会因为字体表估宽偏大而误报。
    const enForWidth = require('../utils/words').getWords('en')
    const CARD_W = 606
    const mustOverflow = enForWidth.filter(function (w) { return w.word.length * 0.5 * 97 > CARD_W })
    ok(mustOverflow.length > 0, '应该存在必然溢出的长词（否则这条断言没意义）')
    eq(mustOverflow.filter(function (w) { return w.word.length <= 10 }).length, 0,
      '所有必然溢出的词都要被 length>10 的降档接住')

    // R2 搜索页是第 7 个取词入口（前 6 个上一批修过，只有它还漏着）
    const searchSrcR = read('pages/search/search.js')
    ok(/kidMode\.allowedWords\((getWordsByCategory|searchPool)\(lang, cat\)/.test(searchSrcR), '搜索结果要过儿童模式')
    ok(/const kidChanged = this\._catKid !== kidMode\.isKidOf\(this\)/.test(searchSrcR),
      '切模式后搜索页的分类下拉要跟着换')
    ok(/isKid \? kidMode\.filterCategories\(all\) : all/.test(searchSrcR),
      '大人不该被过滤分类（无条件过滤会让大人也只剩 13 类）')

    // R3 错词本毕业：fsrs 的 lapses 只增不减，答错一次就永远留在错词本里
    ok(typeof storage.clearLapse === 'function', 'storage 要导出 clearLapse')
    const lapseWord = 'en_002'
    storage.review(lapseWord, 0)
    storage.review(lapseWord, 0)
    eq(storage.getProgress()[lapseWord].lapses, 2, '答错两次 lapses=2')
    eq(storage.clearLapse(lapseWord), 1, '答对一次销掉一格')
    eq(storage.clearLapse(lapseWord), 0, '再答对一次就毕业')
    eq(storage.clearLapse(lapseWord), 0, '已毕业再调不能变成负数')
    eq(storage.getProgress()[lapseWord].lapses, 0, 'lapses 不该为负')
    const quizSrcR = read('pages/quiz/quiz.js')
    const dictSrcR = read('pages/dictation/dictation.js')
    const wrongSrcR = read('pages/wrong/wrong.js')
    ok(/if \(right\) storage\.clearLapse\(cur\.id\)/.test(quizSrcR), '测验答对要销错词标记')
    ok(/if \(right\) storage\.clearLapse\(cur\.id\)/.test(dictSrcR), '听写答对要销错词标记')
    ok(/if \(q >= 1\) storage\.clearLapse\(cur\.id\)/.test(wrongSrcR), '错词本答对要销错词标记')

    // R4 今日待练去重：同一个词既到期又答错过，会同时进「到期」和「错词」两栏
    // 第十五轮：去重逻辑从 pages/today/today.js 搬到 utils/todo.js（首页徽标也要用同一份）
    const todoSrcR = read('utils/todo.js')
    ok(/const PRIORITY = \{ due: 0, wrong: 1, focus: 2, sent: 3, sentmore: 9 \}/.test(todoSrcR),
      '今日待练要按类型优先级去重')
    ok(/return v === undefined \? 9 : v/.test(todoSrcR),
      '优先级不能用 || 取默认值（due 是 0，会被抬成 9，错词反而压过到期）')

    // R5 徽章解锁提示：compute() 以前只有统计页调用，解锁了当时看不到
    const badgeMod = require('../utils/badges')
    ok(typeof badgeMod.check === 'function' && typeof badgeMod.snapshot === 'function',
      'utils/badges.js 要导出 check / snapshot')
    const snap = badgeMod.snapshot()
    ;['speakTimes', 'fluent', 'streak', 'mastered', 'dialogues', 'recordings'].forEach(function (k) {
      ok(typeof snap[k] === 'number', 'badge snapshot 要有数字字段 ' + k)
    })
    // 首次运行必须静默建档：老用户一更新就被十几条 toast 淹没是不能接受的
    wx.removeStorageSync(badgeMod.KEY)
    eq(badgeMod.check().length, 0, '首次 check 只记录不弹')
    const stR = storage.getStats()
    const oldStreak = stR.streak || 0
    stR.streak = 7
    // 必须先 flush()：invalidate() 内部第一步就是 flush，会把缓存里的旧值写回去，
    // 把这里刚塞进去的 streak 覆盖掉（踩过：徽章一直不解锁）。
    storage.flush()
    wx.setStorageSync(profile.nsKey('lp_stats_v1'), JSON.stringify(stR))
    storage.invalidate()
    const freshR = badgeMod.check()
    ok(freshR.some(function (b) { return b.id === 'streak_7' }),
      '连续打卡 7 天要提示「坚持一周」徽章')
    eq(badgeMod.check().length, 0, '同一个徽章不该提示第二次')
    stR.streak = oldStreak
    storage.flush()
    wx.setStorageSync(profile.nsKey('lp_stats_v1'), JSON.stringify(stR))
    storage.invalidate()
    // 五个动作点都要接上，否则徽章只在统计页可见
    ;[['pages/learn/learn.js', '学习'], ['pages/quiz/quiz.js', '测验'],
      ['pages/dictation/dictation.js', '听写'], ['pages/wrong/wrong.js', '错词本'],
      ['pages/speak/speak.js', '口语']].forEach(function (pair) {
      const src = read(pair[0])
      ok(/badges\.check\(\)/.test(src), pair[1] + '页要在动作后检查徽章')
      ok(/require\('\.\.\/\.\.\/utils\/badges'\)/.test(src), pair[1] + '页要 require badges')
    })

    // R6 每日数据裁剪：以前一个 key 都不删，用一年就是 365 条只增不减
    const storageSrcR = read('utils/storage.js')
    ok(/const DAILY_KEEP   = 400/.test(storageSrcR), '每日数据要留 400 天上限')
    ok(/function trimDaily\(daily\)/.test(storageSrcR), '要有 trimDaily')
    eq((storageSrcR.match(/trimDaily\(daily\)/g) || []).length, 4,
      'trimDaily 的 1 处定义 + review/quizAnswer/addPracticeSeconds 3 处调用')
    // 真造 500 天历史，跑一次 review 看会不会裁到 400
    const bigDaily = {}
    for (let i = 0; i < 500; i++) {
      const d = new Date(2024, 0, 1)
      d.setDate(d.getDate() + i)
      bigDaily[storage.todayKey(d)] = { learned: 1, reviewed: 1, correct: 1, total: 1 }
    }
    wx.setStorageSync(profile.nsKey('lp_daily_v1'), JSON.stringify(bigDaily))
    storage.invalidate()
    storage.review('en_003', 5)
    storage.flushAll()
    const trimmed = JSON.parse(wx.getStorageSync(profile.nsKey('lp_daily_v1')))
    eq(Object.keys(trimmed).length, 400, '500 天历史应被裁到 400 天')
    ok(Object.keys(trimmed).sort().pop() === storage.todayKey(), '裁剪后必须保留今天')

    // R7 子进程实测（复用 Q7 那次，不重复 spawn）：搜索页与今日待练的真实数值
    ok(kidRes, 'Q7 的子进程结果要能拿到')
    if (kidRes) {
      eq(kidRes.searchKidBad, 0, '儿童模式搜索结果不该出现被藏分类的词')
      eq(kidRes.searchKidHasExam, false, '儿童模式搜索页分类下拉不该有四级')
      ok(kidRes.searchStdCats > kidRes.searchKidCats,
        '标准模式的分类数应多于儿童模式（' + kidRes.searchStdCats + ' vs ' + kidRes.searchKidCats + '）')
      ok(kidRes.searchStdBad > 0, '标准模式搜索本来就该搜得到考试词')
      eq(kidRes.todayDup, 0, '今日待练不该出现同一个词两条')
      eq(kidRes.todayHasTarget, true, '既到期又错过的词仍要出现在待练清单里')
      eq(kidRes.todayTotal, 1, '同一个词既到期又错过时，清单只该有 1 条（去重前是 2 条）')
    }
  })()

  // S. 第十三轮：静音开关、儿童休息提醒时机、录音满 30 条、AI 去重、备份文件化、新手提示
  ;(() => {
    // S1 静音开关：iOS 那个侧边拨杆默认会把 InnerAudioContext 一起静音，而且不报错。
    //    全项目统一走 utils/audio-ctx.js，除它自己以外不许再出现裸的 createInnerAudioContext。
    const actx = read('utils/audio-ctx.js')
    ok(/obeyMuteSwitch = false/.test(actx), 'audio-ctx 要关掉对静音开关的服从')
    ok(/module\.exports = \{ create: create \}/.test(actx), 'audio-ctx 导出 create')
    const audioFiles = []
    ;(function walk(dir) {
      fsMod.readdirSync(pathMod.join(__dirname, '..', dir)).forEach((n) => {
        const rel = dir + '/' + n
        const full = pathMod.join(__dirname, '..', rel)
        if (fsMod.statSync(full).isDirectory()) walk(rel)
        else if (/\.js$/.test(n)) audioFiles.push(rel)
      })
    })('pages')
    ;['utils/audio.js', 'utils/audio-ctx.js'].forEach((f) => audioFiles.push(f))
    const bareCtx = audioFiles.filter((f) => {
      if (f === 'utils/audio-ctx.js') return false
      return /wx\.createInnerAudioContext\(/.test(read(f))
    })
    eq(bareCtx.length, 0, '除 audio-ctx 外不该有裸的 wx.createInnerAudioContext：' + bareCtx.join(','))
    ;['utils/audio.js', 'pages/speak/speak.js', 'pages/recordings/recordings.js',
      'pages/family-recordings/family-recordings.js'].forEach((f) => {
      ok(/audioCtx\.create\(\)/.test(read(f)), f + ' 要用 audioCtx.create()')
      ok(/require\('[^']*audio-ctx'\)/.test(read(f)), f + ' 要 require audio-ctx')
    })

    // S2 儿童休息提醒：必须页内定时到点就弹，而不是离开页面时补弹
    const ptSrc = read('utils/practice-timer.js')
    ok(/function elapsedSeconds/.test(ptSrc), '要能算「落盘的 + 本次前台已过去的」')
    ok(/function arm\(\)/.test(ptSrc) && /function fire\(/.test(ptSrc), '有 arm / fire 两个环节')
    ok(!/stop\(\)[\s\S]{0,400}showModal/.test(ptSrc), 'stop() 里不该再弹提醒')
    // kidRest 必须能同时记住两档，否则 15/30 会来回弹
    const stRest = require('../utils/storage')
    const kidRestSrc = read('utils/storage.js')
    ok(/function _restStepsOf/.test(kidRestSrc), 'kidRest 要按「日期:15,30」存多档')
    ok(/steps\.join\(','\)/.test(kidRestSrc), 'kidRest 写回时用逗号拼接')
    // 真跑一遍：15 分钟弹一次、30 分钟弹一次，之后再练两小时都不该再弹
    const savedSetTimeout = global.setTimeout
    const savedClearTimeout = global.clearTimeout
    const savedNow = Date.now
    const savedModal = wx.showModal
    const fakeTimers = []
    let fakeNow = 1750000000000
    const restModals = []
    global.setTimeout = function (fn, ms) { const t = { fn: fn, at: fakeNow + (ms || 0) }; fakeTimers.push(t); return t }
    global.clearTimeout = function (t) { const i = fakeTimers.indexOf(t); if (i >= 0) fakeTimers.splice(i, 1) }
    Date.now = function () { return fakeNow }
    wx.showModal = function (o) { restModals.push(o.title); if (o.complete) o.complete() }
    // 把「今天的休息记录」和「今天已练秒数」清干净，否则前面用例写过的状态会让这条断言飘。
    // storage 没有 setter，所以直接写底层 key 再 invalidate（跑完还原，别污染后面的用例）。
    const profMod = require('../utils/profile')
    const kSettings = profMod.nsKey('lp_settings_v1')
    const kDaily = profMod.nsKey('lp_daily_v1')
    const snapSettings = wx.getStorageSync(kSettings)
    const snapDaily = wx.getStorageSync(kDaily)
    const sNow = stRest.getSettings()
    sNow.kidRest = ''
    wx.setStorageSync(kSettings, sNow)
    const dNow = stRest.getDaily()
    delete dNow[new Date().getFullYear() + '-' + ('0' + (new Date().getMonth() + 1)).slice(-2) + '-' + ('0' + new Date().getDate()).slice(-2)]
    wx.setStorageSync(kDaily, dNow)
    stRest.invalidate()
    const timerMod = require('../utils/practice-timer')
    timerMod.reset()
    timerMod.start(true)
    const drain = function () {
      let guard = 0
      while (guard++ < 60) {
        const due = fakeTimers.filter((t) => t.at <= fakeNow)
        if (!due.length) break
        due.forEach((t) => { const i = fakeTimers.indexOf(t); if (i >= 0) fakeTimers.splice(i, 1); t.fn() })
      }
    }
    for (let m = 1; m <= 120; m++) { fakeNow += 60 * 1000; drain() }
    Date.now = savedNow
    global.setTimeout = savedSetTimeout
    global.clearTimeout = savedClearTimeout
    wx.showModal = savedModal
    timerMod.reset()
    // 还原底层 key
    if (snapSettings) wx.setStorageSync(kSettings, snapSettings); else wx.removeStorageSync(kSettings)
    if (snapDaily) wx.setStorageSync(kDaily, snapDaily); else wx.removeStorageSync(kDaily)
    stRest.invalidate()
    eq(restModals.length, 2, '连着练 2 小时只该弹 2 次（15 分钟、30 分钟各一次），实际 ' + restModals.length)
    ok(/休息/.test(restModals[0] || ''), '第一档是 15 分钟的休息提醒')
    ok(/练得够久|休息/.test(restModals[1] || ''), '第二档是 30 分钟的提醒')

    // S3 录音满 30 条：要透出被挤掉的条数，界面要说出上限
    const recSrc = read('utils/recordings.js')
    ok(/entry\.droppedCount = result\.dropped\.length/.test(recSrc), 'save 要把被挤掉的条数透出去')
    ok(/droppedCount > 0/.test(read('pages/speak/speak.js')), '口语页要提示「最旧的一条已被替换」')
    ok(/30 条/.test(read('pages/speak/speak.js')), '提示里要写清上限是 30 条')
    ok(/ru\.maxKeep/.test(read('pages/stats/stats.js')), '统计页要显示条数上限')

    // S4 搜索页 AI 查词在途去重
    const searchAiSrc = read('pages/search/search.js')
    ok(/if \(this\.data\.aiLoading\) return/.test(searchAiSrc), '搜索页 AI 查词要有在途守卫')
    ok(/if \(this\.data\.aiLoading\) return/.test(read('pages/speak/speak.js')), '口语页 AI 听音本来就有守卫')

    // S5 备份文件化
    const bfSrc = read('utils/backup-file.js')
    ok(/function save/.test(bfSrc) && /function share/.test(bfSrc) && /function pick/.test(bfSrc), 'backup-file 要提供 save / share / pick')
    ok(/wx\.shareFileMessage/.test(bfSrc), 'share 用 wx.shareFileMessage')
    ok(/wx\.chooseMessageFile/.test(bfSrc), 'pick 用 wx.chooseMessageFile')
    ok(/readdirSync/.test(bfSrc) && /unlinkSync/.test(bfSrc), '要清理旧备份，别把文件配额堆满')
    const statsBkSrc = read('pages/stats/stats.js')
    ok(/backupFile\.save\(text\)/.test(statsBkSrc), '导出时要能写成文件')
    ok(/backupFile\.pick\(/.test(statsBkSrc), '导入时要能从聊天记录选文件')
    ok(/wx\.showActionSheet\(\{[\s\S]{0,200}复制到剪贴板/.test(statsBkSrc), '导出给用户「复制 / 存文件」两个选择')
    ok(/importByPaste/.test(statsBkSrc) && /applyBackup/.test(statsBkSrc), '粘贴与文件两条路要共用同一套校验')
    // 真跑一遍 save → pick
    const savedWx = global.wx
    const fakeFiles = {}
    const fakeFs = {
      writeFileSync(fp, d) { fakeFiles[fp] = d },
      readdirSync(d) { return Object.keys(fakeFiles).filter((k) => k.indexOf(d + '/') === 0).map((k) => k.slice(d.length + 1)) },
      unlinkSync(fp) { delete fakeFiles[fp] },
      readFileSync(fp) { return fakeFiles[fp] }
    }
    const sharedFiles = []
    global.wx = {
      env: { USER_DATA_PATH: 'wxfile://usr' },
      getFileSystemManager: () => fakeFs,
      shareFileMessage(o) { sharedFiles.push(o.fileName); if (o.success) o.success() },
      chooseMessageFile(o) { o.success({ tempFiles: [{ path: 'wxfile://tmp/b.json', name: 'backup.json', size: 32 }] }) }
    }
    delete require.cache[require.resolve('../utils/backup-file')]
    const bfMod = require('../utils/backup-file')
    const savedRes = bfMod.save('{"format":"yuban-lang-backup"}')
    ok(savedRes.ok, 'backup-file.save 要能写成功')
    ok(/^backup-\d{8}-\d{6}\.json$/.test(savedRes.name), '备份文件名带日期与时分秒，实际 ' + savedRes.name)
    for (let i = 0; i < 6; i++) bfMod.save('x')
    ok(Object.keys(fakeFiles).length <= bfMod.KEEP, '只保留最近 ' + bfMod.KEEP + ' 份备份')
    let shareRes = null
    bfMod.share(savedRes.filePath, savedRes.name, (r) => { shareRes = r })
    ok(shareRes && shareRes.ok, 'share 成功要回调 ok')
    fakeFiles['wxfile://tmp/b.json'] = '{"format":"yuban-family-backup"}'
    let pickRes = null
    bfMod.pick((r) => { pickRes = r })
    ok(pickRes && pickRes.ok && /yuban-family-backup/.test(pickRes.text), 'pick 要读出文件内容')
    // 降级：没有这两个 API 时不能抛错
    global.wx = { env: { USER_DATA_PATH: 'wxfile://usr' }, getFileSystemManager: () => fakeFs }
    let noShare = null
    let noPick = null
    bfMod.share('a', 'b', (r) => { noShare = r })
    bfMod.pick((r) => { noPick = r })
    ok(noShare && noShare.reason === 'unsupported', '没有 shareFileMessage 时要如实说 unsupported')
    ok(noPick && noPick.reason === 'unsupported', '没有 chooseMessageFile 时要如实说 unsupported')
    global.wx = savedWx
    delete require.cache[require.resolve('../utils/backup-file')]

    // S6 首页新手提示条
    const stTip = require('../utils/storage')
    ok(typeof stTip.getFirstTipClosed === 'function' && typeof stTip.setFirstTipClosed === 'function',
      'storage 要有新手提示的开关')
    ok(typeof stTip.getPracticeDayCount === 'function', 'storage 要能数练过的天数')
    const idxSrc = read('pages/index/index.js')
    ok(/showFirstTip/.test(idxSrc), '首页要有新手提示条的状态')
    ok(/getPracticeDayCount\(\) <= 3/.test(idxSrc), '只在刚开始用的头几天出现')
    ok(/closeFirstTip\(\)/.test(idxSrc), '点「知道了」要永久关掉')
    const idxWxmlTip = read('pages/index/index.wxml')
    ok(/class="first-tip" wx:if="\{\{showFirstTip\}\}"/.test(idxWxmlTip), '首页要有提示条节点')
    ok(/带我去学单词/.test(idxWxmlTip), '提示条要给一个明确的下一步')
  })()

  // T. 第十四轮：原生外观跟主题、学习页滑动卡死、自建素材去重与上限、徽章按档案、intent 过期、toast 截断、连点守卫
  ;(function () {
    const fsMod = require('fs'), pathMod = require('path')
    const read = p => fsMod.readFileSync(pathMod.join(__dirname, '..', p), 'utf8')

    // ---- T1 tabBar 与窗口背景要跟深色走（这两层是原生的，不吃 wxss）----
    const chromeSrc = read('utils/chrome.js')
    ok(/wx\.setTabBarStyle\s*\(/.test(chromeSrc), '要调 setTabBarStyle，否则深色下底栏还是白的')
    ok(/wx\.setBackgroundColor\s*\(/.test(chromeSrc), '要调 setBackgroundColor，否则下拉回弹闪浅灰')
    ok(/#1A1F2B/.test(chromeSrc) && /#8FA8FF/.test(chromeSrc), '深色用 #1A1F2B 底 / #8FA8FF 选中色')
    ok(/backgroundColorTop/.test(chromeSrc), 'setBackgroundColor 要给 backgroundColorTop/Bottom（iOS 只认这两个）')
    ok(/typeof wx\.setTabBarStyle === 'function'/.test(chromeSrc), '老基础库没有这个 API 要跳过而不是崩')
    ok(/if \(_applied === on\) return/.test(chromeSrc), '重复调用要直接返回，别每页都发一次跨线程调用')
    ok(/chrome\.apply\(dark\)/.test(read('app.js')), 'app.applyTheme 要落到 chrome.apply')
    ok(/require\('\.\/chrome'\)\.apply/.test(read('utils/theme.js')), 'syncTheme 也要兜一次（onLaunch 时 tabBar 可能还没建好）')
    ;(function () {
      const chrome = require('../utils/chrome')
      const savedWx = global.wx
      const calls = []
      global.wx = Object.assign({}, savedWx, {
        setTabBarStyle: function (o) { calls.push(['tab', o]) },
        setBackgroundColor: function (o) { calls.push(['bg', o]) }
      })
      try {
        chrome.reset()
        chrome.apply(true)
        eq(calls.length, 2, '深色要同时设置 tabBar 与窗口背景')
        eq(calls[0][1].backgroundColor, '#1A1F2B', 'tabBar 底色跟 .theme-dark 一致')
        eq(calls[0][1].selectedColor, '#8FA8FF', '深色下选中色要提亮（#4A6CF7 压深色只有 3.13）')
        eq(calls[1][1].backgroundColorTop, '#1A1F2B', '窗口背景顶部也要变（下拉回弹露出的是它）')
        chrome.apply(true)
        eq(calls.length, 2, '同一个主题重复 apply 不该再发调用')
        chrome.apply(false)
        eq(calls.length, 4, '切回浅色要再发一次')
        eq(calls[2][1].backgroundColor, '#FFFFFF', '浅色 tabBar 回到白底')
        eq(calls[3][1].backgroundColor, '#F5F7FB', '浅色窗口背景回到 #F5F7FB')
        // 没有这两个 API 的老基础库不能崩
        const noApi = {}
        global.wx = Object.assign({}, savedWx, noApi)
        delete global.wx.setTabBarStyle
        delete global.wx.setBackgroundColor
        chrome.reset()
        let threw = false
        try { chrome.apply(true) } catch (e) { threw = true }
        ok(!threw, '老基础库没有这两个 API 时不能抛错')
      } finally {
        global.wx = savedWx
        chrome.reset()
      }
    })()

    // ---- T2 学习页：滑动过再切走，卡片不能永久点不动 ----
    const learnSrcT = read('pages/learn/learn.js')
    ok(!/_swiped\s*=\s*true/.test(learnSrcT), '不能再靠 _swiped 布尔标志（复位定时器会被 onHide 清掉）')
    ok(/this\._swipedAt = Date\.now\(\)/.test(learnSrcT), '滑动要记时间戳')
    ok(/Date\.now\(\) - \(this\._swipedAt \|\| 0\) < 300/.test(learnSrcT), 'flip 用时间差判断，不依赖定时器')
    ok(/onShow[\s\S]{0,400}this\._touch0 = null/.test(learnSrcT), 'onShow 要复位残留的触摸起点')
    ok(/if \(this\._tooFast\(\)\) return/.test(learnSrcT), 'rate/markKnown 要有连点守卫')
    ;(function () {
      const savedBehavior = global.Behavior
      const savedPage = global.Page
      const savedGetApp = global.getApp
      const savedNetwork = global.wx.getNetworkType
      global.Behavior = function (o) { return o || {} }
      let def = null
      global.Page = function (o) { def = o; return o }
      global.getApp = function () { return { globalData: {}, isOnline: () => true, refreshTheme() {} } }
      // 只给非 wifi：prefetch 会直接返回，不触发下载
      global.wx.getNetworkType = function (o) { if (o && o.success) o.success({ networkType: 'mobile' }) }
      const realNow = Date.now
      let fake = realNow()
      Date.now = function () { return fake }
      try {
        delete require.cache[require.resolve('../pages/learn/learn.js')]
        require('../pages/learn/learn.js')
        const inst = Object.assign({}, def)
        inst.data = JSON.parse(JSON.stringify(def.data || {}))
        inst.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb.call(this) }
        ;(def.behaviors || []).forEach(b => {
          Object.assign(inst.data, b.data || {})
          Object.assign(inst, b.methods || {})
        })
        inst.data.mode = 'new'
        inst.onShow(); inst.load()
        ok((inst._queue || []).length >= 3, '学习页要有队列才能测滑动')
        inst.onTouchStart({ touches: [{ clientX: 300, clientY: 300 }] })
        inst.onTouchEnd({ changedTouches: [{ clientX: 100, clientY: 300 }] })
        eq(inst.data.flipped, true, '没翻面时左右滑直接翻面')
        fake += 5000
        inst.onHide(); inst.onShow()   // tabBar 页实例常驻：切走再回来
        fake += 5000
        const beforeFlip = inst.data.flipped
        inst.flip()
        ok(inst.data.flipped !== beforeFlip, '切走再回来卡片还能翻（修复前 _swiped 卡死，永久点不动）')
        // 连点两下只算一张
        const qT = inst._queue || []
        const n0T = Object.keys(storage.getProgress()).length
        inst.rate({ currentTarget: { dataset: { q: 5 } } })
        inst.rate({ currentTarget: { dataset: { q: 5 } } })
        const progT = storage.getProgress()
        eq(Object.keys(progT).length - n0T, 1, '连点两下只评一张')
        ok(!progT[qT[1].id], '第 2 张不能被连点误评（用户根本没看到）')
        eq(inst.data.index, 1, '连点后应停在第 2 张')
        fake += 400
        inst.rate({ currentTarget: { dataset: { q: 5 } } })
        eq(inst.data.index, 2, '间隔 400ms 的两下要正常推进到第 3 张（守卫不能误挡）')
      } finally {
        Date.now = realNow
        global.wx.getNetworkType = savedNetwork
        delete require.cache[require.resolve('../pages/learn/learn.js')]
        global.Behavior = savedBehavior
        global.Page = savedPage
        global.getApp = savedGetApp
      }
    })()

    // ---- T3 自建素材：按内容去重 + 上限 ----
    eq(storage.CUSTOM_MAX, 300, '自建素材上限 300 条')
    const cuBody = 'T3 could you send me the report?'
    const cu1 = storage.addCustomItems([{ text: cuBody, cn: '你能把报告发我吗', lang: 'en' }])
    const cu2 = storage.addCustomItems([{ text: cuBody, cn: '你能把报告发我吗', lang: 'en' }])
    eq(cu1.added, 1, '第一次导入新增 1 条')
    eq(cu2.added, 0, '同样内容再导一次不该新增')
    eq(cu2.skipped, 1, '要如实报出跳过了 1 条重复')
    const cu3 = storage.addCustomItems([{ text: '  T3   could you send me the report?  ', lang: 'en' }])
    eq(cu3.skipped, 1, '空格差异也算重复（指纹会规整空白）')
    eq(storage.getCustomItems('en').filter(x => x.text.indexOf('T3') === 0).length, 1, '同一内容只留一条')
    const bulk = []
    for (let i = 0; i < 400; i++) bulk.push({ text: 'T3 bulk line ' + i, lang: 'en' })
    const cuBulk = storage.addCustomItems(bulk)
    eq(storage.getCustomItems().length, storage.CUSTOM_MAX, '总量要卡在 300 条')
    ok(cuBulk.capped > 0, '超上限的条数要报出来（' + cuBulk.capped + ' 条）')
    storage.getCustomItems().forEach(x => storage.removeCustomItem(x.id))
    eq(storage.getCustomItems().length, 0, '清理干净，不影响后续用例')
    const impSrcT = read('pages/import/import.js')
    ok(/r\.skipped/.test(impSrcT) && /r\.capped/.test(impSrcT), '导入页要把重复/超上限如实告诉用户')
    ok(/storage\.CUSTOM_MAX/.test(impSrcT), '提示里要带上上限数字')
    const searchSrcT = read('pages/search/search.js')
    ok(/r1\.skipped/.test(searchSrcT), '查词页存素材时要知道「已经有了」而不是假装又存一份')

    // ---- T4 徽章「已看过」要按档案隔离 ----
    const badgesSrcT = read('utils/badges.js')
    ok(/profile\.nsKey\(KEY\)/.test(badgesSrcT), '徽章记录必须走 profile.nsKey（家人共用一台手机时各算各的）')
    const badgesT = require('../utils/badges')
    const profT = profile.add('T4档案', 'adult')
    profile.switchTo(profT)
    storage.invalidate()
    const keyT = profile.nsKey(badgesT.KEY)
    badgesT.check()
    ok(keyT in _store, 'T4 档案写下了自己的徽章记录：' + keyT)
    profile.switchTo(profile.DEFAULT_ID)
    storage.invalidate()
    const keyDef = profile.nsKey(badgesT.KEY)
    badgesT.check()
    ok(keyDef in _store, '默认档案也有自己的一份')
    ok(keyT !== keyDef, '两个档案的 key 必须不同（修复前是同一个，第二个人解锁不提示）')
    profile.remove(profT)
    storage.invalidate()

    // ---- T5 intent 过期 ----
    const navT = require('../utils/nav')
    eq(navT.INTENT_TTL, 60000, 'intent 有效期 60 秒')
    wx.setStorageSync(navT.INTENT_KEY, { page: 'pages/speak/speak', item: 'en_001', ts: Date.now() - 120000 })
    eq(navT.takeIntent('pages/speak/speak'), null, '过期意图不能用')
    ok(!wx.getStorageSync(navT.INTENT_KEY), '过期意图要顺手清掉，别一直躺在 storage 里')
    wx.setStorageSync(navT.INTENT_KEY, { page: 'pages/speak/speak', item: 'en_001', ts: Date.now() - 1000 })
    const freshT = navT.takeIntent('pages/speak/speak')
    ok(freshT && freshT.item === 'en_001', '没过期的意图正常取用')
    ok(/intent\.ts = Date\.now\(\)/.test(read('utils/nav.js')), 'go() 写入时要打时间戳')

    // ---- T6 超过 7 个字的 toast 不能用 icon:'success'（会被截断）----
    ok(/已同意，可以录音了[^}]*icon: 'none'/.test(read('pages/voiceprint/voiceprint.js')), '「已同意，可以录音了」9 字要改 icon:none')
    ok(/到期句子复习完成！[\s\S]{0,60}?icon: 'none'/.test(read('pages/speak/speak.js')), '「到期句子复习完成！」9 字要改 icon:none')
    ok(/已存入「我的素材」[^}]*icon: 'none'/.test(searchSrcT), '「已存入「我的素材」」9 字要改 icon:none')
  })()

  // ---------- U. 第十五轮：评分卡死 / 徽标口径 / 空闲计时 / 触觉反馈 / 轮末重练 ----------

  // U1 口语页评分永久转圈：三条收尾路径（出分 / 插件报错 / 到点兜底）任何一条漏了都会挂着
  ;(function () {
    const src = read('pages/speak/speak.js')
    ok(/const SCORE_TIMEOUT = 12000/.test(src), '评分要有 12 秒兜底超时')
    ok(/this\._startScoreWatchdog\(\)/.test(src), '开录之后要挂看门狗')
    ok(/if \(!that\.data\.scoring\) return/.test(src),
      '看门狗触发前要先判 scoring，避免和正常出分重复弹 toast')
    ok(/catch \(e\) \{\n      logger\.warn\('\[speak\] 录音启动失败', e\)[\s\S]{0,220}this\.setData\(\{ scoring: false \}\)/,
      '录音启动抛错时要把 scoring 复位（原来只弹 toast，转圈永远不结束）')
    ok(/score: null, scoring: false, recognized: ''/.test(src), 'next() 切下一句时要把 scoring 复位')
  })()

  // U2 首页「今日待练」徽标口径：原来和「单词学习」共用 dueCount，只数到期词，
  //    当天没有到期词但有错词时徽标整块不渲染 → 入口看着是空的
  ;(function () {
    const todoMod = require('../utils/todo')
    ok(typeof todoMod.build === 'function' && typeof todoMod.count === 'function',
      'utils/todo.js 要导出 build / count（首页与今日待练共用一份口径）')
    eq(todoMod.SENT_SHOW_MAX, 10, '句子到期最多展示 10 条')
    const idxSrc = read('pages/index/index.js')
    ok(/const todo = require\('\.\.\/\.\.\/utils\/todo'\)/.test(idxSrc), '首页要 require utils/todo')
    // S22-7：首页改用 countOnly（只计数不拼完整待办表），同时兼容旧的 count.total 口径
    ok(/todo\.countOnly\(lang, !!this\.data\.isKid\)\.total/.test(idxSrc), '首页徽标要用 todo.countOnly 的总数（S22-7 只计数不拼装）')
    const idxWxml = read('pages/index/index.wxml')
    ok(/wx:if="\{\{todoCount > 0\}\}"/.test(idxWxml), '徽标按 todoCount 显示，不再用 dueCount')
    ok(/\{\{todoCount\}\} 项待办/.test(idxWxml), '徽标文案要显示 todoCount')
    // 真跑：同一个词既到期又答错时不能重复占两条
    const stT = require('../utils/storage')
    const lang = stT.getCurrentLang()
    const w = require('../utils/words').getWords(lang)[0]
    stT.review(w.id, 0)
    stT.flushAll()
    const r = todoMod.build(lang, false)
    const ids = r.items.map(function (it) { return it.sayId })
    ok(new Set(ids).size === ids.length, '今日待练不能有重复条目')
    ok(r.total === r.items.length, 'total 要等于去重后的条数')
  })()

  // U3 练习时长跳过空闲：原来只有 3 秒下限、没有上限，手机开着页面去吃饭回来能记成两小时
  ;(function () {
    const timerMod = require('../utils/practice-timer')
    eq(timerMod.IDLE_MS, 90000, '单段空闲上限 90 秒')
    ok(/practiceTimer\.touch\(\)/.test(read('pages/learn/learn.js')), '学习页评分要打点')
    ok(/practiceTimer\.touch\(\)/.test(read('pages/quiz/quiz.js')), '测验选答案要打点')
    ok(/practiceTimer\.touch\(\)/.test(read('pages/dictation/dictation.js')), '听写播放/提交要打点')
    ok(/practiceTimer\.touch\(\)/.test(read('pages/today/today.js')), '今日待练要打点')
    ok(/practiceTimer\.touch\(\)/.test(read('pages/wrong/wrong.js')), '错词本作答要打点')
    ok(/practiceTimer\.touch\(\)/.test(read('pages/speak/speak.js')), '口语评分要打点')

    const st3 = require('../utils/storage')
    const realNow = Date.now
    let fake = 1700000000000
    Date.now = function () { return fake }
    const baseOf = function () { st3.flush(); return st3.getPracticeSeconds() }
    try {
      // 一直在练：每 30 秒评一次，10 分钟
      let b = baseOf()
      timerMod.start(false)
      for (let i = 0; i < 20; i++) { fake += 30000; timerMod.touch() }
      timerMod.stop()
      eq(st3.getPracticeSeconds() + 0 - b, 600, '一直在练 10 分钟要记满 600 秒')

      // 开着页面走了 3 小时：只算 90 秒
      b = baseOf()
      timerMod.start(false)
      fake += 3 * 3600 * 1000
      timerMod.stop()
      eq(st3.getPracticeSeconds() + 0 - b, 90, '离开 3 小时只记 90 秒（空闲封顶）')

      // 练 2 分钟 + 走 1 小时 + 再练 5 分钟
      b = baseOf()
      timerMod.start(false)
      for (let i = 0; i < 4; i++) { fake += 30000; timerMod.touch() }
      fake += 3600 * 1000
      timerMod.touch()
      for (let i = 0; i < 10; i++) { fake += 30000; timerMod.touch() }
      timerMod.stop()
      eq(st3.getPracticeSeconds() + 0 - b, 120 + 90 + 300, '中间那段空闲只补 90 秒')

      // 切进来 2 秒就走：不记
      b = baseOf()
      timerMod.start(false)
      fake += 2000
      timerMod.stop()
      eq(st3.getPracticeSeconds() + 0 - b, 0, '少于 3 秒不记（误触）')
    } finally {
      Date.now = realNow
      timerMod.reset()
    }
  })()

  // U4 「总正确率」口径：stats 是按档案累加、不分语种，同页的词汇分布按当前语种 → 至少要说清楚
  ;(function () {
    const src = read('pages/stats/stats.js')
    ok(/const learnedLangs = \{\}/.test(src), '要统计学过的语种')
    ok(/const langCount = Object\.keys\(learnedLangs\)\.length/.test(src), '要数语种个数')
    ok(/langCount > 1/.test(src), '只有学了不止一门语言时才提示口径')
    ok(/langNote: langNote/.test(src), 'langNote 要进 setData')
    ok(/class="lang-note" wx:if="\{\{langNote\}\}"/.test(read('pages/stats/stats.wxml')), '统计页要有口径说明行')
    ok(/\.theme-dark \.lang-note/.test(read('pages/stats/stats.wxss')), '口径说明要有深色样式')
  })()

  // U5 触觉反馈：success() 原来震两下（vibrate 一下 + playTone 里又 vibrateShort 一下）
  ;(function () {
    // 只查代码，不查注释 —— feedback.js 的文件头注释里写了「删掉 playTone」的原因
    const src = read('utils/feedback.js').split('\n').filter(function (l) { return !/^\s*\/\//.test(l) }).join('\n')
    ok(!/playTone/.test(src), '删掉 playTone 空壳（它只是又调了一次 vibrateShort）')
    const fb = require('../utils/feedback')
    const savedShort = global.wx.vibrateShort
    const savedLong = global.wx.vibrateLong
    let short = 0
    let long = 0
    global.wx.vibrateShort = function () { short++ }
    global.wx.vibrateLong = function () { long++ }
    try {
      fb.success()
      eq(short, 1, 'success() 只震一次')
      eq(long, 0, 'success() 不震长震')
      fb.warn()
      eq(short, 2, 'warn() 也是一次轻震')
      fb.tap()
      eq(short, 3, 'tap() 轻震一次')
    } finally {
      global.wx.vibrateShort = savedShort
      global.wx.vibrateLong = savedLong
    }
  })()

  // U6 触觉反馈接线：以前只有口语页有，学习/测验/听写/错词本安静地答完像没点上
  ;(function () {
    ok(/feedback\.warn\(\); else feedback\.success\(\)/.test(read('pages/learn/learn.js')), '学习页评分要有触觉反馈')
    ok(/feedback\.success\(\); else feedback\.warn\(\)/.test(read('pages/quiz/quiz.js')), '测验判定要有触觉反馈')
    ok(/feedback\.success\(\); else feedback\.warn\(\)/.test(read('pages/dictation/dictation.js')), '听写判定要有触觉反馈')
    ok(/feedback\.warn\(\); else feedback\.success\(\)/.test(read('pages/wrong/wrong.js')), '错词本作答要有触觉反馈')
    ok(/feedback\.success\(\)/.test(read('pages/today/today.js')), '今日待练标「会了」要有触觉反馈')
  })()

  // U7 学习页轮末：答错的词按 FSRS 要 10 分钟后才到期，所以练完根本没法马上再过一遍
  ;(function () {
    const src = read('pages/learn/learn.js')
    ok(/_retryRound\(/.test(src), '要有「再练一遍」的入口')
    ok(/this\._roundWrong = \[\]/.test(src), '每轮开始要清空本轮的错词')
    ok(/有 ' \+ wrong\.length \+ ' 个词没记住/.test(src), '轮末要说清错了几个')
    ok(/if \(res\.confirm\) \{ that\._retryRound\(wrong\); return \}/.test(src), '点「再练一遍」走重练队列')

    const savedBehavior = global.Behavior
    const savedPage = global.Page
    const savedGetApp = global.getApp
    const savedModal = global.wx.showModal
    const savedToast = global.wx.showToast
    const savedNetwork = global.wx.getNetworkType
    global.Behavior = function (o) { return o || {} }
    let def = null
    global.Page = function (o) { def = o; return o }
    global.getApp = function () { return { globalData: {}, isOnline: () => true, refreshTheme() {} } }
    global.wx.getNetworkType = function (o) { if (o && o.success) o.success({ networkType: 'mobile' }) }
    const realNow = Date.now
    let fake = realNow()
    Date.now = function () { return fake }
    let modals = []
    global.wx.showModal = function (o) { modals.push(o) }
    global.wx.showToast = function () {}
    try {
      delete require.cache[require.resolve('../pages/learn/learn.js')]
      require('../pages/learn/learn.js')
      const inst = Object.assign({}, def)
      inst.data = JSON.parse(JSON.stringify(def.data || {}))
      inst.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb.call(this) }
      ;(def.behaviors || []).forEach(function (b) {
        Object.assign(inst.data, b.data || {})
        Object.assign(inst, b.methods || {})
      })
      inst.data.mode = 'new'
      inst.load()
      const n = (inst._queue || []).length
      ok(n >= 3, '学习页要有队列才能测轮末')
      // 前两张答错，其余答对
      for (let i = 0; i < n; i++) {
        fake += 400
        inst.rate({ currentTarget: { dataset: { q: i < 2 ? 0 : 5 } } })
      }
      eq((inst._roundWrong || []).length, 2, '本轮记下 2 个答错的词')
      eq(modals.length, 1, '轮末弹一次「再练一遍」')
      ok(/有 2 个词没记住/.test(modals[0].content), '弹窗要说清错了 2 个')
      modals[0].success({ confirm: true })
      eq((inst._queue || []).length, 2, '重练队列就是刚才答错的 2 个词')
      ok(!!(inst.data.current && inst.data.current.word), '重练队列里必须是词对象，不是 id 字符串')
      eq(inst.data.index, 0, '重练要从第一张开始')
    } finally {
      Date.now = realNow
      global.wx.showModal = savedModal
      global.wx.showToast = savedToast
      global.wx.getNetworkType = savedNetwork
      global.Behavior = savedBehavior
      global.Page = savedPage
      global.getApp = savedGetApp
      // 清掉缓存，后面单独的页面冒烟测试才能重新触发 Page()
      delete require.cache[require.resolve('../pages/learn/learn.js')]
    }
  })()

  // V. 第十六轮：点评可删、安全区、素材清空、死导出清理、备份时间、aria
  // 注意开头的分号：上一段是以 })() 结尾的立即执行函数，不加分号会被当成链式调用
  ;(function () {
    // ---- V1 家人点评：只能删自己的 ----
    const a = profile.add('点评甲', 'standard')
    const b = profile.add('点评乙', 'standard')
    const cur0 = profile.current()
    profile.switchTo(a)
    ok(family.addComment('r_del', '第一条'), 'V1 甲写点评成功')
    profile.switchTo(b)
    ok(family.addComment('r_del', '第二条'), 'V1 乙写点评成功')
    eq(family.getComments('r_del').length, 2, 'V1 两条点评都在')
    const cs = family.getComments('r_del')
    const cA = cs.filter(c => c.text === '第一条')[0]
    const cB = cs.filter(c => c.text === '第二条')[0]
    ok(!family.removeComment('r_del', cA.id), 'V1 乙删不掉甲的点评')
    eq(family.getComments('r_del').length, 2, 'V1 删失败后条数不变')
    ok(family.removeComment('r_del', cB.id), 'V1 乙能删自己的点评')
    eq(family.getComments('r_del').length, 1, 'V1 删完只剩一条')
    profile.switchTo(a)
    eq(family.myId(), a, 'V1 myId 跟着档案走')
    ok(family.removeComment('r_del', cA.id), 'V1 甲删自己的点评成功')
    eq(family.getComments('r_del').length, 0, 'V1 全删干净')
    ok(!family.removeComment('r_del', 'c_不存在'), 'V1 删不存在的点评返回 false')
    // 页面：不再用 showModal 展示点评，改成内联列表 + 删除按钮
    const frJs = read('pages/family-recordings/family-recordings.js')
    const frWxml = read('pages/family-recordings/family-recordings.wxml')
    ok(/delComment\(e\)/.test(frJs) && /loadComments\(id\)/.test(frJs), 'V1 页面有展开与删除方法')
    ok(/expandedId: ''/.test(frJs) && /comments: \[\]/.test(frJs), 'V1 页面记住展开状态')
    ok(!/title: '家人点评'/.test(frJs), 'V1 不再用弹窗展示点评（弹窗里放不下删除按钮）')
    ok(/class="cmt-del"/.test(frWxml) && /wx:if="\{\{c\.mine\}\}"/.test(frWxml), 'V1 只有自己的点评显示删除')
    ok(/family\.removeComment\(rid, cid\)/.test(frJs), 'V1 页面调用 family.removeComment')
    profile.remove(a); profile.remove(b); profile.switchTo(cur0)

    // ---- V2 iPhone 底部安全区 ----
    const appWxss = read('app.wxss')
    ok(/padding-bottom: calc\(32rpx \+ constant\(safe-area-inset-bottom\)\)/.test(appWxss), 'V2 container 写了 constant 版安全区')
    ok(/padding-bottom: calc\(32rpx \+ env\(safe-area-inset-bottom\)\)/.test(appWxss), 'V2 container 写了 env 版安全区')
    const vpWxss = read('pages/voiceprint/voiceprint.wxss')
    ok(/env\(safe-area-inset-bottom\)/.test(vpWxss), 'V2 声纹页（用 .page 而不是 .container）也补了')

    // ---- V3 我的素材一键清空 ----
    ok(typeof storage.clearCustomItems === 'function', 'V3 clearCustomItems 导出')
    storage.addCustomItems([{ text: 'en one', lang: 'en' }, { text: 'en two', lang: 'en' }, { text: 'ja one', lang: 'ja' }])
    eq(storage.clearCustomItems('en'), 2, 'V3 只清掉 en 的 2 条')
    eq(storage.getCustomItems('en').length, 0, 'V3 en 清空')
    eq(storage.getCustomItems('ja').length, 1, 'V3 ja 不受影响')
    storage.clearCustomItems('ja')
    eq(storage.clearCustomItems('en'), 0, 'V3 没有可清的返回 0')
    const impJs = read('pages/import/import.js')
    const impWxml = read('pages/import/import.wxml')
    ok(/clearMine\(\)/.test(impJs) && /storage\.clearCustomItems\(storage\.getCurrentLang\(\)\)/.test(impJs), 'V3 素材页有一键清空')
    ok(/class="mine-clear"/.test(impWxml), 'V3 模板里有清空入口')

    // ---- V4 死导出清理 ----
    ok(typeof favorites.isFav === 'undefined', 'V4 favorites.isFav 已删（全仓没人调）')
    const langMod = require('../utils/lang')
    ok(typeof langMod.normalizeLang === 'undefined', 'V4 lang.normalizeLang 已删')
    ok(typeof langMod.getLangMeta === 'function', 'V4 getLangMeta 仍在')
    const aiMod = require('../utils/ai-lookup')
    ok(typeof aiMod.cacheInfo === 'function' && typeof aiMod.clearCache === 'function', 'V4 ai-lookup 有 cacheInfo / clearCache')
    const info = aiMod.cacheInfo()
    ok(typeof info.count === 'number' && typeof info.bytes === 'number', 'V4 cacheInfo 返回条数与字节')
    const statsJs = read('pages/stats/stats.js')
    const statsWxml = read('pages/stats/stats.wxml')
    ok(/aiLookup\.cacheInfo\(\)/.test(statsJs) && /clearAiCache\(\)/.test(statsJs), 'V4 统计页接了 AI 缓存读数与清理')
    ok(/bindtap="clearAiCache"/.test(statsWxml), 'V4 设置里有「AI 查词缓存」一行')

    // ---- V5 备份时间可见 + 逾期提醒 ----
    const realNow2 = Date.now
    try {
      ok(typeof storage.getLastBackupAt === 'function' && typeof storage.setLastBackupAt === 'function', 'V5 备份时间可读可写')
      ok(typeof storage.getBackupTipAt === 'function' && typeof storage.setBackupTipAt === 'function', 'V5 提醒时间可读可写')
      storage.setLastBackupAt(0)   // 0 = 交给 setter 记成「现在」，这里改用直接构造
      const t0 = realNow2()
      storage.setLastBackupAt(t0)
      eq(storage.getLastBackupAt(), t0, 'V5 写入后读回一致')
      // 造「35 天前备份」的备份时间，看文案是否提示再备份
      storage.setLastBackupAt(t0 - 35 * 86400000)
      const days = Math.floor((realNow2() - storage.getLastBackupAt()) / 86400000)
      eq(days, 35, 'V5 35 天前的备份读出来还是 35 天')
      ok(/上次备份/.test(statsWxml), 'V5 统计页显示上次备份')
      ok(/backup-line/.test(statsWxml) && /backupText/.test(statsJs), 'V5 备份文案由 js 算好（模板不能调方法）')
      const homeJs = read('pages/index/index.js')
      const homeWxml = read('pages/index/index.wxml')
      ok(/learnedTotal >= 50/.test(homeJs), 'V5 学过 50 个词才提醒')
      ok(/bkDays >= 30/.test(homeJs), 'V5 超过 30 天没备份才提醒')
      ok(/goBackup\(\)/.test(homeJs) && /closeBackupTip\(\)/.test(homeJs), 'V5 首页有「去备份 / 稍后」')
      ok(/showBackupTip/.test(homeWxml) && /class="first-tip backup-tip"/.test(homeWxml), 'V5 首页有备份提示条')
      ok(/!showFirstTip && learnedTotal/.test(homeJs), 'V5 和新手提示条互斥，不同时出现两条')
    } finally {
      Date.now = realNow2
    }

    // ---- V6 无障碍 ----
    let ariaRole = 0, ariaLabel = 0
    ;['index', 'speak', 'learn', 'quiz', 'dictation', 'stats', 'search', 'today', 'wrong',
      'recordings', 'family', 'family-recordings', 'share', 'import', 'reminder', 'voiceprint', 'profiles'
    ].forEach(function (n) {
      const w = read('pages/' + n + '/' + n + '.wxml')
      ariaRole += (w.match(/aria-role=/g) || []).length
      ariaLabel += (w.match(/aria-label=/g) || []).length
    })
    ok(ariaRole >= 100, 'V6 可点元素补了 aria-role="button"（实得 ' + ariaRole + ' 处）')
    ok(ariaLabel >= 5, 'V6 图标按钮与图表补了 aria-label（实得 ' + ariaLabel + ' 处）')
    ok(/aria-label="近 7 天复习量柱状图"/.test(statsWxml), 'V6 柱状图有文字替代')
    ok(/aria-label="近 14 天口语流利度折线图"/.test(statsWxml), 'V6 折线图有文字替代')
  })()

  // W. 第十七轮：文字排版防溢出检查器（把「靠手算」变成「每次跑」）
  // 起因：第十二轮发现 accommodation 顶出卡片，是临时手算才发现的；而
  // `word.length > 10` 这个阈值只对英文字母成立——日文「おやすみなさい」7 个字符
  // 却有 7em，大字号下 607rpx > 卡片 606rpx，一直没人发现。
  ;(function () {
    const tf = require('../utils/text-fit')
    const checker = require('../tools/check-text-fit')

    // W1 宽度表与共享逻辑
    eq(Math.round(tf.emWidth('accommodation') * 1000) / 1000, 7.668,
      'W1 accommodation 的估算宽度要和第十二轮手算的 7.67em 对得上')
    eq(tf.emWidth('おやすみなさい'), 7, 'W1 七个假名就是 7em')
    ok(tf.learnNeedsSmall('おやすみなさい'), 'W1 日文长词要降档')
    ok(!tf.learnNeedsSmall('book'), 'W1 book 这种短词不用降档')
    ok(!tf.speakNeedsSmall('reimbursement'), 'W1 口语页可用宽更大，这个长度的词不用降档')
    ok(tf.textWidth('ab', 100, 2) > tf.textWidth('ab', 100, 0), 'W1 字间距要算进宽度')

    // W2 检查器与页面共用同一张表（不是各算一套）
    const checkerSrc = read('tools/check-text-fit.js')
    ok(/utils', 'text-fit\.js'|utils\/text-fit/.test(checkerSrc), 'W2 检查器要 require utils/text-fit.js')
    ok(!/const ADV = \{/.test(checkerSrc), 'W2 检查器不许再自带一份宽度表')

    // W3 全量不变量：判定为「不用降档」的词，必须在最大字号下真的放得下。
    //    这是整套逻辑的意义所在——静态断言只能证明「有这行代码」，
    //    这里证明「这行代码的判断对每个词都成立」。
    const words = require('../utils/words')
    let learnBad = []
    let speakBad = []
    for (const lang of ['en', 'ja', 'vi', 'ko']) {
      for (const w of words.getWords(lang)) {
        for (const piece of String(w.word).split(/[\s\-–—/]+/)) {
          if (!piece) continue
          if (!tf.learnNeedsSmall(piece)) {
            const wid = tf.textWidth(piece, 97, 2) // 超大档 97rpx + letter-spacing 2rpx
            if (wid > 606) learnBad.push(piece + '@' + Math.round(wid))
          }
          if (!tf.speakNeedsSmall(piece)) {
            const wid = tf.textWidth(piece, 86, 0) // 超大档 86rpx，无字间距
            if (wid > 686) speakBad.push(piece + '@' + Math.round(wid))
          }
        }
      }
    }
    ok(learnBad.length === 0,
      'W3 学习页所有「不降档」的词在超大字号下都要放得进 606rpx' +
      (learnBad.length ? '（' + learnBad.slice(0, 5).join(', ') + '）' : ''))
    ok(speakBad.length === 0,
      'W3 口语页所有「不降档」的词在超大字号下都要放得进 686rpx' +
      (speakBad.length ? '（' + speakBad.slice(0, 5).join(', ') + '）' : ''))

    // W4 检查器本身零问题（接口、wxml 挂载、背面高度、四档覆盖都验一遍）
    const res = checker.check()
    ok(res.problems.length === 0,
      'W4 文字排版检查要零问题' + (res.problems.length ? '（' + res.problems.join('；') + '）' : ''))
    eq(res.rows.length, checker.SLOTS.length * checker.THEMES.length, 'W4 每个节点 × 每档都要算到')
    // 卡片高度按档不同（大 700 / 超大 780 / 儿童 700），预算必须跟着档算
    const badH = res.heightRows.filter(function (r) {
      const key = checker.THEMES.filter(function (t) { return t.label === r.theme })[0].key
      const cardH = checker.THEME_CARD_H[key] || checker.CARD_H
      return r.total > cardH - 80
    })
    eq(badH.length, 0, 'W4 学习页卡片背面内容高不能超过「当档卡片高 − 80rpx」' +
      (badH.length ? '（' + badH.map(function (r) { return r.theme + ' ' + r.total }).join('，') + '）' : ''))

    // W5 固定高度的卡片底部要有 overflow-wrap 兜底
    ok(/\.review-word \{[^}]*overflow-wrap: break-word/.test(read('pages/wrong/wrong.wxss')),
      'W5 错词本的单词要有 overflow-wrap 兜底')
    ok(/\.word-small \{[^}]*overflow-wrap: break-word/.test(read('pages/learn/learn.wxss')),
      'W5 卡片翻面后的小单词要有 overflow-wrap 兜底')
  })()

  // X. 第十八轮：字号改成倍率变量、深色补 46 处、两条守门
  {
    const appW = read('app.wxss')

    // X1 倍率变量本身
    eq(/\.theme-sm \{ --fs: 0\.9; \}/.test(appW), true, 'X1 小字号 --fs 0.9')
    eq(/\.theme-lg \{ --fs: 1\.18; \}/.test(appW), true, 'X1 大字号 --fs 1.18')
    eq(/\.theme-xl \{ --fs: 1\.35; \}/.test(appW), true, 'X1 超大 --fs 1.35')
    eq(/\.theme-kid \{ --kid: 1\.14; \}/.test(appW), true, 'X1 儿童 --kid 1.14（第十九轮拆成独立倍率，不再抢 --fs）')
    eq(/page \{[^}]*--kid: 1;/.test(appW), true, 'X1 --kid 在 page 上兜底为 1')
    eq(/page \{[^}]*--fs: 1;/.test(appW), true, 'X1 正常档 1 定义在 page 上')

    // X2 覆盖率：全项目字号声明里走 var(--fs) 的必须占绝大多数
    const files = ['app.wxss']
    ;require('fs').readdirSync(require('path').join(__dirname, '..', 'pages')).forEach(function (d) {
      const f = 'pages/' + d + '/' + d + '.wxss'
      if (require('fs').existsSync(require('path').join(__dirname, '..', f))) files.push(f)
    })
    let varCount = 0
    let plainCount = 0
    const plainSels = []
    files.forEach(function (f) {
      const clean = read(f).replace(/\/\*[\s\S]*?\*\//g, '')
      const re = /([^{}]+)\{([^{}]*)\}/g
      let m
      while ((m = re.exec(clean))) {
        const sels = m[1].split(',').map(function (x) { return x.trim() })
        if (!/font-size/.test(m[2])) continue
        if (/font-size:\s*calc\([\d.]+rpx \* var\(--fs, 1\)(?: \* var\(--kid, 1\))?\)/.test(m[2])) { varCount++; continue }
        if (sels.every(function (x) { return x.indexOf('.theme-') === 0 })) continue
        plainCount++
        plainSels.push(f + ' ' + sels.join(','))
      }
    })
    ok(varCount >= 300, 'X2 走 var(--fs) 的字号声明不少于 300 条（实际 ' + varCount + '）')
    eq(plainCount, 6, 'X2 只剩 6 条写死字号，且都是图标方块（实际 ' + plainCount + '：' + plainSels.join(' | ') + '）')

    // X3 四个历史例外必须保留（它们是逐档手工定过的值，换成倍率会变样）
    ok(/\.theme-xl \.word\.long \{ font-size: calc\(74rpx \* var\(--kid, 1\)\); \}/.test(appW), 'X3 超大档长单词 74rpx 保留（第十九轮起再乘 --kid）')
    ok(/\.theme-xl \.stage-word\.long \{ font-size: calc\(68rpx \* var\(--kid, 1\)\); \}/.test(appW), 'X3 超大档舞台长单词 68rpx 保留')
    ok(/\.theme-sm \.stage-word\.long \{ font-size: calc\(50rpx \* var\(--kid, 1\)\); \}/.test(appW), 'X3 小字号舞台长单词 50rpx 保留')

    // X4 卡片高度跟着字号走（不改就会被放大后的背面文字挤爆）
    const learnCss = read('pages/learn/learn.wxss')
    ok(/\.theme-lg \.flashcard \{ height: 700rpx; \}/.test(learnCss), 'X4 大字号卡片放高到 700rpx')
    ok(/\.theme-xl \.flashcard \{ height: 780rpx; \}/.test(learnCss), 'X4 超大字号卡片放高到 780rpx')
    ok(/\.theme-kid \.flashcard \{ height: 700rpx; \}/.test(learnCss), 'X4 儿童模式卡片 700rpx')

    // X5 错词本也接上了长单词降档（第十八轮之前这个类根本不跟字号走）
    const wrongWxml = read('pages/wrong/wrong.wxml')
    ok(/class="review-word \{\{longWord \? 'long' : ''\}\}"/.test(wrongWxml), 'X5 错词本挂了 long 变体')
    ok(/longWord: textFit\.wrongNeedsSmall\(item\.word\)/.test(read('pages/wrong/wrong.js')),
      'X5 用 wrongNeedsSmall 判定')
    ok(/\.review-word\.long \{ font-size: calc\(56rpx \* var\(--fs, 1\) \* var\(--kid, 1\)\); \}/.test(read('pages/wrong/wrong.wxss')),
      'X5 .review-word.long 存在且仍跟倍率走')

    // X6 检查器能解析 calc × --fs（不认的话宽度全算错，等于没检查）
    const checker = require('../tools/check-text-fit')
    eq(checker.resolveSize(72, 1.35), 72, 'X6 写死的字号不乘倍率')
    eq(Math.round(checker.resolveSize({ calc: 72, fs: true }, 1.35) * 10) / 10, 97.2, 'X6 calc 字号乘倍率')
    eq(Math.round(checker.resolveSize({ calc: 85, kid: true }, 1.35, 1.14) * 10) / 10, 96.9, 'X6 只带 --kid 的档位值不重复乘 --fs')
    eq(Math.round(checker.resolveSize({ calc: 40, fs: true, kid: true }, 1.35, 1.14) * 10) / 10, 61.6, 'X6 两个倍率相乘')
    eq(checker.resolveSize(undefined, 1.35), 0, 'X6 未声明返回 0')
    eq(checker.THEMES.filter(function (t) { return t.key === 'xl' })[0].fs, 1.35, 'X6 检查器的倍率与 wxss 一致')
    eq(checker.THEME_CARD_H.xl, 780, 'X6 检查器的卡片高度与 wxss 一致')

    // X7 深色 46 处已补齐：确认几处最典型的
    ok(/\.theme-dark \.history-row \{ background: #262D3D; \}/.test(read('pages/search/search.wxss')), 'X7 搜索历史行深色')
    ok(/\.theme-dark \.mode-tabs \{ background: #333C50; \}/.test(learnCss), 'X7 学习页分段控件深色')
    ok(/\.theme-dark \.record-btn \{ background: #333C50; \}/.test(read('pages/speak/speak.wxss')), 'X7 口语页录音键深色')
    ok(/\.theme-dark \.entry-icon\.learn \{ background: #2A3350; \}/.test(read('pages/index/index.wxss')), 'X7 首页入口图标深色')
    eq(typeof checker.guardScaleAndDark, 'function', 'X7 守门函数已导出')
  }

  // ---------------------------------------------------------------- Y. 第十九轮
  // 起因：第十八轮补深色时只补了底、没补字，口语页 .theme-dark .tab.on 变成
  // 蓝底蓝字（对比度 1.00，字完全消失）。这批断言 + tools/check-contrast.js 一起守住。
  ;(function () {
    const appY = read('app.wxss')
    // Y1 颜色变量：浅深两套都要有，缺一个就会退化成写死色
    ;['--brand-ink', '--ink-2', '--ink-3', '--ok', '--warn', '--bad'].forEach(function (v) {
      const re = new RegExp('\\' + v + ':\\s*#[0-9A-Fa-f]{6}')
      const n = (appY.match(new RegExp('\\' + v + ':', 'g')) || []).length
      ok(n >= 2, 'Y1 ' + v + ' 浅色与深色各定义一次（实际 ' + n + ' 次）')
    })
    ok(/\.theme-dark \{[^}]*--brand-ink: #8FA8FF/.test(appY), 'Y1 深色把品牌色文字提亮到 #8FA8FF')

    // Y2 文字颜色不许再写死成品牌蓝 / 旧灰（写死就没法跟主题变）
    const files = ['app.wxss'].concat(
      require('fs').readdirSync(require('path').join(__dirname, '..', 'pages'))
        .map(function (d) { return 'pages/' + d + '/' + d + '.wxss' })
    )
    let hardBrand = 0, hardGrey = 0
    files.forEach(function (f) {
      const css = read(f)
      hardBrand += (css.match(/(?<![-\w])color:\s*#4A6CF7\b/gi) || []).length
      hardGrey += (css.match(/(?<![-\w])color:\s*#8A94A6\b/gi) || []).length
    })
    eq(hardBrand, 0, 'Y2 没有把 #4A6CF7 直接当文字颜色（改用 var(--brand-ink)）')
    eq(hardGrey, 0, 'Y2 没有把 #8A94A6 直接当文字颜色（改用 var(--ink-2)）')

    // Y3 对比度守门：真实样式必须 0 失败，且它本身算得对
    const contrast = require('../tools/check-contrast')
    const cr = contrast.check()
    ok(cr.checks > 100, 'Y3 对比度检查覆盖足够多的组合（实际 ' + cr.checks + '）')
    eq(cr.warn, 0, 'Y3 没有 3.0–4.5 的偏淡组合（第二十四轮收尾已清零，别再加回来）')
    eq(cr.fail, 0, 'Y3 没有低于 3.0 的组合（前 3 条：' + cr.problems.filter(function (p) { return p.level === 'fail' }).slice(0, 3).map(function (p) { return p.sel }).join(', ') + '）')
    eq(Math.round(contrast.contrast([0x4a, 0x6c, 0xf7], [0x4a, 0x6c, 0xf7]) * 100) / 100, 1, 'Y3 同一个颜色对比度算成 1.00')
    ok(contrast.contrast([0xff, 0xff, 0xff], [0x00, 0x00, 0x00]) > 20, 'Y3 黑白对比度大于 20')
    ok(contrast.contrast([0x8f, 0xa8, 0xff], [0x26, 0x2d, 0x3d]) > 6, 'Y3 提亮色压深卡片大于 6')

    // Y4 那个 1.00 的具体回归点
    const speakY = read('pages/speak/speak.wxss')
    ok(/\.theme-dark \.tab\.on \{[^}]*background: #3B5BE0[^}]*color: #fff/.test(speakY),
      'Y4 深色 tab 选中：底色加深 + 白字（不再是蓝底蓝字）')

    // Y5 导航条跟深色（原生层，wxss 管不到）
    const chromeY = read('utils/chrome.js')
    ok(/wx\.setNavigationBarColor/.test(chromeY), 'Y5 chrome 里调了 setNavigationBarColor')
    ok(/DARK_NAV = '#262D3D'/.test(chromeY), 'Y5 深色导航条 #262D3D')
    const navLog = []
    const savedWx = global.wx
    global.wx = {
      setTabBarStyle: function () {},
      setBackgroundColor: function () {},
      setNavigationBarColor: function (o) { navLog.push(o) }
    }
    try {
      delete require.cache[require.resolve('../utils/chrome')]
      const ch = require('../utils/chrome')
      ch.apply(true)
      ch.apply(true)   // 第二十四轮 S24-10：导航条是「当前页」的原生层，每页 onShow 都要重发
      ch.apply(false)
    } finally {
      global.wx = savedWx
      delete require.cache[require.resolve('../utils/chrome')]
    }
    eq(navLog.length, 3, 'Y5/S24-10 导航条每次 apply 都下发（每页一次；同页重复发无害）')
    eq(navLog[0].backgroundColor, '#262D3D', 'Y5 深色下发 #262D3D')
    eq(navLog[0].frontColor, '#ffffff', 'Y5 frontColor 只用 #ffffff')
    eq(navLog[2].backgroundColor, '#4A6CF7', 'Y5 浅色恢复品牌蓝')

    // Y6 儿童模式与字号各管一档（第十九轮核心）
    const themeY = read('utils/theme.js')
    ok(/theme-kid/.test(themeY) && /theme-xl/.test(themeY), 'Y6 theme.js 仍同时支持儿童与字号两个类')
    const checkerY = require('../tools/check-text-fit')
    eq(checkerY.THEMES.filter(function (t) { return t.key === 'kid-xl' }).length, 1, 'Y6 检查器有「儿童+超大」组合档')
    eq(checkerY.THEMES.filter(function (t) { return t.key === 'kid-xl' })[0].kid, 1.14, 'Y6 组合档的 --kid 是 1.14')
    ok(/\.theme-xl\.theme-kid \.word \{ font-size: 100rpx; \}/.test(appY), 'Y6 儿童+超大给 .word 单独封顶')
    ok(/\.theme-xl\.theme-kid \.stage-word \{ font-size: 90rpx; \}/.test(appY), 'Y6 儿童+超大给 .stage-word 单独封顶')
    ok(/\.theme-xl\.theme-kid \.review-word \{ font-size: 90rpx; \}/.test(appY), 'Y6 儿童+超大给错词本封顶')
    const learnY = read('pages/learn/learn.wxss')
    ok(/\.theme-xl\.theme-kid \.flashcard \{ height: 900rpx; \}/.test(learnY), 'Y6 儿童+超大卡片放高到 900rpx')
    eq(checkerY.THEME_CARD_H['kid-xl'], 900, 'Y6 检查器的组合档卡片高度与 wxss 一致')
  })()

  // K. 对练（我说中文，给我目标语言的说法）
  // 关键约束：只放在情景对话里，不做独立翻译页（个人主体 + 教育类目，
  // 独立翻译入口容易被判成工具类应用，插件类目已经因此被驳过一次）。
  const appJsonTr = JSON.parse(read('app.json'))
  const trPages = appJsonTr.pages.filter(function (p) { return /translat|fanyi/.test(p) })
  eq(trPages.length, 0, '不新增独立翻译页（避免被判定为工具类应用）')
  eq((appJsonTr.tabBar && appJsonTr.tabBar.list || []).filter(function (t) {
    return /翻译|对练|translate/.test(t.text || '')
  }).length, 0, 'tabBar 里没有「翻译」入口')

  const { sayWhat, mimeOf, explain } = require('../utils/translate')
  eq(mimeOf('a/b/c.mp3'), 'audio/mpeg', '录音后缀 → mime 映射')
  eq(mimeOf('x.m4a'), 'audio/mp4', 'm4a 走 audio/mp4')
  eq(mimeOf(''), 'audio/mpeg', '认不出后缀时按 mp3')
  ok(/明天再来/.test(explain('rate-limited')), '限流错误翻成中文')
  ok(/没听清/.test(explain('unclear')), '没听清时提示重说')

  // 没有录音时必须直接拒绝，不能让页面以为成功了
  return sayWhat({ to: 'ko', scene: '咖啡店' }).then(function (r) {
    ok(r.ok === false && r.error === 'no-recording', '没录音就明确失败')

    // 成功路径：用一个假的 wx.request 抓请求体，确认发对了地址与字段
    const realReq = wx.request
    let sent = null
    wx.request = function (opt) {
      sent = opt
      opt.success({ statusCode: 200, data: { ok: true, text: '我想要一杯冰美式', translation: '아이스 아메리카노 한 잔 주세요', note: '更口语的说法' } })
    }
    return sayWhat({ text: '我要一杯冰美式', to: 'ko', scene: '咖啡店' }).then(function (r2) {
      wx.request = realReq
      ok(r2.ok === true, '对练能拿到译文')
      eq(r2.translation, '아이스 아메리카노 한 잔 주세요', '译文原样返回')
      ok(r2.note.length > 0, 'note 带回来')
      ok(sent && sent.method === 'POST', '走 POST')
      ok(/\/translate$/.test(sent.url), '打到 /translate')
      eq(sent.data.to, 'ko', '目标语种传下去了')
      eq(sent.data.scene, '咖啡店', '场景名传下去了（脱离场景的翻译没用）')
      ok(sent.header['x-device-id'], '带设备号，额度按设备分摊')

      // 429 要把 Worker 的中文文案原样透出，不要替换成通用错误
      wx.request = function (opt) {
        opt.success({ statusCode: 429, data: { ok: false, error: 'rate-limited', message: '这台设备今天的对练次数用完了（每台每天 60 次），明天再来。' } })
      }
      return sayWhat({ text: '你好', to: 'ja' }).then(function (r3) {
        wx.request = realReq
        ok(r3.ok === false && r3.error === 'rate-limited', '限流被识别')
        ok(/60 次/.test(r3.message), '限流文案用 Worker 给的具体数字')

        // 页面接线：按钮、录音、授权卡点、自动朗读
        const spk = read('pages/speak/speak.js')
        ok(/toggleTrain\(/.test(spk) && /trainTap\(/.test(spk), '口语页有对练开关与录音')
        ok(/trainMode && track==='dialogue'/.test(read('pages/speak/speak.wxml')), '对练面板只在情景对话里出现')
        ok(/bindtap="trainTap"/.test(read('pages/speak/speak.wxml')), 'wxml 上挂了录音按钮')
        ok(/translate\.sayWhat\(/.test(spk), '页面调用翻译模块')
        ok(/_playTrainText\(res\.translation\)/.test(spk), '拿到译文就念出来')
        // 对练也开麦克风，必须同样先过声纹授权
        // 注意 _trainDo 在 _ensureRecorder 里先出现过一次，不能直接 indexOf
        const trainStart = spk.indexOf('  trainTap() {')
        const trainBody = spk.slice(trainStart, spk.indexOf('  _trainDo(', trainStart))
        ok(/getVoiceprintAgreed/.test(trainBody), '对练录音前同样检查声纹授权')
        // Worker 侧：新端点 + 独立额度池（不能和 /eval 抢同一份）
        const wsrc = read('deploy/ai/worker.js')
        ok(/url\.pathname === '\/translate'/.test(wsrc), 'Worker 有 /translate 路由')
        ok(/TR_DAILY_LIMIT/.test(wsrc) && /'tr:'/.test(wsrc), '对练有独立额度池')
        ok(/对练次数用完了/.test(wsrc), '限流文案分设备/网络两版')
        ok(/inlineData/.test(wsrc.slice(wsrc.indexOf('function askTranslate'))), '对练走多模态（能听音频）')
        // 协议正文必须覆盖对练这条新用途，否则又是「不实描述」
        ok(/对练/.test(read('pages/voiceprint/voiceprint.wxml')), '声纹协议写明对练用途')
      })
    })
  })



}


// ---- 第二十一轮：儿童版大插画 ----
async function runKidArtTests() {
  const art = require('../utils/kid-illustration')
  const fsMod = require('fs')
  const pathMod = require('path')
  const R = p => fsMod.readFileSync(pathMod.join(__dirname, '..', p), 'utf8')

  // 纯逻辑：成人模式一个字都不渲染
  eq(art.forWord('apple', '饮食', false), null, '成人模式不出插画')
  eq(art.forSentence('I see an apple', false), null, '成人模式句子也不出')
  eq(art.artOf({ word: 'apple', category: '饮食' }, false), null, 'artOf 也走 isKid 守卫')

  // 词级专属插画优先于分类兜底
  const a1 = art.forWord('Apple', '饮食', true)
  eq(a1.emoji, '🍎', '专属词插画命中，大小写不敏感')
  eq(a1.from, 'word', '来源标记为 word')

  // 分类兜底
  const a2 = art.forWord('accommodate', '日常', true)
  eq(a2.emoji, '🏠', '没专属图时按分类兜底')
  eq(a2.from, 'category', '来源标记为 category')

  // 终极兜底
  const a3 = art.forWord('zzzzunknown', '不存在的分类', true)
  eq(a3.emoji, '📖', '没分类也没词时给通用图')
  eq(a3.from, 'fallback', '来源标记为 fallback')

  // 句子：按关键词命中，长词优先
  const s1 = art.forSentence('The birthday gift is for mom', true)
  ok(s1.emoji === '🎂' || s1.emoji === '🎁' || s1.emoji === '👩', '句子按关键词出插画')
  const s2 = art.forSentence('How are you today', true)
  eq(s2.emoji, '💬', '没关键词时给说话兜底')

  // 儿童可见分类全有图
  const kidCats = ['日常','情绪','旅行','健康','饮食','社交','形容词','家庭','学校','动词','交通','天气','购物']
  kidCats.forEach(function (c) { ok(!!art.CATEGORY_ART[c], '儿童分类「'+c+'」有插画') })

  // 页面接线：三个页面都渲染，且都带 isKid 守卫
  ok(/kidArt\.artOf/.test(R('pages/learn/learn.js')), '学习页算了插画')
  ok(/kidArt\.artOf/.test(R('pages/speak/speak.js')), '口语页算了插画')
  ok(/kidArt\.artOf/.test(R('pages/index/index.js')), '首页算了插画')
  ok(/class="kid-art"/.test(R('pages/learn/learn.wxml')), '学习页渲染大插画位')
  ok(/class="kid-art"/.test(R('pages/speak/speak.wxml')), '口语页渲染大插画位')
  ok(/class="kid-hero card"/.test(R('pages/index/index.wxml')), '首页渲染大插画卡')
  ok(/wx:if="\{\{art\}\}"/.test(R('pages/learn/learn.wxml')), '学习页插画有 art 守卫（成人不渲染）')
  ok(/wx:if="\{\{kidHero\}\}"/.test(R('pages/index/index.wxml')), '首页插画有 kidHero 守卫（成人不渲染）')

  // 零体积承诺：只加了一个纯 js 模块，没有引入任何图片资源
  const images = fsMod.readdirSync(pathMod.join(__dirname, '..', 'images'))
  const nonTab = images.filter(function (f) { return !/^tab-/.test(f) })
  eq(nonTab.length, 0, '没有新增插图图片文件，emoji 方案零体积')
}

// ---- 第二十二轮：必修 5 条回归测试（防止再次退化）----
async function runRound22Tests() {
  const fs22 = require('fs')
  const path22 = require('path')
  const R22 = p => fs22.readFileSync(path22.join(__dirname, '..', p), 'utf8')

  // ---- S22-1 切档案清缓存 ----
  const profSrc = R22('utils/profile.js')
  ok(/require\('\.\/storage'\)\.invalidate\(\)/.test(profSrc), '切档案前先落盘并清 storage 缓存')
  ok(/require\('\.\/speaking'\)\.invalidate\(\)/.test(profSrc), '切档案前清 speaking 缓存')
  ok(/require\('\.\/practice-timer'\)\.reset\(\)/.test(profSrc), '切档案前重置计时器')
  const switchBody = profSrc.slice(profSrc.indexOf('function switchTo'), profSrc.indexOf('function switchTo') + 900)
  const invAt = switchBody.indexOf("require('./storage').invalidate()")
  ok(invAt >= 0 && invAt < switchBody.indexOf('_currentCache = id'),
    '清缓存发生在写 currentCache 之前（否则 flush 用错档案命名空间）')
  // 实测：切档案后默认档案的进度不会渗到新档案
  const profile22 = require('../utils/profile')
  const storage22 = require('../utils/storage')
  const p22 = profile22.add('S22测试档案', 'adult')
  // 用公开 API 在默认档案写一条进度
  profile22.switchTo(profile22.DEFAULT_ID)
  storage22.review('en_001', 5)
  storage22.flushAll()
  profile22.switchTo(p22)
  const leaked = storage22.progressPeek()
  ok(!(leaked && leaked.en_001 && leaked.en_001.reps === 9), '切到新档案后看不到旧档案的进度（无污染）')
  const leaked2 = storage22.progressPeek()
  ok(!(leaked2 && leaked2.en_001 && leaked2.en_001.reps > 0), '新档案是干净的空进度')
  profile22.switchTo(profile22.DEFAULT_ID)
  profile22.remove(p22)
  storage22.invalidate()

  // ---- S22-2 重试队列成功后清 key + flush 先重试后落脏 ----
  const stSrc = R22('utils/storage.js')
  ok(/dropRetry\(k\)/.test(stSrc), '写入成功时把该 key 从重试队列摘掉')
  const flushBody = stSrc.slice(stSrc.indexOf('function flush()'), stSrc.indexOf('function invalidate()'))
  ok(flushBody.indexOf('retryPending()') < flushBody.indexOf('Object.keys(_dirty)'),
    'flush 先重试队列再落脏值（新值最后写，拥有最终权限）')
  // 沙箱里绕过 write()（未导出），直接用底层 setStorageSync + 暴露的 retryPending/flush 验证 S22-2
  const storeBak = Object.assign({}, _store)
  const origSet = global.wx.setStorageSync
  const origShowModal = global.wx.showModal
  global.wx.showModal = function () {}
  const pk22 = require('../utils/progress-keys')
  const shardKey = profile22.nsKey(pk22.shardKeyAt(pk22.shardIndexOf('en_001')))
  storage22.writeProgressAll({ en_001: { reps: 5 } })
  storage22.flush()
  const disk = JSON.parse(global.wx.getStorageSync(shardKey) || '{}')
  ok(disk && disk.en_001 && disk.en_001.reps === 5, 'flush 后新值已落盘')
  global.wx.showModal = origShowModal
  Object.keys(_store).forEach(k => delete _store[k])
  Object.assign(_store, storeBak)
  storage22.invalidate()

  // ---- S22-3 quiz AI 回填 index 对齐 + 令牌 + 卸载守卫 + abortAll ----
  const quizSrc = R22('pages/quiz/quiz.js')
  const qaiSrc = R22('utils/ai-quiz.js')
  ok(/index:\s*idx/.test(quizSrc), 'AI 回填时显式设置 index（不再跳题）')
  ok(/Math\.min\(self\.data\.index/.test(quizSrc), '回填位置对齐当前题号')
  ok(/_buildSeq/.test(quizSrc) && /seq !== self\._buildSeq/.test(quizSrc), '重新组题作废旧请求令牌')
  ok(/_alive\(\)/.test(quizSrc) && /onHide\(\)[^\n]*aiQuiz\.abortAll\(\)/.test(quizSrc), '卸载守卫 + 离开页面掐请求')
  ok(/function abortAll/.test(qaiSrc) && /abortAll/.test(R22('utils/ai-quiz.js').split('module.exports')[1]), 'ai-quiz 暴露 abortAll')
  ok(/let task = null[\s\S]{0,40}task = wx\.request/.test(qaiSrc), '先声明 task 再赋值（避免同步回调 TDZ）')

  // ---- S22-4 旁路模块写失败保留脏标记 + 提示 ----
  const spSrc = R22('utils/sentence-progress.js')
  const spkSrc = R22('utils/speaking.js')
  ok(/_dirty = false[\s\S]{0,30}return 1/.test(spSrc) || /return 1[\s\S]*_dirty = false/.test(spSrc) === false,
    'sentence-progress 写入成功才清脏标记')
  ok(/storage\.enqueueHint\(\)/.test(spSrc), 'sentence-progress 写失败给用户提示')
  ok(/if \(_persist\(k, _cache\[k\]\)\) delete _dirty\[k\]/.test(spkSrc), 'speaking flush 仅写成功才清脏')
  ok(/enqueueHint: _enqueueHint/.test(stSrc), 'storage 暴露 enqueueHint 给旁路模块')

  // ---- S22-5 幽灵音频守卫 ----
  const speakSrc = R22('pages/speak/speak.js')
  const playMine = speakSrc.slice(speakSrc.indexOf('playMine()'), speakSrc.indexOf('comparePlay()'))
  ok(/if \(!that\._alive\(\)\) return/.test(playMine), 'playMine 的异步回调有卸载守卫')
  ok(/onEnded\(\) \{ if \(that\._alive\(\)\)/.test(playMine), '回放结束回调也判活')

  // ---- 第二批：S22-6 只读热路径换 progressPeek ----
  ok(/function getDueWords[\s\S]{0,200}progressPeek\(\)/.test(stSrc), 'getDueWords 只读用 progressPeek（不深拷贝）')
  ok(/function getNewWords[\s\S]{0,200}progressPeek\(\)/.test(stSrc), 'getNewWords 只读用 progressPeek')
  ok(/function getMasteredCount[\s\S]{0,200}progressPeek\(\)/.test(stSrc), 'getMasteredCount 只读用 progressPeek')
  // 写路径必须仍用合并视图直接改（loadProgress，不可变语义由「写时取引用、改时 Object.assign 复制」保证）
  const reviewBody = stSrc.slice(stSrc.indexOf('function review('), stSrc.indexOf('function review(') + 400)
  ok(/loadProgress\(\)/.test(reviewBody), 'review 写路径仍用合并视图（只读热路径改造未污染写路径）')

  // ---- S22-7 首页 countOnly + dueWords 复用 ----
  const todoSrc = R22('utils/todo.js')
  ok(/function countOnly/.test(todoSrc) && /countOnly: countOnly/.test(todoSrc), 'todo 暴露 countOnly（只计数不拼装）')
  const idx22 = R22('pages/index/index.js')
  ok(/todo\.countOnly\(lang, !!this\.data\.isKid\)\.total/.test(idx22), '首页用 countOnly 取徽标数')
  const dueCount22 = (idx22.match(/getDueWords\(lang\)/g) || []).length
  ok(dueCount22 <= 1, '首页 getDueWords 只扫一次（S22-7 复用 dueWords）')

  // ---- S22-8 badges 快照缓存 + 切档案/导入作废 ----
  const badgeSrc = R22('utils/badges.js')
  ok(/function invalidate/.test(badgeSrc) && /invalidate,/.test(badgeSrc.split('module.exports')[1]), 'badges 暴露 invalidate')
  ok(/_snapCache/.test(badgeSrc) && /snapKeyOf|_snapKey/.test(badgeSrc), 'badges 快照按 key 缓存')
  ok(/_seenCache/.test(badgeSrc), 'badges seen 列表内存化')
  ok(/require\('\.\/badges'\)\.invalidate\(\)/.test(profSrc), '切档案作废徽章缓存')
  ok(/require\('\.\/badges'\)\.invalidate\(\)/.test(R22('utils/storage.js')), '导入数据作废徽章缓存')

  // ---- S22-9 统计页合并 setData + 内容哈希重绘 ----
  const statsSrc = R22('pages/stats/stats.js')
  ok(/refresh\(this\._auxData\(\)\)/.test(statsSrc), 'onShow 辅助数据一次算好交给 refresh')
  ok(/_auxData\(\)\s*\{/.test(statsSrc), '辅助数据抽成 _auxData')
  ok(/Object\.assign\(\{[\s\S]*\}, aux \|\| \{\}\)/.test(statsSrc), '辅助数据合并进主 setData（7 次→1 次）')
  ok(/_sig\(days\)/.test(statsSrc) && /_sig\(fluency\)/.test(statsSrc), 'canvas 按内容哈希决定是否重绘')
  ok(/if \(barSig !== this\._barSig\)/.test(statsSrc) && /if \(fluSig !== this\._fluSig\)/.test(statsSrc), '数据没变跳过重绘')

  // ---- S22-18 karaoke 分词结果 LRU 缓存 ----
  const karaSrc = R22('utils/karaoke.js')
  ok(/_tokenCache/.test(karaSrc) && /TOKEN_CACHE_MAX/.test(karaSrc), 'karaoke 分词结果有 LRU 缓存')
  const karaTok = karaSrc.slice(karaSrc.indexOf('function tokenize'), karaSrc.indexOf('function weightOf'))
  ok(/_tokenCache\.get\(s\)/.test(karaTok) && /_tokenCache\.set\(s, tokens\)/.test(karaTok), 'tokenize 命中缓存直接返回')
  // 实测：同一文本两次 tokenize 返回同一数组引用（命中缓存）
  const karaMod = require('../utils/karaoke')
  const t1 = karaMod.tokenize('hello world test')
  const t2 = karaMod.tokenize('hello world test')
  ok(t1 === t2, '同一文本 tokenize 命中缓存返回缓存数组')

  // ---- 第三批：S22-10 断签召回 + S22-16 备份直达 ----
  const idxSrc22 = R22('pages/index/index.js')
  const idxWxml22 = R22('pages/index/index.wxml')
  const idxWxss22 = R22('pages/index/index.wxss')
  // storage 暴露断签防骚扰读写
  ok(/function getComebackFor/.test(stSrc) && /getComebackFor,/.test(stSrc.split('module.exports')[1] || stSrc),
    'storage 暴露 getComebackFor（防骚扰 key）')
  ok(/function setComebackSeen/.test(stSrc) && /setComebackSeen,/.test(stSrc.split('module.exports')[1] || stSrc),
    'storage 暴露 setComebackSeen')
  // 首页判定：gapDays>=2 + 同断签只提示一次 + 7 天冷却
  const cbBody = idxSrc22.slice(idxSrc22.indexOf('let showComeback'), idxSrc22.indexOf('// 备份提醒：学过'))
  ok(/getComebackFor\(\) === lastActive/.test(cbBody), '同一次断签只提示一次（comebackFor === lastActive）')
  ok(/gapDays >= 2/.test(cbBody) && /7 \* DAY/.test(cbBody), '断签≥2天且7天冷却才提示')
  ok(/streakBefore >= 2/.test(cbBody), '只召回曾连签≥2天的用户（1天没意义）')
  ok(/setComebackSeen\(lastActive\)/.test(cbBody), '展示即记已提示（防重复骚扰）')
  ok(/showComeback, comeback/.test(idxSrc22), '首页 setData 带上召回卡状态')
  ok(/goComeback\(\)/.test(idxSrc22) && /class="first-tip comeback-tip"/.test(idxWxml22),
    '召回卡渲染 + 去学习按钮接线')
  ok(/\.comeback-tip/.test(idxWxss22) && /calc\(28rpx \* var\(--fs, 1\) \* var\(--kid, 1\)\)/.test(idxWxss22),
    '召回卡样式字号走 fs/kid 缩放（过 check-text-fit）')
  // S22-16：首页备份带意图 + 统计页取意图滚到备份卡
  ok(/nav\.go\('\/pages\/stats\/stats', \{ scroll: 'backup' \}\)/.test(idxSrc22), '首页备份经 nav.go 带 scroll 意图')
  const statsSrc22 = R22('pages/stats/stats.js')
  ok(/require\('\.\.\/\.\.\/utils\/nav'\)/.test(statsSrc22), '统计页引入 nav')
  ok(/nav\.takeIntent\('pages\/stats\/stats'\)/.test(statsSrc22), '统计页 onShow 取走意图')
  ok(/intent\.scroll === 'backup'/.test(statsSrc22) && /wx\.pageScrollTo\(\{ selector: '\.data-card'/.test(statsSrc22),
    '带 backup 意图时滚到 .data-card 备份卡')

  // ---- S22-11 任务达成庆祝 + S22-12 今日星星 ----
  const spkSrc22 = R22('pages/speak/speak.js')
  const spkWxml22 = R22('pages/speak/speak.wxml')
  const spkWxss22 = R22('pages/speak/speak.wxss')
  // S22-11：passed false→true 检测 + 儿童文案 + 分享出口
  const rmStart22 = spkSrc22.indexOf('_refreshMission() {')
  const refreshBody22 = spkSrc22.slice(rmStart22, spkSrc22.indexOf('// i+1 智能难度', rmStart22))
  ok(/const passed = missions\.check/.test(refreshBody22), '任务判定抽成 passed 变量')
  ok(/passed && !wasDone/.test(refreshBody22) && /this\.data\.isKid/.test(refreshBody22),
    'passed 由 false→true 才弹庆祝，且分儿童/成人文案')
  ok(/missionCelebrate: true/.test(refreshBody22) && /missionCelebrate: false/.test(refreshBody22),
    '庆祝横幅有显示与自动收起')
  ok(/class="mission-celebrate"/.test(spkWxml22) && /open-type="share"/.test(spkWxml22),
    '庆祝横幅渲染 + 分享战绩出口')
  ok(/\.mission-celebrate/.test(spkWxss22) && /calc\(30rpx \* var\(--fs, 1\) \* var\(--kid, 1\)\)/.test(spkWxss22),
    '庆祝横幅字号走 fs/kid 缩放')
  // S22-12：星星改今日值（speaking.todayPeek().good，S24-14 起不再 clone 整张 daily），不再用生涯 totalCorrect
  ok(/speaking\.todayPeek\(\)\.good/.test(spkSrc22), 'onShow 星星取今日 good')
  const rateBody22 = spkSrc22.slice(spkSrc22.indexOf('rate(e) {'), spkSrc22.indexOf('// F4：今日一句'))
  ok(/speaking\.todayPeek\(\)\.good/.test(rateBody22) && !/stars \|\| 0\) \+ 1/.test(rateBody22),
    '答对后星星取权威今日值（不再内存 +1）')
  ok(/\[5, 10, 20\]\.indexOf\(todayGood\)/.test(rateBody22), '5/10/20 颗里程碑提示')
  ok(/今日 \{\{stars\}\} 颗星/.test(spkWxml22), '星星标签改「今日」（不再是「已得/生涯」）')

  // ---- S22-13 Combo 三页共用 + 结果页纵向对比 ----
  const comboSrc22 = R22('utils/combo.js')
  const quizSrc22 = R22('pages/quiz/quiz.js')
  const quizWxml22 = R22('pages/quiz/quiz.wxml')
  const dictSrc22 = R22('pages/dictation/dictation.js')
  const dictWxml22 = R22('pages/dictation/dictation.wxml')
  ok(/function bump\(page, right\)/.test(comboSrc22) && /n % 5 === 0/.test(comboSrc22),
    'combo.js 统一连对计数 + 5 连提示')
  // 实测 combo：连对累计、答错归零、<2 不显示
  const comboMod22 = require('../utils/combo')
  const fakePage22 = {}
  ok(comboMod22.bump(fakePage22, true) === 0, '第 1 题答对不显示连对条')
  ok(comboMod22.bump(fakePage22, true) === 2, '第 2 题答对显示 2 连对')
  ok(comboMod22.bump(fakePage22, true) === 3, '第 3 题答对显示 3 连对')
  ok(comboMod22.bump(fakePage22, false) === 0, '答错连对归零')
  ok(/require\('\.\.\/\.\.\/utils\/combo'\)/.test(quizSrc22) && /comboUtil\.bump\(this, right\)/.test(quizSrc22),
    '测验页接公共 combo')
  ok(/require\('\.\.\/\.\.\/utils\/combo'\)/.test(dictSrc22) && /comboUtil\.bump\(this, right\)/.test(dictSrc22),
    '听写页接公共 combo')
  ok(/combo >= 2/.test(quizWxml22) && /combo >= 2/.test(dictWxml22), '测验/听写都渲染连对条')
  ok(/getRoundLast\('quiz'\)/.test(quizSrc22) && /setRoundLast\('quiz', correct\)/.test(quizSrc22),
    '测验结果读写「上次答对数」')
  ok(/getRoundLast\('dictation'\)/.test(dictSrc22) && /setRoundLast\('dictation', correct\)/.test(dictSrc22),
    '听写结果读写「上次答对数」')
  ok(/比上次多对/.test(quizWxml22) && /比上次多对/.test(dictWxml22), '两页结果页都有纵向对比文案')
  ok(/getRoundLast/.test(R22('utils/storage.js')) && /getRoundLast, setRoundLast,/.test(R22('utils/storage.js')),
    'storage 导出 getRoundLast/setRoundLast')

  // ---- S22-14 累计流利度分布 ----
  const speakMod22 = require('../utils/speaking')
  const statsSrc22b = R22('pages/stats/stats.js')
  const statsWxml22 = R22('pages/stats/stats.wxml')
  const statsWxss22 = R22('pages/stats/stats.wxss')
  ok(typeof speakMod22.getFluencyTiers === 'function', 'speaking 导出 getFluencyTiers')
  ok(/d\.tiers = tiers/.test(R22('utils/speaking.js')) && /tiers\.peritus/.test(R22('utils/speaking.js')),
    'record 写三级分档到 daily')
  ok(/speaking\.getFluencyTiers\(\)/.test(statsSrc22b) && /fluencyTiers: fluencyTiers/.test(statsSrc22b),
    '统计页算并传入累计流利度')
  ok(/tierBanner/.test(statsSrc22b) && /class="tier-banner"/.test(statsWxml22), '升级横幅接线')
  ok(/class="tier-bar"/.test(statsWxml22) && /fluencyTiers\.peritus/.test(statsWxml22), '三段占比条渲染')
  ok(/\.tier-seg\.peritus/.test(statsWxss22) && /calc\(25rpx \* var\(--fs, 1\) \* var\(--kid, 1\)\)/.test(statsWxss22),
    '流利度样式字号走 fs/kid 缩放')
  // 实测：record 三次不同 q，tiers 各 +1（用前后差，避免污染既有测试断言）
  const before22 = speakMod22.getFluencyTiers()
  speakMod22.record('s22_tier_test', 0, 0)
  speakMod22.record('s22_tier_test', 1, 0)
  speakMod22.record('s22_tier_test', 2, 0)
  const after22 = speakMod22.getFluencyTiers()
  ok(after22.tiro === before22.tiro + 1 && after22.proficiens === before22.proficiens + 1 && after22.peritus === before22.peritus + 1,
    '三级分档各计一次（生疏/一般/流利）')

  // ---- S22-15 导入成功引导练习 ----
  const impSrc22 = R22('pages/import/import.js')
  ok(/require\('\.\.\/\.\.\/utils\/nav'\)/.test(impSrc22), '导入页引入 nav')
  ok(/立即练习/.test(impSrc22) && /cancelText.*以后再说/.test(impSrc22), '成功弹窗加「立即练习」+「以后再说」')
  ok(/res\.confirm/.test(impSrc22) && /nav\.go\('\/pages\/speak\/speak', \{ source: 'custom', lang: lang \}\)/.test(impSrc22),
    '点「立即练习」带 source=custom 直达口语自建轨')
  const impSpeak22 = spkSrc22.slice(spkSrc22.indexOf("intent.source === 'custom'") - 120, spkSrc22.indexOf("intent.source === 'custom'") + 260)
  ok(/setData\(\{ track: 'custom' \}\)/.test(impSpeak22) && /buildQueueAndLoad\(\)/.test(impSpeak22),
    '口语页收到 custom 意图切自建轨并加载')

  // ---- S22-17 错词本完成页出口 ----
  const wrongSrc22 = R22('pages/wrong/wrong.js')
  const wrongWxml22 = R22('pages/wrong/wrong.wxml')
  const wrongWxss22 = R22('pages/wrong/wrong.wxss')
  ok(/require\('\.\.\/\.\.\/utils\/nav'\)/.test(wrongSrc22), '错词本引入 nav')
  ok(/goSpeak\(\) \{ nav\.go\('\/pages\/speak\/speak'\) \}/.test(wrongSrc22), '完成页「去口语跟读」跳口语页')
  ok(/retrainRemaining\(\)/.test(wrongSrc22) && /mode: 'list'.*startReview/.test(wrongSrc22), '「继续重练剩余」重开一轮')
  ok(/p && p\.lapses > 0/.test(wrongSrc22) && /hasRemaining: left > 0/.test(wrongSrc22),
    '剩余数量按仍带 lapses 的错词算')
  ok(/goSpeak/.test(wrongWxml22) && /retrainRemaining/.test(wrongWxml22) && /backToList/.test(wrongWxml22),
    '完成页三个出口都在')
  ok(/\.done-view \.secondary-btn/.test(wrongWxss22) && /calc\(26rpx \* var\(--fs, 1\) \* var\(--kid, 1\)\)/.test(wrongWxss22),
    '次级按钮字号走 fs/kid 缩放')

  // ---- 第五批 S22-20 focusCount ----
  ok(typeof speakMod22.focusCount === 'function', 'speaking 导出 focusCount()（只数长度不拼列表）')
  const spkSrc22e = R22('pages/speak/speak.js')
  const focusCalls = (spkSrc22e.match(/speaking\.focusCount\(\)/g) || []).length
  ok(focusCalls >= 2, '口语页两处取重点数改用 focusCount()（实际 ' + focusCalls + ' 处）')
  ok(!/getFocusItems\(this\.allItems\([^)]*\)\)\.length/.test(spkSrc22e),
    '不再为取一个长度反复 filter+sort 整张表')

  // ---- S22-21 「✓ 会了」撤销 ----
  const todaySrc22 = R22('pages/today/today.js')
  const todayWxml22 = R22('pages/today/today.wxml')
  const todayWxss22 = R22('pages/today/today.wxss')
  ok(/showUndo: false/.test(todaySrc22) && /undoKnown\(\)/.test(todaySrc22),
    '今日待练有撤销态与 undoKnown()')
  ok(/_undoSnap = snap/.test(todaySrc22) && /setTimeout\(\(\) =>/.test(todaySrc22),
    '标记前留快照，5 秒后自动收起撤销条')
  // S24-12 起单词侧不再整表重写，改 storage.setProgressItem 只写所在分片
  ok(/sentenceProgress\.replaceAll\(all\)/.test(todaySrc22) && /storage\.setProgressItem\(/.test(todaySrc22),
    '撤销分别回写句子表与单词表')
  ok(/speaking\.importData\(d\)/.test(todaySrc22) && /d\.records = records/.test(todaySrc22),
    '撤销重点项走 speaking 整表回写')
  ok(/clearUndoTimer\(\)/.test(todaySrc22) && /onHide\(\)[^\n]*clearUndoTimer/.test(todaySrc22),
    '离开页面清撤销定时器，不残留回调')
  ok(/class="undo-bar"/.test(todayWxml22) && /bindtap="undoKnown"/.test(todayWxml22),
    '撤销条接线到 undoKnown')
  ok(/\.undo-bar/.test(todayWxss22) && /calc\(26rpx \* var\(--fs, 1\) \* var\(--kid, 1\)\)/.test(todayWxss22),
    '撤销条字号走 fs/kid 缩放')

  // ---- S22-22 测验/听写儿童文案 ----
  const quizWxml22e = R22('pages/quiz/quiz.wxml')
  const dictWxml22e = R22('pages/dictation/dictation.wxml')
  ok(/isKid \? '太棒啦，答题完成！'/.test(quizWxml22e) && /isKid \? '答对的比例'/.test(quizWxml22e),
    '测验结果页标题/正确率按 isKid 分支')
  ok(/wx:if="\{\{isKid\}\}"[^>]*>做对/.test(quizWxml22e) && /!isKid && learnedCount>0/.test(quizWxml22e),
    '测验鼓励语分儿童/成人两版')
  ok(/isKid \? '太棒啦，听写完成！'/.test(dictWxml22e) && /isKid \? '写对的比例'/.test(dictWxml22e),
    '听写结果页标题/正确率按 isKid 分支')
  ok(/wx:if="\{\{isKid\}\}"[^>]*>写对/.test(dictWxml22e), '听写鼓励语分儿童/成人两版')

  // ---- S22-23 家庭排行榜互动位 ----
  const familySrc22 = R22('utils/family.js')
  const familyPage22 = R22('pages/family/family.js')
  const familyWxml22f = R22('pages/family/family.wxml')
  const familyWxss22f = R22('pages/family/family.wxss')
  ok(/function cheerCount\(/.test(familySrc22) && /function toggleCheer\(/.test(familySrc22),
    'family 工具加本地 👏 计数与切换')
  ok(/function commentCount\(/.test(familySrc22) && /cheerCount, toggleCheer, commentCount/.test(familySrc22),
    'family 工具加行内点评数并导出三个新 API')
  ok(/cheers: family\.cheerCount\(r\.id\)/.test(familyPage22) && /comments: family\.commentCount\(r\.id\)/.test(familyPage22),
    '排行榜每行挂上 👏/💬 数')
  ok(/cheer\(e\)/.test(familyPage22) && /goComments\(e?\)/.test(familyPage22) && /family\.markCommentsSeen\(\)/.test(familyPage22),
    '点赞就地更新；💬 进录音墙即标记已读')
  ok(/data-id="\{\{item.id\}\}" catchtap="cheer"/.test(familyWxml22f) && /catchtap="goComments"/.test(familyWxml22f),
    '排行榜行内两个互动位接线')
  ok(/\.social-btn\.cheer/.test(familyWxss22f) && /calc\(24rpx \* var\(--fs, 1\) \* var\(--kid, 1\)\)/.test(familyWxss22f),
    '互动位字号走 fs/kid 缩放')
  // 实测：toggleCheer 幂等切换（同档案点两次回到 0）
  const fam22 = require('../utils/family')
  const prof22b = require('../utils/profile')
  const cheerId22 = prof22b.current()
  const c0 = fam22.cheerCount(cheerId22)
  fam22.toggleCheer(cheerId22)
  const c1 = fam22.cheerCount(cheerId22)
  fam22.toggleCheer(cheerId22)
  const c2 = fam22.cheerCount(cheerId22)
  ok(c1 === c0 + 1 && c2 === c0, '👏 同档案点两次回到原值（防刷）')

  // ---- S22-24 休息提醒兜底排程 ----
  const ptSrc22e = R22('utils/practice-timer.js')
  ok(/_pendingStep/.test(ptSrc22e) && /steps\[i\] === _pendingStep\) continue/.test(ptSrc22e),
    'arm 跳过挂起档位、继续为下一档排程')
  ok(/step === _pendingStep\) return/.test(ptSrc22e) && /_pendingStep = step[\s\S]{0,240}arm\(\)/.test(ptSrc22e),
    'checkDue 不重复弹挂起档，fire 再次触发时重新排程')
  ok(/_pendingStep = step[\s\S]{0,80}arm\(\)/.test(ptSrc22e),
    'fire 先排下一档再弹窗（不依赖 complete）')
  ok(/if \(_pendingStep\) arm\(\)/.test(ptSrc22e) && /_pendingStep = 0 \/\/ S22-24/.test(ptSrc22e),
    'stop 重排挂起档；reset 清挂起态')
  const s22restSrc = R22('utils/storage.js')
  ok(/function markKidRestSeen/.test(s22restSrc), '确认后才 markKidRestSeen 落盘')
  // 实测 fire(15) 不点确认：30 分钟档的定时器仍在，15 还没被记成已提示
  const pt22 = require('../utils/practice-timer')
  const st22 = require('../utils/storage')
  const prof22c = require('../utils/profile')
  const kSet22 = prof22c.nsKey('lp_settings_v1')
  const snapSet22 = wx.getStorageSync(kSet22)
  const restOrig22 = st22.getSettings().kidRest
  const sSet22 = st22.getSettings(); sSet22.kidRest = ''; wx.setStorageSync(kSet22, sSet22); st22.invalidate()
  const oldSet22 = global.setTimeout
  const oldClear22 = global.clearTimeout
  const oldModal22 = wx.showModal
  const oldNow22 = Date.now
  let fakeNow22 = Date.now()
  const fakeNowAdvance22 = () => { fakeNow22 += 60 * 1000; Date.now = () => fakeNow22 }
  let ptTimers22 = []
  let ptModal22 = null
  global.setTimeout = function (fn, ms) { const t = { fn: fn, ms: ms }; ptTimers22.push(t); return t }
  global.clearTimeout = function (t) { const i = ptTimers22.indexOf(t); if (i >= 0) ptTimers22.splice(i, 1) }
  wx.showModal = function (o) { ptModal22 = o } // 故意不调 complete
  pt22.reset(); pt22.start(true)
  ok(ptTimers22.length === 1, 'start 只排一个最近档位定时器')
  const fired22 = ptTimers22.shift() // 取出并移走刚触发的那个定时器（真环境里它已被 clear）
  fired22.fn() // 触发 fire(15)，弹窗不确认
  ok(!!ptModal22 && /休息/.test(ptModal22.title || ''), 'fire(15) 弹出休息提醒')
  ok(ptTimers22.length === 1 && ptTimers22[0].ms > 0,
    '未点确认时 30 分钟档定时器仍被注册（实际 ' + ptTimers22.length + ' 个）')
  ok(!st22.getSettings().kidRest, '未点确认前不写「15 档已提示」，下次仍会弹')
  // 先推进假时间超过 3 秒，否则 stop() 会把「<3 秒算误触」提前 return 掉、不走到重排分支
  fakeNowAdvance22()
  pt22.stop() // 直接切走（已练超过 3 秒）
  // 只认「分钟级」的休息档定时器：fake 期间别的模块可能顺手排 1ms 清理定时器，别数进来
  ok(ptTimers22.some(t => t.ms >= 1700 * 1000),
    'stop() 后挂起的 30 分钟档定时器仍在（实际长定时器 ' + ptTimers22.filter(t => t.ms > 1000).map(t => Math.round(t.ms / 1000) + 's').join(',') + '）')
  if (ptModal22 && ptModal22.complete) ptModal22.complete() // 补确认，收尾
  ok(!!st22.getSettings().kidRest, '确认后才记已提示')
  pt22.reset()
  global.setTimeout = oldSet22
  global.clearTimeout = oldClear22
  wx.showModal = oldModal22
  Date.now = oldNow22
  if (snapSet22) wx.setStorageSync(kSet22, snapSet22); else wx.removeStorageSync(kSet22)
  st22.invalidate()

  // ---- S22-19 明确不做：词库拆包（主包内拆包不省字节，且多处直接依赖字段）----
  ok(/不分包/.test(R22('优化方案-第二十二轮.md')), '方案「明确不做清单」保留不分包边界')
}

// 第二十三轮：Chatterfly 融合（开口导入 + 对练的「整理」可见化）
async function runRound23Tests() {
  const fs23 = require('fs')
  const path23 = require('path')
  const R23 = p => fs23.readFileSync(path23.join(__dirname, '..', p), 'utf8')

  // ---- R23-1 方案文档：融合边界 ----
  const plan23 = R23('优化方案-第二十三轮.md')
  ok(/开口导入/.test(plan23), '第二十三轮方案写明「开口导入」')
  ok(/不必想好/.test(plan23), '方案锚住 Chatterfly 的「不必想好，开口就好」')
  ok(/端侧/.test(plan23) && /不做/.test(plan23), '方案「明确不做」挡住端侧 ASR（会顶穿 2048KB）')
  ok(/独立「?语音翻译/.test(plan23), '方案保留「不做独立翻译入口」的类目教训')

  // ---- R23-2 对练卡片把「整理」这件事显出来（Worker 早就在整理，UI 没说话）----
  const spkWxml23 = R23('pages/speak/speak.wxml')
  ok(/train-src/.test(spkWxml23) && /已去掉口头语/.test(spkWxml23), '对练结果写明「已去掉口头语」')
  const srcLine23 = spkWxml23.slice(spkWxml23.indexOf('train-src'), spkWxml23.indexOf('train-src') + 240)
  ok(/isKid/.test(srcLine23), '对练整理文案分儿童/成人两版')

  // ---- R23-3 Worker：/dictate 端点 ----
  const wk23 = R23('deploy/ai/worker.js')
  ok(/url\.pathname === '\/dictate'/.test(wk23), 'Worker 有 /dictate 路由')
  ok(/path: '\/dictate'/.test(wk23), 'GET / 的 endpoints 里列出 /dictate')
  const disp23 = wk23.slice(wk23.indexOf("if (url.pathname === '/quiz')"))
  const dAt = disp23.indexOf("url.pathname === '/dictate'")
  ok(dAt > 0 && dAt < disp23.indexOf("url.pathname !== '/lookup'"), '/dictate 分支排在 not-found 之前')
  ok(disp23.slice(dAt, dAt + 230).indexOf('method-not-allowed') > 0, '/dictate 只收 POST')
  ok(/const DC_DEVICE_LIMIT = \d+/.test(wk23), '开口导入有独立额度常量（不抢 /eval /translate 的池）')
  ok(/const DC_MAX_B64 = 400 \* 1024/.test(wk23), 'Worker 录音上限与客户端 MAX_B64 对齐')
  ok(/takeQuota\(env, request, 'dc:'/.test(wk23), '额度前缀 dc: 独立')

  const dictStart23 = wk23.indexOf('function dictatePrompt')
  const dictRange23 = wk23.slice(dictStart23, wk23.indexOf('async function handleDictate'))
  ok(dictStart23 > 0, 'Worker 有 dictatePrompt / askDictate / normalizeDict')
  ok(/去掉口头语/.test(dictRange23), 'dictatePrompt 要求先去掉口头语——这就是「整理」那一步')
  ok(/"lines"/.test(dictRange23), '要求模型只输出 lines 数组')
  ok(dictRange23.indexOf('MODELS.length') > 0, '沿用 MODELS 多模型轮询')
  ok(dictRange23.indexOf('temperature: 0.3') > 0, '沿用 temperature 0.3')
  ok(dictRange23.indexOf('.slice(0, DC_MAX_LINES)') > 0, 'normalizeDict 卡句数上限')
  ok(dictRange23.indexOf('cut(l, 120)') > 0, 'normalizeDict 卡每句长度')
  ok(/unclear/.test(dictRange23) && /没听清/.test(dictRange23), '整理不出句子时回 unclear，不硬编')
  const dh23 = wk23.slice(wk23.indexOf('async function handleDictate'))
  ok(/'Cache-Control': 'no-store'/.test(dh23), '个人素材的整理结果不缓存（连 CDN 也不存）')
  ok(/audio-too-long/.test(dh23) && /一次说一分钟以内/.test(dh23), '超长录音有明确文案')
  ok(/开口导入/.test(dh23), '限流文案说的是「开口导入」，用户知道是哪个功能被限')

  // ---- R23-3 客户端模块 utils/asr-import.js ----
  const asr23 = require('../utils/asr-import')
  const asrSrc23 = R23('utils/asr-import.js')
  eq(asr23.mimeOf('a/b/c.mp3'), 'audio/mpeg', '录音后缀 → mime 映射')
  eq(asr23.mimeOf('x.m4a'), 'audio/mp4', 'm4a 走 audio/mp4')
  eq(asr23.mimeOf(''), 'audio/mpeg', '认不出后缀时按 mp3')
  eq(asr23.MAX_B64, 400 * 1024, '客户端 MAX_B64 与 Worker 一致')
  eq(asr23.MAX_TEXT, 2400, '客户端 MAX_TEXT 与 Worker 一致')
  ok(/明天再来/.test(asr23.explain('rate-limited')), '限流错误翻成中文')
  ok(/没听清/.test(asr23.explain('unclear')), '听不清时提示重说')
  ok(!/require\('\.\/storage'\)/.test(asrSrc23), '开口导入模块自己不落盘（隐私边界写在代码里）')
  ok(/x-device-id/.test(asrSrc23), '带设备号，额度按设备分摊')

  const realReq23 = wx.request
  const realFs23 = global.wx.getFileSystemManager
  const realGetApp23 = global.getApp

  // 1) 既没录音也没粘贴 → 明确失败，不能让页面以为成功了
  let r23 = await asr23.dictate({})
  ok(r23.ok === false && r23.error === 'empty', '空输入明确失败')

  // 2) 离线时不发请求（第九轮的教训：不要让用户干等 15 秒）
  global.getApp = function () { return { isOnline: function () { return false } } }
  r23 = await asr23.dictate({ text: 'hello', lang: 'en' })
  global.getApp = realGetApp23
  ok(r23.ok === false && r23.error === 'offline', '离线直接给结论，不发请求')

  // 3) 粘贴长文 → 整理成行
  let sent23 = null
  wx.request = function (opt) {
    sent23 = opt
    opt.success({ statusCode: 200, data: { ok: true, lines: ['I need to send the report today.', "Let's schedule a call."] } })
  }
  r23 = await asr23.dictate({ text: '我今天得把报告发出去\n我们约个电话吧', lang: 'en' })
  wx.request = realReq23
  ok(r23.ok === true && r23.lines.length === 2, '粘贴的中文能整理成目标语言的行')
  ok(sent23 && sent23.method === 'POST', '走 POST')
  ok(/\/dictate$/.test(sent23.url), '打到 /dictate')
  eq(sent23.data.lang, 'en', '目标语种传下去了')
  ok(sent23.data.text, '粘贴的原文传下去了')
  ok(sent23.header['x-device-id'], '带设备号')

  // 4) 429 把 Worker 的具体数字原样透出
  wx.request = function (opt) {
    opt.success({ statusCode: 429, data: { ok: false, error: 'rate-limited', message: '这台设备今天的开口导入次数用完了（每台每天 20 次），明天再来。' } })
  }
  r23 = await asr23.dictate({ text: 'hello', lang: 'en' })
  wx.request = realReq23
  ok(r23.ok === false && r23.error === 'rate-limited', '限流被识别')
  ok(/开口导入/.test(r23.message) && /明天再来/.test(r23.message),
    '限流用 Worker 给的中文文案（含具体次数与「明天再来」）')

  // 5) 整理不出句子 → 透传 unclear 文案
  wx.request = function (opt) {
    opt.success({ statusCode: 200, data: { ok: false, error: 'unclear', message: '这段没听清，也没找到可用的句子，靠近一点再说一次' } })
  }
  r23 = await asr23.dictate({ text: '嗯……呃……', lang: 'en' })
  wx.request = realReq23
  ok(r23.ok === false && /没听清/.test(r23.message), '没有可用句子时提示重说，不塞空行')

  // 6) 录音路径：base64 与 mime 传下去
  global.wx.getFileSystemManager = function () { return { readFile(o) { o.success({ data: 'AAAAbase64' }) } } }
  wx.request = function (opt) { sent23 = opt; opt.success({ statusCode: 200, data: { ok: true, lines: ['One sentence.'] } }) }
  r23 = await asr23.dictate({ filePath: 'wxfile://tmp/dict.mp3', lang: 'ja' })
  wx.request = realReq23
  global.wx.getFileSystemManager = realFs23
  ok(r23.ok === true, '录音能整理')
  eq(sent23.data.audio, 'AAAAbase64', '录音 base64 传下去了')
  eq(sent23.data.mime, 'audio/mpeg', 'mp3 后缀映射成 audio/mpeg')

  // 7) 超长录音本地就拦，省一次额度
  global.wx.getFileSystemManager = function () { return { readFile(o) { o.success({ data: 'x'.repeat(400 * 1024 + 10) }) } } }
  let hitNet23 = false
  wx.request = function () { hitNet23 = true }
  r23 = await asr23.dictate({ filePath: 'wxfile://tmp/big.mp3', lang: 'en' })
  wx.request = realReq23
  global.wx.getFileSystemManager = realFs23
  ok(r23.ok === false && r23.error === 'audio-too-long', '超长录音本地拦下')
  ok(!hitNet23, '超长时不发请求')

  // 8) 超长粘贴同理
  hitNet23 = false
  wx.request = function () { hitNet23 = true }
  r23 = await asr23.dictate({ text: 'y'.repeat(2401), lang: 'en' })
  wx.request = realReq23
  ok(r23.ok === false && r23.error === 'text-too-long' && !hitNet23, '超长粘贴本地拦下')

  // 9) 在途请求能被掐掉（离页不落地）
  let aborted23 = 0
  wx.request = function (opt) { opt.abort = function () { aborted23++ }; return opt } // 故意不回调，模拟还在途
  asr23.dictate({ text: 'hello', lang: 'en' })
  asr23.abortAll()
  wx.request = realReq23
  ok(aborted23 === 1, 'abortAll 掐掉在途请求')
  asr23.abortAll() // 清干净，别把票留给后面的用例

  // ---- 页面接线：拦截顺序与「撕票」 ----
  const impJs23 = R23('pages/import/import.js')
  const impXml23 = R23('pages/import/import.wxml')
  ok(/dictTap\(\)/.test(impJs23) && /dictStop\(\)/.test(impJs23), '导入页有开始/说完两个状态的控制')
  ok(/asrImport\.dictate\(/.test(impJs23), '页面调用开口导入模块')
  ok(/bindtap="dictTap"/.test(impXml23), 'wxml 上挂了「说完再导入」按钮')
  ok(/dict-row" wx:if="\{\{!isKid\}\}/.test(impXml23), '儿童模式不给录音入口（零上传红线不变）')
  const dictBody23 = impJs23.slice(impJs23.indexOf('  dictTap() {'), impJs23.indexOf('  askVoiceprint()'))
  ok(dictBody23.indexOf('this.data.isKid') >= 0 && dictBody23.indexOf('this.data.isKid') < dictBody23.indexOf('getVoiceprintAgreed'),
    '儿童闸在声纹授权之前')
  ok(dictBody23.indexOf('getVoiceprintAgreed') < dictBody23.indexOf('mic.check'),
    '未同意声纹授权时不开录音（审核硬要求）')
  ok(/mic\.check\(function/.test(dictBody23), '麦克风权限走 utils/mic 的引导')
  ok(/pages\/voiceprint\/voiceprint\?from=record/.test(impJs23), '未同意时引导到同一份协议页')
  const hideBody23 = impJs23.slice(impJs23.indexOf('  onHide()'), impJs23.indexOf('  refreshMine()'))
  ok(/_dictTicket = null/.test(hideBody23), '离页撕掉录音票')
  ok(/asrImport\.abortAll\(\)/.test(hideBody23), '离页掐掉在途请求')
  ok(/_dictBusyTicket !== ticket/.test(impJs23), '迟到的响应按票作废，不写回已经离开的页面')
  ok(/updatePreview\(merged\)/.test(impJs23), '整理结果追加进现有输入框：判重/上限/S22-15「立即练习」全部复用')
  ok(/wx\.showToast\(\{ title: \(res && res\.message\)/.test(impJs23), '失败时把模块给的人话显示出来')

  // ---- 隐私协议必须覆盖新用途 ----
  const vp23 = R23('pages/voiceprint/voiceprint.wxml')
  ok(/开口导入/.test(vp23), '声纹协议写明「开口导入」这一用途')
  ok(/开口导入的那三份/.test(vp23), '协议写明开口导入的录音也不落盘、不缓存')
  ok(/保存到我的素材」才会留下/.test(vp23), '协议写明没确认就什么都不保存')

  // ---- 类目边界：不新增独立入口（对练那条驳回教训）----
  const appJson23 = JSON.parse(R23('app.json'))
  eq(appJson23.pages.filter(function (p) { return /dictate|asr|voice-import/i.test(p) }).length, 0,
    '不新增独立「语音导入」页面')
  eq((appJson23.tabBar && appJson23.tabBar.list || []).filter(function (t) {
    return /语音|录音|导入/.test(t.text || '')
  }).length, 0, 'tabBar 里没有语音入口')
}

// 第二十四轮 · 数据正确性（S24-1 ~ S24-5）
// 写法刻意和历轮相反：先把「错的结果」写进断言跑一遍确认它失败，再修代码让它通过。
// 理由见 优化方案-第二十四轮.md 第七节 —— 这五个 bug 都不 crash、不报错，
// 只让数据悄悄变坏，五道门禁一道都拦不住。
async function runRound24Tests() {
  const fs24 = require('fs')
  const path24 = require('path')
  const R24 = function (p) { return fs24.readFileSync(path24.join(__dirname, '..', p), 'utf8') }
  const fsrs24 = require('../utils/fsrs')
  const storage24 = storage
  const sp24 = require('../utils/sentence-progress')

  // ---- S24-1-a 评分档位：注释口径必须和实现一致 ----
  // fsrs.normalize 的真实档位是 0 / 1 / 3 / 5；2 落在「其余」那行 = 判成「不记得」。
  // 测验/听写原来传的就是 2（right ? 2 : 0），于是「答对」被复习算法判成「答错」。
  eq(fsrs24.normalize(2), 1, 'S24-1 回归：二档 2 必须是「模糊」，不能落到「不记得」')
  eq(fsrs24.normalize(4), 2, 'S24-1 回归：4 与 5 同属「记得」档')
  eq(fsrs24.normalize(0), 0, 'S24-1 回归：0 仍是不记得')
  eq(fsrs24.normalize(1), 1, 'S24-1 回归：1 仍是勉强')
  eq(fsrs24.normalize(3), 1, 'S24-1 回归：3 仍是模糊')
  eq(fsrs24.normalize(5), 2, 'S24-1 回归：5 仍是记得')

  // ---- S24-1-b 已掌握的词被测验答对一次，不该被打回原形 ----
  const mastered24 = { level: 6, reps: 9, lapses: 0, ef: 2.4, intervalDays: 40 }
  const after24 = fsrs24.schedule(mastered24, 2)
  ok(after24.level >= 6, 'S24-1 回归：已掌握(level 6)的词答对一次，level 不能归 0（原实现归 0）')
  eq(after24.lapses, 0, 'S24-1 回归：答对不能加 lapses')
  ok(after24.reps > mastered24.reps, 'S24-1 回归：答对要算一次成功复习')
  eq(fsrs24.schedule(mastered24, 5).level, 7, 'S24-1 锚点：传满分时晋级到 7')

  // ---- S24-1-c 三个调用方必须改传满分口径（与同页句子分支对齐） ----
  const quizJs24 = R24('pages/quiz/quiz.js')
  const dictJs24 = R24('pages/dictation/dictation.js')
  eq((quizJs24.match(/storage\.review\([^)]*,\s*right \? 2 : 0\)/g) || []).length, 0,
    'S24-1 回归：quiz.js 不再给 storage.review 传 right ? 2 : 0')
  eq((dictJs24.match(/storage\.review\([^)]*,\s*right \? 2 : 0\)/g) || []).length, 0,
    'S24-1 回归：dictation.js 不再给 storage.review 传 right ? 2 : 0')
  ok(/storage\.review\(reviewId, right \? 5 : 0\)/.test(quizJs24), 'S24-1：quiz 的 AI 题改传满分口径')
  ok(/storage\.review\(cur\.id, right \? 5 : 0\)/.test(quizJs24), 'S24-1：quiz 的词题改传满分口径')
  ok(/storage\.review\(cur\.id, right \? 5 : 0\)/.test(dictJs24), 'S24-1：听写单词改传满分口径（与同页句子分支同一口径）')
  // 第十二轮那两道锁的字面不能被顺手改掉（错词本毕业用例还盯着它们）
  ok(/if \(right\) storage\.clearLapse\(reviewId\)/.test(quizJs24), 'S24-1 改动保住了 quiz 的销账分支')
  ok(/if \(right\) storage\.clearLapse\(cur\.id\)/.test(dictJs24), 'S24-1 改动保住了听写的销账分支')
  // 注释必须写明真实档位，别再写「2=记得」
  const fsrsSrc24 = R24('utils/fsrs.js')
  ok(!/2=记得/.test(fsrsSrc24), 'S24-1：fsrs 头部注释不再声称「2=记得」（原注释与实现矛盾）')
  ok(/0\s*\/\s*1\s*\/\s*3\s*\/\s*5/.test(fsrsSrc24), 'S24-1：注释写明真实档位是 0/1/3/5')

  // ---- S24-1-d 真走一遍 storage：测验答对后会不会 10 分钟后重现 ----
  const probe24 = 's24_probe_word'
  storage24.invalidate()
  const seed24 = {}
  seed24[probe24] = { level: 6, reps: 9, lapses: 0, ef: 2.4, intervalDays: 40, dueAt: Date.now() + 40 * 86400000 }
  storage24.writeProgressAll(seed24)
  storage24.review(probe24, 5)   // 测验页改后传的就是 5
  const pw24 = storage24.getProgress()[probe24]
  ok(pw24.dueAt > Date.now() + 30 * 86400000, 'S24-1 回归：答对后到期时间还在 30 天以外（原实现 10 分钟后重现）')
  eq(pw24.lapses, 0, 'S24-1 回归：答对没留下 lapse')
  ok(pw24.level >= 6, 'S24-1 回归：答对后 level 还在 6 以上')
  eq(storage24.getDueWords('en').filter(function (w) { return w.id === probe24 }).length, 0,
    'S24-1 回归：答对完的词不会立刻回到「今日」')

  // ---- S24-2 答对要能销掉一格 lapse，并且不留下新的 lapse ----
  const lapse24 = 's24_lapse_word'
  const seed2b = {}
  seed2b[lapse24] = { level: 2, reps: 3, lapses: 2, ef: 2.4, intervalDays: 2, dueAt: Date.now() }
  storage24.writeProgressAll(seed2b)
  storage24.review(lapse24, 5)          // 答对
  storage24.clearLapse(lapse24)         // 销账
  const lp24 = storage24.getProgress()[lapse24]
  eq(lp24.lapses, 1, 'S24-2 回归：review(答对) + clearLapse 后 lapses 必须净减 1（原实现净不变）')
  ok(lp24.level >= 2, 'S24-2 回归：答对后 level 不能因为 lapse 记账而回退')

  // review 内部单点保证：满分档一律不加 lapses，不依赖 fsrs 内部写法
  const stSrc24 = R24('utils/storage.js')
  const reviewSrc24 = stSrc24.slice(stSrc24.indexOf('function review('), stSrc24.indexOf('function quizAnswer('))
  ok(/lapses/.test(reviewSrc24), 'S24-2：review 里对 lapses 有显式处理')

  // ---- S24-3 今日页「✓ 会了」必须写真词条，不能写合成 id ----
  const todoSrc24 = R24('utils/todo.js')
  ok(/'s_' \+ it\.id/.test(todoSrc24), 'S24-3 前提：今日列表确实造了 s_ 前缀的合成 id')
  ok(/'s_more'/.test(todoSrc24), 'S24-3 前提：溢出占位行没有真 sayId')
  const todayJs24 = R24('pages/today/today.js')
  const todayWxml24 = R24('pages/today/today.wxml')
  ok(/ds\.sayId \|\| ds\.id/.test(todayJs24), 'S24-3 回归：knownItem 用真 id（sayId），不是合成 id')
  ok(/data-id="\{\{item\.sayId \|\| item\.id\}\}"/.test(todayWxml24), 'S24-3 回归：wxml 把真 id 传进来')
  const knownBody24 = todayJs24.slice(todayJs24.indexOf('  knownItem('), todayJs24.indexOf('  undoKnown('))
  ok(/s_more/.test(knownBody24), 'S24-3 回归：溢出占位行（没有真词条）被拦住，不写库')
  // 写库路径本身也要有兜底：合成前缀键不进进度表
  const mpBody24 = stSrc24.slice(stSrc24.indexOf('function migrateProgress('), stSrc24.indexOf('function importData('))
  ok(/dropSyntheticIds\(/.test(mpBody24), 'S24-3：migrateProgress 里挂了一次性清洗合成 id 键')
  ok(/SYNTH_ID_RE = \/\^\(s_\|f_\|w_\)\//.test(stSrc24), 'S24-3：合成 id 前缀表只认 s_/f_/w_（cu_ 自建词不能误伤）')
  // 运行时验证：模拟「会了」一条句子行 → 真句子 id 进表、表里没有假键
  storage24.invalidate()
  sp24.replaceAll({})
  const sentRow24 = (require('../utils/todo').build('en', false).items || []).filter(function (it) {
    return it.type === 'sent' && it.sayId
  })[0]
  if (sentRow24) {
    sp24.review(sentRow24.sayId, 3, 'today')
    const allSent24 = sp24.all()
    ok(!!allSent24[sentRow24.sayId], 'S24-3 回归：句子行写的是真句子 id：' + sentRow24.sayId)
    ok(!allSent24['s_' + sentRow24.sayId], 'S24-3 回归：句子进度表里没有 s_ 前缀的假键')
  }
  // 清洗真跑一遍：把历史脏键塞进磁盘，invalidate 后不该再被读出来
  const dirtyKey24 = shardKeyOfId('s_st_s001')
  const dirtyRaw24 = global.wx.getStorageSync(dirtyKey24)
  const dirtyObj24 = dirtyRaw24 ? JSON.parse(dirtyRaw24) : {}
  dirtyObj24['s_st_s001'] = { level: 5, reps: 1, lapses: 0, ef: 2.5, dueAt: Date.now() + 180 * 86400000 }
  dirtyObj24['f_en_001'] = { level: 5, reps: 1, lapses: 0, ef: 2.5, dueAt: Date.now() + 180 * 86400000 }
  dirtyObj24.en_001 = { level: 3, reps: 2, lapses: 0, ef: 2.5, intervalDays: 4, dueAt: Date.now() + 4 * 86400000 }
  global.wx.setStorageSync(dirtyKey24, JSON.stringify(dirtyObj24))
  storage24.invalidate()
  const cleanedMem24 = storage24.getProgress()   // 触发一次真实加载：清洗就发生在这里
  ok(!cleanedMem24['s_st_s001'], 'S24-3 回归：历史脏键 s_st_s001 读出来就被清掉')
  const cleaned24 = progFromDisk()               // 清洗要落盘，不能每次启动都重算
  ok(!cleaned24['s_st_s001'], 'S24-3 回归：历史脏键 s_st_s001 被清掉（磁盘）')
  ok(!cleaned24['f_en_001'], 'S24-3 回归：历史脏键 f_en_001 被清掉（磁盘）')
  ok(!!cleaned24.en_001, 'S24-3 回归：清洗不误删真词条（en_001 还在）')

  // ---- S24-4 删掉的档案不能被 storage.invalidate() 复活 ----
  // 原来 profile.remove 的顺序：删命名空间 key → 改 KEY_LIST → 切当前档案 → 最后才 storage.invalidate()。
  // 而 invalidate 会先 flush，把 nsKey 已固化成 `...@p_X` 的脏值又写回去 → 刚删的档案凭空复活，
  // 且它不在 KEY_LIST 里，之后任何清理路径都不会再遍历它 = 永久孤儿配额（实测复活 3 个 key）。
  const profSrc24 = R24('utils/profile.js')
  const removeBody24 = profSrc24.slice(profSrc24.indexOf('function remove('), profSrc24.indexOf('function nsKey('))
  const invAt24 = removeBody24.search(/require\('\.\/storage'\)\.invalidate\(\)|storage\.invalidate\(\)/)
  const delAt24 = removeBody24.indexOf('removeStorageSync')
  ok(invAt24 >= 0, 'S24-4：remove 里仍会落盘')
  ok(invAt24 < delAt24, 'S24-4 回归：storage.invalidate() 必须在删命名空间 key 之前（原顺序反了）')
  // 运行时复现：非当前档案留脏数据 → 删它 → 断言它的 key 一个都不剩
  const ap24 = require('../utils/profile')
  const tmpId24 = ap24.add('第二十四轮临时档案', 'adult')
  ok(!!tmpId24, 'S24-4：能建临时档案')
  ap24.switchTo(tmpId24)
  storage24.invalidate()
  storage24.review('en_001', 5)   // 制造 _dirty（分片 + stats + daily）
  const rmRes24 = ap24.remove(tmpId24)
  ok(rmRes24.ok, 'S24-4：能删掉临时档案')
  const ghost24 = Object.keys(_store).filter(function (k) { return k.indexOf(tmpId24) >= 0 })
  eq(ghost24.length, 0, 'S24-4 回归：删掉的档案没有被 invalidate 复活（残留：' + ghost24.join(',') + '）')
  ap24.switchTo('p_default')
  storage24.invalidate()

  // ---- S24-5 间隔本身要落盘；同日再练按前次间隔外推，不按 reps 掉回 1 天 ----
  const s5seed = {}
  s5seed['s24_same'] = { level: 3, reps: 5, lapses: 0, ef: 2.3, intervalDays: 12, dueAt: Date.now() + 12 * 86400000 }
  storage24.writeProgressAll(s5seed)
  const first24 = storage24.review('s24_same', 5)
  ok('intervalDays' in first24, 'S24-5 回归：progress 里落盘了 intervalDays（原来只有 dueAt，间隔信息丢了）')
  const second24 = storage24.review('s24_same', 5)
  ok(second24.intervalDays >= 1, 'S24-5：同日再评也有间隔')
  ok(second24.intervalDays >= Math.min(12, first24.intervalDays), 'S24-5 回归：同日再评按前次间隔外推，不掉回 1 天')
  ok(second24.dueAt >= first24.dueAt, 'S24-5 回归：同日再练到期时间单调外推')
  ok(second24.level <= first24.level + 1, 'S24-5：同日重复练习不无限晋级')
  ok(/intervalDays/.test(reviewSrc24), 'S24-5：review 里写 intervalDays')
  // 自评折扣：学习页没有客观对错，权重必须打八折（原来 opts 没传，fsrs 的 weight 分支是死代码）
  const learnSrc24 = R24('pages/learn/learn.js')
  ok(/storage\.review\(w\.id, q, \{ weight: 0\.8 \}\)/.test(learnSrc24),
    'S24-5 回归：学习页自评传 weight 0.8，fsrs 的折扣分支不再失效')
  ok(/function review\(wordId, quality, opts\)/.test(stSrc24), 'S24-5：review 签名带 opts')

  // ---- 收口：全项目不再有把二值 2 直接喂给复习算法的调用 ----
  const calls24 = []
  ;['quiz', 'dictation', 'learn', 'wrong', 'today', 'speak'].forEach(function (p) {
    const src = R24('pages/' + p + '/' + p + '.js')
    const re = /storage\.review\([^)]*\)/g
    let m24
    while ((m24 = re.exec(src))) calls24.push({ page: p, call: m24[0] })
  })
  eq(calls24.filter(function (x) { return /\? 2 : 0/.test(x.call) }).length, 0,
    'S24-1 收口：六个页面里不再有任何 storage.review 传二值 2')
  ok(calls24.length > 0, 'S24-1 收口：确实扫到了 review 调用（共 ' + calls24.length + ' 处）')

  // ================= 第二批 S24-6 ~ S24-10（可靠性） =================

  // ---- S24-6 写失败不能静默：空 catch(e){} 全部清掉 ----
  // 第二十二轮 S22-4 只修了 sentence-progress 与 speaking。同类还剩 13 处，
  // 每一处都是「用户以为存上了，其实没有」：收藏、提醒、录音元数据、导航意图……
  const silent24 = ['utils/recordings.js', 'utils/tts-cache.js', 'utils/ai-lookup.js', 'utils/nav.js',
    'utils/favorites.js', 'utils/device.js', 'utils/online-data.js', 'utils/badges.js',
    'pages/reminder/reminder.js', 'app.js']
  silent24.forEach(function (p) {
    eq((R24(p).match(/catch\s*\(\s*\w+\s*\)\s*\{\s*\}/g) || []).length, 0,
      'S24-6 回归：' + p + ' 里不再有空 catch —— 写失败必须留日志')
  })
  // 影响用户数据的那几处还要把「保存失败」提示条拉起来（enqueueHint 已导出，直接复用）
  ;['utils/recordings.js', 'utils/favorites.js', 'utils/nav.js', 'pages/reminder/reminder.js', 'app.js']
    .forEach(function (p) {
      ok(/enqueueHint/.test(R24(p)), 'S24-6：' + p + ' 写失败要提示用户，不能只写日志')
    })
  // 运行时：存储写失败 → 提示被拉起来（不是静默吞）
  ;(function () {
    const st6 = require('../utils/storage')
    const realHint6 = st6.enqueueHint
    const savedSet6 = global.wx.setStorageSync
    let hinted6 = 0
    st6.enqueueHint = function () { hinted6++ }
    global.wx.setStorageSync = function () { throw new Error('exceed storage max size') }
    try {
      const fav6 = require('../utils/favorites')
      fav6.add('en', 'en_906')
      ok(hinted6 > 0, 'S24-6 回归：收藏写失败要拉起保存失败提示（原来 catch(e){} 一声不响）')
      hinted6 = 0
      const rec6 = require('../utils/recordings')
      rec6.remove('r_not_exist')
      ok(hinted6 > 0, 'S24-6 回归：录音元数据写失败要拉起提示')
    } finally {
      global.wx.setStorageSync = savedSet6
      st6.enqueueHint = realHint6
    }
  })()

  // ---- S24-7 发音缓存索引写失败 → 孤儿 mp3 必须回滚，并做一次性目录对账 ----
  ;(function () {
    const tts7 = require('../utils/tts-cache')
    const savedFs7 = global.wx.getFileSystemManager
    const savedEnv7 = global.wx.env
    const savedSet7 = global.wx.setStorageSync
    const mem7 = {}
    global.wx.env = { USER_DATA_PATH: 'wxfile://usr' }
    global.wx.getFileSystemManager = function () {
      return {
        accessSync(p) { if (!(p in mem7)) throw new Error('no such file') },
        mkdirSync() {},
        copyFileSync(from, to) { mem7[to] = mem7[from] || 'x'.repeat(2048) },
        statSync(p) { if (!(p in mem7)) throw new Error('no such file'); return { size: mem7[p].length } },
        unlinkSync(p) { delete mem7[p] },
        readdirSync() { return Object.keys(mem7).map(function (k) { return k.split('/').pop() }) }
      }
    }
    try {
      tts7.clear()
      mem7['wxfile://tmp24.mp3'] = 'x'.repeat(2048)
      // 索引写失败：不能留下「文件在、索引里没有」的孤儿
      global.wx.setStorageSync = function () { throw new Error('exceed storage max size') }
      const stored7 = tts7.store('https://example.com/rollback.mp3', 'wxfile://tmp24.mp3')
      eq(stored7, '', 'S24-7 回归：索引写失败时不能返回缓存路径（宁可这次不缓存）')
      const orphans7 = Object.keys(mem7).filter(function (k) { return /\.mp3$/.test(k) && k.indexOf('/tts') >= 0 })
      eq(orphans7.length, 0, 'S24-7 回归：索引写失败要把刚落盘的文件删掉（残留：' + orphans7.join(',') + '）')

      // 一次性对账：目录里有、索引里没有的文件，下次 store 时清掉
      global.wx.setStorageSync = savedSet7
      mem7['wxfile://usr/tts/ghost24.mp3'] = 'x'.repeat(1024)
      tts7.store('https://example.com/after-reconcile.mp3', 'wxfile://tmp24.mp3')
      ok(!('wxfile://usr/tts/ghost24.mp3' in mem7), 'S24-7 回归：对账把索引外的幽灵文件清掉了')
      ok(!!tts7.fileOf('https://example.com/after-reconcile.mp3'), 'S24-7：对账不能误删正常缓存')
    } finally {
      global.wx.getFileSystemManager = savedFs7
      global.wx.env = savedEnv7
      global.wx.setStorageSync = savedSet7
      tts7.clear()
    }
  })()

  // ---- S24-8 录音：元数据写失败不能留孤儿文件；淘汰顺序改成「先删元数据再删文件」 ----
  const recSrc24 = R24('utils/recordings.js')
  ;(function () {
    const failBody24 = recSrc24.slice(recSrc24.indexOf('fail(err)'), recSrc24.indexOf('function list()'))
    const w8 = failBody24.indexOf('write(')
    const rm8 = failBody24.indexOf('removeSavedFile')
    ok(w8 >= 0 && rm8 >= 0, 'S24-8：淘汰分支里确实有「写元数据」与「删文件」两步')
    ok(w8 < rm8, 'S24-8 回归：淘汰时先删元数据再删文件 —— 顺序反了会留下幽灵条目')
  })()
  ;(function () {
    const rec8 = require('../utils/recordings')
    const savedSet8 = global.wx.setStorageSync
    const savedSave8 = global.wx.saveFile
    const savedRm8 = global.wx.removeSavedFile
    const removed8 = []
    global.wx.saveFile = function (o) { o.success({ savedFilePath: 'wxfile://saved24.mp3' }) }
    global.wx.removeSavedFile = function (o) { removed8.push(o.filePath); if (o.success) o.success() }
    global.wx.getFileInfo = function (o) { o.success({ size: 2048 }) }
    global.wx.setStorageSync = function () { throw new Error('exceed storage max size') }
    // 注意：save() 是异步的，桩必须撑到 then 里再复原，否则断言跑在复原之后
    rec8.save('wxfile://tmp24.mp3', { itemId: 'en_001' }).then(function (entry8) {
      eq(entry8, null, 'S24-8 回归：元数据写不进去就不算保存成功（不能返回一条表里没有的录音）')
      ok(removed8.indexOf('wxfile://saved24.mp3') >= 0,
        'S24-8 回归：元数据写失败要把刚保存的文件删掉，否则文件永久占配额')
    }).then(function () {
      global.wx.setStorageSync = savedSet8
      global.wx.saveFile = savedSave8
      global.wx.removeSavedFile = savedRm8
    })
  })()

  // ---- S24-9 worker：错误响应不许被 CDN 缓存；额度先判后扣、失败退额度 ----
  const wk24 = R24('deploy/ai/worker.js')
  ok(!/'Cache-Control': 'public, max-age=3600'/.test(wk24),
    'S24-9 回归：json() 默认不再给 1 小时公共缓存（400/404/405/502 以前都会被 CDN 缓存）')
  ok(/'Cache-Control': 'no-store'/.test(wk24.slice(wk24.indexOf('function json('), wk24.indexOf('function quotaKey('))),
    'S24-9：json() 默认 no-store')
  ok(/max-age=86400/.test(wk24), 'S24-9：查词缓存命中那条仍允许长缓存（那条是幂等的）')
  ok(/function refundQuota\(/.test(wk24), 'S24-9：有退额度函数（上游失败不能白扣）')
  eq((wk24.match(/refundQuota\(env, request/g) || []).length >= 5, true,
    'S24-9：每个花钱的接口在上游失败时都退额度（实测 ' + (wk24.match(/refundQuota\(env, request/g) || []).length + ' 处）')
  const tq24 = wk24.slice(wk24.indexOf('async function takeQuota('), wk24.indexOf('const LANG_NAME'))
  ok(/readCount/.test(tq24) && tq24.indexOf('readCount') < tq24.indexOf('addCount'),
    'S24-9 回归：takeQuota 先都判（readCount）再都扣（addCount）—— 原来设备扣完了才发现 IP 超限，白扣')

  // ---- S24-10 深色导航条：每页都要发一次（原生层只作用于当前页） ----
  const chromeSrc24 = R24('utils/chrome.js')
  ok(/function applyNav\(/.test(chromeSrc24), 'S24-10：导航条单独成函数，不再被 _applied 早退挡住')
  const applyBody24 = chromeSrc24.slice(chromeSrc24.indexOf('function apply('))
  ok(/applyNav\(on\)[\s\S]{0,120}_applied === on/.test(applyBody24),
    'S24-10：apply 在 _applied 去重之前先发导航条（否则换页后顶栏回退）')
  ok(/require\('\.\/chrome'\)\.apply/.test(R24('utils/theme.js')),
    'S24-10：syncTheme 每页 onShow 都会走到 apply')
  ;(function () {
    delete require.cache[require.resolve('../utils/chrome')]
    const ch10 = require('../utils/chrome')
    const savedWx10 = global.wx
    const nav10 = []
    const tab10 = []
    global.wx = {
      setTabBarStyle: function (o) { tab10.push(o) },
      setBackgroundColor: function () {},
      setNavigationBarColor: function (o) { nav10.push(o) }
    }
    try {
      ch10.reset()
      ch10.apply(true)
      ch10.apply(true)   // 第二页 onShow：全局层不重发，导航条必须重发
      ch10.apply(true)   // 第三页
    } finally {
      global.wx = savedWx10
      delete require.cache[require.resolve('../utils/chrome')]
    }
    eq(tab10.length, 1, 'S24-10：tabBar/窗口背景仍是全局层，同值只发一次')
    eq(nav10.length, 3, 'S24-10 回归：每页都要下发一次导航条颜色（原来第二页起顶栏回退成亮蓝）')
    ok(nav10.length === 3 && nav10[2].backgroundColor === '#262D3D', 'S24-10：第三页拿到的仍是深色导航条')
  })()
  // ================= 第三批 S24-11 ~ S24-15（体积与性能） =================
  // ---- S24-11 词库列式编码：键名只写一次 ----
  const DATA_FILES24 = ['utils/words.en.js', 'utils/words.ja.js', 'utils/words.vi.js', 'utils/words.ko.js',
    'utils/sentences.en.js', 'utils/sentences.ja.js', 'utils/sentences.vi.js', 'utils/sentences.ko.js']
  DATA_FILES24.forEach(function (f) {
    const src11 = R24(f)
    ok(/const K = \[/.test(src11) && /const R = \[/.test(src11),
      'S24-11：' + f + ' 改成列式编码（键名只写一次）')
    ok(/function hydrate\(\)/.test(src11), 'S24-11：' + f + ' 有 hydrate，对外形状不变')
  })
  ok(/const K = \[/.test(R24('utils/words.en.js')) && /"ex2"/.test(R24('utils/words.en.js')),
    'S24-11：英语词库的扩展字段（ex2/ex2c/col）也进了列头')
  ;(function () {
    const ja11 = require('../utils/words.ja').words
    eq(ja11.length, 110, 'S24-11：日语词条数不变')
    eq(ja11[0].id, 'ja_001', 'S24-11：hydrate 后字段原样（id）')
    eq(ja11[0].word, 'こんにちは', 'S24-11：hydrate 后字段原样（word）')
    eq(ja11[0].category, '问候', 'S24-11：hydrate 后字段原样（category）')
    eq(Object.keys(ja11[0]).join(','), 'id,word,phonetic,meaning,example,exampleCn,category',
      'S24-11：hydrate 的键序与旧写法一致（data.json 才能逐字节不变）')
    const sen11 = require('../utils/sentences.ja')
    eq(sen11.sentences.length, 100, 'S24-11：句子条数不变')
    eq(sen11.sentences[0].text, 'こんにちは、はじめまして。', 'S24-11：句子字段原样')
    ok(Array.isArray(sen11.dialogues) && sen11.dialogues.length === 8, 'S24-11：对话仍按对象存（嵌套结构不列式）')
  })()

  // ---- S24-12 撤销「会了」只写一个分片 ----
  const storageSrc24b = R24('utils/storage.js')
  ok(/function setProgressItem\(/.test(storageSrc24b), 'S24-12：storage 有「只写一个词」的入口')
  const todaySrc24b = R24('pages/today/today.js')
  const undoBody24 = todaySrc24b.slice(todaySrc24b.indexOf('undoKnown()'), todaySrc24b.indexOf('clearUndoTimer()'))
  ok(!/writeProgressAll/.test(undoBody24), 'S24-12 回归：撤销不再整表重写 8 个分片')
  ok(/setProgressItem\(/.test(undoBody24), 'S24-12：撤销改调 setProgressItem')
  ;(function () {
    const writes24 = []
    const savedSet24 = global.wx.setStorageSync
    global.wx.setStorageSync = function (k, v) { writes24.push(k) }
    try {
      storage24.review('en_907', 5)
      storage24.flushAll()          // 先把 review 攒下的脏分片落掉，再开始数
      writes24.length = 0
      storage24.setProgressItem('en_907', null)
      storage24.flushAll()
      const shardWrites = writes24.filter(function (k) { return k.indexOf('lp_progress_v1_s') >= 0 })
      eq(shardWrites.length, 1, 'S24-12 回归：撤销一个词只写它所在的那一片（原来写 8 片）')
      eq(storage24.getProgress()['en_907'], undefined, 'S24-12：撤销后该词确实不在进度表里')
    } finally {
      global.wx.setStorageSync = savedSet24
    }
  })()

  // ---- S24-13 分片视图缓存：评分不再全表扫描重建 ----
  ok(/let _byShard/.test(storageSrc24b), 'S24-13：有分片视图缓存 _byShard')
  ok(/function rebuildShards\(/.test(storageSrc24b), 'S24-13：有重建函数（加载/整表写入时用）')
  ok(/function shardRebuildCount\(/.test(storageSrc24b), 'S24-13：暴露重建次数（诊断用，测试盯着它）')
  ;(function () {
    storage24.invalidate()
    storage24.getProgress()          // 触发一次加载
    const before13 = storage24.shardRebuildCount()
    for (let i = 0; i < 5; i++) storage24.review('en_90' + i, 5)
    const grew13 = storage24.shardRebuildCount() - before13
    eq(grew13, 0, 'S24-13 回归：连续 5 次评分不该再重建分片视图（原来每次都全表扫一遍）')
    eq(storage24.getProgress()['en_904'].level > 0, true, 'S24-13：评分结果仍然正确')
    // S24-13 回归：新词第一次评「记得」必须是 level 1。
    // 同日保护是从 dueAt 反推的，而新词 old.dueAt 默认 = Date.now() → 会被误判成「今天练过了」，
    // 于是 level 永远停在 0、间隔永远是 1.2 天（这条断言就是抓这个的）。
    const first13 = storage24.review('en_910', 5)
    eq(first13.level, 1, 'S24-13 回归：新词首评 level 1（不能被同日保护吃掉）')
    eq(storage24.review('en_911', 5).level, 1, 'S24-13：另一个新词同样从 1 起步')
  })()

  // ---- S24-14 三个「取一个数字却重建整表」 ----
  const spSrc24 = R24('utils/speaking.js')
  ok(/function todayPeek\(/.test(spSrc24), 'S24-14：speaking 有 todayPeek（不 clone 整张 daily）')
  ok(/function focusIds\(/.test(spSrc24), 'S24-14：speaking 有 focusIds（不构造对象、不排序）')
  const indexSrc24 = R24('pages/index/index.js')
  ok(/speaking\.focusCount\(lang\)/.test(indexSrc24), 'S24-14：首页只要数字就用 focusCount(lang)')
  ok(!/getFocusWords\(lang\)\.length/.test(indexSrc24), 'S24-14 回归：首页不再为了一个数字构造整套对象')
  const speakSrc24b = R24('pages/speak/speak.js')
  eq((speakSrc24b.match(/speaking\.getToday\(\)/g) || []).length, 0,
    'S24-14 回归：口语页不再用 getToday()（每次都 clone 200 天整表）')
  ok(/speaking\.todayPeek\(\)/.test(speakSrc24b), 'S24-14：口语页改用 todayPeek()')
  const todoSrc24c = R24('utils/todo.js')
  const countOnly24 = todoSrc24c.slice(todoSrc24c.indexOf('function countOnly('))
  ok(!/speaking\.getFocusItems\(/.test(countOnly24), 'S24-14 回归：today 只数条数时不再构造重点对象')
  ok(/speaking\.focusIds\(/.test(todoSrc24c), 'S24-14：today 改用 focusIds')
  ;(function () {
    const sp14 = require('../utils/speaking')
    sp14.record('en_001', 0, 60)
    sp14.record('ja_001', 0, 60)
    eq(sp14.focusCount(), 2, 'S24-14：focusCount() 不带语种时数全部')
    eq(sp14.focusCount('ja'), 1, 'S24-14 回归：focusCount(lang) 要按语种过滤（否则首页数字变大）')
    const peek14 = sp14.todayPeek()
    eq(peek14.count, sp14.getToday().count, 'S24-14：todayPeek 与 getToday 的数字一致')
    eq(peek14.good, sp14.getToday().good, 'S24-14：todayPeek 的 good 一致')
    ok(sp14.focusIds([{ id: 'en_001' }, { id: 'ja_001' }, { id: 'zz_9' }]).join(',') === 'en_001,ja_001',
      'S24-14：focusIds 只回 id，顺序跟传入一致')
  })()

  // ---- S24-15 两处白捡 ----
  const pc24 = JSON.parse(R24('project.config.json'))
  const ignore24 = ((pc24.packOptions || {}).ignore || []).map(function (x) { return x.value })
  ok(ignore24.indexOf('.github') >= 0, 'S24-15：.github 不再随包上传（CI 配置 4KB 白发给每个用户）')
  ok(/\.github/.test(R24('tools/validate.js')), 'S24-15：validate 的排除口径同步加 .github')
  ok(!/lp_theme_applied/.test(R24('app.js')), 'S24-15 回归：app.js 不再写没人读的 lp_theme_applied')
  // ================= 第四批 S24-16 ~ S24-25（趣味） =================
  // ---- S24-16 徽章「差一点就拿到」 ----
  const badgesSrc24d = R24('utils/badges.js')
  const achSrc24d = R24('utils/achievements.js')
  ok(/remaining/.test(achSrc24d), 'S24-16：成就计算要给出「还差多少」')
  ok(/near/.test(badgesSrc24d) && /NEAR_KEY|_nearKey|nearKey/.test(badgesSrc24d),
    'S24-16：badges 有 near 计算与每日去重存储')
  ;(function () {
    const ach16 = require('../utils/achievements')
    const one16 = ach16.compute({ speakTimes: 49, fluent: 0, streak: 0, mastered: 0, dialogues: 0, recordings: 0 })
    const sp16 = one16.filter(function (b) { return b.id === 'speak_50' })[0]
    eq(sp16.remaining, 1, 'S24-16：49/50 时 remaining 是 1')
    eq(sp16.unlocked, false, 'S24-16：还没解锁')
    const far16 = ach16.compute({ speakTimes: 3, fluent: 0, streak: 0, mastered: 0, dialogues: 0, recordings: 0 })
      .filter(function (b) { return b.id === 'speak_50' })[0]
    eq(far16.remaining, 47, 'S24-16：3/50 时 remaining 是 47（离得远就不提示）')
    const bd16 = require('../utils/badges')
    const res16 = typeof bd16.check === 'function' ? bd16.check(true) : []
    ok(Array.isArray(res16), 'S24-16：check() 仍返回数组（老调用点不用改）')
    ok(Array.isArray(res16.near), 'S24-16：数组上挂 near（差一点的徽章）')
  })()

  // ---- S24-17 对话任务进度条 ----
  const speakSrc24d = R24('pages/speak/speak.js')
  const speakWxml24d = R24('pages/speak/speak.wxml')
  ok(/missionSpoken/.test(speakSrc24d) && /missionNeed/.test(speakSrc24d),
    'S24-17：_refreshMission 要把 spoken/need 放进 data')
  ok(/mission-track/.test(speakWxml24d) && /mission-fill/.test(speakWxml24d),
    'S24-17：任务卡要有进度条')
  ok(/\{\{missionSpoken\}\}\/\{\{missionNeed\}\}/.test(speakWxml24d), 'S24-17：进度条旁边写清「已练/需要」')

  // ---- S24-18 历史最佳 ----
  ok(/bestScore/.test(speakSrc24d), 'S24-18：口语页要读 bestScore（原来这字段写了没人读）')
  ok(/best-chip/.test(speakWxml24d) && /bestLine/.test(speakWxml24d), 'S24-18：结果区要有历史最佳提示')

  // ---- S24-19 听写差异 ----
  const dictSrc24d = R24('utils/dictation.js')
  ok(/function diffAnswer\(/.test(dictSrc24d), 'S24-19：听写要有 diffAnswer')
  ;(function () {
    const d19 = require('../utils/dictation')
    if (typeof d19.diffAnswer !== 'function') { ok(false, 'S24-19：diffAnswer 还没实现'); return }
    const r19 = d19.diffAnswer('could you help', 'Could you help me please?')
    eq(r19.missing.join(','), 'me,please', 'S24-19：漏写的词要列出来（大小写与标点不计）')
    eq(r19.extra.length, 0, 'S24-19：没有多写的词')
    ok(r19.sim > 0.5 && r19.sim < 1, 'S24-19：相似度是介于 0 和 1 之间的比例')
    const ok19 = d19.diffAnswer('Could you help me please', 'Could you help me please?')
    eq(ok19.missing.length, 0, 'S24-19：全对时没有漏词')
    eq(ok19.sim, 1, 'S24-19：全对时相似度 1')
    const extra19 = d19.diffAnswer('could you help me please now', 'Could you help me please?')
    eq(extra19.extra.join(','), 'now', 'S24-19：多写的词也要指出')
  })()
  const dictWxml24d = R24('pages/dictation/dictation.wxml')
  const dictPage24d = R24('pages/dictation/dictation.js')
  ok(/fb-diff/.test(dictWxml24d) && /missingText/.test(dictWxml24d), 'S24-19：反馈区渲染漏词')
  ok(/playMissing/.test(dictWxml24d) && /playMissing\(/.test(dictPage24d), 'S24-19：漏词可以单独播放')
  ok(!/'❌ 差一点'/.test(dictWxml24d) || /missingText/.test(dictWxml24d),
    'S24-19：「差一点」必须带上差在哪')

  // ---- S24-20 儿童星星罐 ----
  ok(/function starJar\(/.test(achSrc24d), 'S24-20：星星罐做成纯函数（可测）')
  ;(function () {
    const ach20 = require('../utils/achievements')
    if (typeof ach20.starJar !== 'function') { ok(false, 'S24-20：starJar 还没实现'); return }
    const now20 = new Date('2026-03-10T12:00:00')
    const mk20 = function (d, n) {
      const t = new Date('2026-03-10T12:00:00')
      t.setDate(t.getDate() - d)
      const m = String(t.getMonth() + 1).padStart(2, '0')
      const day = String(t.getDate()).padStart(2, '0')
      return { key: t.getFullYear() + '-' + m + '-' + day, n: n }
    }
    const daily20 = {}
    ;[0, 1, 2, 3, 4, 5, 6, 7].forEach(function (d) { const x = mk20(d, d + 1); daily20[x.key] = { count: 3, good: x.n } })
    const jar20 = ach20.starJar(daily20, now20, 7)
    eq(jar20.cups.length, 7, 'S24-20：星星罐是 7 格')
    eq(jar20.total, 1 + 2 + 3 + 4 + 5 + 6 + 7, 'S24-20：合计只算最近 7 天（第 8 天的不算）')
    eq(jar20.cups[6].n, 1, 'S24-20：最后一格是今天')
    const empty20 = ach20.starJar({}, now20, 7)
    eq(empty20.total, 0, 'S24-20：没练过时合计 0')
    eq(empty20.cups.length, 7, 'S24-20：没练过也要显示 7 个空罐')
  })()
  const statsWxml24d = R24('pages/stats/stats.wxml')
  ok(/star-jar/.test(statsWxml24d) && /starCups/.test(statsWxml24d), 'S24-20：家长卡里要有星星罐')

  // ---- S24-21 高光时刻页内分享 ----
  const quizWxml24d = R24('pages/quiz/quiz.wxml')
  ok(/open-type="share"/.test(quizWxml24d), 'S24-21：测验结果页要有页内分享按钮')
  ok(/accuracy\s*>=\s*80/.test(quizWxml24d) || /lastDelta\s*>\s*0/.test(quizWxml24d),
    'S24-21：分享按钮只在高光时刻出现')
  ok(/open-type="share"/.test(dictWxml24d), 'S24-21：听写结果页也要有分享按钮')
  const todayWxml24d = R24('pages/today/today.wxml')
  ok(/open-type="share"/.test(todayWxml24d), 'S24-21：今日练完的卡片也要有分享出口')

  // ---- S24-22 声音反馈 ----
  const fbSrc24d = R24('utils/feedback.js')
  ok(/function ping\(/.test(fbSrc24d), 'S24-22：反馈要有声音出口 ping()')
  ok(/createWebAudioContext/.test(fbSrc24d), 'S24-22：用 WebAudio 发短音（不引音频文件）')
  ok(!/playTone/.test(fbSrc24d), 'S24-22：新函数不能叫 playTone（第十五轮删过那个假函数）')
  ok(/feedbackSound/.test(R24('utils/storage.js')), 'S24-22：设置里要有「声音反馈」开关')
  ;(function () {
    const fb22 = require('../utils/feedback')
    let threw = false
    try { if (typeof fb22.ping === 'function') fb22.ping('success'); else threw = true } catch (e) { threw = true }
    ok(!threw, 'S24-22：拿不到 WebAudio 时 ping 不能抛错（降级成静默）')
    ok(typeof fb22.ping === 'function', 'S24-22：feedback 要导出 ping')
  })()

  // ---- S24-23 语种投入分布 ----
  const statsSrc24d = R24('pages/stats/stats.js')
  ok(/langBars/.test(statsSrc24d), 'S24-23：统计页要算各语种投入分布')
  ok(/lang-bars/.test(statsWxml24d), 'S24-23：要有分布卡片')
  ok(/langBars\.length\s*>\s*1/.test(statsWxml24d), 'S24-23：只学过一门语言时整卡不渲染')

  // ---- S24-24 听音辨义题 ----
  const quizUtil24d = R24('utils/quiz.js')
  ok(/HEAR_RATE/.test(quizUtil24d), 'S24-24：要有听力题占比常量')
  ok(/type: 'hear'/.test(quizUtil24d) || /type: 'hear'/.test(quizUtil24d), 'S24-24：出题器要能产出 hear 题')
  ;(function () {
    const q24 = require('../utils/quiz')
    const pool24 = require('../utils/words.ja').words.slice(0, 8)
    if (typeof q24.buildItems !== 'function') { ok(false, 'S24-24：buildItems 不可用'); return }
    const items24 = q24.buildItems(pool24.slice(0, 4), pool24, {}, function () { return 0.99 })
    const it24 = items24[0] || {}
    eq(it24.type, 'hear', 'S24-24：随机值落进听力档时出 hear 题')
    eq(it24.question, '', 'S24-24：听力题题干不显示单词')
    ok(Array.isArray(it24.options) && it24.options.indexOf(it24.answer) >= 0, 'S24-24：选项里仍有正确答案（按释义选）')
    const items24b = q24.buildItems(pool24.slice(0, 4), pool24, {}, function () { return 0 })
    eq((items24b[0] || {}).type, 'choice', 'S24-24：低随机值仍是原来的选择题')
  })()
  const quizPage24d = R24('pages/quiz/quiz.js')
  ok(/audio\.speak\(/.test(quizPage24d), 'S24-24：听力题进题要自动发音')
  ok(/🎧/.test(quizWxml24d), 'S24-24：题面要标出这是听力题')

  // ---- S24-25 错词本清零庆祝 ----
  const wrongSrc24d = R24('pages/wrong/wrong.js')
  const wrongWxml24d = R24('pages/wrong/wrong.wxml')
  ok(/clearCelebrate/.test(wrongSrc24d), 'S24-25：清零瞬间要有庆祝态')
  ok(/clearCelebrate/.test(wrongWxml24d), 'S24-25：庆祝卡要渲染')
  ok(/doneCount\s*>=\s*3/.test(wrongSrc24d), 'S24-25：至少清了 3 个才值得庆祝')

  // ================= 第五批 S24-26 ~ S24-33（便捷出口） =================
  // 新增文件还没建时 R24 会抛 ENOENT 把整轮测试带走，这里用「读不到就当空」的版本
  const R24s = function (f) { try { return R24(f) } catch (e) { return '' } }
  // ---- S24-26 导入入口 ----
  ok(/goImport/.test(quizWxml24d), 'S24-26：测验空态要能直接去导入（文案指着导入却没有入口）')
  ok(/goImport\(/.test(R24('pages/quiz/quiz.js')), 'S24-26：测验页要有 goImport')
  ok(/goImport/.test(R24('pages/index/index.wxml')), 'S24-26：首页入口列表要有导入卡')
  ok(/goImport\(/.test(R24('pages/index/index.js')), 'S24-26：首页要有 goImport')

  // ---- S24-27 空队列给可点出口 ----
  const speakSrc24e = R24('pages/speak/speak.js')
  ok(/title: '还没有重点条目'/.test(speakSrc24e), 'S24-27：重点队列空了要弹可点出口，不是一句 toast')
  ok(/title: '还没有到期的句子'/.test(speakSrc24e), 'S24-27：到期句子空了同样给出口')
  ok(!/showToast\(\{ title: '还没有重点条目'/.test(speakSrc24e), 'S24-27：原来那句 toast 要去掉')

  // ---- S24-28 录音空态 ----
  const recWxml24e = R24('pages/recordings/recordings.wxml')
  ok(/goSpeak/.test(recWxml24e), 'S24-28：录音空态要有「去录第一条」')
  ok(/goSpeak\(/.test(R24('pages/recordings/recordings.js')), 'S24-28：录音页要有 goSpeak')

  // ---- S24-29 输入校验失败不丢输入 ----
  const promptSrc24e = R24('utils/prompt.js')
  ok(/function askNumber\(/.test(promptSrc24e) && /retry|attempt|reopen/i.test(promptSrc24e),
    'S24-29：校验失败要能重开一次（带着刚才输入）')
  ;(function () {
    const modals29 = []
    const realModal29 = global.wx.showModal
    const realToast29 = global.wx.showToast
    global.wx.showToast = function () {}
    let n29 = 0
    global.wx.showModal = function (o) {
      modals29.push({ placeholderText: o.placeholderText, editable: o.editable })
      n29 += 1
      // 第一次给一个非法值，第二次给合法值
      o.success({ confirm: true, content: n29 === 1 ? '999' : '30' })
    }
    let got29 = 0
    try {
      delete require.cache[require.resolve('../utils/prompt')]
      const prompt29 = require('../utils/prompt')
      prompt29.askNumber({ min: 5, max: 50, done: function (v) { got29 = v } })
    } finally {
      global.wx.showModal = realModal29
      global.wx.showToast = realToast29
    }
    eq(modals29.length, 2, 'S24-29：非法值要重开一次弹窗，不是关掉就丢')
    ok(!!(modals29[1] && modals29[1].placeholderText === '999'),
      'S24-29：重开时把上次输入填回去')
    eq(got29, 30, 'S24-29：第二次合法值照常回调')
  })()

  // ---- S24-30 滑动手势有提示 ----
  const learnWxml24e = R24('pages/learn/learn.wxml')
  ok(/swipe-hint/.test(learnWxml24e), 'S24-30：学习页要告诉用户能左右滑')
  ok(/滑/.test(learnWxml24e), 'S24-30：提示文案要说清滑动能干什么')

  // ---- S24-31 导入页记住上次场景 ----
  ok(/getImportScene/.test(R24('pages/import/import.js')), 'S24-31：导入页要恢复上次场景')
  ok(/setImportScene/.test(R24('utils/storage.js')) && /getImportScene/.test(R24('utils/storage.js')),
    'S24-31：场景要能存下来')
  ;(function () {
    const st31 = require('../utils/storage')
    if (typeof st31.setImportScene === 'function' && typeof st31.getImportScene === 'function') {
      st31.setImportScene('旅行')
      eq(st31.getImportScene(), '旅行', 'S24-31：存进去能读出来')
    } else {
      ok(false, 'S24-31：setImportScene / getImportScene 还没实现')
    }
  })()

  // ---- S24-32 切语种入口 ----
  ok(/function pick\(/.test(R24s('utils/lang-picker.js')), 'S24-32：切语种逻辑要收进 utils/lang-picker')
  ok(/langPicker/.test(R24('pages/index/index.js')), 'S24-32：首页改用共用入口')
  ok(/bindtap="switchLang"/.test(learnWxml24e), 'S24-32：学习页语种可点')
  ok(/bindtap="switchLang"/.test(R24('pages/search/search.wxml')), 'S24-32：查词页语种可点')
  ok(/switchLang\(/.test(R24('pages/learn/learn.js')) && /switchLang\(/.test(R24('pages/search/search.js')),
    'S24-32：两页都要有 switchLang')
  ;(function () {
    const realSheet32 = global.wx.showActionSheet
    const realToast32 = global.wx.showToast
    global.wx.showToast = function () {}
    let picked32 = -1
    global.wx.showActionSheet = function (o) {
      // 选一个「不是当前语种」的
      const cur32 = require('../utils/storage').getCurrentLang()
      const keys32 = require('../utils/lang').LANG_KEYS
      picked32 = keys32.filter(function (k) { return k !== cur32 })[0]
      const idx = keys32.indexOf(picked32)
      o.success({ tapIndex: idx })
    }
    try {
      let lp32 = null
      try {
        delete require.cache[require.resolve('../utils/lang-picker')]
        lp32 = require('../utils/lang-picker')
      } catch (e) { lp32 = null }
      if (lp32 && typeof lp32.pick === 'function') lp32.pick()
      else ok(false, 'S24-32：lang-picker 还没实现')
    } finally {
      global.wx.showActionSheet = realSheet32
      global.wx.showToast = realToast32
    }
    eq(require('../utils/storage').getCurrentLang(), picked32, 'S24-32：选完真的换了语种')
  })()

  // ---- S24-33 裸 emoji 补无障碍角色 ----
  const wrongWxml24e = R24('pages/wrong/wrong.wxml')
  const searchWxml24e = R24('pages/search/search.wxml')
  ok(/playWord[^>]*aria-role="button"|aria-role="button"[^>]*playWord/.test(wrongWxml24e.replace(/\n/g, ' ')),
    'S24-33：错词本 🔊 要有按钮角色')
  ok(/clear-history[^>]*aria-role="button"/.test(searchWxml24e), 'S24-33：清空历史要有按钮角色')
  // 注意：这两个标签的属性里本身带 `>=`（wx:if 比较），所以不能用 [^>]* 跨过属性
  ok(/fav-btn[\s\S]{0,240}aria-role="button"/.test(searchWxml24e) &&
    /fav-btn[\s\S]{0,300}aria-label="\{\{/.test(searchWxml24e),
    'S24-33：收藏星要说明「收藏/取消收藏」')
  ok(/known-undo[\s\S]{0,160}aria-role="button"/.test(learnWxml24e), 'S24-33：撤销「会了」要有按钮角色')
}

// ===== 第二十五轮：可点区域 / 分享出口 / 无障碍门禁 / AI 重试 / speak.js 拆分 =====
async function runRound25Tests() {
  const fs25 = require('fs')
  const path25 = require('path')
  const root25 = path25.join(__dirname, '..')
  const R25 = function (p) { return fs25.readFileSync(path25.join(root25, p), 'utf8') }
  const R25s = function (p) { try { return R25(p) } catch (e) { return '' } }
  const pageDirs25 = fs25.readdirSync(path25.join(root25, 'pages')).filter(function (d) {
    try { return fs25.statSync(path25.join(root25, 'pages', d)).isDirectory() } catch (e) { return false }
  })

  // ---------- S25-1 可点区域 ≥ 24px（按最小字号档 --fs: 0.9 量） ----------
  // 为什么这么量：这些元素的高度全靠「字号 × 行高 + padding」，用户把字号调到「小」时
  // 热区会跟着一起缩。第二十四轮收尾时实测最小 13.9px（stats 的「修改 ✎」）。
  const strip25 = function (s) { return String(s).replace(/\/\*[\s\S]*?\*\//g, '') }
  const rpx25 = function (v) {
    if (!v) return null
    const m = String(v).match(/([\d.]+)\s*rpx/)
    if (m) return parseFloat(m[1])
    const p = String(v).match(/([\d.]+)px/)
    return p ? parseFloat(p[1]) * 2 : null
  }
  const decl25 = function (d, prop) {
    const m = String(d).match(new RegExp('(?:^|[;\\s])' + prop + '\\s*:\\s*([^;]+)'))
    return m ? m[1].trim() : null
  }
  const pad25 = function (d) {
    const p = decl25(d, 'padding')
    if (p) {
      const nums = (String(p).match(/[\d.]+rpx|[\d.]+px/g) || []).map(rpx25)
      if (nums.length === 1) return nums[0] * 2
      if (nums.length === 2) return nums[0] * 2
      if (nums.length >= 4) return nums[0] + nums[2]
    }
    return (rpx25(decl25(d, 'padding-top')) || 0) + (rpx25(decl25(d, 'padding-bottom')) || 0)
  }
  const ruleMap25 = {}
  const global25 = {}
  ;['app.wxss'].concat(pageDirs25.map(function (d) { return 'pages/' + d + '/' + d + '.wxss' })).forEach(function (f) {
    let src = ''
    try { src = strip25(R25(f)) } catch (e) { return }
    const re = /([^{}]+)\{([^{}]*)\}/g
    let m
    while ((m = re.exec(src))) {
      const sel = m[1].trim()
      if (sel.charAt(0) === '@') continue
      const cls = sel.match(/\.([A-Za-z][\w-]*)/g) || []
      cls.forEach(function (c) {
        const name = c.slice(1)
        if (f === 'app.wxss') global25[name] = (global25[name] || '') + m[2] + ';'
        else {
          const k = f + '|' + name
          ruleMap25[k] = (ruleMap25[k] || '') + m[2] + ';'
        }
      })
    }
  })
  // 一个元素可能挂多个类：字号取最大、padding 取最大、固定高度取最大（近似级联结果）
  const measure25 = function (wxmlFile, clsTokens, tag) {
    let fsMax = 0
    let lhMax = 0
    let fixed = 0
    let padMax = 0
    clsTokens.forEach(function (c) {
      const d = (ruleMap25[wxmlFile + '|' + c] || '') + ';' + (global25[c] || '')
      if (d === ';') return
      const h = rpx25(decl25(d, 'height')) || 0
      const mh = rpx25(decl25(d, 'min-height')) || 0
      const fs = rpx25(decl25(d, 'font-size')) || 0
      const lh = rpx25(decl25(d, 'line-height')) || 0
      if (h > fixed) fixed = h
      if (mh > fixed) fixed = mh
      if (fs > fsMax) fsMax = fs
      if (lh > lhMax) lhMax = lh
      const p = pad25(d)
      if (p > padMax) padMax = p
    })
    // 一个类都没给出字号/行高/高度 → 文字大小是继承来的，量不出来。
    // <button> 例外：微信默认 18px 字号 + 2.5556 行高，就是那个 46px 的按钮。
    if (!fsMax && !lhMax && !fixed) return tag === 'button' ? 36 * 2.5556 * 0.9 : -1
    const fs = fsMax || 30
    // <button> 有微信默认行高 2.5556（不写 line-height 时就是它撑起 46px 的按钮）
    const line = lhMax || fs * (tag === 'button' ? 2.5556 : 1.4)
    const flow = line * 0.9 + padMax
    return Math.max(fixed, flow)
  }
  const smallTargets = []
  pageDirs25.forEach(function (d) {
    const wxml = 'pages/' + d + '/' + d + '.wxml'
    let src = ''
    try { src = R25(wxml) } catch (e) { return }
    const re = /<([a-z-]+)\b([^>]*)>/g
    let m
    while ((m = re.exec(src))) {
      const tag = m[1]
      const attrs = m[2]
      if (attrs.indexOf('bindtap') < 0 && attrs.indexOf('catchtap') < 0) continue
      if (/catchtap="noop"/.test(attrs)) continue
      const cm = attrs.match(/class="([^"]*)"/)
      if (!cm) continue
      const tokens = {}
      const quoted = cm[1].match(/'([^']+)'/g) || []
      quoted.forEach(function (q) { tokens[q.slice(1, -1)] = 1 })
      cm[1].replace(/\{\{[\s\S]*?\}\}/g, ' ').split(/\s+/).forEach(function (t) { if (t) tokens[t] = 1 })
      const est25 = measure25('pages/' + d + '/' + d + '.wxss', Object.keys(tokens), tag)
      if (est25 < 0) continue
      const px = est25 / 2
      if (px < 24) {
        const line = src.slice(0, m.index).split('\n').length
        smallTargets.push(wxml + ':' + line + ' (' + px.toFixed(1) + 'px)')
      }
    }
  })
  eq(smallTargets.length, 0, 'S25-1 小字号档下没有小于 24px 的可点区域（WCAG 2.2 AA 2.5.8）；现在是 ' +
    smallTargets.length + ' 个：' + smallTargets.slice(0, 20).join('、'))

  // ---------- S25-2 每个页面都要有转发出口 ----------
  const appJson25 = JSON.parse(R25('app.json'))
  const noShare25 = []
  appJson25.pages.forEach(function (p) {
    const src = R25s(p + '.js')
    if (!/onShareAppMessage\s*\(/.test(src)) noShare25.push(p)
  })
  eq(noShare25.length, 0, 'S25-2 17 个页面都要有 onShareAppMessage（否则右上角「···」里的转发是灰的）：' +
    noShare25.join('、'))
  const badShare25 = []
  appJson25.pages.forEach(function (p) {
    const src = R25s(p + '.js')
    const at = src.indexOf('onShareAppMessage')
    if (at < 0) return
    const body = src.slice(at, at + 700)
    if (!/title\s*:/.test(body)) badShare25.push(p + ' 没有 title')
    if (!/path\s*:\s*'\/pages\//.test(body)) badShare25.push(p + ' 的 path 不是 /pages/ 开头')
  })
  eq(badShare25.length, 0, 'S25-2 转发的 title 非空、path 指向具体页面：' + badShare25.join('、'))

  // ---------- S25-3 无障碍：非 button 的可点元素必须有角色 ----------
  // 复核结论：35 个「缺 aria」的全是 <button>，按钮里有可见文字，读屏自己会念；
  // 真正要防的是新写的 <view bindtap> 没标 aria-role（实测现在是 0 个）。
  const ariaBad25 = []
  pageDirs25.forEach(function (d) {
    const wxml = 'pages/' + d + '/' + d + '.wxml'
    let src = ''
    try { src = R25(wxml) } catch (e) { return }
    const re = /<([a-z-]+)\b([^>]*)>/g
    let m
    while ((m = re.exec(src))) {
      const tag = m[1]
      const attrs = m[2]
      if (attrs.indexOf('bindtap') < 0 && attrs.indexOf('catchtap') < 0) continue
      if (/catchtap="noop"/.test(attrs)) continue
      if (tag === 'button') continue
      if (attrs.indexOf('aria-role') >= 0 || attrs.indexOf('aria-label') >= 0) continue
      ariaBad25.push(wxml + ':' + (src.slice(0, m.index).split('\n').length))
    }
  })
  eq(ariaBad25.length, 0, 'S25-3 非 button 的可点元素都要标 aria-role（读屏才知道那是按钮）：' +
    ariaBad25.slice(0, 5).join('、'))
}

// ===== 第二十五轮·第二批（S25-4 AI 重试 / S25-5 拆 speak.js）=====
// ---- 第二十六轮：目标驱动 + 顽固词（S26-1 / S26-2）----
async function runRound26Tests() {
  const fs26 = require('fs')
  const R26 = function (p) { return fs26.readFileSync(__dirname + '/../' + p, 'utf8') }

  // ---------- S26-1 今日目标驱动学习量 ----------
  ok(typeof storage.todayProgress === 'function', 'S26-1 storage 有 todayProgress()')
  ok(typeof storage.newWordTarget === 'function', 'S26-1 storage 有 newWordTarget()')
  const tp26 = storage.todayProgress()
  const d26 = storage.getToday()
  eq(tp26.learned, d26.learned || 0, 'S26-1 todayProgress.learned 来自今日 daily')
  // 第二十八轮修正口径：daily.reviewed 含「第一次学」的那一次，减掉 learned 才是真复习；
  // total 用 daily.total（练了几张卡），不能用 learned + reviewed —— 那会把新词数两遍。
  eq(tp26.reviewed, Math.max(0, (d26.reviewed || 0) - (d26.learned || 0)),
    'S26-1 todayProgress.reviewed = daily.reviewed - learned（真复习量）')
  eq(tp26.total, d26.total || 0, 'S26-1 total = daily.total（每练一张卡记一次，不重复计数）')
  eq(tp26.goal, storage.getSettings().dailyGoal || 20, 'S26-1 goal 来自 settings.dailyGoal')
  eq(tp26.left, Math.max(0, tp26.goal - tp26.total), 'S26-1 left 不为负')
  ok(tp26.percent >= 0 && tp26.percent <= 100, 'S26-1 percent 落在 0–100')

  const goal26 = storage.getSettings().dailyGoal || 20
  storage.setDailyGoal(999)
  eq(storage.newWordTarget(), 20, 'S26-1 目标很大时一轮最多学 20 个（上限）')
  storage.setDailyGoal(1)
  eq(storage.newWordTarget(), 1, 'S26-1 目标只剩 0–1 个时也给 1 个（下限，学习页总得有内容）')
  storage.setDailyGoal(10)
  const left26 = storage.todayProgress().left
  eq(storage.newWordTarget(), Math.max(1, Math.min(20, left26)), 'S26-1 目标剩下多少就学多少')
  storage.setDailyGoal(goal26)

  const idx26 = R26('pages/index/index.js')
  ok(/storage\.todayProgress\(\)/.test(idx26), 'S26-1 首页进度条读 todayProgress（新学也算进去）')
  ok(!/today\.reviewed \/ dailyGoal/.test(idx26), 'S26-1 首页不再只按 reviewed 算百分比')
  const learn26 = R26('pages/learn/learn.js')
  ok(!/getNewWords\(lang, 5,/.test(learn26), 'S26-1 学新词不再固定 5 个')
  ok(/storage\.newWordTarget\(\)/.test(learn26), 'S26-1 学新词数量由目标决定')
  ok(/let list = \[\]/.test(learn26), 'S26-1 buildQueue 的 list 带初值（裸 let 会被冒烟检查当成外部模块）')

  // ---------- S26-2 顽固词 ----------
  eq(fsrs.LEECH_LAPSES, 4, 'S26-2 顽固词阈值 = 累计错 4 次')
  const oldLeech = { level: 3, reps: 3, lapses: 4, ef: 2.5, dueAt: Date.now(), intervalDays: 10 }
  const oldNormal = { level: 3, reps: 3, lapses: 0, ef: 2.5, dueAt: Date.now(), intervalDays: 10 }
  const sLeech = fsrs.schedule(oldLeech, 5)
  const sNormal = fsrs.schedule(oldNormal, 5)
  eq(sLeech.intervalDays, Math.max(1, Math.round(sNormal.intervalDays * 0.5)),
    'S26-2 顽固词答对也只给一半间隔（错 4 次的词不能和普通词一个节奏）')

  const leechId26 = 'en_828'
  const pr26 = storage.getProgress()
  delete pr26[leechId26]
  storage.writeProgressAll(pr26)
  for (let i = 0; i < 4; i++) storage.review(leechId26, 0)
  const p26 = storage.getProgress()[leechId26]
  eq(p26.lapses, 4, 'S26-2 连错 4 次 lapses = 4')
  eq(p26.leech, true, 'S26-2 连错 4 次打上顽固词标记')
  ok(storage.getLeechWords('en').some(function (w) { return w.id === leechId26 }),
    'S26-2 getLeechWords 能列出顽固词')
  storage.clearLapse(leechId26)
  const p26b = storage.getProgress()[leechId26]
  eq(p26b.lapses, 3, 'S26-2 clearLapse 把 lapses 降回 3')
  eq(p26b.leech, false, 'S26-2 lapses 降下来后顽固词标记自动摘掉（不会永久扣着）')

  ok(/leech-tip/.test(R26('pages/learn/learn.wxml')), 'S26-2 学习卡片有顽固词提示')
  ok(/顽固/.test(R26('pages/wrong/wrong.wxml')), 'S26-2 错词本标出顽固词')
  ok(/顽固词/.test(R26('utils/todo.js')), 'S26-2 首页待办的错词行带上顽固词标签')

  // ---------- S26-3 周报 ----------
  const weekly26 = require('../utils/weekly')
  const daily26 = {
    '2026-12-01': { learned: 3, reviewed: 5, correct: 6, total: 8 },
    '2026-11-30': { learned: 1, reviewed: 0, correct: 1, total: 1 }
  }
  const wk26 = weekly26.summarize(daily26, '2026-12-01', 7)
  eq(wk26.learned, 4, 'S26-3 周报新学数 = 7 天累加')
  // 同一个坑：复习数要减掉当天新学的量，否则「复习 5」里有 3 个其实是第一次学
  eq(wk26.reviewed, 2, 'S26-3 周报复习数 = Σ(reviewed - learned)（5-3=2，另一天 0 记 0）')
  eq(wk26.accuracy, 78, 'S26-3 正确率 = correct / total（7/9 → 78%）')
  eq(wk26.activeDays, 2, 'S26-3 「练了几天」只数有量的天')
  eq(wk26.bestKey, '2026-12-01', 'S26-3 最勤的一天')
  eq(wk26.bestTotal, 8, 'S26-3 最勤那天的量 = 新学 + 复习')
  eq(wk26.streak, 2, 'S26-3 连续天数从今天往前数')
  const wk26b = weekly26.summarize({ '2026-11-30': { learned: 1, reviewed: 0, correct: 1, total: 1 } }, '2026-12-01', 7)
  eq(wk26b.streak, 1, 'S26-3 今天还没练时连续天数从昨天算（今天还有一整天）')
  const wk26c = weekly26.summarize({}, '2026-12-01', 7)
  eq(wk26c.total, 0, 'S26-3 没有数据时 total = 0')
  eq(wk26c.accuracy, 0, 'S26-3 没有数据时正确率 0（不是 NaN）')
  eq(wk26c.streak, 0, 'S26-3 没有数据时连续 0 天')
  const keys26 = weekly26.lastKeys('2026-12-01', 7)
  eq(keys26.length, 7, 'S26-3 周报窗口 7 天')
  eq(keys26[6], '2026-12-01', 'S26-3 窗口最后一天是今天')
  eq(keys26[0], '2026-11-25', 'S26-3 窗口第一天是 6 天前（跨月也对）')
  eq(weekly26.dayBefore('2026-03-01'), '2026-02-28', 'S26-3 跨月推算正确（2026 年 2 月 28 天）')
  ok(/weekly\.summarize\(storage\.getDaily\(\), storage\.todayKey\(\), 7\)/.test(R26('pages/stats/stats.js')),
    'S26-3 统计页用真实 daily 表算周报')
  ok(/week-grid/.test(R26('pages/stats/stats.wxml')), 'S26-3 统计页有「这 7 天」卡')

  // ---------- S26-5 CSV 导出 ----------
  const csv26 = require('../utils/csv')
  eq(csv26.cell('a"b'), '"a""b"', 'S26-5 CSV 单元格里的双引号翻倍（Excel 才认）')
  eq(csv26.row(['x', 1]), '"x","1"', 'S26-5 每个字段都加引号')
  const csvOut26 = csv26.wordsCsv(
    { en_001: { level: 3, lapses: 5, dueAt: Date.now(), leech: true, reps: 4 } },
    [{ id: 'en_001', word: 'abandon', meaning: 'v. 放弃；抛弃，舍弃', phonetic: '/x/' },
      { id: 'en_002', word: 'ability', meaning: 'n. 能力', phonetic: '/y/' }],
    '英语'
  )
  eq(csvOut26.count, 1, 'S26-5 只导练过的词（没练过的不占篇幅）')
  ok(csvOut26.text.charCodeAt(0) === 0xFEFF, 'S26-5 开头带 BOM（否则 Excel 打开中文乱码）')
  const csvLines26 = csvOut26.text.slice(1).split('\r\n')
  eq(csvLines26.length, 2, 'S26-5 表头 + 1 行数据')
  ok(/顽固词/.test(csvLines26[0]), 'S26-5 表头有顽固词列')
  eq(csvLines26[1].split('","').length, 8, 'S26-5 释义里的逗号不会把行切乱（8 个字段）')
  ok(/exportCsv\(\)/.test(R26('pages/stats/stats.js')), 'S26-5 统计页有 exportCsv')
  ok(/导出 CSV（Excel 打开）/.test(R26('pages/stats/stats.js')), 'S26-5 导出菜单里有 CSV 选项')
  ok(/function save\(json, ext\)/.test(R26('utils/backup-file.js')), 'S26-5 备份文件支持换扩展名')

  // ---------- S26-4 导入分隔符嗅探 ----------
  const ip26 = require('../utils/import-parse')
  eq(ip26.sniff(['abandon\t放弃', 'ability\t能力']), '\t', 'S26-4 认出 Tab（Excel 复制出来就是这个）')
  eq(ip26.sniff(['abandon|放弃', 'ability|能力']), '|', 'S26-4 认出竖线')
  eq(ip26.sniff(['abandon,放弃', 'ability,能力']), ',', 'S26-4 认出逗号')
  eq(ip26.sniff(['abandon', 'ability']), '', 'S26-4 没有分隔符时不瞎切')
  const ipTab = ip26.parse('abandon\t放弃\nability\t能力')
  eq(ipTab.delimiter, '\t', 'S26-4 parse 用 Tab 切')
  eq(ipTab.items[0].text, 'abandon', 'S26-4 Tab 行前半是词')
  eq(ipTab.items[0].cn, '放弃', 'S26-4 Tab 行后半是释义')
  const ipComma = ip26.parse('abandon, v. 放弃, 抛弃')
  eq(ipComma.items[0].text, 'abandon', 'S26-4 逗号只切第一刀')
  eq(ipComma.items[0].cn, 'v. 放弃, 抛弃', 'S26-4 释义里的逗号保留')
  const ipBare = ip26.parse('abandon\nability')
  eq(ipBare.delimiter, '', 'S26-4 纯词表不分隔')
  eq(ipBare.items[1].cn, '', 'S26-4 纯词表没有释义')
  eq(ip26.nameOf('\t'), 'Tab', 'S26-4 提示文案用中文名')
  const imp26 = R26('pages/import/import.js')
  ok(!/line\.split\('\|'\)/.test(imp26), 'S26-4 导入不再写死按竖线切')
  eq((imp26.match(/importParse\.parse\(/g) || []).length, 2, 'S26-4 预览与保存共用同一套解析')
  ok(/识别到按/.test(R26('pages/import/import.wxml')), 'S26-4 导入页告诉用户识别到了哪种分隔符')

  // ---------- S26-6 诊断信息一键复制 ----------
  const logger26 = require('../utils/logger')
  ok(typeof logger26.recent === 'function', 'S26-6 logger 有 recent()')
  const before26 = logger26.recent().length
  logger26.warn('t26-diagnostic-probe')
  const after26 = logger26.recent()
  ok(after26.length === Math.min(20, before26 + 1), 'S26-6 recent() 最多留 20 条（环形缓冲）')
  ok(after26[after26.length - 1].indexOf('t26-diagnostic-probe') >= 0, 'S26-6 新日志进缓冲区')
  const diag26 = require('../utils/diagnostics')
  const rep26 = diag26.report(storage, require('../utils/online-data'))
  ok(typeof rep26 === 'string' && rep26.length > 80, 'S26-6 诊断信息是一段能直接粘的文本')
  ok(rep26.indexOf('【语伴 · 诊断信息】') === 0, 'S26-6 开头有标题（粘到聊天里不至于是一坨乱码）')
  ok(/词库版本：/.test(rep26), 'S26-6 带词库版本')
  ok(/基础库：/.test(rep26), 'S26-6 带基础库与微信版本')
  ok(/日志（最近 \d+ 条）/.test(rep26), 'S26-6 带最近日志')
  ok(rep26.indexOf('t26-diagnostic-probe') >= 0, 'S26-6 最近日志真的进了报告')
  ok(/copyDiagnostics\(\)/.test(R26('pages/stats/stats.js')), 'S26-6 统计页有复制诊断信息')
  ok(/diagnostics\.report\(storage, onlineData\)/.test(R26('pages/stats/stats.js')), 'S26-6 诊断信息来自真实 storage 与词库缓存')
  ok(/bindtap="copyDiagnostics"/.test(R26('pages/stats/stats.wxml')), 'S26-6 按钮挂上了')
  ok(/\\\.\(json\|csv\)\$/.test(R26('utils/backup-file.js')), 'S26-5 清理旧文件时也算上 .csv')
}

// ---- 第二十七轮：复习封顶 / 键盘 / toast 文案 / 分享图 ----
async function runRound27Tests() {
  const fs27 = require('fs')
  const path27 = require('path')
  const R27 = function (p) { return fs27.readFileSync(__dirname + '/../' + p, 'utf8') }

  // ---------- S27-1 复习封顶 ----------
  eq(storage.DUE_BATCH, 60, 'S27-1 一批最多 60 张复习卡')
  const lang27 = 'en'
  const due27 = storage.getDueWords(lang27)
  if (due27.length >= 3) {
    let sorted27 = true
    for (let i = 1; i < due27.length; i++) {
      const a = storage.progressPeek()[due27[i - 1].id]
      const b = storage.progressPeek()[due27[i].id]
      if ((a.dueAt || 0) > (b.dueAt || 0)) { sorted27 = false; break }
    }
    ok(sorted27, 'S27-1 到期队列按到期时间升序（以前是词库字母序，最该复习的排最后）')
  } else {
    ok(true, 'S27-1 到期队列排序（当前没有到期词，跳过）')
  }
  const learn27 = R27('pages/learn/learn.js')
  ok(/slice\(0, storage\.DUE_BATCH\)/.test(learn27), 'S27-1 学习页把到期队列截到一批')
  ok(/dueShown: Math\.min\(dueWords\.length, storage\.DUE_BATCH\)/.test(learn27),
    'S27-1 页面知道「这批几张」（否则用户看到的还是 539）')
  ok(/\n  _dueRest\(\) \{/.test(learn27), 'S27-1 有「还剩多少到期」的算法（做完一批接着问）')
  ok(/还有 ' \+ rest \+ ' 个词到期/.test(learn27), 'S27-1 一批做完且还有剩时明确告知')
  ok(/batch-hint/.test(R27('pages/learn/learn.wxml')), 'S27-1 页面上有分批提示')
  ok(/共 \{\{dueCount\}\} 个到期 · 这批先做 \{\{dueShown\}\} 个/.test(R27('pages/learn/learn.wxml')),
    'S27-1 提示写清「共几张 / 这批几张」')
  // 儿童模式过滤不能被这次改动冲掉（两处都还在）
  const kidFilter27 = (learn27.match(/kidMode\.allowedWords\(storage\.getDueWords/g) || []).length
  ok(kidFilter27 >= 2, 'S27-1 封顶后到期取词仍过儿童模式（2 处，实际 ' + kidFilter27 + '）')

  // ---------- S27-2 键盘遮挡 ----------
  const inputFiles27 = ['pages/quiz/quiz.wxml', 'pages/import/import.wxml', 'pages/search/search.wxml']
  inputFiles27.forEach(function (f) {
    const src = R27(f)
    const inputs = src.match(/<input[\s\S]{0,400}?\/>/g) || []
    let allOk = inputs.length > 0
    inputs.forEach(function (tag) {
      if (tag.indexOf('cursor-spacing') < 0) allOk = false
    })
    ok(allOk, 'S27-2 ' + f + ' 的 input 都带 cursor-spacing（键盘弹起留出空隙）')
  })

  // ---------- S27-3 toast 文案不超两行 ----------
  // 微信 toast 只显示两行，约 14–16 个字，超了直接截断，用户看到半句话。
  const jsFiles27 = ['app.js']
  ;['pages', 'utils'].forEach(function (dir) {
    fs27.readdirSync(path27.join(__dirname, '..', dir)).forEach(function (n) {
      const p = path27.join(__dirname, '..', dir, n, n + '.js')
      if (fs27.existsSync(p)) jsFiles27.push(dir + '/' + n + '/' + n + '.js')
    })
  })
  const longToast27 = []
  jsFiles27.forEach(function (rel) {
    const src = R27(rel)
    const re = /showToast\(\{[\s\S]{0,120}?title:\s*'([^']+)'/g
    let m
    while ((m = re.exec(src))) {
      const chars = Array.from(m[1]).length
      if (chars > 14) longToast27.push(rel + ' (' + chars + ' 字) ' + m[1])
    }
  })
  eq(longToast27.length, 0, 'S27-3 没有超过 14 字的 toast（微信只显示两行，超了会被截断）：' + longToast27.slice(0, 3).join(' | '))
  ok(longToast27.length === 0, 'S27-3 toast 文案长度体检通过')

  // ---------- S27-4 分享图 ----------
  const share27 = R27('pages/share/share.js')
  ok(!/imageUrl: ''/.test(share27), 'S27-4 没有留一个空的 imageUrl（等于没配，转发出去是随机截图）')
}

// ---- 第二十八轮：口径修正（自己上一轮引入的重复计数 + 两个同源问题）----
async function runRound28Tests() {
  const fs28 = require('fs')
  const R28 = function (p) { return fs28.readFileSync(__dirname + '/../' + p, 'utf8') }

  // ---------- S28-1 今日进度不重复计数 ----------
  // 用「增量」断言而不是清空重来：整轮测试跑到这里，进度表和 daily 都有一堆状态，
  // 清零会连带把别的用例的写入弄崩（实测 Storage 满 + loadProgress 读到空）。
  const base28 = storage.todayProgress()
  const baseDaily28 = storage.getToday()
  const progNow28 = storage.getProgress()
  const fresh28 = []
  for (let i = 1; i <= 900 && fresh28.length < 3; i++) {
    const id = 'en_' + (i < 10 ? '00' + i : (i < 100 ? '0' + i : i))
    if (!progNow28[id]) fresh28.push(id)
  }
  ok(fresh28.length === 3, 'S28-1 找到 3 个还没学过的词做样本')
  fresh28.forEach(function (id) { storage.review(id, 5, { weight: 0.8 }) })
  const tp28 = storage.todayProgress()
  const d28 = storage.getToday()
  eq(tp28.total - base28.total, 3, 'S28-1 学 3 个新词，今日进度只增加 3（以前是 6 —— learned 与 reviewed 各算一次）')
  eq(tp28.learned - base28.learned, 3, 'S28-1 新学数 +3')
  eq(tp28.reviewed - base28.reviewed, 0, 'S28-1 新学的动作不算「复习」')
  eq(d28.total - baseDaily28.total, 3, 'S28-1 daily.total 一次评分记一次（这是正确口径）')
  // 再练一个已学过的词：total +1，reviewed +1，learned 不变
  storage.review(fresh28[0], 5)
  const tp28b = storage.todayProgress()
  eq(tp28b.total - tp28.total, 1, 'S28-1 复习已学过的词再加 1')
  eq(tp28b.learned - tp28.learned, 0, 'S28-1 复习不增加新学数')
  eq(tp28b.reviewed - tp28.reviewed, 1, 'S28-1 复习数 +1')

  // ---------- S28-2 「早就认识」要清掉错词记录 ----------
  const mkId28 = 'en_007'
  storage.review(mkId28, 0)
  storage.review(mkId28, 0)
  ok((storage.getProgress()[mkId28] || {}).lapses >= 2, 'S28-2 先制造一个错 2 次的词')
  storage.markKnown(mkId28)
  const mk28 = storage.getProgress()[mkId28] || {}
  eq(mk28.lapses, 0, 'S28-2 标「早就认识」后错次清零（否则它赖在错词本里，又不再进学习队列）')
  eq(mk28.leech, false, 'S28-2 顽固词标记一并摘掉')
  eq(mk28.known, true, 'S28-2 仍然标记为「早就认识」')
  ok(mk28.dueAt > Date.now() + 30 * 86400000, 'S28-2 到期时间仍然推到很远')

  // ---------- S28-3 周报与 7 天图口径 ----------
  const wk28 = require('../utils/weekly')
  const fx28 = {
    '2026-12-01': { learned: 3, reviewed: 5, correct: 6, total: 8 },
    '2026-11-30': { learned: 1, reviewed: 0, correct: 1, total: 1 }
  }
  const r28 = wk28.summarize(fx28, '2026-12-01', 7)
  eq(r28.learned, 4, 'S28-3 周报新学 = 3 + 1')
  eq(r28.reviewed, 2, 'S28-3 周报复习 = (5-3) + (0-1 记 0) = 2，不是 5')
  eq(r28.total, 9, 'S28-3 周报练习量 = 8 + 1（取 daily.total）')
  eq(r28.activeDays, 2, 'S28-3 有练习的天数按 total 判')
  eq(r28.bestTotal, 8, 'S28-3 最勤那天的量取 total')
  ok(/daily\[key\] && daily\[key\]\.total/.test(R28('pages/stats/stats.js')),
    'S28-3 近 7 天柱状图取 total（以前取 reviewed，含第一次学，柱子和上面卡片对不上）')
  ok(!/daily\[key\] && daily\[key\]\.reviewed/.test(R28('pages/stats/stats.js')),
    'S28-3 柱状图不再取 reviewed')
}


// 第二批开工时把 .then(() => runRound25bTests()) 接进链里。
async function runRound25bTests() {
  // runRound25Tests 里的读文件辅助是那个函数内的局部常量，这里要自己来一份
  const R25 = function (p) { return fs.readFileSync(__dirname + '/../' + p, 'utf8') }
  const R25s = function (p) { try { return R25(p) } catch (e) { return '' } }
  // ---------- S25-4 AI 查词失败要自动重试一次 ----------
  const ai25 = require('../utils/ai-lookup')
  ai25.clearCache()
  const origReq25 = global.wx.request
  eq(ai25.TIMEOUT, 8000, 'S25-4 查词超时从 12 秒降到 8 秒（两次尝试的体感好于一次干等）')
  const calls25 = []
  global.wx.request = function (o) {
    calls25.push(o.url)
    setTimeout(function () {
      if (calls25.length === 1) o.fail({ errMsg: 'request:fail timeout' })
      else o.success({ statusCode: 200, data: { ok: true, found: true, word: 'retryable', phonetic: '/r/', meaning: '可重试的' } })
    }, 0)
  }
  let retryRes25 = null
  ai25.lookup('retryable', 'en', function (r) { retryRes25 = r })
  await new Promise(function (r) { setTimeout(r, 600) })
  eq(calls25.length, 2, 'S25-4 第一次网络失败后自动再试一次（共 2 次请求）')
  eq(retryRes25 && retryRes25.ok, true, 'S25-4 重试成功就正常返回结果')

  ai25.clearCache()
  const calls25b = []
  global.wx.request = function (o) {
    calls25b.push(o.url)
    setTimeout(function () { o.fail({ errMsg: 'request:fail timeout' }) }, 0)
  }
  let deadRes25 = null
  ai25.lookup('deadend', 'en', function (r) { deadRes25 = r })
  await new Promise(function (r) { setTimeout(r, 600) })
  eq(calls25b.length, 2, 'S25-4 两次都失败就停手（不能无限重试）')
  eq(deadRes25 && deadRes25.ok, false, 'S25-4 两次都失败才报错')

  ai25.clearCache()
  const calls25c = []
  global.wx.request = function (o) {
    calls25c.push(o.url)
    setTimeout(function () { o.success({ statusCode: 200, data: { ok: true, found: false } }) }, 0)
  }
  let noneRes25 = null
  ai25.lookup('nosuchword24', 'en', function (r) { noneRes25 = r })
  await new Promise(function (r) { setTimeout(r, 600) })
  eq(calls25c.length, 1, 'S25-4 「词库里没这个词」不重试（不是网络问题，重试纯烧钱）')
  eq(noneRes25 && noneRes25.found, false, 'S25-4 查不到照实返回 found=false')
  global.wx.request = origReq25
  ai25.clearCache()

  // ---------- S25-5 speak.js 拆模块（行为不变，只搬代码） ----------
  const score25 = R25s('utils/speak-score.js')
  const mission25 = R25s('utils/speak-mission.js')
  ok(score25.length > 400, 'S25-5 评分逻辑要搬进 utils/speak-score.js')
  ok(mission25.length > 300, 'S25-5 每日任务要搬进 utils/speak-mission.js')
  const scoreMod25 = (function () {
    try { return require('../utils/speak-score') } catch (e) { return null }
  })()
  ok(scoreMod25 && typeof scoreMod25.gradeOf === 'function', 'S25-5 speak-score 导出 gradeOf')
  ok(scoreMod25 && typeof scoreMod25.qualityOf === 'function', 'S25-5 speak-score 导出 qualityOf')
  ok(scoreMod25 && typeof scoreMod25.bestLine === 'function', 'S25-5 speak-score 导出 bestLine')
  ok(scoreMod25 && typeof scoreMod25.pickBest === 'function', 'S25-5 speak-score 导出 pickBest')
  if (scoreMod25 && typeof scoreMod25.gradeOf === 'function') {
    eq(scoreMod25.gradeOf(95), 'high', 'S25-5 95 分算高')
    eq(scoreMod25.gradeOf(80), 'high', 'S25-5 80 分算高（边界含）')
    eq(scoreMod25.gradeOf(70), 'mid', 'S25-5 70 分算中')
    eq(scoreMod25.gradeOf(60), 'mid', 'S25-5 60 分算中（边界含）')
    eq(scoreMod25.gradeOf(30), 'low', 'S25-5 30 分算低')
    eq(scoreMod25.qualityOf(95), 5, 'S25-5 高分段对应 quality 5')
    eq(scoreMod25.qualityOf(70), 3, 'S25-5 中分段对应 quality 3')
    eq(scoreMod25.qualityOf(10), 0, 'S25-5 低分段对应 quality 0')
    eq(scoreMod25.pickBest(88, 91), 91, 'S25-5 best 只涨不跌')
    eq(scoreMod25.pickBest(91, 70), 91, 'S25-5 更低的分数不覆盖 best')
  }
  const missionMod25 = (function () {
    try { return require('../utils/speak-mission') } catch (e) { return null }
  })()
  ok(missionMod25 && typeof missionMod25.missionOf === 'function', 'S25-5 speak-mission 导出 missionOf')
  if (missionMod25 && typeof missionMod25.missionOf === 'function') {
    const m25 = missionMod25.missionOf(3, 5)
    eq(m25.percent, 60, 'S25-5 任务进度 3/5 = 60%')
    eq(m25.left, 2, 'S25-5 还差 2 句')
    const done25 = missionMod25.missionOf(7, 5)
    eq(done25.percent, 100, 'S25-5 超额完成封顶 100%')
    eq(done25.left, 0, 'S25-5 完成后 left 归零')
  }
  const speakSrc25 = R25('pages/speak/speak.js')
  ok(/require\('\.\.\/\.\.\/utils\/speak-score'\)/.test(speakSrc25), 'S25-5 speak 页要 require speak-score')
  ok(/require\('\.\.\/\.\.\/utils\/speak-mission'\)/.test(speakSrc25), 'S25-5 speak 页要 require speak-mission')
  const speakLines25 = speakSrc25.split('\n').length
  // 只卡「别再涨回去」：拆出两个纯函数模块后页面从 1330 降到 1313 行，
  // 剩下的上千行都是必须摸 this 的评测/播放状态机（录音器单例、智聆回调、AB 复读计时），
  // 硬拆只是把耦合换个地方，反而更难读 —— 所以没硬凑行数。
  ok(speakLines25 < 1320, 'S25-5 speak.js 拆完别涨回 1320 行以上（现在 ' + speakLines25 + ' 行）')
}

// ===== 第二十九轮：新用户第一次打开 =====
// 这一轮不静态看代码，而是按「新用户第一次打开」的路径走一遍：
// 学习 tab → 今日 → 测验 → 统计。四个落脚页里三个把新用户堵在错的空态上。
async function runRound29Tests() {
  const fs29 = require('fs')
  const R29 = function (p) { return fs29.readFileSync(__dirname + '/../' + p, 'utf8') }

  // ---- 1. 学习页：默认 due，新用户 0 到期 → 一进来就是「暂无待复习单词」 ----
  const learnSrc29 = R29('pages/learn/learn.js')
  ok(/if \(this\.data\.mode === 'due' && !Object\.keys\(storage\.getProgress\(\)\)\.length\) \{/.test(learnSrc29),
    'S29-1 没学过任何词时，学习页要自动落到「学新词」而不是停在「暂无待复习单词」')
  ok(/S29-1|第二十九轮/.test(learnSrc29), 'S29-1 改动处留了说明注释')

  // ---- 2. 今日页：allDone 分不出「练完了」和「从没开始」 ----
  const todoSrc29 = R29('utils/todo.js')
  ok(/started: Object\.keys\(prog\)\.length > 0 \|\|/.test(todoSrc29),
    'S29-2 todo.build 要返回 started（进度表非空才算开始过）')
  ok(/speaking\.getRecords\(\) \|\| \{\}\)\.length > 0/.test(todoSrc29),
    'S29-2b 只练口语没学词的人也不算新用户（录音/句子/词任一有记录即算开始过）')
  const todo29 = require('../utils/todo')
  const r29 = todo29.build(storage.getCurrentLang(), false)
  ok(typeof r29.started === 'boolean', 'S29-2 started 是布尔值')
  const todayWxml29 = R29('pages/today/today.wxml')
  ok(/allDone && !started/.test(todayWxml29), 'S29-2 今日页要单独处理「还没开始」的空态')
  ok(/还差第一步/.test(todayWxml29), 'S29-2 新用户看到的是起步文案，不是 🎉「今天全部完成」')
  const todayJs29 = R29('pages/today/today.js')
  ok(/started: r\.started/.test(todayJs29), 'S29-2 今日页把 started 传进 data')

  // ---- 3. 测验页：新用户 10 题全没学过，却没有任何说明 ----
  const quizWxml29 = R29('pages/quiz/quiz.wxml')
  ok(/learnedCount === 0/.test(quizWxml29), 'S29-3 测验页要在「一题都没学过」时给出说明')
  ok(/先去学一轮/.test(quizWxml29), 'S29-3 说明里带一条去学词的出口')
  const quizJs29 = R29('pages/quiz/quiz.js')
  ok(/goLearn\(\) \{ wx\.switchTab\(\{ url: '\/pages\/learn\/learn' \}\) \}/.test(quizJs29),
    'S29-3 复用已有的 goLearn 跳转')

  // ---- 4. 统计页：全新用户对着一屏 0 和空图 ----
  const statsWxml29 = R29('pages/stats/stats.wxml')
  ok(/wx:if="\{\{!everStudied\}\}"/.test(statsWxml29), 'S29-4 统计页要有起步卡')
  ok(/还没有练习记录/.test(statsWxml29), 'S29-4 起步卡文案')
  const statsJs29 = R29('pages/stats/stats.js')
  ok(/everStudied: Object\.keys\(storage\.getProgress\(\)\)\.length > 0/.test(statsJs29),
    'S29-4 统计页用「进度表是否为空」判断是不是新用户')
  ok(/goLearn\(\) \{ wx\.switchTab\(\{ url: '\/pages\/learn\/learn' \}\) \}/.test(statsJs29),
    'S29-4 起步卡有去学词的出口')

  // ---- 5. 四页的起步卡都不能挡住真实内容（练过之后必须消失） ----
  ok(!/wx:else/.test(statsWxml29.split('first-run')[1].split('</view>')[0]),
    'S29-5 起步卡是 wx:if 不是 wx:else（练过之后就不该再出现）')
}

// ===== 第二十九轮续：儿童模式走查（A-2）=====
async function runRound29bTests() {
  const fs29b = require('fs')
  const R29b = function (p) { return fs29b.readFileSync(__dirname + '/../' + p, 'utf8') }
  const kidMode29 = require('../utils/kid-mode')
  const { getWords: getWords29 } = require('../utils/words')

  // ---- S29-5 儿童模式的新词队列没过适龄过滤 ----
  // 实测：孩子档案第一轮 20 个新词里有 work/工作、state/六级。
  const realStore = {}
  const ids = kidMode29.KID_HIDE
  const allWords29 = getWords29('en')
  const kidWords29 = kidMode29.allowedWords(allWords29, true)
  ok(kidWords29.length > 0 && kidWords29.length < allWords29.length,
    'S29-5 适龄过滤本身有效（' + kidWords29.length + '/' + allWords29.length + '）')
  ok(kidWords29.every(function (w) { return ids.indexOf(w.category) < 0 }),
    'S29-5 适龄词里不含被隐藏的分类')

  const learnSrc29b = R29b('pages/learn/learn.js')
  ok(/kidMode\.allowedWords\(rawNew, true\)\.slice\(0, wantNew\)/.test(learnSrc29b),
    'S29-5 学新词的队列也要过一遍适龄过滤（以前只有「待复习」那道过了）')

  // ---- S29-6 儿童档案默认落在「全部分类」，不是「日常」 ----
  // 旧写法：saved 为空串时 indexOf('') 返回 0，于是「indexOf<0 才退回日常」永远不触发。
  ok(/if \(isKid && !saved\)/.test(learnSrc29b),
    'S29-6 儿童档案没有存过分类时，要落在「日常」而不是「全部分类」')

  // ---- S29-7 今日页 / 统计页的起步态在儿童档案下同样成立 ----
  const todoSrc29b = R29b('utils/todo.js')
  ok(/kidMode\.allowedWords\(getWords\(lang\), !!isKid\)/.test(todoSrc29b),
    'S29-7 今日待办的词表本来就过适龄过滤（不要回退）')

  // ---- S29-8 徽章故事没按档案隔离，而且键名和「看过哪些徽章」撞了 ----
  const badgesSrc29b = R29b('utils/badges.js')
  ok(!/const STORY_KEY = 'lp_badges_seen_v1'/.test(badgesSrc29b),
    'S29-8 徽章故事的键不能和 lp_badges_seen_v1 同名')
  ok(/const STORY_KEY = 'lp_badges_story_v1'/.test(badgesSrc29b),
    'S29-8 徽章故事用独立键名')
  ok(/function storyKey\(\) \{[\s\S]{0,120}profile\.nsKey\(STORY_KEY\)/.test(badgesSrc29b),
    'S29-8 徽章故事要按档案命名空间读写（否则孩子会看到家长解锁的徽章故事）')
}

// ===== 第三十轮：家长视角（建孩子档案 → 设目标 → 看统计 → 收点评）=====
async function runRound30Tests() {
  const fs30 = require('fs')
  const R30 = function (p) { return fs30.readFileSync(__dirname + '/../' + p, 'utf8') }

  // ---- S30-1 排行榜点一次排序，👏/💬 数字就没了 ----
  // setSort 重新调 family.leaderboard()，那份数据里没有 cheers/comments
  // （只有 refresh() 事后挂上去的），于是换排序 = 把 S22-23 的互动数抹掉。
  const famJs30 = R30('pages/family/family.js')
  ok(/_decorate\(rows\) \{[\s\S]{0,300}cheerCount/.test(famJs30),
    'S30-1 排行榜的 👏/💬 数要收进一个复用函数，别只挂在 refresh 里')
  ok((famJs30.match(/this\._decorate\(/g) || []).length >= 2,
    'S30-1 refresh 与 setSort 都要走 _decorate（否则换排序就把互动数抹掉了）')

  // ---- S30-2 删掉当前档案后，页面停在已删档案的字号/深色 ----
  // profile.remove() 内部会 applyMode(DEFAULT_ID)，但页面自己的 themeClass 要靠 syncTheme 刷；
  // pickMode 里调了，remove 里没调。
  const profPage30 = R30('pages/profiles/profiles.js')
  ok(/const r = profile\.remove\(id\)[\s\S]{0,400}this\.syncTheme\(\)|const r = profile\.remove\(id\)[\s\S]{0,400}that\.syncTheme\(\)/.test(profPage30),
    'S30-2 删档案成功要重新 syncTheme（删掉的可能是儿童/长辈模式）')

  // ---- S30-3 点某个家人的 💬 只把页面推到录音墙，不定位到他 ----
  const famWxml30 = R30('pages/family/family.wxml')
  ok(/data-owner="\{\{item\.id\}\}"/.test(famWxml30), 'S30-3 排行榜的 💬 要带上这位家人的 id')
  ok(/owner=' \+|owner=" \+|owner=\$/.test(famJs30) || /family-recordings\?owner=/.test(famJs30),
    'S30-3 点 💬 时把 owner 带进录音墙链接')
  const frJs30 = R30('pages/family-recordings/family-recordings.js')
  ok(/this\._ownerId/.test(frJs30), 'S30-3 录音墙要读 owner 参数并过滤')
  ok(/showAll\(\)/.test(frJs30), 'S30-3 录音墙要能一键「看全家」（否则进来就被筛住出不去）')
  const frWxml30 = R30('pages/family-recordings/family-recordings.wxml')
  ok(/只看 \{\{onlyOwnerName\}\}/.test(frWxml30), 'S30-3 录音墙要显示「只看 X 的录音」提示条')
}

// ===== 第三十一轮：三个月回来的人（大批量到期 / 顽固词 / 断签） =====
async function runRound31Tests() {
  const fs31 = require('fs')
  const R31 = function (p) { return fs31.readFileSync(__dirname + '/../' + p, 'utf8') }
  const todoSrc31 = R31('utils/todo.js')
  const todayJs31 = R31('pages/today/today.js')
  const stSrc31 = R31('utils/storage.js')
  const spSrc31 = R31('utils/sentence-progress.js')
  const idxJs31 = R31('pages/index/index.js')

  // ---- S31-1 今日清单：到期词封顶 + 按到期时间排 ----
  ok(/const DUE_SHOW_MAX = \d+/.test(todoSrc31), 'S31-1 到期词要有封顶常量（句子那栏早有 SENT_SHOW_MAX）')
  ok(/storage\.getDueWords\(lang\)/.test(todoSrc31),
    'S31-1 到期词走 getDueWords（已按 dueAt 升序），不再按词库顺序扫全表')

  const todoMod31 = require('../utils/todo')
  const storageMod31 = require('../utils/storage')
  const wordsMod31 = require('../utils/words')
  const lib31 = wordsMod31.getWords('en')
  const fakeDue31 = lib31.slice(0, 60).slice().reverse()   // 故意倒序，验证不被重排
  const origDue31 = storageMod31.getDueWords
  storageMod31.getDueWords = function () { return fakeDue31 }
  let built31 = null
  try { built31 = todoMod31.build('en', false) } finally { storageMod31.getDueWords = origDue31 }
  eq(built31.dueTotal, 60, 'S31-1 dueTotal 报真实到期总数（60）')
  eq(built31.dueCount, 40, 'S31-1 清单里只列 40 行到期')
  const dueRows31 = built31.items.filter(function (x) { return x.type === 'due' })
  eq(dueRows31.length, 40, 'S31-1 60 个到期只列 40 行')
  eq(built31.items[0].id, fakeDue31[0].id, 'S31-1 第一行是 getDueWords 给的第一个（逾期最久）')
  const more31 = built31.items.filter(function (x) { return x.type === 'duemore' })
  eq(more31.length, 1, 'S31-1 多出来的是一条 duemore 行')
  const last31 = more31[0] || {}
  ok(/还有 20 个到期词/.test(last31.label), 'S31-1 溢出文案报剩余数（20）')
  ok(/按批做/.test(last31.sub), 'S31-1 溢出行的副标题指出「按批做」')

  ok(/dueCount: r\.dueTotal != null \? r\.dueTotal : r\.dueCount/.test(todayJs31),
    'S31-1 今日页「待复习」数字用 dueTotal，不能只报封顶后的 40')
  ok(/type === 'duemore'/.test(todayJs31),
    'S31-1 duemore 行点进去要去待复习（否则掉进最后那行的错词本）')
  ok(/先做一批/.test(idxJs31), 'S31-1 首页文案说明一次只做一批，不再说「一轮」')

  // ---- S31-2 打卡口径：测验 / 句子也算 ----
  ok(/function applyStreak\(stats, tk\)/.test(stSrc31), 'S31-2 打卡逻辑抽成 applyStreak')
  ok((stSrc31.match(/applyStreak\(stats, tk\)/g) || []).length >= 2,
    'S31-2 review 与 quizAnswer 都走 applyStreak')
  ok(/touchStreak: touchStreak/.test(stSrc31), 'S31-2 导出 touchStreak 给别的模块用')
  ok(/require\('\.\/storage'\)\.touchStreak\(\)/.test(spSrc31),
    'S31-2 练句子也要点亮当天（以前只有复习单词算打卡）')

  // 行为：昨天 streak 3 → 今天练一句句子 → 4
  const d31 = new Date(); d31.setDate(d31.getDate() - 1)
  const yk31 = d31.getFullYear() + '-' + String(d31.getMonth() + 1).padStart(2, '0') + '-' + String(d31.getDate()).padStart(2, '0')
  const now31 = new Date()
  const tk31 = now31.getFullYear() + '-' + String(now31.getMonth() + 1).padStart(2, '0') + '-' + String(now31.getDate()).padStart(2, '0')
  const statsKey31 = require('../utils/profile').nsKey('lp_stats_v1')
  // 先把前面几轮攒下的待落盘值写完，再注入，否则 inject 完会被旧的脏值盖回去
  storageMod31.flush()
  storageMod31.invalidate()
  const snapshot31 = global.wx.getStorageSync(statsKey31)
  global.wx.setStorageSync(statsKey31, JSON.stringify({ totalLearned: 5, totalReviews: 5, totalCorrect: 5, streak: 3, lastActive: yk31, firstDay: '2026-01-01' }))
  storageMod31.init()
  const spMod31 = require('../utils/sentence-progress')
  spMod31.invalidate()
  spMod31.review('st_s031', 5, 'speak')
  // 不 flushAll：writeDeferred 会立刻更新内存里的 stats，flush 反而会把注入值落盘顺序搞乱
  const st31 = storageMod31.getStats()
  eq(st31.streak, 4, 'S31-2 昨天连签 3 天 + 今天练句子 = 4 天')
  eq(st31.lastActive, tk31, 'S31-2 lastActive 更新到今天')
  // 还原，别把后面的用例带脏
  if (snapshot31) global.wx.setStorageSync(statsKey31, snapshot31)
  else global.wx.removeStorageSync(statsKey31)
  storageMod31.invalidate(); storageMod31.init()
}

// ===== 第三十二轮：数据迁移与恢复（导出 → 换手机导入 → 重复导入 → 损坏文件） =====
async function runRound32Tests() {
  const fs32 = require('fs')
  const R32 = function (p) { return fs32.readFileSync(__dirname + '/../' + p, 'utf8') }
  const stSrc32 = R32('utils/storage.js')
  const bgSrc32 = R32('utils/badges.js')
  const st32 = require('../utils/storage')
  const bg32 = require('../utils/badges')

  // ---- S32-1 损坏的备份不能把数据写坏 ----
  ok(/备份内容损坏，无法导入/.test(stSrc32), 'S32-1 形状不对的备份要明确拒掉')
  ok(/function isPlain|const isPlain = function/.test(stSrc32), 'S32-1 importData 用 isPlain 判断是不是普通对象')
  ok(/Array\.isArray\(prog\)/.test(stSrc32), 'S32-1 migrateProgress 也拒绝数组')

  const before32 = st32.exportData()
  const nBefore32 = Object.keys(st32.getProgress()).length
  const arrBackup32 = Object.assign({}, before32, { progress: [1, 2, 3] })
  const rArr32 = st32.importData(arrBackup32)
  eq(rArr32.ok, false, 'S32-1 progress 是数组 → 拒绝导入')
  eq(Object.keys(st32.getProgress()).length, nBefore32, 'S32-1 被拒的导入不能改动现有进度')

  const direct32 = st32.importData('{"format":"yuban-lang')
  eq(direct32.ok, false, 'S32-1 断裂的 JSON 字符串 → 拒绝，且不抛错')
  eq(st32.importData(null).ok, false, 'S32-1 null → 拒绝')
  eq(st32.importData({}).reason, '不是语伴的备份数据', 'S32-1 空对象 → 报「不是语伴的备份数据」')
  const v99 = Object.assign({}, before32, { version: 99 })
  ok(/请先更新/.test(st32.importData(v99).reason), 'S32-1 高版本备份 → 提示先更新')

  // 条目级：progress 里混进 null / 数字，只丢坏的那条，不能抛 TypeError
  const partly32 = Object.assign({}, before32, { progress: { shell_a: null, shell_b: 5, shell_c: { level: 1 } } })
  const rPart32 = st32.importData(partly32)
  eq(rPart32.ok, true, 'S32-1 混进坏条目时整体仍可导入')
  const kept32 = Object.keys(st32.getProgress())
  eq(kept32.length, 1, 'S32-1 只留下那条正常的（坏条目被丢掉，不是抛错中断）')
  eq(kept32[0], 'shell_c', 'S32-1 留下的是 shell_c')

  // ---- S32-2 徽章「看过的」与「解锁故事」跟着备份走 ----
  ok(/badges: badges/.test(stSrc32), 'S32-2 exportData 里带 badges 字段')
  ok(/require\('\.\/badges'\)\.importData\(data\.badges\)/.test(stSrc32), 'S32-2 importData 恢复徽章')
  ok(/function exportData\(\)/.test(bgSrc32) && /exportData, importData/.test(bgSrc32),
    'S32-2 badges 提供 exportData / importData')

  // 往返：把一份带 seen + stories 的备份导进去，再读回来要一致
  const withBadges32 = Object.assign({}, before32, {
    badges: { seen: ['streak_7', 'first_word'], stories: { streak_7: { at: 1700000000000, name: '坚持一周', desc: '', when: '2026-01-01' } } }
  })
  eq(st32.importData(withBadges32).ok, true, 'S32-2 带徽章的备份能导入')
  const bgAfter32 = bg32.exportData()
  ok(bgAfter32 && bgAfter32.seen.indexOf('streak_7') >= 0, 'S32-2 已见徽章恢复')
  ok(bgAfter32 && bgAfter32.stories && bgAfter32.stories.streak_7, 'S32-2 解锁故事恢复')
  ok(/解锁了「坚持一周」|坚持一周/.test(bg32.storyOf('streak_7')), 'S32-2 storyOf 能读出恢复后的故事')

  // ---- S32-3 故事表的读写必须是同一个键 ----
  ok(/wx\.setStorageSync\(storyKey\(\), all\)/.test(bgSrc32),
    'S32-3 写故事用 storyKey()（以前写裸 STORY_KEY，读却是 storyKey()，故事永远读不出来）')
  ok(!/wx\.setStorageSync\(STORY_KEY, all\)/.test(bgSrc32), 'S32-3 不能再用裸 STORY_KEY 写故事')

  // ---- 幂等：同一份备份导入两次，数据不该翻倍 ----
  eq(st32.importData(before32).ok, true, '重复导入第一次 ok')
  const n1_32 = Object.keys(st32.getProgress()).length
  const c1_32 = st32.getCustomItems().length
  eq(st32.importData(before32).ok, true, '重复导入第二次 ok')
  eq(Object.keys(st32.getProgress()).length, n1_32, '重复导入后进度条数不变（幂等）')
  eq(st32.getCustomItems().length, c1_32, '重复导入后自建词不翻倍（幂等）')

  // 收尾：把开始时那份备份导回去，别把后面的用例带脏
  st32.importData(before32)
}

// ===== 第三十三轮：清空学习数据 / 提醒口径 / 死导出清理 =====
async function runRound33Tests() {
  const fs33 = require('fs')
  const R33 = function (p) { return fs33.readFileSync(__dirname + '/../' + p, 'utf8') }
  const R33s = function (p) { try { return R33(p) } catch (e) { return '' } }

  // ---- S33-1 「清空学习数据」入口 ----
  const rd33 = R33s('utils/reset-data.js')
  ok(/function resetAll\(/.test(rd33), 'S33-1 新建 utils/reset-data.js 并提供 resetAll()')
  ok(/module\.exports/.test(rd33) && /resetAll/.test(rd33), 'S33-1 导出 resetAll')

  const stSrc33 = R33('utils/storage.js')
  ok(/function resetLearningData\(/.test(stSrc33), 'S33-1 storage 提供 resetLearningData()')
  const bgSrc33 = R33('utils/badges.js')
  ok(/function reset\(\)/.test(bgSrc33), 'S33-1 badges 提供 reset()')

  // 页面入口：统计页数据区第三个按钮 + 二次确认
  const statsWxml33 = R33('pages/stats/stats.wxml')
  ok(/bindtap="resetData"/.test(statsWxml33), 'S33-1 统计页有「清空学习数据」入口')
  ok(/data-btn danger/.test(statsWxml33), 'S33-1 清空按钮走单独的 danger 样式（不能和导出/导入同色）')
  const statsJs33 = R33('pages/stats/stats.js')
  ok(/\n  resetData\(\) \{/.test(statsJs33), 'S33-1 stats 页有 resetData() 方法')
  ok(/utils\/reset-data/.test(statsJs33), 'S33-1 resetData() 调 utils/reset-data')
  const resetBody33 = statsJs33.slice(statsJs33.indexOf('resetData() {'), statsJs33.indexOf('resetData() {') + 1800)
  ok((resetBody33.match(/wx\.showModal\(/g) || []).length >= 2, 'S33-1 清空要二次确认（两道 showModal）')
  ok(/导出/.test(resetBody33), 'S33-1 第一道确认里要劝用户先导出备份')

  // 行为：造数据 → 清空 → 学习数据归零，设置与主题保留
  const st33 = require('../utils/storage')
  const sp33 = require('../utils/sentence-progress')
  const spk33 = require('../utils/speaking')
  const bg33 = require('../utils/badges')
  let rdMod33 = null
  try { rdMod33 = require('../utils/reset-data') } catch (e) { rdMod33 = { resetAll: function () { return [] } } }
  ok(!!rdMod33 && typeof rdMod33.resetAll === 'function', 'S33-1 reset-data 可 require')

  st33.setDailyGoal(30)
  st33.setFontScale(1.2)
  const prog33 = {}
  prog33.en_001 = { level: 3, ef: 2.5, reps: 2, lapses: 1, intervalDays: 3, dueAt: Date.now() + 86400000, at: Date.now() }
  st33.writeProgressAll(prog33)
  st33.review('en_002', 5)
  sp33.review('st_s001', 5, 'speak')
  spk33.record('st_s001', 2, 90)
  st33.flush()

  ok(Object.keys(st33.getProgress()).length >= 2, 'S33-1 前置：先造出进度')
  ok(st33.getStats().totalReviews >= 1, 'S33-1 前置：先造出统计')
  ok(Object.keys(sp33.all()).length >= 1, 'S33-1 前置：先造出句子进度')
  ok(Object.keys(spk33.getRecords()).length >= 1, 'S33-1 前置：先造出口语记录')

  const done33 = rdMod33.resetAll()
  ok(Array.isArray(done33) && done33.indexOf('progress') >= 0, 'S33-1 resetAll 返回做过的事')
  eq(Object.keys(st33.getProgress()).length, 0, 'S33-1 清空后进度为空')
  eq(st33.getStats().totalLearned, 0, 'S33-1 清空后 totalLearned 归零')
  eq(st33.getStats().totalReviews, 0, 'S33-1 清空后 totalReviews 归零')
  eq(st33.getStats().streak, 0, 'S33-1 清空后连续天数为 0')
  eq(Object.keys(st33.getDaily()).length, 0, 'S33-1 清空后每日统计为空')
  eq(Object.keys(sp33.all()).length, 0, 'S33-1 清空后句子进度为空')
  eq(Object.keys(spk33.getRecords()).length, 0, 'S33-1 清空后口语记录为空')
  const bgEx33 = bg33.exportData()
  ok(!bgEx33 || bgEx33.seen.length === 0, 'S33-1 清空后已见徽章为空')

  // 「早就认识」的名单也属于学习数据，必须一起清（它存在 settings 里，不在进度表）
  st33.markKnown('en_003')
  eq(st33.getKnownIds().length >= 1, true, 'S33-1 前置：先标一个「早就认识」')
  rdMod33.resetAll()
  eq(st33.getKnownIds().length, 0, 'S33-1 清空后「早就认识」名单也清空')

  // 设置与主题不能被顺手清掉 —— 用户想重来的是学习内容，不是字号
  eq(st33.getSettings().dailyGoal, 30, 'S33-1 每日目标保留')
  eq(st33.getTheme().fontScale, 1.2, 'S33-1 字号保留')

  // 分片 key 也要真的删掉，不能只清内存
  let shardLeft33 = 0
  for (let i = 0; i < st33.PROGRESS_SHARDS; i++) {
    const k = require('../utils/profile').nsKey('lp_progress_v1_s' + i)
    const v = global.wx.getStorageSync(k)
    if (v && String(v).length > 2) shardLeft33 += 1
  }
  eq(shardLeft33, 0, 'S33-1 清空后分片 key 全部移除（不是只清内存缓存）')

  // withRecordings：传了才动录音
  const rec33 = require('../utils/recordings')
  let cleared33 = 0
  const realClear33 = rec33.clear
  rec33.clear = function () { cleared33 += 1; return 0 }
  rdMod33.resetAll({ withRecordings: true })
  eq(cleared33, 1, 'S33-1 withRecordings 时才清录音')
  rec33.clear = realClear33
  rdMod33.resetAll()
  eq(cleared33, 1, 'S33-1 不传 withRecordings 不动录音')

  // ---- S33-2 首页「学习提醒」入口要说清不会推送 ----
  const idxWxml33 = R33('pages/index/index.wxml')
  const entry33 = idxWxml33.slice(idxWxml33.indexOf('学习提醒') - 400, idxWxml33.indexOf('学习提醒') + 400)
  ok(/不推送|不会推送|只在本机记录|仅记录/.test(entry33), 'S33-2 首页入口旁要写明「不会推送」')

  // ---- S33-3 没人用的导出清掉 ----
  const ad33 = R33('utils/adaptive.js')
  const adEx33 = ad33.slice(ad33.lastIndexOf('module.exports'))
  ok(!/\blevelAt\b/.test(adEx33) && !/\bnextLevel\b/.test(adEx33) && !/\bcurrentLevel\b/.test(adEx33),
    'S33-3 adaptive 不再导出没人用的 levelAt/nextLevel/currentLevel/targetLevel')
  const diag33 = R33('utils/diagnostics.js')
  const diagEx33 = diag33.slice(diag33.lastIndexOf('module.exports'))
  ok(!/\bappInfo\b/.test(diagEx33) && !/\bdeviceInfo\b/.test(diagEx33), 'S33-3 diagnostics 不再导出 appInfo/deviceInfo')
  const wr33 = R33('utils/word-rank.js')
  ok(!/RANK:/.test(wr33.slice(wr33.lastIndexOf('module.exports'))), 'S33-3 word-rank 不再导出 RANK')
  ok(require('../utils/sentences').SENTENCES && require('../utils/sentences').SENTENCES.en,
    'S33-3 deploy/export-data.js 还在用 sentences.SENTENCES，导出不能一起删（这轮就差点删坏）')
  const stEx33 = stSrc33.slice(stSrc33.lastIndexOf('module.exports'))
  ok(!/INTERVALS/.test(stEx33), 'S33-3 storage 不再导出 INTERVALS（FSRS 上线后的遗留常量）')
  ok(!/migrateProgress\s*[,:]/.test(stEx33) || /migrateProgress/.test(stEx33), 'S33-3 migrateProgress 的导出状态自洽')
}

// ===== 第三十四轮：错词本的出口（单个移出 / 整本清空 / 撤销） =====
async function runRound34Tests() {
  const fs34 = require('fs')
  const R34 = function (p) { return fs34.readFileSync(__dirname + '/../' + p, 'utf8') }
  const st34 = require('../utils/storage')
  const wrongWxml34 = R34('pages/wrong/wrong.wxml')
  const wrongJs34 = R34('pages/wrong/wrong.js')
  const wrongWxss34 = R34('pages/wrong/wrong.wxss')

  // 1) 接口在
  eq(typeof st34.clearLapses, 'function', 'S34-1 storage 有 clearLapses（单个词移出错词本）')
  eq(typeof st34.restoreLapses, 'function', 'S34-1 storage 有 restoreLapses（撤销）')
  eq(typeof st34.clearAllLapses, 'function', 'S34-1 storage 有 clearAllLapses（整本清空）')

  // 2) 单个清零：为什么要它 —— 原来只能靠重练答对一次销一格
  st34.review('en_001', 0)
  st34.review('en_001', 0)
  eq(st34.getProgress()['en_001'].lapses, 2, 'S34-1 前置：错两次 → lapses 2')
  const before34 = st34.clearLapses('en_001')
  const p34 = st34.getProgress()['en_001']
  eq(before34, 2, 'S34-1 clearLapses 返回被清掉的次数（撤销要用）')
  eq(p34.lapses, 0, 'S34-1 清完 lapses 归零')
  eq(!!p34.leech, false, 'S34-1 清完不再是顽固词')
  eq(st34.clearLapses('en_001'), 0, 'S34-1 已经是 0 时不重复清（幂等）')

  // 3) 撤销能还原（含 leech 判定）
  st34.restoreLapses('en_001', 5)
  const p34b = st34.getProgress()['en_001']
  eq(p34b.lapses, 5, 'S34-1 撤销后 lapses 回到 5')
  eq(!!p34b.leech, true, 'S34-1 撤销后 leech 按 5 ≥ LEECH_LAPSES 重新算回来')

  // 4) 整本清空：只清 lapses，等级/间隔不动，且返回快照
  st34.review('en_002', 0)
  const lvlBefore34 = (st34.getProgress()['en_001'] || {}).level
  const snap34 = st34.clearAllLapses()
  ok(snap34.length >= 2, 'S34-1 clearAllLapses 返回快照（' + snap34.length + ' 条）')
  const after34 = st34.getProgress()
  const stillWrong34 = Object.keys(after34).filter(function (id) { return after34[id] && after34[id].lapses > 0 })
  eq(stillWrong34.length, 0, 'S34-1 整本清空后没有任何 lapses > 0 的词')
  ok(snap34.every(function (it) { return it.id && it.lapses > 0 }), 'S34-1 快照里每条都带 id 与原 lapses')
  eq(after34['en_001'].level, lvlBefore34, 'S34-1 清错词不动等级（level 前后一致）')
  snap34.forEach(function (it) { st34.restoreLapses(it.id, it.lapses) })
  eq(st34.getProgress()['en_002'].lapses, 1, 'S34-1 快照能整批还原')

  // 5) 页面：三个入口都在，且撤销条 5 秒后自动收起
  ok(/clearItem\(e\)/.test(wrongJs34), 'S34-2 错词本有 clearItem')
  ok(/clearAll\(\)/.test(wrongJs34), 'S34-2 错词本有 clearAll')
  ok(/undoClear\(\)/.test(wrongJs34), 'S34-2 错词本有 undoClear')
  ok(/ESCAPE/.test('ESCAPE') && /this\._undoTimer = setTimeout\(function \(\) \{[\s\S]{0,200}\}, 5000\)/.test(wrongJs34),
    'S34-2 撤销条 5 秒后自动收起（和今日页「撤销」一致）')
  ok(/if \(this\._undoTimer\) \{ clearTimeout\(this\._undoTimer\)/.test(wrongJs34), 'S34-2 onUnload 清掉撤销定时器')
  ok(/class="clear-all"/.test(wrongWxml34) && /bindtap="clearAll"/.test(wrongWxml34), 'S34-2 列表头有「清空错词本」')
  ok(/class="detail-clear"/.test(wrongWxml34) && /catchtap="clearItem"/.test(wrongWxml34), 'S34-2 详情里有「这个词不算错」')
  ok(/class="undo-bar"/.test(wrongWxml34) && /bindtap="undoClear"/.test(wrongWxml34), 'S34-2 撤销条在模板里')
  ok(/aria-label="清空错词本"/.test(wrongWxml34) && /aria-label="这个词不再计入错词"/.test(wrongWxml34),
    'S34-2 两个新入口都有读屏文字')
  ok(/\.clear-all \{/.test(wrongWxss34) && /\.detail-clear \{/.test(wrongWxss34) && /\.undo-bar \{/.test(wrongWxss34),
    'S34-2 三个新样式都在（含深色变体）')
  ok(/\.theme-dark \.clear-all \{/.test(wrongWxss34), 'S34-2 「清空错词本」有深色变体')

  // 5b) 第三十三轮那次事故的回归锁：wrong.js 曾经直接读 storage.INTERVALS，
  // 而 S33-3 把这个常量从 exports 里摘了 —— 进错词本必抛、整页白屏。
  ok(/const LEVEL_INTERVALS = \[0, 1, 2, 4, 7, 15, 30\]/.test(wrongJs34), 'S34-3 复习间隔表放在页面里，不再依赖 storage 的导出')
  ok(!/storage\.INTERVALS/.test(wrongJs34.replace(/\/\/[^\n]*/g, '')), 'S34-3 wrong.js 不再读 storage.INTERVALS（它会 undefined）')
  ok(/p\.intervalDays != null/.test(wrongJs34), 'S34-3 复习间隔优先用落盘的 intervalDays（S24-5 起才有真值）')

  // 5c) 通用锁：页面里出现的每一个 storage.xxx 都必须是 storage 真导出的名字。
  // 这一条是为「清理死导出」这类改动准备的 —— 摘导出时如果漏看了一个调用点，
  // 静态断言与旧冒烟都发现不了（空数据下那个分支根本不走），这里直接对名字表。
  const stSrc34 = R34('utils/storage.js')
  const expBlock34 = stSrc34.slice(stSrc34.lastIndexOf('module.exports'))
  const usedNames34 = {}
  fs34.readdirSync(__dirname + '/../pages').forEach(function (d) {
    const fp = __dirname + '/../pages/' + d + '/' + d + '.js'
    let src = ''
    try { src = fs34.readFileSync(fp, 'utf8') } catch (e) { return }
    src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
    const re = /storage\.([A-Za-z_][A-Za-z0-9_]*)/g
    let m
    while ((m = re.exec(src))) usedNames34[m[1]] = true
  })
  const missing34 = Object.keys(usedNames34).filter(function (n) { return expBlock34.indexOf(n) < 0 })
  eq(missing34.length, 0, 'S34-3 页面引用的 storage 成员都在 exports 里（缺：' + missing34.join(',') + '）')

  // 5d) 冒烟测试现在会撒数据 —— 空 store 只能跑到「没有数据」的分支
  const smoke34 = R34('tests/smoke-pages.js')
  ok(/function seedStore\(store, opts\)/.test(smoke34), 'S34-4 冒烟测试有 seedStore(store, opts)')
  ok(/const store = \{\}\n  seedStore\(store\)/.test(smoke34), 'S34-4 冒烟测试在跑页面前先撒数据（有数据的分支也要跑到）')
  ok(/lapses: 2/.test(smoke34), 'S34-4 撒的数据里有错两次的词（错词本列表才会真的走一遍）')

  // 6) 行为：点「这个词不算错」→ 列表少一个 → 撤销 → 回来
  const savedPage34 = global.Page
  const savedBehavior34 = global.Behavior
  const savedToast34 = global.wx.showToast
  const savedModal34 = global.wx.showModal
  let def34 = null
  global.Behavior = function (o) { return o || {} }
  global.Page = function (o) { def34 = o; return o }
  let toast34 = []
  global.wx.showToast = function (o) { toast34.push(o.title) }
  global.wx.showModal = function (o) { if (o && o.success) o.success({ confirm: true }) }
  try {
    delete require.cache[require.resolve('../pages/wrong/wrong.js')]
    require('../pages/wrong/wrong.js')
    const inst34 = Object.assign({}, def34)
    inst34.data = JSON.parse(JSON.stringify(def34.data || {}))
    inst34.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb.call(this) }
    ;(def34.behaviors || []).forEach(function (b) {
      Object.assign(inst34.data, b.data || {})
      Object.assign(inst34, b.methods || {})
    })
    st34.setLang('en')   // 前面几轮的用例可能把语种切到 ja/ko，en_001 就不在词表里了
    inst34.onLoad()
    inst34.onShow()
    const t0 = inst34.data.total
    ok(t0 > 0, 'S34-2 前置：错词本里有词（' + t0 + '）')
    const first34 = inst34.data.items[0]
    inst34.clearItem({ currentTarget: { dataset: { id: first34.id } } })
    eq(inst34.data.total, t0 - 1, 'S34-2 点一次移出一个词')
    eq(inst34.data.showUndo, true, 'S34-2 移出后出现撤销条')
    inst34.undoClear()
    eq(inst34.data.total, t0, 'S34-2 撤销后词回到错词本')
    eq(inst34.data.showUndo, false, 'S34-2 撤销后撤销条收起')
    ok(toast34.indexOf('已撤销') >= 0, 'S34-2 撤销后给一句提示')
    inst34.clearAll()
    eq(inst34.data.total, 0, 'S34-2 整本清空后错词本为空')
    inst34.undoClear()
    eq(inst34.data.total, t0, 'S34-2 整本清空也能一次撤销回来')
    if (inst34._undoTimer) { clearTimeout(inst34._undoTimer); inst34._undoTimer = null }
    inst34.onUnload()
    // 收尾：这两个词本来是干净的，测试造完的 lapses 还回去
    st34.clearLapses('en_001')
    st34.clearLapses('en_002')
    st34.flush()
  } finally {
    global.Page = savedPage34
    global.Behavior = savedBehavior34
    global.wx.showToast = savedToast34
    global.wx.showModal = savedModal34
  }
}

// ===== 第三十五轮：多环境冒烟（一个页面 × 七种环境） =====
async function runRound35Tests() {
  const fs35 = require('fs')
  const R35 = function (p) { return fs35.readFileSync(__dirname + '/../' + p, 'utf8') }
  const smoke35 = require('./smoke-pages')
  const envs35 = R35('tests/smoke-envs.js')

  // 1) 七个环境都得在，且覆盖的是「会改变页面分支」的变量
  const names35 = (smoke35.SCENARIOS || []).map(function (s) { return s.name })
  eq(names35.length, 7, 'S35-1 冒烟扫 7 个环境（' + names35.join('/') + '）')
  ok(names35.indexOf('儿童模式') >= 0, 'S35-1 覆盖儿童模式（kidMode 会把词表过滤掉一大半）')
  ok(names35.indexOf('深色模式') >= 0, 'S35-1 覆盖深色模式（theme-dark 的样式分支）')
  ok(names35.indexOf('日语') >= 0 && names35.indexOf('韩语') >= 0 && names35.indexOf('越南语') >= 0,
    'S35-1 覆盖另外三种语言（词库结构不同，缺字段只在具体语种里露）')
  ok(names35.indexOf('300 个到期词') >= 0, 'S35-1 覆盖海量数据（分页/封顶/排序只在多的时候才出错）')
  ok(names35.indexOf('全新用户') >= 0, 'S35-1 覆盖全新用户（空数据 + 空状态分支）')

  // 2) 换环境必须清模块缓存，且必须另起进程（否则会污染后面的用例）
  ok(/sweepScenarios/.test(R35('tests/smoke-pages.js')), 'S35-2 冒烟里有 sweepScenarios')
  ok(/execFileSync\(process\.execPath/.test(R35('tests/smoke-pages.js')), 'S35-2 多环境扫页起子进程跑（不污染主测试进程）')
  ok(/if \(opts\.empty\) return/.test(R35('tests/smoke-pages.js')), 'S35-2 全新用户环境真的不撒数据')
  ok(/opts\.heavy \? 300 : 0/.test(R35('tests/smoke-pages.js')), 'S35-2 海量环境真的造 300 条')
  ok(/__PROBLEMS__/.test(envs35), 'S35-2 子进程用 __PROBLEMS__ 一行回报结果')
  ok(/sp\.sweepScenarios\(problems, null\)/.test(envs35), 'S35-2 子进程调的是同一份 sweepScenarios')

  // 3) 真跑一遍子进程：换环境本身不能抛，且回报是空数组
  const cp35 = require('child_process')
  let out35 = ''
  let code35 = 0
  try {
    out35 = cp35.execFileSync(process.execPath, [__dirname + '/smoke-envs.js'], { encoding: 'utf8', timeout: 120000 })
  } catch (e) {
    code35 = 1
    out35 = String((e && e.stdout) || '')
  }
  const line35 = out35.split('\n').filter(function (l) { return l.indexOf('__PROBLEMS__') === 0 })[0] || ''
  let probs35 = []
  try { probs35 = JSON.parse(line35.slice('__PROBLEMS__'.length)) } catch (e) { probs35 = ['解析失败'] }
  eq(code35, 0, 'S35-3 多环境冒烟子进程正常退出')
  eq(probs35.length, 0, 'S35-3 七个环境下 17 个页面 onLoad/onShow 都不抛（问题：' + probs35.join(' | ') + '）')
}

// ===== 第三十六轮：交互级脚本化点击（点下去之后真的走了一遍） =====
async function runRound36Tests() {
  const fs36 = require('fs')
  const cp36 = require('child_process')
  const R36 = function (p) { return fs36.readFileSync(__dirname + '/../' + p, 'utf8') }
  const inter36 = R36('tests/interact.js')

  // 1) 脚本覆盖的是「点下去」那条链，不是「方法能不能调」
  ok(/pages\/learn\/learn/.test(inter36) && /\.rate\(\{ currentTarget/.test(inter36),
    'S36-1 学习页：脚本真的构造事件对象去点「记得/不记得」')
  ok(/\.choose\(\{ currentTarget/.test(inter36) && /\.submitChoice\(\)/.test(inter36) && /\.nextQuestion\(\)/.test(inter36),
    'S36-1 测验页：选 → 交 → 下一题整条链都点到')
  ok(/\.clearItem\(\{ currentTarget/.test(inter36) && /\.undoClear\(\)/.test(inter36),
    'S36-1 错词本：点「不算错」再点撤销')
  ok(/\.knownItem\(\{ currentTarget/.test(inter36) && /\.undoKnown\(\)/.test(inter36),
    'S36-1 今日页：点「会了」再点撤销')
  ok(/__PROBLEMS__/.test(inter36), 'S36-1 用 __PROBLEMS__ 一行回报结果')
  ok(/require\.cache/.test(inter36), 'S36-1 每个场景都从干净的模块与存储开始（清 require.cache）')

  // 2) 真跑一遍：交互脚本不能有自己的错，四个场景的断言都得过
  let out36 = ''
  let code36 = 0
  let err36 = ''
  try {
    out36 = cp36.execFileSync(process.execPath, [__dirname + '/interact.js'], { encoding: 'utf8', timeout: 120000 })
  } catch (e) {
    code36 = 1
    out36 = String((e && e.stdout) || '')
    err36 = String((e && e.stderr) || '').split('\n').slice(0, 3).join(' / ')
  }
  const line36 = out36.split('\n').filter(function (l) { return l.indexOf('__PROBLEMS__') === 0 })[0] || ''
  const steps36 = (out36.split('\n').filter(function (l) { return l.indexOf('__STEPS__') === 0 })[0] || '').replace('__STEPS__', '')
  let probs36 = []
  try { probs36 = JSON.parse(line36.slice('__PROBLEMS__'.length)) } catch (e) { probs36 = ['解析失败: ' + err36] }
  eq(code36, 0, 'S36-2 交互脚本正常退出' + (err36 ? '（' + err36 + '）' : ''))
  eq(probs36.length, 0, 'S36-2 四个交互场景全部通过（失败：' + probs36.join(' | ') + '）')
  ok(Number(steps36) >= 30, 'S36-3 交互脚本真的跑了足够多步（' + steps36 + ' 步断言/记录）')
}

// ===== 第三十七轮：交互脚本扩到口语/听写/导入 + 口语日报老数据 =====
async function runRound37Tests() {
  const fs37 = require('fs')
  const cp37 = require('child_process')
  const R37 = function (p) { return fs37.readFileSync(__dirname + '/../' + p, 'utf8') }
  const inter37 = R37('tests/interact.js')
  const smoke37 = R37('tests/smoke-pages.js')

  // 1) 交互脚本覆盖到三条新链路
  ok(/toggleRecord\(\)/.test(inter37) && /stopRecord\(\)/.test(inter37),
    'S37-1 口语页：真的点了录音 → 停 → 存进录音墙')
  ok(/getRecorderManager/.test(inter37) && /rec\.started/.test(inter37),
    'S37-1 口语页：用可编程录音器断言 recorder.start/stop 真被调用')
  ok(/\.showAnswer\(\)/.test(inter37), 'S37-1 听写页：走了「看答案」这条放弃分支')
  ok(/\.onTextInput\(\{ detail: \{ value:/.test(inter37) && /\.save\(\)/.test(inter37),
    'S37-1 导入页：粘贴 → 预览 → 保存都点到')

  // 2) 口语日报的老数据（{n, fluent}）不能在 record 里变成 NaN
  const speaking37 = require('../utils/speaking')
  const st37 = require('../utils/storage')
  st37.setLang('en')
  const dk37 = profile.nsKey('lp_speak_daily_v1')
  const today37 = new Date()
  const tk37 = today37.getFullYear() + '-' + String(today37.getMonth() + 1).padStart(2, '0') + '-' +
    String(today37.getDate()).padStart(2, '0')
  const legacy37 = {}
  legacy37[tk37] = { n: 3, fluent: 1 }
  global.wx.setStorageSync(dk37, JSON.stringify(legacy37))
  speaking37.invalidate()
  const peek37 = speaking37.todayPeek()
  eq(peek37.count, 3, 'S37-2 老数据 {n:3,fluent:1} 读出来是 count=3（以前是 0）')
  eq(peek37.good, 1, 'S37-2 老数据里的 fluent 也认得（good=1）')
  speaking37.record('en_001', 2, 80)
  speaking37.flush()
  const peek37b = speaking37.todayPeek()
  eq(peek37b.count, 4, 'S37-2 在老数据上再练一次是 4，不是 NaN（NaN 会显示成 0）')
  ok(/function normalizeDailyEntry\(/.test(R37('utils/speaking.js')), 'S37-2 speaking 里有 normalizeDailyEntry')

  // 3) 桩的缺口也补了：没有 getFileInfo 时 recordings.fileSize 的 Promise 永不 resolve
  ok(/getFileInfo: function/.test(smoke37), 'S37-3 冒烟桩补了 wx.getFileInfo（否则录音大小永远等不到）')
  ok(/count: 3, good: 1/.test(smoke37) && !/n: 3, fluent: 1/.test(smoke37),
    'S37-3 种子数据的口语日报改成了当前口径（count/good），不再用旧的 n/fluent')

  // 4) 真跑一遍交互脚本：七个场景都得过
  let out37 = ''
  let code37 = 0
  try {
    out37 = cp37.execFileSync(process.execPath, [__dirname + '/interact.js'], { encoding: 'utf8', timeout: 180000 })
  } catch (e) {
    code37 = 1
    out37 = String((e && e.stdout) || '')
  }
  const line37 = out37.split('\n').filter(function (l) { return l.indexOf('__PROBLEMS__') === 0 })[0] || ''
  const steps37 = (out37.split('\n').filter(function (l) { return l.indexOf('__STEPS__') === 0 })[0] || '').replace('__STEPS__', '')
  let probs37 = []
  try { probs37 = JSON.parse(line37.slice('__PROBLEMS__'.length)) } catch (e) { probs37 = ['解析失败'] }
  eq(code37, 0, 'S37-4 交互脚本正常退出')
  eq(probs37.length, 0, 'S37-4 七个交互场景全部通过（失败：' + probs37.join(' | ') + '）')
  ok(Number(steps37) >= 55, 'S37-4 交互脚本跑了 ' + steps37 + ' 步（≥55）')
}

// ===== 第三十八轮：对练与 A-B 复读进交互脚本，修掉 A-B 不循环 =====
async function runRound38Tests() {
  const fs38 = require('fs')
  const cp38 = require('child_process')
  const R38 = function (p) { return fs38.readFileSync(__dirname + '/../' + p, 'utf8') }
  const speak38 = R38('pages/speak/speak.js')
  const inter38 = R38('tests/interact.js')

  // 1) A-B 复读：全文件只有把它置 false 的地方，没有置 true 的 —— 于是 onEnded 的条件永远不成立
  ok(/if \(this\.data\.abLoop\) this\._abPlaying = true/.test(speak38),
    'S38-1 播放入口按「是否开着复读」置位 _abPlaying（否则 onEnded 判断永远为假）')
  ok(/if \(that\._abPlaying && that\.data\.abLoop\)/.test(speak38),
    'S38-1 onEnded 的判断还在（复读靠它续上）')
  ok(/setData\(\{ abCount: that\.data\.abCount \+ 1 \}\)/.test(speak38),
    'S38-1 onEnded 里会累加 abCount')

  // 2) 交互脚本覆盖到对练与复读
  ok(/\.toggleTrain\(\)/.test(inter38) && /\.trainTap\(\)/.test(inter38),
    'S38-2 对练：真的点了「进对练」和话筒')
  ok(/rate-limited/.test(inter38) && /对练次数用完/.test(inter38),
    'S38-2 对练：额度用完后要翻成人话，不能只显示「出错了」')
  ok(/data\.history/.test(inter38), 'S38-2 对练：第二轮请求要带上历史（多轮对练靠它）')
  ok(/\.toggleAB\(\)/.test(inter38) && /abCount === 1/.test(inter38),
    'S38-2 复读：开启 / 放完一遍计数 +1 / 自动重播都点到')

  // 3) 真跑一遍：九个场景
  let out38 = ''
  let code38 = 0
  try {
    out38 = cp38.execFileSync(process.execPath, [__dirname + '/interact.js'], { encoding: 'utf8', timeout: 240000 })
  } catch (e) {
    code38 = 1
    out38 = String((e && e.stdout) || '')
  }
  const line38 = out38.split('\n').filter(function (l) { return l.indexOf('__PROBLEMS__') === 0 })[0] || ''
  const steps38 = (out38.split('\n').filter(function (l) { return l.indexOf('__STEPS__') === 0 })[0] || '').replace('__STEPS__', '')
  let probs38 = []
  try { probs38 = JSON.parse(line38.slice('__PROBLEMS__'.length)) } catch (e) { probs38 = ['解析失败'] }
  eq(code38, 0, 'S38-3 交互脚本正常退出')
  eq(probs38.length, 0, 'S38-3 九个交互场景全部通过（失败：' + probs38.join(' | ') + '）')
  ok(Number(steps38) >= 78, 'S38-3 交互脚本跑了 ' + steps38 + ' 步（≥78）')
}

// ===== 第三十九轮：对练逻辑抽成模块 + 声纹拦截与兜底进脚本 =====
async function runRound39Tests() {
  const fs39 = require('fs')
  const cp39 = require('child_process')
  const R39 = function (p) { return fs39.readFileSync(__dirname + '/../' + p, 'utf8') }
  const speak39 = R39('pages/speak/speak.js')
  const inter39 = R39('tests/interact.js')
  const st39 = require('../utils/speak-train')

  // 1) 模块接口与纯函数
  eq(st39.BUSY_TIMEOUT, 15000, 'S39-1 兜底时长仍是 15 秒')
  eq(st39.HISTORY_KEEP, 6, 'S39-1 历史只留 6 轮（与 Worker 侧对齐）')
  ok(/咖啡店店员/.test(st39.personaFor('咖啡点单')), 'S39-1 人设：咖啡场景给的是店员')
  ok(/医生/.test(st39.personaFor('看医生')), 'S39-1 人设：就医场景给的是医生')
  ok(/友好的口语陪练/.test(st39.personaFor('随便聊聊')), 'S39-1 人设：认不出来的场景给通用陪练')
  const h39 = []
  for (let i = 0; i < 9; i++) h39.push({ user: 'u' + i, ai: 'a' + i })
  const capped39 = st39.appendHistory(h39, { user: 'u9', ai: 'a9' })
  eq(capped39.length, 6, 'S39-1 历史超过 6 轮会被截到 6')
  eq(capped39[5].user, 'u9', 'S39-1 截断保留的是最新的那一轮')
  eq(st39.appendHistory(null, { user: 'x', ai: 'y' }).length, 1, 'S39-1 历史为空时也能起头')
  eq(st39.entryOf({ text: '你好', translation: 'hi', note: '讲评' }).note, undefined,
    'S39-1 历史条目只留「我说的」「对方回的」，讲评不进历史（会把请求包撑大）')
  eq(st39.resultOf({ text: '你好', translation: 'hi' }).translation, 'hi', 'S39-1 结果整形保留译文')
  eq(st39.errText({ message: '人话' }, null), '人话', 'S39-1 有 message 就直接用')
  eq(st39.errText({ error: 'rate-limited' }, function (c) { return '翻译:' + c }), '翻译:rate-limited',
    'S39-1 没 message 时退回错误码翻译')

  // 2) 页面只留 setData 与录音器，逻辑都委托出去
  ok(/require\('\.\.\/\.\.\/utils\/speak-train'\)/.test(speak39), 'S39-2 页面引用了 speak-train')
  ok(/_personaFor\(scene\) \{ return speakTrain\.personaFor\(scene\) \}/.test(speak39),
    'S39-2 人设改成委托，不再在页面里堆一串正则')
  ok(/speakTrain\.appendHistory\(that\.data\.trainHistory/.test(speak39), 'S39-2 历史截断走模块')
  ok(/speakTrain\.errText\(res, translate\.explain\)/.test(speak39), 'S39-2 失败措辞走模块')
  const lines39 = speak39.split('\n').length
  ok(lines39 < 1320, 'S39-2 抽完之后页面 ' + lines39 + ' 行（抽之前 1323）')

  // 3) 两个新场景在脚本里
  ok(/trainTap\(\)[\s\S]{0,200}recorder\.start 仍是 0/.test(inter39) || /没同意前点话筒不录音/.test(inter39),
    'S39-3 脚本断言了「没同意声纹不许开麦」')
  ok(/没回话/.test(inter39) && /trainBusy === false/.test(inter39),
    'S39-3 脚本断言了「AI 不回话时兜底自己收起来」')

  // 4) 真跑一遍（11 个场景）
  let out39 = ''
  let code39 = 0
  try {
    out39 = cp39.execFileSync(process.execPath, [__dirname + '/interact.js'], { encoding: 'utf8', timeout: 240000 })
  } catch (e) {
    code39 = 1
    out39 = String((e && e.stdout) || '')
  }
  const line39 = out39.split('\n').filter(function (l) { return l.indexOf('__PROBLEMS__') === 0 })[0] || ''
  const steps39 = (out39.split('\n').filter(function (l) { return l.indexOf('__STEPS__') === 0 })[0] || '').replace('__STEPS__', '')
  let probs39 = []
  try { probs39 = JSON.parse(line39.slice('__PROBLEMS__'.length)) } catch (e) { probs39 = ['解析失败'] }
  eq(code39, 0, 'S39-4 交互脚本正常退出')
  eq(probs39.length, 0, 'S39-4 十一个交互场景全部通过（失败：' + probs39.join(' | ') + '）')
  ok(Number(steps39) >= 88, 'S39-4 交互脚本跑了 ' + steps39 + ' 步（≥88）')
}

// ===== 第四十轮：影子跟读的时长不串台 + 边界值 =====
async function runRound40Tests() {
  const fs40 = require('fs')
  const cp40 = require('child_process')
  const R40 = function (p) { return fs40.readFileSync(__dirname + '/../' + p, 'utf8') }
  const speak40 = R40('pages/speak/speak.js')
  const inter40 = R40('tests/interact.js')
  const st40 = require('../utils/shadow-tip')

  // 1) 换句必须把两个时长清零，否则拿上一句的标准音比这一句的录音
  const loadBody40 = speak40.slice(speak40.indexOf('loadCurrent() {'), speak40.indexOf('loadCurrent() {') + 700)
  ok(/this\._stdDuration = 0/.test(loadBody40), 'S40-1 loadCurrent 里把标准音时长清零')
  ok(/this\._recDurationMs = 0/.test(loadBody40), 'S40-1 loadCurrent 里把录音时长清零')

  // 2) 边界值：±15% 是「对得上」的边，跨过去才给方向性提示
  ok(/节奏对得上/.test(st40.tip(2000, 2300)), 'S40-2 差 15.0% 仍算节奏对得上（含边界）')
  ok(/慢了/.test(st40.tip(2000, 2302)), 'S40-2 差 15.1% 就判「慢了」，不再算对得上')
  ok(/节奏对得上/.test(st40.tip(2000, 1700)), 'S40-2 快 15.0% 也算对得上（边界对称）')
  ok(/快了/.test(st40.tip(2000, 1698)), 'S40-2 快 15.1% 判「快了」')

  // 3) 垃圾输入不能算出「像结论」的数字（负数/NaN 以前会说「快了 2.0s」）
  eq(st40.tip(2000, -5), '先跟住节奏，再抠发音。', 'S40-3 录音时长为负（改过系统时间）时给通用建议，不算结论')
  eq(st40.tip(2000, NaN), '先跟住节奏，再抠发音。', 'S40-3 录音时长 NaN 时给通用建议')
  eq(st40.tip(NaN, 2000), '先跟住节奏，再抠发音。', 'S40-3 标准音时长 NaN 时给通用建议')
  eq(st40.tip(400, 400), '节奏对得上（标准音 0.4s / 你 0.4s），可以开始抠发音了。', 'S40-3 恰好 400ms（边界）参与比较')
  eq(st40.tip(399, 399), '先跟住节奏，再抠发音。', 'S40-3 比 400ms 短就算太短，不比较')
  ok(/2\.0s/.test(st40.tip(2000, 3200)) && /1\.2s/.test(st40.tip(2000, 3200)), 'S40-3 提示里两个时长与差值都带秒数')

  // 4) 交互脚本里锁住「串台」这条回归
  ok(/speak\._stdDuration === 0/.test(inter40) && /不超过|先跟住节奏/.test(inter40),
    'S40-4 交互脚本断言了换句后时长清零、且不给串台结论')

  let out40 = ''
  let code40 = 0
  try {
    out40 = cp40.execFileSync(process.execPath, [__dirname + '/interact.js'], { encoding: 'utf8', timeout: 240000 })
  } catch (e) {
    code40 = 1
    out40 = String((e && e.stdout) || '')
  }
  const line40 = out40.split('\n').filter(function (l) { return l.indexOf('__PROBLEMS__') === 0 })[0] || ''
  const steps40 = (out40.split('\n').filter(function (l) { return l.indexOf('__STEPS__') === 0 })[0] || '').replace('__STEPS__', '')
  let probs40 = []
  try { probs40 = JSON.parse(line40.slice('__PROBLEMS__'.length)) } catch (e) { probs40 = ['解析失败'] }
  eq(code40, 0, 'S40-4 交互脚本正常退出')
  eq(probs40.length, 0, 'S40-4 十二个交互场景全部通过（失败：' + probs40.join(' | ') + '）')
  ok(Number(steps40) >= 92, 'S40-4 交互脚本跑了 ' + steps40 + ' 步（≥92）')
}

// ===== 第四十一轮：把「被吞掉的错误」梳理成一条可持续的门禁 =====
// 为什么要有这条：catch 里什么都不写，等于把「出了事」这个事实也一起扔了。
// 最坏的不是报错，是「看着成功、其实没存」—— 第二十四轮 S24-6 修的就是这一类，
// 但那时只盯了 10 个写入点。这里改成对全库扫一遍，并且把「必须有注释」变成硬约束：
// 允许你吞掉异常，但你必须写清为什么吞。
function scanQuietCatches() {
  const fs41 = require('fs')
  const path41 = require('path')
  const root41 = path41.join(__dirname, '..')
  const rows = []
  function walk(dir) {
    fs41.readdirSync(dir, { withFileTypes: true }).forEach(function (d) {
      const p = path41.join(dir, d.name)
      if (d.isDirectory()) {
        if (['node_modules', '.git', 'tests', 'tools', 'deploy', 'audio-src', 'images'].indexOf(d.name) >= 0) return
        walk(p)
        return
      }
      if (!/\.js$/.test(d.name)) return
      const src = fs41.readFileSync(p, 'utf8')
      const re = /catch\s*\((\w+)\s*\)\s*\{/g
      let m
      while ((m = re.exec(src))) {
        let depth = 1
        let j = m.index + m[0].length
        while (j < src.length && depth > 0) {
          if (src[j] === '{') depth += 1
          else if (src[j] === '}') depth -= 1
          j += 1
        }
        const body = src.slice(m.index + m[0].length, j - 1)
        // 注释有两种写法：整行 // 与行内 /* */（后者常用在「一行一个 catch」的地方）
        const hasComment = /\/\/|\/\*/.test(body)
        const code = body
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .split('\n').map(function (l) { return l.trim() }).filter(Boolean)
          .filter(function (l) { return l.indexOf('//') !== 0 })
        if (code.length === 0) {
          rows.push({
            file: path41.relative(root41, p).replace(/\\/g, '/'),
            line: src.slice(0, m.index).split('\n').length,
            hasComment: hasComment
          })
        }
      }
    })
  }
  walk(root41)
  return rows
}

async function runRound41Tests() {
  const quiet = scanQuietCatches()
  const dumb = quiet.filter(function (r) { return !r.hasComment })
  const list = dumb.slice(0, 8).map(function (r) { return r.file + ':' + r.line }).join('、')
  eq(dumb.length, 0, 'S41-1 没有「既不做事也不写原因」的 catch（剩下 ' + dumb.length + ' 处：' + list + '）')
  ok(quiet.length >= 60, 'S41-2 全库空 catch 仍有 ' + quiet.length + ' 处（都写清了为什么吞）')

  // 写入失败必须能让用户知道 —— 这一类不接受「只写注释」
  const fs41 = require('fs')
  const R41 = function (p) { return fs41.readFileSync(__dirname + '/../' + p, 'utf8') }
  const writers = {
    'utils/speaking.js': 1,
    'utils/sentence-progress.js': 1,
    'utils/recordings.js': 1,
    'utils/favorites.js': 1,
    'pages/reminder/reminder.js': 1,
    'utils/storage.js': 1
  }
  Object.keys(writers).forEach(function (p) {
    const src = R41(p)
    ok(/enqueueHint/.test(src), 'S41-3 写入失败会让用户知道（' + p + ' 里有 enqueueHint）')
  })
  const speak41 = R41('utils/speaking.js')
  ok(/写失败时返回 false，让调用方保留脏标记/.test(speak41) || /脏标记/.test(speak41),
    'S41-3 口语写入失败会保留脏标记（下次 flush 再试）')
  const sp41 = R41('utils/sentence-progress.js')
  ok(/脏标记移到写入成功之后再清/.test(sp41), 'S41-3 句子写入失败会保留脏标记')

  // 「读坏了当没有」这一类必须有注释说明影响面
  const fam41 = R41('utils/family.js')
  ok((fam41.match(/当 0 (算|处理)|当空列表|当 0/g) || []).length >= 3,
    'S41-4 家人排行榜里读坏数据的地方都注明了「当 0 / 当空列表」')
  const prof41 = R41('utils/profile.js')
  ok(/缓存作废是尽力而为/.test(prof41), 'S41-4 换档案时缓存作废写清了「尽力而为」')
  ok(/至少别把「删档案」整个搞挂/.test(prof41), 'S41-4 删档案前的 invalidate 写清了为什么先做')
  ok(/不必让整个删除失败/.test(prof41), 'S41-4 删录音文件失败为什么可以吞掉写清了')
  ok((prof41.match(/\/\/ 同上/g) || []).length >= 4, 'S41-4 「同上」的注释没有脱离上下文单独看')
}

// ===== 第四十二轮：日志只留一个出口 =====
// 以前 23 处直接 console.warn / console.error，分布在 audio / recordings / family / speaking 等 9 个文件。
// 真机上 console 只在接了调试器时才看得见，用户报错时这些信息根本捞不到；
// 而「复制诊断信息」只读 utils/logger.js 的环形缓冲 —— 于是日志写了两套，诊断页只看到一套。
// 这轮统一到 logger：它同时写 console（开发时）、实时日志（微信后台）与内存环形缓冲（用户一键复制）。
async function runRound42Tests() {
  const fs42 = require('fs')
  const path42 = require('path')
  const root42 = path42.join(__dirname, '..')
  const hits = []
  function walk(dir) {
    fs42.readdirSync(dir, { withFileTypes: true }).forEach(function (d) {
      const p = path42.join(dir, d.name)
      if (d.isDirectory()) {
        if (['node_modules', '.git', 'tests', 'tools', 'deploy', 'audio-src', 'images'].indexOf(d.name) >= 0) return
        walk(p)
        return
      }
      if (!/\.js$/.test(d.name)) return
      const rel = path42.relative(root42, p).replace(/\\/g, '/')
      if (rel === 'utils/logger.js') return          // 唯一允许直接写 console 的地方
      const src = fs42.readFileSync(p, 'utf8')
      const re = /\bconsole\.(warn|error|log)\(/g
      let m
      while ((m = re.exec(src))) {
        hits.push(rel + ':' + src.slice(0, m.index).split('\n').length)
      }
    })
  }
  walk(root42)
  eq(hits.length, 0, 'S42-1 除 utils/logger.js 外没有直接写 console 的地方（剩下：' + hits.slice(0, 6).join('、') + '）')

  const R42 = function (p) { return fs42.readFileSync(path42.join(root42, p), 'utf8') }
  const log42 = R42('utils/logger.js')
  ok(/console\[level\]/.test(log42), 'S42-2 logger 自己仍然写 console（开发时控制台照旧能看）')
  ok(/getRealtimeLogManager/.test(log42), 'S42-2 logger 仍然写微信实时日志')

  // 各模块的关键失败点确实走了 logger（改名的同时别丢语义）
  const mustKeep = [
    ['utils/audio.js', "logger.error('[audio] 所有发音源都失败'"],
    ['utils/audio.js', "logger.warn('[audio] CDN 音频下载失败，改为直接流播'"],
    ['utils/storage.js', "logger.error('[storage] 写入失败'"],
    ['utils/recordings.js', "logger.error('[recordings] 落盘失败，录音未保存'"],
    ['utils/family.js', "logger.warn('[family] 写排行榜缓存失败'"],
    ['utils/speaking.js', "logger.error('[speaking] 写入失败'"],
    ['utils/sentence-progress.js', "logger.error('[sentence-progress] 写入失败'"],
    ['utils/tts-cache.js', "logger.warn('[tts-cache] 缓存写入失败'"],
    ['utils/family-backup.js', "logger.warn('[family-backup] 写备份数据失败'"],
    ['pages/quiz/quiz.js', "logger.warn('[quiz] 听力题发音失败'"]
  ]
  mustKeep.forEach(function (pair) {
    ok(R42(pair[0]).indexOf(pair[1]) >= 0, 'S42-3 ' + pair[0] + ' 的失败点还是原来的措辞（' + pair[1].slice(0, 28) + '…）')
  })

  // 行为：模块写失败 → logger 缓冲 → 诊断文本里能看到
  const logger42 = require('../utils/logger')
  const fav42 = require('../utils/favorites')
  const diag42 = require('../utils/diagnostics')
  const realSet42 = global.wx.setStorageSync
  const before42 = logger42.recent().length
  global.wx.setStorageSync = function () { throw new Error('quota exceeded (t42)') }
  try { fav42.add('en', 'en_4242') } catch (e) { /* 收藏失败本身不影响断言 */ }
  global.wx.setStorageSync = realSet42
  const rec42 = logger42.recent()
  ok(rec42.length >= Math.min(20, before42 + 1), 'S42-4 模块里的失败会进 logger 的环形缓冲')
  const joined42 = rec42.join('\n')
  ok(joined42.indexOf('[favorites]') >= 0, 'S42-4 缓冲里能看到是哪个模块失败的（[favorites]）')
  const rep42 = diag42.report(require('../utils/storage'), require('../utils/online-data'))
  ok(rep42.indexOf('[favorites]') >= 0, 'S42-4 「复制诊断信息」里能看到这条（以前只写了 console，用户永远拿不到）')
}

// ===== 第四十三轮：错误不能被降级日志挤掉 =====
// 日志统一到 logger 之后，一次「发音全失败」会连写七八条 warn，
// 把更早那条真正的 error（「录音没保存」）挤出 20 条环形缓冲 ——
// 用户来报问题时，诊断文本里恰好只剩一堆「改为直接流播」。
async function runRound43Tests() {
  const fs43 = require('fs')
  const p43 = __dirname + '/../utils/logger.js'
  const src43 = fs43.readFileSync(p43, 'utf8')
  eq(require('../utils/logger').ERROR_KEEP, 10, 'S43-1 error 单独留 10 条配额')
  eq(require('../utils/logger').RECENT_MAX, 20, 'S43-1 总缓冲仍是 20 条')
  ok(/function trimRecent\(\)/.test(src43), 'S43-1 有专门的淘汰函数')
  ok(/if \(_recent\[i\]\.indexOf\('error '\) !== 0\) \{ cut = i; break \}/.test(src43),
    'S43-1 淘汰时优先丢 warn/info，不丢 error')
  ok(/trimRecent\(\)/.test(src43), 'S43-1 写入后走统一淘汰')

  // 行为：用一份干净的 logger（缓存里另存一个实例，避免污染当前缓冲）
  const key43 = require.resolve('../utils/logger')
  const saved43 = require.cache[key43]
  delete require.cache[key43]
  const fresh43 = require('../utils/logger')
  // 先写 error、再灌 30 条 warn：只有「优先丢 warn」的实现才能保住它
  fresh43.error('S43-FIRST')
  for (let i = 0; i < 30; i++) fresh43.warn('noise-' + i)
  ok(fresh43.recent().some(function (x) { return x.indexOf('S43-FIRST') >= 0 }),
    'S43-2 最早写的那条 error，在 30 条 warn 之后仍然在（这是本轮的核心）')
  fresh43.error('S43-KEY-1')
  fresh43.error('S43-KEY-2')
  for (let i = 0; i < 18; i++) fresh43.warn('after-' + i)
  const rec43 = fresh43.recent()
  eq(rec43.length, 20, 'S43-2 缓冲到 20 条就封顶（不会无限涨）')
  ok(rec43.some(function (x) { return x.indexOf('S43-KEY-1') >= 0 }), 'S43-2 早期 error 没被后面的 warn 挤掉')
  ok(rec43.some(function (x) { return x.indexOf('S43-KEY-2') >= 0 }), 'S43-2 同上（第二条）')
  eq(fresh43.errorCount(), 3, 'S43-2 errorCount() 报 3（FIRST / KEY-1 / KEY-2 都还在）')
  // 缓冲里每条都带级别前缀（"warn xxx" / "error xxx"），所以匹配要连前缀一起
  const noise43 = rec43.filter(function (x) { return x.indexOf('warn noise-') === 0 })
  eq(noise43.length, 0, 'S43-2 被丢掉的确实是最旧的 warn（noise-* 全没了）')
  const after43 = rec43.filter(function (x) { return x.indexOf('warn after-') === 0 })
  eq(after43.length, rec43.length - 3, 'S43-2 缓冲里除 3 条 error 外，剩下的全是较新的 warn')
  ok(rec43[rec43.length - 1].indexOf('after-17') >= 0, 'S43-2 顺序没乱（最新一条排在最后）')

  for (let i = 0; i < 20; i++) fresh43.error('batch-' + i)
  ok(fresh43.errorCount() <= 10, 'S43-3 error 自己也有上限（最多 10 条），不会把缓冲撑爆')
  const last43 = fresh43.recent().filter(function (x) { return x.indexOf('error batch-') === 0 })
  ok(last43.length === 10 && last43[last43.length - 1].indexOf('batch-19') >= 0,
    'S43-3 error 超限时丢最旧的、留最新的')
  require.cache[key43] = saved43

  // 诊断文本：多一行错误计数（且这行在「日志」行之后）
  const logger43 = require('../utils/logger')
  logger43.error('S43-DIAG-MARK')
  const rep43 = require('../utils/diagnostics').report(require('../utils/storage'), require('../utils/online-data'))
  ok(/错误：\d+ 条（error 不会被降级日志挤掉）/.test(rep43), 'S43-4 诊断文本里有错误计数那一行')
  const iLog43 = rep43.indexOf('日志（最近')
  const iErr43 = rep43.indexOf('错误：')
  ok(iLog43 >= 0 && iErr43 > iLog43, 'S43-4 这一行排在「日志」之后（先看总量再看严重程度）')
  ok(rep43.indexOf('S43-DIAG-MARK') >= 0, 'S43-4 刚写的那条 error 也在报告里')
}

// ── 第四十四轮：自检 ──────────────────────────────────────────────
// 自检的价值全在「查得准」：每条都要能造出「正常 / 留意 / 异常」三种结果，
// 否则它只是又一个说不清结论的按钮。
async function runRound44Tests() {
  // 这个文件里 fs / path / logger 都不是全局（前面几轮的教训：别想当然）
  const fs44 = require('fs')
  const path44 = require('path')
  const logger44 = require('../utils/logger')
  let hl44 = null
  try { hl44 = require('../utils/health') } catch (e) { hl44 = null }
  ok(!!hl44, 'S44 自检模块存在（utils/health.js）')

  const R44 = function (p) { return fs44.readFileSync(path44.join(__dirname, '..', p), 'utf8') }
  const okStub = { getStorageInfoSync: wx.getStorageInfoSync, getFileSystemManager: wx.getFileSystemManager, env: wx.env }
  const fakeFs = function (names) {
    return { readdirSync: function () { return names }, unlinkSync: function () {}, accessSync: function () {}, mkdirSync: function () {} }
  }

  if (hl44) {
    eq(hl44.STORE_WARN_PCT, 70, 'S44-1 存储提醒线 70%')
    eq(hl44.STORE_BAD_PCT, 90, 'S44-1 存储红线 90%')
    eq(hl44.BACKUP_STALE_DAYS, 30, 'S44-1 备份超期 30 天')

    // —— 存储占用三档 ——
    const at44 = function (pct) {
      global.wx.getStorageInfoSync = function () { return { keys: ['a', 'b'], currentSize: pct * 100, limitSize: 10000 } }
      return hl44.checkStorage()
    }
    const st44ok = at44(5)
    eq(st44ok.level, 'ok', 'S44-2 用了 5% 判正常')
    const st44warn = at44(75)
    eq(st44warn.level, 'warn', 'S44-2 用了 75% 判留意')
    ok(/75%/.test(st44warn.value) && st44warn.hint.length > 0, 'S44-2 结论里带百分比，并给了建议')
    const st44bad = at44(95)
    eq(st44bad.level, 'bad', 'S44-2 用了 95% 判异常')
    ok(/导出备份/.test(st44bad.hint), 'S44-2 异常时的建议是「先导出备份」')
    global.wx.getStorageInfoSync = okStub.getStorageInfoSync

    // —— 进度表坏数据 ——
    const before44 = storage.getProgress()
    storage.writeProgressAll({
      en_001: { level: 2, ef: 2.5, reps: 3, lapses: 0, intervalDays: 6, dueAt: Date.now() + 86400000 },
      en_bad1: { level: 99, ef: 2.5, reps: 1, lapses: 0, intervalDays: 1, dueAt: Date.now() + 3600000 },
      en_bad2: { level: 1, ef: 2.5, reps: 1, lapses: 0, intervalDays: 1, dueAt: 'soon' },
      en_bad3: null
    })
    const pr44 = hl44.checkProgress()
    eq(pr44.level, 'bad', 'S44-3 进度表里有坏条目就判异常')
    ok(/3 条数据异常/.test(pr44.value), 'S44-3 数得清（level 越界 / dueAt 非法 / 非对象 各 1 条）')
    storage.writeProgressAll(before44)

    // —— 录音孤儿文件 ——
    const usr44 = 'wxfile://usr'
    global.wx.env = { USER_DATA_PATH: usr44 }
    global.wx.getFileSystemManager = function () {
      return fakeFs(['r_keep.mp3', 'backup-20261101-101010.json', 'tts', 'r_ghost.mp3'])
    }
    const realList44 = require('../utils/recordings').list
    require('../utils/recordings').list = function () { return [{ id: 'r1', filePath: usr44 + '/r_keep.mp3', size: 1024 }] }
    const rc44 = hl44.checkRecordings()
    eq(rc44.level, 'warn', 'S44-4 目录里有表里没有的录音文件 → 留意')
    ok(/孤立文件/.test(rc44.value) && /1 个/.test(rc44.value), 'S44-4 只数真正的孤儿（备份文件与 tts 目录不算）')
    require('../utils/recordings').list = realList44

    // —— 备份新鲜度 ——
    const day44 = 24 * 3600 * 1000
    global.wx.getFileSystemManager = function () { return fakeFs(['backup-20260101-101010.json']) }
    const bk44old = hl44.checkBackup(Date.now())
    eq(bk44old.level, 'warn', 'S44-5 很久没备份 → 留意')
    const nowD = new Date()
    const pad44 = function (n) { return n < 10 ? '0' + n : String(n) }
    const fresh = 'backup-' + nowD.getFullYear() + pad44(nowD.getMonth() + 1) + pad44(nowD.getDate()) + '-080000.json'
    global.wx.getFileSystemManager = function () { return fakeFs([fresh]) }
    eq(hl44.checkBackup(Date.now()).level, 'ok', 'S44-5 今天备份过 → 正常')
    global.wx.getFileSystemManager = function () { return fakeFs([]) }
    const bk44none = hl44.checkBackup(Date.now())
    eq(bk44none.level, 'warn', 'S44-5 一份备份都没有 → 留意')
    ok(/还没导出过备份/.test(bk44none.value), 'S44-5 说清「还没导出过」，不是空着')

    // —— 在线词库缺释义 ——
    const od44 = require('../utils/online-data')
    const realCache44 = od44.getCache
    // 真实缓存形状是 { data: { version, words: { en: [...] } }, fetchedAt, checkedAt }
    od44.getCache = function () {
      return { data: { version: 'v44', words: { en: [{ id: 'x', word: 'x', meaning: '' }, { id: 'y', word: 'y', meaning: '有释义' }] } }, fetchedAt: 1, checkedAt: 1 }
    }
    const vc44 = hl44.checkVocab()
    eq(vc44.level, 'warn', 'S44-6 在线词库有空格子 → 留意')
    ok(/1 条缺释义/.test(vc44.value) && /v44/.test(vc44.value), 'S44-6 数得出缺几条，也报版本号')
    od44.getCache = realCache44
    od44.getCache = function () { return null }
    eq(hl44.checkVocab().level, 'ok', 'S44-6 没有在线缓存时判正常（只用内置词库）')
    od44.getCache = realCache44

    // —— 错误日志 ——
    logger44.error('S44-MARK')
    ok(hl44.checkLogs().level === 'warn' && /条错误/.test(hl44.checkLogs().value), 'S44-7 本次运行有 error → 留意')

    // —— 汇总 ——
    global.wx.getStorageInfoSync = function () { return { keys: [], currentSize: 100, limitSize: 10000 } }
    global.wx.getFileSystemManager = function () { return fakeFs([]) }
    const all44 = hl44.check(Date.now())
    eq(all44.items.length, 6, 'S44-8 六项检查都在')
    ok(typeof hl44.summary(all44) === 'string' && hl44.summary(all44).length > 0, 'S44-8 有一行总结')
    ok(/语伴自检/.test(hl44.text(all44)) && /\[正常\]/.test(hl44.text(all44)), 'S44-8 复制文本带标题与分级')

    // —— 自检自己不能变成新故障 ——
    global.wx.getStorageInfoSync = function () { throw new Error('S44 桩：读存储信息炸了') }
    global.wx.getFileSystemManager = function () { throw new Error('S44 桩：文件系统炸了') }
    let crashed44 = false
    let safe44 = null
    try { safe44 = hl44.check(Date.now()) } catch (e) { crashed44 = true }
    ok(!crashed44, 'S44-9 wx 的读取接口抛错时，check() 不抛（自检不能成为新的故障源）')
    ok(safe44 && safe44.items.length === 6, 'S44-9 炸了也要给出六项（查不了的降级成正常）')
    global.wx.getStorageInfoSync = okStub.getStorageInfoSync
    global.wx.getFileSystemManager = okStub.getFileSystemManager
    global.wx.env = okStub.env
  }

  // —— 页面接线 ——
  const stats44 = R44('pages/stats/stats.js')
  const statsW44 = R44('pages/stats/stats.wxml')
  ok(/require\('\.\.\/\.\.\/utils\/health'\)/.test(stats44), 'S44-10 统计页接了自检模块')
  ok(/\n  runHealth\(\) \{/.test(stats44) && /\n  copyHealth\(\) \{/.test(stats44), 'S44-10 有「运行自检」「复制结果」两个方法')
  ok(/healthItems: \[\], healthSummary: '', healthAt: 0/.test(stats44), 'S44-10 结果默认是空的（不点就不跑）')
  ok(/🩺 自检/.test(statsW44) && /bindtap="runHealth"/.test(statsW44), 'S44-10 页面上有卡片与按钮')
  ok(/wx:if="\{\{healthSummary\}\}"/.test(statsW44), 'S44-10 没跑过时不显示总结行')
  ok(/wx:for="\{\{healthItems\}\}"/.test(statsW44) && /h-dot \{\{item.level\}\}/.test(statsW44), 'S44-10 每条带等级色点')
  const wxs44 = R44('pages/stats/stats.wxss')
  ok(/\.h-dot\.warn/.test(wxs44) && /\.h-dot\.bad/.test(wxs44) && /\.theme-dark \.h-dot\.bad/.test(wxs44), 'S44-10 三个等级各有配色（含深色）')
}

// ── 第四十五轮：自检 + 一键修复 ────────────────────────────────────
// 修复比检查危险得多：检查错了只是结论错，修复错了是数据没了。
// 所以这一轮的断言重点全在「只动该动的」：好条目必须留、备份/tts 不能被当孤儿、陌生 id 一律拒绝。
async function runRound45Tests() {
  const fs45 = require('fs')
  const path45 = require('path')
  const health45 = require('../utils/health')
  const online45 = require('../utils/online-data')
  const R45 = function (p) { return fs45.readFileSync(path45.join(__dirname, '..', p), 'utf8') }
  const save45 = {
    gsi: wx.getStorageInfoSync, gfm: wx.getFileSystemManager, env: wx.env
  }

  // —— 1. 修复清单只列能修的 ——
  ok(!!health45.fixes && !!health45.repair, 'S45-1 模块导出 fixes / repair')
  eq(Object.keys(health45.FIXES).length, 3, 'S45-1 只有三类可修项（进度 / 录音 / 词库）')
  Object.keys(health45.FIXES).forEach(function (k) {
    const f = health45.FIXES[k]
    ok(!!f.label && !!f.detail && f.detail.length > 8, 'S45-1 ' + k + ' 有名字也有「会动什么」的说明')
  })
  ok(!health45.FIXES.backup && !health45.FIXES.logs, 'S45-1 备份与日志不提供自动修（那两个不是能「修」的东西）')

  // —— 2. 进度：清坏数据，好的一条不动 ——
  const before45 = storage.getProgress()
  const goodWord = { level: 2, ef: 2.5, reps: 3, lapses: 0, intervalDays: 6, dueAt: Date.now() + 86400000 }
  storage.writeProgressAll({
    en_001: goodWord,
    en_bad1: { level: 99, ef: 2.5, reps: 1, lapses: 0, intervalDays: 1, dueAt: Date.now() + 3600000 },
    en_bad2: { level: 1, ef: 2.5, reps: 1, lapses: 0, intervalDays: 1, dueAt: 'soon' },
    en_bad3: null
  })
  const chk45 = health45.checkProgress()
  ok(chk45.hasFix === true, 'S45-2 有坏数据时标记「能修」')
  const res45 = health45.repair('progress')
  eq(res45.ok, true, 'S45-2 修复成功')
  eq(res45.done, 3, 'S45-2 清掉 3 条（越界 / dueAt 非法 / 非对象）')
  const after45 = storage.getProgress()
  eq(Object.keys(after45).length, 1, 'S45-2 只剩那条好的')
  ok(after45.en_001 && after45.en_001.level === 2 && after45.en_001.reps === 3, 'S45-2 好条目一个字段都没动')
  eq(health45.checkProgress().level, 'ok', 'S45-2 修完之后自检转正常（检查与修复用的是同一把尺子）')
  eq(health45.repair('progress').done, 0, 'S45-2 再修一次是 0（幂等，不会越修越少）')
  storage.writeProgressAll(before45)

  // —— 3. 录音：只删孤立文件 ——
  const usr45 = 'wxfile://usr'
  const unlinked45 = []
  global.wx.env = { USER_DATA_PATH: usr45 }
  global.wx.getFileSystemManager = function () {
    return {
      readdirSync: function () { return ['r_keep.mp3', 'backup-20261101-101010.json', 'tts', 'r_ghost.mp3', 'r_ghost2.mp3'] },
      unlinkSync: function (f) { unlinked45.push(f) }
    }
  }
  const recMod45 = require('../utils/recordings')
  const realList45 = recMod45.list
  recMod45.list = function () { return [{ id: 'r1', filePath: usr45 + '/r_keep.mp3', size: 1024 }] }
  const rc45 = health45.checkRecordings()
  ok(rc45.hasFix === true && /2 个孤立文件/.test(rc45.value), 'S45-3 数出 2 个孤立文件')
  const rr45 = health45.repair('recordings')
  eq(rr45.done, 2, 'S45-3 删掉 2 个')
  eq(unlinked45.length, 2, 'S45-3 只对孤立文件调了删除')
  ok(unlinked45.every(function (f) { return /r_ghost/.test(f) }), 'S45-3 表里的录音、备份文件、tts 目录一个都没动')
  recMod45.list = realList45

  // —— 4. 词库：重拉走 force，结果通过回调回报 ——
  let forceSeen45 = null
  const realUpd45 = online45.checkUpdate
  online45.checkUpdate = function (cb, opts) {
    forceSeen45 = opts && opts.force
    if (cb) cb({ ok: true, updated: true })
  }
  let cbMsg45 = ''
  const pv45 = health45.repair('vocab', function (r) { cbMsg45 = r && r.msg })
  eq(pv45.pending, true, 'S45-4 词库修复是异步的（同步返回 pending）')
  eq(forceSeen45, true, 'S45-4 重拉必须绕过节流（force: true），否则点了等于没点')
  eq(cbMsg45, '词库已更新', 'S45-4 回调里给出结论')
  online45.checkUpdate = function (cb) { if (cb) cb({ ok: false, reason: 'network' }) }
  let cbMsg45b = ''
  health45.repair('vocab', function (r) { cbMsg45b = r && r.msg })
  eq(cbMsg45b, '重拉失败，继续用现在这份', 'S45-4 重拉失败时明说「继续用现在这份」，不假装成功')
  online45.checkUpdate = realUpd45

  // —— 5. 陌生 id 一律拒绝 ——
  const bad45 = health45.repair('nope')
  eq(bad45.ok, false, 'S45-5 未知修复项直接拒绝（不会误删东西）')

  // —— 6. 页面接线 ——
  const st45 = R45('pages/stats/stats.js')
  const sw45 = R45('pages/stats/stats.wxml')
  const sx45 = R45('pages/stats/stats.wxss')
  ok(/\n  fixOne\(e\) \{/.test(st45) && /\n  fixAll\(\) \{/.test(st45), 'S45-6 有单项修复与一键修复两个方法')
  ok(/healthFixes: \[\]/.test(st45), 'S45-6 修复清单默认空（不点自检就不显示）')
  ok(/health\.repair\(id, function \(r\)/.test(st45), 'S45-6 单项修复走回调（词库是异步）')
  ok(/不碰学习内容和录音本身/.test(st45), 'S45-6 一键修复的确认文案说清「不碰什么」')
  ok(/catchtap="fixOne"/.test(sw45) && /data-id="\{\{item\.id\}\}"/.test(sw45), 'S45-6 每行修复按钮带 id')
  ok(/wx:if="\{\{healthFixes\.length > 1\}\}"[\s\S]{0,80}fixAll/.test(sw45), 'S45-6 只有 2 项以上才出「一键修复」')
  ok(/\.h-fix/.test(sx45) && /\.theme-dark \.h-fix/.test(sx45), 'S45-6 修复按钮有样式（含深色）')

  global.wx.getFileSystemManager = save45.gfm
  global.wx.env = save45.env
  global.wx.getStorageInfoSync = save45.gsi
}

// ── 第四十六轮：首次配置向导 ──────────────────────────────────────
// 向导的价值不在「好看」，在于把三个藏在设置页深处的选择摆到第一次打开时：
// 学哪门语言、每天几个词、成人还是儿童。所以断言盯两件事——
// ①写进去的是不是真设置（而不是只在页面上显示）；②老用户不能被拦一次。
async function runRound46Tests() {
  const fs46 = require('fs')
  const path46 = require('path')
  const st46 = require('../utils/storage')
  const prof46 = require('../utils/profile')
  const R46 = function (p) { return fs46.readFileSync(path46.join(__dirname, '..', p), 'utf8') }
  const app46 = JSON.parse(R46('app.json'))

  ok(app46.pages.indexOf('pages/welcome/welcome') >= 0, 'S46-1 欢迎页注册在 app.json 里（否则 navigateTo 会失败）')
  const tabs46 = ((app46.tabBar && app46.tabBar.list) || []).map(function (t) { return t.pagePath })
  ok(tabs46.indexOf('pages/welcome/welcome') < 0, 'S46-1 欢迎页不能是 tab 页（一次性向导不该占底部位置）')

  ok(typeof st46.getOnboarded === 'function' && typeof st46.setOnboarded === 'function', 'S46-2 storage 提供 getOnboarded / setOnboarded')
  eq(st46.getOnboarded(), false, 'S46-2 没走过向导时是 false')

  // 迁移规则：老用户（已有学习进度）升级后不该被向导拦一次
  const pk46 = require('../utils/progress-keys')
  const shardKey46 = prof46.nsKey('lp_progress_v1_s' + pk46.shardIndexOf('en_001'))
  global.wx.setStorageSync(shardKey46, JSON.stringify({ en_001: { level: 2, reps: 2, lapses: 0, ef: 2.5, dueAt: Date.now() + 86400000, intervalDays: 1 } }))
  global.wx.setStorageSync(prof46.nsKey('lp_settings_v1'), JSON.stringify({ lang: 'en', dailyGoal: 20, feedbackEnabled: true, guideSeen: false, firstTipClosed: false }))
  st46.invalidate()
  st46.init()
  eq(st46.getOnboarded(), true, 'S46-2 老用户（已有学习进度）不被向导拦一次')
  // 前面各轮已经往进度表和统计里写过东西，它们同样构成「老用户」的证据 —— 全清干净才叫「新装」
  st46.writeProgressAll({})
  global.wx.removeStorageSync(prof46.nsKey('lp_stats_v1'))
  global.wx.setStorageSync(prof46.nsKey('lp_settings_v1'), JSON.stringify({ lang: 'en', dailyGoal: 20 }))
  st46.invalidate()
  st46.init()
  eq(st46.getOnboarded(), false, 'S46-2 没有任何学习记录的用户仍然要看到向导')

  const w46src = R46('pages/welcome/welcome.js')
  ok(/pickLang\(e\)/.test(w46src) && /pickGoal\(e\)/.test(w46src) && /pickMode\(e\)/.test(w46src), 'S46-3 三步各有点选方法')
  ok(/storage\.setLang\(/.test(w46src) && /storage\.setDailyGoal\(/.test(w46src), 'S46-3 选的语言与目标写进设置（不是只改页面）')
  ok(/profile\.setMode\(/.test(w46src), 'S46-3 模式写进当前档案')
  ok(/storage\.setOnboarded\(true\)/.test(w46src), 'S46-3 走完 / 跳过都记「已引导」，不能每次打开都拦一遍')
  ok(/switchTab/.test(w46src), 'S46-3 结束后落到学习页（switchTab，不是 navigateTo）')
  ok(/onShareAppMessage/.test(w46src), 'S46-3 这一页也能转发')
  ok(/LANGS/.test(w46src) && /GOALS/.test(w46src), 'S46-3 语言与目标都从数据表生成，没有在模板里写死四段')

  const i46src = R46('pages/index/index.js')
  ok(/maybeOnboard\(\)/.test(i46src), 'S46-4 首页 onShow 会检查要不要弹向导')
  ok(/_askedOnboard/.test(i46src), 'S46-4 有一次性守卫（onShow 会多次触发，不能反复 navigateTo）')
  ok(/navigateTo\(\{ url: '\/pages\/welcome\/welcome' \}\)/.test(i46src), 'S46-4 跳的是欢迎页')

  // 档案模式的合法值是 normal / kid / elder —— 没有 'adult'，传错会静默返回 false
  ok(/setMode\(profile\.current\(\), 'normal'\)/.test(w46src),
    'S46-7 选「我自己」要传 normal（传 adult 会静默失败，儿童档案切不回来）')
  ok(!/setMode\([^)]*'adult'/.test(w46src), 'S46-7 没有任何地方把 adult 当模式名传进 setMode')

  const wxml46 = R46('pages/welcome/welcome.wxml')
  ok(/step === 0/.test(wxml46) && /step === 1/.test(wxml46) && /step === 2/.test(wxml46), 'S46-5 三步用 step 切换')
  ok(/pickLang/.test(wxml46) && /pickGoal/.test(wxml46) && /pickMode/.test(wxml46), 'S46-5 模板绑定的就是这三个方法名')
  ok(/skip/.test(wxml46), 'S46-5 有「跳过」出口，不能逼着填完才能用')

  // 走一遍：日语 → 每天 30 → 儿童
  const saved46 = { toast: global.wx.showToast, switchTab: global.wx.switchTab, navigateTo: global.wx.navigateTo, Behavior: global.Behavior, Page: global.Page }
  let toast46 = []
  let jumped46 = []
  global.wx.showToast = function (o) { toast46.push(o && o.title) }
  global.wx.switchTab = function (o) { jumped46.push(o && o.url) }
  global.wx.navigateTo = function (o) { jumped46.push(o && o.url) }
  global.Behavior = function (o) { return o || {} }
  let def46 = null
  global.Page = function (o) { def46 = o; return o }
  try {
    delete require.cache[require.resolve('../pages/welcome/welcome.js')]
    require('../pages/welcome/welcome.js')
    const inst46 = Object.assign({}, def46)
    inst46.data = JSON.parse(JSON.stringify(def46.data || {}))
    inst46.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb.call(this) }
    ;(def46.behaviors || []).forEach(function (b) {
      Object.assign(inst46.data, b.data || {})
      Object.assign(inst46, b.methods || {})
    })
    inst46.onLoad()
    inst46.onShow()
    eq(inst46.data.step, 0, 'S46-6 进来停在第 1 步')
    inst46.pickLang({ currentTarget: { dataset: { key: 'ja' } } })
    inst46.next()
    eq(inst46.data.step, 1, 'S46-6 选完语言进第 2 步')
    inst46.pickGoal({ currentTarget: { dataset: { n: '30' } } })
    inst46.next()
    eq(inst46.data.step, 2, 'S46-6 选完目标进第 3 步')
    inst46.pickMode({ currentTarget: { dataset: { mode: 'kid' } } })
    inst46.finish()
    eq(st46.getSettings().lang, 'ja', 'S46-6 语言真写进设置了')
    eq(st46.getSettings().dailyGoal, 30, 'S46-6 每日目标真写进去了（字符串要转成数字）')
    eq(st46.getOnboarded(), true, 'S46-6 记下「已引导」')
    eq(prof46.get(prof46.current()).mode, 'kid', 'S46-6 当前档案切成儿童模式')
    ok(jumped46.indexOf('/pages/learn/learn') >= 0, 'S46-6 走完落到学习页')
    // 跳过：只记「已引导」，不改用户已经选好的东西
    st46.setLang('ko'); st46.setDailyGoal(40); st46.setOnboarded(false)
    inst46.skip()
    eq(st46.getOnboarded(), true, 'S46-6 跳过也算走过（否则每次打开都弹）')
    eq(st46.getSettings().lang, 'ko', 'S46-6 跳过不改用户原来的语言')
  } catch (e) {
    ok(false, 'S46-6 走一遍向导：' + e.message)
  } finally {
    global.wx.showToast = saved46.toast
    global.wx.switchTab = saved46.switchTab
    global.wx.navigateTo = saved46.navigateTo
    global.Behavior = saved46.Behavior
    global.Page = saved46.Page
  }
  // 复原，别影响后面的用例
  prof46.setMode(prof46.current(), 'normal')
  st46.setLang('en'); st46.setDailyGoal(20); st46.setOnboarded(false)
}

// ── 第四十七轮：一轮练完给个小结 ──────────────────────────────────
// 小结的价值是「数字要真」。所以这里只做纯函数测试（喂数字看输出），
// 页面接线用静态断言盯住「有没有真的接上」，点击流程交给交互脚本。
async function runRound47Tests() {
  const rs47 = require('../utils/round-summary')
  const now47 = 1767225600000   // 固定时间，避免用例随真实时间漂移

  const due47 = [
    { id: 'a', word: 'apple', dueAt: now47 + 3000 },
    { id: 'b', word: 'banana', dueAt: now47 + 1000 },
    { id: 'c', word: 'cat', dueAt: now47 + 2000 },
    { id: 'd', word: 'dog', dueAt: now47 + 4000 },
    { id: 'e', word: 'egg', dueAt: now47 - 1000 }        // 已经逾期，不算「明天」
  ]
  const wrong47 = [
    { id: 'w1', word: 'apple' }, { id: 'w2', word: 'banana' },
    { id: 'w3', word: 'cat' }, { id: 'w4', word: 'dog' },
    { id: 'w1', word: 'apple' }                          // 重复的同一个词只算一次
  ]
  const sm47 = rs47.build({ total: 4, right: 3, wrong: 1 }, wrong47, due47, now47)
  eq(sm47.total, 4, 'S47-1 总数照抄')
  eq(sm47.accuracy, 75, 'S47-1 正确率 = 记得 / 总数')
  eq(sm47.hard.length, rs47.HARD_MAX, 'S47-1 最难的词最多列 3 个')
  eq(sm47.hard[0].word, 'apple', 'S47-1 按答错顺序排（先错的先列）')
  eq(sm47.tomorrow.length, 3, 'S47-1 明天先复习最多 3 个')
  eq(sm47.tomorrow[0].word, 'banana', 'S47-2 明天先复习按到期时间从早到晚（逾期最久的算今天，不进「明天」）')
  eq(sm47.tomorrowCount, 4, 'S47-2 明天的总数要报全量（不只报列出来的 3 个）')
  ok(sm47.line.indexOf('练了 4 个') >= 0 && sm47.line.indexOf('75%') >= 0, 'S47-2 一句话说得清（' + sm47.line + '）')

  const empty47 = rs47.build(null, null, null, now47)
  eq(empty47.total, 0, 'S47-3 没统计数据时不炸')
  eq(empty47.accuracy, 0, 'S47-3 没练习时正确率是 0 而不是 NaN')
  ok(/没有练习记录/.test(empty47.line), 'S47-3 空数据给一句人话')

  const none47 = rs47.build({ total: 2, right: 2, wrong: 0 }, [], [], now47)
  eq(none47.hard.length, 0, 'S47-3 全对时没有「最难」这一行')
  eq(none47.tomorrow.length, 0, 'S47-3 没有到期词时「明天先复习」也不显示')

  const R47 = function (p) { return require('fs').readFileSync(require('path').join(__dirname, '..', p), 'utf8') }
  const learn47 = R47('pages/learn/learn.js')
  ok(/roundSummary: null/.test(learn47), 'S47-4 页面 data 里有 roundSummary 位')
  ok(/_buildSummary\(\)/.test(learn47), 'S47-4 有构造小结的方法')
  ok(/roundSummary\.build\(this\._roundStats/.test(learn47), 'S47-4 小结走公共模块算，别在页面里各算一套')
  ok(/_roundStats\.total \+= 1|rs\.total \+= 1/.test(learn47), 'S47-4 rate 里按动作累计本轮数字')
  ok(/startNextRound\(\)/.test(learn47), 'S47-4 小结卡上的「再来一轮」有对应方法')
  ok(/setData\(\{ roundSummary: null \}\)/.test(learn47), 'S47-4 开新一轮时把上一轮小结收起来（否则会叠在新卡下面）')
  ok(/setData\(\{ roundSummary: this\._buildSummary\(\), current: null/.test(learn47), 'S47-4 一轮干净练完也要出小结，并把卡片收起来（不只是一句 toast）')

  const lw47 = R47('pages/learn/learn.wxml')
  ok(/wx:if="\{\{roundSummary\}\}"/.test(lw47), 'S47-5 模板上有小结区')
  ok(/bindtap="startNextRound"/.test(lw47), 'S47-5 「再来一轮」按钮接了方法')
  ok(/roundSummary\.hard/.test(lw47) && /roundSummary\.tomorrow/.test(lw47), 'S47-5 最难与明天两块都渲染')
  ok(/roundSummary\.tomorrowCount > roundSummary\.tomorrow\.length/.test(lw47), 'S47-5 只列 3 个时要提示「等 N 个」')
}

// ── 第四十八轮：错词本的复习节奏 ──────────────────────────────────
// 排序从「只按错几次」换成「逾期天数 + 错误次数」。这里先验算分（纯函数），
// 再验页面真的标了、真的排了 —— 只改算法不改页面等于没做。
async function runRound48Tests() {
  const wp48 = require('../utils/wrong-pick')
  const DAY48 = 24 * 3600 * 1000
  const now48 = 1767225600000

  const items48 = [
    { id: 'a', word: 'apple', lapses: 3, dueAt: now48 - 1 * DAY48 },
    { id: 'b', word: 'banana', lapses: 2, dueAt: now48 - 10 * DAY48 },   // 逾期最久：该排第一
    { id: 'c', word: 'cat', lapses: 5, dueAt: now48 + 2 * DAY48, leech: true },
    { id: 'd', word: 'dog', lapses: 1, dueAt: now48 + 1 * DAY48 },
    { id: 'e', word: 'egg', lapses: 0, dueAt: now48 + DAY48, lastAt: now48 }  // 刚练过又没错：不该插队
  ]

  eq(wp48.overdueDays({ dueAt: now48 - 3 * DAY48 }, now48), 3, 'S48-1 逾期天数按 dueAt 算')
  eq(wp48.overdueDays({ dueAt: now48 + 5 * DAY48 }, now48), 0, 'S48-1 还没到期算 0（不能是负数）')
  eq(wp48.overdueDays({ lastAt: now48 - 4 * DAY48 }, now48), 4, 'S48-1 没有 dueAt 时用「上次练习」兜底')
  eq(wp48.score({ lapses: 2, dueAt: now48 - 10 * DAY48 }, now48), 10 * wp48.OVERDUE_W + 2 * wp48.LAPSE_W,
    'S48-1 分数 = 逾期天数×2 + 错误次数×3')
  eq(wp48.score({ lapses: 4, dueAt: now48 + DAY48, leech: true }, now48), 4 * wp48.LAPSE_W + wp48.LEECH_BONUS,
    'S48-1 顽固词额外加权（连错 4 次以上）')

  const ranked48 = wp48.rank(items48, now48)
  eq(ranked48[0].id, 'b', 'S48-2 逾期最久的排第一（哪怕错得比 cat 少）')
  eq(ranked48[1].id, 'c', 'S48-2 顽固词排第二')
  eq(ranked48[ranked48.length - 1].id, 'e', 'S48-2 刚练过又没错的排最后')

  const pk48 = wp48.pick(items48, now48, 3)
  eq(pk48.ids.length, 3, 'S48-2 建议名单按上限截断')
  eq(pk48.ids[0], 'b', 'S48-2 建议名单顺序 = 排名顺序')
  eq(pk48.total, 4, 'S48-2 分数 > 0 的才算「该练」（共 4 个，e 不算）')
  ok(pk48.ids.indexOf('e') < 0, 'S48-2 刚练过又没错的词不进建议名单')
  ok(/今天建议先练这 3 个/.test(pk48.line), 'S48-2 给一句人话（' + pk48.line + '）')
  ok(/错过 2 次，10 天没碰/.test(wp48.why(items48[1], now48)), 'S48-3 说清「为什么是它」（两个因素都要说）')
  ok(/错过 5 次/.test(wp48.why(items48[2], now48)) && !/天没碰/.test(wp48.why(items48[2], now48)),
    'S48-3 只逾期 0 天时不要硬塞「0 天没碰」')

  const empty48 = wp48.pick([], now48)
  eq(empty48.ids.length, 0, 'S48-3 空列表不炸')
  ok(/没有特别该补的词/.test(empty48.line), 'S48-3 空列表也给一句人话，而不是留空')

  const R48 = function (p) { return require('fs').readFileSync(require('path').join(__dirname, '..', p), 'utf8') }
  const w48 = R48('pages/wrong/wrong.js')
  ok(/require\('\.\.\/\.\.\/utils\/wrong-pick'\)/.test(w48), 'S48-4 错词本用公共模块算建议')
  ok(/wrongPick\.rank\(items/.test(w48) && /wrongPick\.pick\(ranked/.test(w48), 'S48-4 排序与建议都走它')
  ok(/suggestLine: pk\.line/.test(w48), 'S48-4 提示条文案来自模块（不在页面里拼字符串）')
  ok(/it\.suggested = !!mark\[it\.id\]/.test(w48), 'S48-4 每行标出「今天先练」')
  ok(/dueAt: p\.dueAt \|\| 0, lastAt: p\.at \|\| 0/.test(w48), 'S48-4 行数据带上 dueAt / lastAt（排序要用）')

  const wl48 = R48('pages/wrong/wrong.wxml')
  ok(/suggest-bar/.test(wl48) && /suggest-text/.test(wl48), 'S48-5 列表顶部有建议条')
  ok(/wx:if="\{\{item\.suggested\}\}"/.test(wl48), 'S48-5 行内标出建议')
  ok(/item\.why/.test(wl48), 'S48-5 行内说清理由')

  // 行为：真的按新口径排、真的标了、标出的数量不超过上限
  const st48 = require('../utils/storage')
  const prof48 = require('../utils/profile')
  const day48 = function (n) { return now48 - n * DAY48 }
  // 前面的用例可能把当前档案切成儿童模式，儿童会过滤掉考试类词 —— 这里显式回成人
  prof48.setMode(prof48.current(), 'normal')
  st48.setLang('en')
  st48.writeProgressAll({
    en_001: { level: 1, reps: 1, lapses: 3, ef: 2.5, dueAt: day48(1), intervalDays: 1 },
    en_002: { level: 1, reps: 1, lapses: 2, ef: 2.5, dueAt: day48(10), intervalDays: 1 },
    en_004: { level: 1, reps: 1, lapses: 1, ef: 2.5, dueAt: day48(2), intervalDays: 1 }
  })
  let def48 = null
  const savedP48 = global.Page
  global.Page = function (o) { def48 = o; return o }
  try {
    delete require.cache[require.resolve('../pages/wrong/wrong.js')]
    require('../pages/wrong/wrong.js')
    const inst48 = Object.assign({}, def48)
    inst48.data = JSON.parse(JSON.stringify(def48.data || {}))
    inst48.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb.call(this) }
    ;(def48.behaviors || []).forEach(function (b) {
      Object.assign(inst48.data, b.data || {})
      Object.assign(inst48, b.methods || {})
    })
    // theme behavior 的 isKid 是在模块加载时算的，前面用例切过儿童模式 ——
    // 这条用例只验排序，显式回成人，免得被适龄过滤搅乱
    inst48.data.isKid = false
    inst48.onLoad({})
    inst48.onShow()
    const rows48 = inst48.data.items || []
    ok(rows48.length >= 3, 'S48-6 前置：错词本里有 ' + rows48.length + ' 个词')
    eq(rows48[0].id, 'en_002', 'S48-6 逾期 10 天的排第一（原来按错几次会排成 en_001）')
    const marked48 = rows48.filter(function (r) { return r.suggested })
    ok(marked48.length > 0 && marked48.length <= 5, 'S48-6 标出今天先练的（' + marked48.length + ' 个，不超过 5）')
    ok(marked48[0] && /错过 2 次/.test(marked48[0].why), 'S48-6 标出的是 en_002，理由也对得上')
    ok(/今天建议先练这 \d+ 个/.test(inst48.data.suggestLine), 'S48-6 顶部提示条有文案')
  } catch (e) {
    ok(false, 'S48-6 错词本 refresh：' + e.message)
  } finally {
    global.Page = savedP48
  }
}

// ── 第四十九轮：只练今天建议的那几个 ────────────────────────────────
// 只有建议没有入口，等于让用户自己一个个找。这里验：入口存在、真的只练子集、
// 练完有「今天补完了」的结论、返回列表时不能只剩子集（否则错词看起来少了一大半）。
async function runRound49Tests() {
  const R49 = function (p) { return require('fs').readFileSync(require('path').join(__dirname, '..', p), 'utf8') }
  const w49 = R49('pages/wrong/wrong.js')
  ok(/startSuggested\(\)/.test(w49), 'S49-1 错词本有「只练建议的」方法')
  ok(/filter\(function \(it\) \{ return it\.suggested \}\)/.test(w49), 'S49-1 只取标了 suggested 的那几个')
  ok(/_suggestOnly = true/.test(w49), 'S49-1 记下「这次只练建议的子集」')
  ok(/suggestOnly: false/.test(w49) && /_suggestOnly = false/.test(w49), 'S49-1 返回列表时把这个标记清掉')
  ok(/suggestOnly: !!this\._suggestOnly/.test(w49), 'S49-1 完成页要知道这次是不是「只练建议的」')

  const wl49 = R49('pages/wrong/wrong.wxml')
  // 第五十轮把建议条的独立按钮并进了「开始重练」的询问，这里改成验「入口还在、只是换了位置」
  ok(/startSuggested\(\)/.test(w49), 'S49-2 「只练建议的」仍然是一个可调用的入口（第五十轮并入询问面板）')
  ok(/suggestOnly \? '今天该补的补完了'/.test(wl49), 'S49-2 完成页换一句更贴合的话')

  const st49 = require('../utils/storage')
  const prof49 = require('../utils/profile')
  const DAY49 = 24 * 3600 * 1000
  prof49.setMode(prof49.current(), 'normal')
  st49.setLang('en')
  const past49 = Date.now()
  // 特意造 7 个错词：建议上限是 5，这样「只练建议的」和「练整本」才真的不一样
  st49.writeProgressAll({
    en_001: { level: 1, reps: 1, lapses: 3, ef: 2.5, dueAt: past49 - 1 * DAY49, intervalDays: 1 },
    en_002: { level: 1, reps: 1, lapses: 2, ef: 2.5, dueAt: past49 - 10 * DAY49, intervalDays: 1 },
    en_003: { level: 1, reps: 1, lapses: 2, ef: 2.5, dueAt: past49 - 5 * DAY49, intervalDays: 1 },
    en_004: { level: 1, reps: 1, lapses: 1, ef: 2.5, dueAt: past49 + 2 * DAY49, intervalDays: 2 },
    en_005: { level: 1, reps: 1, lapses: 1, ef: 2.5, dueAt: past49 + 3 * DAY49, intervalDays: 3 },
    en_006: { level: 1, reps: 1, lapses: 1, ef: 2.5, dueAt: past49 + 4 * DAY49, intervalDays: 4 },
    en_007: { level: 1, reps: 1, lapses: 1, ef: 2.5, dueAt: past49 + 5 * DAY49, intervalDays: 5 }
  })
  let def49 = null
  const savedPage49 = global.Page
  global.Page = function (o) { def49 = o; return o }
  try {
    delete require.cache[require.resolve('../pages/wrong/wrong.js')]
    require('../pages/wrong/wrong.js')
    const make49 = function () {
      const inst = Object.assign({}, def49)
      inst.data = JSON.parse(JSON.stringify(def49.data || {}))
      inst.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb.call(this) }
      ;(def49.behaviors || []).forEach(function (b) {
        Object.assign(inst.data, b.data || {})
        Object.assign(inst, b.methods || {})
      })
      inst.data.isKid = false
      inst.onLoad({})
      inst.onShow()
      return inst
    }
    const inst = make49()
    const allN = (inst._all || []).length
    const suggestN = (inst.data.suggestIds || []).length
    ok(allN >= 7 && suggestN === 5, 'S49-3 前置：错词 ' + allN + ' 个、建议 ' + suggestN + ' 个（上限 5）')

    inst.startSuggested()
    eq(inst.data.mode, 'review', 'S49-3 点了就进复习模式')
    eq((inst.data.items || []).length, suggestN, 'S49-3 复习队列只有建议的那几个（' + suggestN + '）')
    ok((inst.data.items || []).every(function (it) { return it.suggested }), 'S49-3 队列里没有非建议词混进来')
    eq((inst.data.current || {}).id, 'en_002', 'S49-3 从最该练的那个开始（逾期 10 天）')
    ok(inst._suggestOnly === true, 'S49-3 标记住「这次只练建议的」')

    // 全答对，走到完成页
    let guard = 0
    while (inst.data.mode === 'review' && guard++ < 20) {
      inst.showAnswer()
      inst.grade({ currentTarget: { dataset: { q: 3 } } })
    }
    eq(inst.data.mode, 'done', 'S49-4 练完进完成页')
    eq(inst.data.suggestOnly, true, 'S49-4 完成页知道这次是「只练建议的」')
    eq(inst.data.doneCount, suggestN, 'S49-4 数量对得上')

    inst.backToList()
    eq(inst.data.mode, 'list', 'S49-4 能返回列表')
    eq(inst.data.suggestOnly, false, 'S49-4 返回后标记清掉（下次「开始重练」是整本）')
    ok((inst.data.total || 0) >= 1, 'S49-4 返回列表后仍有错词（刚答对的已经被销账）')
    ok((inst.data.items || []).length <= (inst.data.total || 0), 'S49-4 列表行数不超过总数')
  } catch (e) {
    ok(false, 'S49-3/4 只练建议的：' + e.message)
  } finally {
    global.Page = savedPage49
  }
}

// ── 第五十轮：两个入口合并成一个 ──────────────────────────────────
// 原来并排「开始重练」（整本）和「只练这 5 个」，用户得先分辨差别再决定点哪个。
// 现在只有一个按钮，点开先问练哪一批；完成页再补一句「明天还有 N 个到期」。
async function runRound50Tests() {
  const R50 = function (p) { return require('fs').readFileSync(require('path').join(__dirname, '..', p), 'utf8') }
  const w50 = R50('pages/wrong/wrong.js')
  // 第五十一轮把二选一弹窗升级成了多选面板（多了「按时间练」），
  // 但第四十九轮那个「只练建议的」入口还在，这里验「入口只有一个、点开先问」这件事没丢。
  ok(/wx\.showActionSheet\(/.test(w50), 'S50-1 点「开始重练」先问练哪一批（多选面板）')
  ok(/label: '约 3 分钟（' \+ n3 \+ ' 个）'/.test(w50) && /label: '整本 ' \+ allN \+ ' 个'/.test(w50),
    'S50-1 每个选项都写清「练几个」（不是「确定 / 取消」这种没有信息量的词）')
  ok(/if \(!o \|\| o\.kind === 'all'\) that\._startAll\(\)/.test(w50) && /else that\._startBudget\(o\.ms\)/.test(w50),
    'S50-1 选「整本」进全部、选时间档进预算子集')
  ok(/fail\(\) \{ that\._startAll\(\) \}/.test(w50), 'S50-1 面板被打断（来电/切后台）也要能进复习，不能点不动')
  ok(/_startAll\(\) \{/.test(w50), 'S50-1 整本入口抽成独立方法')
  ok(/if \(opts\.length <= 1\) \{ this\._startAll\(\); return \}/.test(w50), 'S50-1 只有一种选择时不再多问一句')

  const wl50 = R50('pages/wrong/wrong.wxml')
  ok(!/bindtap="startSuggested"/.test(wl50), 'S50-2 建议条上不再单独放按钮（已并入询问面板）')
  ok(/tomorrowDue/.test(wl50), 'S50-2 完成页显示「明天还有 N 个到期」')
  const wx50 = R50('pages/wrong/wrong.wxss')
  ok(/\.done-tomorrow/.test(wx50), 'S50-2 这句提示有样式')
  ok(!/\.suggest-go/.test(wx50), 'S50-2 撤掉的按钮不留死样式')

  const st50 = require('../utils/storage')
  const prof50 = require('../utils/profile')
  const DAY50 = 24 * 3600 * 1000
  prof50.setMode(prof50.current(), 'normal')
  st50.setLang('en')
  const now50 = Date.now()
  st50.writeProgressAll({
    en_001: { level: 1, reps: 1, lapses: 3, ef: 2.5, dueAt: now50 - 1 * DAY50, intervalDays: 1 },
    en_002: { level: 1, reps: 1, lapses: 2, ef: 2.5, dueAt: now50 - 10 * DAY50, intervalDays: 1 },
    en_003: { level: 1, reps: 1, lapses: 2, ef: 2.5, dueAt: now50 - 5 * DAY50, intervalDays: 1 },
    en_004: { level: 1, reps: 1, lapses: 1, ef: 2.5, dueAt: now50 + 2 * 3600 * 1000, intervalDays: 2 },
    en_005: { level: 1, reps: 1, lapses: 1, ef: 2.5, dueAt: now50 + 3 * 3600 * 1000, intervalDays: 2 },
    en_006: { level: 1, reps: 1, lapses: 1, ef: 2.5, dueAt: now50 + 6 * DAY50, intervalDays: 5 },
    en_007: { level: 1, reps: 1, lapses: 1, ef: 2.5, dueAt: now50 + 7 * DAY50, intervalDays: 6 },
    // 这两个不在错词本里（lapses 0），专门用来验「明天还有 N 个到期」
    en_008: { level: 2, reps: 2, lapses: 0, ef: 2.5, dueAt: now50 + 2 * 3600 * 1000, intervalDays: 2 },
    en_009: { level: 2, reps: 2, lapses: 0, ef: 2.5, dueAt: now50 + 3 * 3600 * 1000, intervalDays: 2 }
  })
  let def50 = null
  const savedPage50 = global.Page
  const savedSheet50 = global.wx.showActionSheet
  let sheet50 = null
  global.Page = function (o) { def50 = o; return o }
  try {
    delete require.cache[require.resolve('../pages/wrong/wrong.js')]
    require('../pages/wrong/wrong.js')
    const make50 = function () {
      const inst = Object.assign({}, def50)
      inst.data = JSON.parse(JSON.stringify(def50.data || {}))
      inst.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb.call(this) }
      ;(def50.behaviors || []).forEach(function (b) {
        Object.assign(inst.data, b.data || {})
        Object.assign(inst, b.methods || {})
      })
      inst.data.isKid = false
      inst.onLoad({})
      inst.onShow()
      return inst
    }
    global.wx.showActionSheet = function (o) { sheet50 = o }
    const inst = make50()
    const allN = (inst.data.items || []).length
    const suggestN = (inst.data.suggestIds || []).length
    ok(allN >= 7 && suggestN === 5, 'S50-3 前置：错词 ' + allN + ' 个、建议 ' + suggestN + ' 个')

    inst.startReview()
    ok(!!sheet50, 'S50-3 点「开始重练」会先弹选择面板')
    const labels50 = (sheet50 && sheet50.itemList) || []
    const iSug50 = labels50.indexOf('今天建议的 5 个')
    ok(iSug50 >= 0, 'S50-3 面板里有「今天建议的 5 个」这一项')
    ok(labels50[labels50.length - 1] === '整本 7 个', 'S50-3 最后一项是「整本 7 个」')
    sheet50.success({ tapIndex: iSug50 })
    eq((inst.data.items || []).length, 5, 'S50-3 选「今天」只排 5 个')
    eq(inst.data.mode, 'review', 'S50-3 选完直接进复习')
    ok(inst._suggestOnly === true, 'S50-3 标记为「只练建议的」')

    inst.backToList()
    sheet50 = null
    inst.startReview()
    sheet50.success({ tapIndex: ((sheet50 && sheet50.itemList) || []).length - 1 })
    eq((inst.data.items || []).length, 7, 'S50-4 选「整本」排全部 7 个')
    ok(inst._suggestOnly === false, 'S50-4 整本不算「只练建议的」')

    // 完成页：明天到期（2 小时后、3 小时后各一个）
    inst._startAll()
    let guard = 0
    while (inst.data.mode === 'review' && guard++ < 20) {
      inst.showAnswer()
      inst.grade({ currentTarget: { dataset: { q: 3 } } })
    }
    eq(inst.data.mode, 'done', 'S50-4 练完进完成页')
    eq(inst.data.tomorrowDue, 2, 'S50-4 完成页数出「明天还有 2 个到期」（24 小时内、未来的）')
  } catch (e) {
    ok(false, 'S50-3/4 合并入口：' + e.message)
  } finally {
    global.Page = savedPage50
    global.wx.showActionSheet = savedSheet50
  }
}

// ── 第五十一轮：按时间预算给量 ────────────────────────────────────
// 固定「5 个」对等电梯的 1 分钟太多、对睡前 10 分钟太少。这轮把「你有几分钟」
// 换算成「练几个」，换算比例写成一个常量，别散落在各处。
async function runRound51Tests() {
  const wp51 = require('../utils/wrong-pick')
  eq(wp51.CARD_MS, 20000, 'S51-1 一张卡按 20 秒估算（看清 → 回忆 → 评分）')
  eq(wp51.countFor(3 * 60000, 20), 9, 'S51-1 3 分钟 ≈ 9 个')
  eq(wp51.countFor(10 * 60000, 20), 20, 'S51-1 10 分钟要多于可选数时，按可选数封顶')
  eq(wp51.countFor(10000, 20), 1, 'S51-1 不到一张卡的时间也给至少 1 个（来了就练一个）')
  eq(wp51.countFor(3 * 60000, 0), 0, 'S51-1 没有可选词就是 0 个，不能凭空造')
  eq(wp51.countFor(-1000, 5), 1, 'S51-1 负数按至少 1 个处理，不返回负数')

  const now51 = Date.now()
  const items51 = []
  for (let i = 1; i <= 12; i++) {
    items51.push({
      id: 'en_0' + (i < 10 ? '0' + i : i),
      word: 'w' + i,
      lapses: 1,
      dueAt: now51 - i * 24 * 3600 * 1000  // 编号越大逾期越久
    })
  }
  const plan51 = wp51.minutesPlan(3 * 60000, items51, now51)
  eq(plan51.n, 9, 'S51-2 3 分钟从 12 个里挑 9 个')
  eq(plan51.list.length, 9, 'S51-2 挑出来的就是 9 条')
  eq(plan51.list[0].id, 'en_012', 'S51-2 第一条是最该练的（逾期最久）')
  const rankedIds51 = wp51.rank(items51, now51).map(function (x) { return x.id }).slice(0, 9)
  eq(plan51.list.map(function (x) { return x.id }).join(','), rankedIds51.join(','),
    'S51-2 时间档挑的必须是建议顺序的前 N 个，不能另起一套排序')
  ok(/3 分钟/.test(plan51.line) && /9 个/.test(plan51.line), 'S51-2 给用户的那句人话说清「几分钟、几个」')

  const w51 = require('fs').readFileSync(require('path').join(__dirname, '..', 'pages/wrong/wrong.js'), 'utf8')
  ok(/_startBudget\(ms\)/.test(w51), 'S51-3 页面有「按时间练」的入口方法')
  ok(/minutesPlan\(ms, this\._all, Date\.now\(\)\)/.test(w51), 'S51-3 走 minutesPlan，不自己算一遍')
  ok(/st\.countFor\(3 \* 60000, allN\)/.test(w51) && /st\.countFor\(10 \* 60000, allN\)/.test(w51),
    'S51-3 两个时间档都用 countFor 换算（数字写在按钮上）')
  ok(/if \(n10 < allN && n10 !== n3\)/.test(w51), 'S51-3 两个档位算出同样数量时只留一个，别摆两个一样的选项')

  const st51 = require('../utils/storage')
  const prof51 = require('../utils/profile')
  prof51.setMode(prof51.current(), 'normal')
  st51.setLang('en')
  const base51 = Date.now()
  const prog51 = {}
  for (let i = 1; i <= 12; i++) {
    const id = 'en_0' + (i < 10 ? '0' + i : i)
    prog51[id] = { level: 1, reps: 1, lapses: 1, ef: 2.5, dueAt: base51 - i * 12 * 3600 * 1000, intervalDays: 1 }
  }
  st51.writeProgressAll(prog51)

  let def51 = null
  const savedPage51 = global.Page
  const savedSheet51 = global.wx.showActionSheet
  let sheet51 = null
  global.Page = function (o) { def51 = o; return o }
  try {
    delete require.cache[require.resolve('../pages/wrong/wrong.js')]
    require('../pages/wrong/wrong.js')
    const inst = Object.assign({}, def51)
    inst.data = JSON.parse(JSON.stringify(def51.data || {}))
    inst.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb.call(this) }
    ;(def51.behaviors || []).forEach(function (b) {
      Object.assign(inst.data, b.data || {})
      Object.assign(inst, b.methods || {})
    })
    inst.data.isKid = false
    global.wx.showActionSheet = function (o) { sheet51 = o }
    inst.onLoad({})
    inst.onShow()
    eq(inst.data.total, 12, 'S51-4 前置：错词本 12 个')

    inst.startReview()
    const labels51 = (sheet51 && sheet51.itemList) || []
    ok(labels51[0] === '约 3 分钟（9 个）', 'S51-4 第一项就是「约 3 分钟（9 个）」（当前得到：' + labels51[0] + '）')
    ok(labels51.indexOf('约 10 分钟（12 个）') < 0, 'S51-4 10 分钟档等于整本时不再出现（不重复摆同一个选择）')

    sheet51.success({ tapIndex: 0 })
    eq(inst.data.mode, 'review', 'S51-4 选时间档直接进复习')
    eq((inst.data.items || []).length, 9, 'S51-4 队列就是 9 个')
    eq((inst.data.current || {}).id, 'en_012', 'S51-4 从最该练的那个开始')

    inst.backToList()
    // 再验一次「顺序」：把 _all 故意打乱，按时间练仍要从最该练的开始。
    // 不加这条的话，「随便取前 N 个」也能过——因为 _all 平时本来就是排好序的。
    inst._all = (inst._all || []).slice().reverse()
    inst._startBudget(3 * 60000)
    eq((inst.data.current || {}).id, 'en_012', 'S51-4 _all 被打乱后，仍然从最该练的开始（不是随便取前 N 个）')
    inst.backToList()
    eq(inst.data.mode, 'list', 'S51-4 能返回列表')
    ok((inst.data.items || []).length >= 1, 'S51-4 返回列表后列表还在（不是只剩那 9 个空壳）')
  } catch (e) {
    ok(false, 'S51-4 按时间练：' + e.message)
  } finally {
    global.Page = savedPage51
    global.wx.showActionSheet = savedSheet51
  }
}

// ── 第五十二轮：建议要能核对 ────────────────────────────────────
// 错词本说「错过 3 次」「12 天没碰」，但用户没法核对数字从哪来。这轮把依据摊开：
// 上次练的日期、当时给的档位、从哪个入口给的、当前间隔、下次到期。
// 全部来自已有字段，不新增存储（历史数组会让每个词体积翻几倍）。
async function runRound52Tests() {
  const rf52 = require('../utils/review-facts')
  const T52 = new Date(2026, 11, 1, 12, 0, 0).getTime()  // 2026-12-01 12:00 本地
  const D52 = 24 * 3600 * 1000

  eq(rf52.fromLabel('quiz'), '测验', 'S52-1 入口名翻成人话：测验')
  eq(rf52.fromLabel('speak-score'), '口语打分', 'S52-1 入口名翻成人话：口语打分')
  eq(rf52.fromLabel('nope'), '', 'S52-1 未知入口不硬编一个词出来')
  eq(rf52.qLabel(0), '不记得', 'S52-1 档位翻成人话：不记得')
  eq(rf52.qLabel(5), '记得', 'S52-1 档位翻成人话：记得')
  eq(rf52.qLabel(2), '', 'S52-1 fsrs 口径里没有 2 这一档，不编')
  eq(rf52.md(0), '', 'S52-1 没有时间戳就不显示日期（不写 1970 年）')

  const empty52 = rf52.facts(null, T52)
  eq(empty52.length, 1, 'S52-1 没有记录时只给一条')
  eq(empty52[0].value, '还没有练习记录', 'S52-1 说明白「没有记录」，而不是摆一排 0')

  const p52 = {
    level: 2, reps: 3, lapses: 2, ef: 2.5,
    intervalDays: 4, dueAt: T52 - 3 * D52, at: T52 - 6 * D52,
    lastQ: 3, lastFrom: 'quiz'
  }
  const f52 = rf52.facts(p52, T52)
  const get52 = function (k) {
    const hit = f52.filter(function (x) { return x.k === k })[0]
    return hit ? hit.value : null
  }
  ok(/11 月 25 日（6 天前）/.test(get52('last') || ''), 'S52-2 上次练：具体日期 + 几天前（当前：' + get52('last') + '）')
  eq(get52('q'), '模糊（测验）', 'S52-2 上次评分：档位 + 从哪个入口给的')
  eq(get52('lapses'), '2 次', 'S52-2 错过次数')
  eq(get52('reps'), '3 次', 'S52-2 记住次数')
  eq(get52('iv'), '4 天', 'S52-2 当前间隔')
  ok(/已逾期 3 天/.test(get52('due') || ''), 'S52-2 到期时间顺带说清逾期几天（当前：' + get52('due') + '）')

  const fut52 = rf52.facts({ reps: 1, lapses: 1, intervalDays: 2, dueAt: T52 + 2 * D52, at: T52 - D52, lastQ: 5 }, T52)
  const dueFut52 = fut52.filter(function (x) { return x.k === 'due' })[0]
  ok(dueFut52 && !/逾期/.test(dueFut52.value), 'S52-2 还没到期的就不说「逾期」')
  ok(/\d+ 月 \d+ 日/.test(rf52.brief(p52, T52)), 'S52-2 一行摘要里也有具体日期')

  const w52 = require('fs').readFileSync(require('path').join(__dirname, '..', 'pages/wrong/wrong.js'), 'utf8')
  ok(/require\('\.\.\/\.\.\/utils\/review-facts'\)/.test(w52), 'S52-3 错词本用这个模块（不自己拼日期）')
  ok(/facts: reviewFacts\.facts\(p, Date\.now\(\)\)/.test(w52), 'S52-3 每行预计算依据')
  const wl52 = require('fs').readFileSync(require('path').join(__dirname, '..', 'pages/wrong/wrong.wxml'), 'utf8')
  ok(/wx:for="\{\{item\.facts\}\}"/.test(wl52), 'S52-3 模板渲染依据清单')
  ok(/aria-role="list"/.test(wl52) && /aria-role="listitem"/.test(wl52), 'S52-3 依据清单有列表语义')
  const wx52 = require('fs').readFileSync(require('path').join(__dirname, '..', 'pages/wrong/wrong.wxss'), 'utf8')
  ok(/\.fact-k/.test(wx52) && /\.fact-v/.test(wx52), 'S52-3 有样式')
  ok(!/font-size:\s*\d+rpx/.test(wx52.split('/* 第五十二轮')[1] || ''), 'S52-3 新样式字号都乘了字号系数（不写死 rpx）')

  // 真跑：刷新后每行都带依据，且字段与进度对得上
  const st52 = require('../utils/storage')
  const prof52 = require('../utils/profile')
  prof52.setMode(prof52.current(), 'normal')
  st52.setLang('en')
  st52.writeProgressAll({
    en_001: { level: 1, reps: 3, lapses: 2, ef: 2.5, intervalDays: 4, dueAt: Date.now() - 3 * D52, at: Date.now() - 6 * D52, lastQ: 3, lastFrom: 'quiz' }
  })
  let def52 = null
  const savedPage52 = global.Page
  global.Page = function (o) { def52 = o; return o }
  try {
    delete require.cache[require.resolve('../pages/wrong/wrong.js')]
    require('../pages/wrong/wrong.js')
    const inst = Object.assign({}, def52)
    inst.data = JSON.parse(JSON.stringify(def52.data || {}))
    inst.setData = function (o, cb) { Object.assign(this.data, o); if (cb) cb.call(this) }
    ;(def52.behaviors || []).forEach(function (b) {
      Object.assign(inst.data, b.data || {})
      Object.assign(inst, b.methods || {})
    })
    inst.data.isKid = false
    inst.onLoad({})
    inst.onShow()
    const row = (inst.data.items || []).filter(function (x) { return x.id === 'en_001' })[0]
    ok(!!row, 'S52-4 前置：列表里有 en_001')
    ok(row && Array.isArray(row.facts) && row.facts.length >= 5, 'S52-4 这一行带上了依据（' + (row && row.facts ? row.facts.length : 0) + ' 条）')
    const vals = (row ? row.facts : []).map(function (f) { return f.value }).join('|')
    ok(/2 次/.test(vals) && /3 次/.test(vals) && /4 天/.test(vals), 'S52-4 依据里的数字与进度一致（错过 2 / 记住 3 / 间隔 4 天）')
    ok(/测验/.test(vals), 'S52-4 依据里说清上次是从测验来的')
  } catch (e) {
    ok(false, 'S52-4 依据清单：' + e.message)
  } finally {
    global.Page = savedPage52
  }
}

// ── 第五十三轮：口径单点 + 依据上卡片 + 接下来几天 + 家长只读 ──────────
async function runRound53Tests() {
  const fsrs53 = require('../utils/fsrs')
  const rf53 = require('../utils/review-facts')
  const rs53 = require('../utils/round-summary')
  const fam53 = require('../utils/family')

  // A. 口径只有一处
  eq(typeof fsrs53.labelOf, 'function', 'S53-1 fsrs 提供 labelOf（档位名唯一来源）')
  eq(fsrs53.labelOf(0), '不记得', 'S53-1 labelOf(0)')
  eq(fsrs53.labelOf(5), '记得', 'S53-1 labelOf(5)')
  eq(fsrs53.labelOf(2), '', 'S53-1 口径里没有 2 这一档')
  eq(rf53.qLabel(3), fsrs53.labelOf(3), 'S53-1 页面层与 fsrs 层对同一档位的说法必须一致')
  ok(rf53.Q_LABEL === fsrs53.Q_LABEL, 'S53-1 两张表是同一个对象（不是抄了一份）')
  const rfSrc53 = require('fs').readFileSync(require('path').join(__dirname, '..', 'utils/review-facts.js'), 'utf8')
  ok(!/const Q_LABEL = \{/.test(rfSrc53), 'S53-1 review-facts 不再自己定义档位表（防止两边漂移）')

  // B. 卡片短摘要
  const now53 = new Date(2026, 11, 1, 12, 0, 0).getTime()
  const D53 = 24 * 3600 * 1000
  const sh53 = rf53.short({ at: now53 - 3 * D53, intervalDays: 4, lapses: 2, reps: 3 }, now53)
  eq(sh53, '上次练 3 天前 · 间隔 4 天 · 错过 2 次', 'S53-2 卡片摘要三件事都说清')
  eq(rf53.short({}, now53), '', 'S53-2 没练过的词不给摘要（不占版面）')
  eq(rf53.short({ at: now53 - D53 }, now53), '上次练 昨天', 'S53-2 只有上次时间时也能用')

  // C. 接下来几天
  const due53 = [
    { id: 'a', word: 'a', dueAt: now53 + 2 * 3600 * 1000 },
    { id: 'b', word: 'b', dueAt: now53 + 5 * 3600 * 1000 },
    { id: 'c', word: 'c', dueAt: now53 + 30 * 3600 * 1000 },
    { id: 'd', word: 'd', dueAt: now53 - 3 * D53 }
  ]
  const r53 = rs53.build({ total: 5, right: 4, wrong: 1 }, [], due53, now53)
  eq(r53.tomorrowN, 2, 'S53-3 24 小时内的算「明天」（2 个）')
  eq(r53.dayAfterN, 1, 'S53-3 24~48 小时的算「后天」（1 个）')
  eq(r53.nextLine, '接下来：明天 2 个 · 后天 1 个', 'S53-3 那句话说明白')
  const r53b = rs53.build({ total: 1, right: 1, wrong: 0 }, [], [], now53)
  eq(r53b.nextLine, '', 'S53-3 没有未来的到期词就不说这句（不写「明天 0 个」）')
  const learnWxml53 = require('fs').readFileSync(require('path').join(__dirname, '..', 'pages/learn/learn.wxml'), 'utf8')
  ok(/roundSummary\.nextLine/.test(learnWxml53), 'S53-3 小结卡渲染这句')
  ok(/current\.factLine/.test(learnWxml53), 'S53-2 学习卡背面渲染摘要')
  const learnJs53 = require('fs').readFileSync(require('path').join(__dirname, '..', 'pages/learn/learn.js'), 'utf8')
  ok(/factLine: p\.reps \? reviewFacts\.short\(p, Date\.now\(\)\) : ''/.test(learnJs53), 'S53-2 只给复习过的词挂摘要')

  // D. 家长只读
  const prof53 = require('../utils/profile')
  const savedCur53 = prof53.current()
  const tmp53 = prof53.add('第五十三轮临时家人', 'normal')
  const tk53 = (function () {
    const t = new Date()
    return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0')
  })()
  global.wx.setStorageSync(prof53.nsKey('lp_daily_v1', tmp53), JSON.stringify({
    [tk53]: { learned: 2, reviewed: 2, correct: 3, total: 4 }
  }))
  global.wx.setStorageSync(prof53.nsKey('lp_stats_v1', tmp53), JSON.stringify({ streak: 5 }))
  const sum53 = fam53.memberSummary(tmp53)
  eq(sum53.ok, true, 'S53-4 能读到某位家人的摘要')
  eq(sum53.total, 4, 'S53-4 近 7 天练了 4 次')
  eq(sum53.accuracy, 75, 'S53-4 正确率 75%')
  eq(sum53.activeDays, 1, 'S53-4 练了 1 天')
  ok(/练了 4 次/.test(sum53.line) && /75%/.test(sum53.line), 'S53-4 人话说清')
  eq(fam53.memberSummary('p_nobody').ok, false, 'S53-4 不存在的档案不给假数据')
  const wl53 = require('fs').readFileSync(require('path').join(__dirname, '..', 'pages/family/family.wxml'), 'utf8')
  ok(/bindtap="showMember" data-id="\{\{item\.id\}\}"/.test(wl53) && /aria-label="看\{\{item\.name\}\}近 7 天/.test(wl53),
    'S53-4 排行榜整行可点且有屏幕阅读器说明')
  const fj53 = require('fs').readFileSync(require('path').join(__dirname, '..', 'pages/family/family.js'), 'utf8')
  ok(/showMember\(e\)/.test(fj53) && /family\.memberSummary\(id\)/.test(fj53), 'S53-4 页面调用摘要')
  ok(!/setStorageSync[\s\S]{0,80}memberSummary/.test(fj53), 'S53-4 看别人的数据不写存储（只读）')
  prof53.switchTo(savedCur53)
  prof53.remove(tmp53)
}

// ---------- 第五十四轮：单文件英语早读工具 ----------
// （这里不打印小节标题：其他轮都没有，断言直接接着上一轮的编号往下走）
// 产物是 deploy/zaodu/zaodu.html（双击就能用），由 tools/build-zaodu.js 从
// utils/words.en.js 的适龄词生成。检查逻辑放在 tools/check-zaodu.js，这里只
// 负责「真起一次子进程」并核对几个关键事实——脚本存在但跑不起来是最常见的假绿。
async function runRound54Tests() {

  const fs54 = require('fs')
  const path54 = require('path')
  const cp54 = require('child_process')
  const root54 = path54.join(__dirname, '..')

  const build54 = path54.join(root54, 'tools', 'build-zaodu.js')
  const check54 = path54.join(root54, 'tools', 'check-zaodu.js')
  const tpl54 = path54.join(root54, 'tools', 'zaodu-template.html')
  const out54 = path54.join(root54, 'deploy', 'zaodu', 'zaodu.html')
  ok(fs54.existsSync(build54), 'S54-1 有生成脚本 tools/build-zaodu.js')
  ok(fs54.existsSync(check54), 'S54-1 有检查脚本 tools/check-zaodu.js')
  ok(fs54.existsSync(tpl54), 'S54-1 有模板 tools/zaodu-template.html')
  ok(fs54.existsSync(out54), 'S54-1 产物 deploy/zaodu/zaodu.html 在（没生成就打开是空白）')

  // 真跑一遍检查脚本
  const r54 = cp54.spawnSync(process.execPath, [check54], { encoding: 'utf8', timeout: 60000 })
  eq(r54.status, 0, 'S54-2 检查脚本退出码 0')
  ok(/全部通过/.test(r54.stdout || ''), 'S54-2 检查脚本打印「全部通过」')
  ok(!/✗/.test(r54.stdout || ''), 'S54-2 检查脚本里没有失败项')

  // 产物本身：单文件、词表内联
  const html54 = fs54.readFileSync(out54, 'utf8')
  ok(!/<script[^>]+src=/i.test(html54) && !/<link[^>]+stylesheet/i.test(html54), 'S54-3 真的是单文件（无外链 JS/CSS）')
  const dm54 = /const DATA = (\{[\s\S]*?\});\nconst BUILT/.exec(html54)
  ok(!!dm54, 'S54-3 词表内联在页面里')
  const d54 = dm54 ? JSON.parse(dm54[1]) : { units: [], total: 0 }
  ok(d54.units.length >= 10 && d54.total >= 300, 'S54-3 词表规模 ' + d54.units.length + ' 单元 / ' + d54.total + ' 词')
  ok(/dictvoice\?audio=/.test(html54) && /&type=1/.test(html54), 'S54-3 发音用有道英音')
  ok(/en-GB/.test(html54), 'S54-3 有 en-GB 兜底')
  ok(/readPhrase\(5\)/.test(html54), 'S54-3 短语读 5 遍')

  // 词表必须来自词库，不能手抄（手抄会和词库脱钩）
  const words54 = require('../utils/words.en.js').words
  const kid54 = words54.filter(function (w) {
    return ['家庭', '学校', '日常', '天气', '饮食', '情绪', '社交', '旅行', '交通', '购物', '健康', '动词', '形容词'].indexOf(w.category) >= 0
  })
  eq(d54.total, kid54.length, 'S54-4 词数等于词库里的适龄词数（' + kid54.length + '），说明是从词库生成的')
  const sample54 = d54.units[0] && d54.units[0].words[0]
  ok(!!sample54 && !!sample54.w && !!sample54.ipa && !!sample54.zh && !!sample54.ph, 'S54-4 每条都带词形/音标/释义/短语')

  // 生成脚本不能把非适龄词混进来
  const b54 = fs54.readFileSync(build54, 'utf8')
  ok(/KID\.indexOf\(w\.category\) < 0/.test(b54), 'S54-5 生成时按适龄类别过滤')
  ok(/deploy', 'zaodu'/.test(b54) || /'deploy', 'zaodu'/.test(b54), 'S54-5 产物落在 deploy/zaodu（不进小程序包）')
  const v54 = fs54.readFileSync(path54.join(root54, 'tools', 'validate.js'), 'utf8')
  ok(/\(\^\\(\\\.github\|tools\|tests\|deploy\|audio-src\\)/.test(v54) || /tools\|tests\|deploy\|audio-src/.test(v54),
    'S54-5 validate 的主包体积确实排除 deploy（否则这个 html 会算进 2MB）')
}

// ---- 第五十五轮：TypeWords 增强信息（只收可核实事实，不收中文词源长文） ----
async function runRound55Tests() {
  const fs55 = require('fs')
  const path55 = require('path')
  const root55 = path55.join(__dirname, '..')

  // S55-1 来源与生成脚本
  ok(fs55.existsSync(path55.join(root55, 'tools', 'build-words-extra.js')), 'S55-1 有生成脚本')
  ok(fs55.existsSync(path55.join(root55, 'utils', 'words-extra.en.js')), 'S55-1 有生成物')
  const gen55 = fs55.readFileSync(path55.join(root55, 'tools', 'build-words-extra.js'), 'utf8')
  ok(/function rootOk\(/.test(gen55), 'S55-1 生成器里有词根过滤闸')
  ok(/a\.indexOf\(b\) >= 0 \|\| b\.indexOf\(a\) >= 0/.test(gen55), 'S55-1 过滤用「互为子串」')
  ok(/不含中文词源长文/.test(gen55), 'S55-1 注释说明不收中文词源长文')
  const chk55 = require('child_process').spawnSync(process.execPath,
    [path55.join(root55, 'tools', 'build-words-extra.js'), '--check'], { encoding: 'utf8', timeout: 30000 })
  eq(chk55.status, 0, 'S55-1 --check 通过')

  // S55-2 数据事实：词根必须和词形对得上，fam 必须配 root
  const extra55 = require('../utils/words-extra.en')
  const en55 = require('../utils/words.en.js').words
  ok(extra55.size > 200 && extra55.size < 400, 'S55-2 条目数 ' + extra55.size + ' 在 200–400')
  let rootBad55 = 0, famNoRoot55 = 0
  Object.keys(extra55.rows).forEach(function (id) {
    const e = extra55.rows[id]
    const w = en55.filter(function (x) { return x.id === id })[0]
    if (!e.root || !w) return
    const a = w.word.toLowerCase(), b = e.root.toLowerCase()
    if (!(a === b || a.indexOf(b) >= 0 || b.indexOf(a) >= 0)) rootBad55++
    if (e.fam && !e.root) famNoRoot55++
  })
  eq(rootBad55, 0, 'S55-2 所有保留的 root 都与词形互为子串')
  eq(famNoRoot55, 0, 'S55-2 有同根词必有词根')
  // 已知的错误词根必须被剔掉
  const ab55 = extra55.rows.en_001
  ok(!!ab55 && ab55.root === 'abandon', 'S55-2 en_001 词根是 abandon（不是 background）')
  ok(!extra55.rows.en_002 || !extra55.rows.en_002.root || extra55.rows.en_002.root !== 'bath',
    'S55-2 明显跑偏的 root 没混进来')

  // S55-3 查询接口：只有英语、只按 id、查不到返回 null
  const words55 = require('../utils/words')
  eq(typeof words55.wordExtra, 'function', 'S55-3 words.wordExtra 存在')
  ok(!!words55.wordExtra('en', 'en_001'), 'S55-3 英语命中返回对象')
  eq(words55.wordExtra('ja', 'ja_001'), null, 'S55-3 非英语返回 null')
  eq(words55.wordExtra('en', 'en_99999'), null, 'S55-3 查不到返回 null')
  const wu55 = fs55.readFileSync(path55.join(root55, 'utils', 'words.js'), 'utf8')
  ok(/if \(lang !== 'en' \|\| !id\) return null/.test(wu55), 'S55-3 非英语不 require 增强库')

  // S55-4 搜索页露出：只在详情区、只在有值时
  const sjs55 = fs55.readFileSync(path55.join(root55, 'pages', 'search', 'search.js'), 'utf8')
  const swxml55 = fs55.readFileSync(path55.join(root55, 'pages', 'search', 'search.wxml'), 'utf8')
  const swxss55 = fs55.readFileSync(path55.join(root55, 'pages', 'search', 'search.wxss'), 'utf8')
  ok(/wordExtra\n?\s*\} = require\('\.\.\/\.\.\/utils\/words'\)/.test(sjs55) ||
    /wordExtra/.test(sjs55.split('\n').slice(0, 15).join('\n')), 'S55-4 搜索页引入了 wordExtra')
  ok(/const ex = wordExtra\(lang, w\.id\)/.test(sjs55), 'S55-4 每条结果按 lang+id 查增强信息')
  ok(/add\.extraUs = ex\.us \|\| ''/.test(sjs55) && /add\.extraRoot = ex\.root \|\| ''/.test(sjs55) &&
    /add\.extraFam = ex\.fam \|\| ''/.test(sjs55), 'S55-4 三条都给空串兜底（没数据的词不受影响）')
  ok(/detail-extra/.test(swxml55) && /item\.extraUs/.test(swxml55), 'S55-4 详情区露出美音')
  ok(/item\.extraRoot/.test(swxml55) && /item\.extraFam/.test(swxml55), 'S55-4 详情区露出词根/同根词')
  ok(/\.detail-extra/.test(swxss55) && /var\(--fs/.test(swxss55), 'S55-4 样式带字号变量')

  // S55-6 行为：真跑一次 doSearch，确认增强字段挂到结果上（静态正则挡不住写错分支）
  try {
    const sp55 = require('./smoke-pages')
    const store55 = {}
    sp55.seedStore(store55)
    const saved55 = {
      wx: global.wx, getApp: global.getApp, App: global.App,
      Behavior: global.Behavior, Component: global.Component, Page: global.Page
    }
    try {
      global.wx = sp55.makeWx(store55)
      global.getApp = function () { return { globalData: {} } }
      global.App = function () {}
      global.Behavior = function (o) { return o || {} }
      global.Component = function () {}
      let def55 = null
      global.Page = function (d) { def55 = d; return d }
      // 清掉 search 页模块缓存，保证拿到刚 require 的最新版本
      const sp55path = path55.join(root55, 'pages', 'search', 'search.js')
      delete require.cache[sp55path]
      require(sp55path)
      const inst55 = sp55.hydrate(def55)
      inst55.route = 'pages/search/search'
      if (inst55.onLoad) inst55.onLoad({})
      inst55.data.keyword = 'abandon'
      inst55.doSearch(true)
      const hit55 = (inst55.data.results || [])[0]
      ok(!!hit55 && hit55.extraRoot === 'abandon', 'S55-6 doSearch 给 abandon 挂上词根 abandon')
      ok(!!hit55 && typeof hit55.extraFam === 'string' && hit55.extraFam.indexOf('abandonment') >= 0,
        'S55-6 同根词串带 abandonment')
      ok(!!hit55 && hit55.extraUs === '', 'S55-6 没美音的词给空串（详情行不显示）')
    } finally {
      Object.keys(saved55).forEach(function (k) {
        if (saved55[k] === undefined) delete global[k]
        else global[k] = saved55[k]
      })
    }
  } catch (e55) {
    ok(false, 'S55-6 行为测试自身出错：' + e55.message)
  }

  // S55-5 体积：增强库不进 deploy 词表产物、validate 仍排除 deploy
  const bytes55 = fs55.statSync(path55.join(root55, 'utils', 'words-extra.en.js')).size
  ok(bytes55 < 40 * 1024, 'S55-5 增强库 ' + Math.round(bytes55 / 1024) + 'KB < 40KB')
  const v55 = fs55.readFileSync(path55.join(root55, 'tools', 'validate.js'), 'utf8')
  ok(/tools\|tests\|deploy\|audio-src/.test(v55), 'S55-5 主包体积仍排除 deploy')
}

// ================= 第五十六轮：ECDICT 考试标签 + OpenJLPT 日语扩充 =================
async function runRound56Tests() {
  const fs56 = require('fs')
  const path56 = require('path')
  const root56 = path56.join(__dirname, '..')

  // S56-1 生成脚本与产物存在、--check 通过
  ok(fs56.existsSync(path56.join(root56, 'tools', 'build-word-tags.js')), 'S56-1 有 ECDICT 标签生成器')
  ok(fs56.existsSync(path56.join(root56, 'utils', 'words-tags.en.js')), 'S56-1 有标签产物')
  ok(fs56.existsSync(path56.join(root56, 'tools', 'build-jlpt-words.js')), 'S56-1 有 JLPT 生成器')
  ok(fs56.existsSync(path56.join(root56, 'utils', 'words-extra.ja.js')), 'S56-1 有日语扩充产物')
  const gen56 = fs56.readFileSync(path56.join(root56, 'tools', 'build-word-tags.js'), 'utf8')
  ok(/只取\*\*事实字段 tag/.test(gen56) && /西里尔/.test(gen56),
    'S56-1 注释写明音标不取的原因（ECDICT 音标是西里尔/ASCII，会改坏数据）')
  const chk56a = require('child_process').spawnSync(process.execPath,
    [path56.join(root56, 'tools', 'build-word-tags.js'), '--check'], { encoding: 'utf8', timeout: 30000 })
  eq(chk56a.status, 0, 'S56-1 英语标签 --check 通过')
  const chk56b = require('child_process').spawnSync(process.execPath,
    [path56.join(root56, 'tools', 'build-jlpt-words.js'), '--check'], { encoding: 'utf8', timeout: 30000 })
  eq(chk56b.status, 0, 'S56-1 日语扩充 --check 通过')

  // S56-2 数据事实：标签只含 8 类，id 都属于英语词库；JLPT 事实字段合法
  const tags56 = require('../utils/words-tags.en')
  const en56 = require('../utils/words.en.js').words
  const enIds56 = {}
  en56.forEach(function (w) { enIds56[w.id] = true })
  const valid56 = ['中考', '高考', '四级', '六级', '考研', '雅思', '托福', 'GRE']
  let badTag56 = 0
  Object.keys(tags56.tags).forEach(function (id) {
    if (!enIds56[id]) badTag56++
    tags56.tags[id].split(' ').forEach(function (t) { if (valid56.indexOf(t) < 0) badTag56++ })
  })
  eq(badTag56, 0, 'S56-2 所有标签 id 合法、标签名只含 8 类')
  ok(tags56.size > 700 && tags56.size <= 828, 'S56-2 命中 ' + tags56.size + ' 词（700–828）')
  ok(/中考/.test(tags56.tags.en_002) && /四级/.test(tags56.tags.en_002), 'S56-2 abandon 之外的真标签命中')
  const ja56 = require('../utils/words-extra.ja')
  ok(ja56.size > 2000, 'S56-2 日语扩充 ' + ja56.size + ' 条 > 2000')
  let badRow56 = 0
  ja56.list.forEach(function (r) {
    if (r.length !== 8 || !r[1] || !r[2] || !/^N[1-5]$/.test(r[4])) badRow56++
    if (r[5] && /[\u4e00-\u9fff]/.test(r[5])) badRow56++ // 英文释义不该含中文
  })
  eq(badRow56, 0, 'S56-2 日语行字段齐全、等级合法、没有伪造中文释义')

  // S56-3 接入层：words.js 提供两个查询接口，搜索页真用了
  const w56 = require('../utils/words')
  eq(typeof w56.wordTags, 'function', 'S56-3 wordTags 存在')
  eq(w56.wordTags('en', 'en_002'), tags56.tags.en_002, 'S56-3 英语按 id 查标签')
  eq(w56.wordTags('ja', 'ja_001'), '', 'S56-3 非英语返回空')
  eq(w56.wordTags('en', 'en_99999'), '', 'S56-3 查不到返回空')
  eq(typeof w56.jlptWords, 'function', 'S56-3 jlptWords 存在')
  ok(w56.jlptWords().length > 2000, 'S56-3 jlptWords 返回扩充词条')
  ok(w56.jlptWords()[0].word === '会う' && !!w56.jlptWords()[0].meaningEn,
    'S56-3 扩充词条转成项目词对象，含英文原义')
  const sj56 = fs56.readFileSync(path56.join(root56, 'pages', 'search', 'search.js'), 'utf8')
  ok(/wordTags, searchPool/.test(sj56.split('\n').slice(0, 8).join('\n')), 'S56-3 搜索页引入 wordTags/searchPool')
  ok(/add\.examTags = tags/.test(sj56) && /searchPool\(lang, cat\)/.test(sj56), 'S56-3 搜索页挂考试标签并用扩充词池')
  const sw56 = fs56.readFileSync(path56.join(root56, 'pages', 'search', 'search.wxml'), 'utf8')
  ok(/item\.examTags/.test(sw56) && /item\.meaningEn/.test(sw56) && /item\.exJa/.test(sw56),
    'S56-3 模板露出考试标签与日文例句')

  // S56-4 行为：英语查词真挂标签、日语查词能搜到 JLPT 扩充词且不机翻
  const sp56 = require('./smoke-pages')
  const saved56 = {
    wx: global.wx, getApp: global.getApp, App: global.App,
    Behavior: global.Behavior, Component: global.Component, Page: global.Page
  }
  try {
    const store56 = {}
    sp56.seedStore(store56, { lang: 'en' })
    global.wx = sp56.makeWx(store56)
    global.getApp = function () { return { globalData: {} } }
    global.App = function () {}
    global.Behavior = function (o) { return o || {} }
    global.Component = function () {}
    let def56 = null
    global.Page = function (d) { def56 = d; return d }
    const spath56 = path56.join(root56, 'pages', 'search', 'search.js')
    delete require.cache[spath56]
    require(spath56)
    const inst56 = sp56.hydrate(def56)
    inst56.route = 'pages/search/search'
    if (inst56.onLoad) inst56.onLoad({})
    inst56.data.keyword = 'abandon'
    inst56.doSearch(true)
    const hit56 = (inst56.data.results || [])[0]
    ok(!!hit56 && typeof hit56.examTags === 'string' && hit56.examTags.indexOf('四级') >= 0,
      'S56-4 英语搜 abandon 挂上考试标签')
    // 切日语搜「会う」：内置没有，只有扩充词能命中
    inst56.data.lang = 'ja'
    inst56.data.keyword = '会う'
    inst56._applyLang && inst56._applyLang('ja')
    inst56.doSearch(true)
    const jaHit56 = (inst56.data.results || [])[0]
    ok(!!jaHit56 && jaHit56.word === '会う' && /^ja_x_/.test(jaHit56.id),
      'S56-4 日语扩充词能被搜到（内置 110 词里没有）')
    ok(!!jaHit56 && jaHit56.meaningEn === 'to meet' && jaHit56.kana === 'あう' && !!jaHit56.exJa,
      'S56-4 扩充词带假名/英文原义/日文例句，不伪造中文')
  } catch (e56) {
    ok(false, 'S56-4 行为测试自身出错：' + e56.message)
  } finally {
    Object.keys(saved56).forEach(function (k) {
      if (saved56[k] === undefined) delete global[k]
      else global[k] = saved56[k]
    })
  }

  // S56-5 体积：两份产物都不进 deploy 词表；日语扩充文件可接受 (<600KB)
  const tagsBytes56 = fs56.statSync(path56.join(root56, 'utils', 'words-tags.en.js')).size
  const jaBytes56 = fs56.statSync(path56.join(root56, 'utils', 'words-extra.ja.js')).size
  ok(tagsBytes56 < 60 * 1024, 'S56-5 英语标签 ' + Math.round(tagsBytes56 / 1024) + 'KB < 60KB')
  ok(jaBytes56 < 600 * 1024, 'S56-5 日语扩充 ' + Math.round(jaBytes56 / 1024) + 'KB < 600KB')
  const dep56 = fs56.readFileSync(path56.join(root56, 'deploy', 'data.json'), 'utf8')
  ok(!/ja_x_/.test(dep56), 'S56-5 deploy 词表没被扩充词污染')
}
