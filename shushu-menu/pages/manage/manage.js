const store = require('../../utils/store');

Page({
  data: {
    categories: [],
    groups: [],
    showCategoryModal: false,
    newCategoryName: '',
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
    const categories = store.getCategories();
    const dishes = store.getDishes();
    const groups = categories.map((cat) => ({
      category: cat,
      dishes: dishes.filter((d) => d.category === cat),
    })).filter((g) => g.dishes.length);

    const orphan = dishes.filter((d) => !categories.includes(d.category));
    if (orphan.length) groups.push({ category: '未分类', dishes: orphan });

    this.setData({ categories, groups });
  },

  goAdd() {
    wx.navigateTo({ url: '/pages/dish-edit/dish-edit' });
  },

  goEdit(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/dish-edit/dish-edit?id=${id}` });
  },

  toggleSale(e) {
    const id = e.currentTarget.dataset.id;
    const next = store.toggleDishSale(id);
    this.refresh();
    wx.showToast({ title: next ? '已上架' : '已下架', icon: 'none' });
  },

  deleteDish(e) {
    const id = e.currentTarget.dataset.id;
    const name = e.currentTarget.dataset.name;
    wx.showModal({
      title: '删除菜品',
      content: `确定删除「${name}」吗？`,
      confirmColor: '#e8543f',
      success: (res) => {
        if (res.confirm) {
          store.removeDish(id);
          this.refresh();
          wx.showToast({ title: '已删除', icon: 'none' });
        }
      },
    });
  },

  showCategoryModal() {
    this.setData({ showCategoryModal: true, newCategoryName: '' });
  },

  closeCategoryModal() {
    this.setData({ showCategoryModal: false });
  },

  onCategoryInput(e) {
    this.setData({ newCategoryName: e.detail.value });
  },

  addCategory() {
    const name = this.data.newCategoryName.trim();
    const res = store.addCategory(name);
    if (!res.ok) {
      wx.showToast({ title: res.msg, icon: 'none' });
      return;
    }
    this.setData({ showCategoryModal: false, categories: res.list });
    wx.showToast({ title: '分类已添加', icon: 'none' });
  },

  deleteCategory(e) {
    const name = e.currentTarget.dataset.name;
    wx.showModal({
      title: '删除分类',
      content: `删除「${name}」分类不会影响菜品。`,
      success: (res) => {
        if (res.confirm) {
          const r = store.removeCategory(name);
          if (!r.ok) {
            wx.showToast({ title: r.msg, icon: 'none' });
          } else {
            this.refresh();
            wx.showToast({ title: '已删除', icon: 'none' });
          }
        }
      },
    });
  },

  goPromo() {
    wx.switchTab({ url: '/pages/promo/promo' });
  },

  goSettings() {
    wx.navigateTo({ url: '/pages/settings/settings' });
  },
});
