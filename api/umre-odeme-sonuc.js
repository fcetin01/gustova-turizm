// QNB 3D dönüşü (umre ödeme, oda oda). İmza doğrulanır; tutar ve odalar teklif sunucusundaki ayırma kaydıyla eşleştirilir,
// Fatih'e bildirilir (e-posta + Telegram), misafir /umre-odeme/<token>?odeme=ok|red sayfasına döner.
const qnb = require("./_qnb");
const umre = require("./_umre");
const bildir = require("./_bildir");

function alanlar(req) {
  let b = req.body;
  if (typeof b === "string") b = Object.fromEntries(new URLSearchParams(b));
  return b && typeof b === "object" ? b : {};
}
const tl = (x) => Number(x).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function handler(req, res, deps = {}) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.statusCode = 405; res.setHeader("Allow", "POST"); return res.end(); }
  const env = deps.env || process.env, f = deps.fetch || fetch, bil = deps.bildir || bildir;
  const r = alanlar(req);
  const v = qnb.dogrula(env, r);
  const t = v.orderId.slice(2, 12);
  const tutar = r.PurchAmount ? Number(String(r.PurchAmount).replace(",", ".")) : null;
  let s = null;
  if (umre.TOKEN.test(t)) {
    try { s = await umre.sonuc(env, t, { ok: v.ok, orderId: v.orderId, authCode: v.authCode, kod: v.kod, mesaj: v.mesaj, tutar }, f); }
    catch (er) { console.error("sonuç kaydı", er.message); }
  }
  const ok = !!(s && s.ok), o = s && s.o, y = (s && s.yolcu) || {};
  const metin = [
    "Teklif: " + (o ? o.ref + " · " + o.secenek + ". seçenek · " + o.secenek_ad : "bilinmiyor (" + v.orderId + ")"),
    s && s.kayit ? "Ödenen: " + s.odenen.map((n) => n + ". oda (" + o.odalar.find((x) => x.no === n).kisi + " kişi)").join(", ") + " · " + tl(s.tutar_tl) + " TL" : "Tutar: " + (r.PurchAmount || "-"),
    o ? (s.kalan.length ? "Kalan: " + s.kalan.map((n) => n + ". oda").join(", ") + " (henüz ödenmedi)" : "TÜM ODALAR ÖDENDİ · toplam " + tl(o.tutar_tl) + " TL") : "",
    (y.yolcular || []).length ? "Yolcular: " + y.yolcular.join(", ") : "",
    y.eposta ? "E-posta: " + y.eposta : "", y.tel ? "Telefon: " + y.tel : "", y.fatura ? "Fatura: " + y.fatura : "",
    "Banka sipariş no: " + v.orderId, "Onay kodu: " + (v.authCode || "-"), "Banka kodu: " + (v.kod || "-") + (v.mesaj ? " · " + v.mesaj : ""),
    v.imzaOk ? "" : "UYARI: banka imzası doğrulanamadı — POS panelinden kontrol edin.",
    v.ok && s && !s.tutarOk ? "UYARI: banka onayladı ama tutar/oda kaydı uyuşmuyor — POS panelinden kontrol edin." : "",
    v.ok && !s ? "UYARI: banka onayladı ama kayıt servisine yazılamadı — POS panelinden kontrol edin." : "",
    o && (o.odalar || []).length ? "\nODALAR VE YOLCULAR\n" + o.odalar.map((x) => "  " + x.no + ". oda (" + x.kisi + " kişilik, " + tl(x.tutar_tl) + " TL): "
      + (x.durum === "odendi" ? ((x.yolcu && x.yolcu.yolcular) || []).join(", ") + " · ödendi" + (x.yolcu && x.yolcu.tel ? " · tel " + x.yolcu.tel : "") : "henüz ödenmedi")).join("\n") : "",
    o && (o.rez || []).length ? "\n" + o.rez.join("\n") : "",
    ok && o && !s.kalan.length ? "\nSıradaki iş: uçak + otel + vize + tren + transfer rezervasyonu (operatör onayı). Alış fiyatlarını teklif maliyetiyle karşılaştır." : "",
  ].filter(Boolean).join("\n");
  await bil((ok ? "💳 UMRE ÖDEMESİ ALINDI — " : v.ok ? "⚠️ Umre ödemesi KONTROL ET — " : "⚠️ Umre kart ödemesi olmadı — ") + (o ? o.ref : v.orderId), metin);

  res.statusCode = 303;
  res.setHeader("Location", umre.TOKEN.test(t) ? "/umre-odeme/" + t + "?odeme=" + (ok ? "ok" : "red") : "/");
  res.end();
}

module.exports = handler;
module.exports.handler = handler;
