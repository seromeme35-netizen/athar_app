/* In-memory replacement for src/store-firebase.js, used only for browser tests. */
const DAY = 24 * 3600 * 1000;
let me = "me-uid", admin = false;
const authCbs = [];
let reports = [], flags = [], alerts = [], cards = [], members = {}, allMembers = [], stats = {};
let repSubs = [], flagSubs = [], alertSubs = [], statSubs = [], memSubs = [], allMemSubs = [], cardSubs = [];
let seq = 0;
const nid = (p) => p + (++seq);
const fire = (subs, fn) => subs.forEach((s) => s(fn ? fn() : undefined));

const pushReports = () => repSubs.forEach((cb) => cb(reports.slice(), { fromCache: false }));
const pushFlags = () => flagSubs.forEach((cb) => { const c = {}; flags.forEach((f) => { c[f.reportId] = (c[f.reportId] || 0) + 1; }); cb(c); });
const pushAlerts = () => alertSubs.forEach((cb) => cb(alerts.slice()));
const pushStats = () => statSubs.forEach((cb) => cb(stats));
const pushMembers = (code) => (memSubs[code] || []).forEach((cb) => cb((members[code] || []).slice()));
const pushAllMembers = () => allMemSubs.forEach((cb) => cb(allMembers.slice()));

export function init() { return Promise.resolve(me); }
export function onAuth(cb) { authCbs.push(cb); }
export async function probeAdmin() { return admin; }
export async function adminSignIn(email, pw) {
  if (pw !== "right") throw new Error("bad");
  me = "admin-uid"; admin = true; authCbs.forEach((f) => f(me));
}
export async function adminSignOut() { me = "me-uid"; admin = false; authCbs.forEach((f) => f(me)); }

export function subscribeReports(cb) { repSubs.push(cb); setTimeout(() => cb(reports.slice(), { fromCache: false }), 0); return () => { repSubs = repSubs.filter((x) => x !== cb); }; }
export async function createReport(rec) { reports.unshift({ id: nid("r"), ownerUid: me, createdAt: Date.now(), ...rec }); pushReports(); }
export async function deleteReport(id) { reports = reports.filter((r) => r.id !== id); pushReports(); }
export async function flagReport(id) { flags.push({ reportId: id, uid: me }); pushFlags(); }

export function subscribeFlags(cb) { flagSubs.push(cb); pushFlags(); return () => { flagSubs = flagSubs.filter((x) => x !== cb); }; }
export function subscribeAlerts(cb) { alertSubs.push(cb); cb(alerts.slice()); return () => { alertSubs = alertSubs.filter((x) => x !== cb); }; }
export async function deleteAlert(id) { alerts = alerts.filter((a) => a.id !== id); pushAlerts(); }
export function subscribeStats(cb) { statSubs.push(cb); cb(stats); return () => { statSubs = statSubs.filter((x) => x !== cb); }; }
export function subscribeAllMembers(cb) { allMemSubs.push(cb); cb(allMembers.slice()); return () => { allMemSubs = allMemSubs.filter((x) => x !== cb); }; }
export async function postAlert(rec) { alerts.unshift({ id: nid("a"), at: Date.now(), ...rec }); pushAlerts(); }

export function subscribeCards(cb) { cardSubs.push(cb); cb(cards.slice()); return () => { cardSubs = cardSubs.filter((x) => x !== cb); }; }
export async function saveCard(rec) { cards.push({ id: nid("c"), ...rec }); cardSubs.forEach((cb) => cb(cards.slice())); }
export async function deleteCard(id) { cards = cards.filter((c) => c.id !== id); cardSubs.forEach((cb) => cb(cards.slice())); }

export async function saveMember(code, rec) {
  const list = (members[code] = members[code] || []);
  const i = list.findIndex((m) => m.uid === me);
  const m = { uid: me, name: rec.name, place: rec.place || "", note: rec.note || "", help: !!rec.help, at: Date.now() };
  if (i >= 0) list[i] = m; else list.push(m);
  pushMembers(code);
}
export async function leaveGroup(code) { members[code] = (members[code] || []).filter((m) => m.uid !== me); pushMembers(code); }
export function subscribeMembers(code, cb) {
  (memSubs[code] = memSubs[code] || []).push(cb); setTimeout(() => cb((members[code] || []).slice()), 0);
  return () => { memSubs[code] = (memSubs[code] || []).filter((x) => x !== cb); };
}
export const registered = [];
export async function registerDevice(rec) { registered.push(rec); }

/* test hooks */
if (typeof window !== "undefined") {
  window.__mock = {
    injectReport(rec) { reports.unshift({ id: nid("x"), ownerUid: "someone-else", createdAt: Date.now(), ...rec }); pushReports(); },
    setAdmin(v) { admin = v; authCbs.forEach((f) => f(me)); },
    addFlag(id) { flags.push({ reportId: id, uid: "other" }); pushFlags(); },
    addAlert(rec) { alerts.unshift({ id: nid("a"), at: Date.now(), ...rec }); pushAlerts(); },
    setStats(s) { stats = s; pushStats(); },
    setAllMembers(l) { allMembers = l; pushAllMembers(); },
    reports: () => reports, registered: () => registered
  };
}
