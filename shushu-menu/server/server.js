/**
 * 鼠鼠菜单 · 微信支付后端示例（微信支付 API v3 / JSAPI）
 *
 * 零第三方依赖：只用 Node 内置 http / https / crypto / fs。
 * 运行：node server.js
 *
 * 为什么必须要有后端：
 *   商户号(mchid)、API v3 密钥、商户 API 私钥都绝不能放在小程序里（会被反编译）。
 *   「统一下单 → 签名 → 回调验签」必须由服务端完成。
 *
 * 使用前请先填好下面的配置（去 https://pay.weixin.qq.com 开通微信支付商户号）：
 *   - MCH_ID            商户号
 *   - MCH_SERIAL_NO     商户 API 证书序列号（商户平台 → API 安全 → API 证书）
 *   - MCH_PRIVATE_KEY   商户 API 私钥文件 apiclient_key.pem 的路径
 *   - API_V3_KEY        商户 API v3 密钥（32 位，商户平台自行设置）
 *   - APP_ID / APP_SECRET  小程序 appid 与 appsecret（小程序后台 → 开发管理）
 *   - NOTIFY_URL        支付回调地址，必须是公网可访问的 https 地址
 *   - PLATFORM_CERT     微信支付平台证书(公钥)路径，用于回调验签
 */
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/* ==================== 配置（按需修改） ==================== */
const CONFIG = {
  MCH_ID: process.env.MCH_ID || '',            // 商户号
  MCH_SERIAL_NO: process.env.MCH_SERIAL_NO || '', // 商户证书序列号
  MCH_PRIVATE_KEY_PATH: process.env.MCH_PRIVATE_KEY_PATH || path.join(__dirname, 'apiclient_key.pem'),
  API_V3_KEY: process.env.API_V3_KEY || '',    // v3 密钥（32 位）
  APP_ID: process.env.APP_ID || 'wx6edfc966343b9f71',
  APP_SECRET: process.env.APP_SECRET || '',
  NOTIFY_URL: process.env.NOTIFY_URL || 'https://your.domain.com/pay/notify',
  PLATFORM_CERT_PATH: process.env.PLATFORM_CERT_PATH || path.join(__dirname, 'wechatpay_platform.pem'),
  PORT: Number(process.env.PORT) || 3000,
};

/* ==================== 工具 ==================== */

/** 读取商户私钥（懒加载） */
let _privateKey = null;
function getPrivateKey() {
  if (_privateKey) return _privateKey;
  _privateKey = fs.readFileSync(CONFIG.MCH_PRIVATE_KEY_PATH, 'utf8');
  return _privateKey;
}

function nonce(len = 32) {
  return crypto.randomBytes(len).toString('hex');
}

/** HTTPS 请求封装 */
function httpsRequest({ hostname, path, method = 'GET', headers = {}, body }) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = https.request(
      {
        hostname,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(data); } catch (e) { /* ignore */ }
          resolve({ status: res.statusCode, data: json, raw: data });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

/** 读取 JSON 请求体 */
function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); } catch (e) { resolve({}); }
    });
  });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

/* ==================== 微信支付 V3 签名 ==================== */

/**
 * 生成 V3 请求的 Authorization 头
 * 签名串：method\ncanonicalUrl\ntimestamp\nnonce\nbody\n
 */
function buildAuthorization(method, urlPath, bodyStr) {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonceStr = nonce();
  const message = `${method}\n${urlPath}\n${timestamp}\n${nonceStr}\n${bodyStr}\n`;
  const signature = crypto
    .sign('RSA-SHA256', Buffer.from(message), getPrivateKey())
    .toString('base64');

  return (
    `WECHATPAY2-SHA256-RSA2048 ` +
    `mchid="${CONFIG.MCH_ID}",` +
    `nonce_str="${nonceStr}",` +
    `signature="${signature}",` +
    `timestamp="${timestamp}",` +
    `serial_no="${CONFIG.MCH_SERIAL_NO}"`
  );
}

/* ==================== 业务接口 ==================== */

/** 1) 小程序 code 换 openid */
async function code2session(code) {
  const res = await httpsRequest({
    hostname: 'api.weixin.qq.com',
    path: `/sns/jscode2session?appid=${CONFIG.APP_ID}&secret=${CONFIG.APP_SECRET}&js_code=${code}&grant_type=authorization_code`,
  });
  if (!res.data || !res.data.openid) {
    throw new Error(`获取 openid 失败：${res.data && res.data.errmsg}`);
  }
  return res.data.openid;
}

/** 2) JSAPI 统一下单，返回 prepay_id */
async function jsapiOrder({ openid, outTradeNo, amount, description }) {
  const urlPath = '/v3/pay/transactions/jsapi';
  const body = {
    appid: CONFIG.APP_ID,
    mchid: CONFIG.MCH_ID,
    description: description || '鼠鼠菜单订单',
    out_trade_no: outTradeNo,
    notify_url: CONFIG.NOTIFY_URL,
    amount: { total: amount, currency: 'CNY' }, // total 单位：分
    payer: { openid },
  };
  const bodyStr = JSON.stringify(body);
  const res = await httpsRequest({
    hostname: 'api.mch.weixin.qq.com',
    path: urlPath,
    method: 'POST',
    headers: { Authorization: buildAuthorization('POST', urlPath, bodyStr) },
    body,
  });
  if (res.status !== 200 || !res.data || !res.data.prepay_id) {
    throw new Error(`统一下单失败：${res.data && res.data.message}`);
  }
  return res.data.prepay_id;
}

