// node --test test/  — umre ödeme uçları, oda oda ödeme (banka, kayıt servisi ve bildirim taklit)
const test = require("node:test");
const assert = require("node:assert");
const qnb = require("../api/_qnb");
const ode = require("../api/umre-odeme");
const sonuc = require("../api/umre-odeme-sonuc");
const pasaport = require("../api/umre-pasaport");

const ENV = { QNB_ENV: "prod", QNB_MERCHANT_ID: "M1", QNB_USER_CODE: "U1", QNB_USER_PASS: "P1", QNB_MERCHANT_PASS: "K1", QNB_RELAY_KEY: "R1", KART_KEY: "KK" };
const T = "ABCDEFGH23";
const KAYIT = () => ({ token: T, kod: "kod1", ref: "2027-02-05-oto-test", durum: "acik", secenek: "2", secenek_ad: "Kâbe manzaralı oda", baslik: "12 günlük umre",
  kisi: 5, usd_kisi: 2000, usd_toplam: 10000, kur: 50, tutar_tl: 500000, ozet: ["Ankara çıkışlı"], son: new Date(Date.now() + 3600e3).toISOString(),
  odalar: [{ no: 1, kisi: 3, tutar_tl: 300000, durum: "acik" }, { no: 2, kisi: 2, tutar_tl: 200000, durum: "acik" }] });

// Teklif sunucusu taklidi: /baslat → ayır + tutar; /sonuc → istenen yanıt
function servis(kayit, iz, sonucYanit) {
  return async (url, o = {}) => {
    iz.push({ url, o });
    if (url.startsWith("https://teklif.gustovaturizm.com/odeme/")) {
      assert.strictEqual(o.headers["x-key"], "KK");
      if (!kayit) return { ok: false, status: 404, json: async () => null };
      const b = o.body ? JSON.parse(o.body) : null;
      if (url.endsWith("/baslat")) {
        kayit.baslat = b;
        if (b.odalar.some((n) => kayit.dolu && kayit.dolu.includes(n))) return { ok: true, status: 200, json: async () => ({ ok: false, neden: "dolu" }) };
        const tutar = b.odalar.reduce((a, n) => a + kayit.odalar.find((x) => x.no === n).tutar_tl, 0);
        return { ok: true, status: 200, json: async () => ({ ok: true, tutar_tl: tutar, odalar: b.odalar }) };
      }
      if (url.endsWith("/sonuc")) { kayit.sonuc = b; return { ok: true, status: 200, json: async () => sonucYanit(b, kayit) }; }
      return { ok: true, status: 200, json: async () => kayit };
    }
    return { ok: true, status: 200, text: async () => "<html><form action='acs'></form></html>" }; // banka (aktarıcı)
  };
}
function cagir(h, req, deps) {
  const res = { headers: {}, statusCode: 0, body: "", setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b || ""; } };
  return h(req, res, deps).then(() => res);
}
const KART = { t: T, eposta: "a@b.co", tel: "0532 000 00 00", ad: "Ali Veli", pan: "4111 1111 1111 1111", skt: "12/30", cvv: "123", onay: "1", tutar: "1" };
const ODA2 = { ...KART, oda2: "1", y2_0: "Ayşe Veli", y2_1: "Can Veli" };

test("sayfa: odalar ayrı tutarlı, IBAN ve ödeme kodu görünür, ödenen oda kilitli", async () => {
  const k = KAYIT(); k.odalar[0].durum = "odendi"; k.durum = "kismi";
  const res = await cagir(ode, { method: "GET", query: { t: T } }, { env: ENV, fetch: servis(k, []) });
  assert.strictEqual(res.statusCode, 200);
  assert.match(res.body, /1\. oda · 3 kişilik<\/b><span>Ödendi/);
  assert.match(res.body, /name="oda2"[^>]*data-tutar="200000"/); assert.doesNotMatch(res.body, /name="oda1"/);
  assert.match(res.body, /name="y2_1"/); assert.doesNotMatch(res.body, /name="y2_2"/);
  assert.match(res.body, /TR73 0011 1000 0000 0163 9866 18/);
  assert.match(res.body, /UMRE ABCDEFGH23/);
  for (const yasak of ["en ucuz", "garanti", "indirim", "ücretsiz", "maliyet", "kâr"]) assert.ok(!res.body.toLowerCase().includes(yasak), yasak);
});

