const store = require('../../utils/store');
const price = require('../../utils/price');

const app = getApp();

Page({
  data: {
    shopName: '',
    slogan: '',
    memberMode: false,
    isMember: false,
    showJoinModal: false,
    joinNickname: '',
    joinPhone: '',
    categories: [],
    activeIndex: 0,
    toView: '',
    groups: [],
    cart: {},
    bill: null,
    loading: true,
    sectionTops: [],
  },

  onLoad() {
    this.refreshData();
  },

  onShow() {
    // 从管理页返回时，可能菜品/分类有变化；从设置页返回时会员模式有变化
    this.refreshData();
  },

  onPullDownRefresh() {
    this.refreshData();
    wx.stopPullDownRefresh();
  },

  refreshData() {
    const settings = store.getSettings();
    const dishes = store.getDishes().map((d) => {
      const pv = price.dishPriceView(d, settings);
      return Object.assign({}, d, {
        _priceText: pv.priceText,
        _originText: pv.originText,
        _hasCut: pv.hasCut,
        _saveText: pv.saveText,
        _cutLabel: pv.cutLabel,
        _normalText: pv.normalText,
        _memberText: pv.memberText,
      });
    });
    const cart = store.getCart();
    const categories = store.getCategories();

    const groups = categories
      .map((cat) => ({
        category: cat,
        dishes: dishes.filter((d) => d.category === cat && d.onSale),
      }))
      .filter((g) => g.dishes.length);

    // 万一有菜品的分类已被删除，也要显示出来，不然菜品会凭空消失
    const orphan = dishes.filter((d) => d.onSale && categories.indexOf(d.category) < 0);
    if (orphan.length) groups.push({ category: '其他', dishes: orphan });

    // 锚点 id 用索引，避免中文 id 在 scroll-into-view 里失效
    groups.forEach((g, i) => {
      g.idx = i;
    });

    const bill = price.computeBill();
    const activeIndex = Math.min(this.data.activeIndex, Math.max(0, groups.length - 1));

    this.setData(
      {
        shopName: settings.shopName,
        slogan: settings.slogan,
        memberMode: settings.memberMode,
        isMember: store.isMember(),
        categories: groups.map((g) => g.category),
        activeIndex,
        groups,
        cart,
        bill,
        loading: false,
      },
      // 必须等渲染完成再量高度，否则拿到的是上一次的布局
      () => this.querySectionTops()
    );
  },

  querySectionTops() {
    wx.createSelectorQuery()
      .in(this)
      .select('.menu-list')
      .boundingClientRect()
      .select('.menu-list')
      .scrollOffset()
      .selectAll('.menu-section')
      .boundingClientRect()
      .exec((res) => {
        const listRect = res[0];
        const scroll = res[1];
        const sections = res[2];
        if (!listRect || !scroll || !sections || !sections.length) return;

        // boundingClientRect 是相对视口的，要加回当前滚动量才是内容内的绝对偏移
        const tops = sections.map((r) => ({
          idx: Number(r.dataset.idx),
          top: r.top - listRect.top + scroll.scrollTop,
        }));
        this.setData({ sectionTops: tops });
      });
  },

  tapCategory(e) {
    const idx = Number(e.currentTarget.dataset.idx);
    // 先清空再赋值，否则重复点同一分类时 scroll-into-view 值未变化不会触发滚动
    this.setData({ activeIndex: idx, toView: '' }, () => {
      this.setData({ toView: `sec-${idx}` });
    });
  },

  onScroll(e) {
    const scrollTop = e.detail.scrollTop;
    const tops = this.data.sectionTops;
    if (!tops.length) return;

    let active = tops[0].idx;
    for (let i = 0; i < tops.length; i++) {
      if (scrollTop >= tops[i].top - 20) active = tops[i].idx;
      else break;
    }
    if (active !== this.data.activeIndex) {
      // 只更新高亮，不要回写 toView，否则会和用户手动滚动打架
      this.setData({ activeIndex: active });
    }
  },

  bumpQty(e) {
    const id = e.currentTarget.dataset.id;
    const delta = Number(e.currentTarget.dataset.delta) || 0;
    store.bumpCart(id, delta);
    this.setCartData();
  },

  inputQty(e) {
    const id = e.currentTarget.dataset.id;
    const v = Number(e.detail.value);
    if (Number.isFinite(v)) store.setCartQty(id, v);
    this.setCartData();
  },

  setCartData() {
    this.setData({
      cart: store.getCart(),
      bill: price.computeBill(),
    });
  },

  goCart() {
    if (!this.data.bill || this.data.bill.isEmpty) {
      wx.showToast({ title: '还没有点单哦', icon: 'none' });
      return;
    }
    wx.navigateTo({ url: '/pages/cart/cart' });
  },

  goManage() {
    // manage 是 tabBar 页面，只能用 switchTab；navigateTo 会静默失败
    wx.switchTab({
      url: '/pages/manage/manage',
      fail: (err) => {
        console.error('switchTab to manage failed:', err);
        wx.showToast({ title: '打开管理页失败', icon: 'none' });
      },
    });
  },

  joinMember() {
    if (this.data.isMember) {
      wx.showToast({ title: '你已是会员，享会员价', icon: 'none' });
      return;
    }
    // 弹出入会表单（昵称 + 手机号）
    this.setData({ showJoinModal: true, joinNickname: '', joinPhone: '' });
  },

  onJoinInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [field]: e.detail.value });
  },

  closeJoinModal() {
    this.setData({ showJoinModal: false });
  },

  confirmJoin() {
    const nickname = this.data.joinNickname.trim();
    const phone = this.data.joinPhone.trim();
    if (!nickname) {
      wx.showToast({ title: '请填写昵称', icon: 'none' });
      return;
    }
    if (phone && !/^1\d{10}$/.test(phone)) {
      wx.showToast({ title: '手机号格式不对', icon: 'none' });
      return;
    }
    store.joinMember({ nickname, phone });
    this.setData({ showJoinModal: false, isMember: true });
    this.refreshData();
    wx.showToast({ title: '入会成功，享会员价', icon: 'success' });
  },

  onShareAppMessage() {
    return {
      title: `${this.data.shopName} - 点击下单`,
      path: '/pages/menu/menu',
    };
  },
});
