// QNB 3D dönüşü (umre ödeme). İmza + tutar doğrulanır, kayda işlenir, Fatih'e bildirilir (e-posta + Telegram),
// misafir /umre-odeme/<token>?odeme=ok|red sayfasına döner.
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
  let o = null; try { o = await umre.oku(env, t, f); } catch (er) { console.error("ödeme kaydı", er.message); }
  const tutarOk = !!o && (!r.PurchAmount || Math.abs(Number(String(r.PurchAmount).replace(",", ".")) - o.tutar_tl) < 0.01);
  const ok = v.ok && tutarOk;
  if (o) { try { await umre.sonuc(env, t, { ok, orderId: v.orderId, authCode: v.authCode, kod: v.kod, mesaj: v.mesaj }, f); } catch (er) { console.error("sonuç kaydı", er.message); } }

  const y = (o && o.yolcu) || {};
  const metin = [
    "Teklif: " + (o ? o.ref + " · " + o.secenek + ". seçenek · " + o.secenek_ad : "bilinmiyor (" + v.orderId + ")"),
    "Tutar: " + (o ? tl(o.tutar_tl) + " TL (" + o.usd_toplam + " USD, kur " + o.kur + ")" : String(r.PurchAmount || "")),
    o ? "Kişi: " + o.kisi : "",
    (y.yolcular || []).length ? "Yolcular: " + y.yolcular.join(", ") : "",
    y.eposta ? "E-posta: " + y.eposta : "", y.tel ? "Telefon: " + y.tel : "", y.fatura ? "Fatura: " + y.fatura : "",
    "Banka sipariş no: " + v.orderId, "Onay kodu: " + (v.authCode || "-"), "Banka kodu: " + (v.kod || "-") + (v.mesaj ? " · " + v.mesaj : ""),
    v.imzaOk ? "" : "UYARI: banka imzası doğrulanamadı — POS panelinden kontrol edin.",
    o && !tutarOk ? "UYARI: dönen tutar kayıtla uyuşmuyor — POS panelinden kontrol edin." : "",
    ok ? "\nSıradaki iş: uçak + otel + vize + tren + transfer rezervasyonu (operatör onayı). Alış fiyatlarını teklif maliyetiyle karşılaştır." : "",
  ].filter(Boolean).join("\n");
  await bil((ok ? "💳 UMRE ÖDEMESİ ALINDI — " : "⚠️ Umre kart ödemesi olmadı — ") + (o ? o.ref : v.orderId), metin);

  res.statusCode = 303;
  res.setHeader("Location", o ? "/umre-odeme/" + t + "?odeme=" + (ok ? "ok" : "red") : "/");
  res.end();
}

module.exports = handler;
module.exports.handler = handler;
