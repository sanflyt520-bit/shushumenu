/**
 * 在 Node 里模拟 wx.getStorageSync/setStorageSync，验证优惠计算引擎。
 * 不改动小程序源码，纯读取 utils/price.js 与 utils/store.js。
 */
const path = require('path');

const mem = {};
global.wx = {
  getStorageSync: (k) => (k in mem ? mem[k] : ''),
  setStorageSync: (k, v) => { mem[k] = JSON.parse(JSON.stringify(v)); },
  removeStorageSync: (k) => { delete mem[k]; },
  showToast: () => {},
};

const base = path.join(__dirname, '..', 'shushu-menu', 'utils');
const store = require(path.join(base, 'store.js'));
const price = require(path.join(base, 'price.js'));

let pass = 0;
let fail = 0;
const eq = (label, actual, expected) => {
  const ok = String(actual) === String(expected);
  if (ok) { pass++; console.log(`  ✓ ${label} = ${actual}`); }
  else { fail++; console.log(`  ✗ ${label} → 实际 ${actual}，期望 ${expected}`); }
};

store.seedIfEmpty();
const dishes = store.getDishes();
const byName = (n) => dishes.find((d) => d.name === n);

console.log('\n=== 用例 1：特价优先于原价 ===');
store.clearCart();
store.setCartQty(byName('爆汁鸡腿饭').id, 1); // 原价 26，特价 19.9
let bill = price.computeBill();
eq('原价小计', bill.originTotalText, '26.00');
eq('单品优惠', bill.itemDiscountText, '6.10');
eq('小计', bill.subtotalText, '19.90');

console.log('\n=== 用例 2：会员价开启后生效（特价仍优先） ===');
store.saveSettings({ memberMode: true });
store.clearCart();
store.setCartQty(byName('番茄牛腩面').id, 1); // 原价 28，会员 25
bill = price.computeBill();
eq('会员价小计', bill.subtotalText, '25.00');
store.saveSettings({ memberMode: false });

console.log('\n=== 用例 3：第二份半价（2 杯奶盖茶，单价 15）===');
store.clearCart();
store.setCartQty(byName('芝士奶盖茶').id, 2);
bill = price.computeBill();
// 15*2 = 30，其中一杯半价 7.5 → 22.5
eq('两杯小计', bill.subtotalText, '22.50');

console.log('\n=== 用例 4：3 杯只有 1 杯半价（每满 2 件减 1 次）===');
store.setCartQty(byName('芝士奶盖茶').id, 3);
bill = price.computeBill();
eq('三杯小计', bill.subtotalText, '37.50'); // 45 - 7.5

console.log('\n=== 用例 5：满减择优（默认 best）===');
store.saveSettings({ fullReduceMode: 'best', packFee: 0 });
store.clearCart();
// 凑到 100 以上：番茄牛腩面 28 x 4 = 112
store.setCartQty(byName('番茄牛腩面').id, 4);
bill = price.computeBill();
eq('小计', bill.subtotalText, '112.00');
eq('择优满减（应取满100减20）', bill.fullReduceText, '20.00');

console.log('\n=== 用例 6：满减叠加（stack，验证设置页开关修复）===');
store.saveSettings({ fullReduceMode: 'stack' });
bill = price.computeBill();
// 满50减8 + 满100减20 = 28
eq('叠加满减', bill.fullReduceText, '28.00');
store.saveSettings({ fullReduceMode: 'best' });

console.log('\n=== 用例 7：优惠券在满减之后判断门槛 ===');
store.saveSettings({ packFee: 0 });
store.clearCart();
store.setCartQty(byName('番茄牛腩面').id, 4); // 112 - 20(满减) = 92
bill = price.computeBill();
eq('满减后金额', (bill.subtotal - bill.fullReduceAmt) / 100, 92);
const coupon15 = bill.availableCoupons.find((c) => c.name === '会员日 15 元券');
eq('满80券可用', coupon15.usable, 'true');
bill = price.computeBill({ selectedCouponId: coupon15.id });
eq('用券后应付', bill.payableText, '77.00'); // 92 - 15

console.log('\n=== 用例 8：打包费叠加在最后 ===');
store.saveSettings({ packFee: 2 });
bill = price.computeBill({ selectedCouponId: coupon15.id });
eq('含打包费应付', bill.payableText, '79.00');

