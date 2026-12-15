// node --test test/  — sipariş kart ödemesi uçları (banka ve bildirim taklit)
const test = require("node:test");
const assert = require("node:assert");
const qnb = require("../api/_qnb");
const ode = require("../api/siparis-ode");
const sonuc = require("../api/siparis-ode-sonuc");

const ENV = { QNB_ENV: "prod", QNB_MERCHANT_ID: "M1", QNB_USER_CODE: "U1", QNB_USER_PASS: "P1", QNB_MERCHANT_PASS: "K1", QNB_RELAY_KEY: "R1" };
const LISTE = { "ozgul-heimtextil-78610e": { tutar_tl: 83347, aciklama: "Özgül Ambalaj – Heimtextil", aktif: true },
                "kapali-is-aaaaaa": { tutar_tl: 100, aciklama: "x", aktif: false } };
const KART = { slug: "ozgul-heimtextil-78610e", ad: "Ali Veli", pan: "4111 1111 1111 1111", skt: "12/30", cvv: "123", onay: "1" };

function cagir(h, body, deps) {
  const res = { headers: {}, statusCode: 0, body: "", setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b || ""; } };
  return h({ method: "POST", body }, res, deps).then(() => res);
}

test("luhn", () => { assert.ok(qnb.luhn("4111111111111111")); assert.ok(!qnb.luhn("4111111111111112")); });

test("ödeme: tutar sunucudan, aktarıcıya imzalı 3D isteği gider, banka HTML'i döner", async () => {
  let giden;
  const fetchTaklit = async (url, o) => { giden = { url, o }; return { ok: true, status: 200, text: async () => "<html><form action='acs'></form></html>" }; };
  const res = await cagir(ode, { ...KART, tutar: "1" }, { env: ENV, siparisler: LISTE, fetch: fetchTaklit });
  assert.strictEqual(res.statusCode, 200);
  assert.match(res.body, /<form/);
  assert.strictEqual(giden.url, "https://pos.otelgusto.com/qnb/prod3d");
  assert.strictEqual(giden.o.headers["X-Relay-Key"], "R1");
  const f = Object.fromEntries(new URLSearchParams(giden.o.body));
  assert.strictEqual(f.PurchAmount, "83347.00");          // sayfadan gelen "tutar" yok sayılır
  assert.strictEqual(f.TxnType, "Auth");
  assert.strictEqual(f.Currency, "949");
  assert.strictEqual(f.Expiry, "1230");
  assert.strictEqual(f.Pan, "4111111111111111");
  assert.match(f.OrderId, /^GS78610E[A-Z0-9]+$/);
  assert.strictEqual(f.Hash, qnb.formHash(f, "K1"));
  assert.strictEqual(f.OkUrl, "https://gustovaturizm.com/api/siparis-ode-sonuc");
});

test("ödeme: hatalı kart / onaysız / kapalı sipariş / eksik anahtar bankaya gitmez", async () => {
  const yok = async () => { throw new Error("bankaya gitmemeli"); };
  for (const [body, env, kod] of [
    [{ ...KART, pan: "4111111111111112" }, ENV, "kart"],
    [{ ...KART, onay: "" }, ENV, "kart"],
    [{ ...KART, skt: "01/20" }, ENV, "kart"],
    [{ ...KART, slug: "kapali-is-aaaaaa" }, ENV, "kapali"],
    [{ ...KART, slug: "olmayan" }, ENV, "kapali"],
    [{ ...KART, slug: "__proto__" }, ENV, "kapali"],
    [KART, { ...ENV, QNB_RELAY_KEY: "" }, "kapali"],
  ]) {
    const res = await cagir(ode, body, { env, siparisler: LISTE, fetch: yok });
    assert.strictEqual(res.statusCode, 303);
    assert.match(res.headers.location, new RegExp("odeme=" + kod));
  }
});

