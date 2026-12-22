// Umre ödeme sayfası (UMRE-OTOMASYON.md A3). GET /umre-odeme/<token> → sayfa; POST → seçilen odaları ayır + QNB 3D (Auth, TL).
// Ödeme oda oda (Fatih 22.12.2026): bir oda yalnız tamamıyla ödenir (2 kişilik oda = 2 kişilik tutar); herkes istediği kadar odayı öder.
// Tutar ve sipariş bilgisi teklif.gustovaturizm.com'daki kayıttan okunur; tarayıcıdan gelen tutara güvenilmez.
// Kart bilgisi saklanmaz, kayda ya da hata mesajına yazılmaz.
const qnb = require("./_qnb");
const umre = require("./_umre");

const e = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const tl = (x) => Number(x).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = (x) => Number(x).toLocaleString("tr-TR", { maximumFractionDigits: 0 });
const MESAJ = {
  ok: ["ok", "Ödemeniz alındı.", "Rezervasyonunuz operatör onayı bekliyor; uçak ve otel yerleri kesinleştiğinde size bilgi vereceğiz."],
  kismi: ["ok", "Ödemeniz alındı.", "Ödediğiniz odalar ayrıldı. Kalan odalar bu sayfadan ödenebilir; tümü ödenince rezervasyon operatör onayına gider."],
  dolu: ["hata", "Seçtiğiniz odanın ödemesi şu an başka biri tarafından yapılıyor ya da yapılmış.", "Sayfadaki güncel durumu kontrol edip başka bir oda seçin."],
  secim: ["hata", "Oda seçmediniz.", "Ödemek istediğiniz odayı ya da odaları işaretleyin."],
  red: ["hata", "Ödeme tamamlanamadı.", "Bankanız işlemi onaylamadı. Kart bilgilerini kontrol edip yeniden deneyebilir ya da havale ile ödeyebilirsiniz."],
  kart: ["hata", "Bilgiler eksik ya da hatalı.", "Yolcu adlarını, iletişim bilgilerini ve kart bilgilerini kontrol edin."],
  banka: ["hata", "Bankaya şu an ulaşılamadı.", "Birkaç dakika sonra yeniden deneyin ya da havale ile ödeyin."],
  kapali: ["hata", "Kartla ödeme şu an açık değil.", "Havale ile ödeyebilir ya da bize WhatsApp'tan yazabilirsiniz."],
};

function alanlar(req) {
  let b = req.body;
  if (typeof b === "string") b = Object.fromEntries(new URLSearchParams(b));
  return b && typeof b === "object" ? b : {};
}

