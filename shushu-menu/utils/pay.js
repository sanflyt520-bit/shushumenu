/**
 * 支付层
 *
 * 微信支付不能纯前端完成：商户私钥 / API 密钥绝不能放进小程序（会被反编译），
 * 「统一下单 → 签名 → 回调验签」必须由你自己的后端完成。
 * 因此这里分两种模式（在「设置 → 支付方式」切换）：
 *
 *  - mock   ：本地模拟支付，无需后端 / 商户号，点「确认下单」即模拟扣款成功。
 *             用于开发阶段跑通整条点单 → 下单 → 支付 → 订单状态的流程。
 *  - wechat ：真实微信支付。流程：
 *             1) wx.login() 拿 code
 *             2) 请求后端 POST /pay/prepay，后端换 openid + 统一下单 + RSA 签名
 *             3) 拿到支付参数后调用 wx.requestPayment 调起收银台
 *             4) 用户支付成功 → 本地标记已支付（最终以服务端回调为准）
 *
 * 后端示例见项目 server/ 目录。
 */
const store = require('./store');

const request = (options) =>
  new Promise((resolve, reject) => {
    wx.request({
      ...options,
      success: (res) => resolve(res),
      fail: reject,
    });
  });

const wxLogin = () =>
  new Promise((resolve, reject) => {
    wx.login({ success: (res) => resolve(res.code), fail: reject });
  });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 调起支付
 * @param {object} order  由 store.addOrder 返回的订单（含 id / no / payable 等）
 * @returns {Promise<{ok:boolean, mock?:boolean, msg?:string}>}
 */
async function pay(order) {
  const s = store.getSettings();
  const mode = (s.payMode || 'mock') === 'wechat' ? 'wechat' : 'mock';

  // ---- 模拟支付 ----
  if (mode === 'mock') {
    await wait(600); // 模拟网络/收银台耗时
    store.markOrderPaid(order.id, 'mock');
    return { ok: true, mock: true };
  }

  // ---- 真实微信支付 ----
  if (!s.payBaseUrl) {
    return { ok: false, msg: '请先在「设置」填写支付后端地址' };
  }

  try {
    // 1) 登录拿 code，交给后端换取 openid
    const code = await wxLogin();

    // 2) 后端统一下单 + 签名，返回支付参数
    const res = await request({
      url: `${s.payBaseUrl.replace(/\/+$/, '')}/pay/prepay`,
      method: 'POST',
      header: { 'content-type': 'application/json' },
      data: {
        code,
        out_trade_no: order.no,
        amount: Math.round(order.payable * 100), // 单位：分
        desc: `${s.shopName} 订单`,
      },
    });

    if (res.statusCode !== 200 || !res.data || !res.data.prepay_id) {
      const msg = (res.data && res.data.msg) || `下单失败(${res.statusCode})`;
      return { ok: false, msg };
    }

    const p = res.data;

    // 3) 调起微信收银台
    await new Promise((resolve, reject) => {
      wx.requestPayment({
        timeStamp: p.timeStamp,
        nonceStr: p.nonceStr,
        package: p.package,
        signType: p.signType || 'RSA',
        paySign: p.paySign,
        success: resolve,
        fail: reject,
      });
    });

    // 4) 前端支付成功，本地先标记（最终一致性以后端回调为准）
    store.markOrderPaid(order.id, 'wechat');
    return { ok: true, mock: false };
  } catch (e) {
    // 用户取消支付、或 requestPayment 失败
    return { ok: false, msg: '支付未完成，请重试' };
  }
}

/**
 * 退款
 * mock 模式：本地已在 store.refundOrder 处理，无需后端；
 * wechat 模式：调用后端 /pay/refund 发起真实退款。
 */
async function refund(outTradeNo, amount, reason = '') {
  const s = store.getSettings();
  if ((s.payMode || 'mock') !== 'wechat') {
    return { ok: true, mock: true };
  }
  if (!s.payBaseUrl) {
    return { ok: false, msg: '请先在「设置」填写支付后端地址' };
  }
  try {
    const res = await request({
      url: `${s.payBaseUrl.replace(/\/+$/, '')}/pay/refund`,
      method: 'POST',
      header: { 'content-type': 'application/json' },
      data: { out_trade_no: outTradeNo, amount, reason },
    });
    if (res.statusCode !== 200 || !res.data) {
      return { ok: false, msg: (res.data && res.data.msg) || '退款失败' };
    }
    return { ok: true, data: res.data };
  } catch (e) {
    return { ok: false, msg: '退款请求失败，请重试' };
  }
}

module.exports = { pay, refund };
