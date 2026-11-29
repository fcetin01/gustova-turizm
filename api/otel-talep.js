// Genel otel teklif formu (gustovaturizm.com/otel-teklif) — yurt içi / yurt dışı şehir otelleri → e-posta (Resend) + isteğe bağlı Telegram.
// fuar-talep.js'ten uyarlandı.
// Ortam değişkenleri talep.js ile aynı: RESEND_API_KEY (zorunlu), FORM_TO, FORM_FROM, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.
// E-posta info@'ya gider; Reply-To müşterinin e-postasıdır (varsa) → "Yanıtla" doğrudan müşteriye yazar.

const ALANLAR = [
  ["sehir", "Şehir / ülke"],
  ["giris", "Giriş"],
  ["cikis", "Çıkış"],
  ["kisi", "Kişi"],
  ["cocuk", "Çocuk"],
  ["oda", "Oda"],
  ["oda_tipi", "Oda tipi"],
  ["otel", "Otel"],
  ["konum", "Konum"],
  ["kahvalti", "Yemek"],
  ["butce", "Bütçe"],
  ["ad", "Ad soyad"],
  ["tel", "Telefon"],
  ["eposta", "E-posta"],
  ["not", "Not"],
  ["kaynak", "Kaynak"],
];

function temiz(s, max) {
  return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
}
function kacis(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function trTarih(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return m ? m[3] + "." + m[2] + "." + m[1] : iso;
}
function geceSay(a, b) {
  const x = Date.parse(a + "T00:00:00Z"), y = Date.parse(b + "T00:00:00Z");
  return x && y && y > x ? Math.round((y - x) / 864e5) : 0;
}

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

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false });
  }
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch (e) { b = null; } }
  if (!b || typeof b !== "object") return res.status(400).json({ ok: false, hata: "gecersiz" });

  // Bot tuzağı
  if (temiz(b.web, 200) || (Number(b.sure) > 0 && Number(b.sure) < 3000)) return res.status(200).json({ ok: true });

  const v = {};
  for (const [k] of ALANLAR) v[k] = temiz(b[k], k === "not" ? 1500 : 200);
  const isoOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
  if (!v.ad || v.tel.replace(/\D/g, "").length < 10 || !v.sehir || !isoOk(v.giris) || !isoOk(v.cikis) || geceSay(v.giris, v.cikis) < 1) {
    return res.status(400).json({ ok: false, hata: "eksik" });
  }
  if (v.eposta && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.eposta)) v.eposta = "";

  const key = process.env.RESEND_API_KEY;
  if (!key) return res.status(503).json({ ok: false, hata: "yapilandirma" });
  const to = (process.env.FORM_TO || "info@gustovaturizm.com").split(",").map((s) => s.trim()).filter(Boolean);
  const from = process.env.FORM_FROM || "GUSTOVA Form <form@jerseyprintfactory.com>";

  const gece = geceSay(v.giris, v.cikis);
  const goster = Object.assign({}, v, { giris: trTarih(v.giris), cikis: trTarih(v.cikis) + " (" + gece + " gece)" });
  const satirlar = ALANLAR.filter(([k]) => goster[k]).map(([k, et]) => [et, goster[k]]);

  const telRakam = v.tel.replace(/\D/g, "");
  const waNo = /^0\d{10}$/.test(telRakam) ? "9" + telRakam : /^5\d{9}$/.test(telRakam) ? "90" + telRakam : telRakam.replace(/^00/, "");
  const ilkAd = v.ad.split(/\s+/)[0] || v.ad;
  const ilkCevap = "Merhaba " + ilkAd + ", " + v.sehir + " otel talebinizi aldık. Fiyatlarımızı kısa süre içinde buradan iletiyoruz.\nGUSTOVA Turizm";
  const ilkCevapLink = "https://wa.me/" + waNo + "?text=" + encodeURIComponent(ilkCevap);

  // Otel fiyat botu / Claude oturumu için tek blok
  const blok = "Otel talebi\n" + [
    ["Şehir", v.sehir], ["Giriş", v.giris], ["Çıkış", v.cikis], ["Kişi", v.kisi], ["Çocuk", v.cocuk], ["Oda", v.oda], ["Oda tipi", v.oda_tipi], ["Otel", v.otel], ["Konum", v.konum],
    ["Yemek", v.kahvalti], ["Bütçe", v.butce], ["Ad", v.ad], ["Telefon", v.tel], ["E-posta", v.eposta],
    ["Not", v.not.replace(/\s+/g, " ")], ["Kaynak", v.kaynak],
  ].filter(([, d]) => d).map(([et, d]) => et + ": " + d).join("\n");

  const baslik = "Yeni otel teklif talebi (gustovaturizm.com/otel-teklif)";
  const text = baslik + "\n\n" + satirlar.map(([et, d]) => et + ": " + d).join("\n") +
    "\n\nİlk cevabı WhatsApp'tan gönder: " + ilkCevapLink + "\n\n-----\n" + blok + "\n-----";
  const html =
    '<div style="font-family:Arial,sans-serif;font-size:15px;color:#111">' +
    "<p><b>" + kacis(baslik) + "</b></p>" +
    '<table cellpadding="6" style="border-collapse:collapse">' +
    satirlar.map(([et, d]) => '<tr><td style="color:#666;vertical-align:top;white-space:nowrap">' + kacis(et) +
      '</td><td style="white-space:pre-wrap">' + kacis(d) + "</td></tr>").join("") +
    "</table>" +
    '<p><a href="' + kacis(ilkCevapLink) + '" style="display:inline-block;background:#1FA855;color:#fff;font-weight:bold;text-decoration:none;padding:12px 18px;border-radius:10px">✅ İlk cevabı WhatsApp\'tan gönder (hazır mesaj)</a></p>' +
    '<p style="color:#666;font-size:13px;margin-top:-6px">Mesaj: “' + kacis(ilkCevap) + "”</p>" +
    (v.eposta ? '<p style="color:#666;font-size:13px">Bu maile "Yanıtla" dediğinizde cevap müşteriye (' + kacis(v.eposta) + ") gider.</p>" : "") +
    '<pre style="font:14px/1.5 Menlo,Consolas,monospace;background:#F3F1EA;border:1px solid #DED8C8;border-radius:10px;padding:14px;white-space:pre-wrap">' +
    kacis(blok) + "</pre></div>";

  const konu = ("Otel talebi — " + v.sehir + " — " + v.ad + " — " + trTarih(v.giris) + "–" + trTarih(v.cikis) +
    (v.kisi ? " — " + v.kisi + " kişi" : "")).slice(0, 200);

  const tgIs = telegram("🏨 Yeni otel talebi (şehir)\n\n" + satirlar.map(([et, d]) => et + ": " + d).join("\n"),
    [{ text: "✅ İlk cevabı WhatsApp'tan gönder", url: ilkCevapLink }]);

  try {
    const govde = { from, to, subject: konu, text, html };
    if (v.eposta) govde.reply_to = v.eposta;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(govde),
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
