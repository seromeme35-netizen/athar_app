/* عثر عليه — idea by Mohammed Saadoun.
   The UI talks only to `store` (Firebase in the real build, an in-memory mock in tests). */
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { Geolocation } from "@capacitor/geolocation";
import { App as CapApp } from "@capacitor/app";
import * as store from "store";
import { T, LANGS } from "./i18n.js";

const DAY = 24 * 3600 * 1000;
const GTTL = 12 * 3600 * 1000;
const isAndroid = Capacitor.getPlatform() === "android";
const $ = (id) => document.getElementById(id);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- state ---------- */
let lang = "ar";
try { const sv = localStorage.getItem("lang"); if (sv && T[sv]) lang = sv; } catch (e) {}
let reports = [], filter = "all", mode = "lost", kind = "child";
let uid = null, isAdmin = false, firstSnap = true;
const seen = {}, revealed = new Set(), confirming = new Map(), removed = new Set();
let flagCounts = {}, stats = {}, allAlerts = [], allMembers = [];
let flagged = {}; try { flagged = JSON.parse(localStorage.getItem("flagged") || "{}"); } catch (e) {}
let liveOn = false, liveKey = "live_connecting";
let cards = [], cardsMode = "list", showId = null;
let grp = null, members = [], memUnsub = null, cardsUnsub = null;
try { grp = JSON.parse(localStorage.getItem("grp") || "null"); } catch (e) {}
let adminUnsubs = [], firstAlerts = true;
const seenAlerts = {};

/* ---------- helpers ---------- */
function t(k, v) {
  let s = (T[lang] && T[lang][k] != null) ? T[lang][k] : T.ar[k];
  if (s == null) return k;
  if (v) s = s.replace(/\{(\w+)\}/g, (m, n) => (v[n] != null ? v[n] : m));
  return s;
}
const num = (n) => n.toLocaleString(LANGS[lang].loc);
function h(tag, attrs, kids) {
  const el = document.createElement(tag);
  for (const k in (attrs || {})) {
    if (k === "class") el.className = attrs[k];
    else if (k === "text") el.textContent = attrs[k];
    else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), attrs[k]);
    else el.setAttribute(k, attrs[k]);
  }
  (kids || []).forEach((c) => { if (c) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
  return el;
}
function toast(s) {
  const el = $("toast"); el.textContent = s; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 2800);
}
function ago(ts) {
  const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return t("t_now");
  const m = Math.round(s / 60); if (m < 60) return t("t_min", { n: num(m) });
  const hh = Math.round(m / 60); if (hh < 24) return t("t_hour", { n: num(hh) });
  return t("t_day", { n: num(Math.round(hh / 24)) });
}
const expired = (r) => r.createdAt && Date.now() - r.createdAt > DAY;
function setLive(on, key) { liveOn = on; liveKey = key; $("dot").className = "dot" + (on ? "" : " off"); $("livetxt").textContent = t(key); }
function copy(s, ok) {
  try { navigator.clipboard.writeText(s).then(() => toast(t(ok || "copied")), () => toast(t("copy_manual"))); }
  catch (e) { toast(t("copy_manual")); }
}
function field(id, label, attrs) {
  return h("div", { class: "field" }, [h("label", { for: id, text: label }), h("input", Object.assign({ id, maxlength: "60", autocomplete: "off" }, attrs || {}))]);
}
let renderQueued = false;
function scheduleRender() { if (renderQueued) return; renderQueued = true; requestAnimationFrame(() => { renderQueued = false; render(); }); }
const phoneOk = (s) => /^[0-9+ ]{7,20}$/.test(s);
/* race a write against a timer: offline writes wait in Firebase's queue and finish later */
async function settle(p, ms) {
  const first = await Promise.race([p.then(() => "ok"), delay(ms).then(() => "slow")]);
  return first;
}

/* ---------- location ---------- */
async function getPosition(ask) {
  try {
    if (!isAndroid) {
      if (!ask || !navigator.geolocation) return null;
      return await new Promise((res) => navigator.geolocation.getCurrentPosition(
        (p) => res({ lat: p.coords.latitude, lng: p.coords.longitude }), () => res(null), { timeout: 8000, maximumAge: 120000 }));
    }
    let p = await Geolocation.checkPermissions();
    let ok = p.location === "granted" || p.coarseLocation === "granted";
    if (!ok && ask) { p = await Geolocation.requestPermissions(); ok = p.location === "granted" || p.coarseLocation === "granted"; }
    if (!ok) return null;
    const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: false, timeout: 8000, maximumAge: 120000 });
    return { lat: pos.coords.latitude, lng: pos.coords.longitude };
  } catch (e) { return null; }
}

