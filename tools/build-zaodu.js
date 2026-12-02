// 生成单文件「英语早读」工具：node tools/build-zaodu.js
//
// 为什么要有这个脚本：产物是一个能双击打开的单文件 HTML，词表必须内联在里面
// （运行时不查词接口）。手写 420 个词不现实，所以从 utils/words.en.js 里取
// 「适龄词」——儿童模式认为孩子能看的 13 个类别，正好是早读会用到的日常词。
//
// 产物：deploy/zaodu/zaodu.html（deploy/ 不进小程序包，见 tools/validate.js 第 6 节）
const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')
const outDir = path.join(root, 'deploy', 'zaodu')
const outFile = path.join(outDir, 'zaodu.html')
const tplFile = path.join(__dirname, 'zaodu-template.html')

// 单元顺序：早读从「家」和「学校」开始，再到吃穿住行，最后才是动词形容词
const ORDER = ['家庭', '学校', '日常', '天气', '饮食', '情绪', '社交', '旅行', '交通', '购物', '健康', '动词', '形容词']
const UNIT_EMOJI = {
  家庭: '👨‍👩‍👧', 学校: '🎒', 日常: '🏠', 天气: '⛅', 饮食: '🍎',
  情绪: '😊', 社交: '👋', 旅行: '✈️', 交通: '🚌', 购物: '🛒',
  健康: '💪', 动词: '🏃', 形容词: '✨'
}

// 配图优先实拍图，没有就用大号 Emoji 兜底。这里只给最具体的那些词配 Emoji，
// 其余按单元 Emoji 兜底——抽象词硬配图反而更乱。
const EMOJI = {
  kettle: '🫖', towel: '🧻', blanket: '🛏️', pillow: '🛌', curtain: '🪟', drawer: '🗄️',
  cupboard: '🗄️', broom: '🧹', rubbish: '🗑️', plug: '🔌', switch: '🎚️', lock: '🔒',
  key: '🔑', upstairs: '🪜', laundry: '🧺', iron: '🧺', wardrobe: '🚪', bin: '🗑️',
  tap: '🚰', mirror: '🪞', shelf: '📚', house: '🏠', door: '🚪', table: '🪑',
  phone: '📱', clock: '⏰', bed: '🛏️', cup: '☕', glass: '🥛',
  luggage: '🧳', passport: '🛂', visa: '📄', departure: '🛫', arrival: '🛬',
  flight: '✈️', gate: '🚪', seat: '💺', hotel: '🏨', map: '🗺️', route: '🧭',
  direction: '🧭', souvenir: '🎁', currency: '💱', exchange: '💱', insurance: '📃',
  abroad: '🌍', journey: '🧳', transport: '🚉', subway: '🚇', taxi: '🚕', platform: '🚉',
  sightseeing: '📸', accommodation: '🏨', country: '🗺️', town: '🏘️', view: '🌄',
  symptom: '🤒', fever: '🤒', cough: '😷', headache: '🤕', medicine: '💊',
  prescription: '📝', hospital: '🏥', clinic: '🏥', nurse: '👩‍⚕️', patient: '🛌',
  injury: '🤕', diet: '🥗', nutrition: '🥗', exercise: '🏃', stretch: '🤸',
  breathe: '😮‍💨', energy: '⚡', sleep: '😴', allergy: '🤧', vitamin: '💊',
  muscle: '💪', weight: '⚖️', checkup: '🩺', eye: '👁️', head: '🧠', body: '🧍',
  health: '❤️', foot: '🦶', drug: '💊', arm: '💪', activity: '🏃',
  recipe: '📖', ingredient: '🥕', flavour: '👅', spicy: '🌶️', sweet: '🍬',
  sour: '🍋', bitter: '☕', salty: '🧂', dessert: '🍰', snack: '🍿',
  breakfast: '🍳', lunch: '🍱', dinner: '🍽️', menu: '📋', order: '📝',
  bill: '🧾', waiter: '🤵', chopsticks: '🥢', boiled: '🍲', fried: '🍳',
  roast: '🍖', steam: '♨️', delicious: '😋', vegetarian: '🥦', takeaway: '🥡',
  water: '💧', food: '🍚', eat: '🍽️', oil: '🫗',
  greet: '👋', introduce: '🤝', invite: '💌', gift: '🎁', celebrate: '🎉',
  party: '🎈', guest: '🙋', host: '🎤', polite: '🙇', rude: '😤', humour: '😄',
  chat: '💬', conversation: '💬', compliment: '👍', generous: '🎁', honest: '🤝',
  trust: '🤝', respect: '🙇', relationship: '💞', relative: '👪', wedding: '💒',
  anniversary: '🎂', farewell: '👋', hug: '🤗', promise: '🤙', refuse: '🙅',
  suggest: '💡', opinion: '💭', stranger: '🧑', friend: '👫', social: '👥',
  thank: '🙏', join: '🤝',
  turn: '↩️', car: '🚗', road: '🛣️', drive: '🚗', street: '🛣️', train: '🚆',
  bus: '🚌', bike: '🚲', ticket: '🎫', station: '🚉', airport: '✈️', traffic: '🚦',
  buy: '🛒', price: '🏷️', size: '📏', discount: '🏷️', brand: '🏷️', sale: '🏷️',
  cashier: '💳', bag: '👜', fit: '👕', shop: '🏪', store: '🏬', wallet: '👛',
  school: '🏫', student: '🧑‍🎓', group: '👥', question: '❓', room: '🚪',
  study: '📚', learn: '📖', art: '🎨', history: '🏛️', teacher: '👩‍🏫',
  education: '🎓', college: '🏫', course: '📘', class: '🏫', explain: '🗣️',
  building: '🏢', paper: '📄', project: '📁', teach: '👩‍🏫',
  child: '🧒', family: '👨‍👩‍👧', home: '🏠', mother: '👩', father: '👨',
  parent: '👫', wife: '👰', son: '👦',
  air: '🌬️', sunny: '☀️', cloudy: '☁️', rainy: '🌧️', snowy: '❄️',
  windy: '🌬️', foggy: '🌫️', humid: '💧', weather: '🌤️', rain: '🌧️',
  snow: '❄️', umbrella: '☂️',
  good: '👍', high: '⬆️', old: '👴', great: '🌟', big: '🐘', small: '🐜',
  young: '🧒', white: '⚪', best: '🏆', open: '🔓', low: '⬇️', strong: '💪',
  easy: '😌', kind: '💗', true: '✅', real: '✅', full: '🈵', special: '✨',
  try: '🔁', ask: '🙋', need: '❗', become: '🌱', mean: '💬', let: '🤲',
  begin: '🚦', start: '▶️', show: '👉', hear: '👂', play: '🎮', run: '🏃',
  believe: '🤔', hold: '🤲', bring: '🎁', happen: '🎲', sit: '🪑', stand: '🧍',
  lose: '📉', set: '⚙️', lead: '🧭', understand: '💡', follow: '👣',
  stop: '🛑', speak: '🗣️', add: '➕', grow: '🌱', walk: '🚶', win: '🏆',
  force: '💥', remember: '🧠', pull: '🪝', carry: '🎒', break: '💔', hit: '👊',
  produce: '🏭', off: '🔕', must: '❗', seem: '🤔',
  delighted: '😄', furious: '😡', nervous: '😰', relieved: '😌',
  disappointed: '😞', grateful: '🙏', jealous: '😒', embarrassed: '😳',
  confused: '😕', exhausted: '😵', cheerful: '😊', worried: '😟', calm: '😌',
  proud: '😤', upset: '😢', bored: '🥱', mood: '🙂', temper: '😤',
  stress: '😖', lonely: '🧍', satisfied: '😊', scared: '😨', hopeful: '🌱',
  sympathy: '🤗', eager: '🤩', feel: '💗', bad: '👎', love: '❤️'
}

