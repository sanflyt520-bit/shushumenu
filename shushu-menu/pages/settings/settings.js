const store = require('../../utils/store');

Page({
  data: {
    settings: {},
  },

  onLoad() {
    this.setData({ settings: store.getSettings() });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`settings.${field}`]: e.detail.value });
  },

  onSwitch(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`settings.${field}`]: e.detail.value });
  },

  onModeChange(e) {
    // switch 给的是布尔值，必须转成 price.js 认识的 'stack' / 'best'
    this.setData({ 'settings.fullReduceMode': e.detail.value ? 'stack' : 'best' });
  },

  onPayModeChange(e) {
    // 开 = 真实微信支付，关 = 本地模拟支付
    this.setData({ 'settings.payMode': e.detail.value ? 'wechat' : 'mock' });
  },

  save() {
    store.saveSettings({
      shopName: this.data.settings.shopName,
      slogan: this.data.settings.slogan,
      memberMode: !!this.data.settings.memberMode,
      packFee: Number(this.data.settings.packFee) || 0,
      fullReduceMode: this.data.settings.fullReduceMode === 'stack' ? 'stack' : 'best',
      minOrder: Number(this.data.settings.minOrder) || 0,
      adminCode: (this.data.settings.adminCode || '').trim().toUpperCase() || 'SHUSHUADMIN',
      payMode: this.data.settings.payMode === 'wechat' ? 'wechat' : 'mock',
      payBaseUrl: (this.data.settings.payBaseUrl || '').trim(),
    });
    wx.showToast({ title: '保存成功', icon: 'success' });
    setTimeout(() => wx.navigateBack(), 800);
  },
});
