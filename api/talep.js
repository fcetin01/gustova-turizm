// Özel umre teklif formu → e-posta (Resend).
// Vercel ortam değişkenleri:
//   RESEND_API_KEY  (zorunlu, secret) — jerseyprintfactory.com'un doğrulandığı Resend hesabından
//   FORM_TO         (isteğe bağlı) — virgülle ayrılmış alıcılar; varsayılan info@gustovaturizm.com
//   FORM_FROM       (isteğe bağlı) — varsayılan "GUSTOVA Form <form@jerseyprintfactory.com>"

const ALANLAR = [
  ["ad", "Ad soyad"],
  ["tel", "Telefon"],
  ["wa_izin", "WhatsApp izni"],
  ["program", "Program"],
  ["gidis", "Gidiş"],
  ["tarih_iso", "Gidiş tarihi (ISO)"],
  ["kisi", "Kişi"],
  ["cocuk", "Çocuk"],
  ["oda_sayisi", "Oda sayısı"],
  ["kalkis", "Kalkış"],
  ["havayolu", "Havayolu"],
  ["bagaj", "Bagaj"],
  ["yemek", "Otelde yemek"],
  ["oda", "Mekke oda"],
  ["tren", "Tren"],
  ["otel", "Otel"],
  ["ek", "Ek"],
  ["not", "Not"],
  ["kaynak", "Kaynak"],
];

function temiz(s, max) {
  return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
}
function kacis(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Telegram bildirimi (isteğe bağlı): TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID (virgülle birden çok) varsa gönderir.
// Hata olursa e-postayı bozmaz; düğmeli gönderim reddedilirse düğmesiz tekrar dener.
async function telegram(metin, dugmeler) {
  const tok = process.env.TELEGRAM_BOT_TOKEN;
  const sohbetler = String(process.env.TELEGRAM_CHAT_ID || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 4);
  if (!tok || !sohbetler.length) return;
  const gonder = (chat_id, ek) => fetch("https://api.telegram.org/bot" + tok + "/sendMessage", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(Object.assign({ chat_id, text: metin.slice(0, 4000), disable_web_page_preview: true }, ek)),
  });
  await Promise.all(sohbetler.map(async (chat_id) => {
    try {
      let r = await gonder(chat_id, { reply_markup: { inline_keyboard: dugmeler.map((d) => [d]) } });
      if (!r.ok) r = await gonder(chat_id, { text: (metin + "\n\n" + dugmeler.map((d) => d.text + ": " + d.url).join("\n\n")).slice(0, 4000) });
      if (!r.ok) console.error("Telegram", r.status, (await r.text()).slice(0, 200));
    } catch (e) { console.error("Telegram hata", e && e.message); }
  }));
}

