// GEÇİCİ teşhis (03.12): gizli değer göstermez, yalnız ayarların okunup okunmadığını söyler. Denemeden sonra silinecek.
const qnb = require("./_qnb");
module.exports = (req, res) => {
  const c = qnb.config(process.env), m = String(c.merchantId || "");
  const uz = (k) => String(process.env[k] || "").length;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({
    QNB_ENV: JSON.stringify(process.env.QNB_ENV || null), prod: c.prod, mbrId: c.mbrId,
    merchantId: m ? m.slice(0, 4) + "…" + m.slice(-3) + " (" + m.length + " hane)" : null,
    relay: c.relay3d ? c.relay3d.url : null, hazir: qnb.hazir(c),
    uzunluk: { USER_CODE: uz("QNB_USER_CODE"), USER_PASS: uz("QNB_USER_PASS"), MERCHANT_PASS: uz("QNB_MERCHANT_PASS"), RELAY_KEY: uz("QNB_RELAY_KEY") },
    bosluk: ["QNB_MERCHANT_ID","QNB_USER_CODE","QNB_USER_PASS","QNB_MERCHANT_PASS","QNB_RELAY_KEY","QNB_ENV"].filter((k) => /^\s|\s$/.test(process.env[k] || "")),
  }));
};
