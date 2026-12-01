const theme = require('../../utils/theme')
const importParse = require('../../utils/import-parse')
const storage = require('../../utils/storage')
const pageTimers = require('../../utils/page-timers')
const nav = require('../../utils/nav')
const mic = require('../../utils/mic')
const asrImport = require('../../utils/asr-import')

Page({
  behaviors: [theme],
  data: {
    text: '',
    scene: '我的素材',
    sceneChips: [],      // S24-31：我的素材里用过的场景，点一下就填回去
    count: 0,
    delimName: '',       // S26-4：识别到的分隔符（竖线 / Tab / 逗号 / 分号 / 整行）
    preview: [],
    mine: [],            // 已保存的自建素材（可单条删除）
    dictRecording: false,
    dictBusy: false      // 开口导入：录音中 / 正在整理（第二十三轮 R23-3）
  },

  onShow() {
    this.syncTheme()
    this.refreshMine()
    // S24-31：恢复上次用的场景。只在用户还没输入过（text 为空）时回填，
    // 免得从别页回来把正在编辑的场景改掉。
    if (!this._sceneTouched) {
      const last = storage.getImportScene()
      if (last && last !== this.data.scene) this.setData({ scene: last })
    }
  },
  // 定时器登记（第十一轮）：导入成功后 600ms 弹结果窗
  later(fn, ms) { return pageTimers.later(this, fn, ms) },
  onHide() {
    // 开口导入（第二十三轮）：撕票 + 停录 + 掐请求，离页后一律不落地
    this._dictTicket = null
    this._dictBusyTicket = null
    if (this._recManager && this.data.dictRecording) { try { this._recManager.stop() } catch (e) {
      // 录音器可能已经自己停了：再 stop 一次会抛，忽略即可
    } }
    this.setData({ dictRecording: false, dictBusy: false })
    asrImport.abortAll()
    pageTimers.clear(this)
  },
  onUnload() { this.onHide() },

  refreshMine() {
    const mine = storage.getCustomItems(storage.getCurrentLang())
    // S24-31：把「我的素材」里用过的场景去重做成快捷标签 —— 老用户不用记自己上次怎么写的
    const seen = {}
    const sceneChips = []
    mine.forEach(function (it) {
      const sc = it && it.scene
      if (!sc || seen[sc]) return
      seen[sc] = true
      sceneChips.push(sc)
    })
    this.setData({ mine: mine, sceneChips: sceneChips.slice(0, 6) })
  },
  pickScene(e) {
    const v = e.currentTarget.dataset.scene
    if (!v) return
    this._sceneTouched = true
    this.setData({ scene: v })
    storage.setImportScene(v)
  },

  // ---------- 开口导入（第二十三轮 R23-3）----------
  // 拦截顺序与 speak 页一致，一个都不能换：
  //   1. 儿童模式闸（默认零上传的红线）
  //   2. 声纹授权（审核要求「取得同意后才能采集」）
  //   3. 麦克风权限
  dictTap() {
    if (this.data.dictRecording) { this.dictStop(); return }
    if (this.data.isKid) {
      wx.showToast({ title: '儿童版不录音，直接打字或粘贴', icon: 'none' })
      return
    }
    if (this.data.dictBusy) return
    if (!storage.getVoiceprintAgreed()) { this.askVoiceprint(); return }
    const that = this
    mic.check(function (ok) { if (ok) that._startDict() })
  },

  // 与 speak 页同款 modal：弹窗只做前情提示，真正的同意在协议页完成
  askVoiceprint() {
    wx.showModal({
      title: '录音前需要你的同意',
      content: '「说完再导入」会采集你的声音，用于转写和整理成素材行。详情见《声纹授权协议》，同意后才会开始录音。',
      confirmText: '看协议',
      cancelText: '先不用',
      success(res) {
        if (res.confirm) wx.navigateTo({ url: '/pages/voiceprint/voiceprint?from=record' })
      }
    })
  },

  _ensureRecorder() {
    if (this._recManager) return this._recManager
    const that = this
    // wx.getRecorderManager() 是全局单例，speak 页的 onStop 回调此时也在注册表里；
    // 但它的会话票是 null（我们没经过它的 _openRecSession），会整段忽略，两边不串档。
    this._recManager = wx.getRecorderManager()
    this._recManager.onStop(res => {
      const ticket = that._dictTicket
      that._dictTicket = null
      if (!ticket) return                        // 离页/取消后的音频没人认领
      that._dictBusyTicket = ticket              // 在途请求的归属票（onHide 置 null 即作废）
      that.setData({ dictRecording: false, dictBusy: true })
      that._doDictate(res && res.tempFilePath, ticket)
    })
    this._recManager.onError(() => {
      that._dictTicket = null
      that.setData({ dictRecording: false, dictBusy: false })
      mic.guide && mic.guide()
    })
    return this._recManager
  },

  _startDict() {
    this._ensureRecorder()
    this._dictTicket = (this._dictTicket || 0) + 1
    this.setData({ dictRecording: true })
    // 与跟读同款参数：16kHz 单声道 mp3，60 秒封顶（≈200KB，在 DC_MAX_B64 之内）
    this._recManager.start({ duration: 60000, format: 'mp3', sampleRate: 16000, numberOfChannels: 1 })
  },

  dictStop() {
    if (this._recManager && this.data.dictRecording) {
      try { this._recManager.stop() } catch (e) {
        this._dictTicket = null
        this.setData({ dictRecording: false })
      }
    }
  },

  _doDictate(filePath, ticket) {
    const that = this
    asrImport.dictate({ filePath: filePath, lang: storage.getCurrentLang() }).then(res => {
      // 票还在才写回：离页（onHide 撕票 + abortAll）后的迟到响应整段忽略
      if (that._dictBusyTicket !== ticket) return
      that._dictBusyTicket = null
      if (!res || !res.ok) {
        that.setData({ dictBusy: false })
        wx.showToast({ title: (res && res.message) || '没听清，再试一次', icon: 'none', duration: 2600 })
        return
      }
      // 追加进现有 textarea：用户可以先编辑再点「导入素材」——
      // 判重、CUSTOM_MAX 上限、S22-15「立即练习」跳转全部复用现有 save()
      const base = String(that.data.text || '').replace(/\s+$/, '')
      const merged = base ? base + '\n' + res.lines.join('\n') : res.lines.join('\n')
      that.updatePreview(merged)
      that.setData({ dictBusy: false })
      wx.showToast({ title: `听到 ${res.lines.length} 句，确认后点「导入素材」`, icon: 'none', duration: 2600 })
    })
  },

  // 以前只有「添加」没有「删除」：导入错一条就再也去不掉（storage.removeCustomItem 一直没接 UI）
  removeOne(e) {
    const that = this
    const id = e.currentTarget.dataset.id
    wx.showModal({
      title: '删除这条素材？',
      content: '删掉后不能再恢复（已产生的跟读记录保留）。',
      confirmText: '删除',
      confirmColor: '#E24A4A',
      success(res) {
        if (!res.confirm) return
        storage.removeCustomItem(id)
        that.refreshMine()
        wx.showToast({ title: '已删除', icon: 'success' })
      }
    })
  },

  // 一键清空当前语种的全部素材（第十六轮）：上限 300 条，导错一整批时一条条删要点 300 次。
  // 只清这个语种，别的语种的素材保留；确认弹窗里把条数写清楚。
  clearMine() {
    const that = this
    const n = this.data.mine.length
    if (!n) return
    wx.showModal({
      title: '清空我的素材？',
      content: `会删掉当前语种的全部 ${n} 条自建素材，删掉后不能再恢复（已产生的跟读记录保留）。`,
      confirmText: '全部清空',
      confirmColor: '#E24A4A',
      success(res) {
        if (!res.confirm) return
        const removed = storage.clearCustomItems(storage.getCurrentLang())
        that.refreshMine()
        wx.showToast({ title: `已清空 ${removed} 条`, icon: 'none' })
      }
    })
  },

  onTextInput(e) { this.updatePreview(e.detail.value) },
  onSceneInput(e) {
    this._sceneTouched = true
    this.setData({ scene: e.detail.value })
    storage.setImportScene(e.detail.value)
  },

  updatePreview(text) {
    // S26-4：以前只认「英文|中文」，Excel 复制过来的 Tab / 逗号会让整行变成一个词。
    // 现在先嗅探分隔符（竖线 / Tab / 分号 / 逗号），再按它切。
    const r = importParse.parse(text)
    this.setData({
      text: text,
      count: r.total,
      delimName: importParse.nameOf(r.delimiter),
      preview: r.items.slice(0, 20)
    })
  },

  save() {
    const that = this
    if (!this.data.count) {
      wx.showToast({ title: '请先输入素材内容', icon: 'none' })
      return
    }
    // S26-4：和预览用同一套解析，避免「预览看到 3 条、存进去却是 3 个怪词」
    const items = importParse.parse(this.data.text).items.map(function (x) {
      return { text: x.text, cn: x.cn, scene: that.data.scene }
    })
    const lang = storage.getCurrentLang()
    // addCustomItems 现在返回 { added, skipped, capped }（第十四轮）：
    // 以前按 id 判重永远判不出重复，同一份内容导入两次会存两条；也没有上限。
    // 三个数字都要如实报出来，否则「已导入 N 条」会和用户实际看到的条数对不上。
    const r = storage.addCustomItems(items.map(x => Object.assign(x, { lang: lang })))
    const added = r.added
    const tail = []
    if (r.skipped) tail.push(`跳过 ${r.skipped} 条重复`)
    if (r.capped) tail.push(`${r.capped} 条超出上限（最多 ${storage.CUSTOM_MAX} 条）`)
    const note = tail.length ? '，' + tail.join('，') : ''
    wx.showToast({ title: added ? `已导入 ${added} 条` : '没有新增内容', icon: 'none' })
    this.later(() => {
      const that = this
      wx.showModal({
        title: added ? '导入成功' : '没有新增内容',
        content: added
          ? `已添加 ${added} 条到「自建」跟读素材${note}。现在就去练一练吧。`
          : `这次没有新内容${note}。`,
        // S22-15：成功后给「立即练习」直达自建轨，取消仍按原样返回。
        cancelText: added ? '以后再说' : undefined,
        confirmText: added ? '立即练习' : '知道了',
        showCancel: !!added,
        success(res) {
          if (added && res.confirm) {
            nav.go('/pages/speak/speak', { source: 'custom', lang: lang })
          } else {
            wx.navigateBack()
          }
        }
      })
    }, 600)
  },

  clear() {
    this.setData({ text: '', count: 0, preview: [] })
  },
  // 第二十五轮 S25-2：右上角「···」里的「转发」只认 onShareAppMessage ——
  // 以前这个页面没写，转发入口是灰的，用户想分享时没有任何出口。
  onShareAppMessage() {
    return { title: '把你的单词表导进「语伴」，一行一个词就能练', path: '/pages/import/import' }
  },
})
