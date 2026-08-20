const store = require('../../utils/store');

const TYPE_LABEL = {
  fullReduce: '满减',
  discount: '整单折扣',
  coupon: '优惠券',
  secondHalf: '第二份半价',
  claim: '限量领券',
};

Page({
  data: {
    isOwner: false, // 商家模式（已解锁 CDK）才显示发放管理；否则显示可领券
    promos: [],
    typeLabel: TYPE_LABEL,
    claims: [], // 顾客模式：可领取的限量券
  },

  onShow() {
    this.refresh();
  },

  onPullDownRefresh() {
    this.refresh();
    wx.stopPullDownRefresh();
  },

  refresh() {
    const isOwner = store.isAdminUnlocked();
    if (isOwner) {
      // 商家：优惠发放管理
      store.pruneExpiredPromos();
      this.setData({ isOwner, promos: store.getPromos() });
    } else {
      // 顾客：可领取的优惠券
      this.setData({ isOwner, claims: store.getClaimCouponsView() });
    }
  },

  claim(e) {
    const id = e.currentTarget.dataset.id;
    const res = store.claimLimitedCoupon(id);
    wx.showToast({ title: res.ok ? '领取成功' : res.msg, icon: res.ok ? 'success' : 'none' });
    if (res.ok) this.refresh();
  },

  goAdd() {
    wx.navigateTo({ url: '/pages/promo-edit/promo-edit' });
  },

  goCodes() {
    wx.navigateTo({ url: '/pages/codes/codes' });
  },

  goEdit(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/promo-edit/promo-edit?id=${id}` });
  },

  togglePromo(e) {
    const id = e.currentTarget.dataset.id;
    // 用 switch 传来的目标值，而不是取反，避免快速点击时数据和 UI 不一致
    const target = e.detail.value;
    const res = store.setPromoEnabled(id, target);
    this.refresh();
    wx.showToast({
      title: res.ok ? (res.enabled ? '已启用' : '已停用') : res.msg,
      icon: 'none',
    });
  },

  deletePromo(e) {
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name;
    wx.showModal({
      title: '删除优惠',
      content: `确定删除「${name}」吗？`,
      confirmColor: '#e8543f',
      success: (res) => {
        if (res.confirm) {
          store.removePromo(id);
          this.refresh();
          wx.showToast({ title: '已删除', icon: 'none' });
        }
      },
    });
  },
});
