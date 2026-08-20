const store = require('../../utils/store');
const { toYuan } = require('../../utils/price');
const pay = require('../../utils/pay');

Page({
  data: {
    todayTotal: '0.00',
    todayCount: 0,
    todayDiscount: '0.00',
    allTotal: '0.00',
    allCount: 0,
    orders: [],
  },

  onLoad() {
    if (!store.requireAdminUnlock()) return;
    this.refresh();
  },

  onShow() {
    if (!store.requireAdminUnlock()) return;
    this.refresh();
  },

  onPullDownRefresh() {
    this.refresh();
    wx.stopPullDownRefresh();
  },

  refresh() {
    const orders = store.getOrders().map((o) => {
      const paid = o.status === 'paid';
      const refunded = o.status === 'refunded';
      const phase = o.phase || 'pending';
      return {
        ...o,
        paid,
        refunded,
        statusText: refunded ? '已退款' : paid ? '已支付' : '未支付',
        payText: o.payMethod === 'wechat' ? '微信支付' : o.payMethod === 'mock' ? '模拟支付' : '未支付',
        phaseText: store.PHASE_TEXT[phase] || '待接单',
        nextAction: phase === 'pending' ? '接单' : phase === 'making' ? '出餐' : phase === 'ready' ? '完成' : '',
      };
    });
    const todayStr = store.formatDate(new Date());
    const todayOrders = orders.filter((o) => o.dateStr === todayStr);
    // 营收只统计已支付订单，避免未支付订单计入收入
    const todayPaid = todayOrders.filter((o) => o.paid);
    const allPaid = orders.filter((o) => o.paid);

    const sumCents = (arr, key) => arr.reduce((s, o) => s + (Number(o[key]) || 0), 0);

    this.setData({
      orders,
      todayCount: todayOrders.length,
      todayTotal: toYuan(sumCents(todayPaid, 'payable')),
      todayDiscount: toYuan(sumCents(todayOrders, 'totalDiscount')),
      allCount: orders.length,
      allTotal: toYuan(sumCents(allPaid, 'payable')),
    });
  },

  deleteOrder(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '删除订单',
      content: '删除后无法恢复，确定吗？',
      confirmColor: '#e8543f',
      success: (res) => {
        if (res.confirm) {
          store.removeOrder(id);
          this.refresh();
          wx.showToast({ title: '已删除', icon: 'none' });
        }
      },
    });
  },

  advancePhase(e) {
    const id = e.currentTarget.dataset.id;
    const r = store.advanceOrderPhase(id);
    if (!r.ok) {
      wx.showToast({ title: r.msg, icon: 'none' });
      return;
    }
    this.refresh();
    wx.showToast({ title: '已更新状态', icon: 'none' });
  },

  refund(e) {
    const id = e.currentTarget.dataset.id;
    const order = store.getOrders().find((o) => o.id === id);
    if (!order) return;
    wx.showModal({
      title: '确认退款',
      content: '将全额退款给顾客，确定吗？',
      confirmColor: '#e8543f',
      success: async (res) => {
        if (!res.confirm) return;

        // 真实微信支付模式下，先调用后端发起退款
        if (store.getSettings().payMode === 'wechat') {
          wx.showLoading({ title: '退款中…', mask: true });
          const pr = await pay.refund(order.no, Math.round(order.payable * 100), '商家退款');
          wx.hideLoading();
          if (!pr.ok) {
            wx.showToast({ title: pr.msg, icon: 'none' });
            return;
          }
        }

        const r = store.refundOrder(id, '商家操作退款');
        this.refresh();
        wx.showToast({ title: r.ok ? '已退款' : r.msg, icon: r.ok ? 'success' : 'none' });
      },
    });
  },

  resetDemo() {
    wx.showModal({
      title: '重置数据',
      content: '所有菜品、优惠、订单都会恢复为演示数据，确定吗？',
      confirmColor: '#e8543f',
      success: (res) => {
        if (res.confirm) {
          store.resetAll();
          this.refresh();
          wx.showToast({ title: '已重置', icon: 'none' });
        }
      },
    });
  },
});
