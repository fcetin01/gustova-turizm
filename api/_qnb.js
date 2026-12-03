// QNB PayFor 3D yardımcıları (sipariş sayfaları için). otelgusto/src/payment.js ile aynı imza formülleri.
// Ortam değişkenleri (Vercel → Settings → Environment Variables):
//   QNB_MERCHANT_ID, QNB_USER_CODE, QNB_USER_PASS, QNB_MERCHANT_PASS (3D anahtarı), QNB_RELAY_KEY  — gizli
//   QNB_ENV = "prod" | "test" (varsayılan test), QNB_MBR_ID = "5", QNB_RELAY_URL = "https://pos.otelgusto.com"
// Banka canlıda 3D başlatma isteğini yalnız tanımlı sabit IP'den kabul eder (M047) → istek aktarıcıdan (49.12.240.214) çıkar.
const crypto = require("crypto");

const sha1b64 = (s) => crypto.createHash("sha1").update(s, "utf8").digest("base64");

function config(env) {
  const prod = env.QNB_ENV === "prod";
  const relayUrl = String(env.QNB_RELAY_URL || "https://pos.otelgusto.com").replace(/\/+$/, "");
  return {
    prod,
    mbrId: String(env.QNB_MBR_ID || "5"),
    merchantId: env.QNB_MERCHANT_ID, userCode: env.QNB_USER_CODE, userPass: env.QNB_USER_PASS, merchantPass: env.QNB_MERCHANT_PASS,
    relay3d: env.QNB_RELAY_KEY ? { url: relayUrl + (prod ? "/qnb/prod3d" : "/qnb/test3d"), key: env.QNB_RELAY_KEY } : null,
    gateway3d: (prod ? "https://vpos.qnb.com.tr" : "https://vpostest.qnb.com.tr") + "/Gateway/Default.aspx",
  };
}

const hazir = (c) => !!(c.merchantId && c.userCode && c.userPass && c.merchantPass && (c.relay3d || !c.prod));

const formHash = (f, merchantPass) =>
  sha1b64(f.MbrId + f.OrderId + f.PurchAmount + f.OkUrl + f.FailUrl + f.TxnType + f.InstallmentCount + f.Rnd + merchantPass);

const responseHash = (r, c) =>
  sha1b64(c.merchantId + c.merchantPass + (r.OrderId || "") + (r.AuthCode || "") + (r.ProcReturnCode || "") + (r["3DStatus"] || "") + (r.ResponseRnd || "") + c.userCode);

function luhn(pan) {
  let s = 0, alt = false;
  for (let i = pan.length - 1; i >= 0; i--) {
    let d = pan.charCodeAt(i) - 48;
    if (alt) { d *= 2; if (d > 9) d -= 9; }
    s += d; alt = !alt;
  }
  return s % 10 === 0;
}

// Satış (Auth = doğrudan çekim), TL. Kart bilgisi yalnız iletilir; saklanmaz, kayda yazılmaz.
async function baslat(env, { orderId, tutarTl, donusUrl, kart }, fetchImpl = fetch) {
  const c = config(env);
  const f = {
    MbrId: c.mbrId, MerchantID: c.merchantId, UserCode: c.userCode, OrderId: orderId, Lang: "TR",
    SecureType: "3DPay", TxnType: "Auth", PurchAmount: tutarTl.toFixed(2), InstallmentCount: "0", Currency: "949",
    OkUrl: donusUrl, FailUrl: donusUrl, Rnd: crypto.randomBytes(10).toString("hex"),
  };
  f.Hash = formHash(f, c.merchantPass);
  const body = new URLSearchParams({ ...f, CardHolderName: kart.ad, Pan: kart.pan, Expiry: kart.skt, Cvv2: kart.cvv }).toString();
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetchImpl(c.relay3d ? c.relay3d.url : c.gateway3d, {
      method: "POST", body, signal: ctl.signal, redirect: "manual",
      headers: { "Content-Type": "application/x-www-form-urlencoded", ...(c.relay3d ? { "X-Relay-Key": c.relay3d.key } : {}) },
    });
    const html = await r.text();
    if (!r.ok || !/<form[\s>]/i.test(html)) return { ok: false, mesaj: `banka yanıtı beklenmedik (HTTP ${r.status})` };
    return { ok: true, html };
  } catch (e) {
    return { ok: false, mesaj: e && e.name === "AbortError" ? "banka zaman aşımı" : "bankaya ulaşılamadı" };
  } finally { clearTimeout(tm); }
}

function dogrula(env, r) {
  const c = config(env);
  const imzaOk = !!r.ResponseHash && r.ResponseHash === responseHash(r, c);
  const ok = imzaOk && r["3DStatus"] === "1" && r.ProcReturnCode === "00";
  return { ok, imzaOk, orderId: String(r.OrderId || ""), authCode: String(r.AuthCode || ""), kod: String(r.ProcReturnCode || ""),
    mesaj: String(r.ErrMsg || "").trim().slice(0, 200) };
}

module.exports = { config, hazir, formHash, responseHash, luhn, baslat, dogrula };
