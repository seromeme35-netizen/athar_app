/* Browser test of the whole UI against the in-memory store. Run: npm test */
import { createRequire } from "node:module";
import { resolve } from "node:path";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const shots = process.env.SHOTS || "";
const url = "file://" + resolve("www-mock/index.html");
let failed = 0;
const ok = (c, m) => { if (c) console.log("  ok  " + m); else { failed++; console.log("  FAIL " + m); } };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, deviceScaleFactor: 1 });
await ctx.route(/^https?:/, (r) => r.abort());
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR/.test(m.text())) errors.push(m.text()); });
await page.goto(url);
await page.waitForSelector("#list", { state: "attached" });
await page.waitForTimeout(200);
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png` }); };

console.log("boot");
ok((await page.title()) === "عثر عليه", "title");
ok(await page.locator("#livetxt").innerText() === "مباشر", "live status shows connected");
ok(await page.locator("#empty").isVisible(), "empty state visible at start");
ok(!(await page.locator("#btnAdmin").isVisible()), "admin button hidden for normal user");
ok(!(await page.locator("#notif").isVisible()), "notification strip hidden off Android");
ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no horizontal scroll at 400px");

console.log("post a lost child");
await page.click("#btnLost");
await page.fill("#f-title", "علي 6 سنوات");
await page.fill("#f-desc", "قميص أحمر");
await page.click("#placeChips .chip >> nth=0");
await page.fill("#f-phone", "07700000000");
await page.click("#submit");
await page.waitForSelector("#sheetwrap", { state: "hidden" });
ok((await page.locator("#list .card").count()) === 1, "report appears in list");
ok(await page.locator("#list .card.child").count() === 1, "child report is highlighted");
ok(!(await page.locator("#list .phone").count()), "phone hidden until asked");
await page.click("#list .card >> text=إظهار رقم التواصل");
ok(await page.locator("#list .phone").innerText() === "07700000000", "phone shown after tap");
await shot("1-home");

console.log("validation");
await page.click("#btnFound");
await page.click("#submit");
ok((await page.locator("#err").innerText()).length > 0, "empty title is rejected");
await page.fill("#f-title", "محفظة");
await page.click(".kind button[data-k=item]");
await page.fill("#f-phone", "abc");
await page.click("#submit");
ok((await page.locator("#err").innerText()).includes("هاتف"), "bad phone is rejected");
await page.click("#cancel");

console.log("another user's child report triggers an alert, reveal state survives updates");
await page.evaluate(() => window.__mock.injectReport({ mode: "found", kind: "child", title: "طفل صغير", desc: "", place: "باب القبلة", phone: "07811111111" }));
await page.waitForTimeout(150);
ok(await page.locator("#alertbar").isVisible(), "alert bar appears");
ok((await page.locator("#alerttitle").innerText()).includes("طفل صغير"), "alert names the child report");
ok(await page.locator("#list .phone").count() === 1, "phone I opened stays open after list refresh");

console.log("delete only for the owner, two taps");
const mine = page.locator("#list .card", { hasText: "علي 6 سنوات" });
const theirs = page.locator("#list .card", { hasText: "طفل صغير" });
ok(await theirs.locator("text=تم التسليم لأهله").count() === 0, "other person's report has no delete button");
ok(await theirs.locator("text=إبلاغ عن مشكلة").count() === 1, "other person's report has report-abuse button");
await theirs.locator("text=إبلاغ عن مشكلة").click();
await page.waitForTimeout(100);
ok(await theirs.locator("text=تم إبلاغ الإدارة").count() >= 1, "report-abuse is acknowledged");
await mine.locator("text=تم العثور عليه").click();
await page.waitForTimeout(100);
ok(await mine.locator("text=تأكيد الحذف نهائياً").count() === 1, "first tap asks for confirmation");
await mine.locator("text=تأكيد الحذف نهائياً").click();
await page.waitForTimeout(150);
ok((await page.locator("#list .card", { hasText: "علي 6 سنوات" }).count()) === 0, "second tap deletes it");

console.log("languages");
await page.selectOption("#lang", "en");
ok(await page.locator("#btnLost span").innerText() === "I lost", "English button");
ok(await page.evaluate(() => document.documentElement.dir) === "ltr", "English is left to right");
await page.selectOption("#lang", "fa");
ok(await page.locator("#btnLost span").innerText() === "گم کرده‌ام", "Persian button");
await page.selectOption("#lang", "ur");
ok(await page.locator("#btnFound span").innerText() === "مل گیا", "Urdu button");
await page.selectOption("#lang", "ar");
ok(await page.evaluate(() => document.documentElement.dir) === "rtl", "Arabic is right to left");

console.log("child card");
await page.click("#btnCards");
await page.click("#cardsSheet >> text=إضافة طفل");
await page.fill("#c-name", "زينب");
await page.fill("#c-age", "5");
await page.fill("#c-phone", "07722222222");
await page.click("#cardsSheet >> text=حفظ");
ok(await page.locator("#cardsSheet >> text=زينب").count() >= 1, "card saved and listed");
await page.click("#cardsSheet >> text=عرض البطاقة");
ok(await page.locator(".idcard .ph").first().innerText() === "07722222222", "card shows the parent's phone");
await shot("2-card");
await page.click("#cardsSheet >> text=إغلاق");
await page.click("#cardsSheet >> text=فقدته الآن");
ok(await page.inputValue("#f-title") === "زينب (5)", "'lost now' pre-fills the report form");
await page.click("#cancel");

console.log("friends group");
await page.click("#btnGroup");
await page.fill("#g-name", "محمد");
await page.click("#groupSheet >> text=إنشاء مجموعة");
await page.waitForSelector("#g-place");
const code = await page.locator("#groupSheet .idcard .ph").innerText();
ok(/^[A-Z2-9]{6}$/.test(code), "group code looks right: " + code);
await page.fill("#g-place", "قرب الجسر");
await page.fill("#g-note", "عند العمود الأخضر");
await page.click("#groupSheet >> text=تحديث مكاني");
await page.click("#groupSheet >> text=أنا تائه");
await page.waitForTimeout(150);
ok(await page.locator("#g-list >> text=يحتاج مساعدة").count() === 1, "help flag shows in member list");
await shot("3-group");
await page.keyboard.press("Escape");
ok(await page.locator("#groupWrap").isHidden(), "Escape closes the sheet");

console.log("suspicious");
await page.click("#btnSus");
ok(await page.locator("#susSheet .idcard .ph").innerText() === "911", "911 shown big");
ok(await page.locator("#susSheet a[href='tel:911']").count() === 1, "tel:911 link present");
await page.click("#susSheet >> text=إرسال للإدارة");
ok((await page.locator("#susSheet .err").innerText()).length > 0, "empty note is rejected");
await page.fill("#s-text", "حقيبة متروكة قرب الباب");
await page.click("#susSheet >> text=إرسال للإدارة");
await page.waitForSelector("#susWrap", { state: "hidden" });
ok(true, "note sent");
await shot("4-sus-closed");

console.log("admin");
await page.evaluate(() => window.__mock.setAdmin(true));
await page.waitForTimeout(200);
ok(await page.locator("#btnAdmin").isVisible(), "admin button shows for admin");
await page.evaluate(() => {
  window.__mock.setStats({ posted: 40, resolved: 30, expired: 6, child: 12, byPlace: { "باب القبلة": 9, "الصحن الشريف": 5 } });
  window.__mock.setAllMembers([{ uid: "a", code: "ABC234", help: true, at: Date.now() }, { uid: "b", code: "ABC234", help: false, at: Date.now() }]);
});
await page.click("#btnAdmin");
await page.waitForTimeout(150);
const adminText = await page.locator("#adminSheet").innerText();
ok(adminText.includes("حقيبة متروكة"), "admin sees the suspicious note");
ok(adminText.includes("باب القبلة"), "admin sees top places");
ok(await page.locator("#adminSheet .tile").count() >= 10, "dashboard tiles render");
ok(adminText.includes("٧٥"), "delivery rate computed (30/40 = 75)");
await shot("5-admin");
await page.keyboard.press("Escape");
await page.click("#brand"); await page.click("#brand"); await page.click("#brand"); await page.click("#brand"); await page.click("#brand");
ok(await page.locator("#adminWrap").isVisible(), "5 taps on the title open the dashboard for an admin");
await page.keyboard.press("Escape");

console.log("admin login screen (non-admin)");
await page.evaluate(() => window.__mock.setAdmin(false));
await page.waitForTimeout(150);
for (let i = 0; i < 5; i++) await page.click("#brand");
ok(await page.locator("#adminLoginWrap").isVisible(), "login sheet opens after 5 taps");
await page.fill("#al-email", "x@y.z"); await page.fill("#al-pass", "wrong");
await page.click("#adminLoginForm button[type=submit]");
await page.waitForTimeout(150);
ok((await page.locator("#al-err").innerText()).length > 0, "wrong password is refused");
await page.fill("#al-pass", "right");
await page.click("#adminLoginForm button[type=submit]");
await page.waitForTimeout(250);
ok(await page.locator("#adminLoginWrap").isHidden(), "login sheet closes on success");

console.log("offline banner");
await ctx.setOffline(true);
await page.evaluate(() => window.dispatchEvent(new Event("offline")));
ok(await page.locator("#offline").isVisible(), "offline banner shows");
await ctx.setOffline(false);
await page.evaluate(() => window.dispatchEvent(new Event("online")));
ok(await page.locator("#offline").isHidden(), "offline banner hides");

console.log("page errors");
ok(errors.length === 0, "no script errors" + (errors.length ? ": " + errors.join(" | ") : ""));

await browser.close();
console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
process.exit(failed ? 1 : 0);