const AYLAR = ["", "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const tarihYaz = (iso) => { const [y, a, g] = String(iso || "").split("-").map(Number); return y ? `${g} ${AYLAR[a]} ${y}` : ""; };

// Ödenen odaların yolcuları için pasaport fotoğrafı + son geçerlilik tarihi (Fatih 22.12.2026). Görsel tarayıcıda küçültülür.
function pasaportBolumu(o) {
  const odenen = (o.odalar || []).filter((x) => x.durum === "odendi");
  if (!odenen.length) return "";
  const pp = o.pasaportlar || {}, vs = o.vesikalar || {}, gidis = (o.tarih || {}).gidis || "";
  const kisiler = odenen.flatMap((x) => Array.from({ length: x.kisi }, (_, i) => ({ oda: x.no, i, ad: ((x.yolcu || {}).yolcular || [])[i] || `${i + 1}. yolcu`, p: pp[x.no + "_" + i], v: vs[x.no + "_" + i] })));
  const eksik = kisiler.filter((k) => !k.p || k.p.yetersiz).length;
  const rozet = (k) => !k.p ? '<span class="rz bek">Bekleniyor</span>' : k.p.yetersiz ? '<span class="rz kir">Süre yetersiz</span>' : '<span class="rz tam">Alındı</span>';
  return `<style>
.ppg{background:#fff;border:1.5px solid var(--cz);border-radius:16px;padding:14px 16px;margin-bottom:14px}
.kv{display:flex;gap:10px;align-items:flex-start;margin:12px 0 0;padding:10px 12px;background:#faf8f2;border:1px solid var(--cz);border-radius:12px;font-size:14px;font-weight:500;line-height:1.45;cursor:pointer}.kv input{width:22px;height:22px;flex:0 0 22px;margin:1px 0 0;accent-color:#B5993E}.kv.uyar{border-color:#b42318;background:#fdecea}
.ppg h3{font-size:18px;margin:0 0 2px}.ppg .alt{color:var(--gri);font-size:14px;margin:0}
.ppk{background:#fff;border:1.5px solid var(--cz);border-radius:18px;margin-bottom:16px;overflow:hidden}
.ppk .bas{display:flex;align-items:center;gap:10px;padding:14px 16px;background:#faf8f2;border-bottom:1.5px solid var(--cz)}
.ppk .bas b{font-size:18px}.ppk .bas small{display:block;color:var(--gri);font-size:13px;font-weight:600}
.ppk .bas .dur{margin-left:auto}.rz{font-size:13px;font-weight:800;border-radius:20px;padding:4px 10px;white-space:nowrap}
.rz.bek{background:#f1efe8;color:var(--gri)}.rz.tam{background:#eaf6ee;color:#17663a}.rz.kir{background:#fdecea;color:#b42318}
.blk{padding:14px 16px}.blk+.blk{border-top:1.5px solid var(--cz)}
.blk .bb{display:flex;align-items:center;gap:10px;margin-bottom:6px}.blk .no{flex:0 0 26px;height:26px;border-radius:50%;background:var(--lac);color:#fff;font-weight:800;font-size:14px;display:flex;align-items:center;justify-content:center}
.blk .bb b{font-size:16px}.blk .bb .ok2{margin-left:auto;color:#17663a;font-weight:800;font-size:14px}
.blk .acik{color:var(--gri);font-size:14px;margin:0 0 10px}
.sec{display:flex;align-items:center;gap:12px;border:2px dashed #d8d4c8;border-radius:14px;padding:12px;cursor:pointer;margin:0;font-weight:700;font-size:15px;background:#fcfbf8}
.blk input[type=date]+.sec{margin-top:12px}.sec:active{background:#f4f1e8}.sec input{display:none}.sec .on{width:56px;height:56px;flex:0 0 56px;border-radius:10px;background:#eeeae0 center/cover no-repeat;display:flex;align-items:center;justify-content:center;color:var(--gri);font-size:26px;font-weight:400}
.sec .yz small{display:block;color:var(--gri);font-weight:500;font-size:13px}
.blk button{margin-top:12px;padding:13px;font-size:16px}.blk button.ikinci{background:#fff;color:var(--lac);border:1.5px solid var(--lac)}
.gnd{padding:0 16px 16px}.gnd button{margin-top:0;padding:14px;font-size:17px}.blk .msj{margin:8px 0 0;font-size:14px;color:var(--gri)}.blk .msj:empty{display:none}.u{color:#b42318;font-style:normal}
</style>
<h2>PASAPORT VE FOTOĞRAF</h2>
<div class="ppg"><h3>${eksik ? "İşlemlere başlamak için her yolcunun pasaportu gerekiyor" : "Tüm pasaportlar alındı, teşekkür ederiz"}</h3>
<p class="alt">Vize, uçak bileti ve otel kayıtları pasaporttaki bilgilere göre yapılır.${gidis ? ` Suudi Arabistan girişte pasaportun en az 6 ay geçerli olmasını ister; gidiş tarihiniz ${tarihYaz(gidis)}.` : ""}</p>
<label class="kv"><input type="checkbox" id="kvkk"${o.kvkk ? " checked" : ""}><span>Pasaport ve fotoğrafların vize, uçak bileti ve otel kayıtları için işlenmesine ve bu amaçla yurt dışındaki otel, havayolu ve vize makamlarıyla paylaşılmasına açık rıza veriyorum. <a href="/gizlilik.html" target="_blank" rel="noopener">Aydınlatma Metni</a></span></label></div>
${kisiler.map((k) => `<div class="ppk" data-oda="${k.oda}" data-i="${k.i}">
<div class="bas"><div><b>${e(k.ad)}</b><small>${k.oda}. oda</small></div><span class="dur">${rozet(k)}</span></div>
<div class="blk"><div class="bb"><span class="no">1</span><b>Pasaport</b></div>
<p class="acik">Fotoğraflı sayfanın tamamı görünsün, okunaklı ve ışık yansımasız olsun.</p>
<label>Son geçerlilik tarihi</label><input type="date" class="skt" value="${e(k.p ? k.p.skt : "")}">
<label class="sec"><input type="file" class="dosya" accept="image/*"><span class="on">+</span><span class="yz">Pasaport fotoğrafını seçin<small>${k.p ? "Yüklendi. Değiştirmek için yenisini seçin." : "Kamera ya da galeriden"}</small></span></label>
<p class="msj pmsj">${k.p && k.p.yetersiz ? '<b class="u">Bu pasaportun süresi yetersiz.</b> Lütfen pasaportu yenileyip yeni pasaportun fotoğrafını buradan gönderin.' : ""}</p></div>
<div class="blk"><div class="bb"><span class="no">2</span><b>Vesikalık fotoğraf</b><span class="ok2 vdur">${k.v ? "Alındı" : ""}</span></div>
<p class="acik">Vesikalık ya da düz, açık renkli bir duvar önünde yüzün tam karşıdan göründüğü bir fotoğraf.</p>
<label class="sec"><input type="file" class="vdosya" accept="image/*"><span class="on">+</span><span class="yz">Fotoğrafı seçin<small>${k.v ? "Yüklendi. Değiştirmek için yenisini seçin." : "Kamera ya da galeriden"}</small></span></label>
<p class="msj vmsj"></p></div>
<div class="gnd"><button type="button" class="gonder">${k.p ? "Yeniden gönder" : "Gönder"}</button><p class="msj gmsj"></p></div>
</div>`).join("")}
<script>(function(){var T=${JSON.stringify(o.token)},G=${JSON.stringify(gidis)};
function ay(a,b){var x=new Date(a+"T00:00:00Z"),y=new Date(b+"T00:00:00Z"),m=(y.getUTCFullYear()-x.getUTCFullYear())*12+(y.getUTCMonth()-x.getUTCMonth());if(y.getUTCDate()<x.getUTCDate())m--;return m}
function kucult(f,cb,en){var r=new FileReader();r.onload=function(){var im=new Image();im.onload=function(){var s=Math.min(1,(en||1800)/Math.max(im.width,im.height)),c=document.createElement("canvas");c.width=Math.round(im.width*s);c.height=Math.round(im.height*s);c.getContext("2d").drawImage(im,0,0,c.width,c.height);cb(c.toDataURL("image/jpeg",.85))};im.onerror=function(){cb(null)};im.src=r.result};r.readAsDataURL(f)}
document.querySelectorAll(".sec input").forEach(function(inp){inp.onchange=function(){var f=inp.files[0],l=inp.parentNode,on=l.querySelector(".on"),yz=l.querySelector(".yz small");if(!f)return;
yz.textContent=f.name;var r=new FileReader();r.onload=function(){on.style.backgroundImage="url("+r.result+")";on.textContent=""};r.readAsDataURL(f)}});
document.querySelectorAll(".ppk").forEach(function(d){var oda=+d.dataset.oda,i=+d.dataset.i,b=d.querySelector(".gonder"),gm=d.querySelector(".gmsj"),pm=d.querySelector(".pmsj"),vm=d.querySelector(".vmsj");
function yolla(veri){return fetch("/api/umre-pasaport",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(veri)}).then(function(r){return r.json()})}
function oku(f,en){return new Promise(function(ok){kucult(f,ok,en)})}
b.onclick=function(){var s=d.querySelector(".skt").value,pf=d.querySelector(".dosya").files[0],vf=d.querySelector(".vdosya").files[0],var_=d.querySelector(".dur .tam");
gm.textContent="";pm.textContent="";vm.textContent="";var kv=document.getElementById("kvkk");
if(!kv.checked){kv.parentNode.classList.add("uyar");kv.parentNode.scrollIntoView({block:"center"});gm.textContent="Göndermek için yukarıdaki onay kutusunu işaretleyin.";return}kv.parentNode.classList.remove("uyar");
if(!pf&&!vf){gm.textContent=var_?"Değiştirmek istediğiniz fotoğrafı seçin.":"Pasaport fotoğrafını seçin.";return}
if(pf&&!s){pm.textContent="Son geçerlilik tarihini girin.";return}
if(!pf&&!var_){pm.textContent="Pasaport fotoğrafını seçin.";return}
if(pf&&G&&ay(G,s)<6&&!confirm("Bu pasaportun süresi gidiş tarihinden itibaren 6 aydan az görünüyor. Suudi Arabistan girişte en az 6 ay geçerlilik ister. Yine de göndermek istiyor musunuz?"))return;
b.disabled=true;b.textContent="Gönderiliyor…";var son={};
var is=Promise.resolve();
if(pf)is=is.then(function(){return oku(pf)}).then(function(g){if(!g)throw"okunamadi";return yolla({t:T,oda:oda,i:i,skt:s,kvkk:true,gorsel:g})}).then(function(j){if(!j.ok)throw"pasaport";son.p=j;
d.querySelector(".dur").innerHTML=j.yetersiz?'<span class="rz kir">Süre yetersiz</span>':'<span class="rz tam">Alındı</span>';
pm.innerHTML=j.yetersiz?'<b class="u">Pasaportunuzun süresi yetersiz ('+j.kalan_ay+' ay).</b> Lütfen pasaportunuzu yenileyip yeni pasaportun fotoğrafını gönderin.':"Pasaport alındı."});
if(vf)is=is.then(function(){return oku(vf,1200)}).then(function(g){if(!g)throw"okunamadi";return yolla({t:T,oda:oda,i:i,tur:"vesika",kvkk:true,gorsel:g})}).then(function(j){if(!j.ok)throw"vesika";
d.querySelector(".vdur").textContent="Alındı";vm.textContent="Fotoğraf alındı."});
is.then(function(){b.disabled=false;b.textContent="Yeniden gönder";d.querySelector(".dosya").value="";d.querySelector(".vdosya").value="";
gm.textContent=son.p&&!son.p.yetersiz?(son.p.yuklenen>=son.p.gerekli?"Teşekkür ederiz. Tüm pasaportlar tamam, işlemlere başlıyoruz.":"Teşekkür ederiz. "+(son.p.gerekli-son.p.yuklenen)+" yolcunun pasaportu bekleniyor."):son.p?"":"Teşekkür ederiz."})
.catch(function(h){b.disabled=false;b.textContent=var_?"Yeniden gönder":"Gönder";gm.textContent=h==="okunamadi"?"Fotoğraf okunamadı, başka bir fotoğraf deneyin.":h==="vesika"?"Pasaport alındı, fotoğraf gönderilemedi. Yeniden deneyin.":"Gönderilemedi. Yeniden deneyin ya da WhatsApp'tan gönderin."})}})})();</script>`;
}

// Ödeme sonrası müşteriye kısa program özeti (Fatih 22.12.2026): iç föyden yalnız lojistik satırlar; fiyat/maliyet satırları atılır.
function programOzeti(o) {
  const rez = o.rez || [], bloklar = [];
  let b = null;
  for (const l of rez) {
    if (!l.trim()) { b = null; continue; }
    if (/^\S/.test(l)) { b = { bas: l, alt: [] }; bloklar.push(b); } else if (b) b.alt.push(l.trim());
  }
  const fiyatli = (x) => /\$|TL|Teklif|kâr|maliyet|fiyat/i.test(x);
  const satir = [];
  const gun = rez.find((l) => /^\d+ günlük umre/.test(l));
  for (const k of bloklar) {
    if (k.bas.startsWith("✈")) {
      const bag = (k.bas.split(" · ").slice(2).join(" · ") || "").replace(/\s*\(ekonomi bilet\)/, "");
      satir.push(["Uçuş", k.alt.filter((x) => !fiyatli(x)).concat(bag ? [bag] : [])]);
    } else if (k.bas.startsWith("🏨")) {
      const m = k.bas.match(/^🏨\s*([^:]+):\s*(.+)$/);
      if (!m) continue;
      const sehir = m[1].trim().toLocaleLowerCase("tr").replace(/^./, (c) => c.toLocaleUpperCase("tr"));
      const tarih = (k.alt[0] || "").replace(/ \d{4}/g, "").replace(" giriş → ", " → ").replace(" çıkış", "");
      const p0 = ((k.alt[1] || "").split(" · ").pop() || "").trim(), pk = p0.toLocaleLowerCase("tr");
      const pans = /yarım|half/.test(pk) ? "Kahvaltı ve akşam yemeği" : /tam pansiyon|full/.test(pk) ? "Üç öğün yemek" : /kahvalt/.test(pk) ? "Kahvaltı dahil" : /oda|room only/.test(pk) ? "Yemeksiz" : p0;
      satir.push([sehir + " oteli", [m[2].trim(), [tarih, pans].filter(Boolean).join(" · ")]]);
    } else if (k.bas.startsWith("🚄")) {
      const x = k.bas.replace(/^🚄\s*TREN \(Haramain\):\s*/, "").split(" · ");
      satir.push(["Hızlı tren", [x[0] + (x[1] ? " · " + x[1].replace(/ \d{4}/, "") : "")]]);
    } else if (k.bas.startsWith("🚐")) {
      satir.push(["Transferler", (k.bas.split(":").slice(1).join(":") || "").split(" · ").map((x) => x.trim()).filter(Boolean).map((x) => x.replace(/^./, (c) => c.toLocaleUpperCase("tr")))]);
    } else if (k.bas.startsWith("🛂")) satir.push(["Vize", ["Umre vizesi ve çıkış harcı dahil"]]);
  }
  if (!satir.length) return "";
  const kisi = (o.odalar || []).filter((x) => x.durum === "odendi").reduce((a, x) => a + x.kisi, 0) || o.kisi;
  return `<h2>PROGRAMINIZ</h2><div class="k prg"><p class="pb">${e(gun ? gun.split(" · ")[0] : o.baslik || "Umre programı")}</p><p class="gri">${o.tarih ? `${tarihYaz(o.tarih.gidis)} – ${tarihYaz(o.tarih.donus)} · ` : ""}${e(kisi)} kişi</p>
${satir.map(([b, xs]) => `<div class="ps"><span>${e(b)}</span><div>${xs.map((x) => `<p>${e(x)}</p>`).join("")}</div></div>`).join("")}</div>
<style>.prg .pb{font-size:19px;font-weight:800;margin:0}.ps{display:flex;gap:12px;padding:10px 0;border-top:1px solid var(--cz)}.ps:first-of-type{margin-top:8px}.ps span{flex:0 0 96px;color:var(--gri);font-size:14px;font-weight:700}.ps div{flex:1}.ps p{margin:0 0 2px;font-size:15px}</style>`;
}

function sayfa(o, durum, kapali) {
  const odendi = o && o.durum === "odendi";
  if (durum === "ok" && o && o.durum === "kismi") durum = "kismi";
  const doldu = o && !odendi && o.son && Date.parse(o.son) < Date.now();
  const m = MESAJ[odendi ? "ok" : durum];
  const ust = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Umre ödeme — GUSTOVA Turizm</title><meta name="theme-color" content="#1F3858">
<style>
:root{--lac:#1F3858;--alt:#B5993E;--gri:#5f6b7a;--cz:#ece7da;--zem:#f6f4ee}
*{box-sizing:border-box}body{margin:0;background:var(--zem);color:var(--lac);font:17px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
main{max-width:560px;margin:0 auto;padding:18px 16px 40px}.marka{font-weight:800;letter-spacing:3px;color:var(--alt)}
h1{font-size:26px;line-height:1.2;margin:8px 0 14px}h2{font-size:13px;letter-spacing:2px;color:var(--alt);margin:24px 0 8px}
.k{background:#fff;border:1.5px solid var(--cz);border-radius:16px;padding:14px 16px}.k p{margin:4px 0}.gri{color:var(--gri);font-size:15px}
.tut{font-size:34px;font-weight:800;line-height:1.1;margin-top:8px}.tut small{font-size:15px;color:var(--gri);font-weight:600;display:block}
label{display:block;font-size:14px;font-weight:700;margin:10px 0 4px}input{width:100%;font:inherit;padding:11px;border:1.5px solid #d8d4c8;border-radius:10px;background:#fff}
.iki{display:flex;gap:10px}.iki>div{flex:1}button{width:100%;padding:15px;border:0;border-radius:12px;background:var(--alt);color:#fff;font-family:inherit;font-weight:800;font-size:18px;margin-top:16px;cursor:pointer}
.ok,.hata{border-radius:14px;padding:12px 14px;margin:0 0 14px}.ok{background:#eaf6ee;border:1.5px solid #b9e0c6}.hata{background:#fdecea;border:1.5px solid #f3c2bd}
.row{display:flex;gap:8px;align-items:center;padding:6px 0;border-top:1px solid var(--cz);font-size:15px}.row:first-child{border:0}.row span{flex:0 0 92px;color:var(--gri)}.row code{flex:1;font:600 15px ui-monospace,Menlo,monospace;word-break:break-all}
.roz{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px;justify-content:center}.roz span{font-size:12px;font-weight:700;color:var(--gri);border:1px solid var(--cz);border-radius:8px;padding:3px 8px;background:#fff}
.oda{background:#fff;border:1.5px solid var(--cz);border-radius:16px;padding:12px 16px;margin-bottom:10px}.oda.sec{border-color:var(--alt);box-shadow:0 0 0 1px var(--alt)}
.oda .ust{display:flex;align-items:center;gap:10px;margin:0;font-size:17px;cursor:pointer}.oda .ust input{width:22px;height:22px;flex:0 0 22px;accent-color:#B5993E}.oda .ust span{margin-left:auto;font-weight:800;white-space:nowrap}
.oda .adlar{display:none;margin-top:6px}.oda.sec .adlar{display:block}.oda.bitti{opacity:.6}.oda.bitti span{color:#17663a;margin-left:auto;font-weight:800}
.pp{border-top:1px solid var(--cz);padding:10px 0 4px}.pp:first-of-type{border:0}.pp .ust{display:flex;gap:8px}.pp .dur{margin-left:auto;font-weight:700;font-size:14px;color:#17663a}.u{color:#b42318;font-style:normal}
.pp button{margin-top:10px;padding:11px;font-size:16px}
.imza{font-size:13px;color:var(--gri);text-align:center;margin-top:22px}.imza a{color:var(--lac)}
</style></head><body><main><div class="marka">GUSTOVA TURİZM</div>`;
  const alt = `<p class="imza">Fatih Çetin · GUSTOVA Turizm · TÜRSAB A Grubu 18492<br><a href="tel:+905323096001">0532 309 60 01</a> · <a href="https://wa.me/908503024913">WhatsApp 0850 302 49 13</a></p></main></body></html>`;
  if (!o) return ust + `<h1>Ödeme bağlantısı bulunamadı</h1><p>Bağlantı hatalı ya da süresi dolmuş olabilir. Bize WhatsApp'tan yazın, hemen yardımcı olalım.</p>` + alt;
  const ozet = `<div class="k"><p><b>${e(o.baslik)}</b></p><p>${e(o.secenek)}. seçenek · ${e(o.secenek_ad)}</p><p class="gri">${e(o.kisi)} kişi</p>${(o.ozet || []).map((x) => `<p class="gri">${e(x)}</p>`).join("")}
<div class="tut">${tl(o.tutar_tl)} TL<small>toplam · ${usd(o.usd_toplam)} USD karşılığı · kişi başı ${usd(o.usd_kisi)} USD</small></div></div>`;
  const odalar = o.odalar || [];
  if (odendi) return ust + `<div class="ok"><b>${m[1]}</b><br>${m[2]}</div><h1>Teşekkür ederiz</h1>${pasaportBolumu(o)}${programOzeti(o)}` + alt;
  if (doldu) return ust + `<h1>Bu ödeme bağlantısının süresi doldu</h1><p>Uçak ve otel fiyatları değiştiği için ödeme bağlantıları 48 saat geçerlidir. Güncel fiyat için bize WhatsApp'tan yazın.</p>${ozet}` + alt;
  const odaHtml = odalar.map((x) => x.durum === "odendi"
    ? `<div class="oda bitti"><div class="ust"><b>${x.no}. oda · ${x.kisi} kişilik</b><span>Ödendi</span></div></div>`
    : `<div class="oda"><label class="ust"><input type="checkbox" name="oda${x.no}" value="1" data-tutar="${x.tutar_tl}"${odalar.length === 1 ? " checked" : ""}>
<b>${x.no}. oda · ${x.kisi} kişilik</b><span>${tl(x.tutar_tl)} TL</span></label><div class="adlar">${Array.from({ length: x.kisi }, (_, i) =>
      `<label>${i + 1}. yolcu — ad soyad (pasaporttaki gibi)</label><input name="y${x.no}_${i}" maxlength="80"${x.no === 1 && i === 0 ? ' autocomplete="name"' : ""}>`).join("")}</div></div>`).join("");
  const acik = odalar.filter((x) => x.durum !== "odendi");
  const kod = "UMRE " + o.token;
  return ust + (m ? `<div class="${m[0]}"><b>${m[1]}</b><br>${m[2]}</div>` : "") + `<h1>Umre rezervasyonu — ödeme</h1>${pasaportBolumu(o)}${ozet}
<form method="post" action="/api/umre-odeme" autocomplete="on">
<input type="hidden" name="t" value="${e(o.token)}"><input type="hidden" name="onay" value="1">
<input name="web" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px">
<h2>ODALAR</h2><p class="gri" style="margin-top:0">Ödeme oda oda alınır: her oda kişi sayısı kadar tutarla, tamamı birlikte ödenir. Tüm odaları birlikte ya da yalnız kendi odanızı ödeyebilirsiniz.</p>
${odaHtml}<h2>İLETİŞİM</h2><div class="k">
<label>E-posta</label><input name="eposta" type="email" autocomplete="email" required maxlength="120">
<label>Cep telefonu</label><input name="tel" type="tel" autocomplete="tel" required maxlength="30" placeholder="05xx xxx xx xx">
<label>Fatura adı (isteğe bağlı)</label><input name="fatura" maxlength="200" placeholder="Ad soyad ve TCKN ya da şirket unvanı ve VKN"></div>
<h2>KARTLA ÖDEME</h2><div class="k">${kapali ? `<p>Kartla ödeme şu an açık değil. Aşağıdaki hesaba havale ile ödeyebilirsiniz.</p>` : `
<label>Kart üzerindeki ad</label><input name="ad" autocomplete="cc-name" required maxlength="50">
<label>Kart numarası</label><input name="pan" inputmode="numeric" autocomplete="cc-number" required maxlength="23" placeholder="0000 0000 0000 0000">
<div class="iki"><div><label>Son kullanma</label><input name="skt" inputmode="numeric" autocomplete="cc-exp" required maxlength="5" placeholder="AA/YY"></div>
<div><label>CVV</label><input name="cvv" inputmode="numeric" autocomplete="cc-csc" required maxlength="4" placeholder="000"></div></div>
<button type="submit" id="ode">Ödenecek: <span id="top">${acik.length === 1 ? tl(acik[0].tutar_tl) + " TL" : "oda seçin"}</span></button>
<div class="roz"><span>3D Secure</span><span>QNB altyapısı</span><span>Visa · Mastercard · Troy</span><span>256-bit SSL</span></div>
<p class="gri">Tek çekim. Kart bilgileriniz bizde saklanmaz; doğrudan bankaya iletilir.</p>`}</div></form>
<h2>HAVALE / EFT</h2><div class="k">
<div class="row"><span>Hesap adı</span><code>Gustova Turizm Tic. Ltd. Şti.</code></div>
<div class="row"><span>QNB · TL</span><code>TR73 0011 1000 0000 0163 9866 18</code></div>
${acik.map((x) => `<div class="row"><span>${x.no}. oda</span><code>${tl(x.tutar_tl)} TL</code></div>`).join("")}
<div class="row"><span>Açıklama</span><code>${e(kod)} ODA (oda no)</code></div>
<p class="gri">Birden çok odayı tek havaleyle ödeyebilirsiniz; açıklamaya oda numaralarını yazın. Dekontu yolcu adlarıyla birlikte WhatsApp'tan iletmeniz yeterli.</p></div>
<script>(function(){var f=document.querySelector("form"),t=document.getElementById("top");if(!f)return;function g(){var s=0,n=0;f.querySelectorAll(".oda input[type=checkbox]").forEach(function(c){var a=c.closest(".oda");a.classList.toggle("sec",c.checked);a.querySelectorAll(".adlar input").forEach(function(i){i.required=c.checked});if(c.checked){s+=+c.dataset.tutar;n++}});if(t)t.textContent=n?s.toLocaleString("tr-TR",{minimumFractionDigits:2,maximumFractionDigits:2})+" TL":"oda seçin"}f.addEventListener("change",g);g();f.addEventListener("submit",function(ev){if(!f.querySelector(".oda input:checked")){ev.preventDefault();alert("Ödemek istediğiniz odayı işaretleyin.")}})})();</script>
<p class="gri" style="margin-top:16px">Ödemeniz alındıktan sonra rezervasyonunuz operatör onayına gider; uçak ve otel yerleri kesinleştiğinde size bilgi veririz. Bu bağlantı ${new Date(o.son).toLocaleString("tr-TR", { timeZone: "Europe/Istanbul", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })} tarihine kadar geçerlidir.</p>` + alt;
}

const html = (res, kod, govde) => { res.statusCode = kod; res.setHeader("Content-Type", "text/html; charset=utf-8"); res.end(govde); };
const geri = (res, t, kod) => { res.statusCode = 303; res.setHeader("Location", "/umre-odeme/" + encodeURIComponent(t || "") + "?odeme=" + kod); res.end(); };

async function handler(req, res, deps = {}) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  const env = deps.env || process.env, f = deps.fetch || fetch;
  if (req.method === "GET") {
    const q = req.query || Object.fromEntries(new URL(req.url, "http://x").searchParams);
    const t = String(q.t || "").toUpperCase();
    let o = null; try { o = await umre.oku(env, t, f); } catch (er) { console.error("ödeme kaydı", er.message); }
    return html(res, o ? 200 : 404, sayfa(o, String(q.odeme || ""), !qnb.hazir(qnb.config(env))));
  }
  if (req.method !== "POST") { res.statusCode = 405; res.setHeader("Allow", "GET, POST"); return res.end(); }

  const b = alanlar(req);
  const t = String(b.t || "").toUpperCase();
  if (!umre.TOKEN.test(t)) return geri(res, t, "kapali");
  if (String(b.web || "")) return geri(res, t, "kart");
  let o; try { o = await umre.oku(env, t, f); } catch (er) { return geri(res, t, "banka"); }
  if (!o || !(o.durum === "acik" || o.durum === "kismi") || (o.son && Date.parse(o.son) < Date.now())) return geri(res, t, "kapali");

  const secili = (o.odalar || []).filter((x) => x.durum !== "odendi" && String(b["oda" + x.no] || "") === "1");
  if (!secili.length) return geri(res, t, "secim");
  const temiz = (v) => String(v || "").replace(/[^\p{L} .'-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 80);
  const yolcular = secili.flatMap((x) => Array.from({ length: x.kisi }, (_, i) => temiz(b["y" + x.no + "_" + i])));
  const eposta = String(b.eposta || "").trim().slice(0, 120), tel = String(b.tel || "").replace(/[^\d+ ]/g, "").trim().slice(0, 30);
  const pan = String(b.pan || "").replace(/\D/g, ""), skt = String(b.skt || "").replace(/\D/g, ""), cvv = String(b.cvv || "").replace(/\D/g, "");
  const ad = String(b.ad || "").replace(/[^\p{L} .'-]/gu, "").trim().slice(0, 50);
  const ay = +skt.slice(0, 2), yil = 2000 + +skt.slice(2, 4), simdi = new Date();
  const sktOk = skt.length === 4 && ay >= 1 && ay <= 12 && (yil > simdi.getFullYear() || (yil === simdi.getFullYear() && ay >= simdi.getMonth() + 1));
  if (yolcular.some((y) => y.length < 3) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(eposta) || tel.replace(/\D/g, "").length < 10
      || pan.length < 15 || pan.length > 19 || !qnb.luhn(pan) || !sktOk || !/^\d{3,4}$/.test(cvv) || ad.length < 3 || b.onay !== "1")
    return geri(res, t, "kart");

  const c = qnb.config(env);
  if (!qnb.hazir(c)) return geri(res, t, "kapali");
  const orderId = "GU" + t + Date.now().toString(36).toUpperCase();
  let ayir;
  try { ayir = await umre.baslat(env, t, { orderId, odalar: secili.map((x) => x.no),
    yolcu: { yolcular, eposta, tel, fatura: String(b.fatura || "").trim().slice(0, 200) } }, f); }
  catch (er) { console.error("oda ayırma", er.message); return geri(res, t, "banka"); }
  if (!ayir || !ayir.ok) return geri(res, t, ayir && ayir.neden === "dolu" ? "dolu" : "kapali");
  const host = deps.host || "https://www.gustovaturizm.com";
  const r = await qnb.baslat(env, { orderId, tutarTl: ayir.tutar_tl, donusUrl: host + "/api/umre-odeme-sonuc", kart: { ad, pan, skt, cvv } }, f);
  if (!r.ok) { console.error("3D başlatılamadı", t, orderId, r.mesaj); return geri(res, t, "banka"); }
  html(res, 200, r.html);
}

module.exports = handler;
module.exports.handler = handler;
module.exports.sayfa = sayfa;