console.log('\n=== 用例 9：空购物车不收打包费 ===');
store.clearCart();
bill = price.computeBill();
eq('空车应付', bill.payableText, '0.00');
eq('空车标记', bill.isEmpty, 'true');

console.log('\n=== 用例 10：优惠不会把金额减成负数 ===');
store.saveSettings({ packFee: 0, fullReduceMode: 'stack' });
store.upsertPromo({ type: 'fullReduce', name: '测试满10减9', threshold: 10, amount: 9 });
store.clearCart();
store.setCartQty(byName('双皮奶').id, 1); // 11 元
bill = price.computeBill();
const nonNegative = Number(bill.payableText) >= 0;
eq('应付非负', nonNegative, 'true');

console.log('\n=== 用例 11：金额精度（0.1+0.2 类误差）===');
store.clearCart();
store.upsertDish({ name: '精度测试', category: '甜品', price: 0.1 });
const t = store.getDishes().find((d) => d.name === '精度测试');
store.setCartQty(t.id, 3);
store.savePromos([]);
bill = price.computeBill();
eq('0.1 x 3', bill.subtotalText, '0.30');

console.log('\n=== 用例 12：限量领券进入卡包并参与结算 ===');
store.saveSettings({ packFee: 0, fullReduceMode: 'best' });
store.clearCart();
const claimPromo = store.upsertPromo({ type: 'claim', name: '测试领券 满30减8', threshold: 30, amount: 8, total: 100, perUserLimit: 1 }).promo;
store.setCartQty(byName('番茄牛腩面').id, 2); // 56 元
const r1 = store.claimLimitedCoupon(claimPromo.id);
eq('首次领取成功', r1.ok, 'true');
const r2 = store.claimLimitedCoupon(claimPromo.id);
eq('超每人限领被拒', r2.ok, 'false');
eq('已领计数=1', store.getPromo(claimPromo.id).claimed, 1);
bill = price.computeBill();
const claimTicket = bill.availableCoupons.find((c) => c.kind === 'claim');
eq('卡包领券出现在可用券', !!claimTicket, 'true');
bill = price.computeBill({ selectedCouponId: claimTicket.id });
eq('用领券减 8', bill.couponText, '8.00');
eq('应付=48', bill.payableText, '48.00');

console.log('\n=== 用例 13：兑换码兑换并参与结算（一码一人一次）===');
store.createCodeBatch({ name: '测试兑换码 满50减12', threshold: 50, amount: 12, count: 3 });
const codeBatch = store.getCodeBatches()[0];
store.clearCart();
store.setCartQty(byName('番茄牛腩面').id, 2); // 56 元
const rr1 = store.redeemCode(codeBatch.codes[0].code.toLowerCase()); // 小写也能识别
eq('兑换成功', rr1.ok, 'true');
const rr2 = store.redeemCode(codeBatch.codes[0].code);
eq('重复兑换被拒', rr2.ok, 'false');
const rr3 = store.redeemCode('NOPE0000');
eq('无效码被拒', rr3.ok, 'false');
eq('卡包码数=1', store.getWallet().codes.length, 1);
bill = price.computeBill();
const codeTicket = bill.availableCoupons.find((c) => c.kind === 'code');
eq('兑换码券出现在可用券', !!codeTicket, 'true');
bill = price.computeBill({ selectedCouponId: codeTicket.id });
eq('用兑换码减 12', bill.couponText, '12.00');
eq('应付=44', bill.payableText, '44.00');

console.log('\n=== 用例 14：下单后一次性券被消耗 ===');
store.clearCart();
store.setCartQty(byName('番茄牛腩面').id, 2);
bill = price.computeBill();
const ct = bill.availableCoupons.find((c) => c.kind === 'claim');
bill = price.computeBill({ selectedCouponId: ct.id });
store.addOrder(bill, '');
eq('下单后卡包领券清空', store.getWallet().coupons.length, 0);
eq('兑换码仍在（本次未用）', store.getWallet().codes.length, 1);

