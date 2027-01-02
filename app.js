"use strict";
/* PASAR GELAP versi website (desktop) — toko yang sama dengan
   aplikasi Android, server yang sama. Aturan bisnis mengikuti
   aplikasi: beli aplikasi wajib login, aplikasi gratis download
   langsung tanpa kode/pesanan, diskon barang khusus user login,
   ongkir sekali per pesanan, download terkunci sampai pembayaran
   disetujui admin. */
const SERVER = "https://awfrtmtrppmhdsuhdfeg.supabase.co";
const PUBLIC_KEY = "sb_publishable_jk5fO4vgsBifcUCqxiwcPQ_D9z92ACU";
const APP_DOWNLOAD = SERVER + "/storage/v1/object/public/app-updates/PasarGelap-Android-1.3.28.apk";

const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c =>
  ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const rp = (n) => "Rp " + Math.round(Number(n)||0).toLocaleString("id-ID");
const num = (v) => Number(v) || 0;
const tgl = (s) => {
  if (!s) return "";
  const d = new Date(s);
  return isNaN(d) ? String(s).slice(0,16).replace("T"," ")
    : d.toLocaleString("id-ID",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"});
};
let toastTimer = null;
function toast(msg){
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(()=>t.classList.remove("show"), 3600);
}

/* ---------- state ---------- */
const store = {
  get(k, d){ try{ const v = localStorage.getItem("pg-"+k); return v==null?d:JSON.parse(v);}catch(e){return d;} },
  set(k, v){ try{ localStorage.setItem("pg-"+k, JSON.stringify(v)); }catch(e){} },
  del(k){ try{ localStorage.removeItem("pg-"+k); }catch(e){} },
};
const S = {
  products: [], categories: [], cfg: null, loaded: false, loadError: "",
  session: store.get("session", null),       // {access,refresh,user_id,email,name,phone,address}
  role: store.get("role", "customer"),
  cart: store.get("cart", []),
  orders: [], licenses: [], chatUnread: 0,
  visitorKey: store.get("visitor", "") || ("web-" + Math.random().toString(36).slice(2,12)),
};
store.set("visitor", S.visitorKey);
const loggedIn = () => !!(S.session && S.session.access);
const isAdmin = () => loggedIn() && S.role === "admin";
const myId = () => S.session ? S.session.user_id : "";

/* ---------- API server toko ---------- */
async function api(method, path, body, opts={}){
  const headers = { "apikey": PUBLIC_KEY,
    "Authorization": "Bearer " + (loggedIn() && !opts.anon ? S.session.access : PUBLIC_KEY) };
  if (body !== undefined && !(body instanceof Blob)) headers["Content-Type"] = "application/json";
  Object.assign(headers, opts.headers || {});
  let res = await fetch(SERVER + path, { method, headers,
    body: body === undefined ? undefined
      : (body instanceof Blob ? body : JSON.stringify(body)) });
  if (res.status === 401 && loggedIn() && !opts.noRefresh && await refreshSession()){
    headers["Authorization"] = "Bearer " + S.session.access;
    res = await fetch(SERVER + path, { method, headers,
      body: body === undefined ? undefined
        : (body instanceof Blob ? body : JSON.stringify(body)) });
  }
  const text = await res.text();
  let data = null;
  try{ data = text ? JSON.parse(text) : null; }catch(e){ data = text; }
  if (!res.ok){
    const msg = (data && (data.message || data.error_description || data.error || data.msg))
      || ("Server HTTP " + res.status);
    throw new Error(String(msg).replace(/^Error:\s*/,""));
  }
  if (data && !Array.isArray(data) && typeof data === "object" && data.error
      && path.includes("/functions/")){
    throw new Error(String(data.error).replace(/^Error:\s*/,""));
  }
  return data;
}
async function refreshSession(){
  if (!S.session || !S.session.refresh) return false;
  try{
    const v = await api("POST", "/auth/v1/token?grant_type=refresh_token",
      { refresh_token: S.session.refresh }, { anon:true, noRefresh:true });
    if (!v || !v.access_token) return false;
    S.session.access = v.access_token;
    if (v.refresh_token) S.session.refresh = v.refresh_token;
    store.set("session", S.session);
    return true;
  }catch(e){ return false; }
}
const rpc = (name, args={}) => api("POST", "/rest/v1/rpc/" + name, args);

/* ---------- aturan harga (sama aplikasi) ---------- */
const isApp = (p) => String(p.product_type||"barang").toLowerCase() === "aplikasi";
const isFreeApp = (p) => isApp(p) && !!p.is_free;
function discountPct(p){
  if (isFreeApp(p)) return 0;
  if (num(p.discount_percent) > 0) return Math.min(95, num(p.discount_percent));
  if (num(p.compare_price) > num(p.price) && num(p.compare_price) > 0)
    return Math.floor((num(p.compare_price)-num(p.price))*100/num(p.compare_price));
  return 0;
}
function compareDisplay(p){
  if (isFreeApp(p)) return num(p.compare_price) > 0 ? num(p.compare_price) : num(p.price);
  const d = num(p.discount_percent);
  if (d > 0 && d < 100 && num(p.price) > 0)
    return Math.round(num(p.price)*100/(100-d));
  return num(p.compare_price) > num(p.price) ? num(p.compare_price) : 0;
}
function normalPrice(p){
  if (isFreeApp(p)) return compareDisplay(p);
  if (num(p.compare_price) > num(p.price)) return num(p.compare_price);
  if (discountPct(p) > 0) return Math.max(compareDisplay(p), num(p.price));
  return num(p.price);
}
function effectivePrice(p){
  if (isFreeApp(p)) return 0;
  if (loggedIn() || isApp(p)) return num(p.price);
  return normalPrice(p);
}
function showCompare(p){
  return (loggedIn() || isApp(p)) && compareDisplay(p) > effectivePrice(p);
}
function detailBadges(p){
  const out = [];
  if (p.is_original) out.push((p.original_label||"").trim() || "Original 100%");
  if (isApp(p)) out.push("Aplikasi Digital");
  if (loggedIn() && p.free_shipping && !isApp(p)) out.push("Gratis Ongkir");
  else if (!loggedIn() && (discountPct(p) > 0 || p.free_shipping) && !isApp(p))
    out.push("Login untuk promo");
  if (num(p.warranty_days) > 0) out.push("Garansi " + p.warranty_days + " Hari");
  if (isFreeApp(p)) out.push("Tanpa kode lisensi");
  return out;
}
const prodById = (id) => S.products.find(p => p.id === id);
const hueColor = (p) => {
  const hues = ["#17301f","#1d3a5f","#3d2b12","#123a3a","#33183d","#40220f"];
  let h = 0; for (const c of String(p.id||p.name||"")) h = (h*31 + c.charCodeAt(0)) >>> 0;
  return hues[h % hues.length];
};
function thumb(p, cls=""){
  const badges =
    (isFreeApp(p) ? `<span class="pill free">GRATIS</span>`
      : discountPct(p) > 0 && (loggedIn() || isApp(p))
        ? `<span class="pill disc">-${discountPct(p)}%</span>` : "") +
    (isApp(p) && p.app_version ? `<span class="pill ver">APLIKASI v${esc(p.app_version)}</span>` : "") +
    (!p.is_active ? `<span class="pill out">Tidak Tersedia</span>` : "");
  const inner = p.image_url
    ? `<img src="${esc(p.image_url)}" alt="${esc(p.name)}" loading="lazy">`
    : `<div class="ph" style="background:${hueColor(p)}"><b>${esc((p.name||"?").trim()[0]||"?")}</b><span>${isApp(p)?"Aplikasi":esc(p.category_name||"Produk")}</span></div>`;
  return `<div class="thumb ${cls}">${badges}${inner}</div>`;
}
function priceHtml(p){
  if (isFreeApp(p)){
    const c = compareDisplay(p);
    return (c > 0 ? `<div class="strike">${rp(c)}</div>` : "")
      + `<div class="price free">GRATIS</div>`;
  }
  return (showCompare(p) ? `<div class="strike">${rp(compareDisplay(p))}</div>` : "")
    + `<div class="price">${rp(effectivePrice(p))}</div>`;
}
function ratingMeta(p){
  const r = num(p.rating), c = num(p.review_count), s = num(p.sold);
  return (c > 0 ? `★ ${r.toFixed(1)} (${c} ulasan)` : "Belum ada ulasan")
    + ` · Terjual ${s}`;
}
function cardHtml(p){
  let btn;
  if (!p.is_active) btn = `<button class="btn block" disabled>Tidak Tersedia</button>`;
  else if (isFreeApp(p) && mobileAndroidDownload(p))
    btn = `<a class="btn block" href="${APP_DOWNLOAD}">Download</a>`;
  else if (isFreeApp(p)) btn = `<button class="btn block" data-act="free-dl" data-id="${esc(p.id)}">Download</button>`;
  else if (isApp(p)) btn = `<button class="btn block" data-act="buy" data-id="${esc(p.id)}">Beli</button>`;
  else btn = `<button class="btn block" data-act="add-cart" data-id="${esc(p.id)}">+ Keranjang</button>`;
  return `<article class="card rv">
    <a href="#/produk/${encodeURIComponent(p.id)}">${thumb(p)}</a>
    <div class="body">
      <a href="#/produk/${encodeURIComponent(p.id)}"><h3>${esc(p.name)}</h3></a>
      <div class="meta">${ratingMeta(p)}</div>
      ${priceHtml(p)}
      <div class="spacer"></div>${btn}
    </div></article>`;
}

/* ---------- muat data toko ---------- */
async function loadStore(){
  const select = "id,name,category_name,price,compare_price,stock,description,image_url,variants,is_active,discount_percent,is_original,original_label,free_shipping,warranty_days,shipping_method_ids,payment_method_codes,product_type,app_version,license_app_key,is_free,package_name,categories(name)";
  const [products, reviews, sales, pm, sm, ba, ps] = await Promise.all([
    api("GET", `/rest/v1/products?select=${select}&order=created_at.asc`),
    api("GET", "/rest/v1/reviews?select=product_id,rating&limit=10000").catch(()=>[]),
    rpc("product_sales", {}).catch(()=>[]),
    api("GET", "/rest/v1/payment_methods?select=*&order=sort_order.asc").catch(()=>[]),
    api("GET", "/rest/v1/shipping_methods?select=*&order=sort_order.asc").catch(()=>[]),
    api("GET", "/rest/v1/bank_accounts?select=*&order=sort_order.asc").catch(()=>[]),
    api("GET", "/rest/v1/payment_settings?select=key,value").catch(()=>[]),
  ]);
  const agg = {};
  for (const r of reviews || []){
    const a = agg[r.product_id] = agg[r.product_id] || {sum:0,n:0};
    a.sum += num(r.rating); a.n++;
  }
  const soldMap = {};
  for (const r of sales || []) soldMap[r.product_id] = num(r.sold);
  S.products = (products || []).map(p => ({
    ...p,
    rating: agg[p.id] ? agg[p.id].sum/agg[p.id].n : 0,
    review_count: agg[p.id] ? agg[p.id].n : 0,
    sold: soldMap[p.id] || 0,
    variants: Array.isArray(p.variants) ? p.variants : [],
  }));
  const set = {};
  for (const r of ps || []) set[r.key] = r.value;
  S.cfg = {
    payment_methods: (pm && pm.length ? pm : [
      {code:"COD",name:"COD",description:"Produk dibayar saat barang sampai; ongkir dibayar dulu via QRIS/transfer",is_active:true,sort_order:1},
      {code:"QRIS",name:"QRIS",description:"Scan QRIS statik toko, bayar total sekarang",is_active:true,sort_order:2},
      {code:"Transfer Bank",name:"Transfer Bank",description:"Transfer ke rekening toko, bayar total sekarang",is_active:true,sort_order:3},
    ]).sort((a,b)=>num(a.sort_order)-num(b.sort_order)),
    shipping_methods: (sm && sm.length ? sm : [
      {id:"reguler",name:"Reguler",cost:15000,eta_days:3,note:"",is_active:true,sort_order:1},
      {id:"ekspres",name:"Ekspres",cost:25000,eta_days:1,note:"",is_active:true,sort_order:2},
    ]).sort((a,b)=>num(a.sort_order)-num(b.sort_order)),
    bank_accounts: (ba || []).sort((a,b)=>num(a.sort_order)-num(b.sort_order)),
    qris_image_url: set.qris_image_url || "",
    free_shipping_min_enabled: set.free_shipping_min_enabled !== "false",
    free_shipping_min_amount: set.free_shipping_min_amount != null
      ? num(set.free_shipping_min_amount) : 500000,
    app_qris_enabled: set.app_qris_enabled !== "false",
    app_transfer_enabled: set.app_transfer_enabled !== "false",
  };
  const cats = new Map();
  for (const p of S.products){
    const c = (p.category_name || "Umum").trim() || "Umum";
    cats.set(c, (cats.get(c)||0)+1);
  }
  S.categories = [...cats.entries()].map(([name,count])=>({name,count}))
    .sort((a,b)=>a.name.localeCompare(b.name));
  S.loaded = true;
}
async function loadRole(){
  if (!loggedIn()){ S.role = "customer"; return; }
  try{
    const rows = await api("GET",
      `/rest/v1/profiles?select=role,name,phone,address,email&id=eq.${encodeURIComponent(myId())}`);
    const p = rows && rows[0];
    if (p){
      S.role = p.role || "customer";
      S.session.name = p.name || S.session.name || "";
      S.session.phone = p.phone || S.session.phone || "";
      S.session.address = p.address || S.session.address || "";
      if (p.email) S.session.email = p.email;
      store.set("session", S.session); store.set("role", S.role);
    }
  }catch(e){ /* role lama dipertahankan */ }
}

/* ---------- header / footer ---------- */
let installPrompt = null;
const installed = () => window.matchMedia("(display-mode: standalone)").matches
  || window.navigator.standalone === true;
/* Deteksi HP: user-agent mobile ATAU layar sempit. Tombol Install
   desktop wajib sembunyi di HP; tombol Download Aplikasi Android
   tetap tampil. Kelas is-mobile/is-desktop di <html> dipakai CSS. */
const isMobileDevice = () =>
  /Android|iPhone|iPod|Windows Phone|webOS|BlackBerry|IEMobile|Opera Mini/i
    .test(navigator.userAgent || "")
  || (navigator.userAgentData && navigator.userAgentData.mobile === true)
  || window.innerWidth <= 820
  || (window.matchMedia("(pointer:coarse)").matches
      && Math.min(window.innerWidth, window.innerHeight) <= 540);
const canInstallDesktop = () =>
  !!installPrompt && !installed() && !isMobileDevice();
/* Aturan download di browser HP (perintah pengguna 2027-01-01 sore):
   semua tombol download aplikasi Android langsung mengunduh APK
   PASAR GELAP itu sendiri, kecuali aplikasi desktop (file .exe)
   tetap mengunduh file desktop-nya. Aplikasi Android dikenali dari
   package_name / license_app_key yang terisi; aplikasi desktop
   (mis. TikTok Rust Lite Studio) tidak punya keduanya karena desktop
   tidak ditanam lisensi. Di desktop tombol download tetap aslinya.
   Aplikasi PASAR GELAP Android sendiri tidak diubah: di dalam
   aplikasi download tetap di dalam aplikasi tanpa browser. */
const isAndroidApp = (p) => isApp(p)
  && (!!String(p.package_name||"").trim()
      || !!String(p.license_app_key||"").trim());
const mobileAndroidDownload = (p) => isMobileDevice() && isAndroidApp(p);
const isDesktopFileUrl = (url) =>
  /\.(exe|msi)$/i.test(String(url||"").split(/[?#]/)[0]);
function markDevice(){
  const m = isMobileDevice();
  document.documentElement.classList.toggle("is-mobile", m);
  document.documentElement.classList.toggle("is-desktop", !m);
  return m;
}
markDevice();
let lastMobile = isMobileDevice();
window.addEventListener("resize", ()=>{
  const m = markDevice();
  if (m !== lastMobile){
    lastMobile = m;
    // Tombol download ikut perangkat, jadi halaman dirender ulang.
    if (S.loaded) router(); else renderChrome();
  }
});
function cartCount(){ return S.cart.reduce((a,i)=>a+num(i.qty),0); }
/* Navbar bawah khusus HP/Android: Beranda, Keranjang, Pesanan,
   Pesan, Daftar/Akun. Link dan badge memakai data yang sama persis
   dengan tombol header desktop (routing hash yang sudah ada).
   Tampil/sembunyi diatur CSS: hanya kelas is-mobile atau lebar
   layar ≤820px, desktop tidak pernah melihatnya. */
const BNAV_ICONS = {
  beranda: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/></svg>`,
  keranjang: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h2l2.4 11.2a1.8 1.8 0 0 0 1.8 1.4h7.9a1.8 1.8 0 0 0 1.8-1.4L20.5 8H6"/><circle cx="10" cy="20.5" r="1.3"/><circle cx="17.5" cy="20.5" r="1.3"/></svg>`,
  pesanan: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-2.3-1.6L14.4 21l-2.4-1.6L9.6 21l-2.3-1.6L5 21V4a1 1 0 0 1 1-1z"/><path d="M9 8h6M9 12h6"/></svg>`,
  pesan: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5z"/></svg>`,
  akun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5"/></svg>`,
};
function renderBottomNav(route){
  const el = $("#bottomnav");
  if (!el) return;
  const seg = (route || "#/").slice(1).split("?")[0].split("/").filter(Boolean)[0] || "";
  const active =
    seg === "keranjang" || seg === "checkout" ? "keranjang"
    : seg === "pesanan" ? "pesanan"
    : seg === "chat" ? "pesan"
    : seg === "akun" || seg === "masuk" || seg === "daftar" || seg === "lupa" ? "akun"
    : seg === "" || seg === "kategori" || seg === "cari" || seg === "produk" ? "beranda"
    : "";
  const item = (key, href, label, badge) =>
    `<a href="${href}" class="bnav-item${active===key?" on":""}"${active===key?' aria-current="page"':""}>
       <span class="bnav-ico">${BNAV_ICONS[key]}${badge?`<span class="badge-n">${badge}</span>`:""}</span>
       <span class="bnav-label">${label}</span></a>`;
  el.innerHTML =
    item("beranda", "#/", "Beranda", 0)
    + item("keranjang", "#/keranjang", "Keranjang", cartCount())
    + item("pesanan", "#/pesanan", "Pesanan", 0)
    + item("pesan", "#/chat", "Pesan", S.chatUnread)
    + (loggedIn()
        ? item("akun", "#/akun", "Akun", 0)
        : item("akun", "#/daftar", "Daftar", 0));
}
function renderChrome(){
  const route = location.hash || "#/";
  const on = (prefix) => route.startsWith(prefix) ? " on" : "";
  $("#topbar").innerHTML = `
  <div class="wrap topbar">
    <a class="brand" href="#/">
      <img src="logo-pg.webp" alt="Logo PASAR GELAP">
      <span><b>PASAR<span>GELAP</span></b><small>Toko Duha DWDA</small></span>
    </a>
    ${isMobileDevice()
      ? `<a class="btn-install-header" id="btn-install-app" href="${APP_DOWNLOAD}">⬇ Install Aplikasi</a>`
      : installed() ? ""
      : `<button class="btn-install-header" id="btn-install" type="button">⬇ Install ke Desktop</button>`}
    <form class="searchbox" id="search-form">
      <input id="search-input" type="search" placeholder="Cari produk, merek, dan lainnya…"
        value="${esc(new URLSearchParams(route.split("?")[1]||"").get("q")||"")}">
      <button type="submit">Cari</button>
    </form>
    <nav class="topnav">
      <a href="#/keranjang" class="${on("#/keranjang")}">Keranjang
        ${cartCount()?`<span class="badge-n">${cartCount()}</span>`:""}</a>
      <a href="#/pesanan" class="${on("#/pesanan")}">Pesanan</a>
      <a href="#/chat" class="${on("#/chat")}">Pesan
        ${S.chatUnread?`<span class="badge-n">${S.chatUnread}</span>`:""}</a>
      ${loggedIn()
        ? `<a href="#/akun" class="${on("#/akun")}">${esc((S.session.name||"Akun").split(" ")[0])}</a>`
        : `<a href="#/masuk" class="${on("#/masuk")}">Masuk</a>
           <a href="#/daftar" class="${on("#/daftar")}">Daftar</a>`}
    </nav>
  </div>
  <div class="subnav"><div class="wrap">
    <a href="#/" class="${route==="#/"||route===""?"on":""}">Beranda</a>
    <a href="#/kategori" class="${on("#/kategori")}">Kategori</a>
    <a href="#/kategori?cat=Aplikasi" class="${on("#/kategori?cat=Aplikasi")}">Aplikasi</a>
    <a href="#/mitra" class="${on("#/mitra")}">Mitra Penjual</a>
    <a href="#/referral" class="${on("#/referral")}">Referral & Komisi</a>
    ${isAdmin()?`<a href="#/admin" class="${on("#/admin")}">Panel Admin</a>`:""}
    <a href="${APP_DOWNLOAD}">Download Aplikasi Android</a>
  </div></div>`;
  $("#search-form").addEventListener("submit", (e)=>{
    e.preventDefault();
    const q = $("#search-input").value.trim();
    location.hash = "#/cari?q=" + encodeURIComponent(q);
  });
  const bi = $("#btn-install");
  if (bi) bi.addEventListener("click", async ()=>{
    if (!installPrompt){
      toast("Klik menu browser (⋮) lalu pilih Install aplikasi / Tambahkan ke desktop");
      return;
    }
    installPrompt.prompt();
    const choice = await installPrompt.userChoice.catch(()=>null);
    if (choice && choice.outcome === "accepted"){
      installPrompt = null; toast("PASAR GELAP terinstall, cek desktop kamu ya");
      renderChrome();
    }
  });
  $("#footer").innerHTML = `
  <div class="wrap">
    <div>
      <div class="brandline"><img src="logo-pg.webp" alt="">
        <b style="color:#fff;letter-spacing:.12em">PASAR GELAP</b></div>
      <p>Toko aplikasi & barang digital oleh Duha DWDA. Bayar, admin setujui,
      tombol download dan kode lisensi langsung terbuka di pesananmu.</p>
    </div>
    <div><h4>Belanja</h4>
      <a href="#/">Beranda</a><a href="#/kategori">Kategori</a>
      <a href="#/keranjang">Keranjang</a><a href="#/pesanan">Pesanan Saya</a></div>
    <div><h4>Akun</h4>
      <a href="#/masuk">Masuk</a><a href="#/daftar">Daftar</a>
      <a href="#/mitra">Mitra Penjual Aplikasi</a>
      <a href="#/referral">Referral & Komisi</a></div>
    <div><h4>Aplikasi</h4>
      <a href="${APP_DOWNLOAD}">Download Aplikasi Android</a>
      <a href="#/chat">Chat Penjual</a>
      ${canInstallDesktop()
        ? `<a href="#" id="foot-install">Install Website Ini</a>` : ""}</div>
  </div>
  <div class="bottom">© Duha DWDA — PASAR GELAP. Aplikasi gratis download langsung tanpa kode lisensi.</div>`;
  const fi = $("#foot-install");
  if (fi) fi.addEventListener("click", (e)=>{ e.preventDefault(); $("#btn-install")?.click(); });
  renderBottomNav(route);
}
function reveal(){
  const io = new IntersectionObserver((es)=>{
    for (const e of es) e.target.classList.toggle("in", e.isIntersecting);
  }, {threshold:.08});
  $$(".rv").forEach(el=>io.observe(el));
}
function setMain(html){ $("#app").innerHTML = html; renderChrome(); reveal(); window.scrollTo({top:0}); }

/* ---------- beranda / kategori / cari ---------- */
function sidebarHtml(activeCat){
  return `<aside class="sidebar rv"><h3>Kategori</h3>
    <a href="#/kategori" class="${!activeCat?"on":""}">Semua Produk
      <span class="count">${S.products.length}</span></a>
    ${S.categories.map(c=>`<a href="#/kategori?cat=${encodeURIComponent(c.name)}"
      class="${activeCat===c.name?"on":""}">${esc(c.name)}
      <span class="count">${c.count}</span></a>`).join("")}
    <div class="side-note"><b>Fitur mitra sudah terbuka.</b><br>
      Jual aplikasimu sendiri di PASAR GELAP, admin setujui, bagi hasil tiap penjualan.
      <br><a href="#/mitra" style="color:#9a6b00;font-weight:800">Daftar jadi mitra →</a></div>
    <div class="side-note">Punya HP Android? Pasang aplikasinya, akun dan
      pesananmu sama persis.<br>
      <a href="${APP_DOWNLOAD}" style="color:#9a6b00;font-weight:800">Download Aplikasi →</a></div>
  </aside>`;
}
function featured(list){
  return [...list].filter(p=>p.is_active)
    .sort((a,b)=> (num(b.sold)-num(a.sold)) || (num(b.rating)-num(a.rating))).slice(0,10);
}
function viewHome(){
  const promo = S.products.filter(p=>p.is_active && (isFreeApp(p) || discountPct(p)>0));
  const semua = S.products;
  setMain(`
  <div class="hero rv">
    <div>
      <h1>Semua aplikasi <span>PASAR GELAP</span>, sekarang di website</h1>
      <p>Satu toko untuk beli aplikasi Android & desktop buatan Duha DWDA.
      Aplikasi gratis download langsung, aplikasi berbayar dapat kode lisensi
      otomatis sesudah pembayaran disetujui admin.</p>
      <div class="cta">
        <a class="btn" href="#/kategori?cat=Aplikasi">Lihat Aplikasi</a>
        <a class="btn ghost" href="#/mitra">Jadi Mitra Penjual</a>
        ${canInstallDesktop()
          ? `<button class="btn green" id="hero-install">⬇ Install ke Desktop</button>` : ""}
      </div>
    </div>
    <img src="logo-pasar-gelap.webp" alt="Logo PASAR GELAP">
  </div>
  <div class="layout">
    ${sidebarHtml("")}
    <div>
      ${promo.length?`<section class="block">
        <div class="sec-head"><h2>Promo & Aplikasi Gratis</h2>
          <a href="#/kategori">Geser • Lihat lainnya &gt;</a></div>
        <div class="rail">${promo.map(cardHtml).join("")}</div>
      </section>`:""}
      <section class="block">
        <div class="sec-head"><h2>GRATIS DISKON</h2>
          <a href="#/kategori">Lihat Semua &gt;</a></div>
        ${semua.length
          ? `<div class="grid">${semua.map(cardHtml).join("")}</div>`
          : `<div class="empty">Belum ada produk di toko.</div>`}
      </section>
    </div>
  </div>`);
  const hi = $("#hero-install");
  if (hi) hi.addEventListener("click", ()=>$("#btn-install")?.click());
}
function viewKategori(params){
  const cat = params.get("cat") || "";
  const q = (params.get("q") || "").toLowerCase();
  let list = S.products;
  let title = "Semua Produk";
  if (cat){ list = list.filter(p=>(p.category_name||"Umum")===cat); title = cat; }
  if (q){
    list = list.filter(p=>(p.name+" "+(p.category_name||"")+" "+(p.description||""))
      .toLowerCase().includes(q));
    title = `Hasil cari “${params.get("q")}”`;
  }
  const unggulan = !cat && !q ? featured(S.products) : [];
  setMain(`<div class="layout">${sidebarHtml(cat)}
    <div>
      ${unggulan.length?`<section class="block">
        <div class="sec-head"><h2>Produk Unggulan</h2></div>
        <div class="rail">${unggulan.map(cardHtml).join("")}</div></section>`:""}
      <section class="block">
        <div class="sec-head"><h2>${esc(title)}</h2>
          <span class="muted">${list.length} produk</span></div>
        ${list.length?`<div class="grid">${list.map(cardHtml).join("")}</div>`
          :`<div class="empty">Tidak ada produk yang cocok.</div>`}
      </section>
    </div></div>`);
}

/* ---------- keranjang ---------- */
function saveCart(){ store.set("cart", S.cart); renderChrome(); }
function refreshCartPrices(){
  for (const i of S.cart){
    const p = prodById(i.product_id);
    if (!p) continue;
    i.name = p.name; i.price = effectivePrice(p);
    i.product_type = isApp(p) ? "aplikasi" : "barang";
    i.app_version = p.app_version || "";
    i.free_shipping = !!(loggedIn() && p.free_shipping);
    i.discount_percent = discountPct(p);
    i.shipping_method_ids = p.shipping_method_ids ?? null;
    i.payment_method_codes = p.payment_method_codes ?? null;
    if (isApp(p)) i.qty = 1;
  }
}
function addToCart(p, variant="", qty=1, silent=false){
  if (!p.is_active){ toast("Produk ini tidak tersedia"); return false; }
  if (isFreeApp(p)){ toast("Aplikasi gratis langsung download saja ya"); return false; }
  if (isApp(p) && !loggedIn()){
    toast("Daftar / login dulu ya untuk membeli aplikasi — download-nya nempel di akunmu");
    location.hash = "#/masuk"; return false;
  }
  const v = variant || (p.variants[0] || "");
  const found = S.cart.find(i=>i.product_id===p.id && i.variant===v);
  if (found){ found.qty = isApp(p) ? 1 : num(found.qty) + qty; found.selected = true; }
  else S.cart.push({ product_id:p.id, name:p.name, variant:v,
    price:effectivePrice(p), qty:isApp(p)?1:qty, selected:true,
    product_type:isApp(p)?"aplikasi":"barang", app_version:p.app_version||"",
    free_shipping:!!(loggedIn()&&p.free_shipping),
    discount_percent:discountPct(p),
    shipping_method_ids:p.shipping_method_ids ?? null,
    payment_method_codes:p.payment_method_codes ?? null });
  saveCart();
  if (!silent) toast(p.name + " masuk keranjang");
  return true;
}
async function freeDownload(p){
  if (!p.is_active){ toast("Aplikasi ini tidak tersedia"); return; }
  // Di browser HP, aplikasi Android langsung ke APK PASAR GELAP.
  if (mobileAndroidDownload(p)){ window.open(APP_DOWNLOAD, "_blank"); return; }
  toast("Menyiapkan download " + p.name + "…");
  try{
    const v = await rpc("get_free_app_download", { p_product_id: p.id });
    const url = typeof v === "string" ? v
      : (v && (v.download_url || v.url)) || "";
    if (!url) throw new Error("link download tidak diterima dari server");
    // Cadangan bila data package/lisensi kosong: di HP, file selain
    // desktop (.exe/.msi) tetap diarahkan ke APK PASAR GELAP.
    window.open(isMobileDevice() && !isDesktopFileUrl(url)
      ? APP_DOWNLOAD : url, "_blank");
  }catch(e){ toast("Error: " + e.message); }
}
async function paidDownload(productId){
  const p = prodById(productId);
  // Di browser HP, aplikasi Android langsung ke APK PASAR GELAP.
  if (p && mobileAndroidDownload(p)){ window.open(APP_DOWNLOAD, "_blank"); return; }
  try{
    const v = await rpc("get_app_download", { p_product_id: productId });
    const url = typeof v === "string" ? v
      : (v && (v.download_url || v.url)) || "";
    if (!url) throw new Error("link download tidak diterima dari server");
    window.open(isMobileDevice() && !isDesktopFileUrl(url)
      ? APP_DOWNLOAD : url, "_blank");
  }catch(e){ toast("Error: " + e.message); }
}
document.addEventListener("click", (e)=>{
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const p = prodById(b.dataset.id);
  if (!p) return;
  if (b.dataset.act === "add-cart") addToCart(p);
  else if (b.dataset.act === "buy"){
    if (addToCart(p, "", 1, true)) location.hash = "#/checkout";
  }
  else if (b.dataset.act === "free-dl") freeDownload(p);
});

/* ---------- detail produk ---------- */
async function viewDetail(id){
  const p = prodById(id);
  if (!p){ setMain(`<div class="empty">Produk tidak ditemukan.<br>
    <a class="btn" href="#/">Kembali ke Beranda</a></div>`); return; }
  let qty = 1, variant = p.variants[0] || "";
  const badges = detailBadges(p).map(b=>`<span class="tag">${esc(b)}</span>`).join("");
  const related = S.products.filter(x=>x.id!==p.id
    && (x.category_name||"") === (p.category_name||"")).slice(0,4);
  setMain(`
  <p class="small muted" style="margin-bottom:14px">
    <a href="#/">Beranda</a> › <a href="#/kategori?cat=${encodeURIComponent(p.category_name||"Umum")}">${esc(p.category_name||"Umum")}</a> › ${esc(p.name)}</p>
  <div class="detail">
    <div class="bigimg rv">${thumb(p)}</div>
    <div class="rv">
      <h1>${esc(p.name)}</h1>
      <div class="meta muted">${ratingMeta(p)}${isApp(p)&&p.app_version?` · Versi ${esc(p.app_version)}`:""}</div>
      <div class="badges">${badges}
        ${!p.is_active?`<span class="tag red">Tidak Tersedia</span>`:""}</div>
      ${priceHtml(p)}
      ${!loggedIn() && !isApp(p) && discountPct(p)>0
        ? `<p class="small muted">Harga promo khusus user login. Tamu membayar harga normal.</p>`:""}
      ${isApp(p) && !isFreeApp(p) && p.is_active         ? `<button class="btn ghost block" id="d-share-top" style="margin:16px 0 12px">Bagikan Produk + Referral Saya</button>            <div class="panel" style="background:#fffdf4;border-color:#d9b84a;margin-bottom:12px">              <p>Dapat komisi dari Bagikan: link ini memakai kode referral kamu.              Teman download + install, daftar/login, lalu klaim kode kamu di menu              Referral &amp; Komisi. Komisi Rp 50.000 per teman. Komisi baru masuk              sesudah teman itu 1x berhasil beli aplikasi (khusus aplikasi, bukan              barang/produk lain), sampai target maksimal dari admin.</p>            </div>            <div class="panel" style="background:#fdf3d0;border-color:#e8d48a;margin-bottom:12px">              <p>Aplikasi digital: tanpa jasa kirim/ongkir. Sesudah pembayaran              disetujui admin, tombol Download Aplikasi terbuka di Pesanan Saya.</p>            </div>            <div class="rowflex" style="justify-content:space-between;margin:14px 0">              <b>Jumlah</b><b style="color:#8a6d00">1 aplikasi (terkunci)</b>            </div>`:""}       <h3 style="margin:16px 0 6px">Deskripsi</h3>       <p class="desc-blink" style="margin:0 0 16px;white-space:pre-line">${esc(p.description||"")}</p>
      ${p.variants.length?`<div class="field"><label>Varian</label>
        <div class="rowflex" id="variant-row">
        ${p.variants.map(v=>`<button type="button" class="btn sm ${v===variant?"":"ghost"}"
          data-variant="${esc(v)}">${esc(v)}</button>`).join("")}</div></div>`:""}
      ${!isApp(p)?`<div class="field"><label>Jumlah ${num(p.stock)>0?`<span class="muted">(stok ${p.stock})</span>`:`<span class="err">stok habis</span>`}</label>
        <span class="qty"><button id="q-minus">−</button><span id="q-val">1</span>
        <button id="q-plus">+</button></span></div>`:""}
      <div class="rowflex" style="margin:20px 0">
        ${!p.is_active
          ? `<button class="btn" disabled>Tidak Tersedia</button>`
          : isFreeApp(p) && mobileAndroidDownload(p)
            ? `<a class="btn" href="${APP_DOWNLOAD}">Download Aplikasi</a>`
          : isFreeApp(p)
            ? `<button class="btn" id="d-free">Download Aplikasi</button>`
            : `<button class="btn" id="d-buy">${isApp(p)?"Beli Sekarang":"Beli Sekarang"}</button>
               <button class="btn ghost" id="d-cart">+ Keranjang</button>`}
        <button class="btn ghost" id="d-chat">Chat Penjual tentang Produk Ini</button>

          
      </div>
      
        
           
      ${isFreeApp(p)
        ? `<p class="small muted">Aplikasi gratis: download langsung tanpa login,
           tanpa bayar, tanpa kode lisensi.</p>`:""}
    </div>
  </div>
  <section class="block" style="margin-top:44px">
    <div class="sec-head"><h2>Ulasan Pembeli</h2></div>
    <div class="two">
      <div class="panel" id="review-list"><p class="muted">Memuat ulasan…</p></div>
      <div class="panel"><h2>Tulis Ulasan</h2><div id="review-form"></div></div>
    </div>
  </section>
  ${related.length?`<section class="block">
    <div class="sec-head"><h2>Produk Terkait</h2></div>
    <div class="grid">${related.map(cardHtml).join("")}</div></section>`:""}`);
  $$("#variant-row [data-variant]").forEach(b=>b.addEventListener("click",()=>{
    variant = b.dataset.variant;
    $$("#variant-row [data-variant]").forEach(x=>
      x.className = "btn sm" + (x.dataset.variant===variant?"":" ghost"));
  }));
  const qv = $("#q-val");
  if (qv){
    $("#q-minus").onclick = ()=>{ qty = Math.max(1, qty-1); qv.textContent = qty; };
    $("#q-plus").onclick = ()=>{ qty = Math.min(Math.max(1,num(p.stock)||999), qty+1); qv.textContent = qty; };
  }
  const dc = $("#d-cart"); if (dc) dc.onclick = ()=>addToCart(p, variant, qty);
  const db = $("#d-buy"); if (db) db.onclick = ()=>{
    if (addToCart(p, variant, qty, true)) location.hash = "#/checkout";
  };
  const df = $("#d-free"); if (df) df.onclick = ()=>freeDownload(p);
  $("#d-chat").onclick = ()=>openChatForProduct(p);
  const ds = $("#d-share-top"); if (ds) ds.onclick = ()=>shareReferral(p);
  loadReviews(p);
}
async function loadReviews(p){
  const list = $("#review-list"), form = $("#review-form");
  if (!list) return;
  let reviews = [];
  try{
    reviews = await api("GET",
      `/rest/v1/reviews?select=id,product_id,user_id,author_name,rating,comment,created_at,updated_at&product_id=eq.${encodeURIComponent(p.id)}&order=created_at.desc&limit=100`);
  }catch(e){ list.innerHTML = `<p class="err">Error: ${esc(e.message)}</p>`; }
  const mine = loggedIn() ? reviews.find(r=>r.user_id===myId()) : null;
  list.innerHTML = reviews.length ? reviews.map(r=>`
    <div class="review">
      <div class="rowflex"><b>${esc(r.author_name||"Pembeli")}</b>
        <span class="stars">${"★".repeat(Math.min(5,Math.max(1,num(r.rating))))}${"☆".repeat(5-Math.min(5,Math.max(1,num(r.rating))))}</span>
        <span class="muted small">${tgl(r.created_at)}${r.updated_at&&r.updated_at>r.created_at?" · diedit":""}</span>
        ${mine && r.id===mine.id
          ? `<button class="btn sm danger right" id="rev-del">Hapus Ulasanku</button>`:""}
      </div>
      <p style="white-space:pre-line">${esc(r.comment||"")}</p>
    </div>`).join("")
    : `<p class="muted">Belum ada ulasan untuk produk ini.</p>`;
  if (!loggedIn()){
    form.innerHTML = `<p class="muted">Login dulu untuk menulis ulasan.</p>
      <a class="btn" href="#/masuk">Masuk</a>`;
    return;
  }
  let rating = mine ? num(mine.rating) : 5;
  form.innerHTML = `
    <div class="field"><label>Rating</label>
      <span class="star-pick" id="star-pick">
      ${[1,2,3,4,5].map(i=>`<button type="button" data-star="${i}"
        class="${i<=rating?"on":""}">★</button>`).join("")}</span></div>
    <div class="field"><label>Komentar</label>
      <textarea id="rev-comment" rows="4" placeholder="Ceritakan pengalamanmu…">${esc(mine?mine.comment:"")}</textarea></div>
    <button class="btn" id="rev-send">${mine?"Simpan Perubahan Ulasan":"Kirim Ulasan"}</button>
    <p class="small muted" style="margin-top:10px">Satu akun satu ulasan per produk, bisa diedit.</p>`;
  $$("#star-pick [data-star]").forEach(b=>b.onclick=()=>{
    rating = num(b.dataset.star);
    $$("#star-pick [data-star]").forEach(x=>
      x.classList.toggle("on", num(x.dataset.star)<=rating));
  });
  $("#rev-send").onclick = async ()=>{
    try{
      await api("POST", "/rest/v1/reviews?on_conflict=product_id,user_id",
        [{ product_id:p.id, user_id:myId(),
           author_name:S.session.name||"Pembeli",
           rating, comment:$("#rev-comment").value.trim() }],
        { headers:{ "Prefer":"resolution=merge-duplicates,return=minimal" } });
      toast("Ulasan tersimpan");
      await loadStore(); loadReviews(p);
    }catch(e){ toast("Error: " + e.message); }
  };
  const del = $("#rev-del");
  if (del) del.onclick = async ()=>{
    try{
      await api("DELETE", `/rest/v1/reviews?id=eq.${encodeURIComponent(mine.id)}`);
      toast("Ulasan dihapus"); await loadStore(); loadReviews(p);
    }catch(e){ toast("Error: " + e.message); }
  };
}
async function shareReferral(p){
  if (!loggedIn()){
    toast("Login / daftar dulu, link bagikan memakai kode referral kamu");
    location.hash = "#/masuk"; return;
  }
  try{
    const info = await rpc("get_my_referral", {});
    const code = (info && (info.code || info.referral_code)) || "";
    if (!code) throw new Error("kode referral belum diterima");
    const link = location.origin + location.pathname + "#/produk/"
      + encodeURIComponent(p.id) + "?ref=" + encodeURIComponent(code);
    const text = `${p.name}\n${rp(effectivePrice(p))} di PASAR GELAP\n${link}\nSesudah daftar/login, buka menu Referral & Komisi lalu masukkan kode ${code} supaya undangan ini tercatat.`;
    if (navigator.share) await navigator.share({title:p.name, text, url:link});
    else { await navigator.clipboard.writeText(text); toast("Link bagikan disalin"); }
  }catch(e){ if (e.name !== "AbortError") toast("Error: " + e.message); }
}

/* ---------- halaman keranjang ---------- */
function selectedItems(){ return S.cart.filter(i=>i.selected); }
function cartSubtotal(){ return selectedItems().reduce((a,i)=>a+num(i.price)*num(i.qty),0); }
function viewCart(){
  refreshCartPrices();
  if (!S.cart.length){
    setMain(`<div class="empty"><h2>Keranjang masih kosong</h2>
      <p style="margin:12px 0 20px">Yuk lihat aplikasi dan produk di toko.</p>
      <a class="btn" href="#/">Mulai Belanja</a></div>`);
    return;
  }
  const sub = cartSubtotal();
  setMain(`
  <div class="sec-head"><h2>Keranjang</h2>
    <span class="muted">${S.cart.length} produk · centang yang mau dibeli</span></div>
  <div class="layout" style="grid-template-columns:1fr 360px">
    <div>
      ${S.cart.map((i,idx)=>{
        const p = prodById(i.product_id) || {id:i.product_id,name:i.name,image_url:"",product_type:i.product_type};
        return `<div class="cart-item rv">
          <input type="checkbox" data-sel="${idx}" ${i.selected?"checked":""}
            style="width:21px;height:21px;accent-color:var(--green2)">
          <a href="#/produk/${encodeURIComponent(i.product_id)}">${thumb(p)}</a>
          <div>
            <a href="#/produk/${encodeURIComponent(i.product_id)}"><b>${esc(i.name)}</b></a>
            ${i.variant?`<div class="muted small">Varian: ${esc(i.variant)}</div>`:""}
            ${i.product_type==="aplikasi"?`<div class="muted small">Aplikasi digital${i.app_version?" v"+esc(i.app_version):""} · tanpa ongkir</div>`:""}
            <div class="price" style="font-size:1.05rem">${rp(i.price)}</div>
          </div>
          <div style="text-align:right">
            ${i.product_type==="aplikasi"
              ? `<div class="muted small">Jumlah terkunci 1</div>`
              : `<span class="qty"><button data-dec="${idx}">−</button>
                 <span>${i.qty}</span><button data-inc="${idx}">+</button></span>`}
            <div><button class="btn sm danger" data-del="${idx}" style="margin-top:8px">Hapus</button></div>
          </div>
        </div>`;
      }).join("")}
      <div class="rowflex">
        <button class="btn ghost sm" id="cart-all">Centang Semua</button>
        <button class="btn danger sm" id="cart-del-sel">Hapus Terpilih</button>
      </div>
    </div>
    <aside class="panel" style="position:sticky;top:128px">
      <h2>Ringkasan</h2>
      <div class="total-line"><span>Subtotal terpilih</span><b>${rp(sub)}</b></div>
      <p class="small muted">Ongkir dihitung di checkout, 1 kali saja per pesanan.
      Aplikasi digital tanpa ongkir.</p>
      <button class="btn block" id="cart-checkout" ${selectedItems().length?"":"disabled"}>
        Checkout (${selectedItems().length} produk)</button>
      <a class="btn ghost block" href="#/" style="margin-top:10px">Lanjut Belanja</a>
    </aside>
  </div>`);
  $$("[data-sel]").forEach(c=>c.onchange=()=>{
    S.cart[num(c.dataset.sel)].selected = c.checked; saveCart(); viewCart();
  });
  $$("[data-inc]").forEach(b=>b.onclick=()=>{
    const i = S.cart[num(b.dataset.inc)]; i.qty = num(i.qty)+1; saveCart(); viewCart();
  });
  $$("[data-dec]").forEach(b=>b.onclick=()=>{
    const i = S.cart[num(b.dataset.dec)]; i.qty = Math.max(1, num(i.qty)-1); saveCart(); viewCart();
  });
  $$("[data-del]").forEach(b=>b.onclick=()=>{
    S.cart.splice(num(b.dataset.del),1); saveCart(); viewCart();
  });
  $("#cart-all").onclick = ()=>{ S.cart.forEach(i=>i.selected=true); saveCart(); viewCart(); };
  $("#cart-del-sel").onclick = ()=>{
    S.cart = S.cart.filter(i=>!i.selected); saveCart(); viewCart();
    toast("Produk terpilih dihapus dari keranjang");
  };
  const co = $("#cart-checkout");
  if (co) co.onclick = ()=>{ location.hash = "#/checkout"; };
}

/* ---------- checkout (aturan sama aplikasi) ---------- */
function methodAvailableForCart(codesList, code){
  // null = semua tersedia; daftar = hanya kode di daftar.
  const sel = selectedItems();
  const bad = sel.filter(i=>{
    const list = i[codesList];
    return Array.isArray(list) && !list.includes(code);
  });
  if (!bad.length) return {ok:true, reason:""};
  return { ok:false, reason: sel.length===1
    ? "Tidak tersedia untuk produk ini"
    : "Tidak tersedia: " + [...new Set(bad.map(i=>i.name))].join(", ") };
}
function shippingCost(ship){
  const barang = selectedItems().filter(i=>i.product_type!=="aplikasi");
  const sub = barang.reduce((a,i)=>a+num(i.price)*num(i.qty),0);
  if (sub <= 0) return 0;
  if (loggedIn() && barang.length && barang.every(i=>i.free_shipping)) return 0;
  if (loggedIn() && S.cfg.free_shipping_min_enabled
      && sub >= Math.max(0, S.cfg.free_shipping_min_amount)) return 0;
  return ship ? Math.max(0, num(ship.cost)) : 15000;
}
function viewCheckout(){
  refreshCartPrices();
  const sel = selectedItems();
  if (!sel.length){ location.hash = "#/keranjang"; return; }
  const hasApp = sel.some(i=>i.product_type==="aplikasi");
  const hasBarang = sel.some(i=>i.product_type!=="aplikasi");
  if (hasApp && !loggedIn()){
    toast("Daftar / login dulu ya untuk membeli aplikasi — download-nya nempel di akunmu");
    location.hash = "#/masuk"; return;
  }
  const subtotal = cartSubtotal();
  // pilihan awal: jasa kirim & pembayaran tersedia pertama
  const shipOpts = S.cfg.shipping_methods.map(m=>{
    const a = !m.is_active ? {ok:false,reason:"Tidak tersedia untuk produk ini"}
      : methodAvailableForCart("shipping_method_ids", m.id);
    return {...m, ...a};
  });
  const payOpts = S.cfg.payment_methods.map(m=>{
    let a;
    if (hasApp && m.code === "COD")
      a = {ok:false, reason:"Aplikasi digital tidak bisa COD"};
    else if (hasApp && m.code === "QRIS" && !S.cfg.app_qris_enabled)
      a = {ok:false, reason:"QRIS untuk aplikasi sedang dimatikan admin"};
    else if (hasApp && m.code === "Transfer Bank" && !S.cfg.app_transfer_enabled)
      a = {ok:false, reason:"Transfer untuk aplikasi sedang dimatikan admin"};
    else if (!m.is_active) a = {ok:false, reason:"Tidak tersedia"};
    else a = methodAvailableForCart("payment_method_codes", m.code);
    return {...m, ...a};
  });
  let shipId = (shipOpts.find(m=>m.ok) || {}).id || "";
  let payCode = (payOpts.find(m=>m.ok) || {}).code || "";
  const prof = S.session || {};
  setMain(`
  <div class="sec-head"><h2>Checkout</h2></div>
  <div class="layout" style="grid-template-columns:1fr 400px">
    <div>
      <div class="panel" style="margin-bottom:20px"><h2>Penerima</h2>
        <div class="two">
          <div class="field"><label>Nama penerima</label>
            <input id="co-name" value="${esc(prof.name||"")}" placeholder="Nama lengkap"></div>
          <div class="field"><label>Nomor HP</label>
            <input id="co-phone" value="${esc(prof.phone||"")}" placeholder="08xxxxxxxxxx" inputmode="tel"></div>
        </div>
        ${hasBarang?`<div class="field"><label>Alamat pengiriman</label>
          <textarea id="co-address" rows="3" placeholder="Alamat lengkap">${esc(prof.address||"")}</textarea></div>`
        :`<p class="small muted">Pesanan aplikasi digital saja, tanpa alamat dan tanpa jasa kirim.</p>`}
      </div>
      ${hasBarang?`<div class="panel" style="margin-bottom:20px"><h2>Jasa Kirim</h2>
        <p class="small muted" style="margin-bottom:12px">Semua produk terceklis (beda varian/produk) ongkirnya dihitung 1 kali saja per pesanan.</p>
        ${shipOpts.map(m=>`<label class="check" style="padding:10px 0;border-top:1px solid var(--line);${m.ok?"":"opacity:.5"}">
          <input type="radio" name="ship" value="${esc(m.id)}" ${m.id===shipId?"checked":""} ${m.ok?"":"disabled"}>
          <span><b>${esc(m.name)}</b> — ${rp(m.cost)}
            <span class="muted small">${num(m.eta_days)?`· ±${m.eta_days} hari`:""} ${esc(m.note||"")}</span>
            ${m.ok?"":`<br><span class="err small">${esc(m.reason)}</span>`}</span>
        </label>`).join("")}
        <p class="small muted" id="ship-note"></p>
      </div>`:""}
      <div class="panel"><h2>Pembayaran</h2>
        ${payOpts.map(m=>`<label class="check" style="padding:10px 0;border-top:1px solid var(--line);${m.ok?"":"opacity:.5"}">
          <input type="radio" name="pay" value="${esc(m.code)}" ${m.code===payCode?"checked":""} ${m.ok?"":"disabled"}>
          <span><b>${esc(m.name||m.code)}</b>
            <span class="muted small">${esc(m.description||"")}</span>
            ${m.ok?"":`<br><span class="err small">${esc(m.reason)}</span>`}</span>
        </label>`).join("")}
        <div id="pay-detail" style="margin-top:16px"></div>
      </div>
    </div>
    <aside class="panel" style="position:sticky;top:128px">
      <h2>Ringkasan Pesanan</h2>
      ${sel.map(i=>`<div class="total-line"><span>${esc(i.name)}${i.variant?" ("+esc(i.variant)+")":""} × ${i.qty}</span>
        <b>${rp(num(i.price)*num(i.qty))}</b></div>`).join("")}
      <div id="co-totals"></div>
      <button class="btn block" id="co-submit" style="margin-top:16px">Buat Pesanan</button>
      <p class="small muted" style="margin-top:10px">${hasApp
        ? "Download aplikasi terbuka sesudah admin menyetujui pembayaran."
        : "Upload bukti bayar di halaman Pesanan sesudah pesanan dibuat."}</p>
    </aside>
  </div>`);
  function totals(){
    const ship = shipOpts.find(m=>m.id===shipId) || null;
    const ongkir = hasBarang ? shippingCost(ship) : 0;
    const total = subtotal + ongkir;
    const payNow = payCode === "COD" ? ongkir : total;
    const payLater = payCode === "COD" ? subtotal : 0;
    $("#co-totals").innerHTML = `
      <div class="total-line"><span>Subtotal</span><b>${rp(subtotal)}</b></div>
      <div class="total-line"><span>Ongkir</span><b>${ongkir===0?"GRATIS":rp(ongkir)}</b></div>
      <div class="total-line grand"><span>Total</span><span>${rp(total)}</span></div>
      ${payNow>0?`<div class="total-line"><span>Bayar sekarang (${esc(payCode)})</span><b>${rp(payNow)}</b></div>`:""}
      ${payLater>0?`<div class="total-line"><span>Bayar saat barang sampai</span><b>${rp(payLater)}</b></div>`:""}`;
    const note = $("#ship-note");
    if (note){
      const barangSub = sel.filter(i=>i.product_type!=="aplikasi")
        .reduce((a,i)=>a+num(i.price)*num(i.qty),0);
      note.textContent = !loggedIn()
        ? "Promo gratis ongkir khusus user login."
        : (S.cfg.free_shipping_min_enabled && ongkir>0
            && barangSub < S.cfg.free_shipping_min_amount
            ? `Belanja ${rp(S.cfg.free_shipping_min_amount)} untuk gratis ongkir.`
            : ongkir===0 ? "Gratis ongkir untuk pesanan ini." : "");
    }
    const banks = S.cfg.bank_accounts.filter(b=>b.is_active && b.bank_name && b.account_number);
    $("#pay-detail").innerHTML =
      (payCode==="QRIS" && S.cfg.qris_image_url
        ? `<p class="small muted" style="margin-bottom:8px">Scan QRIS statik toko, bayar <b>${rp(payNow)}</b>:</p>
           <img class="qris-img" src="${esc(S.cfg.qris_image_url)}" alt="QRIS toko">` : "")
      + (banks.length
        ? `<p class="small muted" style="margin:12px 0 6px">Rekening / e-wallet toko:</p>`
          + banks.map(b=>`<div class="total-line"><span>${esc(b.bank_name)} · ${esc(b.account_holder||"")}</span>
              <b>${esc(b.account_number)}</b></div>`).join("") : "")
      + (payCode==="COD"
        ? `<p class="small muted">COD: ongkir dibayar dulu via QRIS/transfer, harga produk dibayar saat barang sampai.</p>` : "");
    return { ongkir, total, payNow, payLater, ship };
  }
  totals();
  $$("input[name=ship]").forEach(r=>r.onchange=()=>{ shipId = r.value; totals(); });
  $$("input[name=pay]").forEach(r=>r.onchange=()=>{ payCode = r.value; totals(); });
  $("#co-submit").onclick = async ()=>{
    const name = $("#co-name").value.trim();
    const phone = $("#co-phone").value.trim();
    const address = hasBarang ? $("#co-address").value.trim() : "";
    if (!name || !phone){ toast("Isi nama dan nomor HP dulu ya"); return; }
    if (hasBarang && !address){ toast("Isi alamat pengiriman dulu ya"); return; }
    if (!payCode){
      toast(hasApp
        ? "Error: pembayaran aplikasi tidak tersedia — QRIS/Transfer Bank untuk aplikasi sedang dimatikan admin"
        : "Error: semua metode pembayaran sedang tidak tersedia");
      return;
    }
    if (hasBarang && !shipId){ toast("Error: tidak ada jasa kirim tersedia untuk produk terpilih"); return; }
    for (const i of sel){
      if (i.product_type === "aplikasi") continue;
      const p = prodById(i.product_id);
      const totalQty = sel.filter(x=>x.product_id===i.product_id)
        .reduce((a,x)=>a+num(x.qty),0);
      if (p && totalQty > num(p.stock)){
        toast(`Error: Stok tidak cukup: ${i.name} stok tersisa ${p.stock}, diminta ${totalQty}`);
        return;
      }
    }
    if (!loggedIn()){
      toast("Login dulu untuk membuat pesanan");
      location.hash = "#/masuk"; return;
    }
    const t = totals();
    const code = "PG-" + Date.now().toString(36).toUpperCase().slice(-8);
    const btn = $("#co-submit"); btn.disabled = true; btn.textContent = "Membuat pesanan…";
    try{
      await rpc("create_order", {
        p_order: { code, user_id: myId(), subtotal, shipping: t.ongkir,
          total: t.total, payment_method: payCode, payment_status: "pending",
          status: "Menunggu Pembayaran", recipient_name: name,
          recipient_phone: phone, address,
          shipping_method: hasBarang ? (t.ship ? t.ship.name : "") : "Tanpa jasa kirim",
          pay_now: t.payNow, pay_later: t.payLater },
        p_items: sel.map(i=>({ product_id:i.product_id, name:i.name,
          variant:i.variant||"", price:num(i.price),
          qty:i.product_type==="aplikasi"?1:num(i.qty),
          product_type:i.product_type,
          app_version:i.product_type==="aplikasi"?(i.app_version||""):"" })),
      });
      S.cart = S.cart.filter(i=>!i.selected);
      saveCart();
      toast(hasApp && t.payNow>0
        ? `Pesanan ${code} dibuat — bayar ${rp(t.payNow)} via ${payCode}, download aplikasi terbuka sesudah admin setujui pembayaran`
        : `Pesanan ${code} dibuat`);
      location.hash = "#/pesanan";
    }catch(e){
      btn.disabled = false; btn.textContent = "Buat Pesanan";
      toast("Error: " + e.message);
    }
  };
}

/* ---------- pesanan ---------- */
async function fetchOrders(admin){
  const path = admin
    ? "/rest/v1/orders?select=*&order=created_at.desc&limit=500"
    : `/rest/v1/orders?select=*&user_id=eq.${encodeURIComponent(myId())}&order=created_at.desc&limit=500`;
  const orders = await api("GET", path);
  const items = await api("GET",
    "/rest/v1/order_items?select=id,order_id,product_id,name,variant,price,qty,product_type,app_version&limit=5000")
    .catch(()=>[]);
  const byOrder = {};
  for (const i of items || []) (byOrder[i.order_id] = byOrder[i.order_id] || []).push(i);
  return (orders || []).map(o=>({ ...o, items: byOrder[o.id] || [] }));
}
const downloadUnlocked = (o) => o.status !== "Dibatalkan"
  && (o.payment_status === "paid" || o.payment_proof_status === "approved");
const canBuyerCancel = (o) => o.status === "Menunggu Pembayaran"
  && o.payment_status === "pending" && !o.admin_acted
  && !["approved","rejected"].includes(o.payment_proof_status||"");
function statusTag(o){
  const cls = o.status==="Selesai" ? "green" : o.status==="Dibatalkan" ? "red"
    : o.status==="Dikirim" ? "blue" : "";
  return `<span class="tag ${cls}">${esc(o.status)}</span>`;
}
function orderHtml(o, admin=false){
  const licenses = S.licenses.filter(l=>l.order_id===o.id);
  return `<article class="order rv" id="order-${esc(o.id)}">
    <div class="order-head">
      <b>${esc(o.code||o.id)}</b> ${statusTag(o)}
      <span class="tag ${o.payment_status==="paid"?"green":"grey"}">${
        o.payment_status==="paid" ? "Lunas"
        : o.payment_status==="shipping_paid" ? "Ongkir lunas" : "Belum bayar"}</span>
      <span class="muted small">${tgl(o.created_at)}</span>
      <span class="right"><b>${rp(o.total)}</b></span>
    </div>
    ${admin?`<p class="small muted">${esc(o.recipient_name||"")} · ${esc(o.recipient_phone||"")}
      ${o.address?"· "+esc(o.address):""}</p>`:""}
    ${o.items.map(i=>`<div class="total-line">
      <span>${esc(i.name)}${i.variant?" ("+esc(i.variant)+")":""} × ${i.qty}
        ${i.product_type==="aplikasi"?`<span class="tag">Aplikasi${i.app_version?" v"+esc(i.app_version):""}</span>`:""}</span>
      <b>${rp(num(i.price)*num(i.qty))}</b></div>`).join("")}
    <div class="total-line"><span>Subtotal</span><span>${rp(o.subtotal)}</span></div>
    <div class="total-line"><span>Ongkir (${esc(o.shipping_method||"-")})</span><span>${rp(o.shipping)}</span></div>
    <div class="total-line"><span>Pembayaran</span><span>${esc(o.payment_method||"")}
      ${num(o.pay_now)>0?`· bayar sekarang ${rp(o.pay_now)}`:""}
      ${num(o.pay_later)>0?`· bayar nanti ${rp(o.pay_later)}`:""}</span></div>
    ${o.admin_note?`<p class="small"><b>Keterangan admin:</b> ${esc(o.admin_note)}
      ${o.status_changed_at?`<span class="muted">(${tgl(o.status_changed_at)})</span>`:""}</p>`:""}
    ${o.payment_proof_status?`<p class="small">Bukti pembayaran:
      <span class="tag ${o.payment_proof_status==="approved"?"green":o.payment_proof_status==="rejected"?"red":""}">${
        o.payment_proof_status==="approved"?"Disetujui"
        :o.payment_proof_status==="rejected"?"Ditolak":"Menunggu verifikasi"}</span>
      ${o.payment_proof_note?esc(o.payment_proof_note):""}</p>`:""}
    ${licenses.map(l=>`<p style="margin-top:10px">Kode lisensi ${esc(l.product_name||"")}:
      <span class="license-code">${esc(l.code_plain||"")}</span>
      ${l.status==="revoked"?`<span class="tag red">Dicabut</span>`:""}</p>`).join("")}
    <div class="rowflex" style="margin-top:16px" data-order-actions="${esc(o.id)}"></div>
  </article>`;
}
function wireOrderActions(o, admin=false){
  const box = document.querySelector(`[data-order-actions="${CSS.escape(o.id)}"]`);
  if (!box) return;
  const btns = [];
  for (const i of o.items){
    if (i.product_type !== "aplikasi") continue;
    if (downloadUnlocked(o)){
      const prod = prodById(i.product_id);
      if (prod && mobileAndroidDownload(prod))
        btns.push(`<a class="btn sm" href="${APP_DOWNLOAD}">Download ${esc(i.name)}</a>`);
      else
        btns.push(`<button class="btn sm" data-dl="${esc(i.product_id)}">Download ${esc(i.name)}</button>`);
    }
    else if (o.status !== "Dibatalkan")
      btns.push(`<button class="btn sm ghost" disabled title="Menunggu admin setujui pembayaran">🔒 Download ${esc(i.name)}</button>`);
  }
  if (!admin){
    if (o.status !== "Dibatalkan" && o.status !== "Selesai"
        && o.payment_proof_status !== "approved" && num(o.pay_now) > 0)
      btns.push(`<label class="btn sm ghost" style="cursor:pointer">Upload Bukti Bayar
        <input type="file" accept="image/*" hidden data-proof="${esc(o.id)}"></label>`);
    if (o.payment_proof_path)
      btns.push(`<button class="btn sm ghost" data-proof-view="${esc(o.payment_proof_path)}">Lihat Bukti</button>`);
    if (canBuyerCancel(o))
      btns.push(`<button class="btn sm danger" data-cancel="${esc(o.id)}">Batalkan Pesanan</button>`);
    btns.push(`<button class="btn sm ghost" data-chat-order="${esc(o.id)}">Chat Penjual</button>`);
  }
  box.innerHTML = btns.join("");
  box.querySelectorAll("[data-dl]").forEach(b=>b.onclick=()=>paidDownload(b.dataset.dl));
  const proof = box.querySelector("[data-proof]");
  if (proof) proof.onchange = ()=>uploadProof(o, proof.files[0]);
  const pv = box.querySelector("[data-proof-view]");
  if (pv) pv.onclick = ()=>viewProof(pv.dataset.proofView);
  const cancel = box.querySelector("[data-cancel]");
  if (cancel) cancel.onclick = async ()=>{
    if (!confirm("Batalkan pesanan " + (o.code||"") + "?")) return;
    try{
      const rows = await api("PATCH",
        `/rest/v1/orders?id=eq.${encodeURIComponent(o.id)}`,
        { status:"Dibatalkan", updated_at:"now" },
        { headers:{ "Prefer":"return=representation" } });
      if (!rows || !rows.length)
        throw new Error("pesanan tidak bisa dibatalkan karena sudah ditangani admin");
      toast("Pesanan dibatalkan"); router();
    }catch(e){ toast("Error: " + e.message); }
  };
  const chat = box.querySelector("[data-chat-order]");
  if (chat) chat.onclick = ()=>openChatForOrder(o);
}
async function uploadProof(order, file){
  if (!file) return;
  toast("Mengupload bukti pembayaran…");
  try{
    const path = `${myId()}/${order.id}-${Date.now()}.jpg`;
    await api("POST", "/storage/v1/object/payment-proofs/" + path, file,
      { headers:{ "x-upsert":"true", "Content-Type": file.type || "image/jpeg" } });
    await api("PATCH", `/rest/v1/orders?id=eq.${encodeURIComponent(order.id)}`,
      { payment_proof_path:path, payment_proof_status:"pending",
        payment_proof_note:"", payment_proof_at:"now", updated_at:"now" },
      { headers:{ "Prefer":"return=minimal" } });
    toast("Bukti terkirim, menunggu admin verifikasi");
    router();
  }catch(e){ toast("Error: " + e.message); }
}
async function viewProof(path){
  try{
    const v = await api("POST", "/storage/v1/object/sign/payment-proofs/" + path,
      { expiresIn: 3600 });
    const signed = v && v.signedURL;
    if (!signed) throw new Error("link bukti tidak diterima");
    window.open(signed.startsWith("http") ? signed
      : SERVER + "/storage/v1" + (signed.startsWith("/") ? signed : "/" + signed), "_blank");
  }catch(e){ toast("Error: " + e.message); }
}
async function viewOrders(){
  if (!loggedIn()){
    setMain(`<div class="empty"><h2>Login dulu untuk melihat pesanan</h2>
      <p style="margin:12px 0 20px">Pesanan dan kode lisensimu nempel di akun.</p>
      <a class="btn" href="#/masuk">Masuk</a> <a class="btn ghost" href="#/daftar">Daftar</a></div>`);
    return;
  }
  setMain(`<div class="loading">Memuat pesanan…</div>`);
  try{
    const [orders, licenses] = await Promise.all([
      fetchOrders(false),
      rpc("get_my_app_licenses", {}).catch(()=>[]),
    ]);
    S.orders = orders;
    S.licenses = Array.isArray(licenses) ? licenses : (licenses?.licenses || []);
  }catch(e){
    setMain(`<div class="empty"><p class="err">Error: ${esc(e.message)}</p></div>`);
    return;
  }
  let tab = "Semua";
  function draw(){
    const list = S.orders.filter(o=>
      tab==="Semua" ? o.status!=="Selesai"
      : tab==="Diproses" ? ["Menunggu Pembayaran","Diproses","Dikirim"].includes(o.status)
      : tab==="Selesai" ? o.status==="Selesai"
      : o.status==="Dibatalkan");
    setMain(`
    <div class="sec-head"><h2>Pesanan Saya</h2></div>
    <div class="tabs">${["Semua","Diproses","Selesai","Batal"].map(t=>
      `<button data-tab="${t}" class="${t===tab?"on":""}">${t==="Selesai"?"History (Selesai)":t}</button>`).join("")}</div>
    ${list.length ? list.map(o=>orderHtml(o)).join("")
      : `<div class="empty">Belum ada pesanan di tab ini.</div>`}`);
    $$("[data-tab]").forEach(b=>b.onclick=()=>{ tab=b.dataset.tab; draw(); });
    list.forEach(o=>wireOrderActions(o));
  }
  draw();
}

/* ---------- akun: daftar/login nomor HP (sama aplikasi) ---------- */
const normalizePhone = (raw) => {
  let d = String(raw||"").replace(/\D/g,"");
  if (d.startsWith("62")) d = "0" + d.slice(2);
  else if (d.startsWith("8")) d = "0" + d;
  return d;
};
const phoneValid = (raw) => {
  const p = normalizePhone(raw);
  return p.length>=10 && p.length<=15 && p.startsWith("08");
};
const passwordKuat = (pw) => pw.length>=8 && pw.length<=72
  && /[A-Z]/.test(pw) && /[a-z]/.test(pw) && /\d/.test(pw);
async function phoneAuth(payload){
  const v = await api("POST", "/functions/v1/phone-auth", payload, { anon:true });
  const prof = (v && v.profile) || {};
  if (!v || !v.access_token) throw new Error("sesi tidak diterima dari server");
  S.session = { access:v.access_token, refresh:v.refresh_token||"",
    user_id:v.user_id||"", email:v.email||"",
    name:prof.name||payload.name||"", phone:prof.phone||payload.phone||"",
    address:prof.address||payload.address||"" };
  store.set("session", S.session);
  await loadRole();
  refreshCartPrices(); saveCart();
}
function viewAuth(register){
  if (loggedIn()){ location.hash = "#/akun"; return; }
  setMain(`
  <div style="max-width:520px;margin:30px auto">
    <div class="panel rv">
      <div style="text-align:center;margin-bottom:18px">
        <img src="logo-pg.webp" alt="" style="width:84px;height:84px;object-fit:contain">
        <h2>${register?"Daftar Akun":"Masuk"}</h2>
        <p class="muted small">Akun yang sama dengan aplikasi Android PASAR GELAP,
        pakai nomor HP.</p>
      </div>
      ${register?`
      <div class="field"><label>Nama lengkap</label><input id="a-name" autocomplete="name"></div>
      <div class="field"><label>Alamat</label><textarea id="a-address" rows="2"></textarea></div>`:""}
      <div class="field"><label>Nomor HP</label>
        <input id="a-phone" inputmode="tel" placeholder="08xxxxxxxxxx" autocomplete="tel"></div>
      <div class="field"><label>Password</label>
        <input id="a-pass" type="password" autocomplete="${register?"new-password":"current-password"}">
        ${register?`<p class="small muted">Minimal 8 karakter, gabungan huruf besar, huruf kecil, dan angka.</p>`:""}</div>
      <button class="btn block" id="a-submit">${register?"Daftar":"Masuk"}</button>
      <p class="small" style="text-align:center;margin-top:16px">
        ${register?`Sudah punya akun? <a href="#/masuk" style="color:#9a6b00;font-weight:800">Masuk</a>`
                  :`Belum punya akun? <a href="#/daftar" style="color:#9a6b00;font-weight:800">Daftar</a>
                    · <a href="#/lupa" style="color:#9a6b00;font-weight:800">Lupa password</a>`}
      </p>
    </div>
  </div>`);
  $("#a-submit").onclick = async ()=>{
    const phone = normalizePhone($("#a-phone").value);
    const password = $("#a-pass").value;
    if (!phoneValid(phone) || password.length < 6){
      toast("Isi nomor telepon valid + password minimal 6 karakter"); return;
    }
    const payload = { action: register?"register":"login", phone, password,
      name:"", address:"" };
    if (register){
      if (!passwordKuat(password)){
        toast("Password daftar minimal 8 karakter, gabungan huruf besar, huruf kecil, dan angka");
        return;
      }
      payload.name = $("#a-name").value.trim();
      payload.address = $("#a-address").value.trim();
      if (!payload.name || !payload.address){
        toast("Isi nama, alamat, nomor telepon, dan password"); return;
      }
    }
    const btn = $("#a-submit"); btn.disabled = true;
    btn.textContent = register ? "Mendaftar…" : "Login…";
    try{
      await phoneAuth(payload);
      toast(register ? "Akun terdaftar, selamat datang di PASAR GELAP"
                     : "Selamat datang kembali");
      location.hash = "#/akun";
    }catch(e){
      btn.disabled = false; btn.textContent = register?"Daftar":"Masuk";
      toast("Error: " + e.message);
    }
  };
}
function viewForgot(){
  setMain(`
  <div style="max-width:520px;margin:30px auto"><div class="panel rv">
    <h2>Lupa Password</h2>
    <p class="muted small" style="margin-bottom:16px">Minta kode 6 digit untuk nomor HP
    terdaftar, lalu buat password baru.</p>
    <div class="field"><label>Nomor HP</label>
      <input id="f-phone" inputmode="tel" placeholder="08xxxxxxxxxx"></div>
    <button class="btn block" id="f-send">Minta Kode</button>
    <div id="f-step2" style="display:none;margin-top:20px">
      <div class="field"><label>Kode 6 digit</label>
        <input id="f-code" inputmode="numeric" maxlength="6"></div>
      <div class="field"><label>Password baru</label>
        <input id="f-pass" type="password">
        <p class="small muted">Minimal 8 karakter, gabungan huruf besar, huruf kecil, dan angka.</p></div>
      <button class="btn block" id="f-reset">Reset Password</button>
    </div>
    <p class="small" style="text-align:center;margin-top:16px">
      <a href="#/masuk" style="color:#9a6b00;font-weight:800">Kembali masuk</a></p>
  </div></div>`);
  $("#f-send").onclick = async ()=>{
    const phone = normalizePhone($("#f-phone").value);
    if (!phoneValid(phone)){ toast("Error: isi nomor telepon valid dulu"); return; }
    try{
      rpc("record_visitor", { p_phone:phone, p_kind:"forgot", p_visitor_key:S.visitorKey })
        .catch(()=>{});
      const v = await api("POST", "/functions/v1/phone-auth",
        { action:"forgot", phone }, { anon:true });
      const code = (v && v.code) || "";
      if (String(code).length !== 6) throw new Error("kode tidak diterima dari server");
      $("#f-step2").style.display = "block";
      toast("Kode diterima, masukkan kode + password baru");
      // Sama seperti aplikasi: kode tampil untuk dimasukkan user.
      $("#f-code").placeholder = "Kode: " + code;
    }catch(e){ toast("Error: " + e.message); }
  };
  $("#f-reset").onclick = async ()=>{
    const phone = normalizePhone($("#f-phone").value);
    const code = $("#f-code").value.trim();
    const pw = $("#f-pass").value;
    if (code.length !== 6 || !passwordKuat(pw)){
      toast("Error: masukkan kode 6 digit + password baru minimal 8 karakter gabungan huruf besar, huruf kecil, dan angka");
      return;
    }
    try{
      await api("POST", "/functions/v1/phone-auth",
        { action:"reset", phone, code, new_password:pw }, { anon:true });
      toast("Password berhasil direset, silakan masuk");
      location.hash = "#/masuk";
    }catch(e){ toast("Error: " + e.message); }
  };
}
function logout(){
  S.session = null; S.role = "customer"; S.orders = []; S.licenses = [];
  store.del("session"); store.del("role");
  refreshCartPrices(); saveCart();
  toast("Sudah keluar");
  location.hash = "#/";
}
async function viewAccount(){
  if (!loggedIn()){ location.hash = "#/masuk"; return; }
  await loadRole();
  const p = S.session;
  setMain(`
  <div class="sec-head"><h2>Akun Saya</h2>
    ${isAdmin()?`<span class="tag green">Admin</span>`:`<span class="tag grey">Pembeli</span>`}</div>
  <div class="two">
    <div class="panel rv"><h2>Profil</h2>
      <div class="field"><label>Nama</label><input id="p-name" value="${esc(p.name||"")}"></div>
      <div class="field"><label>Nomor HP</label>
        <input value="${esc(p.phone||"")}" disabled></div>
      ${p.email?`<div class="field"><label>Email</label>
        <input value="${esc(p.email)}" disabled></div>`:""}
      <div class="field"><label>Alamat</label>
        <textarea id="p-address" rows="3">${esc(p.address||"")}</textarea></div>
      <button class="btn" id="p-save">Simpan Profil</button>
    </div>
    <div>
      <div class="panel rv" style="margin-bottom:20px"><h2>Menu</h2>
        <div class="rowflex">
          <a class="btn ghost" href="#/pesanan">Pesanan Saya</a>
          <a class="btn ghost" href="#/chat">Pesan / Chat Penjual</a>
          <a class="btn ghost" href="#/mitra">Mitra Penjual Aplikasi</a>
          <a class="btn ghost" href="#/referral">Referral & Komisi</a>
          ${isAdmin()?`<a class="btn dark" href="#/admin">Panel Admin</a>`:""}
        </div>
      </div>
      <div class="panel rv"><h2>Keluar</h2>
        <p class="muted small" style="margin-bottom:14px">Keranjang tetap tersimpan di browser ini.</p>
        <button class="btn danger" id="p-logout">Keluar dari Akun</button>
      </div>
    </div>
  </div>`);
  $("#p-save").onclick = async ()=>{
    const name = $("#p-name").value.trim();
    const address = $("#p-address").value.trim();
    if (!name || !address){ toast("Isi nama dan alamat"); return; }
    try{
      await api("PATCH", `/rest/v1/profiles?id=eq.${encodeURIComponent(myId())}`,
        { name, address }, { headers:{ "Prefer":"return=minimal" } });
      S.session.name = name; S.session.address = address;
      store.set("session", S.session);
      toast("Profil tersimpan"); renderChrome();
    }catch(e){ toast("Error: " + e.message); }
  };
  $("#p-logout").onclick = logout;
}

/* ---------- referral & komisi ---------- */
const WD_PROVIDERS = ["DANA","OVO","GoPay","ShopeePay","BCA","BRI","BNI","Mandiri","CIMB Niaga","Permata","Lainnya"];
function wdFormHtml(prefix){
  return `
  <div class="two">
    <div class="field"><label>Nominal (Rp)</label>
      <input id="${prefix}-amount" type="number" min="0" placeholder="50000"></div>
    <div class="field"><label>Tujuan</label>
      <select id="${prefix}-provider">${WD_PROVIDERS.map(x=>`<option>${x}</option>`).join("")}</select></div>
    <div class="field"><label>Nama pemilik rekening/e-wallet</label>
      <input id="${prefix}-accname"></div>
    <div class="field"><label>Nomor rekening/e-wallet</label>
      <input id="${prefix}-accnum"></div>
    <div class="field"><label>Nomor HP yang dipakai daftar aplikasi</label>
      <input id="${prefix}-regphone" value="${esc(S.session?.phone||"")}"></div>
  </div>`;
}
function wdPayload(prefix){
  return {
    p_amount: num($("#"+prefix+"-amount").value),
    p_provider: $("#"+prefix+"-provider").value,
    p_account_name: $("#"+prefix+"-accname").value.trim(),
    p_account_number: $("#"+prefix+"-accnum").value.trim(),
    p_registered_phone: normalizePhone($("#"+prefix+"-regphone").value),
  };
}
function wdRows(rows){
  if (!rows || !rows.length) return `<p class="muted">Belum ada pengajuan.</p>`;
  return `<table class="tbl"><tr><th>Kode</th><th>Nominal</th><th>Tujuan</th><th>Status</th><th>Tanggal</th></tr>
  ${rows.map(r=>`<tr><td>${esc(r.code||"-")}</td><td>${rp(r.amount)}</td>
    <td>${esc(r.provider||"")} ${esc(r.account_number||"")}<br>
      <span class="muted small">${esc(r.account_name||"")}</span></td>
    <td><span class="tag ${r.status==="approved"?"green":r.status==="rejected"?"red":""}">${
      r.status==="approved"?"Disetujui":r.status==="rejected"?"Ditolak":"Menunggu admin"}</span>
      ${r.admin_note?`<br><span class="small muted">${esc(r.admin_note)}</span>`:""}</td>
    <td class="small">${tgl(r.created_at)}</td></tr>`).join("")}</table>`;
}
async function viewReferral(){
  if (!loggedIn()){
    setMain(`<div class="empty"><h2>Login dulu untuk referral & komisi</h2>
      <p style="margin:12px 0 20px">Link bagikan memakai kode referral kamu.</p>
      <a class="btn" href="#/masuk">Masuk</a></div>`);
    return;
  }
  setMain(`<div class="loading">Memuat referral…</div>`);
  let info = {}, wd = {};
  try{
    info = await rpc("get_my_referral", {}) || {};
    wd = await rpc("get_my_withdrawals", {}).catch(()=>({}));
  }catch(e){
    setMain(`<div class="empty"><p class="err">Error: ${esc(e.message)}</p></div>`);
    return;
  }
  const code = info.code || info.referral_code || "";
  const link = location.origin + location.pathname + "#/?ref=" + encodeURIComponent(code);
  const balance = num(info.balance ?? info.available_balance ?? wd.available_balance ?? wd.balance);
  setMain(`
  <div class="sec-head"><h2>Referral & Komisi</h2></div>
  <div class="two">
    <div class="panel rv"><h2>Kode Referral Kamu</h2>
      <p class="license-code" style="font-size:1.2rem">${esc(code||"-")}</p>
      <p class="small muted" style="margin:14px 0">Bagikan aplikasi berbayar dari halaman
      produknya. Komisi pengundang baru masuk setelah temanmu 1x berhasil beli
      aplikasi di PASAR GELAP. Aplikasi gratis tidak berlaku referral.</p>
      <div class="field"><label>Link undangan</label>
        <input id="ref-link" readonly value="${esc(link)}"></div>
      <button class="btn" id="ref-copy">Salin Link</button>
      <dl class="kv" style="margin-top:20px">
        <dt>Saldo komisi</dt><dd><b>${rp(balance)}</b></dd>
        <dt>Total komisi</dt><dd>${rp(info.total_earned ?? info.total_commission ?? 0)}</dd>
        <dt>Teman terdaftar</dt><dd>${num(info.referral_count ?? info.total_referrals ?? info.count)}</dd>
        <dt>Komisi per pembelian</dt><dd>${rp(info.commission ?? info.commission_amount ?? 0)}</dd>
      </dl>
      <h2 style="margin-top:26px">Punya kode dari teman?</h2>
      <div class="rowflex">
        <input id="ref-claim" placeholder="Kode referral teman"
          style="flex:1;padding:12px 14px;border:1.5px solid var(--line);border-radius:12px">
        <button class="btn ghost" id="ref-claim-btn">Klaim</button>
      </div>
    </div>
    <div class="panel rv"><h2>Cairkan Komisi</h2>
      ${wdFormHtml("wd")}
      <button class="btn" id="wd-send">Ajukan Pencairan</button>
      <h2 style="margin-top:28px">Histori Pencairan</h2>
      ${wdRows(wd.withdrawals || wd.rows || [])}
    </div>
  </div>`);
  $("#ref-copy").onclick = async ()=>{
    await navigator.clipboard.writeText(link).catch(()=>{});
    toast("Link referral disalin");
  };
  $("#ref-claim-btn").onclick = async ()=>{
    const c = $("#ref-claim").value.trim();
    if (!c){ toast("Isi kode referral teman dulu"); return; }
    try{
      await rpc("claim_referral_install", { p_code:c, p_device_key:S.visitorKey });
      toast("Kode referral tercatat");
      viewReferral();
    }catch(e){ toast("Error: " + e.message); }
  };
  $("#wd-send").onclick = async ()=>{
    const payload = wdPayload("wd");
    if (payload.p_amount <= 0 || !payload.p_account_name || !payload.p_account_number){
      toast("Isi nominal, nama, dan nomor tujuan dulu"); return;
    }
    try{
      await rpc("request_commission_withdrawal", payload);
      toast("Pengajuan pencairan terkirim, menunggu admin");
      viewReferral();
    }catch(e){ toast("Error: " + e.message); }
  };
}

/* ---------- chat pembeli-penjual ---------- */
async function openChatForProduct(p){
  if (!loggedIn()){
    toast("Login dulu untuk chat penjual");
    location.hash = "#/masuk"; return;
  }
  try{
    const v = await rpc("ensure_chat_conversation", {
      p_product_id:p.id, p_product_name:p.name, p_order_id:null, p_order_code:"",
      p_buyer_name:S.session.name||"Pembeli", p_product_price:effectivePrice(p),
      p_product_image_url:p.image_url||"",
      p_product_variants:(p.variants||[]).join(", "),
      p_product_stock:num(p.stock),
    });
    const conv = Array.isArray(v) ? v[0] : v;
    location.hash = "#/chat/" + encodeURIComponent(conv.id);
  }catch(e){ toast("Error: " + e.message); }
}
async function openChatForOrder(o){
  if (!loggedIn()){ location.hash = "#/masuk"; return; }
  const first = o.items[0] || {};
  try{
    const v = await rpc("ensure_chat_conversation", {
      p_product_id:first.product_id||"", p_product_name:first.name||"",
      p_order_id:o.id, p_order_code:o.code||"",
      p_buyer_name:S.session.name||"Pembeli",
      p_product_price:num(first.price), p_product_image_url:"",
      p_product_variants:first.variant||"", p_product_stock:0,
    });
    const conv = Array.isArray(v) ? v[0] : v;
    location.hash = "#/chat/" + encodeURIComponent(conv.id);
  }catch(e){ toast("Error: " + e.message); }
}
async function viewChat(activeId){
  if (!loggedIn()){
    setMain(`<div class="empty"><h2>Login dulu untuk chat</h2>
      <p style="margin:12px 0 20px">Tanya produk langsung ke penjual PASAR GELAP.</p>
      <a class="btn" href="#/masuk">Masuk</a></div>`);
    return;
  }
  setMain(`<div class="loading">Memuat pesan…</div>`);
  let convs = [];
  try{
    convs = await api("GET",
      "/rest/v1/chat_conversations?select=*&order=updated_at.desc&limit=100") || [];
  }catch(e){
    setMain(`<div class="empty"><p class="err">Error: ${esc(e.message)}</p></div>`);
    return;
  }
  const admin = isAdmin();
  convs = convs.filter(c=>{
    const del = admin ? c.admin_deleted_at : c.buyer_deleted_at;
    return !del || (c.last_message_at||"") > del;
  });
  S.chatUnread = convs.reduce((a,c)=>a+num(admin?c.admin_unread:c.buyer_unread),0);
  const active = convs.find(c=>c.id===activeId) || convs[0] || null;
  setMain(`
  <div class="sec-head"><h2>Pesan</h2></div>
  <div class="chat-layout">
    <div class="panel chat-list" style="padding:6px 0">
      ${convs.length ? convs.map(c=>`
        <a href="#/chat/${encodeURIComponent(c.id)}" class="${active&&c.id===active.id?"on":""}">
          <b>${esc(admin ? (c.buyer_name||"Pembeli") : "Penjual PASAR GELAP")}</b>
          ${num(admin?c.admin_unread:c.buyer_unread)
            ?`<span class="tag red">${num(admin?c.admin_unread:c.buyer_unread)} baru</span>`:""}
          <div class="small muted">${esc(c.order_code?("Pesanan "+c.order_code):(c.product_name||"Tanya toko"))}</div>
          <div class="small">${esc((c.last_message||"").slice(0,70))}</div>
          <div class="small muted">${tgl(c.last_message_at||c.updated_at)}</div>
        </a>`).join("")
      : `<p class="muted" style="padding:18px">Belum ada percakapan. Buka produk lalu ketuk Chat Penjual.</p>`}
    </div>
    <div class="panel" id="chat-box">
      ${active ? `<p class="muted">Memuat percakapan…</p>`
               : `<p class="muted">Pilih percakapan di kiri.</p>`}
    </div>
  </div>`);
  if (!active) return;
  const box = $("#chat-box");
  let messages = [];
  try{
    messages = await api("GET",
      `/rest/v1/chat_messages?select=*&conversation_id=eq.${encodeURIComponent(active.id)}&order=created_at.asc&limit=300`) || [];
    rpc("mark_chat_read", { p_conversation_id: active.id }).catch(()=>{});
  }catch(e){ box.innerHTML = `<p class="err">Error: ${esc(e.message)}</p>`; return; }
  const delAt = admin ? active.admin_deleted_at : active.buyer_deleted_at;
  if (delAt) messages = messages.filter(m=>!m.created_at || m.created_at > delAt);
  box.innerHTML = `
    <div class="rowflex" style="margin-bottom:14px">
      <b>${esc(admin ? (active.buyer_name||"Pembeli") : "Penjual PASAR GELAP")}</b>
      <span class="muted small">${esc(active.order_code?("Pesanan "+active.order_code):(active.product_name||""))}</span>
      <button class="btn sm danger right" id="chat-del">Hapus Chat</button>
    </div>
    ${active.product_name?`<div class="rowflex" style="background:#fdf8e7;border:1px solid var(--line);
      border-radius:14px;padding:12px 16px;margin-bottom:14px">
      ${active.product_image_url?`<img src="${esc(active.product_image_url)}" style="width:56px;height:44px;object-fit:cover;border-radius:8px">`:""}
      <span><b>${esc(active.product_name)}</b><br>
      <span class="muted small">${rp(active.product_price)}${active.product_variants?" · "+esc(active.product_variants):""}</span></span>
      ${active.product_id?`<a class="btn sm ghost right" href="#/produk/${encodeURIComponent(active.product_id)}">Lihat Produk</a>`:""}
    </div>`:""}
    <div class="bubbles" id="bubbles">
      ${messages.length ? messages.map(m=>`
        <div class="bubble ${m.sender_id===myId()?"me":""}">${esc(m.body)}
          <small>${tgl(m.created_at)}</small></div>`).join("")
      : `<p class="muted">Belum ada pesan, sapa penjualnya ya.</p>`}
    </div>
    <form class="chat-send" id="chat-form">
      <input id="chat-input" placeholder="Tulis pesan…" maxlength="2000" autocomplete="off">
      <button class="btn" type="submit">Kirim</button>
    </form>`;
  const bubbles = $("#bubbles");
  bubbles.scrollTop = bubbles.scrollHeight;
  $("#chat-form").onsubmit = async (e)=>{
    e.preventDefault();
    const text = $("#chat-input").value.trim();
    if (!text) return;
    try{
      await api("POST", "/rest/v1/chat_messages",
        [{ conversation_id:active.id, sender_id:myId(),
           sender_role:admin?"admin":"customer", body:text.slice(0,2000) }],
        { headers:{ "Prefer":"return=representation" } });
      viewChat(active.id);
    }catch(err){ toast("Error: " + err.message); }
  };
  $("#chat-del").onclick = async ()=>{
    if (!confirm("Hapus percakapan ini dari sisimu?")) return;
    try{
      await rpc("delete_chat_conversation", { p_conversation_id:active.id });
      toast("Chat dihapus");
      location.hash = "#/chat"; router();
    }catch(e){ toast("Error: " + e.message); }
  };
}

/* ---------- mitra penjual aplikasi ---------- */
const partnerStatus = (s) => ({pending:"Menunggu admin",approved:"Mitra aktif",
  rejected:"Ditolak admin",suspended:"Dinonaktifkan admin"}[s] || s || "-");
const partnerAppStatus = (s) => ({pending:"Menunggu admin",
  approved:"Disetujui / dijual",rejected:"Ditolak admin"}[s] || s || "-");
async function viewMitra(){
  if (!loggedIn()){
    setMain(`<div class="hero rv"><div>
      <h1>Fitur Mitra <span>Sudah Terbuka</span></h1>
      <p>Daftar jadi mitra, upload aplikasimu, admin setujui, lalu aplikasimu
      dijual di PASAR GELAP dengan bagi hasil. Saldo bisa ditarik ke bank/e-wallet.</p>
      <div class="cta"><a class="btn" href="#/masuk">Masuk untuk Daftar Mitra</a></div>
      </div><img src="logo-pasar-gelap.webp" alt=""></div>`);
    return;
  }
  setMain(`<div class="loading">Memuat panel mitra…</div>`);
  let info;
  try{ info = await rpc("get_my_partner", {}) || {}; }
  catch(e){
    setMain(`<div class="empty"><p class="err">Error: ${esc(e.message)}</p></div>`);
    return;
  }
  const settings = info.settings || {};
  const partner = info.partner || null;
  if (!partner){
    setMain(`
    <div class="hero rv"><div>
      <h1>Fitur Mitra <span>Sudah Terbuka</span></h1>
      <p>Upload aplikasimu sendiri, admin memeriksa dan menyetujui, lalu dijual
      dengan bagi hasil mitra ${num(settings.revenue_share_percent)||70}%.</p></div>
      <img src="logo-pasar-gelap.webp" alt=""></div>
    <div style="max-width:560px;margin:0 auto"><div class="panel rv">
      <h2>Daftar Jadi Mitra</h2>
      <div class="field"><label>Nama toko / brand</label><input id="m-store"></div>
      <div class="field"><label>Nomor HP WhatsApp</label>
        <input id="m-phone" inputmode="tel" value="${esc(S.session.phone||"")}"></div>
      <button class="btn block" id="m-register">Kirim Pendaftaran</button>
    </div></div>`);
    $("#m-register").onclick = async ()=>{
      const store = $("#m-store").value.trim();
      const phone = normalizePhone($("#m-phone").value);
      if (!store || !phoneValid(phone)){
        toast("Isi nama toko dan nomor HP WhatsApp valid"); return;
      }
      try{
        await rpc("register_partner", { p_store_name:store, p_phone:phone });
        toast("Pendaftaran mitra terkirim, menunggu admin");
        viewMitra();
      }catch(e){ toast("Error: " + e.message); }
    };
    return;
  }
  const apps = info.apps || [], sales = info.sales || [];
  const balance = num(info.available_balance ?? partner.available_balance);
  setMain(`
  <div class="sec-head"><h2>Panel Mitra — ${esc(partner.store_name||"")}</h2>
    <span class="tag ${partner.status==="approved"?"green":partner.status==="rejected"?"red":""}">
      ${esc(partnerStatus(partner.status))}</span></div>
  ${partner.admin_note?`<p class="panel" style="margin-bottom:18px"><b>Catatan admin:</b> ${esc(partner.admin_note)}</p>`:""}
  <div class="admin-grid" style="margin-bottom:24px">
    <div class="panel"><h3>Saldo Bisa Ditarik</h3><div class="price">${rp(balance)}</div></div>
    <div class="panel"><h3>Total Pendapatan</h3><div class="price">${rp(info.total_earned ?? partner.total_earned ?? 0)}</div></div>
    <div class="panel"><h3>Bagi Hasil Mitra</h3><div class="price">${num(settings.revenue_share_percent)||70}%</div>
      <p class="small muted">Batas upload APK ${num(settings.max_upload_mb)||50} MB, lebih besar pakai URL luar langsung .apk.</p></div>
  </div>
  ${partner.status==="approved"?`
  <div class="two">
    <div class="panel"><h2>Upload Aplikasi</h2>
      <div class="field"><label>Nama aplikasi</label><input id="pa-name"></div>
      <div class="field"><label>Deskripsi</label><textarea id="pa-desc" rows="3"></textarea></div>
      <div class="two">
        <div class="field"><label>Harga (0 = gratis)</label>
          <input id="pa-price" type="number" min="0" value="50000"></div>
        <div class="field"><label>Versi</label><input id="pa-version" placeholder="1.0.0"></div>
        <div class="field"><label>Package Android</label>
          <input id="pa-package" placeholder="com.nama.aplikasi"></div>
        <div class="field"><label>Kunci lisensi</label>
          <input id="pa-key" placeholder="nama-aplikasi"></div>
      </div>
      <div class="field"><label>Gambar aplikasi</label>
        <input id="pa-image" type="file" accept="image/*"></div>
      <div class="field"><label>Sumber APK</label>
        <select id="pa-source">
          <option value="upload">Upload file APK ke server</option>
          <option value="url">URL download luar langsung .apk</option>
        </select></div>
      <div class="field" id="pa-file-wrap"><label>File APK</label>
        <input id="pa-file" type="file" accept=".apk"></div>
      <div class="field" id="pa-url-wrap" style="display:none"><label>URL download .apk</label>
        <input id="pa-url" placeholder="https://…/aplikasi.apk"></div>
      <button class="btn block" id="pa-submit">Kirim untuk Disetujui Admin</button>
    </div>
    <div>
      <div class="panel" style="margin-bottom:20px"><h2>Aplikasiku</h2>
        ${apps.length?apps.map(a=>`<div style="border-top:1px solid var(--line);padding:12px 0">
          <b>${esc(a.name)}</b> <span class="tag ${a.status==="approved"?"green":a.status==="rejected"?"red":""}">
            ${esc(partnerAppStatus(a.status))}</span>
          <div class="small muted">${rp(a.price)} · v${esc(a.app_version||"-")} ·
            ${a.source_type==="upload"?"Upload APK":"URL luar"}</div>
          ${a.admin_note?`<div class="small">Catatan admin: ${esc(a.admin_note)}</div>`:""}
        </div>`).join(""):`<p class="muted">Belum ada aplikasi diajukan.</p>`}
      </div>
      <div class="panel" style="margin-bottom:20px"><h2>Penjualan</h2>
        ${sales.length?`<table class="tbl"><tr><th>Produk</th><th>Pesanan</th><th>Bagianmu</th><th>Status</th></tr>
          ${sales.map(s=>`<tr><td>${esc(s.product_name||"")}</td><td>${esc(s.order_code||"")}</td>
            <td>${rp(s.partner_amount)} <span class="muted small">(${num(s.share_percent)}%)</span></td>
            <td>${esc(s.status==="counted"?"Terhitung":s.status||"")}</td></tr>`).join("")}</table>`
        :`<p class="muted">Belum ada penjualan.</p>`}
      </div>
      <div class="panel"><h2>Tarik Dana</h2>
        <p class="small muted" style="margin-bottom:12px">Minimal tarik Rp 50.000, persetujuan admin.</p>
        ${wdFormHtml("pwd")}
        <button class="btn" id="pwd-send">Ajukan Tarik Dana</button>
        <h2 style="margin-top:24px">Histori Tarik Dana</h2>
        ${wdRows(info.withdrawals || [])}
      </div>
    </div>
  </div>`
  : `<div class="empty">Pendaftaranmu ${partner.status==="pending"
      ? "sedang menunggu persetujuan admin." : "belum aktif."}</div>`}`);
  if (partner.status !== "approved") return;
  $("#pa-source").onchange = (e)=>{
    $("#pa-file-wrap").style.display = e.target.value==="upload" ? "" : "none";
    $("#pa-url-wrap").style.display = e.target.value==="url" ? "" : "none";
  };
  $("#pa-submit").onclick = async ()=>{
    const name = $("#pa-name").value.trim();
    const price = num($("#pa-price").value);
    const pkg = $("#pa-package").value.trim().toLowerCase();
    const key = $("#pa-key").value.trim().toLowerCase();
    const source = $("#pa-source").value;
    const url = $("#pa-url").value.trim();
    const file = $("#pa-file").files[0];
    const maxMb = num(settings.max_upload_mb) || 50;
    if (name.length < 3 || name.length > 120){ toast("Error: isi nama aplikasi (3-120 karakter)"); return; }
    if (price < 0){ toast("Error: harga tidak boleh negatif (0 = gratis)"); return; }
    if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(pkg)){
      toast("Error: isi package Android yang valid, contoh com.nama.aplikasi"); return;
    }
    if (!/^[a-z0-9-]{3,64}$/.test(key)){
      toast("Error: kunci lisensi hanya huruf kecil, angka, dan tanda hubung"); return;
    }
    if (source==="upload"){
      if (!file){ toast("Error: pilih file APK dulu ya"); return; }
      if (file.size > maxMb*1024*1024){
        toast(`Error: APK melebihi batas upload ${maxMb} MB, pakai URL download luar langsung .apk ya`);
        return;
      }
    } else if (!url.startsWith("https://")
        || !url.split(/[?#]/)[0].toLowerCase().endsWith(".apk")){
      toast("Error: URL download luar harus https dan langsung berkas .apk"); return;
    }
    const btn = $("#pa-submit"); btn.disabled = true; btn.textContent = "Mengirim…";
    try{
      let imageUrl = "";
      const img = $("#pa-image").files[0];
      if (img){
        const path = `products/mitra-${myId()}-${Date.now()}.jpg`;
        await api("POST", "/storage/v1/object/product-images/" + path, img,
          { headers:{ "x-upsert":"true", "Content-Type": img.type||"image/jpeg" } });
        imageUrl = SERVER + "/storage/v1/object/public/product-images/" + path;
      }
      let apkPath = "", apkSize = 0;
      if (source === "upload"){
        const safe = file.name.replace(/[^A-Za-z0-9._-]/g,"-");
        apkPath = `${myId()}/${Date.now()}-${safe}`;
        await api("POST", "/storage/v1/object/partner-apps/" + apkPath, file,
          { headers:{ "x-upsert":"true",
            "Content-Type":"application/vnd.android.package-archive" } });
        apkSize = file.size;
      }
      await rpc("submit_partner_app", {
        p_id:null, p_name:name, p_description:$("#pa-desc").value.trim(),
        p_price:price, p_image_url:imageUrl,
        p_app_version:$("#pa-version").value.trim(),
        p_package_name:pkg, p_license_app_key:key,
        p_source_type:source, p_download_url:source==="url"?url:"",
        p_apk_storage_path:apkPath, p_apk_size:apkSize,
      });
      toast("Aplikasi terkirim, menunggu admin menyetujui");
      viewMitra();
    }catch(e){
      btn.disabled = false; btn.textContent = "Kirim untuk Disetujui Admin";
      toast("Error: " + e.message);
    }
  };
  $("#pwd-send").onclick = async ()=>{
    const payload = wdPayload("pwd");
    if (payload.p_amount < 50000){ toast("Minimal tarik dana Rp 50.000"); return; }
    if (!payload.p_account_name || !payload.p_account_number){
      toast("Isi nama dan nomor tujuan dulu"); return;
    }
    try{
      await rpc("request_partner_withdrawal", payload);
      toast("Pengajuan tarik dana terkirim, menunggu admin");
      viewMitra();
    }catch(e){ toast("Error: " + e.message); }
  };
}

/* ---------- panel admin ---------- */
async function viewAdmin(tab="produk"){
  if (!loggedIn()){ location.hash = "#/masuk"; return; }
  await loadRole();
  if (!isAdmin()){
    setMain(`<div class="empty"><h2>Khusus admin</h2>
      <p style="margin-top:10px">Panel ini hanya untuk akun admin toko.</p></div>`);
    return;
  }
  const tabs = [["produk","Produk"],["aplikasi","Jual Aplikasi"],
    ["pesanan","Pesanan"],["mitra","Mitra"],["lisensi","Lisensi"],
    ["pengaturan","Bayar & Kirim"]];
  setMain(`
  <div class="sec-head"><h2>Panel Admin</h2></div>
  <div class="tabs">${tabs.map(([k,label])=>
    `<button data-atab="${k}" class="${k===tab?"on":""}">${label}</button>`).join("")}</div>
  <div id="admin-body"><div class="loading">Memuat…</div></div>`);
  $$("[data-atab]").forEach(b=>b.onclick=()=>viewAdmin(b.dataset.atab));
  try{
    if (tab==="produk") await adminProducts(false);
    else if (tab==="aplikasi") await adminProducts(true);
    else if (tab==="pesanan") await adminOrders();
    else if (tab==="mitra") await adminMitra();
    else if (tab==="lisensi") await adminLicenses();
    else await adminSettings();
  }catch(e){
    $("#admin-body").innerHTML = `<div class="empty"><p class="err">Error: ${esc(e.message)}</p></div>`;
  }
}
async function adminDownloads(){
  try{
    const rows = await api("GET",
      "/rest/v1/app_downloads?select=product_id,download_url&limit=10000") || [];
    const map = {};
    for (const r of rows) map[r.product_id] = r.download_url;
    return map;
  }catch(e){ return {}; }
}
async function adminProducts(appsOnly){
  const downloads = await adminDownloads();
  const list = S.products.filter(p=>appsOnly ? isApp(p) : !isApp(p));
  $("#admin-body").innerHTML = `
  <div class="rowflex" style="margin-bottom:16px">
    <span class="muted">${list.length} ${appsOnly?"aplikasi":"produk barang"}</span>
    <button class="btn right" id="adm-new">+ Tambah ${appsOnly?"Aplikasi":"Produk"}</button>
  </div>
  <div id="adm-form"></div>
  <div class="panel" style="padding:6px 20px">
  ${list.length?`<table class="tbl">
    <tr><th>Nama</th><th>Kategori</th><th>Harga</th><th>${appsOnly?"Versi":"Stok"}</th>
    <th>Aktif Dijual</th><th></th></tr>
    ${list.map(p=>`<tr>
      <td><b>${esc(p.name)}</b>${isFreeApp(p)?` <span class="tag">GRATIS</span>`:""}
        <div class="small muted">${esc(p.id)}</div></td>
      <td>${esc(p.category_name||"")}</td>
      <td>${isFreeApp(p)?"GRATIS":rp(p.price)}</td>
      <td>${appsOnly?esc(p.app_version||"-"):num(p.stock)}</td>
      <td><label class="switch"><input type="checkbox" data-active="${esc(p.id)}"
        ${p.is_active?"checked":""}> ${p.is_active?"Aktif":"Tidak Tersedia"}</label></td>
      <td style="white-space:nowrap">
        <button class="btn sm ghost" data-edit="${esc(p.id)}">Edit</button>
        <button class="btn sm danger" data-delprod="${esc(p.id)}">Hapus</button></td>
    </tr>`).join("")}</table>`
  :`<p class="muted" style="padding:20px">Belum ada ${appsOnly?"aplikasi":"produk barang"}.</p>`}
  </div>`;
  $$("[data-active]").forEach(c=>c.onchange=async ()=>{
    const p = prodById(c.dataset.active);
    try{
      await saveProduct({ ...p, is_active:c.checked }, downloads[p.id]||"");
      toast(c.checked ? "Produk aktif dijual" : "Produk jadi Tidak Tersedia (tetap tampil)");
      await loadStore(); viewAdmin(appsOnly?"aplikasi":"produk");
    }catch(e){ toast("Error: " + e.message); c.checked = !c.checked; }
  });
  $$("[data-edit]").forEach(b=>b.onclick=()=>{
    const p = prodById(b.dataset.edit);
    adminProductForm(p, downloads[p.id]||"", appsOnly);
  });
  $$("[data-delprod]").forEach(b=>b.onclick=async ()=>{
    const p = prodById(b.dataset.delprod);
    if (!confirm("Hapus produk " + p.name + "?")) return;
    try{
      await api("DELETE", `/rest/v1/products?id=eq.${encodeURIComponent(p.id)}`);
      toast("Produk dihapus");
      await loadStore(); viewAdmin(appsOnly?"aplikasi":"produk");
    }catch(e){ toast("Error: " + e.message); }
  });
  $("#adm-new").onclick = ()=>adminProductForm(null, "", appsOnly);
}
async function saveProduct(p, downloadUrl){
  const body = [{
    id:p.id, name:p.name, category_name:p.category_name||"Umum",
    price:num(p.price), compare_price:num(p.compare_price),
    discount_percent:num(p.discount_percent), stock:num(p.stock),
    description:p.description||"", image_url:p.image_url||"",
    variants:p.variants||[], is_active:!!p.is_active,
    is_original:!!p.is_original,
    original_label:p.original_label||"Original 100%",
    free_shipping:!!p.free_shipping, warranty_days:num(p.warranty_days),
    shipping_method_ids:p.shipping_method_ids ?? null,
    payment_method_codes:p.payment_method_codes ?? null,
    product_type:isApp(p)?"aplikasi":"barang",
    app_version:isApp(p)?(p.app_version||"").trim():"",
    license_app_key:isApp(p)
      ? String(p.license_app_key||"").trim().toLowerCase()
          .replace(/[^a-z0-9._-]/g,"").slice(0,64) : "",
    is_free:isFreeApp(p),
    package_name:isApp(p)?String(p.package_name||"").trim().toLowerCase():"",
  }];
  await api("POST", "/rest/v1/products", body,
    { headers:{ "Prefer":"resolution=merge-duplicates,return=minimal" } });
  if (isApp(p)){
    if (downloadUrl && downloadUrl.trim()){
      await api("POST", "/rest/v1/app_downloads",
        [{ product_id:p.id, download_url:downloadUrl.trim(), updated_at:"now" }],
        { headers:{ "Prefer":"resolution=merge-duplicates,return=minimal" } });
    }
  }
}
function adminProductForm(p, downloadUrl, appsOnly){
  const isNew = !p;
  p = p || { id:(appsOnly?"aplikasi-":"produk-")+Date.now(), name:"",
    category_name:appsOnly?"Aplikasi":"Umum", price:appsOnly?50000:0,
    compare_price:0, discount_percent:0, stock:appsOnly?999999:0,
    description:"", image_url:"", variants:[], is_active:true,
    is_original:false, original_label:"Original 100%", free_shipping:false,
    warranty_days:0, product_type:appsOnly?"aplikasi":"barang",
    app_version:"", license_app_key:"", is_free:false, package_name:"" };
  const box = $("#adm-form");
  box.innerHTML = `<div class="panel" style="margin-bottom:20px">
    <h2>${isNew?"Tambah":"Edit"} ${appsOnly?"Aplikasi":"Produk"}</h2>
    <div class="two">
      <div class="field"><label>Nama</label><input id="ap-name" value="${esc(p.name)}"></div>
      <div class="field"><label>Kategori</label>
        <input id="ap-cat" value="${esc(p.category_name||"")}" list="cat-list">
        <datalist id="cat-list">${S.categories.map(c=>`<option value="${esc(c.name)}">`).join("")}</datalist></div>
      <div class="field"><label>Harga (Rp)</label>
        <input id="ap-price" type="number" min="0" value="${num(p.price)}"></div>
      <div class="field"><label>Harga coret (Rp, 0 = tidak ada)</label>
        <input id="ap-compare" type="number" min="0" value="${num(p.compare_price)}"></div>
      <div class="field"><label>Diskon persen (0-95)</label>
        <input id="ap-disc" type="number" min="0" max="95" value="${num(p.discount_percent)}"></div>
      ${appsOnly?"":`<div class="field"><label>Stok</label>
        <input id="ap-stock" type="number" min="0" value="${num(p.stock)}"></div>
      <div class="field"><label>Varian (pisah koma)</label>
        <input id="ap-variants" value="${esc((p.variants||[]).join(", "))}"></div>
      <div class="field"><label>Garansi (hari)</label>
        <input id="ap-warranty" type="number" min="0" value="${num(p.warranty_days)}"></div>`}
      ${appsOnly?`
      <div class="field"><label>Versi aplikasi</label>
        <input id="ap-version" value="${esc(p.app_version||"")}"></div>
      <div class="field"><label>URL download langsung</label>
        <input id="ap-download" value="${esc(downloadUrl||"")}"
          placeholder="https://…/aplikasi.apk atau .exe"></div>
      <div class="field"><label>Kunci lisensi</label>
        <input id="ap-key" value="${esc(p.license_app_key||"")}"></div>
      <div class="field"><label>Package Android (kosong untuk desktop)</label>
        <input id="ap-package" value="${esc(p.package_name||"")}"></div>`:""}
      <div class="field"><label>Gambar produk</label>
        <input id="ap-image-file" type="file" accept="image/*">
        <input id="ap-image" value="${esc(p.image_url||"")}" placeholder="atau URL gambar https://…"
          style="margin-top:8px"></div>
    </div>
    <div class="field"><label>Deskripsi</label>
      <textarea id="ap-desc" rows="4">${esc(p.description||"")}</textarea></div>
    <div class="rowflex" style="gap:26px;margin-bottom:18px">
      <label class="switch"><input type="checkbox" id="ap-active" ${p.is_active?"checked":""}> Aktif dijual</label>
      ${appsOnly?`<label class="switch"><input type="checkbox" id="ap-free" ${p.is_free?"checked":""}>
        Gratis (download langsung, tanpa kode)</label>`
      :`<label class="switch"><input type="checkbox" id="ap-original" ${p.is_original?"checked":""}> Original</label>
        <label class="switch"><input type="checkbox" id="ap-freeship" ${p.free_shipping?"checked":""}> Gratis ongkir</label>`}
    </div>
    <div class="rowflex">
      <button class="btn" id="ap-save">Simpan</button>
      <button class="btn ghost" id="ap-cancel">Batal</button>
    </div>
  </div>`;
  box.scrollIntoView({behavior:"smooth"});
  $("#ap-cancel").onclick = ()=>{ box.innerHTML = ""; };
  $("#ap-save").onclick = async ()=>{
    const out = { ...p,
      name:$("#ap-name").value.trim(),
      category_name:$("#ap-cat").value.trim()||"Umum",
      price:num($("#ap-price").value),
      compare_price:num($("#ap-compare").value),
      discount_percent:num($("#ap-disc").value),
      description:$("#ap-desc").value,
      image_url:$("#ap-image").value.trim(),
      is_active:$("#ap-active").checked,
    };
    if (!out.name){ toast("Isi nama produk dulu"); return; }
    if (out.price < 0){ toast("Harga tidak boleh negatif"); return; }
    let dl = downloadUrl;
    if (appsOnly){
      out.app_version = $("#ap-version").value.trim();
      out.license_app_key = $("#ap-key").value.trim();
      out.package_name = $("#ap-package").value.trim();
      out.is_free = $("#ap-free").checked;
      out.stock = 999999;
      if (out.is_free) out.discount_percent = 0;
      dl = $("#ap-download").value.trim();
      if (out.price === 0 && !out.is_free){
        toast("Harga 0 hanya untuk aplikasi gratis, nyalakan sakelar Gratis");
        return;
      }
    } else {
      out.stock = num($("#ap-stock").value);
      out.variants = $("#ap-variants").value.split(",").map(s=>s.trim()).filter(Boolean);
      out.warranty_days = num($("#ap-warranty").value);
      out.is_original = $("#ap-original").checked;
      out.free_shipping = $("#ap-freeship").checked;
    }
    const btn = $("#ap-save"); btn.disabled = true; btn.textContent = "Menyimpan…";
    try{
      const img = $("#ap-image-file").files[0];
      if (img){
        const safe = out.id.replace(/[^A-Za-z0-9_-]/g,"-").slice(0,64);
        const path = `products/${safe}-${Date.now()}.jpg`;
        await api("POST", "/storage/v1/object/product-images/" + path, img,
          { headers:{ "x-upsert":"true", "Content-Type":img.type||"image/jpeg" } });
        out.image_url = SERVER + "/storage/v1/object/public/product-images/" + path;
      }
      await saveProduct(out, dl);
      toast("Produk tersimpan");
      await loadStore(); viewAdmin(appsOnly?"aplikasi":"produk");
    }catch(e){
      btn.disabled = false; btn.textContent = "Simpan";
      toast("Error: " + e.message);
    }
  };
}
async function adminOrders(){
  const [orders, licenses] = await Promise.all([
    fetchOrders(true),
    rpc("list_app_licenses", {}).catch(()=>[]),
  ]);
  S.orders = orders;
  S.licenses = Array.isArray(licenses) ? licenses : (licenses?.licenses || []);
  const proofPending = orders.filter(o=>o.payment_proof_status==="pending"
    && o.status!=="Dibatalkan");
  $("#admin-body").innerHTML = `
  ${proofPending.length?`<div class="panel" style="margin-bottom:20px">
    <h2>Antrean Verifikasi Bukti (${proofPending.length})</h2>
    ${proofPending.map(o=>`<div class="rowflex" style="border-top:1px solid var(--line);padding:12px 0">
      <span><b>${esc(o.code||"")}</b> · ${esc(o.recipient_name||"")} · ${rp(o.pay_now||o.total)}
        via ${esc(o.payment_method||"")}</span>
      <span class="right rowflex">
        <button class="btn sm ghost" data-proof-view="${esc(o.payment_proof_path||"")}">Lihat Bukti</button>
        <button class="btn sm green" data-proof-ok="${esc(o.id)}">Setujui</button>
        <button class="btn sm danger" data-proof-no="${esc(o.id)}">Tolak</button>
      </span></div>`).join("")}
  </div>`:""}
  <div class="tabs" id="adm-order-tabs">
    ${["Semua","Menunggu Pembayaran","Diproses","Dikirim","Selesai","Dibatalkan"]
      .map((t,i)=>`<button data-ostatus="${t}" class="${i===0?"on":""}">${t}</button>`).join("")}
  </div>
  <div id="adm-order-list"></div>`;
  function draw(status){
    const list = orders.filter(o=>status==="Semua" ? o.status!=="Selesai"
      : o.status===status);
    $("#adm-order-list").innerHTML = list.length
      ? list.map(o=>orderHtml(o, true) + adminOrderControls(o)).join("")
      : `<div class="empty">Tidak ada pesanan.</div>`;
    list.forEach(o=>{ wireOrderActions(o, true); wireAdminOrder(o); });
  }
  $$("[data-ostatus]").forEach(b=>b.onclick=()=>{
    $$("[data-ostatus]").forEach(x=>x.classList.toggle("on", x===b));
    draw(b.dataset.ostatus);
  });
  $$("[data-proof-view]").forEach(b=>b.onclick=()=>viewProof(b.dataset.proofView));
  $$("[data-proof-ok]").forEach(b=>b.onclick=()=>
    decideProof(orders.find(o=>o.id===b.dataset.proofOk), true));
  $$("[data-proof-no]").forEach(b=>b.onclick=()=>
    decideProof(orders.find(o=>o.id===b.dataset.proofNo), false));
  draw("Semua");
}
function adminOrderControls(o){
  return `<div class="panel" style="margin:-8px 0 22px;padding:16px 22px">
    <div class="rowflex">
      <select data-status-sel="${esc(o.id)}"
        style="padding:10px 14px;border:1.5px solid var(--line);border-radius:12px">
        ${["Menunggu Pembayaran","Diproses","Dikirim","Selesai","Dibatalkan"]
          .map(s=>`<option ${s===o.status?"selected":""}>${s}</option>`).join("")}
      </select>
      <input data-status-note="${esc(o.id)}" placeholder="Keterangan untuk pembeli (wajib)"
        style="flex:1;min-width:220px;padding:10px 14px;border:1.5px solid var(--line);border-radius:12px">
      <button class="btn sm" data-status-save="${esc(o.id)}">Ubah Status</button>
      ${o.payment_status!=="paid"
        ? `<button class="btn sm green" data-mark-paid="${esc(o.id)}">Tandai Lunas</button>`:""}
      ${o.payment_proof_path
        ? `<button class="btn sm ghost" data-proof-view2="${esc(o.payment_proof_path)}">Lihat Bukti</button>`:""}
      ${o.status==="Dibatalkan"
        ? `<button class="btn sm danger" data-del-order="${esc(o.id)}">Hapus Pesanan Batal</button>`:""}
    </div></div>`;
}
function wireAdminOrder(o){
  const save = document.querySelector(`[data-status-save="${CSS.escape(o.id)}"]`);
  if (save) save.onclick = async ()=>{
    const status = document.querySelector(`[data-status-sel="${CSS.escape(o.id)}"]`).value;
    const note = document.querySelector(`[data-status-note="${CSS.escape(o.id)}"]`).value.trim();
    if (status !== o.status && !note){
      toast("Isi keterangan admin dulu ya, tampil ke pembeli"); return;
    }
    try{
      const body = status==="Selesai"
        ? { status, payment_status:"paid", updated_at:"now" }
        : { status, updated_at:"now" };
      if (note) body.admin_note = note;
      await api("PATCH", `/rest/v1/orders?id=eq.${encodeURIComponent(o.id)}`,
        body, { headers:{ "Prefer":"return=minimal" } });
      toast("Status pesanan diubah");
      viewAdmin("pesanan");
    }catch(e){ toast("Error: " + e.message); }
  };
  const paid = document.querySelector(`[data-mark-paid="${CSS.escape(o.id)}"]`);
  if (paid) paid.onclick = async ()=>{
    try{
      await api("PATCH", `/rest/v1/orders?id=eq.${encodeURIComponent(o.id)}`,
        { payment_status:"paid", updated_at:"now" },
        { headers:{ "Prefer":"return=minimal" } });
      toast("Pesanan ditandai lunas, download pembeli terbuka");
      viewAdmin("pesanan");
    }catch(e){ toast("Error: " + e.message); }
  };
  const pv = document.querySelector(`[data-proof-view2="${CSS.escape(o.payment_proof_path||"")}"]`);
  if (pv) pv.onclick = ()=>viewProof(o.payment_proof_path);
  const del = document.querySelector(`[data-del-order="${CSS.escape(o.id)}"]`);
  if (del) del.onclick = async ()=>{
    if (!confirm("Hapus pesanan batal " + (o.code||"") + "?")) return;
    try{
      await rpc("delete_my_order", { p_order_id:o.id });
      toast("Pesanan batal dihapus");
      viewAdmin("pesanan");
    }catch(e){ toast("Error: " + e.message); }
  };
}
async function decideProof(order, approve){
  if (!order) return;
  try{
    if (approve){
      const payment = (order.payment_method==="COD" && num(order.pay_later)>0)
        ? "shipping_paid" : "paid";
      await api("PATCH", `/rest/v1/orders?id=eq.${encodeURIComponent(order.id)}`,
        { payment_proof_status:"approved", payment_proof_note:"",
          payment_verified_by:"owner", payment_verified_at:"now",
          payment_status:payment, status:"Diproses", updated_at:"now" },
        { headers:{ "Prefer":"return=minimal" } });
      toast("Pembayaran disetujui");
    } else {
      const note = prompt("Alasan menolak bukti pembayaran:");
      if (note === null) return;
      await api("PATCH", `/rest/v1/orders?id=eq.${encodeURIComponent(order.id)}`,
        { payment_proof_status:"rejected", payment_proof_note:note.trim(),
          payment_verified_by:"owner", payment_verified_at:"now",
          payment_status:"pending", updated_at:"now" },
        { headers:{ "Prefer":"return=minimal" } });
      toast("Bukti ditolak, pembeli bisa upload ulang");
    }
    viewAdmin("pesanan");
  }catch(e){ toast("Error: " + e.message); }
}
async function adminMitra(){
  const info = await rpc("list_partners_admin", {}) || {};
  const settings = info.settings || {};
  const partners = info.partners || [], apps = info.apps || [];
  const wds = info.withdrawals || [];
  $("#admin-body").innerHTML = `
  <div class="panel" style="margin-bottom:20px"><h2>Setting Mitra</h2>
    <div class="rowflex" style="gap:26px">
      <label class="switch"><input type="checkbox" id="ms-enabled"
        ${settings.enabled?"checked":""}> Fitur mitra terbuka</label>
      <label>Bagi hasil mitra %
        <input id="ms-share" type="number" min="0" max="100"
          value="${num(settings.revenue_share_percent)||70}"
          style="width:90px;padding:9px;border:1.5px solid var(--line);border-radius:10px"></label>
      <label>Batas upload MB
        <input id="ms-max" type="number" min="1" max="500"
          value="${num(settings.max_upload_mb)||50}"
          style="width:90px;padding:9px;border:1.5px solid var(--line);border-radius:10px"></label>
      <button class="btn sm" id="ms-save">Simpan Setting</button>
    </div></div>
  <div class="panel" style="margin-bottom:20px"><h2>Pendaftar & Mitra (${partners.length})</h2>
    ${partners.length?`<table class="tbl">
      <tr><th>Toko</th><th>Pemilik</th><th>Status</th><th>Saldo</th><th></th></tr>
      ${partners.map(p=>`<tr>
        <td><b>${esc(p.store_name||"")}</b><div class="small muted">${esc(p.phone||"")}</div></td>
        <td>${esc(p.partner_name||"")}<div class="small muted">${esc(p.partner_phone||"")}</div></td>
        <td><span class="tag ${p.status==="approved"?"green":p.status==="rejected"?"red":""}">
          ${esc(partnerStatus(p.status))}</span>
          ${p.admin_note?`<div class="small muted">${esc(p.admin_note)}</div>`:""}</td>
        <td>${rp(p.available_balance)}</td>
        <td style="white-space:nowrap">
          ${p.status!=="approved"?`<button class="btn sm green" data-partner-ok="${esc(p.user_id)}">Setujui</button>`:""}
          ${p.status!=="rejected"?`<button class="btn sm danger" data-partner-no="${esc(p.user_id)}">Tolak</button>`:""}
        </td></tr>`).join("")}</table>`
    :`<p class="muted">Belum ada pendaftar mitra.</p>`}
  </div>
  <div class="panel" style="margin-bottom:20px"><h2>Aplikasi Mitra (${apps.length})</h2>
    ${apps.length?apps.map(a=>`<div style="border-top:1px solid var(--line);padding:14px 0">
      <div class="rowflex"><b>${esc(a.name)}</b>
        <span class="tag ${a.status==="approved"?"green":a.status==="rejected"?"red":""}">
          ${esc(partnerAppStatus(a.status))}</span>
        <span class="muted small">${esc(a.store_name||"")} · ${rp(a.price)} · v${esc(a.app_version||"-")}</span>
        <span class="right rowflex">
          ${a.status!=="approved"?`<button class="btn sm green" data-papp-ok="${esc(a.id)}">Setujui & Jual</button>`:""}
          ${a.status!=="rejected"?`<button class="btn sm danger" data-papp-no="${esc(a.id)}">Tolak</button>`:""}
        </span></div>
      <p class="small" style="white-space:pre-line">${esc(a.description||"")}</p>
      <p class="small muted">Package ${esc(a.package_name||"-")} · kunci ${esc(a.license_app_key||"-")} ·
        ${a.source_type==="upload"?"Upload APK ke server":"URL luar: "+esc(a.download_url||"")}</p>
      ${a.admin_note?`<p class="small">Catatan: ${esc(a.admin_note)}</p>`:""}
    </div>`).join(""):`<p class="muted">Belum ada aplikasi mitra diajukan.</p>`}
  </div>
  <div class="panel"><h2>Tarik Dana Mitra</h2>
    ${wds.length?`<table class="tbl">
      <tr><th>Kode</th><th>Nominal</th><th>Tujuan</th><th>Status</th><th></th></tr>
      ${wds.map(r=>`<tr><td>${esc(r.code||"-")}</td><td>${rp(r.amount)}</td>
        <td>${esc(r.provider||"")} ${esc(r.account_number||"")}
          <div class="small muted">${esc(r.account_name||"")}</div></td>
        <td><span class="tag ${r.status==="approved"?"green":r.status==="rejected"?"red":""}">${
          r.status==="approved"?"Disetujui":r.status==="rejected"?"Ditolak":"Menunggu"}</span></td>
        <td style="white-space:nowrap">
          ${r.status==="pending"?`<button class="btn sm green" data-pwd-ok="${esc(r.id)}">Setujui</button>
          <button class="btn sm danger" data-pwd-no="${esc(r.id)}">Tolak</button>`:""}
        </td></tr>`).join("")}</table>`
    :`<p class="muted">Belum ada pengajuan tarik dana mitra.</p>`}
  </div>`;
  $("#ms-save").onclick = async ()=>{
    try{
      await rpc("save_partner_settings", {
        p_enabled:$("#ms-enabled").checked,
        p_share_percent:Math.min(100,Math.max(0,num($("#ms-share").value))),
        p_max_upload_mb:Math.min(500,Math.max(1,num($("#ms-max").value))),
      });
      toast("Setting mitra tersimpan"); viewAdmin("mitra");
    }catch(e){ toast("Error: " + e.message); }
  };
  const decide = async (fn, args, okMsg)=>{
    try{ await rpc(fn, args); toast(okMsg); viewAdmin("mitra"); }
    catch(e){ toast("Error: " + e.message); }
  };
  $$("[data-partner-ok]").forEach(b=>b.onclick=()=>
    decide("decide_partner",{p_user_id:b.dataset.partnerOk,p_approve:true,p_note:""},"Mitra disetujui"));
  $$("[data-partner-no]").forEach(b=>b.onclick=()=>{
    const note = prompt("Alasan menolak mitra:"); if (note===null) return;
    decide("decide_partner",{p_user_id:b.dataset.partnerNo,p_approve:false,p_note:note},"Mitra ditolak");
  });
  $$("[data-papp-ok]").forEach(b=>b.onclick=()=>
    decide("decide_partner_app",{p_id:b.dataset.pappOk,p_approve:true,p_note:""},"Aplikasi mitra disetujui dan dijual"));
  $$("[data-papp-no]").forEach(b=>b.onclick=()=>{
    const note = prompt("Alasan menolak aplikasi mitra:"); if (note===null) return;
    decide("decide_partner_app",{p_id:b.dataset.pappNo,p_approve:false,p_note:note},"Aplikasi mitra ditolak");
  });
  $$("[data-pwd-ok]").forEach(b=>b.onclick=()=>
    decide("decide_partner_withdrawal",{p_id:b.dataset.pwdOk,p_approve:true,p_note:""},"Tarik dana mitra disetujui"));
  $$("[data-pwd-no]").forEach(b=>b.onclick=()=>{
    const note = prompt("Alasan menolak tarik dana:"); if (note===null) return;
    decide("decide_partner_withdrawal",{p_id:b.dataset.pwdNo,p_approve:false,p_note:note},"Tarik dana mitra ditolak");
  });
}
async function adminLicenses(){
  const [licenses, referrals, wds] = await Promise.all([
    rpc("list_app_licenses", {}).catch(()=>[]),
    rpc("list_referrals", {}).catch(()=>({})),
    rpc("list_withdrawals", {}).catch(()=>({})),
  ]);
  const list = Array.isArray(licenses) ? licenses : (licenses?.licenses || []);
  const refRows = referrals.rows || referrals.referrals || [];
  const refInfo = referrals.info || referrals;
  $("#admin-body").innerHTML = `
  <div class="panel" style="margin-bottom:20px"><h2>Kode Lisensi Pembeli (${list.length})</h2>
    ${list.length?`<table class="tbl">
      <tr><th>Produk</th><th>Pembeli</th><th>Kode</th><th>Perangkat</th><th>Status</th><th></th></tr>
      ${list.map(l=>`<tr>
        <td><b>${esc(l.product_name||"")}</b>
          <div class="small muted">${esc(l.order_code||"")} · ${tgl(l.created_at)}</div></td>
        <td>${esc(l.buyer_name||"")}<div class="small muted">${esc(l.buyer_phone||l.buyer_email||"")}</div></td>
        <td><span class="license-code" style="padding:5px 10px">${esc(l.code_plain||"")}</span></td>
        <td class="small">${esc(l.device_label||"belum aktivasi")}</td>
        <td><span class="tag ${l.status==="revoked"?"red":"green"}">${
          l.status==="revoked"?"Dicabut":"Aktif"}</span></td>
        <td style="white-space:nowrap">
          ${l.status!=="revoked"
            ? `<button class="btn sm danger" data-lic-revoke="${esc(l.id)}">Cabut</button>
               <button class="btn sm ghost" data-lic-reset="${esc(l.id)}">Reset Perangkat</button>`
            : `<button class="btn sm green" data-lic-regen="${esc(l.id)}">Buat Kode Baru</button>`}
        </td></tr>`).join("")}</table>`
    :`<p class="muted">Belum ada lisensi terbit.</p>`}
  </div>
  <div class="panel" style="margin-bottom:20px"><h2>Setting Referral</h2>
    <div class="rowflex" style="gap:26px">
      <label class="switch"><input type="checkbox" id="rs-enabled"
        ${refInfo.enabled!==false?"checked":""}> Referral hidup</label>
      <label>Komisi per pembelian Rp
        <input id="rs-commission" type="number" min="0"
          value="${num(refInfo.commission ?? refInfo.commission_amount)}"
          style="width:130px;padding:9px;border:1.5px solid var(--line);border-radius:10px"></label>
      <label>Target maks orang
        <input id="rs-max" type="number" min="0"
          value="${num(refInfo.max_referrals)}"
          style="width:110px;padding:9px;border:1.5px solid var(--line);border-radius:10px"></label>
      <button class="btn sm" id="rs-save">Simpan</button>
    </div>
    ${refRows.length?`<table class="tbl" style="margin-top:16px">
      <tr><th>Pengundang</th><th>Diundang</th><th>Status</th><th>Komisi</th></tr>
      ${refRows.map(r=>`<tr><td>${esc(r.inviter_name||r.referrer_name||"")}</td>
        <td>${esc(r.invitee_name||r.referred_name||"")}</td>
        <td>${esc(r.status||"")}</td><td>${rp(r.commission ?? r.amount ?? 0)}</td></tr>`).join("")}
      </table>`:`<p class="muted" style="margin-top:14px">Belum ada data referral.</p>`}
  </div>
  <div class="panel"><h2>Pencairan Komisi</h2>
    ${wdRows(wds.withdrawals || wds.rows || [])}
    <div id="wd-admin-actions"></div>
  </div>`;
  const licAction = async (rpcName, id, msg)=>{
    try{ await rpc(rpcName, { p_id:id }); toast(msg); viewAdmin("lisensi"); }
    catch(e){ toast("Error: " + e.message); }
  };
  $$("[data-lic-revoke]").forEach(b=>b.onclick=()=>{
    if (confirm("Cabut lisensi ini? Aplikasi pembeli akan terkunci."))
      licAction("revoke_app_license", b.dataset.licRevoke, "Lisensi dicabut");
  });
  $$("[data-lic-reset]").forEach(b=>b.onclick=()=>
    licAction("reset_app_license_device", b.dataset.licReset, "Perangkat lisensi direset"));
  $$("[data-lic-regen]").forEach(b=>b.onclick=()=>{
    if (confirm("Buat kode lisensi baru? Kode lama tidak berlaku lagi."))
      licAction("regenerate_app_license", b.dataset.licRegen, "Kode lisensi baru dibuat");
  });
  $("#rs-save").onclick = async ()=>{
    try{
      await rpc("save_referral_settings", {
        p_enabled:$("#rs-enabled").checked,
        p_commission:Math.max(0,num($("#rs-commission").value)),
        p_max_referrals:Math.min(100000,Math.max(0,num($("#rs-max").value))),
      });
      toast("Setting referral tersimpan"); viewAdmin("lisensi");
    }catch(e){ toast("Error: " + e.message); }
  };
  const pending = (wds.withdrawals || wds.rows || []).filter(r=>r.status==="pending");
  $("#wd-admin-actions").innerHTML = pending.map(r=>`
    <div class="rowflex" style="border-top:1px solid var(--line);padding:12px 0">
      <span><b>${esc(r.code||"")}</b> · ${rp(r.amount)} ke ${esc(r.provider||"")} ${esc(r.account_number||"")}</span>
      <span class="right rowflex">
        <button class="btn sm green" data-wd-ok="${esc(r.id)}">Setujui</button>
        <button class="btn sm danger" data-wd-no="${esc(r.id)}">Tolak</button>
      </span></div>`).join("");
  $$("[data-wd-ok]").forEach(b=>b.onclick=async ()=>{
    try{
      await rpc("decide_commission_withdrawal",{p_id:b.dataset.wdOk,p_approve:true,p_note:""});
      toast("Pencairan disetujui"); viewAdmin("lisensi");
    }catch(e){ toast("Error: " + e.message); }
  });
  $$("[data-wd-no]").forEach(b=>b.onclick=async ()=>{
    const note = prompt("Alasan menolak pencairan:"); if (note===null) return;
    try{
      await rpc("decide_commission_withdrawal",{p_id:b.dataset.wdNo,p_approve:false,p_note:note});
      toast("Pencairan ditolak"); viewAdmin("lisensi");
    }catch(e){ toast("Error: " + e.message); }
  });
}
async function adminSettings(){
  const cfg = S.cfg;
  $("#admin-body").innerHTML = `
  <div class="two">
    <div class="panel"><h2>Metode Pembayaran</h2>
      ${cfg.payment_methods.map(m=>`<div style="border-top:1px solid var(--line);padding:14px 0">
        <label class="switch"><input type="checkbox" data-pm="${esc(m.code)}"
          ${m.is_active?"checked":""}> <b>${esc(m.name||m.code)}</b></label>
        <p class="small muted">${esc(m.description||"")}</p></div>`).join("")}
      <h2 style="margin-top:22px">Pembayaran Aplikasi</h2>
      <label class="switch" style="display:flex;margin-bottom:10px">
        <input type="checkbox" id="as-qris" ${cfg.app_qris_enabled?"checked":""}>
        QRIS untuk aplikasi</label>
      <label class="switch" style="display:flex">
        <input type="checkbox" id="as-transfer" ${cfg.app_transfer_enabled?"checked":""}>
        Transfer Bank untuk aplikasi</label>
      <p class="small muted" style="margin-top:10px">COD tidak pernah untuk aplikasi digital.</p>
      <h2 style="margin-top:22px">Gambar QRIS Statik</h2>
      ${cfg.qris_image_url?`<img class="qris-img" src="${esc(cfg.qris_image_url)}" alt="QRIS">`:""}
      <div class="field" style="margin-top:12px"><input id="as-qris-file" type="file" accept="image/*"></div>
      <button class="btn sm" id="as-qris-upload">Upload QRIS Baru</button>
    </div>
    <div>
      <div class="panel" style="margin-bottom:20px"><h2>Jasa Kirim</h2>
        ${cfg.shipping_methods.map(m=>`<div class="rowflex"
          style="border-top:1px solid var(--line);padding:12px 0">
          <label class="switch"><input type="checkbox" data-sm="${esc(m.id)}"
            ${m.is_active?"checked":""}> <b>${esc(m.name)}</b></label>
          <span class="muted small">${rp(m.cost)} · ±${num(m.eta_days)} hari</span>
        </div>`).join("")}
        <h2 style="margin-top:20px">Gratis Ongkir Minimal Belanja</h2>
        <label class="switch" style="display:flex;margin-bottom:12px">
          <input type="checkbox" id="as-fs-on" ${cfg.free_shipping_min_enabled?"checked":""}>
          Hidup (promo khusus user login)</label>
        <div class="field"><label>Minimal belanja (Rp)</label>
          <input id="as-fs-amount" type="number" min="0" value="${num(cfg.free_shipping_min_amount)}"></div>
        <button class="btn sm" id="as-fs-save">Simpan Gratis Ongkir</button>
      </div>
      <div class="panel"><h2>Rekening / E-Wallet Toko</h2>
        ${cfg.bank_accounts.map(b=>`<div class="rowflex"
          style="border-top:1px solid var(--line);padding:12px 0">
          <label class="switch"><input type="checkbox" data-bank="${esc(b.id)}"
            ${b.is_active?"checked":""}> <b>${esc(b.bank_name)}</b></label>
          <span class="muted small">${esc(b.account_number)} · ${esc(b.account_holder||"")}</span>
          <button class="btn sm danger right" data-bank-del="${esc(b.id)}">Hapus</button>
        </div>`).join("") || `<p class="muted">Belum ada rekening.</p>`}
        <div class="two" style="margin-top:16px">
          <div class="field"><label>Bank / e-wallet</label><input id="bk-name" placeholder="DANA"></div>
          <div class="field"><label>Nomor</label><input id="bk-num"></div>
          <div class="field"><label>Atas nama</label><input id="bk-holder"></div>
        </div>
        <button class="btn sm" id="bk-add">+ Tambah Rekening</button>
      </div>
    </div>
  </div>`;
  $$("[data-pm]").forEach(c=>c.onchange=async ()=>{
    const m = cfg.payment_methods.find(x=>x.code===c.dataset.pm);
    try{
      await api("POST", "/rest/v1/payment_methods",
        [{ code:m.code, name:m.name, description:m.description||"",
           is_active:c.checked, sort_order:num(m.sort_order), updated_at:"now" }],
        { headers:{ "Prefer":"resolution=merge-duplicates,return=minimal" } });
      m.is_active = c.checked; toast("Metode pembayaran disimpan");
    }catch(e){ toast("Error: " + e.message); c.checked = !c.checked; }
  });
  const saveAppPay = async ()=>{
    try{
      await api("POST", "/rest/v1/payment_settings",
        [{ key:"app_qris_enabled", value:$("#as-qris").checked?"true":"false" },
         { key:"app_transfer_enabled", value:$("#as-transfer").checked?"true":"false" }],
        { headers:{ "Prefer":"resolution=merge-duplicates,return=minimal" } });
      cfg.app_qris_enabled = $("#as-qris").checked;
      cfg.app_transfer_enabled = $("#as-transfer").checked;
      toast("Pembayaran aplikasi disimpan");
    }catch(e){ toast("Error: " + e.message); }
  };
  $("#as-qris").onchange = saveAppPay;
  $("#as-transfer").onchange = saveAppPay;
  $$("[data-sm]").forEach(c=>c.onchange=async ()=>{
    const m = cfg.shipping_methods.find(x=>x.id===c.dataset.sm);
    try{
      await api("POST", "/rest/v1/shipping_methods",
        [{ id:m.id, name:m.name, cost:num(m.cost), eta_days:num(m.eta_days),
           note:m.note||"", is_active:c.checked, sort_order:num(m.sort_order),
           updated_at:"now" }],
        { headers:{ "Prefer":"resolution=merge-duplicates,return=minimal" } });
      m.is_active = c.checked; toast("Jasa kirim disimpan");
    }catch(e){ toast("Error: " + e.message); c.checked = !c.checked; }
  });
  $("#as-fs-save").onclick = async ()=>{
    try{
      await api("POST", "/rest/v1/payment_settings",
        [{ key:"free_shipping_min_enabled", value:$("#as-fs-on").checked?"true":"false" },
         { key:"free_shipping_min_amount", value:String(Math.max(0,num($("#as-fs-amount").value))) }],
        { headers:{ "Prefer":"resolution=merge-duplicates,return=minimal" } });
      cfg.free_shipping_min_enabled = $("#as-fs-on").checked;
      cfg.free_shipping_min_amount = Math.max(0,num($("#as-fs-amount").value));
      toast("Gratis ongkir disimpan");
    }catch(e){ toast("Error: " + e.message); }
  };
  $("#as-qris-upload").onclick = async ()=>{
    const file = $("#as-qris-file").files[0];
    if (!file){ toast("Pilih gambar QRIS dulu"); return; }
    try{
      const path = `qris/qris-statik-${Date.now()}.jpg`;
      await api("POST", "/storage/v1/object/product-images/" + path, file,
        { headers:{ "x-upsert":"true", "Content-Type":file.type||"image/jpeg" } });
      const url = SERVER + "/storage/v1/object/public/product-images/" + path;
      await api("POST", "/rest/v1/payment_settings",
        [{ key:"qris_image_url", value:url }],
        { headers:{ "Prefer":"resolution=merge-duplicates,return=minimal" } });
      cfg.qris_image_url = url;
      toast("QRIS toko diperbarui"); viewAdmin("pengaturan");
    }catch(e){ toast("Error: " + e.message); }
  };
  $$("[data-bank]").forEach(c=>c.onchange=async ()=>{
    const b = cfg.bank_accounts.find(x=>x.id===c.dataset.bank);
    try{
      await api("POST", "/rest/v1/bank_accounts",
        [{ id:b.id, bank_name:b.bank_name, account_number:b.account_number,
           account_holder:b.account_holder||"", is_active:c.checked,
           sort_order:num(b.sort_order), updated_at:"now" }],
        { headers:{ "Prefer":"resolution=merge-duplicates,return=minimal" } });
      b.is_active = c.checked; toast("Rekening disimpan");
    }catch(e){ toast("Error: " + e.message); c.checked = !c.checked; }
  });
  $$("[data-bank-del]").forEach(b=>b.onclick=async ()=>{
    if (!confirm("Hapus rekening ini?")) return;
    try{
      await api("DELETE", `/rest/v1/bank_accounts?id=eq.${encodeURIComponent(b.dataset.bankDel)}`);
      toast("Rekening dihapus");
      await loadStore(); viewAdmin("pengaturan");
    }catch(e){ toast("Error: " + e.message); }
  });
  $("#bk-add").onclick = async ()=>{
    const name = $("#bk-name").value.trim(), number = $("#bk-num").value.trim();
    if (!name || !number){ toast("Isi bank/e-wallet dan nomornya"); return; }
    try{
      await api("POST", "/rest/v1/bank_accounts",
        [{ id:"bank-"+Date.now(), bank_name:name, account_number:number,
           account_holder:$("#bk-holder").value.trim(), is_active:true,
           sort_order:99, updated_at:"now" }],
        { headers:{ "Prefer":"resolution=merge-duplicates,return=minimal" } });
      toast("Rekening ditambah");
      await loadStore(); viewAdmin("pengaturan");
    }catch(e){ toast("Error: " + e.message); }
  };
}

/* ---------- router + PWA ---------- */
function router(){
  const hash = location.hash || "#/";
  const [pathPart, queryPart] = hash.slice(1).split("?");
  const params = new URLSearchParams(queryPart || "");
  const seg = pathPart.split("/").filter(Boolean);
  if (!S.loaded){
    $("#app").innerHTML = S.loadError
      ? `<div class="empty"><p class="err">Error: ${esc(S.loadError)}</p>
         <button class="btn" onclick="location.reload()">Coba Lagi</button></div>`
      : `<div class="loading">Memuat toko…</div>`;
    renderChrome();
    return;
  }
  if (seg.length === 0) viewHome();
  else if (seg[0] === "kategori") viewKategori(params);
  else if (seg[0] === "cari") viewKategori(params);
  else if (seg[0] === "produk") viewDetail(decodeURIComponent(seg[1] || ""));
  else if (seg[0] === "keranjang") viewCart();
  else if (seg[0] === "checkout") viewCheckout();
  else if (seg[0] === "pesanan") viewOrders();
  else if (seg[0] === "masuk") viewAuth(false);
  else if (seg[0] === "daftar") viewAuth(true);
  else if (seg[0] === "lupa") viewForgot();
  else if (seg[0] === "akun") viewAccount();
  else if (seg[0] === "chat") viewChat(seg[1] ? decodeURIComponent(seg[1]) : null);
  else if (seg[0] === "mitra") viewMitra();
  else if (seg[0] === "referral") viewReferral();
  else if (seg[0] === "admin") viewAdmin(seg[1] || "produk");
  else viewHome();
}
window.addEventListener("hashchange", router);
window.addEventListener("beforeinstallprompt", (e)=>{
  e.preventDefault();
  installPrompt = e;
  if (!installed()) renderChrome();
});
window.addEventListener("appinstalled", ()=>{
  installPrompt = null;
  toast("PASAR GELAP terinstall");
  renderChrome();
});
if ("serviceWorker" in navigator){
  window.addEventListener("load", ()=>{
    navigator.serviceWorker.register("sw.js").catch(()=>{});
  });
}
(async function init(){
  renderChrome();
  try{
    await loadStore();
    if (loggedIn()) await loadRole();
    refreshCartPrices(); saveCart();
    rpc("record_visitor", { p_phone:normalizePhone(S.session?.phone||""),
      p_kind:"web", p_visitor_key:S.visitorKey }).catch(()=>{});
  }catch(e){
    S.loadError = e.message;
  }
  router();
})();
