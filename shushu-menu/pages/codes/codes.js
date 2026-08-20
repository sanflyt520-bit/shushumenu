const store = require('../../utils/store');

Page({
  data: {
    form: {
      name: '',
      threshold: '',
      amount: '',
      count: '',
      validUntil: '',
    },
    batches: [],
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
    const batches = store.getCodeBatches().map((b) => {
      const used = (b.codes || []).filter((c) => c.usedBy).length;
      return {
        id: b.id,
        name: b.name,
        thresholdText: (b.threshold || 0).toFixed(2),
        amountText: (b.amount || 0).toFixed(2),
        enabled: b.enabled,
        validUntil: b.validUntil || '',
        codes: (b.codes || []).map((c) => ({
          code: c.code,
          used: !!c.usedBy,
          usedBy: c.usedBy,
        })),
        total: (b.codes || []).length,
        used,
      };
    });
    this.setData({ batches });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`form.${field}`]: e.detail.value });
  },

  onDateChange(e) {
    this.setData({ 'form.validUntil': e.detail.value });
  },

  create() {
    const f = this.data.form;
    if (!f.name.trim()) return wx.showToast({ title: '请填写活动名称', icon: 'none' });
    if (!(Number(f.amount) > 0)) return wx.showToast({ title: '请填写面额', icon: 'none' });
    if (!(Number(f.count) > 0)) return wx.showToast({ title: '请填写生成份数', icon: 'none' });

    const res = store.createCodeBatch({
      name: f.name,
      threshold: f.threshold,
      amount: f.amount,
      count: f.count,
      validUntil: f.validUntil,
    });
    if (!res.ok) return wx.showToast({ title: res.msg || '生成失败', icon: 'none' });

    this.setData({ form: { name: '', threshold: '', amount: '', count: '', validUntil: '' } });
    this.refresh();
    wx.showToast({ title: `已生成 ${res.promo.codes.length} 个码`, icon: 'success' });
  },

  copyCode(e) {
    const code = e.currentTarget.dataset.code;
    wx.setClipboardData({ data: code, success: () => wx.showToast({ title: '已复制', icon: 'none' }) });
  },

  copyAll(e) {
    const id = e.currentTarget.dataset.id;
    const batch = this.data.batches.find((b) => b.id === id);
    if (!batch) return;
    const text = batch.codes.map((c) => c.code).join('\n');
    wx.setClipboardData({ data: text, success: () => wx.showToast({ title: '已复制全部码', icon: 'none' }) });
  },

  toggleBatch(e) {
    const id = e.currentTarget.dataset.id;
    const target = e.detail.value;
    const res = store.setPromoEnabled(id, target);
    this.refresh();
    wx.showToast({ title: res.ok ? (res.enabled ? '已启用' : '已停用') : res.msg, icon: 'none' });
  },

  deleteBatch(e) {
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name;
    wx.showModal({
      title: '删除兑换码活动',
      content: `确定删除「${name}」吗？已发出的码将全部失效。`,
      confirmColor: '#e8543f',
      success: (r) => {
        if (r.confirm) {
          store.removePromo(id);
          this.refresh();
          wx.showToast({ title: '已删除', icon: 'none' });
        }
      },
    });
  },
});
