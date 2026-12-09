// Дашборд-страница расширения: собирает DATA из IndexedDB в форме, которую ждёт
// шаблон, и подставляет в template.html.
import { loadAll } from "../logic/sync.js";
import { category, isDelivery } from "../logic/normalize.js";
import { getMeta } from "../logic/store.js";

// Хелперы ниже (money/ruDate/plural/med) намеренно дублируются с main.js:
// template.html должен оставаться самодостаточным (его вставляет этот загрузчик
// целиком), поэтому общего модуля для него без сборщика не бывает.
function money(v) {
  return (v ?? 0).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " ₽";
}

function monthsRange(recs) {
  if (!recs.length) return [];
  const keys = recs.map((r) => r.receiptDate.slice(0, 7)).sort();
  const [y1, m1] = keys[0].split("-").map(Number);
  const [y2, m2] = keys[keys.length - 1].split("-").map(Number);
  const out = [];
  for (let y = y1, m = m1; `${y}-${String(m).padStart(2, "0")}` <= `${y2}-${String(m2).padStart(2, "0")}`;) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    m++; if (m === 13) { y++; m = 1; }
  }
  return out;
}

function buildSeries(recs, minPoints = 2, limit = 60) {
  // чеки с оплатой баллами участвуют: normalize() вернул реальную цену
  // (цена строки + списанные баллы). Пропускаем только строки старых
  // синхронизаций без i.points — там цена ещё нетто, как её отдал X5
  const by = new Map();
  for (const r of recs) {
    for (const i of r.items) {
      if (!i.unitPrice || i.unitPrice <= 0) continue;
      if ((r.pointsPaid || 0) > 0 && i.points == null) continue;
      if (!by.has(i.normName)) by.set(i.normName, []);
      by.get(i.normName).push({ d: r.receiptDate, p: Math.round(i.unitPrice * 100) / 100,
                                q: i.qty, name: i.name, c: i.category,
                                promo: !!(i.priceRegular && i.unitPrice < i.priceRegular - 0.001),
                                pts: (r.pointsPaid || 0) > 0 });
    }
  }
  const series = [];
  for (const [norm, pts] of by) {
    if (pts.length < minPoints) continue;
    pts.sort((a, b) => a.d.localeCompare(b.d));
    series.push({ norm, name: pts[pts.length - 1].name, c: pts[0].c, points: pts });
  }
  series.sort((a, b) => b.points.length - a.points.length);
  return series.slice(0, limit);
}

