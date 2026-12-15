/* Bundles src/ into www/ (real Firebase) or www-mock/ (in-memory store, for tests). */
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const mock = process.argv.includes("--mock");
const out = mock ? "www-mock" : "www";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: ["src/app.js"],
  bundle: true,
  minify: !mock,
  sourcemap: false,
  target: ["chrome90", "safari15"],
  format: "iife",
  outfile: `${out}/app.js`,
  alias: { store: resolve(mock ? "test/mock-store.js" : "src/store-firebase.js") },
  logLevel: "warning"
});

for (const f of ["index.html", "style.css", "manifest.webmanifest"]) {
  if (existsSync(`src/${f}`)) cpSync(`src/${f}`, `${out}/${f}`);
}
if (existsSync("assets/web")) cpSync("assets/web", out, { recursive: true });
console.log(`built ${out}`);
