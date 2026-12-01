const theme = require('../../utils/theme')
const profile = require('../../utils/profile')
const storage = require('../../utils/storage')
const shareCopy = require('../../utils/share-copy')

Page({
  behaviors: [theme],
  data: { myName: '我', inviteTitle: '', inviteDesc: '' },
  onShow() {
    this.syncTheme()
    const p = profile.currentProfile() || { name: '我' }
    this.setData({
      myName: p.name,
      inviteTitle: shareCopy.title({ lang: storage.getCurrentLang() }),
      inviteDesc: shareCopy.invite({ lang: storage.getCurrentLang(), name: p.name })
    })
  },
  onShareAppMessage() {
    return {
      title: this.data.inviteTitle,
      path: '/pages/index/index'
      // 第二十七轮：这里原来留了一个空的图片字段（等于没配）。空字符串不会报错，但也没有图，
      // 转发出去是页面顶部随机截图 —— 与其留个假的配置位，不如删掉，等有分享图再补真的。
    }
  },
  copyInvite() {
    wx.setClipboardData({
      data: this.data.inviteDesc + '\n小程序搜索「语伴」或从我分享的卡片点进来即可。',
      success() { wx.showToast({ title: '邀请文案已复制', icon: 'success' }) }
    })
  }
})