const KID = ORDER.slice()

function posOf(meaning) {
  const m = /^([a-z]+\.(?:\s*\/\s*[a-z]+\.)*)\s*(.+)$/.exec(String(meaning || ''))
  if (!m) return { pos: '', zh: String(meaning || '') }
  return { pos: m[1].replace(/\s+/g, ' '), zh: m[2] }
}

function main() {
  const mod = require(path.join(root, 'utils', 'words.en.js'))
  const words = mod.words || []
  const byCat = {}
  words.forEach(function (w) {
    if (KID.indexOf(w.category) < 0) return
    if (!byCat[w.category]) byCat[w.category] = []
    const p = posOf(w.meaning)
    byCat[w.category].push({
      w: w.word,
      ipa: w.phonetic || '',
      pos: p.pos,
      zh: p.zh,
      ph: w.col || '',
      ex: w.example || '',
      exc: w.exampleCn || '',
      emoji: EMOJI[w.word] || ''
    })
  })

  const units = []
  ORDER.forEach(function (c) {
    const list = byCat[c] || []
    if (!list.length) return
    units.push({ name: c, emoji: UNIT_EMOJI[c] || '📘', words: list })
  })

  const total = units.reduce(function (a, u) { return a + u.words.length }, 0)
  const withPh = units.reduce(function (a, u) {
    return a + u.words.filter(function (w) { return w.ph }).length
  }, 0)

  const data = {
    built: new Date().toISOString(),
    source: 'utils/words.en.js',
    total: total,
    units: units
  }

  const tpl = fs.readFileSync(tplFile, 'utf8')
  const html = tpl
    .replace('__DATA__', JSON.stringify(data))
    .replace('__BUILT__', new Date().toISOString().slice(0, 19).replace('T', ' '))

  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(outFile, html)

  console.log('单元 ' + units.length + ' 个 / 词 ' + total + ' 个（带短语 ' + withPh + '）')
  console.log('输出 ' + path.relative(root, outFile).replace(/\\/g, '/') + '（' + Math.round(html.length / 1024) + 'KB）')
}

main()