/* ---------- nearby alerts (Android only) ---------- */
let deviceToken = null, pushListening = false;
function updateNotifStrip() {
  const box = $("notif");
  if (!isAndroid) { box.hidden = true; return; }
  const on = localStorage.getItem("alertsOn") === "1";
  box.hidden = false; box.className = "notif" + (on ? " ok" : "");
  $("notifTxt").textContent = t(on ? "notif_on" : "notif_off");
  $("notifBtn").hidden = on;
}
async function syncDevice() {
  if (!deviceToken) return;
  const pos = await getPosition(false);
  try { await store.registerDevice({ token: deviceToken, lang, lat: pos ? pos.lat : null, lng: pos ? pos.lng : null }); } catch (e) {}
}
async function startPush(ask) {
  if (!isAndroid) return;
  try {
    let p = await PushNotifications.checkPermissions();
    if (p.receive !== "granted" && ask) p = await PushNotifications.requestPermissions();
    if (p.receive !== "granted") { if (ask) toast(t("notif_denied")); return; }
    if (ask) await getPosition(true);
    if (!pushListening) {
      pushListening = true;
      await PushNotifications.addListener("registration", (tok) => { deviceToken = tok.value; syncDevice(); });
      await PushNotifications.addListener("registrationError", () => toast(t("notif_denied")));
      await PushNotifications.addListener("pushNotificationReceived", (n) => showAlertText(n.title || "", n.body || ""));
      try { await PushNotifications.createChannel({ id: "urgent", name: "Missing child alerts", importance: 5, visibility: 1, vibration: true }); } catch (e) {}
      CapApp.addListener("appStateChange", (s) => { if (s.isActive) syncDevice(); });
      setInterval(syncDevice, 10 * 60 * 1000);
    }
    await PushNotifications.register();
    localStorage.setItem("alertsOn", "1");
    updateNotifStrip();
  } catch (e) { if (ask) toast(t("notif_denied")); }
}
function showAlertText(title, text) {
  $("alerttitle").textContent = title; $("alerttext").textContent = text; $("alertbar").hidden = false;
}
$("alertclose").addEventListener("click", () => { $("alertbar").hidden = true; });
$("notifBtn").addEventListener("click", () => startPush(true));

/* ---------- reports ---------- */
function onReports(list, meta) {
  list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  if (!firstSnap) {
    list.forEach((r) => {
      if (!seen[r.id] && r.kind === "child" && r.ownerUid !== uid && !expired(r)) {
        showAlertText(t(r.mode === "lost" ? "a_lost" : "a_found") + (r.title || ""), (r.place ? (t("a_place") + r.place + " · ") : "") + t("a_open"));
      }
    });
  }
  list.forEach((r) => { seen[r.id] = 1; });
  firstSnap = false; reports = list;
  if (!meta || !meta.fromCache) setLive(true, "live_on");
  scheduleRender();
}
function render() {
  let shown = reports.filter((r) => !expired(r) && !removed.has(r.id) && (filter === "all" || r.kind === filter));
  shown.sort((a, b) => ((b.kind === "child" ? 1 : 0) - (a.kind === "child" ? 1 : 0)) || ((b.createdAt || 0) - (a.createdAt || 0)));
  const list = $("list"); list.textContent = "";
  shown.forEach((r) => list.appendChild(card(r)));
  $("empty").hidden = shown.length > 0;
}
function card(r) {
  const mine = r.ownerUid === uid;
  const li = h("li", { class: "card" + (r.kind === "child" ? " child" : "") });
  li.appendChild(h("div", { class: "row" }, [
    h("span", { class: "pill " + (r.mode === "lost" ? "lostp" : "foundp"), text: t(r.mode === "lost" ? "p_lost" : "p_found") }),
    h("span", { class: "pill " + (r.kind === "child" ? "childp" : ""), text: t(r.kind === "child" ? "p_child" : "p_item") }),
    (isAdmin && flagCounts[r.id]) ? h("span", { class: "pill childp", text: t("flagged", { n: num(flagCounts[r.id]) }) }) : null
  ]));
  li.appendChild(h("h3", { text: r.title || "—" }));
  if (r.desc) li.appendChild(h("p", { text: r.desc }));
  li.appendChild(h("div", { class: "meta", text: (r.place ? ("📍 " + r.place + " · ") : "") + ago(r.createdAt || Date.now()) }));
  const btns = h("div", { class: "btns" });
  const phoneBox = h("div", { class: "row" });
  const fillPhone = () => {
    phoneBox.textContent = "";
    phoneBox.appendChild(h("span", { class: "phone", text: r.phone || "—" }));
    phoneBox.appendChild(h("button", { class: "btn", type: "button", text: t("copy"), onclick: () => copy(r.phone) }));
    if (r.phone && /^[0-9+ ]{6,20}$/.test(r.phone)) phoneBox.appendChild(h("a", { class: "btn", href: "tel:" + r.phone.replace(/ /g, ""), text: t("call") }));
  };
  const showBtn = h("button", { class: "btn primary", type: "button", text: t("show_phone"), onclick: () => { revealed.add(r.id); showBtn.hidden = true; fillPhone(); } });
  btns.appendChild(showBtn);
  if (revealed.has(r.id)) { showBtn.hidden = true; fillPhone(); }
  if (mine || isAdmin) {
    const label = t(r.mode === "lost" ? "done_lost" : "done_found");
    const armed = (confirming.get(r.id) || 0) > Date.now();
    const b = h("button", { class: "btn" + (armed ? " danger" : ""), type: "button", text: armed ? t("confirm_del") : label, onclick: () => {
      if (!((confirming.get(r.id) || 0) > Date.now())) { confirming.set(r.id, Date.now() + 4000); scheduleRender(); setTimeout(scheduleRender, 4100); return; }
      confirming.delete(r.id); removeReport(r);
    } });
    btns.appendChild(b);
  }
  li.appendChild(btns); li.appendChild(phoneBox);
  if (r.mode === "found" && r.kind === "item") li.appendChild(h("div", { class: "meta", text: t("item_note") }));
  if (!mine && !isAdmin) {
    if (flagged[r.id]) li.appendChild(h("div", { class: "meta", text: t("reported") }));
    else li.appendChild(h("div", { class: "row" }, [h("button", { class: "btn small", type: "button", text: t("report"), onclick: () => flagReport(r) })]));
  }
  return li;
}
function removeReport(r) {
  removed.add(r.id); render();
  store.deleteReport(r.id, { asAdmin: isAdmin && r.ownerUid !== uid })
    .then(() => toast(t("deleted")))
    .catch(() => { removed.delete(r.id); render(); toast(t("del_fail")); });
}
function flagReport(r) {
  flagged[r.id] = 1; try { localStorage.setItem("flagged", JSON.stringify(flagged)); } catch (e) {}
  render();
  store.flagReport(r.id).then(() => toast(t("reported"))).catch(() => toast(t("report_fail")));
}

