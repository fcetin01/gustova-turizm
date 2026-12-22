// Umre pasaport yükleme (ödeme sonrası). Tarayıcı küçültülmüş JPEG'i base64 gönderir → teklif sunucusuna (x-key) aktarılır.
// Görsel burada saklanmaz ve loglanmaz.
const umre = require("./_umre");

async function handler(req, res, deps = {}) {
  res.setHeader("Cache-Control", "no-store");
  const json = (kod, v) => { res.statusCode = kod; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(v)); };
  if (req.method !== "POST") return json(405, { ok: false });
  const env = deps.env || process.env, f = deps.fetch || fetch;
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b); } catch { b = {}; } }
  b = b || {};
  const t = String(b.t || "").toUpperCase();
  const vesika = b.tur === "vesika";   // isteğe bağlı vesikalık: tarih gerekmez
  if (b.kvkk !== true) return json(400, { ok: false, neden: "kvkk" });   // açık rıza kutusu işaretlenmeden görsel alınmaz
  if (!umre.TOKEN.test(t) || (!vesika && !/^\d{4}-\d{2}-\d{2}$/.test(String(b.skt || ""))) || !/^data:image\/(jpeg|png|webp);base64,/.test(String(b.gorsel || ""))
      || String(b.gorsel).length > 4.2e6) return json(400, { ok: false, neden: "gecersiz" });
  try {
    const r = await umre.pasaport(env, t, vesika ? { oda: Number(b.oda), i: Number(b.i), tur: "vesika", kvkk: true, gorsel: b.gorsel } : { oda: Number(b.oda), i: Number(b.i), skt: b.skt, kvkk: true, gorsel: b.gorsel }, f);
    return json(r && r.ok ? 200 : 400, r || { ok: false });
  } catch (er) { console.error("pasaport aktarımı", er.message); return json(502, { ok: false, neden: "servis" }); }
}

module.exports = handler;
module.exports.handler = handler;
module.exports.config = { api: { bodyParser: { sizeLimit: "4.5mb" } } };