test("sayfa: kayıt yoksa 404, tamamı ödendiyse teşekkür, süresi dolduysa form yok", async () => {
  let res = await cagir(ode, { method: "GET", query: { t: T } }, { env: ENV, fetch: servis(null, []) });
  assert.strictEqual(res.statusCode, 404);
  res = await cagir(ode, { method: "GET", query: { t: T } }, { env: ENV, fetch: servis({ ...KAYIT(), durum: "odendi" }, []) });
  assert.match(res.body, /Ödemeniz alındı/); assert.doesNotMatch(res.body, /name="pan"/);
  res = await cagir(ode, { method: "GET", query: { t: T } }, { env: ENV, fetch: servis({ ...KAYIT(), son: "2020-01-01T00:00:00Z" }, []) });
  assert.match(res.body, /süresi doldu/); assert.doesNotMatch(res.body, /name="pan"/);
});

test("ödeme: yalnız seçilen oda, tamamının tutarıyla bankaya gider; kart bilgisi kayda gitmez", async () => {
  const iz = [], k = KAYIT();
  const res = await cagir(ode, { method: "POST", body: ODA2 }, { env: ENV, fetch: servis(k, iz) });
  assert.strictEqual(res.statusCode, 200); assert.match(res.body, /<form/);
  assert.deepStrictEqual(k.baslat.odalar, [2]);
  assert.deepStrictEqual(k.baslat.yolcu.yolcular, ["Ayşe Veli", "Can Veli"]);
  const banka = iz.find((x) => x.url === "https://pos.otelgusto.com/qnb/prod3d");
  const f = Object.fromEntries(new URLSearchParams(banka.o.body));
  assert.strictEqual(f.PurchAmount, "200000.00");
  assert.strictEqual(f.OrderId, k.baslat.orderId); assert.match(f.OrderId, /^GUABCDEFGH23[A-Z0-9]+$/);
  assert.strictEqual(f.Hash, qnb.formHash(f, "K1"));
  assert.strictEqual(f.OkUrl, "https://www.gustovaturizm.com/api/umre-odeme-sonuc");
  assert.ok(!JSON.stringify(k.baslat).includes("4111"), "kart bilgisi kayda gitmez");
});

test("ödeme: iki oda birlikte → toplam tutar", async () => {
  const iz = [], k = KAYIT();
  await cagir(ode, { method: "POST", body: { ...ODA2, oda1: "1", y1_0: "Ali Veli", y1_1: "Ece Veli", y1_2: "Efe Veli" } }, { env: ENV, fetch: servis(k, iz) });
  const f = Object.fromEntries(new URLSearchParams(iz.find((x) => x.url.includes("otelgusto")).o.body));
  assert.strictEqual(f.PurchAmount, "500000.00");
  assert.strictEqual(k.baslat.yolcu.yolcular.length, 5);
});

test("ödeme: oda seçilmemiş / odanın bir yolcusu eksik / ödenmiş oda / başkası ödüyor / süresi dolmuş → bankaya gitmez", async () => {
  const odenmis = KAYIT(); odenmis.odalar[1].durum = "odendi"; odenmis.durum = "kismi";
  const dolu = KAYIT(); dolu.dolu = [2];
  for (const [form, kayit, kod] of [
    [KART, KAYIT(), "secim"], [{ ...ODA2, y2_1: "" }, KAYIT(), "kart"], [{ ...ODA2, pan: "4111111111111112" }, KAYIT(), "kart"],
    [ODA2, odenmis, "secim"], [ODA2, dolu, "dolu"], [ODA2, { ...KAYIT(), durum: "odendi" }, "kapali"],
    [ODA2, { ...KAYIT(), son: "2020-01-01T00:00:00Z" }, "kapali"], [ODA2, null, "kapali"],
  ]) {
    const iz = [];
    const res = await cagir(ode, { method: "POST", body: form }, { env: ENV, fetch: servis(kayit, iz) });
    assert.strictEqual(res.statusCode, 303); assert.match(res.headers.location, new RegExp("odeme=" + kod), kod);
    assert.ok(!iz.some((x) => x.url.includes("otelgusto")), "bankaya gitmemeli: " + kod);
  }
});

