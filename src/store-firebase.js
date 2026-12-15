/* All reads and writes to Firebase live here. The UI never imports Firebase directly,
   so tests can swap this file for test/mock-store.js. */
import { initializeApp } from "firebase/app";
import {
  getAuth, signInAnonymously, onAuthStateChanged, signInWithEmailAndPassword, signOut
} from "firebase/auth";
import {
  initializeFirestore, persistentLocalCache, collection, collectionGroup, doc, getDoc, setDoc,
  addDoc, deleteDoc, updateDoc, onSnapshot, query, where, orderBy, limit, serverTimestamp, Timestamp
} from "firebase/firestore";
import { firebaseConfig } from "./firebase-config.js";
import { cellOf } from "./geo.js";

const DAY = 24 * 3600 * 1000;
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = initializeFirestore(app, {
  experimentalAutoDetectLongPolling: true,
  localCache: persistentLocalCache()
});

const authListeners = [];
const uid = () => (auth.currentUser ? auth.currentUser.uid : null);
const ms = (v) => (v && typeof v.toMillis === "function" ? v.toMillis() : (typeof v === "number" ? v : Date.now()));
const dataOf = (d) => d.data({ serverTimestamps: "estimate" });

/* ---------- auth ---------- */
export function init() {
  return new Promise((resolve, reject) => {
    let first = true;
    onAuthStateChanged(auth, async (u) => {
      if (u) {
        if (first) { first = false; resolve(u.uid); }
        authListeners.forEach((f) => f(u.uid));
      } else {
        try { await signInAnonymously(auth); }
        catch (e) { if (first) { first = false; reject(e); } }
      }
    });
  });
}
export function onAuth(cb) { authListeners.push(cb); }
export function adminSignIn(email, password) { return signInWithEmailAndPassword(auth, email, password); }
export function adminSignOut() { return signOut(auth); }
export async function probeAdmin() {
  try { await getDoc(doc(db, "meta", "stats")); return true; } catch (e) { return false; }
}

/* ---------- reports ---------- */
function report(d) {
  const x = dataOf(d);
  return { id: d.id, ownerUid: x.ownerUid, mode: x.mode, kind: x.kind, title: x.title, desc: x.desc,
    place: x.place, phone: x.phone, lat: x.lat, lng: x.lng, createdAt: ms(x.createdAt) };
}
export function subscribeReports(cb, onErr) {
  const since = Timestamp.fromMillis(Date.now() - DAY);
  const q = query(collection(db, "reports"), where("createdAt", ">", since), orderBy("createdAt", "desc"), limit(400));
  return onSnapshot(q, (snap) => cb(snap.docs.map(report), { fromCache: snap.metadata.fromCache }), onErr);
}
export function createReport(rec) {
  const data = {
    ownerUid: uid(), mode: rec.mode, kind: rec.kind, title: rec.title, desc: rec.desc || "",
    place: rec.place || "", phone: rec.phone, createdAt: serverTimestamp()
  };
  if (typeof rec.lat === "number" && typeof rec.lng === "number") { data.lat = rec.lat; data.lng = rec.lng; }
  return addDoc(collection(db, "reports"), data);
}
export async function deleteReport(id, opts) {
  const ref = doc(db, "reports", id);
  if (opts && opts.asAdmin) await updateDoc(ref, { removedByAdmin: true });
  await deleteDoc(ref);
}
export function flagReport(id) {
  return setDoc(doc(db, "flags", id + "_" + uid()), { reportId: id, uid: uid(), at: serverTimestamp() });
}

/* ---------- admin ---------- */
export function subscribeFlags(cb) {
  return onSnapshot(collection(db, "flags"), (snap) => {
    const c = {};
    snap.docs.forEach((d) => { const r = d.data().reportId; c[r] = (c[r] || 0) + 1; });
    cb(c);
  }, () => {});
}
export function subscribeAlerts(cb) {
  const q = query(collection(db, "alerts"), orderBy("at", "desc"), limit(100));
  return onSnapshot(q, (snap) => cb(snap.docs.map((d) => {
    const x = dataOf(d); return { id: d.id, text: x.text, place: x.place, at: ms(x.at) };
  })), () => {});
}
export function deleteAlert(id) { return deleteDoc(doc(db, "alerts", id)); }
export function subscribeStats(cb) {
  return onSnapshot(doc(db, "meta", "stats"), (d) => cb(d.exists() ? d.data() : {}), () => {});
}
export function subscribeAllMembers(cb) {
  const q = query(collectionGroup(db, "members"), limit(3000));
  return onSnapshot(q, (snap) => cb(snap.docs.map((d) => {
    const x = dataOf(d); return { uid: d.id, code: x.code, help: !!x.help, at: ms(x.at) };
  })), () => {});
}
export function postAlert(rec) {
  return addDoc(collection(db, "alerts"), { ownerUid: uid(), text: rec.text, place: rec.place || "", at: serverTimestamp() });
}

/* ---------- private child cards ---------- */
export function subscribeCards(cb) {
  const u = uid(); if (!u) return () => {};
  return onSnapshot(collection(db, "users", u, "cards"), (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), () => {});
}
export function saveCard(rec) {
  return addDoc(collection(db, "users", uid(), "cards"), {
    name: rec.name, age: rec.age || "", phone: rec.phone, phone2: rec.phone2 || "", clothes: rec.clothes || ""
  });
}
export function deleteCard(id) { return deleteDoc(doc(db, "users", uid(), "cards", id)); }

/* ---------- friends group: groups/<code>/members/<uid>. Knowing the code is the only way in. ---------- */
export function saveMember(code, rec) {
  return setDoc(doc(db, "groups", code, "members", uid()), {
    code, name: rec.name, place: rec.place || "", note: rec.note || "", help: !!rec.help, at: serverTimestamp()
  });
}
export function leaveGroup(code) { return deleteDoc(doc(db, "groups", code, "members", uid())); }
export function subscribeMembers(code, cb) {
  return onSnapshot(collection(db, "groups", code, "members"), (snap) => cb(snap.docs.map((d) => {
    const x = dataOf(d);
    return { uid: d.id, name: x.name, place: x.place, note: x.note, help: !!x.help, at: ms(x.at) };
  })), () => {});
}

/* ---------- this phone, for nearby alerts ---------- */
export function registerDevice(rec) {
  const hasPos = typeof rec.lat === "number" && typeof rec.lng === "number";
  return setDoc(doc(db, "devices", uid()), {
    token: rec.token, lang: rec.lang || "ar",
    lat: hasPos ? rec.lat : null, lng: hasPos ? rec.lng : null,
    cell: hasPos ? cellOf(rec.lat, rec.lng) : null,
    at: serverTimestamp()
  });
}
