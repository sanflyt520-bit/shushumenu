const store = require('../../utils/store');

const PHASE_ORDER = ['pending', 'making', 'ready', 'done'];

Page({
  data: {
    order: null,
    phaseText: '',
    phaseIndex: 0,
    statusText: '',
  },

  onLoad(options) {
    this._id = options.id;
    this.refresh();
  },

  onShow() {
    // 商家端推进状态后返回本页，实时刷新
    this.refresh();
  },

  refresh() {
    const o = store.getOrders().find((x) => x.id === this._id);
    if (!o) {
      wx.showToast({ title: '订单不存在', icon: 'none' });
      return;
    }
    const phaseIndex = Math.max(0, PHASE_ORDER.indexOf(o.phase || 'pending'));
    this.setData({
      order: o,
      phaseText: store.PHASE_TEXT[o.phase] || '待接单',
      phaseIndex,
      statusText:
        o.status === 'paid' ? '已支付' : o.status === 'refunded' ? '已退款' : '未支付',
    });
  },
});
