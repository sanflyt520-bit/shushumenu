/**
 * 优惠计算引擎
 *
 * 所有金额内部统一用「分」做整数运算，避免 0.1 + 0.2 这类浮点误差导致对不上账。
 *
 * 计算顺序（与主流点单小程序一致，顺序不能随意调换，否则优惠额会算错）：
 *   1. 单品价：特价 > 会员价 > 原价
 *   2. 单品活动：第二份半价
 *   3. 小计 subtotal
 *   4. 整单折扣（多个活动取最低折扣，不叠加）
 *   5. 满减（择优 或 多档叠加，由设置决定；基于折后金额判断门槛）
 *   6. 优惠券（基于满减后金额判断门槛）
 *   7. 加打包费
 */

const store = require('./store');

const toCents = (yuan) => Math.round((Number(yuan) || 0) * 100);
const toYuan = (cents) => (cents / 100).toFixed(2);

/**
 * @param {Object} opts
 * @param {string} opts.selectedCouponId 已选优惠券 id，空字符串表示不用券
 * @returns {Object} 完整账单明细
 */
function computeBill(opts = {}) {
  const { selectedCouponId = '' } = opts;

  const settings = store.getSettings();
  const dishes = store.getDishes();
  const cart = store.getCart();
  const promos = store.getPromos().filter((p) => p.enabled);

  const secondHalfPromos = promos.filter((p) => p.type === 'secondHalf');
  const discountPromos = promos.filter((p) => p.type === 'discount');
  const fullReducePromos = promos
    .filter((p) => p.type === 'fullReduce')
    .sort((a, b) => a.threshold - b.threshold);
  const coupons = promos.filter((p) => p.type === 'coupon');

  /* ---------- 1 & 2：单品价 + 单品活动 ---------- */

  const lines = [];
  let originTotal = 0;
  let subtotal = 0;
  let totalQty = 0;

  dishes.forEach((dish) => {
    const qty = Number(cart[dish.id]) || 0;
    if (qty <= 0 || dish.onSale === false) return;

    const originUnit = toCents(dish.price);
    let unit = originUnit;
    const tags = [];

    const special = dish.specialPrice;
    const member = dish.memberPrice;

    if (special != null && special > 0 && toCents(special) < originUnit) {
      unit = toCents(special);
      tags.push('特价');
    } else if ((settings.memberMode || store.isMember()) && member != null && member > 0 && toCents(member) < originUnit) {
      unit = toCents(member);
      tags.push('会员价');
    }

    const lineOrigin = originUnit * qty;
    let lineTotal = unit * qty;

    // 第二份半价：每满 2 件，其中 1 件按半价
    const hit = secondHalfPromos.find(
      (p) => !p.scope.length || p.scope.indexOf(dish.id) >= 0
    );
    let secondHalfSaved = 0;
    if (hit) {
      const pairs = Math.floor(qty / 2);
      secondHalfSaved = pairs * Math.round(unit / 2);
      lineTotal -= secondHalfSaved;
      if (pairs > 0) tags.push('第二份半价');
      else tags.push('第二份半价可用');
    }

    originTotal += lineOrigin;
    subtotal += lineTotal;
    totalQty += qty;

    lines.push({
      dishId: dish.id,
      name: dish.name,
      emoji: dish.emoji,
      image: dish.image,
      qty,
      originUnit,
      unit,
      hasCut: unit < originUnit,
      secondHalfSaved,
      lineTotal,
      unitPriceText: toYuan(unit),
      originUnitText: toYuan(originUnit),
      lineTotalText: toYuan(lineTotal),
      lineOriginText: toYuan(lineOrigin),
      tagText: tags.join(' · '),
    });
  });

  const itemDiscount = originTotal - subtotal;
  const appliedPromos = [];
  if (itemDiscount > 0) {
    appliedPromos.push({ name: '单品优惠（特价/会员/第二份半价）', amountText: toYuan(itemDiscount) });
  }

  /* ---------- 4：整单折扣 ---------- */

  let orderDiscountAmt = 0;
  let bestDiscount = null;
  discountPromos.forEach((p) => {
    if (!bestDiscount || p.rate < bestDiscount.rate) bestDiscount = p;
  });
  if (bestDiscount && subtotal > 0) {
    orderDiscountAmt = subtotal - Math.round(subtotal * bestDiscount.rate);
    if (orderDiscountAmt > 0) {
      appliedPromos.push({ name: bestDiscount.name, amountText: toYuan(orderDiscountAmt) });
    }
  }
  const afterDiscount = subtotal - orderDiscountAmt;

  /* ---------- 5：满减 ---------- */

  let fullReduceAmt = 0;
  const matched = fullReducePromos.filter((p) => toCents(p.threshold) <= afterDiscount);

  if (matched.length) {
    if (settings.fullReduceMode === 'stack') {
      matched.forEach((p) => {
        fullReduceAmt += toCents(p.amount);
        appliedPromos.push({ name: p.name, amountText: toYuan(toCents(p.amount)) });
      });
    } else {
      // 择优：只享受减免最多的那一档
      const best = matched.reduce((a, b) => (toCents(b.amount) > toCents(a.amount) ? b : a));
      fullReduceAmt = toCents(best.amount);
      appliedPromos.push({ name: best.name, amountText: toYuan(fullReduceAmt) });
    }
  }
  fullReduceAmt = Math.min(fullReduceAmt, afterDiscount);
  const afterFullReduce = afterDiscount - fullReduceAmt;

  // 凑单提示：找到下一个够不到的满减档
  let nextFullReduceHint = '';
  const nextTier = fullReducePromos.find((p) => toCents(p.threshold) > afterDiscount);
  if (nextTier && totalQty > 0) {
    const gap = toCents(nextTier.threshold) - afterDiscount;
    nextFullReduceHint = `再点 ¥${toYuan(gap)} 可减 ¥${toYuan(toCents(nextTier.amount))}`;
  }

  /* ---------- 6：优惠券 / 我的券 / 兑换码 ---------- */

  // 可使用的「券」= 店铺公开券（coupon）+ 当前用户卡包里的已领限量券 + 已兑换码
  const walletTickets = store.getWalletTickets();
  const rawCoupons = [
    ...coupons.map((c) => ({
      id: c.id,
      kind: 'public',
      name: c.name,
      amount: toCents(c.amount),
      threshold: toCents(c.threshold),
    })),
    ...walletTickets.map((t) => ({
      id: t.id,
      kind: t.kind,
      name: t.name,
      amount: t.amount,
      threshold: t.threshold,
    })),
  ];

  const availableCoupons = rawCoupons.map((c) => {
    const usable = afterFullReduce > 0 && c.threshold <= afterFullReduce;
    return {
      ...c,
      amountText: toYuan(c.amount),
      thresholdText: toYuan(c.threshold),
      usable,
      hint: usable
        ? `可用，立减 ¥${toYuan(c.amount)}`
        : `满 ¥${toYuan(c.threshold)} 可用，还差 ¥${toYuan(Math.max(0, c.threshold - afterFullReduce))}`,
    };
  });

  // 自动推荐最划算的券
  const usableCoupons = availableCoupons.filter((c) => c.usable);
  let bestCouponId = '';
  if (usableCoupons.length) {
    bestCouponId = usableCoupons.reduce((a, b) => (b.amount > a.amount ? b : a)).id;
  }

  let couponAmt = 0;
  let usedCoupon = null;
  if (selectedCouponId) {
    const picked = availableCoupons.find((c) => c.id === selectedCouponId && c.usable);
    if (picked) {
      couponAmt = Math.min(picked.amount, afterFullReduce);
      usedCoupon = picked; // 携带 kind / id，供下单后消费卡包券
      appliedPromos.push({ name: picked.name, amountText: toYuan(couponAmt) });
    }
  }

  /* ---------- 7：打包费与应付 ---------- */

  const packFee = totalQty > 0 ? toCents(settings.packFee) : 0;
  const goodsPayable = Math.max(0, afterFullReduce - couponAmt);
  const payable = goodsPayable + packFee;
  const totalDiscount = itemDiscount + orderDiscountAmt + fullReduceAmt + couponAmt;

  const minOrderCents = toCents(settings.minOrder);
  const reachMinOrder = minOrderCents <= 0 || goodsPayable >= minOrderCents;

  return {
    lines,
    totalQty,
    isEmpty: totalQty === 0,

    originTotal,
    itemDiscount,
    subtotal,
    orderDiscountAmt,
    fullReduceAmt,
    couponAmt,
    packFee,
    totalDiscount,
    payable,

    originTotalText: toYuan(originTotal),
    subtotalText: toYuan(subtotal),
    itemDiscountText: toYuan(itemDiscount),
    orderDiscountText: toYuan(orderDiscountAmt),
    fullReduceText: toYuan(fullReduceAmt),
    couponText: toYuan(couponAmt),
    packFeeText: toYuan(packFee),
    totalDiscountText: toYuan(totalDiscount),
    payableText: toYuan(payable),

    appliedPromos,
    availableCoupons,
    usableCouponCount: usableCoupons.length,
    bestCouponId,
    usedCoupon,
    nextFullReduceHint,
    discountName: bestDiscount ? bestDiscount.name : '',
    memberMode: settings.memberMode,
    reachMinOrder,
    minOrderText: toYuan(minOrderCents),
  };
}

/** 菜品在菜单页展示用的价格信息 */
function dishPriceView(dish, settings) {
  const s = settings || store.getSettings();
  const origin = toCents(dish.price);
  let cur = origin;
  let label = '';

  if (dish.specialPrice != null && dish.specialPrice > 0 && toCents(dish.specialPrice) < origin) {
    cur = toCents(dish.specialPrice);
    label = '特价';
  } else if ((s.memberMode || store.isMember()) && dish.memberPrice != null && dish.memberPrice > 0 && toCents(dish.memberPrice) < origin) {
    cur = toCents(dish.memberPrice);
    label = '会员价';
  }

  return {
    priceText: toYuan(cur),
    originText: toYuan(origin),
    hasCut: cur < origin,
    cutLabel: label,
    saveText: toYuan(origin - cur),
    normalText: toYuan(origin), // 普通价（原价）
    memberText: dish.memberPrice != null && dish.memberPrice > 0 && toCents(dish.memberPrice) < origin
      ? toYuan(toCents(dish.memberPrice))
      : '', // 会员价（无会员价则为空）
  };
}

module.exports = { computeBill, dishPriceView, toCents, toYuan };