/* ---------- report form ---------- */
function setKind(k) {
  kind = k;
  document.querySelectorAll(".kind button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.k === k ? "true" : "false"));
  $("childWarn").hidden = k !== "child";
  const lost = mode === "lost";
  $("lblTitle").textContent = t(k === "child" ? (lost ? "lt_cl" : "lt_cf") : (lost ? "lt_il" : "lt_if"));
  $("lblDesc").textContent = t(k === "child" ? "ld_c" : (lost ? "ld_il" : "ld_if"));
  $("childWarn").textContent = t("warn_child") + " " + t("loc_note");
}
function sheetTexts() { $("sheetTitle").textContent = t(mode === "lost" ? "lost_title" : "found_title"); $("sheetSub").textContent = t(mode === "lost" ? "lost_sub" : "found_sub"); }
function openForm(m) { mode = m; sheetTexts(); $("form").reset(); setKind("child"); $("err").textContent = ""; $("sheetwrap").hidden = false; $("f-title").focus(); }
const closeForm = () => { $("sheetwrap").hidden = true; };
function buildChips() {
  const box = $("placeChips"); box.textContent = "";
  t("places").forEach((p) => box.appendChild(h("button", { class: "chip", type: "button", text: p, onclick: () => { $("f-place").value = p; } })));
}
let busy = false;
async function submitForm(e) {
  e.preventDefault(); if (busy) return;
  const title = $("f-title").value.trim(), phone = $("f-phone").value.trim();
  if (!title) { $("err").textContent = t(kind === "child" ? "err_tc" : "err_ti"); $("f-title").focus(); return; }
  if (!phoneOk(phone)) { $("err").textContent = t("err_phone"); $("f-phone").focus(); return; }
  busy = true; $("submit").disabled = true;
  try {
    const pos = await getPosition(kind === "child");
    const rec = { mode, kind, title, desc: $("f-desc").value.trim(), place: $("f-place").value.trim(), phone };
    if (pos) { rec.lat = pos.lat; rec.lng = pos.lng; }
    const p = store.createReport(rec);
    p.catch(() => toast(t("err_net")));
    const r = await settle(p, 5000);
    closeForm(); toast(t(r === "ok" ? "posted" : "queued"));
  } catch (err) {
    $("err").textContent = t(err && err.code === "permission-denied" ? "err_perm" : "err_net");
  }
  busy = false; $("submit").disabled = false;
}

/* ---------- child protection cards (private to this phone's account) ---------- */
function openCards() { cardsMode = "list"; showId = null; $("cardsWrap").hidden = false; renderCards(); }
const closeCards = () => { $("cardsWrap").hidden = true; };
function renderCards() {
  const s = $("cardsSheet"); s.textContent = "";
  if (cardsMode === "add") {
    s.appendChild(h("h2", { text: t("c_add") }));
    s.appendChild(field("c-name", t("c_name")));
    s.appendChild(field("c-age", t("c_age"), { inputmode: "numeric", maxlength: "3" }));
    s.appendChild(field("c-phone", t("c_phone"), { type: "tel", inputmode: "tel", maxlength: "20" }));
    s.appendChild(field("c-phone2", t("c_phone2"), { type: "tel", inputmode: "tel", maxlength: "20" }));
    s.appendChild(field("c-clothes", t("c_clothes")));
    const er = h("p", { class: "err", role: "status" }); s.appendChild(er);
    s.appendChild(h("div", { class: "formbtns" }, [
      h("button", { class: "btn", type: "button", text: t("cancel"), onclick: () => { cardsMode = "list"; renderCards(); } }),
      h("button", { class: "btn primary", type: "button", text: t("c_save"), onclick: () => {
        const name = $("c-name").value.trim(), ph = $("c-phone").value.trim();
        if (!name || !phoneOk(ph)) { er.textContent = t("c_need"); return; }
        store.saveCard({ name, age: $("c-age").value.trim(), phone: ph, phone2: $("c-phone2").value.trim(), clothes: $("c-clothes").value.trim() });
        cardsMode = "list"; renderCards(); toast(t("c_saved"));
      } })
    ]));
    return;
  }
  if (cardsMode === "show") {
    const c = cards.filter((x) => x.id === showId)[0];
    if (!c) { cardsMode = "list"; renderCards(); return; }
    s.appendChild(h("div", { class: "idcard" }, [
      h("div", { class: "hl", text: t("c_found_him") }),
      h("div", { class: "nm", text: c.name + (c.age ? (" · " + c.age) : "") }),
      h("div", { class: "ph", text: c.phone }),
      c.phone2 ? h("div", { class: "ph", text: c.phone2 }) : null,
      c.clothes ? h("div", { text: c.clothes }) : null,
      h("div", { class: "meta", text: new Date().toLocaleDateString(LANGS[lang].loc) })
    ]));
    s.appendChild(h("p", { class: "sub", text: t("c_hint") }));
    s.appendChild(h("button", { class: "btn wide", type: "button", text: t("c_close"), onclick: () => { cardsMode = "list"; renderCards(); } }));
    return;
  }
  s.appendChild(h("h2", { text: t("cards_title") }));
  s.appendChild(h("p", { class: "sub", text: t("cards_sub") }));
  if (!cards.length) s.appendChild(h("p", { class: "meta", text: t("c_empty") }));
  cards.forEach((c) => {
    s.appendChild(h("div", { class: "cardrow" }, [
      h("b", { text: c.name + (c.age ? (" · " + c.age) : "") }),
      h("div", { class: "btns" }, [
        h("button", { class: "btn primary", type: "button", text: t("c_show"), onclick: () => { cardsMode = "show"; showId = c.id; renderCards(); } }),
        h("button", { class: "btn", type: "button", text: t("c_lost_now"), onclick: () => {
          closeCards(); openForm("lost"); setKind("child");
          $("f-title").value = c.name + (c.age ? (" (" + c.age + ")") : ""); $("f-desc").value = c.clothes || ""; $("f-phone").value = c.phone || "";
        } }),
        h("button", { class: "btn small", type: "button", text: t("c_del"), onclick: () => store.deleteCard(c.id) })
      ])
    ]));
  });
  s.appendChild(h("div", { class: "formbtns" }, [
    h("button", { class: "btn", type: "button", text: t("c_close"), onclick: closeCards }),
    h("button", { class: "btn primary", type: "button", text: t("c_add"), onclick: () => { cardsMode = "add"; renderCards(); $("c-name").focus(); } })
  ]));
}
function watchCards() {
  if (cardsUnsub) { cardsUnsub(); cardsUnsub = null; }
  cards = [];
  cardsUnsub = store.subscribeCards((l) => { cards = l; if (!$("cardsWrap").hidden && cardsMode === "list") renderCards(); });
}

/* ---------- friends group ---------- */
const newCode = () => { const a = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; let c = ""; for (let i = 0; i < 6; i++) c += a.charAt(Math.floor(Math.random() * a.length)); return c; };
const persistGrp = () => { try { if (grp) localStorage.setItem("grp", JSON.stringify(grp)); else localStorage.removeItem("grp"); } catch (e) {} };
function watchGroup() {
  if (memUnsub) { memUnsub(); memUnsub = null; }
  members = [];
  if (!grp) return;
  memUnsub = store.subscribeMembers(grp.code, (l) => { members = l; if (!$("groupWrap").hidden) renderMembers(); });
}
const mine = () => members.filter((m) => m.uid === uid)[0] || {};
function saveMe(patch) {
  const cur = mine();
  const rec = { name: grp.name, place: cur.place || "", note: cur.note || "", help: !!cur.help };
  Object.keys(patch).forEach((k) => { rec[k] = patch[k]; });
  return store.saveMember(grp.code, rec);
}
function openGroup() { $("groupWrap").hidden = false; renderGroup(); }
const closeGroup = () => { $("groupWrap").hidden = true; };
function renderMembers() {
  const box = $("g-list"); if (!box) return; box.textContent = "";
  const act = members.filter((m) => Date.now() - (m.at || 0) < GTTL || m.uid === uid);
  act.sort((a, b) => ((b.help ? 1 : 0) - (a.help ? 1 : 0)) || ((b.at || 0) - (a.at || 0)));
  if (act.filter((m) => m.uid !== uid).length === 0) box.appendChild(h("p", { class: "meta", text: t("g_none") }));
  act.forEach((m) => {
    const self = m.uid === uid;
    box.appendChild(h("div", { class: "cardrow" + (m.help ? " help" : "") }, [
      h("div", { class: "row" }, [h("b", { text: (m.name || "—") + (self ? (" (" + t("g_me") + ")") : "") }), m.help ? h("span", { class: "pill childp", text: t("g_help") }) : null]),
      h("p", { text: m.place || t("g_no_place") }),
      m.note ? h("div", { class: "meta", text: "📍 " + m.note }) : null,
      h("div", { class: "meta", text: ago(m.at || Date.now()) })
    ]));
  });
}
function renderGroup() {
  const s = $("groupSheet"); s.textContent = "";
  const closeBtn = h("button", { class: "btn", type: "button", text: t("c_close"), onclick: closeGroup });
  s.appendChild(h("h2", { text: t("g_title") }));
  if (!grp) {
    s.appendChild(h("p", { class: "sub", text: t("g_sub") }));
    s.appendChild(field("g-name", t("g_name"), { maxlength: "40" }));
    const er = h("p", { class: "err", role: "status" });
    const go = (code) => {
      const name = $("g-name").value.trim();
      if (!name) { er.textContent = t("g_need_name"); $("g-name").focus(); return; }
      if (!code) { er.textContent = t("g_need_code"); $("g-code").focus(); return; }
      grp = { code, name }; persistGrp(); watchGroup();
      saveMe({}).then(renderGroup).catch(() => { grp = null; persistGrp(); watchGroup(); er.textContent = t("g_fail"); });
    };
    s.appendChild(h("div", { class: "formbtns" }, [h("button", { class: "btn primary", type: "button", text: t("g_create"), onclick: () => go(newCode()) })]));
    s.appendChild(h("div", { style: "height:14px" }));
    s.appendChild(field("g-code", t("g_code"), { maxlength: "8", autocapitalize: "characters" }));
    s.appendChild(er);
    s.appendChild(h("div", { class: "formbtns" }, [closeBtn, h("button", { class: "btn primary", type: "button", text: t("g_join"), onclick: () => go($("g-code").value.trim().toUpperCase()) })]));
    return;
  }
  const me = mine();
  s.appendChild(h("div", { class: "idcard" }, [
    h("div", { class: "meta", text: t("g_code_label") }),
    h("div", { class: "ph", text: grp.code }),
    h("button", { class: "btn", type: "button", text: t("g_share"), onclick: () => copy(t("g_invite", { c: grp.code }), "g_invite_copied") })
  ]));
  s.appendChild(h("h3", { text: t("g_here") }));
  s.appendChild(h("p", { class: "sub", text: t("g_note_priv") }));
  const chips = h("div", { class: "chips" });
  t("places").forEach((p) => chips.appendChild(h("button", { class: "chip", type: "button", text: p, onclick: () => { $("g-place").value = p; } })));
  const fp = field("g-place", t("g_place"), { maxlength: "80" }); fp.appendChild(chips);
  s.appendChild(fp);
  s.appendChild(field("g-note", t("g_note"), { maxlength: "80", placeholder: t("g_note_ph") }));
  $("g-place").value = me.place || ""; $("g-note").value = me.note || "";
  const cur = () => ({ place: $("g-place").value.trim(), note: $("g-note").value.trim() });
  s.appendChild(h("div", { class: "formbtns" }, [
    h("button", { class: "btn primary", type: "button", text: t("g_update"), onclick: () => {
      const p = cur(); p.help = false;
      saveMe(p).then(() => toast(t("g_updated"))).catch(() => toast(t("g_fail")));
    } }),
    h("button", { class: "btn " + (me.help ? "" : "danger"), type: "button", text: t(me.help ? "g_ok" : "g_lost"), onclick: () => {
      const p = cur(); p.help = !mine().help;
      saveMe(p).then(renderGroup).catch(() => toast(t("g_fail")));
    } })
  ]));
  s.appendChild(h("h3", { text: t("g_members") }));
  s.appendChild(h("div", { id: "g-list" }));
  renderMembers();
  s.appendChild(h("div", { class: "formbtns" }, [closeBtn, h("button", { class: "btn small", type: "button", text: t("g_leave"), onclick: () => {
    store.leaveGroup(grp.code).catch(() => {}); grp = null; persistGrp(); watchGroup(); renderGroup();
  } })]));
}

/* ---------- something suspicious: 911, or a note for the app admin ---------- */
function openSus() { $("susWrap").hidden = false; renderSus(); }
const closeSus = () => { $("susWrap").hidden = true; };
function renderSus() {
  const s = $("susSheet"); s.textContent = "";
  s.appendChild(h("h2", { text: t("sus_title") }));
  s.appendChild(h("div", { class: "idcard" }, [
    h("div", { class: "meta", text: t("sus_free") }),
    h("div", { class: "ph", text: "911" }),
    h("div", { class: "btns", style: "justify-content:center" }, [
      h("a", { class: "btn primary", href: "tel:911", text: t("sus_call") }),
      h("button", { class: "btn", type: "button", text: t("copy"), onclick: () => copy("911") })
    ])
  ]));
  s.appendChild(h("h3", { text: t("sus_tips_t") }));
  const ul = h("ul", { class: "suslist" });
  ["sus_t1", "sus_t2", "sus_t3", "sus_t4"].forEach((k) => ul.appendChild(h("li", { text: t(k) })));
  s.appendChild(ul);
  s.appendChild(h("h3", { text: t("sus_note_t") }));
  s.appendChild(h("div", { class: "warn", text: t("sus_warn") }));
  s.appendChild(h("div", { class: "field" }, [h("label", { for: "s-text", text: t("sus_what") }), h("textarea", { id: "s-text", maxlength: "300" })]));
  s.appendChild(field("s-place", t("lbl_place"), { maxlength: "80" }));
  const er = h("p", { class: "err", role: "status" }); s.appendChild(er);
  const send = h("button", { class: "btn primary", type: "button", text: t("sus_send"), onclick: async () => {
    const txt = $("s-text").value.trim();
    if (!txt) { er.textContent = t("sus_need"); $("s-text").focus(); return; }
    send.disabled = true;
    try {
      const p = store.postAlert({ text: txt, place: $("s-place").value.trim() });
      p.catch(() => toast(t("sus_fail")));
      const r = await settle(p, 5000);
      closeSus(); toast(t(r === "ok" ? "sus_sent" : "queued"));
    } catch (e) { er.textContent = t("sus_fail"); }
    send.disabled = false;
  } });
  s.appendChild(h("div", { class: "formbtns" }, [h("button", { class: "btn", type: "button", text: t("c_close"), onclick: closeSus }), send]));
}

/* ---------- admin: sign in, dashboard ---------- */
let brandTaps = 0, brandTimer = null;
$("brand").addEventListener("click", () => {
  brandTaps++; clearTimeout(brandTimer); brandTimer = setTimeout(() => { brandTaps = 0; }, 3000);
  if (brandTaps >= 5) { brandTaps = 0; if (isAdmin) openAdmin(); else { $("al-err").textContent = ""; $("adminLoginWrap").hidden = false; $("al-email").focus(); } }
});
const closeAdminLogin = () => { $("adminLoginWrap").hidden = true; };
$("al-cancel").addEventListener("click", closeAdminLogin);
$("adminLoginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  try { await store.adminSignIn($("al-email").value.trim(), $("al-pass").value); closeAdminLogin(); $("al-pass").value = ""; toast("تم الدخول"); }
  catch (err) { $("al-err").textContent = "تعذّر الدخول. تحقق من البيانات."; }
});
function stopAdmin() { adminUnsubs.forEach((u) => { try { u(); } catch (e) {} }); adminUnsubs = []; firstAlerts = true; flagCounts = {}; stats = {}; allAlerts = []; allMembers = []; }
function startAdmin() {
  stopAdmin();
  if (!isAdmin) return;
  adminUnsubs.push(store.subscribeFlags((c) => { flagCounts = c; scheduleRender(); refreshAdmin(); }));
  adminUnsubs.push(store.subscribeStats((s) => { stats = s || {}; refreshAdmin(); }));
  adminUnsubs.push(store.subscribeAllMembers((l) => { allMembers = l; refreshAdmin(); }));
  adminUnsubs.push(store.subscribeAlerts((list) => {
    if (!firstAlerts) list.forEach((a) => { if (!seenAlerts[a.id]) showAlertText("ملاحظة مريبة جديدة", (a.place ? (a.place + " · ") : "") + (a.text || "")); });
    list.forEach((a) => { seenAlerts[a.id] = 1; }); firstAlerts = false; allAlerts = list;
    $("btnAdmin").textContent = list.length ? ("لوحة الإدارة (" + num(list.length) + " ملاحظة مريبة)") : "لوحة الإدارة";
    refreshAdmin();
  }));
}
const refreshAdmin = () => { if (!$("adminWrap").hidden) renderAdmin(); };
function openAdmin() { $("adminWrap").hidden = false; renderAdmin(); }
const closeAdmin = () => { $("adminWrap").hidden = true; };
const tile = (label, val) => h("div", { class: "tile" }, [h("div", { class: "tv", text: num(val) }), h("div", { class: "tl", text: label })]);
function renderAdmin() {
  const s = $("adminSheet"); s.textContent = "";
  const live = reports.filter((r) => !expired(r));
  const cnt = (f) => live.filter(f).length;
  s.appendChild(h("h2", { text: "لوحة الإدارة" }));
  s.appendChild(h("p", { class: "sub", text: "الأرقام الحية لآخر 24 ساعة، والإجمالية تُحسب منذ تشغيل الخادم." }));
  s.appendChild(h("h3", { class: "sec", text: "ملاحظات مريبة (" + num(allAlerts.length) + ")" }));
  if (!allAlerts.length) s.appendChild(h("p", { class: "meta", text: "لا توجد ملاحظات." }));
  allAlerts.forEach((a) => s.appendChild(h("div", { class: "cardrow help" }, [
    h("p", { text: a.text || "" }),
    h("div", { class: "meta", text: (a.place ? (a.place + " · ") : "") + ago(a.at || Date.now()) }),
    h("div", { class: "btns" }, [h("button", { class: "btn small", type: "button", text: "تمت المراجعة، احذفها", onclick: () => store.deleteAlert(a.id) })])
  ])));
  s.appendChild(h("h3", { class: "sec", text: "الآن" }));
  s.appendChild(h("div", { class: "tiles" }, [
    tile("بلاغات نشطة", live.length), tile("أطفال", cnt((r) => r.kind === "child")), tile("أغراض", cnt((r) => r.kind === "item")),
    tile("مفقود", cnt((r) => r.mode === "lost")), tile("تم العثور عليه", cnt((r) => r.mode === "found"))
  ]));
  const posted = stats.posted || 0, resolved = stats.resolved || 0;
  s.appendChild(h("h3", { class: "sec", text: "الإجمالي" }));
  s.appendChild(h("div", { class: "tiles" }, [
    tile("بلاغات منشورة", posted), tile("تم تسليمها", resolved), tile("انتهت دون تسليم", stats.expired || 0),
    tile("نسبة التسليم %", posted ? Math.round(resolved * 100 / posted) : 0), tile("بلاغات أطفال", stats.child || 0)
  ]));
  const buckets = new Array(24).fill(0);
  live.forEach((r) => { const ha = Math.floor((Date.now() - (r.createdAt || 0)) / 3600000); if (ha >= 0 && ha < 24) buckets[23 - ha]++; });
  const mx = Math.max.apply(null, buckets.concat([1]));
  s.appendChild(h("h3", { class: "sec", text: "البلاغات خلال آخر 24 ساعة" }));
  const bars = h("div", { class: "bars" });
  buckets.forEach((v) => { const b = h("i", { title: String(v) }); b.style.height = Math.round(v * 100 / mx) + "%"; bars.appendChild(b); });
  s.appendChild(bars);
  s.appendChild(h("div", { class: "barlbl" }, [h("span", { text: "-24h" }), h("span", { text: "الآن" })]));
  const pc = stats.byPlace || {};
  const top = Object.keys(pc).sort((a, b) => pc[b] - pc[a]).slice(0, 6);
  s.appendChild(h("h3", { class: "sec", text: "أكثر الأماكن تكراراً" }));
  if (!top.length) s.appendChild(h("p", { class: "meta", text: "لا توجد بيانات بعد." }));
  top.forEach((k) => s.appendChild(h("div", { class: "toprow" }, [h("span", { text: k }), h("b", { text: num(pc[k]) })])));
  const gm = allMembers.filter((g) => Date.now() - (g.at || 0) < GTTL);
  const codes = {}; gm.forEach((g) => { if (g.code) codes[g.code] = 1; });
  s.appendChild(h("h3", { class: "sec", text: "مجموعات الأصدقاء" }));
  s.appendChild(h("div", { class: "tiles" }, [tile("مجموعات نشطة", Object.keys(codes).length), tile("أعضاء نشطون", gm.length), tile("يحتاجون مساعدة", gm.filter((g) => g.help).length)]));
  const fl = live.filter((r) => flagCounts[r.id]);
  s.appendChild(h("h3", { class: "sec", text: "بلاغات عليها إبلاغ (" + num(fl.length) + ")" }));
  if (!fl.length) s.appendChild(h("p", { class: "meta", text: "لا شيء بحاجة لمراجعة." }));
  fl.forEach((r) => {
    const del = h("button", { class: "btn small", type: "button", text: "حذف", onclick: () => {
      if (!del.dataset.sure) { del.dataset.sure = "1"; del.textContent = "تأكيد الحذف"; del.classList.add("danger"); return; }
      removeReport(r);
    } });
    s.appendChild(h("div", { class: "cardrow" }, [
      h("div", { class: "row" }, [h("b", { text: r.title || "—" }), h("span", { class: "pill childp", text: "إبلاغات: " + num(flagCounts[r.id]) })]),
      r.desc ? h("p", { text: r.desc }) : null,
      h("div", { class: "meta", text: (r.place || "") + " · " + ago(r.createdAt || Date.now()) }),
      h("div", { class: "btns" }, [del])
    ]));
  });
  s.appendChild(h("div", { class: "formbtns" }, [
    h("button", { class: "btn small", type: "button", text: "خروج من الإدارة", onclick: async () => { closeAdmin(); await store.adminSignOut(); } }),
    h("button", { class: "btn", type: "button", text: "إغلاق", onclick: closeAdmin })
  ]));
}
async function onAuthChanged(newUid) {
  uid = newUid;
  isAdmin = await store.probeAdmin();
  $("btnAdmin").hidden = !isAdmin;
  if (!isAdmin) $("btnAdmin").textContent = "لوحة الإدارة";
  startAdmin(); watchCards(); watchGroup(); scheduleRender();
}