/** 3) 生成 wx.requestPayment 需要的支付参数（RSA 签名） */
function buildPayParams(prepayId) {
  const timeStamp = Math.floor(Date.now() / 1000).toString();
  const nonceStr = nonce();
  const pkg = `prepay_id=${prepayId}`;
  const message = `${CONFIG.APP_ID}\n${timeStamp}\n${nonceStr}\n${pkg}\n`;
  const paySign = crypto
    .sign('RSA-SHA256', Buffer.from(message), getPrivateKey())
    .toString('base64');

  return {
    timeStamp,
    nonceStr,
    package: pkg,
    signType: 'RSA',
    paySign,
  };
}

/** 发起退款（微信支付 v3 退款 API） */
async function refund({ outTradeNo, amount, reason }) {
  const urlPath = '/v3/refund/domestic/refunds';
  const body = {
    out_trade_no: outTradeNo,
    out_refund_no: `R${outTradeNo}${Date.now()}`,
    reason: reason || '商家退款',
    amount: { refund: amount, total: amount, currency: 'CNY' }, // 示例为全额退
  };
  const bodyStr = JSON.stringify(body);
  const res = await httpsRequest({
    hostname: 'api.mch.weixin.qq.com',
    path: urlPath,
    method: 'POST',
    headers: { Authorization: buildAuthorization('POST', urlPath, bodyStr) },
    body,
  });
  if (res.status !== 200 || !res.data) {
    throw new Error(`退款失败：${res.data && res.data.message}`);
  }
  return res.data; // 退款状态：SUCCESS / PROCESSING
}

/** 4) 回调验签（用微信支付平台证书公钥验证） */
function verifyNotify(timestamp, nonce, bodyStr, signature) {
  try {
    const publicKey = fs.readFileSync(CONFIG.PLATFORM_CERT_PATH, 'utf8');
    const message = `${timestamp}\n${nonce}\n${bodyStr}\n`;
    return crypto.verify(
      'RSA-SHA256',
      Buffer.from(message),
      publicKey,
      Buffer.from(signature, 'base64')
    );
  } catch (e) {
    return false;
  }
}

/* ==================== 简易订单存储（演示，生产请换数据库） ==================== */
const orders = new Map(); // out_trade_no -> { status }

/* ==================== HTTP 路由 ==================== */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const route = `${req.method} ${url.pathname}`;

  try {
    // 健康检查
    if (route === 'GET /health') {
      return sendJson(res, 200, { ok: true });
    }

    // 统一下单 + 生成支付参数（小程序端调用）
    if (route === 'POST /pay/prepay') {
      const body = await readBody(req);
      if (!body.code || !body.out_trade_no || !body.amount) {
        return sendJson(res, 400, { msg: '缺少参数 code / out_trade_no / amount' });
      }

      const openid = await code2session(body.code);
      const prepayId = await jsapiOrder({
        openid,
        outTradeNo: body.out_trade_no,
        amount: body.amount,
        description: body.desc,
      });

      orders.set(body.out_trade_no, { status: 'unpaid', openid, amount: body.amount });

      return sendJson(res, 200, { prepay_id: prepayId, ...buildPayParams(prepayId) });
    }

    // 支付结果回调（微信服务器异步通知）
    if (route === 'POST /pay/notify') {
      const bodyStr = await new Promise((resolve) => {
        let d = '';
        req.on('data', (c) => (d += c));
        req.on('end', () => resolve(d));
      });
      const timestamp = req.headers['wechatpay-timestamp'];
      const nonce = req.headers['wechatpay-nonce'];
      const signature = req.headers['wechatpay-signature'];

      // 验签（强烈建议开启；未配置平台证书时这里会返回 false 从而拒收）
      if (!verifyNotify(timestamp, nonce, bodyStr, signature)) {
        return sendJson(res, 401, { code: 'FAIL', message: '验签失败' });
      }

      const data = JSON.parse(bodyStr);
      const outTradeNo = data.out_trade_no;
      if (data.trade_state === 'SUCCESS') {
        orders.set(outTradeNo, { ...orders.get(outTradeNo), status: 'paid', transactionId: data.transaction_id });
        console.log(`✅ 订单 ${outTradeNo} 支付成功`);
      }

      // 微信要求成功时返回 200 + {"code":"SUCCESS"}，否则会重复通知
      return sendJson(res, 200, { code: 'SUCCESS', message: '成功' });
    }

    // 查询订单状态
    if (route.startsWith('GET /pay/order/')) {
      const outTradeNo = url.pathname.split('/').pop();
      return sendJson(res, 200, orders.get(outTradeNo) || { status: 'not_found' });
    }

    // 退款（商家端对已支付订单发起）
    if (route === 'POST /pay/refund') {
      const body = await readBody(req);
      if (!body.out_trade_no || !body.amount) {
        return sendJson(res, 400, { msg: '缺少参数 out_trade_no / amount' });
      }
      const data = await refund({
        outTradeNo: body.out_trade_no,
        amount: body.amount,
        reason: body.reason,
      });
      const o = orders.get(body.out_trade_no);
      if (o) o.status = 'refunded';
      return sendJson(res, 200, data);
    }

    return sendJson(res, 404, { msg: 'Not Found' });
  } catch (e) {
    console.error('接口错误：', e.message);
    return sendJson(res, 500, { msg: e.message });
  }
});

server.listen(CONFIG.PORT, () => {
  console.log(`微信支付后端已启动：http://localhost:${CONFIG.PORT}`);
  if (!CONFIG.MCH_ID || !CONFIG.API_V3_KEY) {
    console.warn('⚠️  尚未配置 MCH_ID / API_V3_KEY，统一下单会失败。请先开通微信支付商户号并填写配置。');
  }
});
