// Офлайн-тест: декодер turbo-stream + normalize + extractPayload + monthRanges
// на синтетическом живом формате. Запуск: node tests/run_tests.js
import { decode } from "../vendor/turbo-stream.mjs";
import { normalize, extractPayload, monthRanges, category, normName } from "../src/logic/normalize.js";
import { readFileSync } from "fs";
import assert from "assert";

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { failed++; console.error(`FAIL  ${name}\n      ${e.message}`); }
}

// --- декодер ---
const text = readFileSync(new URL("./fixture.turbo", import.meta.url), "utf8");
let decoded;
test("turbo-stream decode", async () => {}); // placeholder, реально ниже
const stream = new ReadableStream({
  start(c) { c.enqueue(new TextEncoder().encode(text)); c.close(); },
});
const result = await decode(stream);
await result.done;
decoded = result.value;

test("fixture декодируется в payload", () => {
  const p = extractPayload(decoded);
  assert.equal(p.receipts.length, 1);
  assert.equal(p.isNewData, true);
});

const rec = normalize(extractPayload(decoded).receipts[0]);

test("идентификатор чека", () => assert.equal(rec.id, "x5:tx-1"));
test("дата/время по Москве", () => {
  assert.equal(rec.receiptDate, "2026-04-12");
  assert.equal(rec.receiptTime, "18:22");
});
test("суммы", () => {
  assert.equal(rec.total, 489.9);
  assert.equal(rec.totalRegular, 512.4);
  assert.equal(rec.discount, 22.5);
});
test("цена за единицу vs сумма строки", () => {
  const beer = rec.items[0];
  assert.equal(beer.total, 583.92);          // сумма строки
  assert.equal(beer.unitPrice, 72.99);       // цена за единицу
  assert.equal(beer.qty, 8);
  assert.equal(beer.discount, 80);           // 663.92 - 583.92
});
test("оплата баллами из payments (₽, не ×10)", () => assert.equal(rec.pointsPaid, 23.6));
test("начисление баллов /10", () => {
  assert.equal(rec.bonus, 35.9);             // 359 ед. -> 35.9 ₽
  assert.equal(rec.bonusSpent, 23.6);        // -236 ед. -> 23.6 ₽
});
test("категории", () => {
  assert.equal(rec.items[0].category, "Алкоголь");   // пиво
  assert.equal(rec.items[1].category, "Молочные и яйца");
});
test("печенье попадает как в Python (Бакалея — регресс соответствия портов)", () => {
  // В ПК-словаре «печень» матчится раньше «печень(?!е)» из Мяса, но правило Снеков
  // идёт позже Бакалеи… проверяем фактическое поведение эталона:
  assert.equal(category("Печенье овсяное Классическое"), "Бакалея");
  assert.equal(category("К.Ц.Печень говяжья зам.1кг"), "Мясо и птица");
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

console.log(`\nитого: ${passed} ok, ${failed} fail`);
process.exit(failed ? 1 : 0);