/* ---------- language ---------- */
function applyLang() {
  const cfg = LANGS[lang];
  ["wrap", "sheetwrap", "cardsWrap", "groupWrap", "susWrap", "toast"].forEach((id) => { $(id).dir = cfg.dir; $(id).lang = lang; });
  document.documentElement.lang = lang; document.documentElement.dir = cfg.dir;
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
  $("lang").value = lang;
  buildChips(); sheetTexts(); setKind(kind); setLive(liveOn, liveKey); updateNotifStrip(); render();
  if (!$("cardsWrap").hidden) renderCards();
  if (!$("groupWrap").hidden) renderGroup();
  if (!$("susWrap").hidden) renderSus();
}

/* ---------- wiring ---------- */
$("btnLost").addEventListener("click", () => openForm("lost"));
$("btnFound").addEventListener("click", () => openForm("found"));
$("btnCards").addEventListener("click", openCards);
$("btnGroup").addEventListener("click", openGroup);
$("btnSus").addEventListener("click", openSus);
$("btnAdmin").addEventListener("click", openAdmin);
$("cancel").addEventListener("click", closeForm);
$("form").addEventListener("submit", submitForm);
$("lang").addEventListener("change", () => { lang = $("lang").value; try { localStorage.setItem("lang", lang); } catch (e) {} applyLang(); syncDevice(); });
document.querySelectorAll(".kind button").forEach((b) => b.addEventListener("click", () => setKind(b.dataset.k)));
document.querySelectorAll(".tab").forEach((b) => b.addEventListener("click", () => {
  filter = b.dataset.f;
  document.querySelectorAll(".tab").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
  render();
}));
const overlays = [["sheetwrap", closeForm], ["cardsWrap", closeCards], ["groupWrap", closeGroup], ["susWrap", closeSus], ["adminWrap", closeAdmin], ["adminLoginWrap", closeAdminLogin]];
overlays.forEach(([id, fn]) => $(id).addEventListener("click", (e) => { if (e.target === $(id)) fn(); }));
function closeTopOverlay() {
  for (const [id, fn] of overlays) if (!$(id).hidden) { fn(); return true; }
  return false;
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeTopOverlay(); });
if (Capacitor.isNativePlatform()) {
  CapApp.addListener("backButton", () => { if (!closeTopOverlay()) CapApp.minimizeApp(); });
}
const setOffline = () => { $("offline").hidden = navigator.onLine; };
window.addEventListener("online", setOffline); window.addEventListener("offline", setOffline);
setInterval(() => { if (reports.length) render(); }, 60000);

/* ---------- start ---------- */
applyLang(); setOffline();
(async function boot() {
  try {
    store.onAuth(onAuthChanged);
    const first = await store.init();
    await onAuthChanged(first);
    store.subscribeReports(onReports, () => setLive(false, "live_drop"));
    setTimeout(() => { if (!liveOn) setLive(false, "live_unreach"); }, 10000);
    if (isAndroid && localStorage.getItem("alertsOn") === "1") startPush(false);
  } catch (e) { setLive(false, "live_unreach"); }
})();
