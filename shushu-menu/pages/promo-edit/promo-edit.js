const store = require('../../utils/store');

const TYPES = [
  { value: 'fullReduce', label: '满减' },
  { value: 'discount', label: '整单折扣' },
  { value: 'coupon', label: '优惠券' },
  { value: 'secondHalf', label: '第二份半价' },
  { value: 'claim', label: '限量领券' },
];

Page({
  data: {
    id: '',
    types: TYPES,
    typeIndex: 0,
    promo: {
      type: 'fullReduce',
      name: '',
      threshold: '',
      amount: '',
      rate: '',
      total: '',
      perUserLimit: '1',
      validUntil: '',
      scope: [], // secondHalf 指定菜品
    },
    dishes: [],
    selectedScope: [],
  },

  onLoad(options) {
    if (!store.requireAdminUnlock()) return;
    const dishes = store.getDishes();
    this.setData({ dishes });

    if (options.id) {
      const raw = store.getPromo(options.id);
      if (raw) {
        const idx = TYPES.findIndex((t) => t.value === raw.type);
        this.setData({
          id: raw.id,
          typeIndex: idx >= 0 ? idx : 0,
          promo: {
            type: raw.type,
            name: raw.name,
            threshold: raw.threshold ? String(raw.threshold) : '',
            amount: raw.amount ? String(raw.amount) : '',
            rate: raw.rate != null && raw.rate !== 1 ? String(Math.round(raw.rate * 100)) : '',
            total: raw.total ? String(raw.total) : '',
            perUserLimit: raw.perUserLimit ? String(raw.perUserLimit) : '1',
            validUntil: raw.validUntil || '',
            scope: raw.scope || [],
          },
          selectedScope: raw.scope || [],
        });
      }
    }
  },

  onTypeChange(e) {
    const idx = Number(e.detail.value);
    this.setData({
      typeIndex: idx,
      'promo.type': TYPES[idx].value,
    });
  },

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [`promo.${field}`]: e.detail.value });
  },

  onDateChange(e) {
    this.setData({ 'promo.validUntil': e.detail.value });
  },

  clearDate() {
    this.setData({ 'promo.validUntil': '' });
  },

  toggleScope(e) {
    const id = e.currentTarget.dataset.id;
    const set = new Set(this.data.selectedScope);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    const arr = Array.from(set);
    this.setData({ selectedScope: arr, 'promo.scope': arr });
  },

  save() {
    const type = this.data.promo.type;
    const payload = {
      id: this.data.id,
      type,
      name: this.data.promo.name,
      threshold: this.data.promo.threshold,
      amount: this.data.promo.amount,
      rate: type === 'discount' ? Number(this.data.promo.rate) / 100 : 1,
      total: type === 'claim' ? this.data.promo.total : 0,
      perUserLimit: type === 'claim' ? this.data.promo.perUserLimit : 1,
      validUntil: this.data.promo.validUntil,
      scope: type === 'secondHalf' ? this.data.selectedScope : [],
    };

    const res = store.upsertPromo(payload);
    if (!res.ok) {
      wx.showToast({ title: res.msg, icon: 'none' });
      return;
    }

    wx.showToast({ title: '保存成功', icon: 'success' });
    setTimeout(() => wx.navigateBack(), 800);
  },
});