function median(arr) {
  const a = [...arr].sort((x, y) => x - y);
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

function ruDate(iso) { const [y, m, d] = (iso || "").split("-"); return d && m && y ? `${d}.${m}.${y}` : iso; }

function plural(n, f) { const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? f[2] : b > 1 && b < 5 ? f[1] : b === 1 ? f[0] : f[2]; }

function anomalies(recs, series) {
  const out = [];
  const its = recs.flatMap((r) => r.items);
  const total = recs.reduce((s, r) => s + (r.total || 0), 0) || 1;

  // 1) подорожание повторяющихся товаров
  const hikes = [];
  for (const s of series) {
    const pr = s.points.map((p) => p.p);
    if (pr.length < 3) continue; // 2 точки: сравнение с одной прошлой ценой — шум
    const prevMed = median(pr.slice(0, -1));
    const last = pr[pr.length - 1];
    if (prevMed && last > prevMed * 1.15)
      hikes.push([last / prevMed - 1, s, prevMed, last]);
  }
  hikes.sort((a, b) => b[0] - a[0]);
  for (const [pct, s, prev, last] of hikes.slice(0, 4)) {
    out.push({ lvl: "bad", icon: "📈",
      title: `+${Math.round(pct * 100)}% · «${s.name}»`,
      text: `Цена выросла: ~${money(prev)} → ${money(last)}; последняя покупка ${ruDate(s.points[s.points.length-1].d)}, покупок: ${s.points.length}` });
  }

  // 2) промо-цены
  const promos = [];
  for (const s of series) {
    const pr = s.points.map((p) => p.p);
    if (pr.length < 3) continue;
    const med = median(pr);
    for (const p of s.points) if (p.p < med * 0.4) promos.push([s, p, med]);
  }
  for (const [s, p, med] of promos.slice(0, 3)) {
    out.push({ lvl: "info", icon: "🏷️", title: `Промо-цена: ${s.name}`,
      text: `${ruDate(p.d)}: ${money(p.p)} вместо обычной ~${money(med)} — скидка ${Math.round(100 - p.p / med * 100)}%` });
  }

  // 3) дубли
  for (let i = 0; i < recs.length; i++)
    for (let j = i + 1; j < recs.length; j++) {
      const a = recs[i], b = recs[j];
      if (a.receiptDate !== b.receiptDate || a.brand !== b.brand) continue;
      const sameTotal = Math.abs((a.total || 0) - (b.total || 0)) < 0.02;
      const sameFd = a.fd && a.fd === b.fd;
      if (sameTotal || sameFd)
        out.push({ lvl: "bad", icon: "♻️", title: "Возможен дубль чека",
          text: `${ruDate(a.receiptDate)}, ${a.receiptTime || ""} и ${b.receiptTime || ""} — ${a.brand}; ` +
                (sameTotal ? `суммы совпадают: ${money(a.total)}` : `совпадают фискальные данные (ФД ${a.fd})`) });
    }

  // 4) поздние покупки
  const late = recs.filter((r) => (r.receiptTime || "").padStart(5, "0") >= "22:00"); // padStart: «9:05» не станет «после 22:00»
  if (late.length)
    out.push({ lvl: "info", icon: "🌙",
      title: `${late.length} ${plural(late.length, ["чек", "чека", "чеков"])} после 22:00 — ${money(late.reduce((s, r) => s + (r.total || 0), 0))}`,
      text: "Покупки после 22:00: " + late.slice(0, 4).map((r) => `${r.receiptDate} ${r.receiptTime} (${money(r.total)})`).join(", ") });

  // 5) доля алкоголя/табака
  // «крупнейшая категория» — только если алкоголь действительно первая по сумме:
  // в узком периоде лидером может быть любая категория, и текст не должен врать
  const byCat = {};
  for (const i of its) byCat[i.category] = (byCat[i.category] || 0) + (i.total || 0);
  const topCat = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0]?.[0];
  for (const cat of ["Алкоголь", "Табак и никотин"]) {
    const s = byCat[cat] || 0;
    if (s / total > 0.15)
      out.push({ lvl: "warn", icon: cat === "Алкоголь" ? "🍺" : "🚬",
        title: `${cat}: ${Math.round(s / total * 100)}% расходов за период`,
        text: cat === "Алкоголь"
          ? `${money(s)} из ${money(total)} общих расходов${cat === topCat ? " — крупнейшая категория" : ""}`
          : `${money(s)} за период` });
  }

  // 6) самое дорогое: строка + цена за единицу
  if (recs.length) {
    let top = null, topR = null;
    for (const r of recs) for (const i of r.items)
      if (!top || (i.total || 0) > (top.total || 0)) { top = i; topR = r; }
    let pricey = null, priceyR = null;
    for (const r of recs) for (const i of r.items)
      if (!pricey || (i.unitPrice || 0) > (pricey.unitPrice || 0)) { pricey = i; priceyR = r; }
    if (top) {
      let line = `Строка чека: ${top.name} — ${money(top.total)}`;
      if ((top.qty || 1) > 1 && top.unitPrice) line += ` = ${top.qty} × ${money(top.unitPrice)}`;
      line += ` (${topR.receiptDate}, ${topR.brand})`;
      // перевод строки, а не <br>: аномалии попадают на дашборд через esc()
      if (pricey && pricey.unitPrice)
        line += `\nЦена за единицу: ${pricey.name.slice(0, 60)} — ${money(pricey.unitPrice)}/${pricey.unit || "шт"} (${priceyR.receiptDate})`;
      out.push({ lvl: "ok", icon: "💸", title: "Самое дорогое в чеках", text: line });
    }
  }

  // 7) скидки и баллы
  const disc = recs.filter((r) => r.discount);
  if (disc.length) {
    const net = disc.map((r) => ({ r, n: r.discount || 0 })); // промо-скидка целиком: баллы — оплата, не скидка
    const dsum = net.reduce((s, x) => s + x.n, 0);
    const reg = disc.reduce((s, r) => s + (r.totalRegular ?? r.total ?? 0), 0);
    const best = net.reduce((a, b) => (b.n > a.n ? b : a));
    out.push({ lvl: "ok", icon: "🏷️",
      title: `Скидки по акциям: ${money(dsum)} (${Math.round(dsum / reg * 1000) / 10}% от цены без скидок)`,
      text: `Учтено ${disc.length} ${plural(disc.length, ["чек", "чека", "чеков"])} с промо-скидками; оплата баллами — способ оплаты и в расчёт не входит; максимальная скидка — ${best.r.receiptDate}, ${best.r.brand}: ${money(best.n)} из ${money(best.r.totalRegular ?? best.r.total)}` });
  }
  const pts = recs.filter((r) => (r.pointsPaid || 0) > 0);
  if (pts.length) {
    const psum = pts.reduce((s, r) => s + r.pointsPaid, 0);
    out.push({ lvl: "info", icon: "🪙", title: `Баллами оплачено ${money(psum)} в ${pts.length} ${plural(pts.length, ["чеке", "чеках", "чеках"])}`,
      text: "Списанные баллы добавлены к цене строки — цена остаётся реальной (до списания), поэтому такие чеки участвуют в истории цен наравне с остальными" });
  }
  const be = recs.reduce((s, r) => s + (r.bonus || 0), 0);
  const bs = recs.reduce((s, r) => s + (r.bonusSpent || 0), 0);
  const bcount = recs.filter((r) => (r.bonus || 0) > 0).length;
  if (be || bs)
    out.push({ lvl: "ok", icon: "🎁",
      title: `Баллы X5: начислено ${Math.round(be).toLocaleString("ru-RU")} ₽, списано ${Math.round(bs).toLocaleString("ru-RU")} ₽`,
      text: `За период: начисления в ${bcount} ${plural(bcount, ["чеке", "чеках", "чеках"])}, сальдо ${money(be - bs)}. Это не текущий баланс — в приложении он считается за весь период.` });

  return out;
}

