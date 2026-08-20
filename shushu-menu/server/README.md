# 微信支付后端示例

这是「鼠鼠菜单」小程序对接微信支付所需的后端，零第三方依赖（纯 Node 内置模块），
实现微信支付 **API v3 / JSAPI** 的完整链路：

- `POST /pay/prepay` —— 小程序下单时调用：code 换 openid → 统一下单 → RSA 签名返回支付参数
- `POST /pay/notify` —— 微信支付结果回调：验签 → 更新订单状态
- `POST /pay/refund` —— 商家退款：调用微信退款 API
- `GET /pay/order/:out_trade_no` —— 查询订单状态
- `GET /health` —— 健康检查

## 一、为什么必须有后端

微信支付的**商户私钥、API v3 密钥**绝不能放进小程序（小程序会被反编译）。
「统一下单 → 签名 → 回调验签」只能由服务端完成。小程序端只负责 `wx.login` 拿 code、
`wx.requestPayment` 调起收银台。

## 二、开通微信支付（一次性）

1. 在 [微信公众平台](https://mp.weixin.qq.com) 注册小程序，拿到 `AppID` 和 `AppSecret`（开发 → 开发管理 → 开发设置）。
2. 在 [微信支付商户平台](https://pay.weixin.qq.com) 用营业执照开通商户号，拿到 `商户号 mchid`。
3. 商户平台 → 账户中心 → API 安全：
   - 申请 **API 证书**，下载得到 `apiclient_key.pem`（私钥）和证书序列号 `serial_no`。
   - 设置 **APIv3 密钥**（32 位，自定，妥善保管）。
   - 下载 **微信支付平台证书**（用于回调验签，文件名常为 `wechatpay_xxx.pem`）。
4. 把 `apiclient_key.pem` 和平台证书放到本目录（或任意路径，用环境变量指定）。

## 三、配置并启动

把配置填进 `server.js` 顶部的 `CONFIG`，或用环境变量：

```bash
export MCH_ID="你的商户号"
export MCH_SERIAL_NO="你的证书序列号"
export MCH_PRIVATE_KEY_PATH="./apiclient_key.pem"
export API_V3_KEY="你的32位v3密钥"
export APP_ID="你的小程序appid"
export APP_SECRET="你的小程序appsecret"
export NOTIFY_URL="https://你的域名/pay/notify"
export PLATFORM_CERT_PATH="./wechatpay_platform.pem"
export PORT=3000

node server.js
```

## 四、重要注意

- **回调地址必须是公网 https**。本地开发可用内网穿透（如 cpolar / 花生壳 / ngrok）
  把 `https://xxx` 转发到本机 `3000` 端口，再填入 `NOTIFY_URL` 和域名配置。
- 小程序端 `wx.requestPayment` 需要先在**公众平台 → 微信支付 → 关联商户号**，
  否则会报「商户号未关联 appid」。
- 生产环境务必：用数据库存订单、对回调做幂等处理、金额以「分」为整数计算、
  私钥/密钥放服务端密钥托管（不要提交进 git）。
- 该示例是教学用途，支付金额、验签逻辑已按 v3 规范实现，但请在上线前做充分联调。

## 五、小程序端怎么接

1. 小程序「设置 → 支付设置」打开「启用微信支付」，填写本后端的公网地址。
2. 下单时 `utils/pay.js` 会自动走 `wx.login → /pay/prepay → wx.requestPayment`。
3. 未配置时保持「模拟支付」，可先跑通全流程再切真实支付。
