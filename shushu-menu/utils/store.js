/**
 * 本地数据层
 * 用 Storage 做持久化，接口按「未来替换成服务端」的形状设计：
 * 所有读写都走这里，后续接云开发/自建后端只需替换本文件实现。
 */

const KEY = {
  DISHES: 'ss_dishes',
  CATEGORIES: 'ss_categories',
  PROMOS: 'ss_promos',
  ORDERS: 'ss_orders',
  CART: 'ss_cart',
  SETTINGS: 'ss_settings',
  USER_ID: 'ss_user_id',         // 本机用户标识（兑换码/领券「只能自己用」靠它）
  WALLET: 'ss_wallet',           // 当前用户的卡包：已领券 + 已兑换码
  ADMIN_UNLOCKED: 'ss_admin_unlocked', // 商家后台是否已用 CDK 解锁
  IS_MEMBER: 'ss_is_member',     // 本机用户是否已免费入会
  MEMBER_INFO: 'ss_member_info', // 会员资料：{ nickname, phone, joinedAt }
  MEMBER_POINTS: 'ss_member_points', // 会员积分（消费 1 元 = 1 分）
};

const uid = (prefix = 'id') =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

const read = (key, fallback) => {
  try {
    const v = wx.getStorageSync(key);
    return v === '' || v === null || v === undefined ? fallback : v;
  } catch (e) {
    return fallback;
  }
};

const write = (key, value) => {
  try {
    wx.setStorageSync(key, value);
    return true;
  } catch (e) {
    wx.showToast({ title: '本地存储失败', icon: 'none' });
    return false;
  }
};

/* ---------------- 设置 ---------------- */

const DEFAULT_SETTINGS = {
  shopName: '鼠鼠食堂',
  slogan: '今天也要好好吃饭鼠',
  memberMode: false, // 开启后按会员价结算
  packFee: 2, // 打包费（元/单）
  fullReduceMode: 'best', // best = 满减择优；stack = 多档叠加
  minOrder: 0, // 起送价，0 = 不限
  adminCode: 'SHUSHUADMIN', // 商家后台 CDK，可在「设置」修改
  payMode: 'mock', // 支付方式：mock = 本地模拟；wechat = 真实微信支付（需后端）
  payBaseUrl: '', // 真实支付的后端地址，如 https://your.domain.com
};

const getSettings = () => Object.assign({}, DEFAULT_SETTINGS, read(KEY.SETTINGS, {}));
const saveSettings = (patch) => {
  const next = Object.assign({}, getSettings(), patch);
  write(KEY.SETTINGS, next);
  return next;
};

/* ---------------- 分类 ---------------- */

const getCategories = () => read(KEY.CATEGORIES, []);
const saveCategories = (list) => write(KEY.CATEGORIES, list);

const addCategory = (name) => {
  const list = getCategories();
  const trimmed = String(name || '').trim();
  if (!trimmed) return { ok: false, msg: '分类名不能为空' };
  if (list.includes(trimmed)) return { ok: false, msg: '该分类已存在' };
  list.push(trimmed);
  saveCategories(list);
  return { ok: true, list };
};

const removeCategory = (name) => {
  const used = getDishes().some((d) => d.category === name);
  if (used) return { ok: false, msg: '该分类下还有菜品，不能删除' };
  saveCategories(getCategories().filter((c) => c !== name));
  return { ok: true };
};

/* ---------------- 菜品 ---------------- */

const getDishes = () => read(KEY.DISHES, []);
const saveDishes = (list) => write(KEY.DISHES, list);

const getDish = (id) => getDishes().find((d) => d.id === id) || null;

/**
 * 新增或更新菜品
 * dish: { id?, name, category, price, memberPrice, specialPrice, emoji, image, desc, tags, onSale }
 */
