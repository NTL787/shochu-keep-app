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
function load() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); if (d && d.shops && d.keeps) return d; } catch (e) {}
  return { shops: [], keeps: [] };
}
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
let tab = "list";
const view = $("#view");

function render() {
  document.querySelectorAll(".tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
  $("#fab").classList.toggle("hide", tab === "shops");
  if (tab === "list") renderList();
  else if (tab === "history") renderHistory();
  else renderShops();
}

function bottleHtml(k) {
  return k.kind === "photo" && k.photo
    ? `<img class="thumb" src="${k.photo}" alt="ボトルのラベル写真">${esc(k.name) || "(ラベル写真)"}`
    : esc(k.name) || "(名前なし)";
}

function renderList() {
  const items = db.keeps.filter(k => !k.done).map(k => ({ k, exp: expiryOf(k) })).sort((a, b) => a.exp.localeCompare(b.exp) || a.k.date.localeCompare(b.k.date));
  const late = items.filter(i => daysLeft(i.exp) < 0).length;
  const soon = items.filter(i => { const d = daysLeft(i.exp); return d >= 0 && d <= 7; }).length;
  $("#sub").textContent = items.length
    ? `キープ中 ${items.length}本` + (late ? ` ／ 期限切れ ${late}本` : "") + (soon ? ` ／ 7日以内 ${soon}本` : "")
    : "期限が近い順に並びます";
  if (!items.length) {
    view.innerHTML = `<div class="empty">キープ中のボトルはありません。<br>下の「＋ キープを登録」から追加しましょう。</div>`;
    return;
  }
  view.innerHTML = items.map(({ k, exp }) => {
    const d = daysLeft(exp);
    const cls = d < 0 ? "bad" : d <= 7 ? "soon" : d <= 30 ? "warn" : "ok";
    const big = d < 0 ? `<small>期限切れ</small><b>${-d}</b><small>日</small>` : d === 0 ? `<b>今日</b><small>まで</small>` : `<small>あと</small><b>${d}</b><small>日</small>`;
    const shop = shopOf(k.shopId);
    return `<button class="card" data-id="${k.id}" type="button">
      <div class="days ${cls}">${big}</div>
      <div class="info"><div class="bottle">${bottleHtml(k)}</div><div class="shop">${esc(shop ? shop.name : "(店不明)")}</div>
      <div class="dates"><div>期限 <strong>${jp(exp)}</strong></div><div>キープ日 ${jp(k.date)}</div></div></div>
      <span class="chev">›</span></button>`;
  }).join("");
}

function renderHistory() {
  $("#sub").textContent = "飲み終えたキープ";
  const items = db.keeps.filter(k => k.done).sort((a, b) => (b.doneAt || "").localeCompare(a.doneAt || ""));
  if (!items.length) { view.innerHTML = `<div class="empty">履歴はまだありません。</div>`; return; }
  view.innerHTML = items.map(k => {
    const shop = shopOf(k.shopId);
    return `<button class="card" data-id="${k.id}" type="button"><div class="days gray"><small>飲み終えた</small><b style="font-size:1.1rem">${k.doneAt ? jp(k.doneAt).replace(/^\d+年/, "") : ""}</b></div>
      <div class="info"><div class="bottle">${bottleHtml(k)}</div><div class="shop">${esc(shop ? shop.name : "(店不明)")}</div>
      <div class="dates"><div>キープ日 ${jp(k.date)}</div></div></div><span class="chev">›</span></button>`;
  }).join("");
}

function mapUrl(s) { return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(s.addr || s.name); }
function shopLinks(s) {
  return `<a class="btn" href="${mapUrl(s)}" target="_blank" rel="noopener">🗺 地図で開く</a>` +
    (s.tel ? `<a class="btn" href="tel:${esc(s.tel.replace(/[^\d+]/g, ""))}">📞 電話する</a>` : "");
}
function renderShops() {
  $("#sub").textContent = "お店ごとのキープ期限を設定";
  view.innerHTML = `<button class="btn main block" id="addShop" type="button">＋ お店を登録</button><div style="height:12px"></div>` +
    (db.shops.length ? db.shops.map(s => `<div class="shopcard"><h3>${esc(s.name)}</h3>
      <p><strong>キープ期限: ${ruleLabel(s.rule)}</strong></p>
      ${s.addr ? `<p>📍 ${esc(s.addr)}</p>` : ""}${s.tel ? `<p>☎ ${esc(s.tel)}</p>` : ""}
      <div class="row">${shopLinks(s)}<button class="btn" data-edit-shop="${s.id}" type="button">✏️ 編集</button></div></div>`).join("")
      : `<div class="empty">お店が未登録です。</div>`) +
    `<div class="shopcard"><h3>バックアップ</h3><p class="hint">データはこの端末のブラウザ内だけに保存されます。機種変更などの前に書き出しておくと安心です。</p>
      <div class="row"><button class="btn" id="exp" type="button">書き出し</button><button class="btn" id="imp" type="button">読み込み</button></div></div>`;
}

/* ---------- シート(ダイアログ) ---------- */
function sheet(html) {
  const ov = document.createElement("div");
  ov.className = "ov";
  ov.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  ov.addEventListener("click", e => { if (e.target === ov) ov.remove(); });
  ov.querySelectorAll("[data-close]").forEach(b => b.onclick = () => ov.remove());
  document.body.appendChild(ov);
  return ov;
}

/* 音声入力 */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const micBtn = id => SR ? `<button class="mic" type="button" data-mic="${id}" aria-label="音声入力">🎤</button>` : "";
function wireMic(root) {
  root.querySelectorAll("[data-mic]").forEach(b => b.onclick = () => {
    const el = root.querySelector("#" + b.dataset.mic);
    const r = new SR(); r.lang = "ja-JP"; r.interimResults = false; r.maxAlternatives = 1;
    b.classList.add("rec");
    r.onresult = e => { const t = e.results[0][0].transcript; el.value = el.value ? el.value + " " + t : t; el.dispatchEvent(new Event("input")); };
    r.onerror = e => { if (e.error === "not-allowed") alert("マイクの使用が許可されていません。"); };
    r.onend = () => b.classList.remove("rec");
    try { r.start(); } catch (e) { b.classList.remove("rec"); }
  });
}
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

/* 店フォーム */
function shopForm(shop, onSaved) {
  const s = shop ? { ...shop, rule: { ...shop.rule } } : { id: uid(), name: "", addr: "", tel: "", rule: { unit: "month", n: 3 } };
  const sel = { mode: "rule", rule: s.rule };
  const ov = sheet(`<h2>${shop ? "お店を編集" : "お店を登録"}<button class="x" data-close type="button" aria-label="閉じる">✕</button></h2>
    ${field("sn", "店名", "text", 'placeholder="例: 居酒屋 まるきん" autocomplete="off"')}
    <div class="row" style="margin-top:6px"><button class="btn" id="find" type="button">🔍 地図で店を探す</button></div>
    <p class="hint">店名を入れて押すと地図アプリが開きます(押したときだけ店名が地図サービスに渡ります)。住所や電話番号を見つけたら下にコピーしてください。</p>
    ${field("sa", "住所", "text", 'placeholder="任意" autocomplete="off"')}
    ${field("st", "電話番号", "tel", 'placeholder="任意" autocomplete="off"')}
    <label class="f">この店のキープ期限</label><div class="chips" id="chips"></div>
    <div id="dayBox" style="margin-top:8px"></div>
    <div class="row"><button class="btn main block" id="ok" type="button">保存する</button></div>
    ${shop ? `<div class="row"><button class="btn danger block" id="del" type="button">この店を削除</button></div>` : ""}`);
  $("#sn", ov).value = s.name; $("#sa", ov).value = s.addr; $("#st", ov).value = s.tel;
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
  draw(); wireMic(ov);
  $("#find", ov).onclick = () => {
    const n = $("#sn", ov).value.trim();
    window.open("https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(n || "居酒屋"), "_blank", "noopener");
  };
  $("#ok", ov).onclick = () => {
    const name = $("#sn", ov).value.trim();
    if (!name) { alert("店名を入れてください"); $("#sn", ov).focus(); return; }
    Object.assign(s, { name, addr: $("#sa", ov).value.trim(), tel: $("#st", ov).value.trim(), rule: sel.rule });
    if (shop) Object.assign(shop, s); else db.shops.push(s);
    if (save()) { ov.remove(); render(); onSaved && onSaved(s); }
  };
  if (shop) $("#del", ov).onclick = () => {
    const n = db.keeps.filter(k => k.shopId === shop.id).length;
    if (n) { alert(`この店には${n}件のキープ(履歴含む)があるため削除できません。先にキープを削除してください。`); return; }
    if (confirm("この店を削除しますか?")) { db.shops = db.shops.filter(x => x !== shop); save(); ov.remove(); render(); }
  };
}

/* 写真をリサイズしてdataURL化 */
function readPhoto(file) {
  return new Promise((res, rej) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 720, sc = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", 0.7));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(); };
    img.src = url;
  });
}

/* キープフォーム */
function keepForm(keep) {
  const k = keep || { id: uid(), shopId: db.shops.length === 1 ? db.shops[0].id : "", kind: "text", name: "", photo: "", date: fmt(today()), rule: null, memo: "", done: false };
  const st = { kind: k.kind, photo: k.photo, mode: k.rule ? "rule" : "shop", rule: k.rule || { unit: "month", n: 3 } };
  const ov = sheet(`<h2>${keep ? "キープを編集" : "キープを登録"}<button class="x" data-close type="button" aria-label="閉じる">✕</button></h2>
    <label class="f" for="ks">お店</label><select id="ks"></select>
    <label class="f">ボトルの名前</label>
    <div class="chips"><button type="button" class="chip" data-kind="text">文字で入力</button><button type="button" class="chip" data-kind="photo">ラベル写真</button></div>
    <div id="nameBox"></div>
    <label class="f" for="kd">キープした日</label><input id="kd" type="date">
    <label class="f">期限</label><div class="chips" id="chips"></div><div id="dayBox" style="margin-top:8px"></div>
    <div class="preview" id="pv"></div>
    ${field("km", "メモ(任意)", "textarea", 'placeholder="例: 残り半分、名札は田中"')}
    <div class="row"><button class="btn main block" id="ok" type="button">保存する</button></div>
    ${keep ? `<div class="row"><button class="btn danger block" id="del" type="button">このキープを削除</button></div>` : ""}`);
  const drawShops = sel => {
    $("#ks", ov).innerHTML = `<option value="">お店を選ぶ…</option>` + db.shops.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("") + `<option value="__new">＋ 新しいお店を登録</option>`;
    $("#ks", ov).value = sel || "";
  };
  drawShops(k.shopId);
  $("#kd", ov).value = k.date; $("#km", ov).value = k.memo;
  const curShopRule = () => (shopOf($("#ks", ov).value) || { rule: { unit: "month", n: 3 } }).rule;
  const effRule = () => st.mode === "shop" ? curShopRule() : st.rule;
  const preview = () => {
    const d = $("#kd", ov).value; if (!d) { $("#pv", ov).textContent = ""; return; }
    const exp = addRule(d, effRule()), n = daysLeft(exp);
    $("#pv", ov).innerHTML = `期限: ${jp(exp)}<br>${n < 0 ? `期限切れ ${-n}日` : n === 0 ? "今日まで" : `あと ${n}日`}`;
  };
  const drawName = () => {
    ov.querySelectorAll("[data-kind]").forEach(b => b.classList.toggle("on", b.dataset.kind === st.kind));
    const prev = $("#kn", ov) ? $("#kn", ov).value : k.name;
    $("#nameBox", ov).innerHTML = st.kind === "text"
      ? `<div class="inp" style="margin-top:6px"><input id="kn" type="text" placeholder="例: 黒霧島" autocomplete="off">${micBtn("kn")}</div>`
      : `<div style="margin-top:6px"><input id="kf" type="file" accept="image/*" capture="environment" style="display:none">
          <button class="btn block" id="pick" type="button">📷 ${st.photo ? "写真を撮り直す" : "ラベルを撮影・選択"}</button>
          ${st.photo ? `<img class="photo" src="${st.photo}" alt="ラベル">` : ""}
          <div class="inp" style="margin-top:8px"><input id="kn" type="text" placeholder="ひとこと(任意)" autocomplete="off">${micBtn("kn")}</div></div>`;
    $("#kn", ov).value = prev || ""; wireMic($("#nameBox", ov));
    if (st.kind === "photo") {
      $("#pick", ov).onclick = () => $("#kf", ov).click();
      $("#kf", ov).onchange = async e => {
        const f = e.target.files[0]; if (!f) return;
        try { const keepName = $("#kn", ov).value; st.photo = await readPhoto(f); k.name = keepName; drawName(); } catch (_) { alert("写真を読み込めませんでした"); }
      };
    }
  };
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
  drawName(); drawRule(); wireMic(ov);
  $("#ok", ov).onclick = () => {
    const shopId = $("#ks", ov).value, name = $("#kn", ov).value.trim();
    if (!shopId) { alert("お店を選んでください(なければ「新しいお店を登録」)"); return; }
    if (st.kind === "text" && !name) { alert("ボトルの名前を入れてください"); $("#kn", ov).focus(); return; }
    if (st.kind === "photo" && !st.photo) { alert("ラベルの写真を撮影・選択してください"); return; }
    if (!$("#kd", ov).value) { alert("キープした日を入れてください"); return; }
    Object.assign(k, { shopId, kind: st.kind, name, photo: st.kind === "photo" ? st.photo : "", date: $("#kd", ov).value, rule: st.mode === "rule" ? st.rule : null, memo: $("#km", ov).value.trim() });
    if (keep) Object.assign(keep, k); else db.keeps.push(k);
    if (save()) { ov.remove(); render(); }
    else if (!keep) db.keeps.pop();
  };
  if (keep) $("#del", ov).onclick = () => {
    if (confirm("このキープを完全に削除しますか?(履歴にも残りません)")) { db.keeps = db.keeps.filter(x => x !== keep); save(); ov.remove(); render(); }
  };
}

/* 詳細 */
function detail(id) {
  const k = db.keeps.find(x => x.id === id); if (!k) return;
  const shop = shopOf(k.shopId), exp = expiryOf(k), n = daysLeft(exp);
  const rl = k.rule ? `${ruleLabel(k.rule)}(このキープだけ)` : shop ? `${ruleLabel(shop.rule)}(店の設定)` : "";
  const ov = sheet(`<h2>キープの詳細<button class="x" data-close type="button" aria-label="閉じる">✕</button></h2>
    <div class="detail">
    ${k.kind === "photo" && k.photo ? `<img class="photo" src="${k.photo}" alt="ラベル">` : ""}
    <div class="big">${esc(k.name) || (k.kind === "photo" ? "(ラベル写真)" : "(名前なし)")}</div>
    <dl><dt>お店</dt><dd>${esc(shop ? shop.name : "(店不明)")}</dd>
    ${k.done ? `<dt>状態</dt><dd>飲み終えた(${k.doneAt ? jp(k.doneAt) : ""})</dd>` : `<dt>期限</dt><dd class="big">${jp(exp)}<br>${n < 0 ? `期限切れ ${-n}日` : n === 0 ? "今日まで" : `あと ${n}日`}</dd>`}
    <dt>キープした日</dt><dd>${jp(k.date)}</dd><dt>期限のルール</dt><dd>${esc(rl)}</dd>
    ${shop && shop.addr ? `<dt>住所</dt><dd>${esc(shop.addr)}</dd>` : ""}${shop && shop.tel ? `<dt>電話</dt><dd>${esc(shop.tel)}</dd>` : ""}
    ${k.memo ? `<dt>メモ</dt><dd style="white-space:pre-wrap">${esc(k.memo)}</dd>` : ""}</dl></div>
    <div class="row">${shop ? shopLinks(shop) : ""}</div>
    <div class="row">${k.done
      ? `<button class="btn main block" id="undo" type="button">↩ キープ中に戻す</button>`
      : `<button class="btn main block" id="fin" type="button">✅ 飲み終えた(履歴へ)</button>`}</div>
    <div class="row"><button class="btn" id="ed" type="button">✏️ 編集</button></div>`);
  const fin = $("#fin", ov), undo = $("#undo", ov);
  if (fin) fin.onclick = () => { k.done = true; k.doneAt = fmt(today()); save(); ov.remove(); render(); };
  if (undo) undo.onclick = () => { k.done = false; delete k.doneAt; save(); ov.remove(); render(); };
  $("#ed", ov).onclick = () => { ov.remove(); keepForm(k); };
}

/* ---------- イベント ---------- */
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); window.scrollTo(0, 0); });
$("#fab").onclick = () => keepForm(null);
view.addEventListener("click", e => {
  const card = e.target.closest(".card"); if (card) return detail(card.dataset.id);
  const es = e.target.closest("[data-edit-shop]"); if (es) return shopForm(shopOf(es.dataset.editShop));
  if (e.target.id === "addShop") return shopForm(null);
  if (e.target.id === "exp") {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(db)], { type: "application/json" }));
    a.download = `bottle-keep-backup-${fmt(today())}.json`; a.click();
  }
  if (e.target.id === "imp") {
    const f = document.createElement("input"); f.type = "file"; f.accept = "application/json,.json";
    f.onchange = async () => {
      try {
        const d = JSON.parse(await f.files[0].text());
        if (!Array.isArray(d.shops) || !Array.isArray(d.keeps)) throw 0;
        if (confirm("今のデータを読み込んだデータで置き換えます。よろしいですか?")) { db = d; save(); render(); }
      } catch (_) { alert("読み込めないファイルです"); }
    };
    f.click();
  }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); }); /* 日付が変わった後に開いても最新に */
render();
