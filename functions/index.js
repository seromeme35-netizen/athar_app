const { onDocumentCreated, onDocumentDeleted } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { setGlobalOptions, logger } = require("firebase-functions/v2");
const admin = require("firebase-admin");
const L = require("./lib.js");

admin.initializeApp();
const db = admin.firestore();
const { FieldValue, Timestamp } = admin.firestore;

// Keep the region next to the Firestore database (europe-west1 / Belgium).
setGlobalOptions({ region: "europe-west1", maxInstances: 20 });

const ms = (v) => (v && typeof v.toMillis === "function" ? v.toMillis() : 0);

/* A new report: count it, and for a child alert the phones nearby. */
exports.onReportCreated = onDocumentCreated("reports/{id}", async (event) => {
  const r = event.data && event.data.data();
  if (!r) return;
  const inc = FieldValue.increment(1);
  const stat = { posted: inc };
  stat[r.kind === "child" ? "child" : "item"] = inc;
  stat[r.mode === "lost" ? "lost" : "found"] = inc;
  const key = L.placeKey(r.place);
  if (key) stat.byPlace = { [key]: inc };
  await db.doc("meta/stats").set(stat, { merge: true });

  if (r.kind !== "child" || typeof r.lat !== "number" || typeof r.lng !== "number") return;

  const snap = await db.collection("devices").where("cell", "in", L.neighborCells(r.lat, r.lng)).get();
  const devices = snap.docs.map((d) => {
    const x = d.data();
    return { id: d.id, token: x.token, lang: x.lang, lat: x.lat, lng: x.lng, atMs: ms(x.at) };
  });
  const groups = L.pickRecipients(devices, r, Date.now());
  let sent = 0;
  for (const lang of Object.keys(groups)) {
    const msg = L.messageFor(lang, r.mode, r.title, r.place);
    const list = groups[lang];
    for (let i = 0; i < list.length; i += 500) {
      const chunk = list.slice(i, i + 500);
      const res = await admin.messaging().sendEachForMulticast({
        tokens: chunk.map((c) => c.token),
        notification: { title: msg.title, body: msg.body },
        data: { reportId: event.params.id, kind: "child", mode: String(r.mode) },
        android: { priority: "high", ttl: 3600 * 1000, notification: { channelId: "urgent", sound: "default" } }
      });
      sent += res.successCount;
      const dead = [];
      res.responses.forEach((x, j) => {
        const code = x.error && x.error.code;
        if (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token") dead.push(chunk[j].id);
      });
      await Promise.all(dead.map((id) => db.doc("devices/" + id).delete().catch(() => {})));
    }
  }
  logger.info("child alert", { report: event.params.id, candidates: devices.length, sent });
});

/* A deleted report: handed over, expired, or removed by the admin. */
exports.onReportDeleted = onDocumentDeleted("reports/{id}", async (event) => {
  const r = event.data && event.data.data();
  if (!r) return;
  const kind = L.deletionKind({ removedByAdmin: !!r.removedByAdmin, createdAtMs: ms(r.createdAt) }, Date.now());
  await db.doc("meta/stats").set({ [kind]: FieldValue.increment(1) }, { merge: true });
});

async function deleteQuery(q) {
  let total = 0;
  for (;;) {
    const s = await q.limit(400).get();
    if (s.empty) break;
    const b = db.batch();
    s.docs.forEach((d) => b.delete(d.ref));
    await b.commit();
    total += s.size;
    if (s.size < 400) break;
  }
  return total;
}

/* Every hour: remove reports after 24 h, friends' places after 12 h, and old leftovers. */
exports.cleanup = onSchedule({ schedule: "every 60 minutes", timeZone: "Asia/Baghdad" }, async () => {
  const now = Date.now(), ago = (h) => Timestamp.fromMillis(now - h * 3600 * 1000);
  const out = {
    reports: await deleteQuery(db.collection("reports").where("createdAt", "<", ago(24))),
    members: await deleteQuery(db.collectionGroup("members").where("at", "<", ago(12))),
    devices: await deleteQuery(db.collection("devices").where("at", "<", ago(48))),
    flags: await deleteQuery(db.collection("flags").where("at", "<", ago(48))),
    alerts: await deleteQuery(db.collection("alerts").where("at", "<", ago(24 * 30)))
  };
  logger.info("cleanup", out);
});
