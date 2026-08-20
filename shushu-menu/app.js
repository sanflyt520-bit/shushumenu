const store = require('./utils/store');

App({
  globalData: {
    // 收银台身份：true = 老板（可管理菜品优惠），false = 顾客
    isOwner: true,
  },

  onLaunch() {
    // 首次启动写入演示菜单，避免空白页
    store.seedIfEmpty();

    // 记录一次启动，用于「今日营业」统计
    const sysInfo = wx.getSystemInfoSync();
    this.globalData.safeBottom = sysInfo.screenHeight - sysInfo.safeArea.bottom || 0;
  },

  onShow() {
    // 从后台切回时清理过期优惠
    store.pruneExpiredPromos();
  },
});
