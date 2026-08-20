const store = require('../../utils/store');

Page({
  data: {
    orders: [],
  },

  onShow() {
    this.refresh();
  },

  refresh() {
    const orders = store.getOrders().map((o) => {
      const paid = o.status === 'paid';
      const refunded = o.status === 'refunded';
      return {
        id: o.id,
        no: o.no,
        pickupNo: o.pickupNo,
        dateStr: o.dateStr,
        timeStr: o.timeStr,
        payableText: o.payableText,
        totalDiscountText: o.totalDiscountText,
        qty: o.qty,
        paid,
        refunded,
        statusText: refunded ? '已退款' : paid ? '已支付' : '未支付',
        phaseText: paid ? (store.PHASE_TEXT[o.phase] || '待接单') : '',
        lineSummary: (o.lines || [])
          .map((l) => `${l.name}×${l.qty}`)
          .join('、'),
      };
    });
    this.setData({ orders });
  },

  goStatus(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/order-status/order-status?id=${id}` });
  },
});
