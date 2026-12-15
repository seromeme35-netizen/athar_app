const test = require("node:test");
const assert = require("node:assert");
const L = require("./lib.js");

// Kadhimiya, Baghdad
const BASE = { lat: 33.3797, lng: 44.3419 };

test("nine neighbour cells including the centre", () => {
  const c = L.neighborCells(BASE.lat, BASE.lng);
  assert.strictEqual(c.length, 9);
  assert.strictEqual(new Set(c).size, 9);
  assert.ok(c.includes(Math.floor(BASE.lat / 0.03) + "_" + Math.floor(BASE.lng / 0.04)));
});

// From the south of Iraq (Faw) to the north (Zakho), and from the middle of a cell to its very edge.
for (const [name, lat0, lng0] of [["Faw", 29.97, 48.47], ["Baghdad", 33.3797, 44.3419], ["Zakho", 37.14, 42.68]]) {
  test("every point within 3 km falls in one of the nine cells: " + name, () => {
    for (const edge of [0, 0.999]) {
      // put the centre point right at the south-west edge or the north-east edge of its cell
      const lat = (Math.floor(lat0 / 0.03) + edge) * 0.03, lng = (Math.floor(lng0 / 0.04) + edge) * 0.04;
      const cells = new Set(L.neighborCells(lat, lng));
      for (let i = 0; i < 3000; i++) {
        const ang = Math.random() * 2 * Math.PI, km = Math.random() * 3;
        const la = lat + (km * Math.sin(ang)) / 111.32;
        const ln = lng + (km * Math.cos(ang)) / (111.32 * Math.cos(lat * Math.PI / 180));
        assert.ok(L.distanceKm(lat, lng, la, ln) <= 3.01);
        assert.ok(cells.has(Math.floor(la / 0.03) + "_" + Math.floor(ln / 0.04)), name + ": point " + km.toFixed(2) + " km away is outside the cells");
      }
    }
  });
}

test("distance is sane", () => {
  assert.ok(Math.abs(L.distanceKm(0, 0, 0, 1) - 111.19) < 0.5);
  assert.strictEqual(L.distanceKm(33, 44, 33, 44), 0);
});

test("messages exist in all four languages and fall back to Arabic", () => {
  for (const lang of ["ar", "fa", "ur", "en"]) for (const mode of ["lost", "found"]) {
    const m = L.messageFor(lang, mode, "علي", "الصحن");
    assert.ok(m.title.length > 3 && m.body.includes("علي") && m.body.includes("الصحن"));
  }
  assert.strictEqual(L.messageFor("xx", "lost", "a", "").title, L.messageFor("ar", "lost", "a", "").title);
  assert.strictEqual(L.messageFor("en", "lost", "Ali", "").body, "Ali");
});

test("recipients: near, fresh, not the sender, grouped by language", () => {
  const now = Date.now();
  const rep = { ownerUid: "poster", lat: BASE.lat, lng: BASE.lng };
  const near = (id, lang, extra) => Object.assign({ id, token: "t_" + id, lang, lat: BASE.lat + 0.005, lng: BASE.lng, atMs: now - 1000 }, extra);
  const g = L.pickRecipients([
    near("a", "ar"), near("b", "en"), near("c", "fa"),
    near("poster", "ar"),                               // the sender is skipped
    near("far", "ar", { lat: BASE.lat + 0.2 }),         // 22 km away
    near("old", "ar", { atMs: now - 13 * 3600 * 1000 }),// stale position
    near("nopos", "ar", { lat: null }),
    near("notoken", "ar", { token: "" }),
    near("odd", "zz")                                   // unknown language goes to Arabic
  ], rep, now);
  assert.deepStrictEqual(g.ar.map((x) => x.id).sort(), ["a", "odd"]);
  assert.deepStrictEqual(g.en.map((x) => x.id), ["b"]);
  assert.deepStrictEqual(g.fa.map((x) => x.id), ["c"]);
  assert.strictEqual(g.ur, undefined);
});

test("deletion kinds", () => {
  const now = Date.now();
  assert.strictEqual(L.deletionKind({ removedByAdmin: true, createdAtMs: now }, now), "removed");
  assert.strictEqual(L.deletionKind({ createdAtMs: now - 3600 * 1000 }, now), "resolved");
  assert.strictEqual(L.deletionKind({ createdAtMs: now - 25 * 3600 * 1000 }, now), "expired");
});

test("place keys are safe map keys", () => {
  assert.strictEqual(L.placeKey("  باب القبلة.  "), "باب القبلة");
  assert.ok(!/[.\/~*\[\]`]/.test(L.placeKey("a.b/c*d[e]`f")));
  assert.ok(L.placeKey("x".repeat(100)).length <= 40);
});
