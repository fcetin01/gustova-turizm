// node --test test/  — umre ödeme uçları (banka, kayıt servisi ve bildirim taklit)
const test = require("node:test");
const assert = require("node:assert");
const qnb = require("../api/_qnb");
const ode = require("../api/umre-odeme");
const sonuc = require("../api/umre-odeme-sonuc");

const ENV = { QNB_ENV: "prod", QNB_MERCHANT_ID: "M1", QNB_USER_CODE: "U1", QNB_USER_PASS: "P1", QNB_MERCHANT_PASS: "K1", QNB_RELAY_KEY: "R1", KART_KEY: "KK" };
const T = "ABCDEFGH23";
const KAYIT = () => ({ token: T, kod: "kod1", ref: "2027-02-05-oto-test", durum: "acik", secenek: "2", secenek_ad: "Kâbe manzaralı oda", baslik: "12 günlük umre",
  kisi: 2, usd_kisi: 2290, usd_toplam: 4580, kur: 52.55, tutar_tl: 240679, ozet: ["Ankara çıkışlı"], son: new Date(Date.now() + 3600e3).toISOString() });

function servis(kayit, iz) {
  return async (url, o = {}) => {
    iz.push({ url, o });
    if (url.startsWith("https://teklif.gustovaturizm.com/odeme/")) {
      assert.strictEqual(o.headers["x-key"], "KK");
      if (!kayit) return { ok: false, status: 404, json: async () => null };
      if (url.endsWith("/yolcu")) { kayit.yolcu = JSON.parse(o.body); return { ok: true, status: 200, json: async () => ({ ok: true }) }; }
      if (url.endsWith("/sonuc")) { kayit.sonuc = JSON.parse(o.body); return { ok: true, status: 200, json: async () => ({ ok: true }) }; }
      return { ok: true, status: 200, json: async () => kayit };
    }
    return { ok: true, status: 200, text: async () => "<html><form action='acs'></form></html>" }; // banka (aktarıcı)
  };
}
function cagir(h, req, deps) {
  const res = { headers: {}, statusCode: 0, body: "", setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b || ""; } };
  return h(req, res, deps).then(() => res);
}
const FORM = { t: T, y0: "Ali Veli", y1: "Ayşe Veli", eposta: "a@b.co", tel: "0532 000 00 00", ad: "Ali Veli", pan: "4111 1111 1111 1111", skt: "12/30", cvv: "123", onay: "1", tutar: "1" };

test("sayfa: tutar, yolcu alanları, IBAN ve ödeme kodu görünür", async () => {
  const iz = [];
  const res = await cagir(ode, { method: "GET", query: { t: T } }, { env: ENV, fetch: servis(KAYIT(), iz) });
  assert.strictEqual(res.statusCode, 200);
  assert.match(res.body, /240\.679,00 TL/);
  assert.match(res.body, /name="y1"/); assert.doesNotMatch(res.body, /name="y2"/);
  assert.match(res.body, /TR73 0011 1000 0000 0163 9866 18/);
  assert.match(res.body, /UMRE ABCDEFGH23/);
  for (const yasak of ["en ucuz", "garanti", "indirim", "ücretsiz", "maliyet", "kâr"]) assert.ok(!res.body.toLowerCase().includes(yasak), yasak);
});

test("sayfa: kayıt yoksa 404, ödendiyse teşekkür, süresi dolduysa form yok", async () => {
  let res = await cagir(ode, { method: "GET", query: { t: T } }, { env: ENV, fetch: servis(null, []) });
  assert.strictEqual(res.statusCode, 404);
  res = await cagir(ode, { method: "GET", query: { t: T } }, { env: ENV, fetch: servis({ ...KAYIT(), durum: "odendi" }, []) });
  assert.match(res.body, /Ödemeniz alındı/); assert.doesNotMatch(res.body, /name="pan"/);
  res = await cagir(ode, { method: "GET", query: { t: T } }, { env: ENV, fetch: servis({ ...KAYIT(), son: "2020-01-01T00:00:00Z" }, []) });
  assert.match(res.body, /süresi doldu/); assert.doesNotMatch(res.body, /name="pan"/);
});

