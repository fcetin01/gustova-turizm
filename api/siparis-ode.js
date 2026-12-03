// Sipariş sayfası kart formu → QNB 3D (Auth, TL). Tarayıcı bu adrese normal form POST'u yapar;
// banka 3D yönlendirme HTML'i döner, o HTML aynen tarayıcıya verilir (kart sahibinin bankasının SMS ekranına gider).
// Tutar yalnız api/_siparisler.js'ten okunur. Kart bilgisi saklanmaz, kayda yazılmaz, hata mesajına konmaz.
const qnb = require("./_qnb");
const SIPARIS = require("./_siparisler");

function alanlar(req) {
  let b = req.body;
  if (typeof b === "string") b = Object.fromEntries(new URLSearchParams(b));
  return b && typeof b === "object" ? b : {};
}
const geri = (res, slug, kod) => {
  res.statusCode = 303;
  res.setHeader("Location", "/siparis/" + encodeURIComponent(slug || "") + "?odeme=" + kod + "#odeme");
  res.end();
};

async function handler(req, res, deps = {}) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.statusCode = 405; res.setHeader("Allow", "POST"); return res.end(); }
  const env = deps.env || process.env, liste = deps.siparisler || SIPARIS;
  const b = alanlar(req);
  const slug = String(b.slug || "").slice(0, 80);
  const s = Object.prototype.hasOwnProperty.call(liste, slug) ? liste[slug] : null;
  if (!s || !s.aktif || !(s.tutar_tl > 0)) return geri(res, slug, "kapali");
  if (String(b.web || "")) return geri(res, slug, "hata"); // bot tuzağı

  const pan = String(b.pan || "").replace(/\D/g, "");
  const skt = String(b.skt || "").replace(/\D/g, ""); // AAYY
  const cvv = String(b.cvv || "").replace(/\D/g, "");
  const ad = String(b.ad || "").replace(/[^\p{L} .'-]/gu, "").trim().slice(0, 50);
  const ay = +skt.slice(0, 2), yil = 2000 + +skt.slice(2, 4), simdi = new Date();
  const sktOk = skt.length === 4 && ay >= 1 && ay <= 12 && (yil > simdi.getFullYear() || (yil === simdi.getFullYear() && ay >= simdi.getMonth() + 1));
  if (pan.length < 15 || pan.length > 19 || !qnb.luhn(pan) || !sktOk || !/^\d{3,4}$/.test(cvv) || ad.length < 3 || b.onay !== "1")
    return geri(res, slug, "kart");

  const c = qnb.config(env);
  if (!qnb.hazir(c)) return geri(res, slug, "kapali");

  const orderId = ("GS" + slug.slice(-6) + Date.now().toString(36)).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const host = deps.host || "https://gustovaturizm.com";
  const r = await qnb.baslat(env, { orderId, tutarTl: s.tutar_tl, donusUrl: host + "/api/siparis-ode-sonuc", kart: { ad, pan, skt, cvv } }, deps.fetch || fetch);
  if (!r.ok) { console.error("3D başlatılamadı", slug, orderId, r.mesaj); return geri(res, slug, "banka"); }
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end(r.html);
}

module.exports = handler;
module.exports.handler = handler;
