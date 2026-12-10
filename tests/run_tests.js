// Офлайн-тест: декодер turbo-stream + normalize + extractPayload + monthRanges
// на синтетическом живом формате + чистые функции дашборда (main.js) + redirectTarget
// синка + wipe() стораджа (fake-indexeddb, если установлен). Запуск: node tests/run_tests.js
import { decode, encode } from "../vendor/turbo-stream.mjs";
import { normalize, extractPayload, monthRanges, category, normName, LOGIC_VERSION, logicMismatch, isDelivery } from "../src/logic/normalize.js";
import { redirectTarget, parseCreationMonth } from "../src/logic/sync.js";
import { readFileSync } from "fs";
import assert from "assert";

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { failed++; console.error(`FAIL  ${name}\n      ${e.message}`); }
}
// async-тесты: test() синхронный, поэтому они копятся и выполняются перед сводкой
const asyncTests = [];
function atest(name, fn) { asyncTests.push([name, fn]); }

// --- декодер ---
const text = readFileSync(new URL("./fixture.turbo", import.meta.url), "utf8");
let decoded;
const stream = new ReadableStream({
  start(c) { c.enqueue(new TextEncoder().encode(text)); c.close(); },
});
const result = await decode(stream);
await result.done;
decoded = result.value;

test("fixture декодируется в payload", () => {
  const p = extractPayload(decoded);
  assert.equal(p.receipts.length, 2);   // магазин + доставка
  assert.equal(p.isNewData, true);
});

const rec = normalize(extractPayload(decoded).receipts[0]);

