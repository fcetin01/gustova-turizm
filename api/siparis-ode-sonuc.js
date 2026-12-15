// QNB 3D dönüşü (OkUrl/FailUrl). İmza doğrulanır, sonuç Fatih'e bildirilir (e-posta + Telegram),
// misafir kendi sipariş sayfasına ?odeme=ok|red ile döner.
const qnb = require("./_qnb");
const SIPARIS = require("./_siparisler");
const bildir = require("./_bildir");
const icBilgi = require("./_icbilgi");

function alanlar(req) {
  let b = req.body;
  if (typeof b === "string") b = Object.fromEntries(new URLSearchParams(b));
  return b && typeof b === "object" ? b : {};
}
const tl = (x) => Number(x).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function handler(req, res, deps = {}) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.statusCode = 405; res.setHeader("Allow", "POST"); return res.end(); }
  const env = deps.env || process.env, liste = deps.siparisler || SIPARIS, bil = deps.bildir || bildir;
  const r = alanlar(req);
  const v = qnb.dogrula(env, r);
  // OrderId = "GS" + slug'ın son 6 karakteri + zaman → slug'ı bul
  const kisa = v.orderId.slice(2, 8).toLowerCase();
  const slug = Object.keys(liste).find((k) => k.slice(-6).toLowerCase() === kisa) || "";
  const s = slug ? liste[slug] : null;
  const tutarOk = !r.PurchAmount || !s || Math.abs(Number(String(r.PurchAmount).replace(",", ".")) - s.tutar_tl) < 0.01;
  const ok = v.ok && !!s && tutarOk;

  const satirlar = [
    "Sipariş: " + (s ? s.aciklama + " (" + slug + ")" : "bilinmiyor"),
    "Tutar: " + (s ? tl(s.tutar_tl) + " TL" : String(r.PurchAmount || "")),
    "Sipariş no (banka): " + v.orderId,
    "Onay kodu: " + (v.authCode || "-"),
    "Banka kodu: " + (v.kod || "-") + (v.mesaj ? " · " + v.mesaj : ""),
    v.imzaOk ? "" : "UYARI: banka imzası doğrulanamadı — POS panelinden kontrol edin.",
    tutarOk ? "" : "UYARI: dönen tutar siparişle uyuşmuyor — POS panelinden kontrol edin.",
  ].filter(Boolean).join("\n")
    + (ok && s && s.ic ? "\n\n════ İÇ BİLGİ — ALIM FÖYÜ (müşteriye iletmeyin) ════\n" + icBilgi(env, s.ic) : "");
  await bil((ok ? "💳 Kart ödemesi ALINDI — " : "⚠️ Kart ödemesi olmadı — ") + (s ? s.aciklama : v.orderId), satirlar);

  res.statusCode = 303;
  res.setHeader("Location", slug ? "/siparis/" + encodeURIComponent(slug) + "?odeme=" + (ok ? "ok" : "red") + "#odeme" : "/");
  res.end();
}

module.exports = handler;
module.exports.handler = handler;
