// Перегенерация src/dashboard/main.js + template.extension.html из template.html.
// Запускать после КАЖДОГО обновления template.html.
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
// EOL-нормализация при чтении: git на Windows (core.autocrlf) при checkout пишет
// CRLF, а резать заголовок/хвост мы должны по LF — иначе tailFromMain() не срезает
// «пустые» \r\n-строки, roundtrip накапливает фантомные переводы строки и prepare
// перестаёт быть идемпотентным после любого rebase/checkout.
const read = (p) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const tpl = read(tplPath);
const ph = "const DATA = __DATA__;";

// Строка-маркер конца заголовка main.js: всё до неё — мост загрузчика (interval
// ожидания __X5_DATA__, тема, константа DATA), всё после — тело шаблона.
// Раньше маркером была подстрока пользовательской ошибки «обновите их в попапе
// расширения»: любая правка шапки ломала генератор. Теперь маркер — явная
// служебная строка в конце заголовка main.js.
const guardMark = "ГРАНИЦА ЗАГОЛОВКА/ТЕЛА ШАБЛОНА";

// Заголовок берём из живого main.js, а не из захардкоженной копии: копия уже
// разъезжалась с main.js (правки вручную меняли тексты) — запуск prepare.js молча
// откатывал их, а --sync резал файл не по той строке и портил шаблон.
function markerAt(main) {
  const at = main.indexOf(guardMark);
  if (at === -1)
    throw new Error(`в main.js нет строки-маркера «${guardMark}» — обновите guardMark в prepare.js`);
  return at;
}
function headerFromMain() {
  const main = read(mainPath);
  const at = markerAt(main);
  return main.slice(0, main.indexOf("\n", at + guardMark.length) + 1);
}
function tailFromMain() {
  const main = read(mainPath);
  const at = markerAt(main);
  return main.slice(main.indexOf("\n", at + guardMark.length) + 1).replace(/^\n+/, "");
}

if (process.argv.includes("--sync")) {
  const main = read(mainPath);
  if (!main.includes("const DATA = __X5DATA;")) throw new Error("в main.js нет строки const DATA = __X5DATA; — нечего синхронизировать");
  const tpl2 = read(tplPath);
  const so = tpl2.indexOf("<script>");
  // Пустые строки-заполнитель после плейсхолдера берём из текущего шаблона:
  // захардкоженное число съедало часть заполнителя, и template.html после
  // roundtrip приходил с фантомным whitespace-диффом (13 → 6 переводов строки).
  const body2 = so === -1 ? "" : tpl2.slice(so + 8, tpl2.indexOf("</script>", so));
  const parts = body2.split(ph);
  // Всё до плейсхолдера сохраняем как есть: перед const DATA в шаблоне лежит
  // открывающая `(function(){` — её закрывает последний `})();` тела (в main.js
  // ту же роль играет шапка-мост). Без неё inline-скрипт шаблона невалиден.
  const prefix = parts[0];
  const filler = (parts[1] || "").match(/^\n+/);
  const out = "<script>" + prefix + ph + (filler ? filler[0] : "\n\n\n\n\n\n") + tailFromMain() + "</script>";
  const sc = tpl2.indexOf("</script>", so) + "</script>".length;
  const tpl3 = tpl2.slice(0, so) + out + tpl2.slice(sc);
  if (/<script>/.test(tpl3.slice(tpl3.indexOf("<script>") + 8))) throw new Error("в шаблоне больше одного inline-скрипта");
  writeFileSync(tplPath, tpl3);
  console.log("template.html inline-скрипт синхронизирован из main.js");
  process.exit(0);
}

if (tpl.indexOf("<script>") === -1) throw new Error("в template.html нет inline-скрипта: восстановить исходник (prepare.js --sync)");
const start = tpl.indexOf("<script>");
const close = tpl.indexOf("</script>", start);
const body = tpl.slice(start + 8, close);
if (/<script>/.test(tpl.slice(close + 9))) throw new Error("в шаблоне больше одного inline-скрипта — расширить prepare.js");
if (!body.includes(ph)) throw new Error("в template.html нет строки const DATA = __DATA__; — исходник не восстановлен (в нём лежат реальные данные?)");
const rest = body.split(ph)[1].replace(/^\n+/, "");
const HEADER = headerFromMain();
const mainOut = HEADER + "\n\n\n\n\n\n" + rest;
if (mainOut.includes(ph)) throw new Error("main.js всё ещё содержит плейсхолдер — ошибка сборки");
writeFileSync(mainPath, mainOut);

let ext = tpl.slice(0, start) + tpl.slice(close + "</script>".length);
if (!/<script[^>]*src="main.js"/.test(ext)) ext = ext.replace("</body>", '<script src="main.js"></script>\n</body>', 1);
if (!/<script[^>]*src="loader.js"/.test(ext)) ext = ext.replace("</style>", '</style>\n  <script type="module" src="loader.js"></script>', 1);
if (/<script>/.test(ext)) throw new Error("в template.extension.html остался inline-скрипт — расширить prepare.js");
writeFileSync(join(root, "src/dashboard/template.extension.html"), ext);
console.log("main.js и template.extension.html перегенерированы");
