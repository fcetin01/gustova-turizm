// teklif.gustovaturizm.com ödeme kayıtlarına erişim (x-key = KART_KEY). Tutar yalnız buradan okunur.
const KOK = "https://teklif.gustovaturizm.com";
async function istek(env, yol, govde, fetchImpl = fetch) {
  if (!env.KART_KEY) throw new Error("KART_KEY yok");
  const r = await fetchImpl(KOK + yol, {
    method: govde ? "POST" : "GET", signal: AbortSignal.timeout(8000),
    headers: { "x-key": env.KART_KEY, ...(govde ? { "content-type": "application/json" } : {}) },
    body: govde ? JSON.stringify(govde) : undefined,
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("kayıt servisi HTTP " + r.status);
  return r.json();
}
const TOKEN = /^[A-Z0-9]{10}$/;
module.exports = {
  TOKEN,
  oku: (env, t, f) => (TOKEN.test(t) ? istek(env, "/odeme/" + t, null, f) : Promise.resolve(null)),
  baslat: (env, t, v, f) => istek(env, "/odeme/" + t + "/baslat", v, f),
  pasaport: (env, t, v, f) => istek(env, "/odeme/" + t + "/pasaport", v, f),
  sonuc: (env, t, v, f) => istek(env, "/odeme/" + t + "/sonuc", v, f),
};