test("идентификатор чека", () => assert.equal(rec.id, "x5:tx-1"));
test("дата/время по Москве", () => {
  assert.equal(rec.receiptDate, "2026-04-12");
  assert.equal(rec.receiptTime, "18:22");
});
test("суммы", () => {
  assert.equal(rec.total, 212.37);          // карта: нетто строк (баллы уже вычтены)
  assert.equal(rec.totalRegular, 255.97);
  assert.equal(rec.discount, 20);           // только акция: 255.97 − 212.37 − 23.60 баллами
});
test("цена за единицу vs сумма строки", () => {
  const beer = rec.items[0];
  assert.equal(beer.total, 122.38);         // сумма строки нетто
  assert.equal(beer.unitPrice, 72.99);      // РЕАЛЬНАЯ цена единицы (61.19 + 11.80 баллами)
  assert.equal(beer.pricePaid, 61.19);      // нетто-цена X5 (как отдал API)
  assert.equal(beer.qty, 2);
  assert.equal(beer.discount, 20);          // 43.60 вычтено баллами, чистая акция — 20
});
test("реальная цена учитывает списание баллов построчно", () => {
  assert.equal(rec.items[0].points, 23.6);  // 236 баллов /10 — ровно столько списано
  assert.equal(rec.items[1].points, 0);     // строки без списания — поле есть, но 0
  assert.equal(rec.items[1].unitPrice, 89.99);
});
test("оплата баллами из payments (₽, не ×10)", () => assert.equal(rec.pointsPaid, 23.6));
test("purchaseType: тип чека сохраняется, isDelivery терпим к значениям X5", () => {
  // fixture: чек магазина (offline) и чек доставки — оба типа из живого формата X5
  assert.equal(rec.purchaseType, "offline");
  assert.equal(isDelivery(rec.purchaseType), false);
  const deliv = normalize(extractPayload(decoded).receipts[1]);
  assert.equal(deliv.purchaseType, "delivery");
  assert.equal(isDelivery(deliv.purchaseType), true);
  // старый формат X5 без поля — тип неизвестен, чек не доставка
  const noType = normalize({ ...extractPayload(decoded).receipts[0], purchaseType: undefined });
  assert.equal(noType.purchaseType, null);
  assert.equal(isDelivery(noType.purchaseType), false);
  // значения X5 не документированы (offline / delivery / …) — сравниваем терпимо
  assert.equal(isDelivery("DELIVERY"), true);
  assert.equal(isDelivery("Доставка"), true);
  assert.equal(isDelivery("offline"), false);
  assert.equal(isDelivery("OFFLINE"), false);
  assert.equal(isDelivery(""), false);
  assert.equal(isDelivery(null), false);
  assert.equal(isDelivery(undefined), false);
});
test("начисление баллов /10", () => {
  assert.equal(rec.bonus, 35.9);             // 359 ед. -> 35.9 ₽
  assert.equal(rec.bonusSpent, 23.6);        // -236 ед. -> 23.6 ₽
});
test("категории (23-категорийная схема)", () => {
  assert.equal(rec.items[0].category, "Алкоголь");   // пиво
  assert.equal(rec.items[1].category, "Молочные продукты");
});
test("печенье/печень: кондитерские — Сладости, субпродукты — Мясо (регресс схемы cat23)", () => {
  // в 23-категорийной схеме печенье осознанно отнесено к кондитерским (Сладости),
  // а маркер СТМ «К.Ц.» не должен уводить позицию из Мяса в «Прочее»
  assert.equal(category("Печенье овсяное Классическое"), "Сладости");
  assert.equal(category("К.Ц.Печень говяжья зам.1кг"), "Мясо и птица");
});
test("маркеры СТМ ([М+]/ТМ/ДП/М+) не ломают якорные правила", () => {
  // category() срезает маркеры так же, как normName(): без этого «ТМ Кофе Jacobs» и
  // «[М+] Молоко» улетали в «Прочее», потому что ^-правила больше не совпадали
  assert.equal(category("[М+] Молоко САРАФ. 2.5% 930мл"), "Молочные продукты");
  assert.equal(category("ТМ Кофе Jacobs Monarch"), "Чай, кофе, какао");
  assert.equal(category("М+ Корм Whiskas"), "Товары для животных");
  assert.equal(category("ДП Пакет-майка"), "Хозтовары и бытовая химия");
  assert.equal(normName("К.Ц.Печень говяжья зам.1кг"), "ПЕЧЕНЬ ГОВЯЖЬЯ ЗАМ.1КГ");
});
test("оплата картой/наличными из payments (карта лояльности — не card)", () => {
  assert.equal(rec.card, 212.37);   // «Банковская карта» -212.37
  assert.equal(rec.cash, null);    // наличных в чеке нет
});
test("нормализация имени", () => {
  assert.equal(normName("[М+] Молоко САРАФ. 2.5% 930мл"), "МОЛОКО САРАФ. 2.5 930МЛ");
});
test("monthRanges режет по месяцам", () => {
  assert.deepEqual(monthRanges("2026-01-15", "2026-03-05"), [
    ["2026-01-15", "2026-01-31"],
    ["2026-02-01", "2026-02-28"],
    ["2026-03-01", "2026-03-05"],
  ]);
});
test("redirect-ответ сессии", () => {
  // протухшая сессия декодируется в {"redirect": "/auth/refresh", ...} — не должна попасть в extractPayload
  const obj = { redirect: "/auth/refresh", status: 302 };
  assert.throws(() => extractPayload(obj), /не найден список чеков/);
});
test("redirectTarget: чистая функция синка", () => {
  assert.equal(redirectTarget({ redirect: "/auth/refresh", status: 302 }), "/auth/refresh");
  assert.equal(redirectTarget({ status: 200 }), null);
  assert.equal(redirectTarget(null), null);
});

test("parseCreationMonth: дата регистрации из лоадера истории", () => {
  // живой формат: remix-маршрут отдаёт строку с "creationDate","2019-03-15T…
  assert.deepEqual(parseCreationMonth('x {"creationDate","2019-03-15T10:00:00"} y'), { y: 2019, m: 3 });
  assert.deepEqual(parseCreationMonth('"creationDate","2026-12-01T00:00:00"'), { y: 2026, m: 12 });
  assert.equal(parseCreationMonth("нет даты"), null);
  assert.equal(parseCreationMonth(null), null);
  assert.equal(parseCreationMonth(undefined), null);
  assert.equal(parseCreationMonth('"creationDate","2019-13-01"'), null); // месяц 13 — мусор
  assert.equal(parseCreationMonth('"creationDate","1999-05-01"'), null); // до 2000 — мусор
});

