// Собирает dev-стенд dev/index.html из src/dashboard/template.html + dev/fixture.json:
// плейсхолдер `const DATA = __DATA__;` заменяется на данные фикстуры — тот же приём,
// что у build_dashboard.py в ПК-проекте. Запуск: node scripts/build_dev.mjs
// Раньше скрипт ждал <script src="main.js"> в dashboard.html, но туда его кладёт
// loader.js через document.write(template.extension.html) — стенд так не собирался.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tpl = readFileSync(join(root, "src/dashboard/template.html"), "utf8");
const fixturePath = join(root, "dev/fixture.json");
if (!existsSync(fixturePath))
  throw new Error("нет dev/fixture.json — положите рядом синтетические чеки в формате DATA (реальные чеки в репозиторий не кладём)");

const fixture = readFileSync(fixturePath, "utf8").trim();
const ph = "const DATA = __DATA__;";
if (!tpl.includes(ph))
  throw new Error("в template.html нет строки const DATA = __DATA__; — исходник шаблона нарушен (см. tests/prepare.js --sync)");

const out = tpl.replace(ph, "const DATA = " + fixture + ";");
mkdirSync(join(root, "dev"), { recursive: true });
writeFileSync(join(root, "dev/index.html"), out);
console.log("dev/index.html собран:", out.length, "байт");