function bankaDonusu(ek) {
  const r = { OrderId: "GS78610EABC123", AuthCode: "123456", ProcReturnCode: "00", "3DStatus": "1", ResponseRnd: "rnd", PurchAmount: "83347.00", ...ek };
  r.ResponseHash = qnb.responseHash(r, qnb.config(ENV));
  return r;
}

test("dönüş: imzalı başarılı yanıt → ok + 'ALINDI' bildirimi", async () => {
  const mesajlar = [];
  const res = await cagir(sonuc, bankaDonusu(), { env: ENV, siparisler: LISTE, bildir: async (k, m) => mesajlar.push(k + m) });
  assert.strictEqual(res.headers.location, "/siparis/ozgul-heimtextil-78610e?odeme=ok#odeme");
  assert.match(mesajlar[0], /ALINDI/);
  assert.match(mesajlar[0], /83\.347,00 TL/);
});

test("dönüş: sahte imza, ret kodu, farklı tutar → red", async () => {
  for (const r of [
    { ...bankaDonusu(), ResponseHash: "sahte" },
    bankaDonusu({ ProcReturnCode: "51", ErrMsg: "Yetersiz bakiye" }),
    bankaDonusu({ PurchAmount: "1.00" }),
  ]) {
    const mesajlar = [];
    const res = await cagir(sonuc, r, { env: ENV, siparisler: LISTE, bildir: async (k, m) => mesajlar.push(k + m) });
    assert.match(res.headers.location, /odeme=red/);
    assert.match(mesajlar[0], /olmadı/);
  }
});

test("sonuç: başarılı ödemede şifreli iç föy çözülüp bildirime eklenir, anahtarsız uyarı yazar", async () => {
  const crypto = require("crypto");
  const hex = crypto.randomBytes(32).toString("hex"), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", Buffer.from(hex, "hex"), iv);
  const ct = Buffer.concat([c.update("ALIŞ: 725.34 $"), c.final()]);
  const blob = Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64");
  const liste = { "ozgul-heimtextil-78610e": { ...LISTE["ozgul-heimtextil-78610e"], ic: blob } };
  for (const [env, bek] of [[{ ...ENV, SIPARIS_IC_ANAHTAR: hex }, /İÇ BİLGİ[\s\S]*ALIŞ: 725\.34 \$/], [ENV, /SIPARIS_IC_ANAHTAR eksik/]]) {
    let giden = "";
    await cagir(sonuc, bankaDonusu(), { env, siparisler: liste, bildir: async (k, m) => { giden = m; } });
    assert.match(giden, bek);
  }
  let red = "";
  await cagir(sonuc, bankaDonusu({ ProcReturnCode: "05", "3DStatus": "0" }), { env: { ...ENV, SIPARIS_IC_ANAHTAR: hex }, siparisler: liste, bildir: async (k, m) => { red = m; } });
  assert.doesNotMatch(red, /İÇ BİLGİ/);
});

test("sonuç: JSON föy → e-postaya HTML (ödeme kutusuyla), Telegram'a metin", async () => {
  const crypto = require("crypto");
  const hex = crypto.randomBytes(32).toString("hex"), iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", Buffer.from(hex, "hex"), iv);
  const ct = Buffer.concat([c.update(JSON.stringify({ metin: "ALIŞ düz", html: "<div>{{ODEME}}<b>föy</b></div>" })), c.final()]);
  const liste = { "ozgul-heimtextil-78610e": { ...LISTE["ozgul-heimtextil-78610e"], ic: Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64") } };
  let m = "", h = "";
  await cagir(sonuc, bankaDonusu(), { env: { ...ENV, SIPARIS_IC_ANAHTAR: hex }, siparisler: liste, bildir: async (k, mm, hh) => { m = mm; h = hh; } });
  assert.match(m, /ALIŞ düz/);
  assert.match(h, /Kart ödemesi alındı: 83\.347,00 TL/);
  assert.match(h, /<b>föy<\/b>/);
  assert.doesNotMatch(h, /\{\{ODEME\}\}/);
});
