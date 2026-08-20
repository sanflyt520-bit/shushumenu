const store = require('../../utils/store');

Page({
  data: {
    list: [],
  },

  onShow() {
    this.refresh();
  },

  onPullDownRefresh() {
    this.refresh();
    wx.stopPullDownRefresh();
  },

  refresh() {
    this.setData({ list: store.getClaimCouponsView() });
  },

  claim(e) {
    const id = e.currentTarget.dataset.id;
    const res = store.claimLimitedCoupon(id);
    wx.showToast({ title: res.ok ? '领取成功' : res.msg, icon: res.ok ? 'success' : 'none' });
    if (res.ok) this.refresh();
  },
});
