// Siparişin iç alım föyü (alış, kâr, misafir, tavsiye) _siparisler.js'te AES-256-GCM ile şifreli durur — depo herkese açık.
// Anahtar: SIPARIS_IC_ANAHTAR (64 hex). Yalnız ödeme bildirimine (Fatih/Burcu) eklenir, müşteriye asla gitmez.
const crypto = require("crypto");
module.exports = function coz(env, blob) {
  if (!blob) return "";
  const hex = String((env && env.SIPARIS_IC_ANAHTAR) || "").trim();
  if (!/^[0-9a-f]{64}$/i.test(hex)) return "(İç bilgi şifreli; Vercel'de SIPARIS_IC_ANAHTAR eksik — alış/misafir ayrıntısı için ~/jersey-travel/fuar-siparis JSON'una bakın.)";
  try {
    const b = Buffer.from(blob, "base64");
    const d = crypto.createDecipheriv("aes-256-gcm", Buffer.from(hex, "hex"), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch (e) { return "(İç bilgi çözülemedi — anahtar uyuşmuyor.)"; }
};
