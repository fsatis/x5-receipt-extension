// Синтезирует turbo-stream ответ, похожий на живой /lk/history.data,
// чтобы офлайн проверить декодер и normalize без cookie.
import { encode } from "../vendor/turbo-stream.mjs";
import { writeFileSync } from "fs";

const receipt = {
  rtlTxnId: "tx-1",
  created: "2026-04-12T18:22:11+03:00",
  codeTc: "D",
  purchaseType: "offline", // тип чека X5: покупка в магазине (фильтр дашборда)
  nameTc: "Пятёрочка",
  title: "Покупка в Пятёрочке",
  storeId: "38AW",
  storeAddress: "г. Уфа г. Дорога Жизни, 46",
  amountRegular: "255.97",
  amountPromo: "212.37",
  checkNum: "231",
  fiscalNum: "2216229",
  ofdurl: "https://ofd.ru/1",
  payments: [
    { code: "3208", name: "Оплата картой лояльности", value: "-23.60" },
    { code: "1", name: "Банковская карта", value: "-212.37" },
  ],
  loyaltyMovementsOperation: [
    { amount: "-236", currencyName: "баллы", operationName: "Оплата баллами" },
    { amount: "359", currencyName: "баллы", operationName: "Начисление баллов" },
  ],
  // списание баллов ПОСТРОЧНО (баллы /10 = рубли): пиво «оплачено» баллами
  // на 23,60 ₽ — как в живых ответах X5 (loyaltyMovementsPlu)
  loyaltyMovementsPlu: [
    { operationName: "Оплата покупки", operationType: "PAYMENT", amount: "-236",
      currencyId: 3, currencyName: "баллы", pluId: "12345" },
  ],
  items: [
    // регуляр 165.98 (2×82.99) − акция 20.00 = 145.98 − баллы 23.60 = нетто 122.38
    { name: "Пиво Чисто Питерское Барное св. 0.45л", quantity: 2, pricePromo: "122.38",
      priceRegular: "165.98", priceItem: "61.19", weightUomCode: "шт", pluId: "12345",
      percentPromo: "-43.60" },
    { name: "Молоко САРАФ. 2.5% 930мл", quantity: 1, pricePromo: "89.99",
      priceRegular: "89.99", priceItem: "89.99", weightUomCode: "шт", pluId: "23456",
      percentPromo: "0.00" },
  ],
};
// чек доставки — второй тип для фильтра «Тип чека» дашборда (магазин vs доставка)
const delivery = {
  rtlTxnId: "tx-2",
  created: "2026-05-20T12:00:00+03:00",
  codeTc: "D",
  purchaseType: "delivery",
  nameTc: "Доставка X5",
  title: "Заказ доставки",
  storeId: "38AW",
  storeAddress: "г. Уфа г. Дорога Жизни, 46",
  amountRegular: "500.00",
  amountPromo: "500.00",
  checkNum: "1",
  fiscalNum: "2216230",
  ofdurl: "https://ofd.ru/2",
  payments: [
    { code: "1", name: "Банковская карта", value: "-500.00" },
  ],
  loyaltyMovementsOperation: [],
  loyaltyMovementsPlu: [],
  items: [
    { name: "Набор продуктов «Пятёрочка»", quantity: 1, pricePromo: "500.00",
      priceRegular: "500.00", priceItem: "500.00", weightUomCode: "шт", pluId: "54321",
      percentPromo: "0.00" },
  ],
};
const payload = { additionalReceiptsResponse: [receipt, delivery], isNewData: true };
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
