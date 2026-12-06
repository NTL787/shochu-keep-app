"use strict";
/* ボトルキープ期限帳 — 静的Webアプリ。データはlocalStorageのみ。外部送信なし。 */
const KEY = "shochu-keep-app:v1";
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- 日付ロジック ---------- */
const pad = n => String(n).padStart(2, "0");
const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const today = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()); };
const WD = "日月火水木金土";
const jp = s => { const d = parse(s); return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日(${WD[d.getDay()]})`; };
function addRule(dateStr, rule) {
  const d = parse(dateStr);
  if (rule.unit === "day") return fmt(new Date(d.getFullYear(), d.getMonth(), d.getDate() + rule.n));
  const first = new Date(d.getFullYear(), d.getMonth() + rule.n, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return fmt(new Date(first.getFullYear(), first.getMonth(), Math.min(d.getDate(), last)));
}
const daysLeft = expiry => Math.round((parse(expiry) - today()) / 86400000);
function ruleLabel(r) {
  if (r.unit === "day") return `${r.n}日`;
  return { 1: "1ヶ月", 3: "3ヶ月", 6: "半年", 12: "1年" }[r.n] || `${r.n}ヶ月`;
}
const sameRule = (a, b) => a.unit === b.unit && a.n === b.n;
const PRESETS = [1, 3, 6, 12].map(n => ({ unit: "month", n }));

/* ---------- データ ---------- */
let db = load();
/* 読み込み互換: 古いデータに無い項目を補う(既存の値は変更しない)。placeId は将来のPlaces API用(空文字=未設定) */
function normalizeDb(d) {
  if (Array.isArray(d.shops)) d.shops.forEach(s => { if (s && typeof s.placeId !== "string") s.placeId = ""; });
  /* 残量(%): 数値なら0〜100に収め、無ければ null(未設定)。名札の名前・写真: 無ければ空文字 */
  if (Array.isArray(d.keeps)) d.keeps.forEach(k => {
    if (!k || typeof k !== "object") return;
    k.remain = typeof k.remain === "number" && Number.isFinite(k.remain) ? Math.min(100, Math.max(0, Math.round(k.remain))) : null;
    if (typeof k.tagName !== "string") k.tagName = "";
    if (typeof k.tagPhoto !== "string") k.tagPhoto = "";
  });
  return d;
}
function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && d.shops && d.keeps) return normalizeDb(d); } catch (e) {}
  return { shops: [], keeps: [] };
}

/* ---------- テーマ(ライト/ダーク/システム) ----------
   保存先はバックアップJSONに含まれない別キー。head内のインラインスクリプトが同じ規則で先付けしている。 */
const THEME_KEY = "shochu-keep-app:theme";
const THEMES = [
  { id: "light", label: "ライトモード", desc: "明るくナチュラルな外観" },
  { id: "dark", label: "ダークモード", desc: "落ち着いた高級感のある外観" },
  { id: "system", label: "システムに合わせる", desc: "端末の外観設定に連動" }
];
const THEME_COLOR = { light: "#f7f1e1", dark: "#1c1b19" };
const darkQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
function themePref() {
  try { const t = localStorage.getItem(THEME_KEY); if (THEMES.some(x => x.id === t)) return t; } catch (e) {}
  return "system";
}
function applyTheme() {
  const pref = themePref();
  const dark = pref === "dark" || (pref === "system" && !!(darkQuery && darkQuery.matches));
  const name = dark ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", name);
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute("content", THEME_COLOR[name]);
}
function setThemePref(id) {
  try { localStorage.setItem(THEME_KEY, id); } catch (e) {}
  applyTheme();
}
if (darkQuery) { const on = () => applyTheme(); darkQuery.addEventListener ? darkQuery.addEventListener("change", on) : darkQuery.addListener(on); }
applyTheme();
const themeCard = () => `<div class="panel" id="themeCard"><h3>外観設定</h3><div class="themeopts" role="radiogroup" aria-label="外観">${THEMES.map(t =>
  `<button type="button" class="themeopt${themePref() === t.id ? " on" : ""}" role="radio" aria-checked="${themePref() === t.id}" data-theme-opt="${t.id}"><span class="dot"></span><span><b>${t.label}</b><span class="d">${t.desc}</span></span></button>`).join("")}</div></div>`;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); return true; }
  catch (e) { alert("保存できませんでした(端末の保存容量がいっぱいです)。写真を減らすか、不要な履歴を削除してください。"); return false; }
}
const shopOf = id => db.shops.find(s => s.id === id);
const expiryOf = k => {
  const shop = shopOf(k.shopId);
  return addRule(k.date, k.rule || (shop ? shop.rule : { unit: "month", n: 3 }));
};

/* ---------- 画面 ---------- */
let tab = "home", filter = "all", detailId = null, pendingFocus = null;
const view = $("#view"), topEl = $("#top");
const TABS = [
  { id: "home", label: "ホーム", icon: "home" },
  { id: "bottles", label: "ボトル", icon: "bottle" },
  { id: "shops", label: "お店", icon: "store" },
  { id: "map", label: "地図", icon: "pin" },
  { id: "settings", label: "設定", icon: "gear" }
];
let pageMaps = [];   /* 画面ごとに作る地図(画面切り替え時に破棄) */

const ICON = {
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A15 15 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  pin: '<path d="M12 21s-6.5-6-6.5-11a6.500 6.500 0 0 1 13 0c0 5-6.500 11-6.500 11z"/><circle cx="12" cy="10" r="2.300"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.500 6.500l4 4"/>',
  search: '<circle cx="11" cy="11" r="6.500"/><path d="M16 16l4.500 4.500"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21"/>',
  stop: '<rect x="6.500" y="6.500" width="11" height="11" rx="2" fill="currentColor"/>',
  camera: '<path d="M4 8h3l1.500-2.500h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.500"/>',
  image: '<rect x="3.500" y="4.500" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.600"/><path d="M4 18l5-5 4 4 3-3 4 4"/>',
  check: '<path d="M4.500 12.500l5 5L19.500 7"/>',
  undo: '<path d="M9 6L4 11l5 5"/><path d="M4.500 11H15a5 5 0 0 1 0 10h-3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  paste: '<rect x="6" y="5" width="12" height="16" rx="2"/><path d="M9 5V3.500h6V5M9 11h6M9 15h4"/>',
  home: '<path d="M4 11l8-7 8 7"/><path d="M6 9.500V20h12V9.500"/><path d="M10 20v-5.500h4V20"/>',
  bottle: '<path d="M10 2.500h4V6l1.500 2.500V19a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V8.500L10 6z"/><path d="M9 13h6M9 16.500h4"/>',
  store: '<path d="M4 9l1.500-5h13L20 9z"/><path d="M5 9v11h14V9"/><path d="M10 20v-5.500h4V20"/>',
  gear: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7.500"/><path d="M12 2.500v2.500M12 19v2.500M2.500 12H5M19 12h2.500"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  chev: '<path d="M9 5l7 7-7 7"/>',
  trash: '<path d="M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13"/>',
  cal: '<rect x="4" y="5.500" width="16" height="14.500" rx="2"/><path d="M4 10h16M8.500 3.500v4M15.500 3.500v4"/>',
  tag: '<path d="M3.500 12.500v-8h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.300"/>',
  alert: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500V12l3 2"/>'
};
const ic = (n, c = "ic") => `<svg class="${c}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;
/* 期限の色はCSS変数(テーマで切り替わる)を参照する */
const BCOL = { ok: "var(--c-ok)", warn: "var(--c-warn)", soon: "var(--c-soon)", bad: "var(--c-bad)", gray: "var(--c-gray)" };
const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || "#c4673f";
const bottleSvg = (col, cls = "bico") => `<svg class="${cls}" viewBox="0 0 34 52" fill="none" style="stroke:${col}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M13 2h8v6l.5 1.500C26 13 29 17 29 22v24a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V22c0-5 3-9 7.500-12.500L13 8z"/><rect x="9" y="27" width="16" height="14" rx="1.500" style="fill:${col}" fill-opacity=".12"/><path d="M12.500 32h9M12.500 36h6"/></svg>`;
const emptyArt = () => `<img class="emptyimg" src="images/empty-glass-bottle-tag.jpg" alt="空のグラスと名札">`;
const CATCH = `<div class="catch"><span>お気に入りの“ボトル”を、</span><span>うっかり期限切れにしない。</span></div>`;

/* 期限まわりの表示 */
const tone = d => d < 0 ? "bad" : d <= 7 ? "soon" : d <= 30 ? "warn" : "ok";
const dayText = d => d < 0 ? `期限切れ${-d}日` : d === 0 ? "今日まで" : `あと${d}日`;
const NEAR_DAYS = 7;   /* 「期限間近」= 7日以内(期限切れを含む)。地図の凡例と同じ基準 */
const activeItems = () => db.keeps.filter(k => !k.done).map(k => { const exp = expiryOf(k); return { k, exp, d: daysLeft(exp) }; })
  .sort((a, b) => a.exp.localeCompare(b.exp) || a.k.date.localeCompare(b.k.date));
const doneItems = () => db.keeps.filter(k => k.done).sort((a, b) => (b.doneAt || "").localeCompare(a.doneAt || ""));
const hasRemain = k => typeof k.remain === "number" && Number.isFinite(k.remain);
const bottleName = k => esc(k.name) || (k.kind === "photo" ? "(ラベル写真)" : "(名前なし)");
const shopName = k => { const s = shopOf(k.shopId); return esc(s ? s.name : "(店不明)"); };

function thumbHtml(k, t) {
  return k.kind === "photo" && k.photo
    ? `<img class="rthumb" src="${esc(k.photo)}" alt="ボトルのラベル写真">`
    : `<span class="rthumb ico">${bottleSvg(BCOL[t] || BCOL.gray)}</span>`;
}
function remainHtml(k, withLabel = true) {
  if (!hasRemain(k)) return withLabel ? `<span class="rrem none">残量 未設定</span>` : "";
  const p = k.remain;
  return `<span class="rrem"><span class="rbar${p <= 20 ? " low" : ""}" role="img" aria-label="残量 約${p}%"><i style="width:${p}%"></i></span>${withLabel ? `<span class="rpct">残り約${p}%</span>` : ""}</span>`;
}
/* ボトルの行(一覧・ホーム共通)。compact=ホーム用(残量バー無し) */
function bottleRow(k, compact) {
  const done = !!k.done, d = done ? 0 : daysLeft(expiryOf(k)), t = done ? "gray" : tone(d);
  return `<button class="brow${compact ? " compact" : ""}" data-id="${k.id}" type="button">${thumbHtml(k, t)}
    <span class="rbody"><span class="rtop"><b class="rname">${bottleName(k)}</b><span class="badge ${t}">${done ? "飲みきり済" : dayText(d)}</span></span>
    <span class="rshop">${shopName(k)}</span>${compact ? "" : remainHtml(k)}</span>${compact ? `<span class="chev">${ic("chev")}</span>` : ""}</button>`;
}

function setTop(o) {
  if (o.home) {
    topEl.className = "top home";
    topEl.innerHTML = `<img class="hero" src="images/shochu-bottle-izakaya-header.jpg" alt="">
      <div class="toptxt"><div class="brand"><svg class="logo" viewBox="0 0 34 52" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M13 2h8v6l.5 1.5C26 13 29 17 29 22v24a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V22c0-5 3-9 7.500-12.500L13 8z"/><path d="M12.500 32h9M12.500 36h6"/></svg>
      <h1>BottleKeep<small>ボトルキープ</small></h1></div></div>`;
    return;
  }
  topEl.className = "top bar";
  topEl.innerHTML = `<div class="barin">${o.back ? `<button class="ibtn" id="tBack" type="button" aria-label="戻る">${ic("back")}</button>` : `<span class="ibtn ph"></span>`}
    <h1 class="bart">${o.title}</h1><span class="bara">${o.action || `<span class="ibtn ph"></span>`}</span></div>`;
}

function render() {
  pageMaps.forEach(m => { try { m.remove(); } catch (_) {} }); pageMaps = []; shopsMap = null; shopMarkers = {};
  if (detailId && !db.keeps.some(k => k.id === detailId)) detailId = null;
  $("#nav").querySelectorAll("button").forEach(b => { const on = b.dataset.tab === tab; b.classList.toggle("on", on); b.setAttribute("aria-current", on ? "page" : "false"); });
  if (tab === "home") renderHome();
  else if (tab === "bottles") detailId ? renderDetail(db.keeps.find(k => k.id === detailId)) : renderBottles();
  else if (tab === "shops") renderShops();
  else if (tab === "map") renderMapTab();
  else renderSettings();
  if (pendingFocus) { const id = pendingFocus; pendingFocus = null; focusShop(id); }
}
function go(t, opts = {}) {
  tab = t; detailId = opts.detail || null;
  if (opts.filter) filter = opts.filter;
  render(); window.scrollTo(0, 0);
}

/* ホーム */
function renderHome() {
  setTop({ home: true });
  const items = activeItems(), near = items.filter(i => i.d <= NEAR_DAYS).length;
  const ev = [];
  db.keeps.forEach(k => { if (k.date) ev.push({ k, date: k.date, kind: "keep" }); if (k.done && k.doneAt) ev.push({ k, date: k.doneAt, kind: "done" }); });
  ev.sort((a, b) => b.date.localeCompare(a.date) || (a.kind === "done" ? -1 : 1));
  const md = s => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}`; };
  view.innerHTML = `<section class="greet"><h2>おかえりなさい</h2><p>ボトルの様子をチェックしましょう</p></section>
    <div class="stats">
      <button class="stat" data-go="bottles" data-filter="all" type="button">${ic("bottle")}<small>キープ中</small><b>${items.length}<span>本</span></b></button>
      <button class="stat warnc" data-go="bottles" data-filter="near" type="button">${ic("alert")}<small>期限間近</small><b>${near}<span>本</span></b></button>
      <button class="stat" data-go="shops" type="button">${ic("store")}<small>登録店舗</small><b>${db.shops.length}<span>軒</span></b></button>
    </div>
    ${db.keeps.length ? "" : `<div class="empty">${emptyArt()}<b>キープ中のボトルはありません。</b><br>${db.shops.length ? "下の「新規登録」から追加しましょう。" : "まずは「お店」でお店を登録してから、<br>ボトルを追加しましょう。"}</div>`}
    ${items.length ? `<h3 class="sech">まもなく期限のボトル</h3><div class="blist">${items.slice(0, 3).map(i => bottleRow(i.k, true)).join("")}</div>` : ""}
    ${ev.length ? `<div class="sechrow"><h3 class="sech">最近の記録</h3><button class="link" data-go="bottles" data-filter="all" type="button">すべて見る</button></div>
      <div class="blist">${ev.slice(0, 4).map(e => `<button class="rec" data-id="${e.k.id}" type="button"><span class="rdot ${e.kind}"></span><span class="rbody"><b class="rname">${bottleName(e.k)}</b><span class="rshop">${shopName(e.k)} ・ ${e.kind === "done" ? "飲みきりました" : "キープしました"}</span></span><span class="rdate">${md(e.date)}</span></button>`).join("")}</div>` : ""}
    ${CATCH}
    <button class="btn main block newbtn" id="newKeep" type="button">${ic("plus")}新規登録</button>`;
}

/* ボトル一覧 */
function renderBottles() {
  setTop({ title: "ボトル一覧", action: `<button class="ibtn add" id="addKeep" type="button" aria-label="ボトルを追加">${ic("plus")}</button>` });
  const items = activeItems(), near = items.filter(i => i.d <= NEAR_DAYS), done = doneItems();
  const chips = [["all", `すべて (${items.length})`], ["near", `期限間近 (${near.length})`], ["done", `飲みきり済 (${done.length})`]];
  const list = filter === "done" ? done.map(k => bottleRow(k)) : (filter === "near" ? near : items).map(i => bottleRow(i.k));
  const emptyMsg = filter === "done" ? "飲みきったボトルはまだありません。" : filter === "near" ? "期限間近のボトルはありません。" : "キープ中のボトルはありません。";
  view.innerHTML = `<div class="fchips" role="tablist" aria-label="絞り込み">${chips.map(([id, l]) => `<button type="button" role="tab" class="fchip${filter === id ? " on" : ""}" aria-selected="${filter === id}" data-filter="${id}">${l}</button>`).join("")}</div>` +
    (list.length ? `<div class="blist">${list.join("")}</div>`
      : `<div class="empty">${emptyArt()}<b>${emptyMsg}</b>${filter === "all" ? `<br>${db.shops.length ? "右上の「＋」から追加しましょう。" : "まずは「お店」でお店を登録してから、<br>ボトルを追加しましょう。"}` : ""}</div>`);
}

/* ボトル詳細 */
function renderDetail(k) {
  const shop = shopOf(k.shopId), exp = expiryOf(k), n = daysLeft(exp), t = k.done ? "gray" : tone(n);
  const rl = k.rule ? `${ruleLabel(k.rule)}(このキープだけ)` : shop ? `${ruleLabel(shop.rule)}(店の設定)` : "";
  setTop({ title: "ボトル詳細", back: true, action: `<button class="ibtn" id="dEdit" type="button" aria-label="編集">${ic("edit")}</button>` });
  const photo = k.kind === "photo" && k.photo;
  view.innerHTML = `<div class="dhero${photo ? " has" : ""}">${photo ? `<img src="${esc(k.photo)}" alt="ボトルのラベル写真">` : bottleSvg(BCOL[t] || BCOL.gray, "dbig")}
      <div class="dtxt"><h2>${bottleName(k)}</h2><p>${shopName(k)}</p></div></div>
    <div class="dcard">
      <div class="drow"><div class="dh">${ic("bottle", "ic sm")}残量<b>${hasRemain(k) ? `約${k.remain}%` : "未設定"}</b></div>${hasRemain(k) ? remainHtml(k, false) : ""}</div>
      <div class="drow"><div class="dh">${ic("cal", "ic sm")}${k.done ? "状態" : "キープ期限"}</div>
        <div class="dv">${k.done ? `飲みきり済${k.doneAt ? `(${jp(k.doneAt)})` : ""}` : `${jp(exp)} <span class="dtone ${t}">(${dayText(n)})</span>`}</div></div>
      <div class="drow"><div class="dh">${ic("alert", "ic sm")}キープした日 / 期限のルール</div><div class="dv">${jp(k.date)} ／ ${esc(rl)}</div></div>
      ${k.memo ? `<div class="drow"><div class="dh">${ic("edit", "ic sm")}メモ</div><div class="dv pre">${esc(k.memo)}</div></div>` : ""}
      <div class="drow"><div class="dh">${ic("tag", "ic sm")}名札</div>
        ${k.tagName || k.tagPhoto ? `<div class="tagbox">${k.tagPhoto ? `<img class="tagimg" src="${esc(k.tagPhoto)}" alt="名札の写真">` : ""}<div class="dv">${k.tagName ? esc(k.tagName) : `<span class="mut">(名前なし)</span>`}</div></div>` : `<div class="dv mut">未設定</div>`}</div>
      ${shop ? `<div class="drow"><div class="dh">${ic("store", "ic sm")}お店</div><div class="dv"><b>${esc(shop.name)}</b>${shop.addr ? `<br>${esc(shop.addr)}` : ""}${shop.tel ? `<br>${esc(shop.tel)}` : ""}</div></div>` : ""}
    </div>
    ${hasPos(shop) ? `<div id="dmap" class="map" role="application" aria-label="お店の地図"></div>` : ""}
    <div class="row">${shop ? shopLinks(shop) : ""}</div>
    <div class="row">${k.done
      ? `<button class="btn main block" id="undo" type="button">${ic("undo")}キープ中に戻す</button>`
      : `<button class="btn main block" id="fin" type="button">${ic("check")}飲みきりにする</button>`}</div>
    <div class="row"><button class="btn" id="ed" type="button">${ic("edit")}編集</button><button class="btn danger" id="dDel" type="button">${ic("trash")}削除</button></div>`;
  if (hasPos(shop)) {
    const dm = makeMap($("#dmap"), [shop.lat, shop.lng], 16); pageMaps.push(dm);
    L.marker([shop.lat, shop.lng], { title: shop.name, icon: pinIcon(pinTone(shop.id)) }).addTo(dm).bindPopup(popupHtml(shop)).openPopup();
    setTimeout(() => dm.invalidateSize(), 0);
  }
  const fin = $("#fin"), undo = $("#undo");
  if (fin) fin.onclick = () => { k.done = true; k.doneAt = fmt(today()); save(); render(); };
  if (undo) undo.onclick = () => { k.done = false; delete k.doneAt; save(); render(); };
  const edit = () => keepForm(k);
  $("#ed").onclick = edit; $("#dEdit").onclick = edit;
  $("#dDel").onclick = () => {
    if (confirm("このキープを完全に削除しますか?(履歴にも残りません)")) { db.keeps = db.keeps.filter(x => x !== k); save(); go("bottles"); }
  };
}

/* 地図(Leaflet + OpenStreetMap。APIキー不要) */
const TILE_URL = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const JP_CENTER = [36.2, 138.2];
const hasPos = s => s && Number.isFinite(s.lat) && Number.isFinite(s.lng);
function makeMap(el, center, zoom) {
  const m = L.map(el, { zoomControl: true, attributionControl: true }).setView(center, zoom);
  L.tileLayer(TILE_URL, { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(m);
  return m;
}
const popupHtml = s => `<b>${esc(s.name)}</b>${s.addr ? `<br>${esc(s.addr)}` : ""}`;
const PINCOL = { soon: "var(--c-soon)", warn: "var(--c-warn)", ok: "var(--c-ok)", none: "var(--c-none)" };
function pinTone(shopId) {
  const ds = db.keeps.filter(k => !k.done && k.shopId === shopId).map(k => daysLeft(expiryOf(k)));
  if (!ds.length) return "none";
  const d = Math.min(...ds);
  return d <= 7 ? "soon" : d <= 30 ? "warn" : "ok";
}
const pinIcon = tone => L.divIcon({ className: "bkpin", iconSize: [30, 40], iconAnchor: [15, 38], popupAnchor: [0, -34],
  html: `<svg viewBox="0 0 30 40" width="30" height="40"><path d="M15 38C15 38 3 25 3 14.500a12 12 0 0 1 24 0C27 25 15 38 15 38z" style="fill:${PINCOL[tone]}" stroke="#fffaf0" stroke-width="2"/><circle cx="15" cy="14.500" r="4.500" fill="#fffaf0"/></svg>` });
let shopsMap = null, shopMarkers = {};

function shopLinks(s) {
  return s.tel ? `<a class="btn" href="tel:${esc(s.tel.replace(/[^\d+]/g, ""))}">${ic("phone")}電話する</a>` : "";
}
function shopStats(id) {
  const ds = db.keeps.filter(k => !k.done && k.shopId === id).map(k => daysLeft(expiryOf(k)));
  return { n: ds.length, min: ds.length ? Math.min(...ds) : null };
}
const shopSummary = id => { const st = shopStats(id); return st.n ? `キープ ${st.n}本 ・ 直近の期限 <span class="dtone ${tone(st.min)}">${dayText(st.min)}</span>` : `<span class="mut">キープ中のボトルはありません</span>`; };

/* お店 */
function renderShops() {
  setTop({ title: "お店" });
  view.innerHTML = `<button class="btn main block" id="addShop" type="button">${ic("plus")}お店を追加</button><div style="height:12px"></div>` +
    (db.shops.length ? db.shops.map(s => `<div class="shopcard"><div class="sctop"><span class="sthumb">${ic("store")}</span>
      <div class="scbody"><h3>${esc(s.name)}</h3>${s.addr ? `<p class="scaddr">${esc(s.addr)}</p>` : ""}<p class="scsum">${shopSummary(s.id)}</p>
      <p class="scrule">キープ期限: ${ruleLabel(s.rule)}${s.tel ? ` ・ ${esc(s.tel)}` : ""}</p></div></div>
      <div class="row">${hasPos(s) ? `<button class="btn" data-focus-shop="${s.id}" type="button">${ic("pin")}地図で見る</button>` : `<button class="btn" data-edit-shop="${s.id}" type="button">${ic("pin")}位置を登録</button>`}${shopLinks(s)}${hasPos(s) ? `<button class="btn" data-edit-shop="${s.id}" type="button">${ic("edit")}編集</button>` : ""}</div></div>`).join("")
      : `<div class="empty">${emptyArt()}<b>お店が未登録です。</b><br>上の「お店を追加」から、よく行くお店を登録しましょう。</div>`);
}

/* 地図 */
function renderMapTab() {
  setTop({ title: "お店の地図" });
  if (!db.shops.length) { view.innerHTML = `<div class="empty">${emptyArt()}<b>お店が未登録です。</b><br>登録したお店が、ここにピンで表示されます。<br><br><button class="btn main" data-go="shops" type="button">お店を追加する</button></div>`; return; }
  const pinned = db.shops.filter(hasPos);
  view.innerHTML = `<div class="mapbox"><div id="shopsMap" class="map big" role="application" aria-label="登録したお店の地図"></div>
      <div class="legend"><span><i style="background:var(--c-soon)"></i>7日以内</span><span><i style="background:var(--c-warn)"></i>8〜30日</span><span><i style="background:var(--c-ok)"></i>31日以上</span><span><i style="background:var(--c-none)"></i>キープなし</span></div></div>
    <div id="mapinfo" class="mapinfo"><p class="hint">${pinned.length ? `ピンをタップするとお店の情報が出ます(${pinned.length}店を表示中)。` : "位置を登録したお店が、ここにピンで表示されます。「お店」から位置を登録できます。"}</p></div>`;
  shopsMap = makeMap($("#shopsMap"), JP_CENTER, 5); pageMaps.push(shopsMap);
  pinned.forEach(s => { shopMarkers[s.id] = L.marker([s.lat, s.lng], { title: s.name, icon: pinIcon(pinTone(s.id)) }).addTo(shopsMap).bindPopup(popupHtml(s)).on("click", () => showMapInfo(s.id)); });
  if (pinned.length === 1) shopsMap.setView([pinned[0].lat, pinned[0].lng], 16);
  else if (pinned.length) shopsMap.fitBounds(L.latLngBounds(pinned.map(s => [s.lat, s.lng])), { padding: [30, 30], maxZoom: 16 });
}
function showMapInfo(id) {
  const s = shopOf(id), box = $("#mapinfo"); if (!s || !box) return;
  box.innerHTML = `<div class="shopcard"><div class="sctop"><span class="sthumb">${ic("store")}</span><div class="scbody"><h3>${esc(s.name)}</h3>${s.addr ? `<p class="scaddr">${esc(s.addr)}</p>` : ""}<p class="scsum">${shopSummary(s.id)}</p></div></div>
    <div class="row">${shopLinks(s)}<button class="btn" data-edit-shop="${s.id}" type="button">${ic("edit")}編集</button></div></div>`;
}
function focusShop(id) {
  const s = shopOf(id), mk = shopMarkers[id]; if (!shopsMap || !mk) return;
  shopsMap.setView([s.lat, s.lng], 17); mk.openPopup(); showMapInfo(id);
}

/* 設定 */
function renderSettings() {
  setTop({ title: "設定" });
  view.innerHTML = themeCard() + `<div class="panel"><h3>バックアップ</h3><p class="hint">データはこの端末のブラウザ内だけに保存されます。機種変更などの前に書き出しておくと安心です。</p>
      <div class="row"><button class="btn" id="exp" type="button">書き出し</button><button class="btn" id="imp" type="button">読み込み</button></div></div>`;
}
/* ---------- シート(ダイアログ) ---------- */
function sheet(html) {
  const ov = document.createElement("div");
  ov.className = "ov";
  ov.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  ov.addEventListener("click", e => { if (e.target === ov) ov.remove(); });
  ov.querySelectorAll("[data-close]").forEach(b => b.onclick = () => ov.remove());
  document.documentElement.classList.add("locked");
  const origRemove = ov.remove.bind(ov);
  ov.remove = () => { stopAllMics(); document.documentElement.classList.remove("locked"); origRemove(); };
  document.body.appendChild(ov);
  ov.querySelector(".sheet").scrollTop = 0;
  return ov;
}


/* ---------- 音声入力 ----------
   開始: マイクボタンをタップ → ボタンが赤く脈打つ停止アイコンに変わり、欄の下に「聞き取り中…タップで終了」バーと残り秒数が出る。
   終了: 同じボタンをもう一度タップ / 無音で自動終了 / 上限(MIC_MAX秒)で自動終了 / 画面を閉じる・隠す。
   中間結果はその場で入力欄に表示する。終了・エラー時は finish() で必ず表示を元に戻す。 */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const MIC_MAX = 15;
const MIC_ERR = {
  "not-allowed": "マイクの使用が許可されていません。Safariの設定でマイクを許可するか、Safariで開き直してください。",
  "service-not-allowed": "音声認識が使えません。iPhoneの「設定 > 一般 > キーボード > 音声入力」がオフの可能性があります。オンにしてから試してください。",
  "network": "音声認識には通信が必要です。電波の良いところで試してください。",
  "no-speech": "声が聞き取れませんでした。もう一度、マイクの近くで話してください。",
  "audio-capture": "マイクが使えませんでした。他のアプリがマイクを使っていないか確認してください。"
};
const micBtn = id => SR ? `<button class="mic" type="button" data-mic="${id}" aria-label="音声入力を開始" aria-pressed="false">${ic("mic")}</button>` : "";
let activeMic = null;   /* 今録音中のもの { btn, stop }。同時に録音するのは1つだけ */
function stopAllMics() { if (activeMic) activeMic.stop(); }
function wireMic(root) {
  root.querySelectorAll("[data-mic]").forEach(b => b.onclick = () => {
    if (activeMic && activeMic.btn === b) { activeMic.stop(); return; }   /* 録音中に再タップ = 終了 */
    stopAllMics();
    startMic(b, root.querySelector("#" + b.dataset.mic));
  });
}
function startMic(b, el) {
  if (!el) return;
  const inp = b.closest(".inp") || b.parentElement;
  const prev = inp.nextElementSibling; if (prev && prev.classList.contains("micbar")) prev.remove();
  const bar = document.createElement("div"); bar.className = "micbar"; bar.setAttribute("role", "status"); inp.after(bar);
  const base = el.value;
  let left = MIC_MAX, finished = false, stopping = false, heard = false, note = "", tick = 0, guard = 0, hard = 0;
  const idle = () => {   /* ボタンと欄を録音前の見た目へ戻す(何度呼んでも安全) */
    b.classList.remove("rec"); b.setAttribute("aria-pressed", "false"); b.setAttribute("aria-label", "音声入力を開始"); b.innerHTML = ic("mic");
    el.classList.remove("listening");
  };
  const finish = (msg, isErr) => {
    if (finished) return; finished = true;
    clearInterval(tick); clearTimeout(guard); clearTimeout(hard);
    if (activeMic && activeMic.btn === b) activeMic = null;
    idle();
    if (msg) { bar.className = "micbar " + (isErr ? "err" : "info"); bar.textContent = msg; setTimeout(() => bar.remove(), isErr ? 9000 : 4000); }
    else bar.remove();
  };
  const stop = () => {
    if (finished || stopping) return; stopping = true;
    idle(); bar.className = "micbar info"; bar.textContent = "文字にしています…";
    try { r.stop(); } catch (_) {}
    hard = setTimeout(() => { try { r.abort(); } catch (_) {} finish(note); }, 1500);   /* onend が来なくても必ず戻す */
  };
  const showCount = () => { bar.innerHTML = `<span class="micdot"></span><b>聞き取り中…</b> <span class="micgo">もう一度マイクをタップで終了</span><span class="miccount">あと${left}秒</span>`; };
  const startTick = () => {
    if (tick) return;
    tick = setInterval(() => { left--; if (left <= 0) { note = `${MIC_MAX}秒たったので自動で終了しました。`; stop(); } else if (!stopping) showCount(); }, 1000);
  };
  const r = new SR(); r.lang = "ja-JP"; r.interimResults = true; r.continuous = false; r.maxAlternatives = 1;
  r.onstart = startTick; r.onaudiostart = startTick;
  r.onresult = e => {   /* 確定済み+途中の結果を、録音開始前の文字の後ろにその場で反映 */
    let t = ""; heard = true;
    for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript;
    el.value = base && t ? base + " " + t : base || t;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  r.onerror = e => { if (e.error === "aborted") finish(note); else finish(MIC_ERR[e.error] || ("音声認識ができませんでした(" + e.error + ")。Safariで開き直すと動くことがあります。"), true); };
  r.onend = () => finish(note || (heard || stopping ? "" : MIC_ERR["no-speech"]), !note && !heard && !stopping);
  b.classList.add("rec"); b.setAttribute("aria-pressed", "true"); b.setAttribute("aria-label", "音声入力を終了"); b.innerHTML = ic("stop");
  el.classList.add("listening"); showCount();
  activeMic = { btn: b, stop };
  guard = setTimeout(() => { note = "時間がかかったため終了しました。"; stop(); }, (MIC_MAX + 15) * 1000);   /* 開始できないまま居座る場合の保険 */
  try { r.start(); } catch (_) { finish("音声入力を開始できませんでした。少し待ってからもう一度タップしてください。", true); }
}
document.addEventListener("visibilitychange", () => { if (document.hidden) stopAllMics(); });
const field = (id, label, tag, extra = "") =>
  `<label class="f" for="${id}">${label}</label><div class="inp">${tag === "textarea" ? `<textarea id="${id}" ${extra}></textarea>` : `<input id="${id}" type="${tag}" ${extra}>`}${tag === "text" || tag === "textarea" ? micBtn(id) : ""}</div>`;

/* 期限ルール選択チップ */
function ruleChips(sel, withShop, shopRule) {
  const chips = [];
  if (withShop) chips.push(`<button type="button" class="chip ${sel.mode === "shop" ? "on" : ""}" data-r="shop">店の設定(${ruleLabel(shopRule)})</button>`);
  PRESETS.forEach(p => chips.push(`<button type="button" class="chip ${sel.mode === "rule" && sameRule(sel.rule, p) ? "on" : ""}" data-r="${p.n}">${ruleLabel(p)}</button>`));
  chips.push(`<button type="button" class="chip ${sel.mode === "rule" && sel.rule.unit === "day" ? "on" : ""}" data-r="day">日数を指定</button>`);
  return chips.join("");
}

/* 店フォーム(店名検索 → 候補を選ぶ / 地図タップでピン → 保存) */
const NOMI = "https://nominatim.openstreetmap.org";
function jpAddress(r) {
  const parts = String(r.display_name || "").split(", ").map(x => x.trim()).filter(Boolean);
  if (parts[parts.length - 1] === "日本") parts.pop();
  if (parts.length && parts[0] === r.name) parts.shift();
  let zip = "";
  const rest = parts.reverse().filter(p => /^\d{3}-?\d{4}$/.test(p) ? (zip = "〒" + p, false) : true);
  return (zip ? zip + " " : "") + rest.join("");
}
async function nomi(path) {
  const res = await fetch(NOMI + path + "&format=jsonv2&accept-language=ja");
  if (!res.ok) throw new Error(res.status);
  return res.json();
}

/* ---------- 地図の検索まわり(将来 Places API 等に差し替える場合は、この3関数だけ置き換える) ----------
   検索結果は共通形 { name, addr, lat, lng, placeId } で返す。APIキー不要のものだけを使う。 */
/* 店名検索(現在: Nominatim) */
async function searchPlaces(q) {
  const list = await nomi(`/search?q=${encodeURIComponent(q)}&limit=8&countrycodes=jp`);
  return list.map(r => ({ name: r.name || String(r.display_name || "").split(", ")[0], addr: jpAddress(r), lat: +r.lat, lng: +r.lon, placeId: "" }));
}
/* 座標から住所を引く(現在: Nominatim reverse)。見つからなければ null */
async function reversePlace(lat, lng) {
  const r = await nomi(`/reverse?lat=${lat}&lon=${lng}&zoom=18`);
  return !r || r.error ? null : { name: r.name || "", addr: jpAddress(r) };
}
/* GoogleマップのURLから店名と座標を取り出す(通信なし)。
   成功: { ok:true, name, lat, lng } / 失敗: { ok:false, reason:"empty"|"short"|"invalid"|"nocoord" }
   対応: /maps/place/<店名>/@lat,lng… 、/maps/@lat,lng… 、data= 内の !3dlat!4dlng 、?q=lat,lng / ?ll=lat,lng */
function parseGoogleMapsUrl(text) {
  text = String(text || "").trim();
  if (!text) return { ok: false, reason: "empty" };
  let m = text.match(/https?:\/\/[^\s<>"']+/i);
  let raw = m ? m[0] : /^(www\.|maps\.)?(google\.[a-z.]+|goo\.gl|maps\.app\.goo\.gl)\//i.test(text) ? "https://" + text.split(/\s/)[0] : "";
  let u; try { u = new URL(raw); } catch (_) { return { ok: false, reason: "invalid" }; }
  const host = u.hostname.toLowerCase();
  if (host === "maps.app.goo.gl" || host === "goo.gl" || host === "g.co") return { ok: false, reason: "short" };
  const isGoogle = /(^|\.)google\.[a-z.]+$/.test(host);
  if (!isGoogle || !(u.pathname.startsWith("/maps") || host.startsWith("maps."))) return { ok: false, reason: "invalid" };
  const NUM = "(-?\\d{1,3}(?:\\.\\d+)?)";
  const href = u.pathname + u.search;
  let lat, lng;
  const d3 = [...href.matchAll(new RegExp("!3d" + NUM + "!4d" + NUM, "g"))].pop();   /* 場所そのもののピン(最優先) */
  const at = href.match(new RegExp("@" + NUM + "," + NUM));                          /* 画面の中心 */
  const q = (u.searchParams.get("q") || u.searchParams.get("ll") || "").match(new RegExp("^\\s*" + NUM + "\\s*,\\s*" + NUM + "\\s*$"));
  const hit = d3 || at || q;
  if (hit) { lat = parseFloat(hit[1]); lng = parseFloat(hit[2]); }
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return { ok: false, reason: "nocoord" };
  let name = "";
  const pm = u.pathname.match(/\/maps\/place\/([^/]+)/);
  if (pm) {
    try { name = decodeURIComponent(pm[1].replace(/\+/g, " ")).trim(); } catch (_) { name = pm[1].replace(/\+/g, " ").trim(); }
    if (new RegExp("^" + NUM + "\\s*,\\s*" + NUM + "$").test(name)) name = "";   /* 座標だけのplace指定は店名ではない */
  }
  return { ok: true, name, lat, lng };
}
/* ---------- プラスコード(Open Location Code)の復号。公開仕様どおり・通信なし・APIキー不要 ---------- */
const OLC_ALPHA = "23456789CFGHJMPQRVWX";
/* 完全なコード(+の前が8文字)を中心座標に復号。不正なら null */
function olcDecodeFull(code) {
  const m = String(code).toUpperCase().match(/^([0-9A-Z]{8})\+([0-9A-Z]*)$/);
  if (!m) return null;
  const d = [...m[1] + m[2]].slice(0, 15).map(c => OLC_ALPHA.indexOf(c));   /* 0埋め(精度を落とした形)は対象外 */
  if (d.some(i => i < 0) || d[0] > 8 || d[1] > 17) return null;
  const pairLen = Math.min(d.length, 10);
  if (pairLen % 2) return null;
  let lat = -90, lng = -180, size = 20;
  for (let i = 0; i < pairLen; i += 2) { lat += d[i] * size; lng += d[i + 1] * size; if (i + 2 < pairLen) size /= 20; }
  let latSize = size, lngSize = size;
  for (let i = 10; i < d.length; i++) { latSize /= 5; lngSize /= 4; lat += Math.floor(d[i] / 4) * latSize; lng += (d[i] % 4) * lngSize; }
  return { lat: lat + latSize / 2, lng: lng + lngSize / 2 };
}
/* 短縮コード(+の前が2/4/6文字)を、参照地点に最も近い完全コードの座標へ復号。不正なら null */
function olcDecodeShort(code, ref) {
  const m = String(code).toUpperCase().match(/^([0-9A-Z]{0,8})\+([0-9A-Z]*)$/);
  if (!m || m[1].length % 2 || /0/.test(m[1] + m[2])) return null;
  if (m[1].length === 8) return olcDecodeFull(code);   /* 完全コードはそのまま */
  const pad = 8 - m[1].length, res = Math.pow(20, 2 - pad / 2), edge = res / 2;
  /* 参照地点の先頭の桁を使う(格子は緯度-90・経度-180が起点なので、先に切り捨てず桁だけ取り出す) */
  const la = Math.min(Math.floor((Math.min(Math.max(ref.lat, -90), 90) + 90) * 400 + 1e-6), 180 * 400 - 1), ln = Math.floor((((ref.lng + 180) % 360) + 360) % 360 * 400 + 1e-6);
  let p = "";
  for (let i = 3; i >= 0; i--) p += OLC_ALPHA[Math.floor(la / Math.pow(20, i)) % 20] + OLC_ALPHA[Math.floor(ln / Math.pow(20, i)) % 20];
  const a = olcDecodeFull(p.slice(0, pad) + m[1] + "+" + m[2]);
  if (!a) return null;
  let { lat, lng } = a;
  if (lat - ref.lat > edge && lat - res >= -90) lat -= res; else if (lat - ref.lat < -edge && lat + res <= 90) lat += res;
  if (lng - ref.lng > edge) lng -= res; else if (lng - ref.lng < -edge) lng += res;
  return { lat, lng: ((lng + 540) % 360) - 180 };
}
/* 貼り付けテキストの自動判別。
   { ok:true, type:"url", name, lat, lng } / { ok:true, type:"latlng", lat, lng }
   / { ok:true, type:"plus", full:boolean, code, place, lat?, lng? } (短縮は place か参照地点が要る)
   / { ok:false, reason } */
function parseMapInput(text) {
  const t = String(text || "").normalize("NFKC").trim();
  if (!t) return { ok: false, reason: "empty" };
  if (/https?:\/\/|^(www\.|maps\.)?(google\.[a-z.]+|goo\.gl|maps\.app\.goo\.gl)\//i.test(t)) {
    const r = parseGoogleMapsUrl(t);
    return r.ok ? { ...r, type: "url" } : r;
  }
  const ll = t.match(/^\(?\s*(-?\d{1,3}(?:\.\d+)?)\s*(?:,|\s)\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?$/);
  if (ll) {
    const lat = parseFloat(ll[1]), lng = parseFloat(ll[2]);
    return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { ok: true, type: "latlng", lat, lng } : { ok: false, reason: "invalid" };
  }
  const pm = t.toUpperCase().match(/(?:^|[\s　])([23456789CFGHJMPQRVWX0]{0,8}\+[23456789CFGHJMPQRVWX]{0,13})(?=$|[\s　,、])/);
  if (pm) {
    const code = pm[1], idx = code.indexOf("+"), place = t.slice(t.toUpperCase().indexOf(code) + code.length).replace(/^[\s　,、]+|[\s　,、]+$/g, "");
    if (idx === 8) { const a = olcDecodeFull(code); return a ? { ok: true, type: "plus", full: true, code, place, ...a } : { ok: false, reason: "plus" }; }
    if (idx <= 6 && idx % 2 === 0 && code.length - idx - 1 >= 2 && !/0/.test(code)) return { ok: true, type: "plus", full: false, code, place };
    return { ok: false, reason: "plus" };
  }
  return { ok: false, reason: "invalid" };
}
function shopForm(shop, onSaved) {
  const s = shop ? { ...shop, rule: { ...shop.rule } } : { id: uid(), name: "", addr: "", tel: "", placeId: "", rule: { unit: "month", n: 3 } };
  if (typeof s.placeId !== "string") s.placeId = "";
  const sel = { mode: "rule", rule: s.rule };
  let pos = hasPos(s) ? { lat: s.lat, lng: s.lng } : null;
  let addrAuto = !s.addr;   /* 住所欄が自動入力のままなら、ピン移動で更新してよい */
  const ov = sheet(`<h2>${shop ? "お店を編集" : "お店を登録"}<button class="x" data-close type="button" aria-label="閉じる">✕</button></h2>
    <p class="hint">${shop ? "内容を直して「保存する」を押してください。" : "登録は4ステップ。<b>Googleマップのプラスコードを貼る</b>のがいちばん確実です。"}</p>
    <div class="seg" role="tablist" aria-label="お店の探し方"><button type="button" class="on" role="tab" aria-selected="true" data-mode="gmap">Googleマップから追加</button><button type="button" role="tab" aria-selected="false" data-mode="search">店名で検索(補助)</button></div>
    <ol class="steps">
      <li id="s1"><span class="n">1</span><div class="body"><h4 id="s1h">Googleマップから位置を取り込む</h4>
        <div id="paneUrl">
          <ol class="gsteps">
            <li><span class="gn">1</span><span>下のボタンから<b>Googleマップで店を開く</b><small>(店名を入れておくと、その店の検索結果から開きます)</small></span></li>
            <li><span class="gn">2</span><span>店情報で<b>住所の行の ⌄ を開き</b>、中の<b>プラスコードをタップしてコピー</b><small>(下の例のような行です)</small></span></li>
            <li><span class="gn">3</span><span>下の欄に<b>貼り付け</b></span></li>
          </ol>
          <div class="gmock" aria-hidden="true"><span class="gmock-lb">Googleマップで探す行はこれ:</span><div class="gmock-row">${ic("pin", "ic sm")}<span class="gmock-code">MP43+V5</span><span class="gmock-loc">渋谷区、東京都</span><span class="gmock-cp">タップでコピー</span></div></div>
          <a class="btn main block gopen" id="gopen" href="https://www.google.com/maps" target="_blank" rel="noopener">${ic("pin")}Googleマップで店を開く</a>
          <button class="btn main block gpaste" id="gpaste" type="button">${ic("paste")}コピーしたものを貼り付け</button>
          <textarea id="gu" class="gbox" rows="2" placeholder="ここに貼り付け(プラスコード / GoogleマップのURL / 緯度, 経度)" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="プラスコード、GoogleマップのURL、または緯度経度"></textarea>
          <div id="urlmsg" class="back urlmsg" role="status"></div>
          <div id="gres" class="gres" hidden><div id="gmini" class="map mini"></div><div id="gaddr" class="gaddr"></div></div>
          <p class="hint">貼り付けると自動で読み取ります。読み取りはこの端末内で行います(地名付きの短縮コードは、地名の文字だけを地図の検索サービスに送ります)。取り込んだあと、店名を入れて内容を確認し、保存してください。</p>
          <details class="gother"><summary>うまくいかないとき(短縮リンクなど)</summary>
            <p class="hint">共有で出る短いリンク(maps.app.goo.gl)には座標が入っていません。Safariのアドレス欄に貼って開き、展開されたURLをコピーし直して、上の欄に貼ってください。</p></details></div>
        <label class="f" id="snlabel" for="sn">店名(取り込み後も直せます)</label>
        <div class="inp"><input id="sn" type="text" placeholder="例: 居酒屋 まるきん 渋谷" autocomplete="off" aria-label="店名" enterkeyhint="search"><button class="mic" id="mic-sn" data-mic="sn" type="button" aria-label="音声入力" ${SR ? "" : "hidden"}>${ic("mic")}</button></div>
        <div id="paneSearch" hidden>
        <div class="row" style="margin-top:6px"><button class="btn main block" id="find" type="button">${ic("search")}地図から探す</button></div>
        <p class="hint">店名の文字だけが、地図の検索サービス(OpenStreetMap)に送られます。</p></div></div></li>
      <li id="s2"><span class="n">2</span><div class="body"><h4>候補を選ぶ、または地図をタップ</h4>
        <div id="cands" class="cands"></div>
        <p id="mapnote" class="hint">見つからないときは、地図をタップするとピンが置けます(ピンはドラッグで動かせます)。</p>
        <div id="fmap" class="map"></div>
        <div id="pinline" class="pinline"></div></div></li>
      <li id="s3"><span class="n">3</span><div class="body"><h4>住所・電話番号を確認 <span class="opt">(任意)</span></h4>
        <label class="f" for="sa">住所</label><div class="inp"><input id="sa" type="text" placeholder="候補を選ぶと自動で入ります" autocomplete="off"></div>
        <label class="f" for="st">電話番号</label><div class="inp"><input id="st" type="tel" placeholder="あとから入れても大丈夫" autocomplete="off"></div></div></li>
      <li id="s4"><span class="n">4</span><div class="body"><h4>キープ期限を選んで保存</h4>
        <div class="chips" id="chips"></div><div id="dayBox" style="margin-top:8px"></div>
        <div class="row"><button class="btn main block" id="ok" type="button">${ic("check")}この内容で保存する</button></div>
        <p class="hint" id="okhint"></p></div></li>
    </ol>
    ${shop ? `<div class="row"><button class="btn danger block" id="del" type="button">この店を削除</button></div>` : ""}`);
  const stepRefresh = () => {
    const nm = $("#sn", ov).value.trim(), ad = $("#sa", ov).value.trim(), tl = $("#st", ov).value.trim();
    const done = { s1: !!nm, s2: !!pos, s3: !!(ad || tl), s4: false };
    let now = false;
    ["s1", "s2", "s3", "s4"].forEach(id => {
      const el = $("#" + id, ov); const d = done[id];
      el.classList.toggle("done", d); el.classList.toggle("now", !d && !now);
      if (!d) now = true;
      $(".n", el).textContent = d ? "✓" : id[1];
    });
    $("#okhint", ov).textContent = nm ? "" : "先に1の店名を入れてください。";
    $("#pinline", ov).textContent = pos ? "ピンを置きました。この位置が保存されます。" : "まだピンはありません(位置なしでも登録できます)。";
  };
  ov.addEventListener("input", stepRefresh);
  $("#sa", ov).addEventListener("input", () => { addrAuto = false; });
  $("#sn", ov).value = s.name; $("#sa", ov).value = s.addr; $("#st", ov).value = s.tel;

  /* 地図 */
  const map = makeMap($("#fmap", ov), pos ? [pos.lat, pos.lng] : JP_CENTER, pos ? 17 : 5);
  const candLayer = L.layerGroup().addTo(map);
  let pin = null;
  const setPin = (lat, lng, fly) => {
    pos = { lat, lng };
    if (!pin) {
      pin = L.marker([lat, lng], { draggable: true, icon: pinIcon("soon") }).addTo(map);
      pin.on("dragend", () => { const p = pin.getLatLng(); setPin(p.lat, p.lng); lookup(p.lat, p.lng); });
    } else pin.setLatLng([lat, lng]);
    if (fly) map.setView([lat, lng], Math.max(map.getZoom(), 17));
    stepRefresh();
  };
  /* 地図を押した場所の住所を調べて、空欄なら入れる(座標だけが送られる) */
  const lookup = async (lat, lng, keepName) => {
    try {
      const r = await reversePlace(lat, lng);
      if (!r || !ov.isConnected) return null;
      if (addrAuto || !$("#sa", ov).value.trim()) { $("#sa", ov).value = r.addr; addrAuto = true; }
      if (!keepName && !$("#sn", ov).value.trim() && r.name) $("#sn", ov).value = r.name;
      stepRefresh();
      return r;
    } catch (_) { return null; /* 住所が取れなくても登録は続けられる */ }
  };
  if (pos) setPin(pos.lat, pos.lng);
  map.on("click", e => { setPin(e.latlng.lat, e.latlng.lng); candLayer.clearLayers(); addrAuto = true; $("#sa", ov).value = ""; lookup(e.latlng.lat, e.latlng.lng); });
  setTimeout(() => map.invalidateSize(), 0);

  /* 検索 */
  const pick = r => {
    $("#sn", ov).value = r.name || $("#sn", ov).value;
    $("#sa", ov).value = r.addr; addrAuto = true; s.placeId = r.placeId || "";
    candLayer.clearLayers(); setPin(r.lat, r.lng, true);
    $("#cands", ov).innerHTML = `<div class="back">「${esc(r.name || "")}」を選びました。住所と位置が入りました。</div>`;
  };
  const find = async () => {
    const q = $("#sn", ov).value.trim();
    if (!q) { alert("先に「1」で店名を入れてください"); $("#sn", ov).focus(); return; }
    const box = $("#cands", ov); box.innerHTML = `<p class="hint">探しています…</p>`;
    let list;
    try { list = await searchPlaces(q); }
    catch (_) { box.innerHTML = `<div class="back">検索できませんでした(通信を確認してください)。<p>地図をタップしてピンを置けば、そのまま登録できます。</p></div>`; return; }
    if (!ov.isConnected) return;
    if (!list.length) { box.innerHTML = `<div class="back">見つかりませんでした。<p>店名を短くして探し直すか、下の地図をタップしてピンを置いてください。</p></div>`; return; }
    candLayer.clearLayers();
    box.innerHTML = `<p class="hint">それらしいものをタップして選びます。</p>` + list.map((r, i) =>
      `<button type="button" class="cand" data-i="${i}"><b>${esc(r.name)}</b><span>${esc(r.addr)}</span></button>`).join("");
    list.forEach((r, i) => L.circleMarker([r.lat, r.lng], { radius: 8, color: "#fffaf0", fillColor: cssVar("--c-soon"), fillOpacity: .9, weight: 2 })
      .addTo(candLayer).on("click", () => pick(r)).bindTooltip(String(i + 1) + " " + (r.name || ""), { direction: "top" }));
    map.fitBounds(L.latLngBounds(list.map(r => [r.lat, r.lng])), { padding: [30, 30], maxZoom: 16 });
    box.onclick = e => { const b = e.target.closest(".cand"); if (b) pick(list[+b.dataset.i]); };
  };
  $("#find", ov).onclick = find;

  /* 「お店を検索 / Googleマップから追加」の切替 */
  const setMode = mode => {
    const g = mode === "gmap";
    ov.querySelectorAll(".seg [data-mode]").forEach(b => { const on = b.dataset.mode === mode; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
    $("#paneUrl", ov).hidden = !g; $("#paneSearch", ov).hidden = g; $("#snlabel", ov).hidden = !g;
    $("#s1h", ov).textContent = g ? "Googleマップから位置を取り込む" : "店名を入れて探す";
    if (g && mini) mini.invalidateSize();
  };
  ov.querySelectorAll(".seg [data-mode]").forEach(b => b.onclick = () => setMode(b.dataset.mode));
  /* 取り込み: プラスコード / GoogleマップURL / 「緯度, 経度」を自動判別し、店名欄・ピン・住所に反映するだけ。
     保存は「この内容で保存する」を押したときだけ */
  const GM_ERR = {
    empty: "",
    short: "短縮リンク(maps.app.goo.gl など)には座標が入っていないため、そのままでは取り込めません。Safariのアドレス欄に貼って開き、展開されたURLをコピーし直してください。できればプラスコードのコピーが簡単です。",
    plus: "プラスコードとして読み取れませんでした。店情報のプラスコードをタップしてコピーし直してください。",
    nocoord: "このURLには場所の座標が見つかりませんでした。プラスコードをコピーするか、店のピンを選んでからURLをコピーし直してください。",
    invalid: "読み取れませんでした。店情報のプラスコード(例: MP43+V5 渋谷区、東京都)を貼り付けてください。",
    geocode: "コードに付いた地名から場所を特定できませんでした。地図を店の近くまで動かしてから、もう一度貼り付けてください。",
    net: "地名の検索ができませんでした(通信を確認してください)。地図を店の近くまで動かしてから貼り付けると読み取れます。"
  };
  let mini = null, miniPin = null, gSeq = 0, gLast = "";
  const showMini = (lat, lng) => {
    $("#gres", ov).hidden = false;
    if (!mini) { mini = makeMap($("#gmini", ov), [lat, lng], 17); miniPin = L.marker([lat, lng], { icon: pinIcon("soon") }).addTo(mini); }
    else miniPin.setLatLng([lat, lng]);
    mini.setView([lat, lng], 17); mini.invalidateSize();
  };
  const importMap = async (force) => {
    const raw = $("#gu", ov).value, msg = $("#urlmsg", ov);
    const key = raw.trim();
    if (!force && key === gLast) return;
    gLast = key;
    const seq = ++gSeq;
    const fail = reason => { gLast = ""; msg.classList.add("err"); msg.textContent = GM_ERR[reason] || GM_ERR.invalid; $("#gres", ov).hidden = true; };
    if (!key) { if (!msg.classList.contains("guide")) { msg.textContent = ""; msg.classList.remove("err"); } $("#gres", ov).hidden = true; return; }   /* 貼り付け案内は、欄が空のうち残す */
    msg.classList.remove("guide");
    const r = parseMapInput(raw);
    if (!r.ok) return fail(r.reason);
    let lat = r.lat, lng = r.lng, note = "";
    if (r.type === "plus" && !r.full) {
      let ref = null;
      if (r.place) {
        msg.classList.remove("err"); msg.textContent = `「${r.place}」の場所を調べています…`;
        const q = r.place.replace(/[、,]/g, " ").replace(/\s+/g, " ").trim();
        try { const list = await searchPlaces(q) || []; const f = list[0] || (q.includes(" ") ? (await searchPlaces(q.split(" ")[0]))[0] : null); if (f) ref = { lat: f.lat, lng: f.lng }; }
        catch (_) { if (seq === gSeq && ov.isConnected) fail("net"); return; }
        if (seq !== gSeq || !ov.isConnected) return;
        if (!ref) return fail("geocode");
      } else {
        const c = map.getCenter(); ref = { lat: c.lat, lng: c.lng };
        note = "地名がないため、下の地図の中心付近で読み取りました。ずれていたら、地図を店の近くへ動かしてから貼り直してください。";
      }
      const a = olcDecodeShort(r.code, ref);
      if (!a) return fail("plus");
      lat = a.lat; lng = a.lng;
    }
    msg.classList.remove("err");
    if (r.name) $("#sn", ov).value = r.name;
    candLayer.clearLayers(); s.placeId = ""; setPin(lat, lng, true); showMini(lat, lng);
    const kind = r.type === "plus" ? "プラスコード" : r.type === "url" ? "URL" : "緯度経度";
    msg.textContent = `${kind}から位置を取り込みました。` + (r.name ? "" : "店名はコードに含まれないため、店名を入力してください。") + note + "内容を確認して、下の「保存する」を押してください。";
    $("#gaddr", ov).textContent = "住所を調べています…";
    const a2 = await lookup(lat, lng, true);
    if (seq !== gSeq || !ov.isConnected) return;
    $("#gaddr", ov).textContent = a2 && a2.addr ? a2.addr : "住所は自動では取れませんでした(位置は取り込み済みです。必要なら下の住所欄に入力してください)。";
    stepRefresh();
  };
  /* 貼り付け・入力の確定で自動解析(入力中は少し待つ) */
  let gTimer = 0;
  const gu = $("#gu", ov);
  gu.addEventListener("paste", () => { clearTimeout(gTimer); gTimer = setTimeout(() => importMap(), 60); });
  gu.addEventListener("input", () => { clearTimeout(gTimer); gTimer = setTimeout(() => importMap(), 700); });
  gu.addEventListener("change", () => importMap());
  gu.addEventListener("blur", () => importMap());
  gu.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); importMap(true); } });
  $("#gopen", ov).onclick = e => {
    const q = $("#sn", ov).value.trim();
    e.currentTarget.href = q ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q) : "https://www.google.com/maps";
  };
  /* クリップボードを読めなかったときの案内: 行き止まりにせず、欄にフォーカスして手動ペーストへ誘導する */
  const pasteGuide = why => {
    const msg = $("#urlmsg", ov);
    msg.classList.remove("err"); msg.classList.add("guide");
    msg.innerHTML = `<b>${why}</b><br>👇 下の点線の欄を<b>長押し</b>して、出てきた<b>「ペースト」</b>をタップしてください。貼り付けると自動で読み取ります。`;
    gu.classList.remove("nudge"); void gu.offsetWidth; gu.classList.add("nudge");
    gu.scrollIntoView({ block: "center", behavior: "smooth" });
    gu.focus(); try { gu.select(); } catch (_) {}
  };
  $("#gpaste", ov).onclick = async () => {
    if (!(navigator.clipboard && navigator.clipboard.readText)) return pasteGuide("このブラウザでは、ボタンでの貼り付けが使えません。");
    let timedOut = false, text = null;
    try {
      /* iPhoneでは「ペースト」の確認が出て止まることがあるため、待ちすぎずに案内へ切り替える */
      text = await Promise.race([navigator.clipboard.readText(), new Promise((_, rej) => setTimeout(() => { timedOut = true; rej(new Error("timeout")); }, 5000))]);
    } catch (_) {
      pasteGuide(timedOut ? "貼り付けの許可が得られませんでした。" : "クリップボードを読み取れませんでした。");
      return;
    }
    if (!String(text || "").trim()) return pasteGuide("クリップボードが空でした。先にプラスコードをコピーしてください。");
    gu.value = text; $("#urlmsg", ov).classList.remove("guide"); importMap(true);
  };
  $("#sn", ov).addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); find(); } });

  const draw = () => {
    $("#chips", ov).innerHTML = ruleChips(sel, false);
    $("#dayBox", ov).innerHTML = sel.rule.unit === "day"
      ? `<div class="inp"><input id="dn" type="number" inputmode="numeric" min="1" max="3650" value="${sel.rule.n}" style="max-width:120px"><span style="align-self:center;font-weight:700">日</span></div>` : "";
    const dn = $("#dn", ov); if (dn) dn.oninput = () => { sel.rule = { unit: "day", n: Math.max(1, parseInt(dn.value) || 1) }; };
  };
  $("#chips", ov).onclick = e => {
    const r = e.target.dataset.r; if (!r) return;
    sel.rule = r === "day" ? { unit: "day", n: sel.rule.unit === "day" ? sel.rule.n : 90 } : { unit: "month", n: +r };
    draw();
  };
  draw(); wireMic(ov); stepRefresh();
  setMode("gmap");   /* 初期表示は「Googleマップから追加」(新規でも編集でも) */
  const close = ov.remove.bind(ov); ov.remove = () => { map.remove(); if (mini) mini.remove(); close(); };
  $("#ok", ov).onclick = () => {
    const name = $("#sn", ov).value.trim();
    if (!name) { alert("店名を入れてください"); $("#sn", ov).focus(); return; }
    Object.assign(s, { name, addr: $("#sa", ov).value.trim(), tel: $("#st", ov).value.trim(), rule: sel.rule });
    if (pos) { s.lat = pos.lat; s.lng = pos.lng; } else { delete s.lat; delete s.lng; }
    if (shop) { if (!pos) { delete shop.lat; delete shop.lng; } Object.assign(shop, s); } else db.shops.push(s);
    if (save()) { ov.remove(); render(); onSaved && onSaved(s); }
  };
  if (shop) $("#del", ov).onclick = () => {
    const n = db.keeps.filter(k => k.shopId === shop.id).length;
    if (n) { alert(`この店には${n}件のキープ(履歴含む)があるため削除できません。先にキープを削除してください。`); return; }
    if (confirm("この店を削除しますか?")) { db.shops = db.shops.filter(x => x !== shop); save(); ov.remove(); render(); }
  };
}


/* 写真をリサイズしてdataURL化 */
function readPhoto(file, max = 720) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const sc = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(); };
    img.src = url;
  });
}
/* 写真ボタン(カメラ撮影 / アルバムから選ぶ)。ラベル写真と名札写真で共通 */
const pickerHtml = (id, has) => `<div class="pickrow"><input id="${id}-cam" type="file" accept="image/*" capture="environment" hidden><input id="${id}-alb" type="file" accept="image/*" hidden>
  <button class="btn" type="button" data-pick="${id}-cam">${ic("camera")}${has ? "撮り直す" : "撮影する"}</button><button class="btn" type="button" data-pick="${id}-alb">${ic("image")}アルバムから</button></div>`;
function wirePicker(root, id, max, onPhoto) {
  root.querySelectorAll("[data-pick]").forEach(b => { if (b.dataset.pick.startsWith(id + "-")) b.onclick = () => $("#" + b.dataset.pick, root).click(); });
  [id + "-cam", id + "-alb"].forEach(i => { const f = $("#" + i, root); if (f) f.onchange = async e => {
    const file = e.target.files[0]; e.target.value = ""; if (!file) return;
    try { onPhoto(await readPhoto(file, max)); } catch (_) { alert("写真を読み込めませんでした"); }
  }; });
}
const REMAIN_PRESETS = [[null, "未設定"], [100, "満タン"], [75, "75%"], [50, "半分"], [25, "25%"], [10, "わずか"]];

/* キープフォーム */
function keepForm(keep) {
  const k = keep || { id: uid(), shopId: db.shops.length === 1 ? db.shops[0].id : "", kind: "text", name: "", photo: "", date: fmt(today()), rule: null, memo: "", done: false, remain: 100, tagName: "", tagPhoto: "" };
  const st = { kind: k.kind, photo: k.photo, mode: k.rule ? "rule" : "shop", rule: k.rule || { unit: "month", n: 3 }, remain: hasRemain(k) ? k.remain : null, tagPhoto: k.tagPhoto || "" };
  const ov = sheet(`<h2>${keep ? "キープを編集" : "キープを登録"}<button class="x" data-close type="button" aria-label="閉じる">✕</button></h2>
    <label class="f" for="ks">お店</label><select id="ks"></select>
    <label class="f">ボトルの名前</label>
    <div class="chips"><button type="button" class="chip" data-kind="text">文字で入力</button><button type="button" class="chip" data-kind="photo">ラベル写真</button></div>
    <div id="nameBox"></div>
    <label class="f" for="kr">残量 <b class="rv" id="rv"></b></label>
    <input id="kr" class="range" type="range" min="0" max="100" step="5" aria-label="残量(%)">
    <div class="chips" id="rchips" style="margin-top:8px"></div>
    <label class="f" for="kt">名札 <span class="opt">(任意)</span></label>
    <div class="inp"><input id="kt" type="text" placeholder="名札に書かれた名前(例: 田中)" autocomplete="off">${micBtn("kt")}</div>
    <div id="tagBox" style="margin-top:8px"></div>
    <label class="f" for="kd">キープした日</label><input id="kd" type="date">
    <label class="f">期限</label><div class="chips" id="chips"></div><div id="dayBox" style="margin-top:8px"></div>
    <div class="preview" id="pv"></div>
    ${field("km", "メモ(任意)", "textarea", 'placeholder="例: 誕生日に入れた1本。ゆっくり楽しむ"')}
    <div class="row"><button class="btn main block" id="ok" type="button">保存する</button></div>
    ${keep ? `<div class="row"><button class="btn danger block" id="del" type="button">このキープを削除</button></div>` : ""}`);
  const drawShops = sel => {
    $("#ks", ov).innerHTML = `<option value="">お店を選ぶ…</option>` + db.shops.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("") + `<option value="__new">＋ 新しいお店を登録</option>`;
    $("#ks", ov).value = sel || "";
  };
  drawShops(k.shopId);
  $("#kd", ov).value = k.date; $("#km", ov).value = k.memo; $("#kt", ov).value = k.tagName || "";
  const curShopRule = () => (shopOf($("#ks", ov).value) || { rule: { unit: "month", n: 3 } }).rule;
  const effRule = () => st.mode === "shop" ? curShopRule() : st.rule;
  const preview = () => {
    const d = $("#kd", ov).value; if (!d) { $("#pv", ov).textContent = ""; return; }
    const exp = addRule(d, effRule()), n = daysLeft(exp);
    $("#pv", ov).innerHTML = `期限: ${jp(exp)}<br>${dayText(n)}`;
  };
  const drawName = () => {
    ov.querySelectorAll("[data-kind]").forEach(b => b.classList.toggle("on", b.dataset.kind === st.kind));
    const prev = $("#kn", ov) ? $("#kn", ov).value : k.name;
    $("#nameBox", ov).innerHTML = st.kind === "text"
      ? `<div class="inp" style="margin-top:6px"><input id="kn" type="text" placeholder="例: 黒霧島" autocomplete="off">${micBtn("kn")}</div>`
      : `<div style="margin-top:6px">${pickerHtml("kp", !!st.photo)}
          ${st.photo ? `<img class="photo" src="${esc(st.photo)}" alt="ラベル">` : ""}
          <div class="inp" style="margin-top:8px"><input id="kn" type="text" placeholder="ひとこと(任意)" autocomplete="off">${micBtn("kn")}</div></div>`;
    $("#kn", ov).value = prev || ""; wireMic($("#nameBox", ov));
    if (st.kind === "photo") wirePicker($("#nameBox", ov), "kp", 720, p => { k.name = $("#kn", ov).value; st.photo = p; drawName(); });
  };
  const drawTag = () => {
    $("#tagBox", ov).innerHTML = pickerHtml("kg", !!st.tagPhoto) +
      (st.tagPhoto ? `<img class="photo" src="${esc(st.tagPhoto)}" alt="名札の写真"><button class="btn" id="tagDel" type="button" style="margin-top:8px">${ic("trash")}名札写真を外す</button>` : `<p class="hint">名札の写真を撮っておくと、あとで見分けやすくなります。</p>`);
    wirePicker($("#tagBox", ov), "kg", 600, p => { st.tagPhoto = p; drawTag(); });
    const del = $("#tagDel", ov); if (del) del.onclick = () => { st.tagPhoto = ""; drawTag(); };
  };
  const drawRemain = () => {
    $("#kr", ov).value = st.remain == null ? 100 : st.remain;
    $("#rv", ov).textContent = st.remain == null ? "未設定" : `約${st.remain}%`;
    $("#rchips", ov).innerHTML = REMAIN_PRESETS.map(([v, l]) => `<button type="button" class="chip${st.remain === v ? " on" : ""}" data-rv="${v === null ? "" : v}">${l}</button>`).join("");
  };
  $("#kr", ov).oninput = e => { st.remain = +e.target.value; drawRemain(); };
  $("#rchips", ov).onclick = e => { const b = e.target.closest("[data-rv]"); if (!b) return; st.remain = b.dataset.rv === "" ? null : +b.dataset.rv; drawRemain(); };
  const drawRule = () => {
    $("#chips", ov).innerHTML = ruleChips(st, true, curShopRule());
    $("#dayBox", ov).innerHTML = st.mode === "rule" && st.rule.unit === "day"
      ? `<div class="inp"><input id="dn" type="number" inputmode="numeric" min="1" max="3650" value="${st.rule.n}" style="max-width:120px"><span style="align-self:center;font-weight:700">日</span></div>` : "";
    const dn = $("#dn", ov); if (dn) dn.oninput = () => { st.rule = { unit: "day", n: Math.max(1, parseInt(dn.value) || 1) }; preview(); };
    preview();
  };
  ov.querySelectorAll("[data-kind]").forEach(b => b.onclick = () => { k.name = $("#kn", ov).value; st.kind = b.dataset.kind; drawName(); });
  $("#chips", ov).onclick = e => {
    const r = e.target.dataset.r; if (!r) return;
    if (r === "shop") st.mode = "shop";
    else { st.mode = "rule"; st.rule = r === "day" ? { unit: "day", n: st.rule.unit === "day" ? st.rule.n : 90 } : { unit: "month", n: +r }; }
    drawRule();
  };
  $("#kd", ov).oninput = preview;
  $("#ks", ov).onchange = e => {
    if (e.target.value === "__new") { e.target.value = ""; shopForm(null, s => { drawShops(s.id); drawRule(); }); return; }
    drawRule();
  };
  drawName(); drawTag(); drawRemain(); drawRule(); wireMic(ov);
  $("#ok", ov).onclick = () => {
    const shopId = $("#ks", ov).value, name = $("#kn", ov).value.trim();
    if (!shopId) { alert("お店を選んでください(なければ「新しいお店を登録」)"); return; }
    if (st.kind === "text" && !name) { alert("ボトルの名前を入れてください"); $("#kn", ov).focus(); return; }
    if (st.kind === "photo" && !st.photo) { alert("ラベルの写真を撮影・選択してください"); return; }
    if (!$("#kd", ov).value) { alert("キープした日を入れてください"); return; }
    Object.assign(k, { shopId, kind: st.kind, name, photo: st.kind === "photo" ? st.photo : "", date: $("#kd", ov).value, rule: st.mode === "rule" ? st.rule : null, memo: $("#km", ov).value.trim(),
      remain: st.remain, tagName: $("#kt", ov).value.trim(), tagPhoto: st.tagPhoto });
    if (keep) Object.assign(keep, k); else db.keeps.push(k);
    if (save()) { ov.remove(); render(); }
    else if (!keep) db.keeps.pop();
  };
  if (keep) $("#del", ov).onclick = () => {
    if (confirm("このキープを完全に削除しますか?(履歴にも残りません)")) { db.keeps = db.keeps.filter(x => x !== keep); save(); ov.remove(); render(); }
  };
}

/* ---------- イベント ---------- */
$("#nav").innerHTML = TABS.map(t => `<button data-tab="${t.id}" type="button">${ic(t.icon, "tic")}<span>${t.label}</span></button>`).join("");
$("#nav").addEventListener("click", e => { const b = e.target.closest("[data-tab]"); if (b) go(b.dataset.tab); });
topEl.addEventListener("click", e => {
  if (e.target.closest("#tBack")) return go("bottles");
  if (e.target.closest("#addKeep")) return keepForm(null);
});
view.addEventListener("click", e => {
  const go_ = e.target.closest("[data-go]"); if (go_) return go(go_.dataset.go, { filter: go_.dataset.filter });
  const fc = e.target.closest(".fchip"); if (fc) { filter = fc.dataset.filter; return render(); }
  const card = e.target.closest(".brow, .rec"); if (card) return go("bottles", { detail: card.dataset.id });
  const fs = e.target.closest("[data-focus-shop]"); if (fs) { pendingFocus = fs.dataset.focusShop; return go("map"); }
  const es = e.target.closest("[data-edit-shop]"); if (es) return shopForm(shopOf(es.dataset.editShop));
  const th = e.target.closest("[data-theme-opt]");
  if (th) {
    setThemePref(th.dataset.themeOpt);
    document.querySelectorAll("[data-theme-opt]").forEach(b => { const on = b === th; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
    return;
  }
  if (e.target.closest("#newKeep")) return keepForm(null);
  if (e.target.closest("#addShop")) return shopForm(null);
  if (e.target.closest("#exp")) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(db)], { type: "application/json" }));
    a.download = `bottle-keep-backup-${fmt(today())}.json`; a.click();
  }
  if (e.target.closest("#imp")) {
    const f = document.createElement("input"); f.type = "file"; f.accept = "application/json,.json";
    f.onchange = async () => {
      try {
        const d = JSON.parse(await f.files[0].text());
        if (!Array.isArray(d.shops) || !Array.isArray(d.keeps)) throw 0;
        if (confirm("今のデータを読み込んだデータで置き換えます。よろしいですか?")) { db = normalizeDb(d); save(); render(); }
      } catch (_) { alert("読み込めないファイルです"); }
    };
    f.click();
  }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); }); /* 日付が変わった後に開いても最新に */
render();