test("ödeme: tutar kayıttan, yolcular kaydedilir, imzalı 3D isteği aktarıcıya gider", async () => {
  const iz = [], k = KAYIT();
  const res = await cagir(ode, { method: "POST", body: FORM }, { env: ENV, fetch: servis(k, iz) });
  assert.strictEqual(res.statusCode, 200); assert.match(res.body, /<form/);
  assert.deepStrictEqual(k.yolcu.yolcular, ["Ali Veli", "Ayşe Veli"]);
  const banka = iz.find((x) => x.url === "https://pos.otelgusto.com/qnb/prod3d");
  const f = Object.fromEntries(new URLSearchParams(banka.o.body));
  assert.strictEqual(f.PurchAmount, "240679.00");
  assert.match(f.OrderId, /^GUABCDEFGH23[A-Z0-9]+$/);
  assert.strictEqual(f.Hash, qnb.formHash(f, "K1"));
  assert.strictEqual(f.OkUrl, "https://www.gustovaturizm.com/api/umre-odeme-sonuc");
  assert.ok(!JSON.stringify(k.yolcu).includes("4111"), "kart bilgisi kayda gitmez");
});

test("ödeme: eksik yolcu / hatalı kart / ödenmiş / süresi dolmuş bankaya gitmez", async () => {
  for (const [form, kayit, kod] of [
    [{ ...FORM, y1: "" }, KAYIT(), "kart"], [{ ...FORM, pan: "4111111111111112" }, KAYIT(), "kart"], [{ ...FORM, eposta: "x" }, KAYIT(), "kart"],
    [FORM, { ...KAYIT(), durum: "odendi" }, "kapali"], [FORM, { ...KAYIT(), son: "2020-01-01T00:00:00Z" }, "kapali"], [FORM, null, "kapali"],
  ]) {
    const iz = [];
    const res = await cagir(ode, { method: "POST", body: form }, { env: ENV, fetch: servis(kayit, iz) });
    assert.strictEqual(res.statusCode, 303); assert.match(res.headers.location, new RegExp("odeme=" + kod));
    assert.ok(!iz.some((x) => x.url.includes("otelgusto")), "bankaya gitmemeli");
  }
  const res = await cagir(ode, { method: "POST", body: FORM }, { env: { KART_KEY: "KK" }, fetch: servis(KAYIT(), []) });
  assert.match(res.headers.location, /odeme=kapali/);
});

function donus(env, ek = {}) {
  const c = qnb.config(env);
  const r = { OrderId: "GU" + T + "XYZ", AuthCode: "123456", ProcReturnCode: "00", "3DStatus": "1", ResponseRnd: "rr", PurchAmount: "240679.00", ...ek };
  r.ResponseHash = qnb.responseHash(r, c);
  return r;
}

test("dönüş: imza + tutar doğruysa ödendi işlenir, bildirim gider, sayfaya ok döner", async () => {
  const k = { ...KAYIT(), yolcu: { yolcular: ["Ali Veli"], eposta: "a@b.co" } }, bil = [];
  const res = await cagir(sonuc, { method: "POST", body: donus(ENV) }, { env: ENV, fetch: servis(k, []), bildir: async (a, b) => bil.push([a, b]) });
  assert.strictEqual(res.headers.location, "/umre-odeme/" + T + "?odeme=ok");
  assert.strictEqual(k.sonuc.ok, true); assert.strictEqual(k.sonuc.authCode, "123456");
  assert.match(bil[0][0], /ALINDI/); assert.match(bil[0][1], /240\.679,00 TL/); assert.match(bil[0][1], /Ali Veli/);
});

test("dönüş: imza bozuk ya da tutar farklıysa ödendi sayılmaz", async () => {
  for (const r of [{ ...donus(ENV), ResponseHash: "bozuk" }, donus(ENV, { PurchAmount: "1.00" }), donus(ENV, { ProcReturnCode: "05" })]) {
    const k = KAYIT(), bil = [];
    const res = await cagir(sonuc, { method: "POST", body: r }, { env: ENV, fetch: servis(k, []), bildir: async (a, b) => bil.push([a, b]) });
    assert.match(res.headers.location, /odeme=red/); assert.strictEqual(k.sonuc.ok, false); assert.match(bil[0][0], /olmadı/);
  }
});
