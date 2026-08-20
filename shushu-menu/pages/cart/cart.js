const store = require('../../utils/store');
const price = require('../../utils/price');
const pay = require('../../utils/pay');

Page({
  data: {
    bill: null,
    selectedCouponId: '',
    remark: '',
    couponOpened: false,
    submitting: false,
  },

  onLoad() {
    this.refresh();
  },

  onShow() {
    this.refresh();
  },

  refresh() {
    let couponId = this.data.selectedCouponId;
    let bill = price.computeBill({ selectedCouponId: couponId });

    // 减菜后已选券可能不再满门槛：取消该券并重算一次（不递归，最多算两遍）
    if (couponId && !bill.availableCoupons.find((c) => c.id === couponId && c.usable)) {
      couponId = '';
      bill = price.computeBill({ selectedCouponId: '' });
      wx.showToast({ title: '金额变化，已取消优惠券', icon: 'none' });
    }

    this.setData({ bill, selectedCouponId: couponId });
  },

  toggleCouponPanel() {
    this.setData({ couponOpened: !this.data.couponOpened });
  },

  selectCoupon(e) {
    const id = e.currentTarget.dataset.id;
    const coupon = (this.data.bill.availableCoupons || []).find((c) => c.id === id);

    // 不可用的券直接拦住并说明原因，别让用户点了没反应
    if (coupon && !coupon.usable) {
      wx.showToast({ title: coupon.hint, icon: 'none' });
      return;
    }

    const next = this.data.selectedCouponId === id ? '' : id;
    this.setData({ selectedCouponId: next, couponOpened: false });
    this.refresh();
  },

  bumpQty(e) {
    const id = e.currentTarget.dataset.id;
    const delta = Number(e.currentTarget.dataset.delta) || 0;
    store.bumpCart(id, delta);
    this.refresh();
  },

  setQty(e) {
    const id = e.currentTarget.dataset.id;
    const v = Number(e.detail.value);
    if (Number.isFinite(v)) store.setCartQty(id, v);
    this.refresh();
  },

  onRemarkInput(e) {
    this.setData({ remark: e.detail.value });
  },

  submitOrder() {
    const { bill } = this.data;
    if (this.data.submitting) return;
    if (!bill || bill.isEmpty) {
      wx.showToast({ title: '购物车是空的', icon: 'none' });
      return;
    }
    if (!bill.reachMinOrder) {
      wx.showToast({ title: `满 ¥${bill.minOrderText} 起送`, icon: 'none' });
      return;
    }

    // 1) 先落一笔「未支付」订单
    const order = store.addOrder(bill, this.data.remark);

    // 2) 走支付（mock 或真实微信支付，见 utils/pay.js）
    this.setData({ submitting: true });
    wx.showLoading({ title: '正在支付…', mask: true });

    pay.pay(order)
      .then((res) => {
        wx.hideLoading();
        this.setData({ submitting: false });
        if (res.ok) {
          wx.showToast({ title: '支付成功', icon: 'success' });
          // 跳转到订单状态页，展示取餐号与制作进度
          setTimeout(() => {
            wx.redirectTo({ url: `/pages/order-status/order-status?id=${order.id}` });
          }, 500);
        } else {
          wx.showModal({
            title: '支付未完成',
            content: res.msg || '请重试',
            showCancel: false,
          });
        }
      })
      .catch(() => {
        wx.hideLoading();
        this.setData({ submitting: false });
        wx.showToast({ title: '支付失败，请重试', icon: 'none' });
      });
  },

  onUnload() {
    // 返回点菜页时，点菜页 onShow 会刷新
  },
});
