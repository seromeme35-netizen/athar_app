/* Pure logic, no Firebase. Tested in lib.test.js. */
const DAY = 24 * 3600 * 1000;
const CELL_LAT = 0.03;       // about 3.3 km. Must match src/geo.js
const CELL_LNG = 0.04;       // about 3.5 km at Iraq's northern edge, 3.7 km at Baghdad
const RADIUS_KM = 3;         // the 3x3 cells always cover at least 3.3 km north-south and 3.5 km east-west
const FRESH_MS = 12 * 3600 * 1000; // ignore phones that have not reported a position for 12 hours

function neighborCells(lat, lng) {
  const y = Math.floor(lat / CELL_LAT), x = Math.floor(lng / CELL_LNG), out = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) out.push((y + dy) + "_" + (x + dx));
  return out;
}
function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
function placeKey(place) {
  return String(place || "").trim().slice(0, 40).replace(/[.\/~*\[\]`]/g, " ").trim();
}

const TITLES = {
  lost:  { ar: "طفل مفقود قربك", fa: "کودک گم‌شده نزدیک شماست", ur: "آپ کے قریب بچہ گم ہو گیا", en: "Missing child near you" },
  found: { ar: "تم العثور على طفل قربك", fa: "کودکی نزدیک شما پیدا شد", ur: "آپ کے قریب ایک بچہ ملا", en: "A child was found near you" }
};
function messageFor(lang, mode, title, place) {
  const l = TITLES.lost[lang] ? lang : "ar";
  const head = TITLES[mode === "lost" ? "lost" : "found"][l];
  let body = String(title || "").slice(0, 80);
  if (place) body += " — " + String(place).slice(0, 60);
  return { title: head, body };
}

/* devices: [{id, token, lang, lat, lng, atMs}] -> recipients grouped by language */
function pickRecipients(devices, report, nowMs) {
  const groups = {};
  for (const d of devices) {
    if (!d.token || typeof d.lat !== "number" || typeof d.lng !== "number") continue;
    if (d.id === report.ownerUid) continue;
    if (nowMs - (d.atMs || 0) > FRESH_MS) continue;
    if (distanceKm(report.lat, report.lng, d.lat, d.lng) > RADIUS_KM) continue;
    const l = TITLES.lost[d.lang] ? d.lang : "ar";
    (groups[l] = groups[l] || []).push({ id: d.id, token: d.token });
  }
  return groups;
}

/* how a deleted report is counted */
function deletionKind(report, nowMs) {
  if (report.removedByAdmin) return "removed";
  const created = report.createdAtMs || nowMs;
  return nowMs - created >= DAY ? "expired" : "resolved";
}

module.exports = { DAY, CELL_LAT, CELL_LNG, RADIUS_KM, FRESH_MS, neighborCells, distanceKm, placeKey, messageFor, pickRecipients, deletionKind };