// Talep kaydı (CRM + otomatik teklif hattı, UMRE-OTOMASYON.md 22.12.2026): teklif.gustovaturizm.com/talep
// Vercel ortam değişkeni KART_KEY (= Worker YUKLE_KEY). Yoksa ya da hata olursa form yine e-postayla çalışır.
async function kaydet(v, kanal) {
  const key = process.env.KART_KEY;
  if (!key) return "";
  try {
    const r = await fetch("https://teklif.gustovaturizm.com/talep", {
      method: "POST", headers: { "content-type": "application/json", "x-key": key },
      body: JSON.stringify({ kanal, alan: v }), signal: AbortSignal.timeout(4000),
    });
    return r.ok ? (await r.json()).id || "" : "";
  } catch (e) { console.error("talep kaydı", e && e.message); return ""; }
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false });
  }

  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = null; } }
  if (!b || typeof b !== "object") return res.status(400).json({ ok: false, hata: "gecersiz" });

  // Bot tuzağı: gizli alan dolu ya da form 3 sn'den kısa sürede gönderildiyse sessizce "tamam" de.
  if (temiz(b.web, 200) || (Number(b.sure) > 0 && Number(b.sure) < 3000)) {
    return res.status(200).json({ ok: true });
  }

  const v = {};
  for (const [k] of ALANLAR) v[k] = temiz(b[k], k === "not" ? 1500 : 300);
  if (!v.ad || v.tel.replace(/\D/g, "").length < 10 || !v.gidis) {
    return res.status(400).json({ ok: false, hata: "eksik" });
  }

  const kanal = /whatsapp|wa/i.test(v.kaynak) ? "whatsapp" : /meta|facebook|instagram|fb|ig/i.test(v.kaynak) ? "meta" : /google|gads/i.test(v.kaynak) ? "google" : "site";
  const talepNo = await kaydet(v, kanal);

  const key = process.env.RESEND_API_KEY;
  if (!key) return res.status(503).json({ ok: false, hata: "yapilandirma" });

  const to = (process.env.FORM_TO || "info@gustovaturizm.com").split(",").map((s) => s.trim()).filter(Boolean);
  const from = process.env.FORM_FROM || "GUSTOVA Form <form@jerseyprintfactory.com>";

  const satirlar = ALANLAR.filter(([k]) => v[k]).map(([k, et]) => [et, v[k]]);
  // Yapay zekâya yapıştırılacak blok: /umre-teklif komutu + talep alanları (çok satırlı düz metin)
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(v.tarih_iso) ? v.tarih_iso : "";
  const blokSatir = [
    ["Ad", v.ad], ["Telefon", v.tel], ["Program", v.program],
    ["Gidiş tarihi", (iso || v.gidis) + (v.gidis && iso ? " (" + (v.gidis.split("esneklik:")[1] || "").trim() + ")" : "")],
    ["Kişi", v.kisi], ["Çocuk", v.cocuk], ["Oda sayısı", v.oda_sayisi], ["Kalkış", v.kalkis], ["Havayolu", v.havayolu], ["Bagaj", v.bagaj], ["Tren", v.tren],
    ["Otelde yemek", v.yemek], ["Mekke oda", v.oda], ["Otel", v.otel], ["Ek", v.ek],
    ["Not", v.not.replace(/\s+/g, " ")], ["Kaynak", v.kaynak],
  ].filter(([, d]) => d);
  const blok = "/umre-teklif\n" + blokSatir.map(([et, d]) => et + ": " + d).join("\n");
  // Tek dokunuşla kopyalama: blok bağlantının # kısmında (sunucuya gitmez)
  const kopyaLink = "https://www.gustovaturizm.com/kopya#" + Buffer.from(blok, "utf8").toString("base64url");
  const telLink = "tel:" + v.tel.replace(/[^\d+]/g, "");
  // WhatsApp numarası: 0 ile başlıyorsa 0 → 90; 10 hane (5xx…) ise başına 90; aksi hâlde olduğu gibi (yurt dışı)
  const telRakam = v.tel.replace(/\D/g, "");
  const waNo = /^0\d{10}$/.test(telRakam) ? "9" + telRakam : /^5\d{9}$/.test(telRakam) ? "90" + telRakam : telRakam.replace(/^00/, "");
  // İlk cevap (Fatih 21.11: talebe ilk 15 dakikada dönülsün) — WhatsApp'ta hazır metin, gönderen Fatih/ekip
  const ilkAd = v.ad.split(/\s+/)[0] || v.ad;
  const ilkCevap = "Merhaba " + ilkAd + ", talebinizi aldık, kısa süre içinde dönüş yapacağız.\nSorunuz olursa buradan yazabilir ya da arayabilirsiniz.\nGUSTOVA Turizm";
  const ilkCevapLink = "https://wa.me/" + waNo + "?text=" + encodeURIComponent(ilkCevap);
  const text = "Yeni özel umre teklif talebi (gustovaturizm.com/ozel-umre)\n\n" +
    satirlar.filter(([et]) => et !== "Gidiş tarihi (ISO)").map(([et, d]) => et + ": " + d).join("\n") +
    "\n\nİlk cevabı WhatsApp'tan gönder: " + ilkCevapLink +
    "\n\nHızlı teklif bloğunu tek dokunuşla kopyala: " + kopyaLink +
    "\n\n----- Yapay zekâya yapıştır (hızlı teklif) -----\n" + blok + "\n-----";
  const html =
    '<div style="font-family:Arial,sans-serif;font-size:15px;color:#111">' +
    "<p><b>Yeni özel umre teklif talebi</b> (gustovaturizm.com/ozel-umre)</p>" +
    '<table cellpadding="6" style="border-collapse:collapse">' +
    satirlar.filter(([et]) => et !== "Gidiş tarihi (ISO)").map(([et, d]) =>
      '<tr><td style="color:#666;vertical-align:top;white-space:nowrap">' + kacis(et) +
      '</td><td style="white-space:pre-wrap">' + kacis(d) + "</td></tr>").join("") +
    "</table>" +
    '<p><a href="' + kacis(ilkCevapLink) + '" style="display:inline-block;background:#1FA855;color:#fff;font-weight:bold;text-decoration:none;padding:12px 18px;border-radius:10px">✅ İlk cevabı WhatsApp\'tan gönder (hazır mesaj)</a></p>' +
    '<p style="color:#666;font-size:13px;margin-top:-6px">Mesaj: “' + kacis(ilkCevap) + '”</p>' +
    '<p><a href="' + kacis(telLink) + '">Ara</a> · <a href="https://wa.me/' + kacis(waNo) + '">WhatsApp (boş)</a></p>' +
    '<p style="margin:22px 0 6px;font-weight:bold;color:#1F3858">🤖 Hızlı teklif — GUSTOVA Claude oturumuna yapıştırın</p>' +
    '<p style="margin:0 0 10px"><a href="' + kacis(kopyaLink) + '" style="display:inline-block;background:#1F3858;color:#fff;font-weight:bold;text-decoration:none;padding:14px 22px;border-radius:10px;font-size:16px">📋 Tek dokunuşla kopyala</a></p>' +
    '<p style="color:#666;font-size:13px;margin:0 0 6px">Ya da aşağıdaki kutunun tamamını seçip kopyalayın:</p>' +
    '<pre style="font:14px/1.5 Menlo,Consolas,monospace;background:#F3F1EA;border:1px solid #DED8C8;border-radius:10px;padding:14px;white-space:pre-wrap;margin:0">' +
    kacis(blok) + "</pre></div>";

  const konu = "Özel umre talebi — " + v.ad + (v.program ? " — " + v.program : "") + (v.gidis ? " — " + v.gidis : "");

  const tgMetin = "🕋 Yeni özel umre talebi" + (talepNo ? " · " + talepNo + "\n⏱ Otomatik teklif hazırlanıyor" : "") + "\n\n" +
    satirlar.filter(([et]) => et !== "Gidiş tarihi (ISO)").map(([et, d]) => et + ": " + d).join("\n") +
    "\n\nİlk cevap mesajı: “" + ilkCevap + "”";
  const tgIs = telegram(tgMetin, [
    { text: "✅ İlk cevabı WhatsApp'tan gönder", url: ilkCevapLink },
    { text: "📋 Teklif bloğunu kopyala", url: kopyaLink },
  ]);

  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject: konu.slice(0, 200), text, html }),
    });
    await tgIs;
    if (!r.ok) {
      console.error("Resend", r.status, (await r.text()).slice(0, 300));
      return res.status(502).json({ ok: false, hata: "gonderilemedi" });
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    await tgIs;
    console.error("Resend hata", e && e.message);
    return res.status(502).json({ ok: false, hata: "gonderilemedi" });
  }
};
