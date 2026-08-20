const store = require('../../utils/store');

Page({
  data: {
    code: '',
    redeemed: [],
  },

  onShow() {
    this.refresh();
  },

  refresh() {
    const redeemed = store.getWallet().codes.map((c) => ({
      code: c.code,
      name: c.name,
      amountText: Number(c.amount || 0).toFixed(2),
      thresholdText: Number(c.threshold || 0).toFixed(2),
    }));
    this.setData({ redeemed });
  },

  onInput(e) {
    this.setData({ code: e.detail.value });
  },

  doRedeem() {
    const code = (this.data.code || '').trim();
    if (!code) return wx.showToast({ title: '请输入兑换码', icon: 'none' });

    // 优先判断是否为商家后台 CDK
    const adminRes = store.verifyAdminCode(code);
    if (adminRes.ok) {
      this.setData({ code: '' });
      wx.showModal({
        title: '商家后台已解锁',
        content: '是否立即进入商家后台（菜品 / 优惠 / 账单 / 设置）？',
        confirmText: '进入后台',
        cancelText: '稍后再说',
        success: (r) => {
          if (r.confirm) wx.switchTab({ url: '/pages/manage/manage' });
          else wx.showToast({ title: adminRes.msg, icon: 'success' });
        },
      });
      return;
    }

    const res = store.redeemCode(code);
    wx.showToast({ title: res.ok ? '兑换成功' : res.msg, icon: res.ok ? 'success' : 'none' });
    if (res.ok) {
      this.setData({ code: '' });
      this.refresh();
    }
  },
});
