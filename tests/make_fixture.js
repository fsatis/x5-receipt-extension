// Синтезирует turbo-stream ответ, похожий на живой /lk/history.data,
// чтобы офлайн проверить декодер и normalize без cookie.
import { encode } from "../vendor/turbo-stream.mjs";
import { writeFileSync } from "fs";

const receipt = {
  rtlTxnId: "tx-1",
  created: "2026-04-12T18:22:11+03:00",
  codeTc: "D",
  nameTc: "Пятёрочка",
  title: "Покупка в Пятёрочке",
  storeId: "38AW",
  storeAddress: "г. Всеволожск, Дорога Жизни, 46",
  amountRegular: "512.40",
  amountPromo: "489.90",
  checkNum: "231",
  fiscalNum: "2216229",
  ofdurl: "https://ofd.ru/1",
  payments: [
    { code: "3208", name: "Оплата картой лояльности", value: "-23.60" },
    { code: "1", name: "Банковская карта", value: "-466.30" },
  ],
  loyaltyMovementsOperation: [
    { amount: "-236", currencyName: "баллы", operationName: "Оплата баллами" },
    { amount: "359", currencyName: "баллы", operationName: "Начисление баллов" },
  ],
  items: [
    { name: "Пиво Чисто Питерское Барное св. 0.45л", quantity: 8, pricePromo: "583.92",
      priceRegular: "663.92", priceItem: "72.99", weightUomCode: "шт", pluId: "12345" },
    { name: "Молоко САРАФ. 2.5% 930мл", quantity: 1, pricePromo: "89.99",
      priceRegular: "89.99", priceItem: "89.99", weightUomCode: "шт", pluId: "23456" },
  ],
};
const payload = { additionalReceiptsResponse: [receipt], isNewData: true };
const stream = encode(payload);
const chunks = [];
(async () => {
  const reader = stream.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  writeFileSync("tests/fixture.turbo", Buffer.concat(chunks));
  console.log("fixture записан");
})();
