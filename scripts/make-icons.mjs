/* Draws the launcher icons with Chromium and saves PNGs. Run once: node scripts/make-icons.mjs */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const TEAL = "#0f5560", GOLD = "#e0ae45";
const glass = (k = 1) => `<g transform="translate(54 54) scale(${k}) translate(-54 -54)">
  <circle cx="49" cy="47" r="19" fill="none" stroke="#fff" stroke-width="6.5"/>
  <line x1="63" y1="61" x2="79" y2="77" stroke="#fff" stroke-width="8" stroke-linecap="round"/>
  <circle cx="49" cy="47" r="5.5" fill="${GOLD}"/></g>`;
const svg = (kind) => {
  const bg = kind === "foreground" ? "" :
    kind === "round" ? `<circle cx="54" cy="54" r="54" fill="${TEAL}"/>` :
    kind === "square" ? `<rect width="108" height="108" fill="${TEAL}"/>` :
    `<rect width="108" height="108" rx="26" fill="${TEAL}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108" width="100%" height="100%">${bg}${glass(kind === "foreground" ? 1 : 1.18)}</svg>`;
};

const browser = await chromium.launch();
const page = await browser.newPage();
async function png(kind, size, path) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0;background:transparent">${svg(kind)}</body>`);
  await page.screenshot({ path, omitBackground: true });
}
const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
for (const [d, k] of Object.entries(dens)) {
  const dir = `assets/android/res/mipmap-${d}`;
  mkdirSync(dir, { recursive: true });
  await png("rounded", Math.round(48 * k), `${dir}/ic_launcher.png`);
  await png("round", Math.round(48 * k), `${dir}/ic_launcher_round.png`);
  await png("foreground", Math.round(108 * k), `${dir}/ic_launcher_foreground.png`);
}
mkdirSync("assets/web", { recursive: true });
await png("rounded", 192, "assets/web/icon-192.png");
await png("square", 512, "assets/web/icon-512.png");
await browser.close();

mkdirSync("assets/android/res/values", { recursive: true });
mkdirSync("assets/android/res/drawable", { recursive: true });
writeFileSync("assets/android/res/values/ic_launcher_background.xml", `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${TEAL}</color>\n    <color name="athar_teal">${TEAL}</color>\n</resources>\n`);
writeFileSync("assets/android/res/drawable/ic_stat_athar.xml", `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
  <path android:fillColor="#FFFFFFFF" android:pathData="M12,2C8.13,2 5,5.13 5,9c0,5.25 7,13 7,13s7,-7.75 7,-13c0,-3.87 -3.13,-7 -7,-7zM12,11.5c-1.38,0 -2.5,-1.12 -2.5,-2.5s1.12,-2.5 2.5,-2.5 2.5,1.12 2.5,2.5 -1.12,2.5 -2.5,2.5z"/>
</vector>
`);
console.log("icons done");
