// Service worker: будильник суточного синка + сообщения от popup/options/dashboard.
import { sync, check, X5AuthError } from "./logic/sync.js";
import { getMeta, countAll } from "./logic/store.js";

const ALARM = "x5-daily-sync";

// глубина истории: её хранит страница «Параметры» (chrome.storage.local.months).
// Одно значение используют popup, автообновление и «Синхронизировать сейчас» без явного months.
async function getMonths() {
  try {
    const { months } = await chrome.storage.local.get("months");
    const n = Number(months);
    if (Number.isFinite(n) && n >= 1 && n <= 60) return Math.round(n);
  } catch { /* storage недоступен — берём дефолт */ }
  return 12;
}

function notifyError(msg) {
  // уведомление — только об ошибке (правило проекта). Фиксированный id: новое
  // уведомление заменяет предыдущее, а не копится в трее.
  try {
    chrome.notifications.create("x5-sync-error", {
      type: "basic", iconUrl: "icons/128.png",
      title: "Аналитика X5: ошибка синхронизации", message: msg,
    });
  } catch (_) { /* notifications может быть недоступен */ }
}

function openDashboard() {
  chrome.tabs.create({ url: chrome.runtime.getURL("src/dashboard/dashboard.html") });
}

async function runSync(reason, { openDashboard = false } = {}) {
  // прогресс по месяцам — в storage, popup рисует полосу
  const months = await getMonths();
  const onProgress = (p) => chrome.storage.local.set({ syncProgress: p });
  try {
    const res = await sync({ months, log: () => {}, onProgress });
    await chrome.storage.local.set({
      lastSyncError: null,
      lastSyncOk: new Date().toISOString(),
      lastSyncResult: res,
      syncProgress: null,
    });
    console.log(`[${reason}] синк ok: +${res.new} новых, всего ${res.total}`);
    if (openDashboard) openDashboard();
  } catch (e) {
    const msg = e instanceof X5AuthError
      ? "нет доступа к X5: откройте x5club.ru и войдите в аккаунт"
      : String(e && e.message || e);
    await chrome.storage.local.set({
      lastSyncError: msg, lastSyncErrorAt: new Date().toISOString(), syncProgress: null,
    });
    console.error(`[${reason}] синк упал: ${msg}`);
    notifyError(msg);
  }
}

// ручной синк для popup: частичный провал не бросается, а возвращается
// с флагом partial (что-то уже загружено — пользователь должен это видеть)
async function syncSafe({ months, openDashboard = false }) {
  const onProgress = (p) => chrome.storage.local.set({ syncProgress: p }).catch(() => {});
  try {
    const res = await sync({ months, log: () => {}, onProgress });
    await chrome.storage.local.set({
      lastSyncError: null, lastSyncOk: new Date().toISOString(),
      lastSyncResult: res, syncProgress: null,
    });
    if (openDashboard) openDashboard();
    return res;
  } catch (e) {
    // месяц упал полностью: то, что успело загрузиться, осталось в базе
    const error = String(e && e.message || e);
    let total = 0;
    try { total = await countAll(); } catch { /* база может быть пуста */ }
    const res = { partial: true, new: 0, upd: 0, total, error, from: "", to: "" };
    await chrome.storage.local.set({
      lastSyncError: error, lastSyncErrorAt: new Date().toISOString(),
      lastSyncResult: res, syncProgress: null,
    });
    return res;
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  chrome.alarms.create(ALARM, { periodInMinutes: 6 * 60, delayInMinutes: 1 });
  // после установки/обновления — разовый синк, чтобы данные появились сразу
  if (details.reason === "install") runSync("install");
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) runSync("alarm");
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === "check") return sendResponse({ ok: true, text: await check() });
      if (msg.type === "sync") {
        // ручной запуск: прогресс и авто-открытие дашборда при успехе.
        // Частичный провал (упали не все месяцы) не бросается — возвращается
        // результат с partial и текстом ошибки, popup показывает его сам.
        const months = Number(msg.months) || (await getMonths());
        const res = await syncSafe({ months, openDashboard: !!msg.openDashboard });
        return sendResponse({ ok: true, res });
      }
      if (msg.type === "meta") {
        return sendResponse({
          ok: true,
          lastSync: await getMeta("lastSync"),
          lastResult: await getMeta("lastSyncResult"),
          error: (await chrome.storage.local.get("lastSyncError")).lastSyncError,
          count: await countAll(), // счётчик чеков без выгрузки всей базы
        });
      }
      sendResponse({ ok: false, error: "unknown message" });
    } catch (e) {
      sendResponse({ ok: false, error: String(e && e.message || e) });
    }
  })();
  return true; // async response
});
