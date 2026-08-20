const store = require('../../utils/store');

const maskId = (id) => {
  const core = String(id || '').replace(/^u_/, '');
  if (core.length <= 8) return `u_${core}`;
  return `u_${core.slice(0, 4)}****${core.slice(-4)}`;
};

Page({
  data: {
    shopName: '',
    userIdMasked: '',
    adminUnlocked: false,
    isMember: false,
    memberNickname: '',
    memberLevelName: '',
    memberPoints: 0,
    coupons: [],
    codes: [],
    couponCount: 0,
    codeCount: 0,
  },

  onShow() {
    this.refresh();
  },

  refresh() {
    const settings = store.getSettings();
    const wallet = store.getWallet();

    const coupons = wallet.coupons.map((c) => {
      const p = store.getPromo(c.promoId);
      return {
        promoId: c.promoId,
        name: p ? p.name : '券已失效',
        amountText: p ? p.amount.toFixed(2) : '0.00',
        thresholdText: p ? p.threshold.toFixed(2) : '0.00',
        validUntil: p ? p.validUntil || '' : '',
        expired: !p || (p.validUntil && p.validUntil < store.formatDate(new Date())),
        disabled: !p || !p.enabled,
      };
    });

    const codes = wallet.codes.map((c) => ({
      code: c.code,
      name: c.name,
      amountText: Number(c.amount || 0).toFixed(2),
      thresholdText: Number(c.threshold || 0).toFixed(2),
    }));

    const member = store.getMember();
    const isMember = store.isMember();
    const level = store.getMemberLevel(member.points);

    this.setData({
      shopName: settings.shopName,
      userIdMasked: maskId(store.getUserId()),
      adminUnlocked: store.isAdminUnlocked(),
      isMember,
      memberNickname: member.nickname || '会员',
      memberLevelName: level.name,
      memberPoints: member.points,
      coupons,
      codes,
      couponCount: coupons.length,
      codeCount: codes.length,
    });
  },

  /** 锁定商家后台：回到「未解锁」状态，下次进入后台需重新输 CDK */
  lockAdmin() {
    wx.showModal({
      title: '锁定商家后台',
      content: '锁定后，菜品/优惠/账单/设置需重新在「兑换码」输入 CDK 才能进入。',
      confirmText: '锁定',
      confirmColor: '#e8543f',
      success: (r) => {
        if (r.confirm) {
          store.lockAdmin();
          this.refresh();
          wx.showToast({ title: '已锁定', icon: 'none' });
        }
      },
    });
  },

  /** 已解锁时一键进入商家后台（菜品） */
  goManage() {
    wx.switchTab({ url: '/pages/manage/manage' });
  },

  goClaim() {
    wx.navigateTo({ url: '/pages/claim/claim' });
  },

  goRedeem() {
    wx.navigateTo({ url: '/pages/redeem/redeem' });
  },

  goOrders() {
    wx.navigateTo({ url: '/pages/mine-orders/mine-orders' });
  },

  goMenu() {
    wx.switchTab({ url: '/pages/menu/menu' });
  },
});