console.log('\n=== 用例 15：商家后台 CDK 解锁 / 锁定 ===');
store.lockAdmin();
eq('初始未解锁', store.isAdminUnlocked(), false);
eq('错误 CDK 被拒', store.verifyAdminCode('WRONGCDK').ok, false);
eq('正确 CDK 解锁', store.verifyAdminCode('SHUSHUADMIN').ok, true);
eq('解锁后状态', store.isAdminUnlocked(), true);
store.lockAdmin();
eq('锁定后回到未解锁', store.isAdminUnlocked(), false);
store.saveSettings({ adminCode: 'mouseadmin' });
eq('CDK 大小写不敏感', store.verifyAdminCode('MOUSEADMIN').ok, true);
store.lockAdmin();

console.log('\n=== 用例 16：订单支付状态（未支付 → 已支付）===');
store.clearCart();
store.setCartQty(byName('黄金薯角').id, 1);
bill = price.computeBill();
const o16 = store.addOrder(bill, '');
eq('新订单初始未支付', o16.status, 'unpaid');
store.markOrderPaid(o16.id, 'mock');
const paid16 = store.getOrders().find((x) => x.id === o16.id);
eq('模拟支付后已支付', paid16.status, 'paid');
eq('支付方式=mock', paid16.payMethod, 'mock');

console.log('\n=== 用例 17：取餐号 / 制作进度 / 退款 ===');
store.clearCart();
store.setCartQty(byName('黄金薯角').id, 1);
bill = price.computeBill();
const o17 = store.addOrder(bill, '');
eq('取餐号以 A 开头', /^A\d{2}$/.test(o17.pickupNo), 'true');
eq('初始进度 pending', o17.phase, 'pending');
store.markOrderPaid(o17.id, 'mock');
eq('未支付不能推进', store.advanceOrderPhase('nonexist').ok, 'false');
eq('推进到制作中', store.advanceOrderPhase(o17.id).phase, 'making');
eq('推进到可取餐', store.advanceOrderPhase(o17.id).phase, 'ready');
eq('推进到已完成', store.advanceOrderPhase(o17.id).phase, 'done');
eq('已完成不能再推进', store.advanceOrderPhase(o17.id).ok, 'false');
eq('已支付订单可退款', store.refundOrder(o17.id, '测试退款').ok, 'true');
const after17 = store.getOrders().find((x) => x.id === o17.id);
eq('退款后状态 refunded', after17.status, 'refunded');
eq('退款原因已记录', after17.refundReason, '测试退款');
eq('已退款订单不能再退', store.refundOrder(o17.id, '再次退款').ok, 'false');

console.log('\n=== 用例 18：免费入会后享受会员价 ===');
store.saveSettings({ memberMode: false });
store.clearCart();
store.setCartQty(byName('番茄牛腩面').id, 1); // 原价 28，会员 25
bill = price.computeBill();
eq('未入会按原价', bill.subtotalText, '28.00');
store.joinMember();
eq('已入会状态', store.isMember(), 'true');
bill = price.computeBill();
eq('入会后按会员价', bill.subtotalText, '25.00');

console.log('\n=== 用例 19：会员资料 / 积分 / 等级 / 支付累加积分 ===');
store.joinMember({ nickname: '鼠鼠', phone: '13800138000' });
const m19 = store.getMember();
eq('会员昵称', m19.nickname, '鼠鼠');
eq('会员手机号', m19.phone, '13800138000');
store.addMemberPoints(80);
eq('加 80 分后 = 80', store.getMember().points, 80);
eq('80 分为普通会员', store.getMemberLevel(80).name, '普通会员');
eq('100 分为银卡会员', store.getMemberLevel(100).name, '银卡会员');
eq('500 分为金卡会员', store.getMemberLevel(500).name, '金卡会员');
store.saveSettings({ packFee: 2 }); // 恢复打包费（前例曾设为 0）
store.clearCart();
store.setCartQty(byName('黄金薯角').id, 1); // 已入会，会员价 10 + 打包费 2 = 12
bill = price.computeBill();
const o19 = store.addOrder(bill, '');
store.markOrderPaid(o19.id, 'mock');
eq('支付后积分累加 12', store.getMember().points, 92);

console.log(`\n========== 通过 ${pass} 项，失败 ${fail} 项 ==========`);
process.exit(fail === 0 ? 0 : 1);