const upsertDish = (dish) => {
  const list = getDishes();
  const clean = {
    id: dish.id || uid('dish'),
    name: String(dish.name || '').trim(),
    category: dish.category || '未分类',
    price: Number(dish.price) || 0,
    memberPrice: dish.memberPrice === '' || dish.memberPrice == null ? null : Number(dish.memberPrice),
    specialPrice: dish.specialPrice === '' || dish.specialPrice == null ? null : Number(dish.specialPrice),
    emoji: dish.emoji || '🍽',
    image: dish.image || '',
    desc: dish.desc || '',
    tags: Array.isArray(dish.tags) ? dish.tags : [],
    onSale: dish.onSale !== false,
    sold: dish.sold || 0,
    createdAt: dish.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
  if (!clean.name) return { ok: false, msg: '菜名不能为空' };
  if (clean.price <= 0) return { ok: false, msg: '请填写有效的价格' };

  const idx = list.findIndex((d) => d.id === clean.id);
  if (idx >= 0) list[idx] = clean;
  else list.push(clean);
  saveDishes(list);

  // 分类自动登记
  if (!getCategories().includes(clean.category)) addCategory(clean.category);
  return { ok: true, dish: clean };
};

const removeDish = (id) => {
  saveDishes(getDishes().filter((d) => d.id !== id));
  const cart = getCart();
  delete cart[id];
  saveCart(cart);
};

const toggleDishSale = (id) => {
  const list = getDishes();
  const d = list.find((x) => x.id === id);
  if (!d) return;
  d.onSale = !d.onSale;
  d.updatedAt = Date.now();
  saveDishes(list);
  if (!d.onSale) {
    const cart = getCart();
    delete cart[id];
    saveCart(cart);
  }
  return d.onSale;
};

/* ---------------- 优惠 ---------------- */
/**
 * 优惠类型：
 * fullReduce  满减        { threshold, amount }
 * discount    整单折扣     { rate }  0.88 = 88折
 * coupon      店铺公开券   { amount, threshold }  —— 任何用户都能直接用，无需领取
 * secondHalf  第二份半价   { scope: [dishId] | [] 表示全部 }
 * claim       限量领券     { threshold, amount, total 份数, claimed 已领, perUserLimit 每人限领 }
 *                          —— 顾客需先「领取」才进卡包，领完即止，每人限领 N 张
 * code        兑换码批次   { threshold, amount, count 份数, codes:[{code, usedBy, usedAt}] }
 *                          —— 商家批量生成码，顾客输码兑换，一码一人一次，绑定本机用户
 */

const getPromos = () => read(KEY.PROMOS, []);
const savePromos = (list) => write(KEY.PROMOS, list);
const getPromo = (id) => getPromos().find((p) => p.id === id) || null;

const upsertPromo = (promo) => {
  const list = getPromos();
  const clean = {
    id: promo.id || uid('promo'),
    type: promo.type,
    name: String(promo.name || '').trim(),
    enabled: promo.enabled !== false,
    threshold: Number(promo.threshold) || 0,
    amount: Number(promo.amount) || 0,
    rate: Number(promo.rate) || 1,
    scope: Array.isArray(promo.scope) ? promo.scope : [],
    validUntil: promo.validUntil || '', // YYYY-MM-DD，空 = 长期有效
    total: Number(promo.total) || 0,
    claimed: Number(promo.claimed) || 0,
    perUserLimit: Number(promo.perUserLimit) || 1,
    count: Number(promo.count) || 0,
    codes: Array.isArray(promo.codes) ? promo.codes : [],
    createdAt: promo.createdAt || Date.now(),
  };

  if (!clean.name) return { ok: false, msg: '活动名称不能为空' };
  if (clean.type === 'fullReduce') {
    if (clean.threshold <= 0) return { ok: false, msg: '请填写满减门槛' };
    if (clean.amount <= 0) return { ok: false, msg: '请填写减免金额' };
    if (clean.amount >= clean.threshold) return { ok: false, msg: '减免金额需小于门槛，否则会亏本' };
  }
  if (clean.type === 'discount') {
    if (!(clean.rate > 0 && clean.rate < 1)) return { ok: false, msg: '折扣需在 0.1 ~ 0.99 之间' };
  }
  if (clean.type === 'coupon' && clean.amount <= 0) {
    return { ok: false, msg: '请填写优惠券面额' };
  }
  if (clean.type === 'claim') {
    if (clean.threshold < 0) return { ok: false, msg: '门槛不能为负' };
    if (clean.amount <= 0) return { ok: false, msg: '请填写券面额' };
    if (clean.total <= 0) return { ok: false, msg: '请填写发放份数' };
    if (clean.perUserLimit <= 0) return { ok: false, msg: '每人限领需大于 0' };
  }
  if (clean.type === 'code') {
    if (clean.threshold < 0) return { ok: false, msg: '门槛不能为负' };
    if (clean.amount <= 0) return { ok: false, msg: '请填写券面额' };
    if (clean.count <= 0) return { ok: false, msg: '请填写生成份数' };
  }

  const idx = list.findIndex((p) => p.id === clean.id);
  if (idx >= 0) list[idx] = clean;
  else list.push(clean);
  savePromos(list);
  return { ok: true, promo: clean };
};

const removePromo = (id) => savePromos(getPromos().filter((p) => p.id !== id));

const togglePromo = (id) => {
  const list = getPromos();
  const p = list.find((x) => x.id === id);
  if (!p) return;
  p.enabled = !p.enabled;
  savePromos(list);
  return p.enabled;
};

/** 显式设置启用状态，比 toggle 更适合 switch 组件（避免 UI 与数据不同步） */
const setPromoEnabled = (id, enabled) => {
  const list = getPromos();
  const p = list.find((x) => x.id === id);
  if (!p) return { ok: false, msg: '活动不存在' };

  if (enabled && p.validUntil && p.validUntil < formatDate(new Date())) {
    return { ok: false, msg: '活动已过期，请先修改有效期' };
  }

  p.enabled = !!enabled;
  savePromos(list);
  return { ok: true, enabled: p.enabled };
};

const pruneExpiredPromos = () => {
  const today = formatDate(new Date());
  const list = getPromos();
  let changed = false;
  list.forEach((p) => {
    if (p.validUntil && p.validUntil < today && p.enabled) {
      p.enabled = false;
      changed = true;
    }
  });
  if (changed) savePromos(list);
};

/* ---------------- 购物车 ---------------- */
// 结构：{ [dishId]: qty }

const getCart = () => read(KEY.CART, {});
const saveCart = (cart) => write(KEY.CART, cart);

const setCartQty = (dishId, qty) => {
  const cart = getCart();
  const n = Math.max(0, Number(qty) || 0);
  if (n === 0) delete cart[dishId];
  else cart[dishId] = n;
  saveCart(cart);
  return cart;
};

const bumpCart = (dishId, delta) => setCartQty(dishId, (getCart()[dishId] || 0) + delta);

const clearCart = () => saveCart({});

const cartCount = () =>
  Object.values(getCart()).reduce((s, n) => s + n, 0);

/* ---------------- 订单 ---------------- */

const getOrders = () => read(KEY.ORDERS, []);

const addOrder = (bill, remark = '') => {
  const orders = getOrders();
  const todayStr = formatDate(new Date());
  const todayCount = orders.filter((o) => o.dateStr === todayStr).length;
  const order = {
    id: uid('order'),
    no: `${todayStr.replace(/-/g, '')}${String(orders.length + 1).padStart(3, '0')}`,
    pickupNo: `A${String(todayCount + 1).padStart(2, '0')}`, // 取餐号，当天递增
    createdAt: Date.now(),
    dateStr: todayStr,
    timeStr: formatTime(new Date()),
    remark,
    lines: bill.lines.map((l) => ({
      dishId: l.dishId,
      name: l.name,
      emoji: l.emoji,
      qty: l.qty,
      unitPriceText: l.unitPriceText,
      lineTotalText: l.lineTotalText,
    })),
    originTotal: bill.originTotal,
    totalDiscount: bill.totalDiscount,
    packFee: bill.packFee,
    payable: bill.payable,
    originTotalText: bill.originTotalText,
    totalDiscountText: bill.totalDiscountText,
    payableText: bill.payableText,
    appliedPromos: bill.appliedPromos,
    qty: bill.totalQty,
    status: 'unpaid', // unpaid 未支付 / paid 已支付 / refunded 已退款
    payMethod: '', // mock / wechat
    phase: 'pending', // pending 待接单 / making 制作中 / ready 可取餐 / done 已完成
    refundedAt: 0,
    refundReason: '',
  };
  orders.unshift(order);
  write(KEY.ORDERS, orders.slice(0, 200)); // 只留最近 200 单

  // 累计销量
  const dishes = getDishes();
  bill.lines.forEach((l) => {
    const d = dishes.find((x) => x.id === l.dishId);
    if (d) d.sold = (d.sold || 0) + l.qty;
  });
  saveDishes(dishes);

  // 一次性券：下单成功后从卡包移除（店铺公开券 public 可重复使用，不消耗）
  if (bill.usedCoupon && bill.usedCoupon.kind && bill.usedCoupon.kind !== 'public') {
    consumeWalletTicket(bill.usedCoupon.id);
  }

  clearCart();
  return order;
};

const removeOrder = (id) => write(KEY.ORDERS, getOrders().filter((o) => o.id !== id));

/** 把订单标记为已支付（模拟支付或微信支付回调成功后调用） */
const markOrderPaid = (id, payMethod = '') => {
  const orders = getOrders();
  const o = orders.find((x) => x.id === id);
  if (!o) return false;
  o.status = 'paid';
  o.payMethod = payMethod;
  write(KEY.ORDERS, orders);
  // 会员支付成功后按实付金额累加积分（1 元 = 1 分）
  if (isMember()) {
    addMemberPoints(Math.round((Number(o.payable) || 0) / 100));
  }
  return true;
};

/* ---------------- 订单状态机（取餐号 / 制作进度 / 退款） ---------------- */

const PHASES = ['pending', 'making', 'ready', 'done'];
const PHASE_TEXT = {
  pending: '待接单',
  making: '制作中',
  ready: '可取餐',
  done: '已完成',
};

/** 推进制作进度：pending → making → ready → done */
const advanceOrderPhase = (id) => {
  const orders = getOrders();
  const o = orders.find((x) => x.id === id);
  if (!o) return { ok: false, msg: '订单不存在' };
  if (o.status !== 'paid') return { ok: false, msg: '订单未支付' };
  const idx = PHASES.indexOf(o.phase || 'pending');
  if (idx < 0 || idx >= PHASES.length - 1) return { ok: false, msg: '已是最终状态' };
  o.phase = PHASES[idx + 1];
  write(KEY.ORDERS, orders);
  return { ok: true, phase: o.phase };
};

/** 商家退款：仅已支付订单可退，标记 refunded 并记录 */
const refundOrder = (id, reason = '') => {
  const orders = getOrders();
  const o = orders.find((x) => x.id === id);
  if (!o) return { ok: false, msg: '订单不存在' };
  if (o.status !== 'paid') return { ok: false, msg: '订单未支付，无法退款' };
  o.status = 'refunded';
  o.refundedAt = Date.now();
  o.refundReason = reason || '商家退款';
  write(KEY.ORDERS, orders);
  return { ok: true };
};

/* ---------------- 用户身份 ---------------- */
// 本机用户标识：兑换码/领券「只能自己用」靠它区分。无后端时即设备 ID，
// 同手机可正确识别本人；跨设备/真多用户需接云开发（见 overview.md）。

const ensureUserId = () => {
  let id = read(KEY.USER_ID, '');
  if (!id) {
    id = `u_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    write(KEY.USER_ID, id);
  }
  return id;
};

const getUserId = ensureUserId;

/* ---------------- 会员身份（免费入会） ---------------- */
// 本机用户是否已入会；入会后结算按会员价（特价仍优先）。
// 商家可另在「设置」开启 memberMode 强制全员按会员价（与入会取并集）。

const isMember = () => !!read(KEY.IS_MEMBER, false);

/** 会员资料 + 积分 */
const getMember = () => {
  const info = read(KEY.MEMBER_INFO, {}) || {};
  return {
    nickname: info.nickname || '',
    phone: info.phone || '',
    joinedAt: info.joinedAt || 0,
    points: Number(read(KEY.MEMBER_POINTS, 0)) || 0,
  };
};

/** 入会：记录昵称/手机号/入会时间，积分从 0 开始 */
const joinMember = (info = {}) => {
  write(KEY.IS_MEMBER, true);
  write(KEY.MEMBER_INFO, {
    nickname: String(info.nickname || '').trim(),
    phone: String(info.phone || '').trim(),
    joinedAt: Date.now(),
  });
  return true;
};

/** 累加会员积分，返回新积分 */
const addMemberPoints = (n) => {
  const cur = Number(read(KEY.MEMBER_POINTS, 0)) || 0;
  const next = cur + (Number(n) || 0);
  write(KEY.MEMBER_POINTS, next);
  return next;
};

/** 会员等级（按累计积分） */
const MEMBER_LEVELS = [
  { key: 'normal', name: '普通会员', min: 0 },
  { key: 'silver', name: '银卡会员', min: 100 },
  { key: 'gold', name: '金卡会员', min: 500 },
];

const getMemberLevel = (points) => {
  let lv = MEMBER_LEVELS[0];
  MEMBER_LEVELS.forEach((l) => {
    if (points >= l.min) lv = l;
  });
  return lv;
};

/* ---------------- 商家后台解锁（CDK 模式） ---------------- */
// 商家端入口不再默认开放，需在「我的 → 兑换码」输入 settings.adminCode 解锁。
// 这是本地演示阶段的简易权限控制，上线后应由服务端登录态接管。

const isAdminUnlocked = () => !!read(KEY.ADMIN_UNLOCKED, false);
const unlockAdmin = () => write(KEY.ADMIN_UNLOCKED, true);
const lockAdmin = () => wx.removeStorageSync(KEY.ADMIN_UNLOCKED);

/** 校验管理员 CDK；正确则解锁并返回 true */
const verifyAdminCode = (code) => {
  const settings = getSettings();
  if (String(code || '').trim().toUpperCase() === String(settings.adminCode || '').trim().toUpperCase()) {
    unlockAdmin();
    return { ok: true, msg: '商家后台已解锁' };
  }
  return { ok: false, msg: 'CDK 错误' };
};

/**
 * 商家后台访问守卫：已解锁返回 true；未解锁时弹窗引导去「我的」输 CDK，返回 false。
 * 用法：在商家页 onLoad / onShow 开头 `if (!store.requireAdminUnlock()) return;`
 */
const requireAdminUnlock = () => {
  if (isAdminUnlocked()) return true;
  wx.showModal({
    title: '商家后台已锁定',
    content: '请在「我的 → 兑换码」输入商家 CDK 解锁后台',
    showCancel: false,
    confirmText: '去解锁',
    success: () => wx.switchTab({ url: '/pages/mine/mine' }),
  });
  return false;
};

/* ---------------- 卡包（当前用户已领券 / 已兑换码） ---------------- */

const getWallet = () => {
  const w = read(KEY.WALLET, null);
  if (!w) return { coupons: [], codes: [] };
  return { coupons: w.coupons || [], codes: w.codes || [] };
};

const saveWallet = (w) => write(KEY.WALLET, w);

const cents = (yuan) => Math.round((Number(yuan) || 0) * 100);

/**
 * 领取一张限量券
 * 校验：活动启用 / 未过期 / 还有库存 / 本人未超每人限领
 */
const claimLimitedCoupon = (promoId) => {
  const p = getPromo(promoId);
  if (!p) return { ok: false, msg: '活动不存在' };
  if (p.type !== 'claim') return { ok: false, msg: '不是限量领券活动' };
  if (!p.enabled) return { ok: false, msg: '活动未开始' };
  if (p.validUntil && p.validUntil < formatDate(new Date())) return { ok: false, msg: '活动已结束' };
  if (p.claimed >= p.total) return { ok: false, msg: '已被抢光啦' };

  const uidv = ensureUserId();
  const myCount = getWallet().coupons.filter((c) => c.promoId === promoId).length;
  if (myCount >= p.perUserLimit) {
    return { ok: false, msg: `每人限领 ${p.perUserLimit} 张，已达上限` };
  }

  p.claimed += 1;
  savePromos(getPromos());

  const wallet = getWallet();
  wallet.coupons.push({ promoId, claimedAt: Date.now() });
  saveWallet(wallet);

  return { ok: true, remaining: p.total - p.claimed };
};

const myClaimCount = (promoId) => getWallet().coupons.filter((c) => c.promoId === promoId).length;

/** 顾客端「领券中心」用的视图数据 */
const getClaimCouponsView = () => {
  const today = formatDate(new Date());
  const wallet = getWallet();
  return getPromos()
    .filter((p) => p.type === 'claim')
    .map((p) => {
      const myClaimed = wallet.coupons.filter((c) => c.promoId === p.id).length;
      const remaining = Math.max(0, p.total - p.claimed);
      let status = 'can'; // can 可领 / mine_full 本人领满 / sold_out 抢光 / off 未启用 / expired 过期
      if (!p.enabled) status = 'off';
      else if (p.validUntil && p.validUntil < today) status = 'expired';
      else if (remaining <= 0) status = 'sold_out';
      else if (myClaimed >= p.perUserLimit) status = 'mine_full';

      return {
        id: p.id,
        name: p.name,
        amountText: (p.amount).toFixed(2),
        thresholdText: (p.threshold).toFixed(2),
        total: p.total,
        claimed: p.claimed,
        remaining,
        perUserLimit: p.perUserLimit,
        myClaimed,
        validUntil: p.validUntil,
        status,
        statusText:
          status === 'off' ? '未启用'
          : status === 'expired' ? '已过期'
          : status === 'sold_out' ? '已抢光'
          : status === 'mine_full' ? `已领 ${myClaimed}/${p.perUserLimit}`
          : `剩 ${remaining} 份`,
      };
    });
};

/* ---------------- 兑换码 ---------------- */

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 去掉易混的 0/O/1/I

const genOneCode = () => {
  let s = '';
  for (let i = 0; i < 8; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
};

/** 商家创建兑换码批次并批量生成码 */
const createCodeBatch = ({ name, threshold, amount, count, validUntil }) => {
  const list = getPromos();
  const codes = [];
  const existing = new Set();
  getPromos().forEach((p) => (p.codes || []).forEach((c) => existing.add(c.code)));
  let n = Number(count) || 0;
  while (n-- > 0) {
    let code = genOneCode();
    while (existing.has(code)) code = genOneCode();
    existing.add(code);
    codes.push({ code, usedBy: '', usedAt: 0 });
  }
  const promo = {
    id: uid('promo'),
    type: 'code',
    name: String(name || '').trim(),
    enabled: true,
    threshold: Number(threshold) || 0,
    amount: Number(amount) || 0,
    rate: 1,
    scope: [],
    validUntil: validUntil || '',
    total: codes.length,
    claimed: 0,
    perUserLimit: 1,
    count: codes.length,
    codes,
    createdAt: Date.now(),
  };
  list.push(promo);
  savePromos(list);
  return { ok: true, promo };
};

const getCodeBatches = () => getPromos().filter((p) => p.type === 'code');

/**
 * 顾客输码兑换
 * 校验：码存在 / 未被兑换 / 未被本人兑换过；成功后绑定本机用户并写入卡包
 */
const redeemCode = (raw) => {
  const code = String(raw || '').trim().toUpperCase();
  if (!code) return { ok: false, msg: '请输入兑换码' };

  const batch = getCodeBatches().find((b) => b.codes.some((c) => c.code === code));
  if (!batch) return { ok: false, msg: '兑换码无效' };

  const entry = batch.codes.find((c) => c.code === code);
  if (entry.usedBy) {
    const me = ensureUserId();
    if (entry.usedBy === me) return { ok: false, msg: '你已兑换过该码' };
    return { ok: false, msg: '该兑换码已被使用' };
  }

  const uidv = ensureUserId();
  entry.usedBy = uidv;
  entry.usedAt = Date.now();
  savePromos(getPromos());

  const wallet = getWallet();
  wallet.codes.push({
    code,
    promoId: batch.id,
    name: batch.name,
    threshold: batch.threshold,
    amount: batch.amount,
    redeemedAt: Date.now(),
  });
  saveWallet(wallet);

  return { ok: true, name: batch.name, amountText: batch.amount.toFixed(2) };
};

/**
 * 当前用户可用于结算的全部「券」
 * 来源：卡包里的已领限量券（实时读取活动，停用/过期则不可用）+ 已兑换的码（快照）
 * 每张返回 { id, kind, name, amount(分), threshold(分) }
 */
const getWalletTickets = () => {
  const today = formatDate(new Date());
  const wallet = getWallet();
  const tickets = [];

  wallet.coupons.forEach((c) => {
    const p = getPromo(c.promoId);
    if (!p || !p.enabled) return;
    if (p.validUntil && p.validUntil < today) return;
    tickets.push({
      id: `w_c_${p.id}`,
      kind: 'claim',
      name: p.name,
      amount: cents(p.amount),
      threshold: cents(p.threshold),
    });
  });

  wallet.codes.forEach((c) => {
    tickets.push({
      id: `w_code_${c.code}`,
      kind: 'code',
      name: c.name,
      amount: cents(c.amount),
      threshold: cents(c.threshold),
    });
  });

  return tickets;
};

/** 下单后消费一张钱包券/码（一次性） */
const consumeWalletTicket = (ticketId) => {
  if (!ticketId) return;
  const wallet = getWallet();
  if (ticketId.indexOf('w_c_') === 0) {
    const promoId = ticketId.slice(4);
    wallet.coupons = wallet.coupons.filter((c) => c.promoId !== promoId);
  } else if (ticketId.indexOf('w_code_') === 0) {
    const code = ticketId.slice(7);
    wallet.codes = wallet.codes.filter((c) => c.code !== code);
  }
  saveWallet(wallet);
};

/* ---------------- 工具 ---------------- */

const pad = (n) => String(n).padStart(2, '0');
const formatDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const formatTime = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/* ---------------- 演示数据 ---------------- */

const seedIfEmpty = () => {
  if (getDishes().length) return;

  saveCategories(['招牌推荐', '主食', '小食', '饮品', '甜品']);

  const demo = [
    { name: '芝士鼠鼠汉堡', category: '招牌推荐', price: 22, memberPrice: 19, emoji: '🍔', desc: '双层芝士，鼠鼠的最爱', tags: ['招牌', '管饱'] },
    { name: '爆汁鸡腿饭', category: '招牌推荐', price: 26, memberPrice: 23, specialPrice: 19.9, emoji: '🍗', desc: '现炸鸡腿配秘制酱汁', tags: ['特价'] },
    { name: '番茄牛腩面', category: '主食', price: 28, memberPrice: 25, emoji: '🍜', desc: '慢炖三小时，汤头浓郁', tags: ['热销'] },
    { name: '腊味煲仔饭', category: '主食', price: 24, memberPrice: 21, emoji: '🍚', desc: '锅底带一层脆脆的饭焦', tags: [] },
    { name: '黄金薯角', category: '小食', price: 12, memberPrice: 10, emoji: '🍟', desc: '外脆里糯，蘸酱免费', tags: ['分享'] },
    { name: '奥尔良烤翅', category: '小食', price: 16, memberPrice: 14, emoji: '🍖', desc: '四只装，微辣', tags: [] },
    { name: '芝士奶盖茶', category: '饮品', price: 15, memberPrice: 13, emoji: '🧋', desc: '厚芝士奶盖 + 茉莉绿茶', tags: ['第二份半价'] },
    { name: '鲜榨橙汁', category: '饮品', price: 14, memberPrice: 12, emoji: '🍹', desc: '四个橙子一杯，不加水', tags: ['第二份半价'] },
    { name: '手打柠檬茶', category: '饮品', price: 13, memberPrice: 11, emoji: '🥤', desc: '香水柠檬手打去涩', tags: [] },
    { name: '巴斯克蛋糕', category: '甜品', price: 18, memberPrice: 16, emoji: '🍰', desc: '微焦表皮，内心流心', tags: ['新品'] },
    { name: '双皮奶', category: '甜品', price: 11, memberPrice: 9.9, emoji: '🍮', desc: '水牛奶制作，奶香浓', tags: [] },
  ];
  demo.forEach((d) => upsertDish(d));

  // 让「第二份半价」精准命中两款饮品
  const drinks = getDishes()
    .filter((d) => d.name === '芝士奶盖茶' || d.name === '鲜榨橙汁')
    .map((d) => d.id);

  savePromos([
    { id: uid('promo'), type: 'fullReduce', name: '满 50 减 8', threshold: 50, amount: 8, enabled: true, rate: 1, scope: [], validUntil: '', createdAt: Date.now() },
    { id: uid('promo'), type: 'fullReduce', name: '满 100 减 20', threshold: 100, amount: 20, enabled: true, rate: 1, scope: [], validUntil: '', createdAt: Date.now() },
    { id: uid('promo'), type: 'secondHalf', name: '饮品第二份半价', threshold: 0, amount: 0, rate: 1, enabled: true, scope: drinks, validUntil: '', createdAt: Date.now() },
    { id: uid('promo'), type: 'coupon', name: '新客立减 5 元', threshold: 30, amount: 5, rate: 1, enabled: true, scope: [], validUntil: '', createdAt: Date.now() },
    { id: uid('promo'), type: 'coupon', name: '会员日 15 元券', threshold: 80, amount: 15, rate: 1, enabled: true, scope: [], validUntil: '', createdAt: Date.now() },
    { id: uid('promo'), type: 'discount', name: '周三全场 9 折', threshold: 0, amount: 0, rate: 0.9, enabled: false, scope: [], validUntil: '', createdAt: Date.now() },
    { id: uid('promo'), type: 'claim', name: '新客专享 满30减8', threshold: 30, amount: 8, enabled: true, total: 100, claimed: 0, perUserLimit: 1, rate: 1, scope: [], validUntil: '', createdAt: Date.now() },
  ]);

  // 演示：一个兑换码批次（码：SHUSHU88 / MENU8888 / YOUGET12，可在「我的 → 兑换码」里试）
  savePromos(
    getPromos().concat([
      {
        id: uid('promo'),
        type: 'code',
        name: '暗号券 满50减12',
        threshold: 50,
        amount: 12,
        enabled: true,
        total: 3,
        claimed: 0,
        perUserLimit: 1,
        count: 3,
        rate: 1,
        scope: [],
        validUntil: '',
        createdAt: Date.now(),
        codes: [
          { code: 'SHUSHU88', usedBy: '', usedAt: 0 },
          { code: 'MENU8888', usedBy: '', usedAt: 0 },
          { code: 'YOUGET12', usedBy: '', usedAt: 0 },
        ],
      },
    ])
  );

  saveSettings({});
};

const resetAll = () => {
  Object.values(KEY).forEach((k) => wx.removeStorageSync(k));
  seedIfEmpty();
};

module.exports = {
  KEY,
  uid,
  formatDate,
  formatTime,
  getSettings,
  saveSettings,
  getCategories,
  saveCategories,
  addCategory,
  removeCategory,
  getDishes,
  saveDishes,
  getDish,
  upsertDish,
  removeDish,
  toggleDishSale,
  getPromos,
  savePromos,
  getPromo,
  upsertPromo,
  removePromo,
  togglePromo,
  setPromoEnabled,
  pruneExpiredPromos,
  getUserId,
  ensureUserId,
  isMember,
  joinMember,
  getMember,
  addMemberPoints,
  getMemberLevel,
  MEMBER_LEVELS,
  isAdminUnlocked,
  unlockAdmin,
  lockAdmin,
  verifyAdminCode,
  requireAdminUnlock,
  getWallet,
  claimLimitedCoupon,
  myClaimCount,
  getClaimCouponsView,
  createCodeBatch,
  getCodeBatches,
  redeemCode,
  getWalletTickets,
  consumeWalletTicket,
  getCart,
  saveCart,
  setCartQty,
  bumpCart,
  clearCart,
  cartCount,
  getOrders,
  addOrder,
  markOrderPaid,
  advanceOrderPhase,
  refundOrder,
  PHASE_TEXT,
  removeOrder,
  seedIfEmpty,
  resetAll,
};
