// Перегенерация src/dashboard/main.js + template.extension.html из template.html.
// Запускать после КАЖДОГО обновления template.html (например, из ПК-проекта).
// CSP расширения (script-src 'self') запрещает inline-скрипты: скрипт шаблона
// выносится в отдельный файл, DATA передаётся через globalThis.__X5_DATA__.
import { readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tpl = readFileSync(join(root, "src/dashboard/template.html"), "utf8");

// Режим --sync: main.js (главный, правится вручную) -> inline-скрипт template.html.
if (process.argv.includes("--sync")) {
  const main = readFileSync(join(root, "src/dashboard/main.js"), "utf8");
  const guardM = "if (!DATA || !DATA.receipts) { const c = document.getElementById('cnt'); " +
    "if (c) c.textContent = '— данные не переданы, обновите через popup'; }";
  const src = main.replace(
    "const DATA = globalThis.__X5_DATA__;\n" + guardM,
    "const DATA = __DATA__;", 1);
  if (src === main)
    throw new Error("в main.js нет строки const DATA = globalThis.__X5_DATA__; — нечего синхронизировать");
  const s = tpl.indexOf("<script>") + "<script>".length;
  const e = tpl.indexOf("</script>", s);
  writeFileSync(join(root, "src/dashboard/template.html"), tpl.slice(0, s) + src + tpl.slice(e));
  console.log("template.html inline-скрипт синхронизирован из main.js");
  process.exit(0);
}

const start = tpl.indexOf("<script>") + "<script>".length;
const end = tpl.indexOf("</script>", start);
const body = tpl.slice(start, end);
if (!body.includes("const DATA = __DATA__;"))
  throw new Error("в template.html нет строки const DATA = __DATA__;");

const dataLine = "const DATA = __DATA__;";
const guard = "if (!DATA || !DATA.receipts) { const c = document.getElementById('cnt'); " +
  "if (c) c.textContent = '— данные не переданы, обновите через popup'; }";
const replacement = "const DATA = globalThis.__X5_DATA__;\n" + guard + "\n";

const main = body.replace(dataLine, replacement, 1);
writeFileSync(join(root, "src/dashboard/main.js"), main);

let ext = tpl.slice(0, start - "<script>".length) + tpl.slice(end + "</script>".length);
ext = ext.replace("</body>", '<script src="main.js"></script>\n</body>');
if (!/<script[^>]*src="loader.js"/.test(ext)) {
  ext = ext.replace("</style>", '</style>\n  <script type="module" src="loader.js"></script>', 1);
}
if (/<script>/.test(ext)) throw new Error("в шаблоне больше одного inline-скрипта — расширить prepare.js");
writeFileSync(join(root, "src/dashboard/template.extension.html"), ext);
console.log("main.js и template.extension.html перегенерированы");