// ---------- чистые функции дашборда (src/dashboard/main.js) ----------
// main.js — самодостаточный IIFE: грузим его в Node с заглушками DOM, тесты
// работают через globalThis.__X5_TEST__ (экспорт в конце тела шаблона).
const mkItem = (n, c, p, t, norm) => ({ n, q: 1, p, t, c, norm, pr: p, disc: 0, plu: null, u: "шт", pts: 0 });
const dashData = {
  generated: "01.01.2026, 00:00", source: "тест", stats: {},
  period: { from: "2026-01-01", to: "2026-03-05" },
  months: ["2026-01", "2026-02", "2026-03"],
  cats: ["Молочные продукты", "Напитки"],
  receipts: [
    { id: "r1", d: "2026-01-10", t: "12:00", m: "2026-01", brand: "Пятёрочка", place: "Москва",
      total: 300, reg: 340, disc: 40, ppaid: 0, bonus: 10, bspent: 0, cash: null, card: 300, fd: "1",
      items: [mkItem("Молоко 1л", "Молочные продукты", 100, 100, "МОЛОКО 1Л"), mkItem("Хлеб", "Хлеб", 200, 200, "ХЛЕБ")] },
    { id: "r2", d: "2026-01-20", t: "18:30", m: "2026-01", brand: "Пятёрочка", place: "Москва",
      total: 150, reg: 150, disc: 0, ppaid: 0, bonus: 5, bspent: 0, cash: null, card: 150, fd: "2",
      items: [mkItem("Молоко 1л", "Молочные продукты", 150, 150, "МОЛОКО 1Л")] },
    { id: "r3", d: "2026-03-05", t: "09:00", m: "2026-03", brand: "Перекрёсток", place: "Тула",
      total: 200, reg: 200, disc: 0, ppaid: 0, bonus: 0, bspent: 0, cash: 200, card: null, fd: "3",
      items: [mkItem("Кола 2л", "Напитки", 200, 200, "КОЛА 2Л")] },
  ],
  series: [], anomalies: [], spanDays: 64,
};
// loadDash(data) прогоняет main.js с DOM-заглушками (повторно — для пустой базы)
function loadDash(data){
  const el = () => {
    const e = { innerHTML: "", innerText: "", textContent: "", style: {}, value: "", dataset: "",
      children: [], classList: { add() {}, remove() {}, toggle() {} },
      appendChild() {}, insertBefore() {}, setAttribute() {}, getAttribute: () => null,
      querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
    e.parentNode = e;   // boot() вставляет чипы в parentNode — даём самоссылку
    return e;
  };
  const saved = { document: globalThis.document, window: globalThis.window,
    si: globalThis.setInterval, st: globalThis.setTimeout };
  globalThis.document = { getElementById: () => el(), querySelector: () => el(),
    querySelectorAll: () => [], createElement: () => el(), createElementNS: () => el(),
    body: { classList: { add() {}, remove() {}, toggle() {} } }, addEventListener() {} };
  globalThis.window = {};
  globalThis.setInterval = () => 0;   // мост загрузчика не должен держать процесс
  globalThis.setTimeout = () => 0;
  globalThis.__X5_DATA__ = data;
  try {
    const src = readFileSync(new URL("../src/dashboard/main.js", import.meta.url), "utf8");
    new Function(src)();
  } finally {
    Object.assign(globalThis, { document: saved.document, window: saved.window,
      setInterval: saved.si, setTimeout: saved.st });
  }
}
loadDash(dashData);
const D = globalThis.__X5_TEST__;
test("дашборд загружается в Node и отдаёт тестовый доступ", () => {
  assert.ok(D && typeof D.filtered === "function" && D.DATA === dashData);
});

test("дашборд: фильтр по месяцу (периодные чеки) и winMonths", () => {
  D.set({ month: "2026-01", cat: "all", q: "", days: null });
  assert.equal(D.filteredPeriod().length, 2);
  assert.deepEqual(D.winMonths().keys, ["2026-01"]);   // только выбранный месяц окна
  D.set({ month: "all" });
  assert.equal(D.filteredPeriod().length, 3);
  assert.deepEqual(D.winMonths().keys, ["2026-01", "2026-02", "2026-03"]); // все месяцы окна
});

test("дашборд: категория — чеки с ней, spendOf суммирует только позиции категории", () => {
  D.set({ cat: "Молочные продукты", q: "", days: null, month: "all" });
  const rs = D.filtered();
  assert.equal(rs.length, 2);            // r1 и r2 содержат молоко
  const r1 = rs.find(r => r.id === "r1"), r2 = rs.find(r => r.id === "r2");
  assert.equal(D.spendOf(r1), 100);      // из r1 (300 ₽) прошло только молоко
  assert.equal(D.spendOf(r2), 150);
  assert.equal(D.itemsOf(rs).length, 2);
  D.set({ cat: "all" });
  assert.equal(D.spendOf(r1), 300);      // без фильтров — полная сумма чека
});

test("дашборд: поиск по названию позиции и по магазину", () => {
  D.set({ cat: "all", month: "all", days: null, q: "кола" });
  assert.deepEqual(D.filtered().map(r => r.id), ["r3"]);
  D.set({ q: "перекрёсток" });           // бренд чека в haystack
  assert.deepEqual(D.filtered().map(r => r.id), ["r3"]);
  D.set({ q: "молоко" });
  assert.deepEqual(D.filtered().map(r => r.id).sort(), ["r1", "r2"]);
  D.set({ q: "" });
});

test("дашборд: сортировка таблицы чеков", () => {
  D.set({ sort: { key: "total", dir: -1 }, q: "", cat: "all", month: "all" });
  assert.deepEqual(D.filtered().map(r => r.total), [300, 200, 150]);
  D.set({ sort: { key: "d", dir: -1 } });   // вернуть дефолт
});

test("дашборд: minDate живёт только у пресета дней", () => {
  D.set({ days: null });
  assert.equal(D.minDate(), null);
  D.set({ days: 30 });
  assert.match(String(D.minDate()), /^\d{4}-\d{2}-\d{2}$/);
  D.set({ days: null });
});

test("дашборд: фильтр «Тип чека» разводит доставку и магазин", () => {
  // изолированный прогон main.js с чеком доставки: общий dashData не трогаем,
  // чтобы остальные тесты видели исходные три чека. del так же, как loader.js
  // (isDelivery(purchaseType))
  loadDash({ ...dashData, receipts: dashData.receipts.concat([
    { id: "r4", d: "2026-02-14", t: "10:00", m: "2026-02", brand: "Доставка X5", place: "Москва",
      total: 500, reg: 500, disc: 0, ppaid: 0, bonus: 0, bspent: 0, cash: null, card: 500,
      fd: "4", del: true,
      items: [mkItem("Набор продуктов", "Прочее", 500, 500, "НАБОР ПРОДУКТОВ")] },
  ]) });
  const T = globalThis.__X5_TEST__;
  T.set({ pt: "delivery", month: "all", cat: "all", q: "", days: null });
  assert.deepEqual(T.filteredPeriod().map(r => r.id), ["r4"], "доставка — только чек с del");
  T.set({ pt: "shop" });
  assert.deepEqual(T.filteredPeriod().map(r => r.id), ["r1", "r2", "r3"], "магазин — без del");
  T.set({ pt: "all" });
  assert.equal(T.filteredPeriod().length, 4, "без фильтра — все чеки");
});

test("csv: защита от формул, но отрицательные числа остаются числами", () => {
  // регресс: 173 реальные строки с отрицательной скидкой раньше уезжали как «'-4,5»
  assert.equal(D.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(D.csvCell("+cmd()"), "'+cmd()");
  assert.equal(D.csvCell("@x"), "'@x");
  assert.equal(D.csvCell("-4,5"), '"-4,5"');   // число: без апострофа, кавычки из-за запятой
  assert.equal(D.csvCell("-12.5"), "-12.5");
  assert.equal(D.csvCell("--fake"), "'--fake");
  assert.equal(D.csvCell("-товар"), "'-товар");
});

test("csv: разделители и кавычки", () => {
  assert.equal(D.csvCell("Молоко, 1л"), '"Молоко, 1л"');
  assert.equal(D.csvCell("a;b"), '"a;b"');
  assert.equal(D.csvCell('скажи "привет"'), '"скажи ""привет"""');
  assert.equal(D.csvNum(1234.5), "1234,5");
  assert.equal(D.csvNum(null), "");
});

test("хелперы дашборда: esc / emptyRow / pctCol / kpiCard", () => {
  const escStr = D.esc('<b x="1">');
  // сырых символах разметки быть не должно; сущности собираем по кодам,
  // чтобы в тексте теста не повторять ту же запись, что проверяем
  assert.ok(!/[<>"]/.test(escStr), 'esc должен экранировать <, > и кавычки');
  assert.ok(escStr.includes(String.fromCharCode(38, 108, 116, 59)), 'esc должен давать сущность lt');
  assert.ok(escStr.includes(String.fromCharCode(38, 113, 117, 111, 116, 59)), 'esc должен давать сущность quot');
  assert.equal(D.emptyRow(3, "нет"), '<tr><td colspan="3" class="muted">нет</td></tr>');
  assert.equal(D.pctCol(0), "var(--mut)");
  assert.equal(D.pctCol(5), "var(--bad)");
  assert.equal(D.pctCol(-5), "var(--ok)");
  const card = D.kpiCard({ l: "Расходы", v: "100 ₽", n: "1 чек" });
  assert.ok(card.includes("Расходы") && card.includes("100 ₽"));
});

test("хелперы дашборда: plural / med / ruDate / niceNum / shortPlace", () => {
  const f = ["чек", "чека", "чеков"];
  assert.equal(D.plural(1, f), "чек");
  assert.equal(D.plural(3, f), "чека");
  assert.equal(D.plural(11, f), "чеков");
  assert.equal(D.plural(21, f), "чек");
  assert.equal(D.med([3, 1, 2]), 2);
  assert.equal(D.med([1, 2]), 1.5);
  assert.equal(D.med([]), 0);
  assert.equal(D.ruDate("2026-01-02"), "02.01.2026");
  assert.equal(D.niceNum(1200), 1000);
  assert.equal(D.shortPlace("Санкт-Петербург, 191036, ул. Ленина"), "Санкт-Петербург, ул. Ленина");
});

test("inflStats: индекс Ласпейреса, пороги ±2%, промо-выброс отбрасывается", () => {
  D.set({ infDir: 1 });
  const its = [
    { norm: "МОЛОКО", n: "Молоко 1л", d: "2026-01-01", p: 100, q: 1, c: "Молочные продукты" },
    { norm: "МОЛОКО", n: "Молоко 1л", d: "2026-02-01", p: 110, q: 1, c: "Молочные продукты" },
    { norm: "ХЛЕБ", n: "Хлеб бородинский", d: "2026-01-05", p: 50, q: 1, c: "Хлеб" },
    { norm: "ХЛЕБ", n: "Хлеб бородинский", d: "2026-03-01", p: 50, q: 1, c: "Хлеб" },
    { norm: "КОЛА", n: "Кола 2л", d: "2026-01-01", p: 10, q: 1, c: "Напитки" },
    { norm: "КОЛА", n: "Кола 2л", d: "2026-02-01", p: 100, q: 2, c: "Напитки" },
  ];
  const s = D.inflStats(its);
  assert.equal(s.diffs.length, 2);        // КОЛА отброшен: 10 < 40% медианы (55)
  assert.equal(s.inflated.length, 1);     // молоко +10%
  assert.equal(s.defl.length, 0);
  assert.equal(s.neutral.length, 1);      // хлеб 0%
  assert.equal(s.zeros, 1);
  assert.equal(Math.round(s.avg * 10) / 10, 5);           // медиана([10, 0])
  // Ласпейрес: вес — траты базового периода (100 + 50), не Пааше
  assert.equal(Math.round(s.idx * 100) / 100, 6.67);      // (100×1.10 + 50×1.00)/150
});

test("inflCards: карточки блока инфляции без DOM", () => {
  const html = D.inflCards({ diffs: [], inflated: [], defl: [], neutral: [], zeros: 0, avg: 0, idx: 0 });
  assert.ok(html.includes("Индекс корзины"));
  assert.ok(html.includes("В пределах ±2%"));
});

test("дашборд: пустая база — data-missing и boot без исключений", () => {
  // живой регресс: раньше render() всё равно уходил в winMonths и падал
  // на .slice у неопределённого period.from (пустая база = чистый экран без ошибок)
  const errs = [];
  const ce = console.error;
  console.error = (...a) => errs.push(a.map(String).join(" "));
  try {
    loadDash({ generated: "тест", source: "тест", stats: {}, period: { from: null, to: null },
      months: [], cats: [], receipts: [], series: [], anomalies: [], spanDays: 0 });
  } finally { console.error = ce; }
  assert.deepEqual(errs, []);
});

test("logicMismatch: метка логики в базе против текущей", () => {
  assert.equal(logicMismatch(LOGIC_VERSION), false);  // база под текущей логикой
  assert.equal(logicMismatch("x5-2020-01-01-old"), true); // устаревшая метка → «Обновить»
  assert.equal(logicMismatch(null), false);   // метки нет (новая база) — не рассинхрон
  assert.equal(logicMismatch(undefined), false);
  assert.equal(logicMismatch(""), false);
});

// ---------- wipe(): единственная операция потери данных юзера ----------
// fake-indexeddb — dev-зависимость: в CI/чистом клоне тест аккуратно пропускается
let storeMod = null;
try {
  await import("fake-indexeddb/auto");
  storeMod = await import("../src/logic/store.js");
} catch {
  console.log("  skip  wipe(): нет fake-indexeddb (npm install) — тест пропущен");
}
if (storeMod) {
  try {
    const db = await storeMod.openDb();
    await new Promise((res, rej) => {
      const tx = db.transaction("receipts", "readwrite");
      tx.objectStore("receipts").put({ receiptDate: "2026-01-01" }, "x5:fixture");
      tx.oncomplete = res; tx.onerror = () => rej(tx.error);
    });
    assert.equal(await storeMod.countAll(), 1);
    await storeMod.wipe();
    assert.equal(await storeMod.countAll(), 0);
    assert.equal(await storeMod.getMeta("lastSync"), undefined);
    passed++; console.log("  ok  wipe() очищает receipts/items/meta (fake-indexeddb)");
  } catch (e) {
    failed++; console.error(`FAIL  wipe() (fake-indexeddb)\n      ${e.message}`);
  }
}

// ---------- вся история: интеграция на стабе fetch (fake-indexeddb) ----------
// Стаб повторяет поведение X5: лоадер отдаёт дату регистрации 2026-03, чеки есть
// начиная с 2025-10 (до регистрации — X5 показывает покупки и раньше), месяцы
// 2025-09 и 2025-08 пустые, 2025-07 и старше не должны даже запрашиваться.
if (storeMod) {
  const rawFix = extractPayload(decoded).receipts[0];
  atest("вся история: probe от даты регистрации до двух пустых месяцев", async () => {
    async function tsText(obj) {
      const reader = encode(obj).getReader();
      const chunks = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
      let off = 0;
      for (const c of chunks) { bytes.set(c, off); off += c.length; }
      return new TextDecoder().decode(bytes);
    }
    const realFetch = globalThis.fetch;
    const posts = [];
    let loaderCalls = 0;
    globalThis.fetch = async (url, opts = {}) => {
      const u = String(url);
      if (u.includes("_routes=")) {
        loaderCalls++;
        return { ok: true, status: 200,
          text: async () => 'x "creationDate","2026-03-10T09:15:00" y' };
      }
      if (u.includes("history.data")) {
        const p = new URLSearchParams(String(opts.body || ""));
        const from = p.get("from") || "";
        posts.push(from);
        const has = from >= "2025-10-01";
        const text = await tsText({ data: {
          additionalReceiptsResponse: has ? [rawFix] : [], isNewData: true } });
        return { ok: true, status: 200, text: async () => text };
      }
      throw new Error(`неожиданный fetch в тесте: ${u}`);
    };
    try {
      const res = await (await import("../src/logic/sync.js")).sync({
        allHistory: true, delayMs: 0, log: () => {},
      });
      assert.equal(res.from, "2025-10-01", `ожидалось начало 2025-10-01, получено ${res.from}`);
      assert.equal(res.partial, false, `partial: ${res.error}`);
      assert.equal(res.authError, null);
      assert.equal(loaderCalls, 1, "лоадер с creationDate должен запроситься один раз");
      assert.ok(posts.includes("2025-09-01"), "probe должен проверить месяц до начала");
      assert.ok(posts.includes("2025-08-01"), "второй пустой месяц тоже проверяется");
      assert.ok(!posts.includes("2025-07-01"),
        "после двух пустых месяцев подряд поиск обязан остановиться");
      // один и тот же fixture-чек перезаписывается месяцами — в базе одна запись
      assert.equal(await storeMod.countAll(), 1);
    } finally {
      globalThis.fetch = realFetch;
      await storeMod.wipe(); // не оставляем тестовые чеки следующим тестам
    }
  });
  atest("вся история: лоадер недоступен — fallback на 60 месяцев без падения", async () => {
    const realFetch = globalThis.fetch;
    let loaderAttempts = 0;
    globalThis.fetch = async (url) => {
      if (String(url).includes("_routes=")) {
        loaderAttempts++;
        throw new Error("сеть недоступна");
      }
      if (String(url).includes("history.data")) {
        const reader = encode({ data: {
          additionalReceiptsResponse: [rawFix], isNewData: true } }).getReader();
        const chunks = [];
        for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); }
        const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
        let off = 0; for (const c of chunks) { bytes.set(c, off); off += c.length; }
        const text = new TextDecoder().decode(bytes);
        return { ok: true, status: 200, text: async () => text };
      }
      throw new Error(`неожиданный fetch в тесте: ${url}`);
    };
    try {
      const res = await (await import("../src/logic/sync.js")).sync({
        allHistory: true, delayMs: 0, log: () => {},
      });
      // лоадер упал → historyStart вернул fallback (месяц ~60 месяцев назад),
      // sync не упал, чеки записались
      assert.equal(loaderAttempts, 1, "лоадер должен был запроситься");
      assert.equal(res.partial, false, `partial: ${res.error}`);
      assert.ok(res.from && /^\d{4}-\d{2}-01$/.test(res.from), `from: ${res.from}`);
      assert.ok(res.total >= 1, "чеки должны записаться");
    } finally {
      globalThis.fetch = realFetch;
      await storeMod.wipe();
    }
  });
  atest("первая страница: isNewData=true вместо page (запрос как у сайта X5)", async () => {
    // живой замер 2026-12-09: page=0 и isNewData=true отдают одинаковые чеки,
    // но сайт шлёт isNewData=true — наша первая страница делает так же
    async function tsText(obj) {
      const reader = encode(obj).getReader();
      const chunks = [];
      for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); }
      const bytes = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
      let off = 0; for (const c of chunks) { bytes.set(c, off); off += c.length; }
      return new TextDecoder().decode(bytes);
    }
    const realFetch = globalThis.fetch;
    const bodies = [];
    globalThis.fetch = async (url, opts = {}) => {
      if (String(url).includes("history.data")) {
        const p = new URLSearchParams(String(opts.body || ""));
        bodies.push(Object.fromEntries(p.entries()));
        const first = p.get("page") === null;          // первый запрос — без page
        const text = await tsText({ data: {
          additionalReceiptsResponse: first ? [rawFix] : [], isNewData: first } });
        return { ok: true, status: 200, text: async () => text };
      }
      throw new Error(`неожиданный fetch в тесте: ${url}`);
    };
    try {
      const res = await (await import("../src/logic/sync.js")).sync({
        months: 1, delayMs: 0, log: () => {},
      });
      assert.ok(bodies.length >= 2, `ожидалось >=2 запросов, получено ${bodies.length}`);
      assert.equal(bodies[0].isNewData, "true", "первая страница уходит с isNewData=true");
      assert.equal(bodies[0].page, undefined, "на первой странице параметра page быть не должно");
      assert.match(bodies[0].from || "", /^\d{4}-\d{2}-\d{2}$/, "from — дата начала диапазона");
      assert.equal(bodies[1].page, "1", "догрузка — обычная page=1");
      assert.equal(res.partial, false, `partial: ${res.error}`);
    } finally {
      globalThis.fetch = realFetch;
      await storeMod.wipe();
    }
  });
} else {
  console.log("  skip  вся история: нет fake-indexeddb (npm install) — тесты пропущены");
}

// async-тесты — после wipe-блока: им нужен поднятый fake-indexeddb
for (const [name, fn] of asyncTests) {
  try { await fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { failed++; console.error(`FAIL  ${name}\n      ${e.message}`); }
}

console.log(`\nитого: ${passed} ok, ${failed} fail`);
process.exit(failed ? 1 : 0);