function buildData(recs) {
  // схема категорий могла смениться (LOGIC_VERSION) — пересчитываем i.category из названия,
  // чтобы дашборд (пончики, dropdown, таблица) показывал текущие 23 категории, а не старые из БД
  for (const r of recs) for (const i of r.items || []) i.category = category(i.name);
  const series = buildSeries(recs);
  const cats = [...new Set(recs.flatMap((r) => r.items.map((i) => i.category)))].sort();
  const sum = (fn) => Math.round(recs.reduce((s, r) => s + (fn(r) || 0), 0) * 100) / 100;
  return {
    generated: new Date().toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }),
    source: `X5 Клуб · ${recs.length} ${plural(recs.length, ["чек", "чека", "чеков"])}`,
    stats: {
      // промо-скидка: normalize() вычитает из неё списанные баллы, здесь
      // остаются только акции (баллы показаны points_paid отдельной строкой)
      discount: sum((r) => r.discount),
      regular_total: sum((r) => r.totalRegular ?? r.total ?? 0),
      points_paid: sum((r) => r.pointsPaid),
      points_count: recs.filter((r) => (r.pointsPaid || 0) > 0).length,
      bonus: sum((r) => r.bonus),
      bonus_spent: sum((r) => r.bonusSpent),
    },
    period: {
      from: recs.reduce((a, r) => (r.receiptDate < a ? r.receiptDate : a), recs[0]?.receiptDate || ""),
      to: recs.reduce((a, r) => (r.receiptDate > a ? r.receiptDate : a), recs[0]?.receiptDate || ""),
    },
    months: monthsRange(recs),
    cats,
    receipts: recs.map((r) => ({
      id: r.id, d: r.receiptDate, t: r.receiptTime,
      m: r.receiptDate.slice(0, 7), brand: r.brand,
      place: (r.place || "").includes("http") ? r.brand : r.place,
      merchant: r.merchant, total: r.total, cash: r.cash, card: r.card,
      origin: "x5", disc: r.discount, reg: r.totalRegular, net: r.network, x5: r.x5Id,
      bonus: r.bonus, bspent: r.bonusSpent, ppaid: r.pointsPaid,
      fd: r.fd, fpd: r.fpd,
      // заказ доставки (purchaseType) — фильтр «Тип чека» в шапке дашборда;
      // чеки старых синков без поля считаются покупкой в магазине (isDelivery)
      del: isDelivery(r.purchaseType),
      items: r.items.map((i) => ({
        n: i.name, q: i.qty || 1, p: i.unitPrice, t: i.total || 0, c: i.category,
        norm: i.normName, pr: i.priceRegular, disc: i.discount, plu: i.plu, u: i.unit,
        pts: i.points,
      })),
    })),
    series: series.map((s) => ({ norm: s.norm, name: s.name, points: s.points })),
    anomalies: anomalies(recs, series),
  };
}

async function init() {
  // document.write шаблона подставляет loader.js снова — не запускаться повторно
  if (globalThis.__X5_BOOTED__) return;
  globalThis.__X5_BOOTED__ = 1;
  const recs = await loadAll();
  // мост для main.js: наблюдения пересчитываются при смене периода фильтра
  // (сырые чеки той же формы, что уходили в buildData)
  globalThis.__X5_ANOM__ = { recs, anomalies, buildSeries };
  // CSP расширения (script-src 'self') блокирует inline-скрипт шаблона,
  // поэтому используем prepared-версию шаблона: скрипт вынесен в main.js,
  // данные передаются через globalThis.__X5_DATA__ (window сохраняется при document.open)
  const tpl = await (await fetch(chrome.runtime.getURL("src/dashboard/template.extension.html"))).text();
  const data = recs.length ? buildData(recs) : {
    generated: "—", source: "нет данных — требуется обновление",
    stats: {}, period: {}, months: [], cats: [], receipts: [], series: [], anomalies: [],
  };
  globalThis.__X5_DATA__ = data;
  document.open();
  document.write(tpl);
  document.close();
}

init();