function donus(env, ek = {}) {
  const c = qnb.config(env);
  const r = { OrderId: "GU" + T + "XYZ", AuthCode: "123456", ProcReturnCode: "00", "3DStatus": "1", ResponseRnd: "rr", PurchAmount: "200000.00", ...ek };
  r.ResponseHash = qnb.responseHash(r, c);
  return r;
}
const yanit = (ok, kalan) => (b, k) => ({ ok: ok && b.ok, tutarOk: true, kayit: true, odenen: [2], tutar_tl: 200000,
  yolcu: { yolcular: ["Ayşe Veli", "Can Veli"], eposta: "a@b.co" }, kalan, o: k });

test("dönüş: banka onayı → kayda işlenir, kalan oda bildirimde, sayfaya ok", async () => {
  const k = KAYIT(), bil = [];
  const res = await cagir(sonuc, { method: "POST", body: donus(ENV) }, { env: ENV, fetch: servis(k, [], yanit(true, [1])), bildir: async (a, b) => bil.push([a, b]) });
  assert.strictEqual(res.headers.location, "/umre-odeme/" + T + "?odeme=ok");
  assert.strictEqual(k.sonuc.ok, true); assert.strictEqual(k.sonuc.tutar, 200000); assert.strictEqual(k.sonuc.authCode, "123456");
  assert.match(bil[0][0], /ALINDI/); assert.match(bil[0][1], /2\. oda \(2 kişi\) · 200\.000,00 TL/); assert.match(bil[0][1], /Kalan: 1\. oda/); assert.match(bil[0][1], /Ayşe Veli/);
});

test("dönüş: son oda ödenince 'tüm odalar ödendi' + oda oda yolcular + rezervasyon föyü + operatör hatırlatması", async () => {
  const bil = [], k = KAYIT();
  k.rez = ["REZERVASYON FÖYÜ — test", "🏨 MEKKE: Otel A"];
  k.odalar[0].durum = "odendi"; k.odalar[0].yolcu = { yolcular: ["Ali Veli", "Ece Veli", "Efe Veli"], tel: "0532 000 00 00" };
  k.odalar[1].durum = "odendi"; k.odalar[1].yolcu = { yolcular: ["Ayşe Veli", "Can Veli"] };
  await cagir(sonuc, { method: "POST", body: donus(ENV) }, { env: ENV, fetch: servis(k, [], yanit(true, [])), bildir: async (a, b) => bil.push([a, b]) });
  assert.match(bil[0][1], /1\. oda \(3 kişilik, 300\.000,00 TL\): Ali Veli, Ece Veli, Efe Veli · ödendi/);
  assert.match(bil[0][1], /REZERVASYON FÖYÜ — test\n🏨 MEKKE: Otel A/);
  assert.match(bil[0][1], /TÜM ODALAR ÖDENDİ/); assert.match(bil[0][1], /Sıradaki iş/);
});

test("dönüş: imza bozuk / ret kodu → ödendi sayılmaz; kayıt tutarı reddederse KONTROL ET", async () => {
  for (const r of [{ ...donus(ENV), ResponseHash: "bozuk" }, donus(ENV, { ProcReturnCode: "05" })]) {
    const k = KAYIT(), bil = [];
    const res = await cagir(sonuc, { method: "POST", body: r }, { env: ENV, fetch: servis(k, [], yanit(true, [1])), bildir: async (a, b) => bil.push([a, b]) });
    assert.match(res.headers.location, /odeme=red/); assert.strictEqual(k.sonuc.ok, false); assert.match(bil[0][0], /olmadı/);
  }
  const bil = [];
  const res = await cagir(sonuc, { method: "POST", body: donus(ENV, { PurchAmount: "1.00" }) },
    { env: ENV, fetch: servis(KAYIT(), [], (b, k) => ({ ...yanit(false, [1, 2])(b, k), tutarOk: false })), bildir: async (a, b) => bil.push([a, b]) });
  assert.match(res.headers.location, /odeme=red/); assert.match(bil[0][0], /KONTROL ET/); assert.match(bil[0][1], /uyuşmuyor/);
});

