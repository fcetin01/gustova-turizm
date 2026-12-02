// Sipariş sayfası "Not / değişiklik talebi" formu (gustovaturizm.com/siparis/*) → e-posta (Resend) + isteğe bağlı Telegram.
// Ortam değişkenleri fuar-talep.js ile aynı: RESEND_API_KEY (zorunlu), FORM_TO, FORM_FROM, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.
// Reply-To: iletişim alanı e-posta ise müşteri → "Yanıtla" doğrudan müşteriye yazar.

function temiz(s, max) {
  return String(s == null ? "" : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, max);
}
function kacis(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

async function telegram(metin) {
  const tok = process.env.TELEGRAM_BOT_TOKEN;
  const sohbetler = String(process.env.TELEGRAM_CHAT_ID || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 4);
  if (!tok || !sohbetler.length) return;
  await Promise.all(sohbetler.map(async (chat_id) => {
    try {
      const r = await fetch("https://api.telegram.org/bot" + tok + "/sendMessage", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id, text: metin.slice(0, 4000), disable_web_page_preview: true }),
      });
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

  const v = {
    siparis: temiz(b.siparis, 200),
    tur: temiz(b.tur, 60),
    mesaj: temiz(b.mesaj, 1500),
    ad: temiz(b.ad, 100),
    iletisim: temiz(b.iletisim, 120),
  };
  if (!v.mesaj || !v.ad || !v.iletisim || !v.siparis) return res.status(400).json({ ok: false, hata: "eksik" });

  const key = process.env.RESEND_API_KEY;
  if (!key) return res.status(503).json({ ok: false, hata: "yapilandirma" });
  const to = (process.env.FORM_TO || "info@gustovaturizm.com").split(",").map((s) => s.trim()).filter(Boolean);
  const from = process.env.FORM_FROM || "GUSTOVA Form <form@jerseyprintfactory.com>";
  const eposta = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.iletisim) ? v.iletisim : "";

  const satirlar = [["Sipariş", v.siparis], ["Talep türü", v.tur], ["Ad", v.ad], ["İletişim", v.iletisim], ["Mesaj", v.mesaj]].filter(([, d]) => d);
  const baslik = "Sipariş sayfasından not / değişiklik talebi";
  const text = baslik + "\n\n" + satirlar.map(([et, d]) => et + ": " + d).join("\n");
  const html =
    '<div style="font-family:Arial,sans-serif;font-size:15px;color:#111"><p><b>' + kacis(baslik) + "</b></p>" +
    '<table cellpadding="6" style="border-collapse:collapse">' +
    satirlar.map(([et, d]) => '<tr><td style="color:#666;vertical-align:top;white-space:nowrap">' + kacis(et) +
      '</td><td style="white-space:pre-wrap">' + kacis(d) + "</td></tr>").join("") + "</table>" +
    (eposta ? '<p style="color:#666;font-size:13px">Bu maile "Yanıtla" dediğinizde cevap müşteriye (' + kacis(eposta) + ") gider.</p>" : "") +
    "</div>";
  const konu = ("Sipariş talebi — " + v.tur + " — " + v.siparis + " — " + v.ad).slice(0, 200);

  const tgIs = telegram("📝 " + baslik + "\n\n" + satirlar.map(([et, d]) => et + ": " + d).join("\n"));
  try {
    const govde = { from, to, subject: konu, text, html };
    if (eposta) govde.reply_to = eposta;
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
