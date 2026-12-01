// Собирает dev-стенд dev/index.html из src/dashboard/dashboard.html + dev/fixture.json:
// данные подставляются как window.__X5_INLINE_DATA__ (его читает main.js),
// актуальный main.js копируется рядом. Запуск: node scripts/build_dev.mjs
import { readFileSync, writeFileSync, copyFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dash = readFileSync(join(root, "src/dashboard/dashboard.html"), "utf8");
const fixture = readFileSync(join(root, "dev/fixture.json"), "utf8").trim();

if (!dash.includes('<script src="main.js"></script>'))
  throw new Error('в dashboard.html нет <script src="main.js"> — сборка стенда сломается');

const dataTag = "<script>window.__X5_INLINE_DATA__ = " + fixture + ";</script>\n";
const out = dash.replace('<script src="main.js"></script>', dataTag + '<script src="main.js"></script>');
writeFileSync(join(root, "dev/index.html"), out);
copyFileSync(join(root, "src/dashboard/main.js"), join(root, "dev/main.js"));
console.log("dev/index.html собран:", out.length, "байт");