test("pasaport: ödenen odanın yolcularına yükleme kutusu; yükleme teklif sunucusuna aktarılır, bozuk istek gitmez", async () => {
  const k = { ...KAYIT(), durum: "kismi", tarih: { gidis: "2027-02-05", donus: "2027-02-16" }, pasaportlar: { "2_1": { skt: "2027-06-20", yetersiz: true } } };
  k.odalar[1].durum = "odendi"; k.odalar[1].yolcu = { yolcular: ["Ayşe Veli", "Can Veli"] };
  let res = await cagir(ode, { method: "GET", query: { t: T } }, { env: ENV, fetch: servis(k, []) });
  assert.match(res.body, /PASAPORT VE FOTOĞRAF/); assert.strictEqual((res.body.match(/class="ppk"/g) || []).length, 2); assert.doesNotMatch(res.body, /isteğe bağlı\)?<\/span> <span class="vdur/);
  assert.match(res.body, /5 Şubat 2027/); assert.match(res.body, /Bu pasaportun süresi yetersiz/);
  const iz = [];
  const f = async (url, o) => { iz.push({ url, body: JSON.parse(o.body) }); return { ok: true, status: 200, json: async () => ({ ok: true, yetersiz: false, kalan_ay: 50, yuklenen: 1, gerekli: 2 }) }; };
  const g = "data:image/jpeg;base64," + "A".repeat(40000);
  res = await cagir(pasaport, { method: "POST", body: { t: T, oda: 2, i: 0, skt: "2031-05-01", kvkk: true, gorsel: g } }, { env: ENV, fetch: f });
  assert.strictEqual(res.statusCode, 200); assert.strictEqual(iz[0].url, "https://teklif.gustovaturizm.com/odeme/" + T + "/pasaport"); assert.strictEqual(iz[0].body.oda, 2);
  for (const b of [{ t: T, oda: 2, i: 0, skt: "01.05.2031", kvkk: true, gorsel: g }, { t: T, oda: 2, i: 0, skt: "2031-05-01", kvkk: true, gorsel: "data:text/html;base64,AAAA" }, { t: "kisa", oda: 2, i: 0, skt: "2031-05-01", kvkk: true, gorsel: g }]) {
    res = await cagir(pasaport, { method: "POST", body: b }, { env: ENV, fetch: f }); assert.strictEqual(res.statusCode, 400);
  }
  assert.strictEqual(iz.length, 1);
});

test("dönüş: ödeme e-postası adım adım iş bağlantılarıyla başlar (HTML düğmeler)", async () => {
  const bil = [], k = KAYIT();
  const adimlar = [{ key: "odeme", ad: "Ödeme tamamlandı", tamam: true, url: "u0" },
    { key: "ucus", ad: "Uçak biletleri alındı", tamam: false, url: "https://teklif.gustovaturizm.com/crm/alis/" + T + "?is=ucus#ucus" }];
  await cagir(sonuc, { method: "POST", body: donus(ENV) }, { env: ENV, fetch: servis(k, [], (b, kk) => ({ ...yanit(true, [])(b, kk), adimlar })), bildir: async (a, b, h) => bil.push([a, b, h]) });
  assert.match(bil[0][1], /^YAPILACAKLAR/);
  assert.match(bil[0][1], /2\. Uçak biletleri alındı\n   https:\/\/teklif\.gustovaturizm\.com\/crm\/alis\/ABCDEFGH23\?is=ucus/);
  assert.match(bil[0][2], /<a href="https:\/\/teklif\.gustovaturizm\.com\/crm\/alis\/ABCDEFGH23\?is=ucus#ucus"/);
  assert.match(bil[0][2], /✅ Ödeme tamamlandı/);
});

