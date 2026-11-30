// Перегенерация src/dashboard/main.js + template.extension.html из template.html.
// Запускать после КАЖДОГО обновления template.html (например, из ПК-проекта).
// CSP расширения (script-src 'self') запрещает inline-скрипты: скрипт шаблона
// выносится в отдельный файл, DATA передаётся через globalThis.__X5_DATA__.
// template.html — ИСХОДНИК: ровно один inline-скрипт, `const DATA = __DATA__;`,
// без реальных данных (чеки живут только в браузере владельца, не в репозитории).
// --sync: обратное направление (правки main.js руками -> исходник шаблона).
import { readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tplPath = join(root, "src/dashboard/template.html");
const mainPath = join(root, "src/dashboard/main.js");
let tpl = readFileSync(tplPath, "utf8");
const ph = "const DATA = __DATA__;";
const guardMark = "обновите через popup";

function headerFromMain() {
  const main = readFileSync(mainPath, "utf8");
  const ge = main.indexOf(guardMark) + guardMark.length;
  return main.slice(0, main.indexOf("\n", ge) + 1);
}
function tailFromMain() {
  const main = readFileSync(mainPath, "utf8");
  const ge = main.indexOf(guardMark) + guardMark.length;
  return main.slice(main.indexOf("\n", ge) + 1).replace(/^\n+/, "");
}

const HEADER = "(function(){\nlet __X5DATA = globalThis.__X5_DATA__ || window.__X5_INLINE_DATA__ || null;\nlet __X5BOOTED = 0;\nconst __X5T = setInterval(() => { const d = globalThis.__X5_DATA__ || window.__X5_INLINE_DATA__; if (d && d.receipts && d.receipts.length && (!__X5DATA || !__X5DATA.receipts)) { __X5DATA = d; if (!__X5BOOTED) { __X5BOOTED = 1; try { boot(); } catch (e) { console.error('dash boot:', e); const c = document.getElementById('cnt'); if (c) c.textContent = '\u2014 \u043e\u0448\u0438\u0431\u043a\u0430 \u043e\u0442\u0440\u0438\u0441\u043e\u0432\u043a\u0438: ' + e.message; } } } }, 120);\nsetTimeout(() => clearInterval(__X5T), 8000);\n\nconst DATA = __X5DATA;\nif (!DATA || !DATA.receipts) { const c = document.getElementById('cnt'); if (c) c.textContent = '\u2014 \u0434\u0430\u043d\u043d\u044b\u0435 \u043d\u0435 \u043f\u0435\u0440\u0435\u0434\u0430\u043d\u044b, \u043e\u0431\u043d\u043e\u0432\u0438\u0442\u0435 \u0447\u0435\u0440\u0435\u0437 popup'; }\n";

if (process.argv.includes("--sync")) {
  const main = readFileSync(mainPath, "utf8");
  if (!main.includes("const DATA = __X5DATA;")) throw new Error("в main.js нет строки const DATA = __X5DATA; — нечего синхронизировать");
  const out = "<script>\n" + ph + "\n\n\n\n\n\n" + tailFromMain() + "</script>";
  let tpl2 = readFileSync(tplPath, "utf8");
  const so = tpl2.indexOf("<script>");
  const sc = tpl2.indexOf("</script>", so) + "</script>".length;
  tpl2 = tpl2.slice(0, so) + out + tpl2.slice(sc);
  if (/<script>/.test(tpl2.slice(tpl2.indexOf("<script>") + 8))) throw new Error("в шаблоне больше одного inline-скрипта");
  writeFileSync(tplPath, tpl2);
  console.log("template.html inline-скрипт синхронизирован из main.js");
  process.exit(0);
}

if (tpl.indexOf("<script>") === -1) throw new Error("в template.html нет inline-скрипта: восстановить исходник (prepare.js --sync)");
const start = tpl.indexOf("<script>");
const end = tpl.indexOf("</script>", start) + "</script>".length;
if (/<script>/.test(tpl.slice(end))) throw new Error("в шаблоне больше одного inline-скрипта — расширить prepare.js");
const body = tpl.slice(start + 8, end);
if (!body.includes(ph)) throw new Error("в template.html нет строки const DATA = __DATA__; — исходник не восстановлен (в нём лежат реальные данные?)");
const rest = body.split(ph)[1].replace(/^\n+/, "");
const mainOut = (typeof HEADER !== "undefined" ? HEADER : headerFromMain()) + "\n\n\n\n\n\n" + rest;
if (mainOut.includes(ph)) throw new Error("main.js всё ещё содержит плейсхолдер — ошибка сборки");
writeFileSync(mainPath, mainOut);

let ext = tpl.slice(0, start - "<script>".length) + tpl.slice(end);
if (!/<script[^>]*src="main.js"/.test(ext)) ext = ext.replace("</body>", '<script src="main.js"></script>\n</body>', 1);
if (!/<script[^>]*src="loader.js"/.test(ext)) ext = ext.replace("</style>", '</style>\n  <script type="module" src="loader.js"></script>', 1);
if (/<script>/.test(ext)) throw new Error("в template.extension.html остался inline-скрипта — расширить prepare.js");
writeFileSync(join(root, "src/dashboard/template.extension.html"), ext);
console.log("main.js и template.extension.html перегенерированы");
