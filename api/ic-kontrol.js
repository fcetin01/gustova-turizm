// GEÇİCİ: SIPARIS_IC_ANAHTAR Vercel'de doğru mu? Yalnız evet/hayır döner, içerik göstermez. Doğrulanınca silinecek.
const SIPARIS = require("./_siparisler");
const coz = require("./_icbilgi");
module.exports = (req, res) => {
  const s = Object.values(SIPARIS).find((x) => x.ic);
  const t = s ? coz(process.env, s.ic) : "";
  let json = false; try { json = !!JSON.parse(t).html; } catch (e) {}
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ anahtar_var: /^[0-9a-f]{64}$/i.test(String(process.env.SIPARIS_IC_ANAHTAR || "").trim()), cozuldu: json }));
};