test("vesikalık: tarihsiz kabul edilir, tur=vesika ile aktarılır; ayrı fotoğraf bölümü", async () => {
  const pasaport = require("../api/umre-pasaport");
  const giden = [];
  const f = async (url, o) => { giden.push([url, JSON.parse(o.body)]); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  const res = await cagir(pasaport, { method: "POST", body: { t: T, oda: 1, i: 0, tur: "vesika", kvkk: true, gorsel: "data:image/jpeg;base64,AAAA" } }, { env: ENV, fetch: f });
  assert.equal(res.statusCode, 200);
  assert.equal(giden[0][1].tur, "vesika");
  assert.equal(giden[0][1].skt, undefined);
  const red = await cagir(pasaport, { method: "POST", body: { t: T, oda: 1, i: 0, gorsel: "data:image/jpeg;base64,AAAA" } }, { env: ENV, fetch: f });
  assert.equal(red.statusCode, 400);
});

test("ödendi sayfası: tutar kartı yok, kısa program özeti var, fiyat/maliyet satırı sızmaz", async () => {
  const odeme = require("../api/umre-odeme");
  const o = { token: T, ref: "r", durum: "odendi", kisi: 2, tutar_tl: 1, usd_kisi: 1, usd_toplam: 1, ozet: ["Deneme kaydı, 1 TL"], tarih: { gidis: "2027-02-05", donus: "2027-02-16" },
    odalar: [{ no: 1, kisi: 2, tutar_tl: 1, durum: "odendi", yolcu: { yolcular: ["A B", "C D"] } }],
    rez: ["12 günlük umre, Medine + Mekke · 4 kişi", "", "✈ UÇUŞ · ekonomi · Kabin bagajı + 23 kg bagaj dahil (ekonomi bilet)", "  5 Şub Cum 13:00 Ankara → 16:45 Cidde (AJet)",
      "  Teklifteki bilet: 23.357 TL/kişi", "", "🏨 MEKKE: Otel A", "  5 Şub 2027 giriş → 8 Şub 2027 çıkış · 3 gece", "  2 oda · standart oda · Yarım pansiyon", "  Teklifteki fiyat: 606 $ oda başı",
      "", "💵 TEKLİF MALİYETİ (kişi başı $): uçak 464", "  Satış 2.140 $ → kâr 241 $/kişi"] };
  const res = await cagir(odeme, { method: "GET", query: { t: T } }, { env: ENV, fetch: async () => ({ ok: true, status: 200, json: async () => o }) });
  assert.match(res.body, /PROGRAMINIZ/); assert.match(res.body, /Otel A/); assert.match(res.body, /5 Şub → 8 Şub · 3 gece · Kahvaltı ve akşam yemeği/);
  assert.doesNotMatch(res.body, /Teklifteki|kâr|606|23\.357|Deneme kaydı|class="tut"|Yarım pansiyon/);
});

test("dönüş: müşteri onay e-postası durumu bildirime yazılır", async () => {
  const bil = [], k = KAYIT();
  await cagir(sonuc, { method: "POST", body: donus(ENV) }, { env: ENV, fetch: servis(k, [], (b, kk) => ({ ...yanit(true, [])(b, kk), musteri_eposta: { ok: false, kime: "a@b.com", hata: "E_SENDER_NOT_VERIFIED" } })), bildir: async (a, b) => bil.push([a, b]) });
  assert.match(bil[0][1], /müşteriye ödeme onayı e-postası gitmedi \(E_SENDER_NOT_VERIFIED\)/);
});

test("pasaport: açık rıza (kvkk) olmadan görsel kabul edilmez; sayfada onay kutusu var", async () => {
  const pasaport = require("../api/umre-pasaport");
  let giden = 0;
  const f = async () => { giden++; return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  const red = await cagir(pasaport, { method: "POST", body: { t: T, oda: 1, i: 0, skt: "2030-01-01", gorsel: "data:image/jpeg;base64,AAAA" } }, { env: ENV, fetch: f });
  assert.equal(red.statusCode, 400); assert.equal(giden, 0);
  const ok = await cagir(pasaport, { method: "POST", body: { t: T, oda: 1, i: 0, skt: "2030-01-01", kvkk: true, gorsel: "data:image/jpeg;base64,AAAA" } }, { env: ENV, fetch: f });
  assert.equal(ok.statusCode, 200);
});
