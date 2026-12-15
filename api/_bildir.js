// E-posta (Resend) + Telegram bildirimi. Ortam: RESEND_API_KEY, FORM_TO, FORM_FROM, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID (siparis-not.js ile aynı).
async function telegram(metin) {
  const tok = process.env.TELEGRAM_BOT_TOKEN;
  const sohbetler = String(process.env.TELEGRAM_CHAT_ID || "").split(",").map((x) => x.trim()).filter(Boolean).slice(0, 4);
  if (!tok || !sohbetler.length) return;
  await Promise.all(sohbetler.map((chat_id) => fetch("https://api.telegram.org/bot" + tok + "/sendMessage", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id, text: metin.slice(0, 4000), disable_web_page_preview: true }),
  }).catch((e) => console.error("Telegram", e && e.message))));
}

async function eposta(konu, metin, html) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return;
  const to = (process.env.FORM_TO || "info@gustovaturizm.com").split(",").map((s) => s.trim()).filter(Boolean);
  const from = process.env.FORM_FROM || "GUSTOVA Form <form@jerseyprintfactory.com>";
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject: konu.slice(0, 200), text: metin, ...(html ? { html } : {}) }),
    });
    if (!r.ok) console.error("Resend", r.status);
  } catch (e) { console.error("Resend", e && e.message); }
}

module.exports = async function bildir(konu, metin, html) { await Promise.all([eposta(konu, metin, html), telegram(konu + "\n\n" + metin)]); };
