// Service worker: будильник суточного синка + сообщения от popup/options/dashboard.
import { sync, check, X5AuthError } from "./logic/sync.js";
import { getMeta } from "./logic/store.js";

const ALARM = "x5-daily-sync";

async function runSync(reason, { openDashboard = false } = {}) {
  // прогресс по месяцам — в storage, popup рисует полосу
  const months = 12;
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
    if (openDashboard)
      chrome.tabs.create({ url: chrome.runtime.getURL("src/dashboard/dashboard.html") });
  } catch (e) {
    const msg = e instanceof X5AuthError
      ? "нет доступа к X5: откройте x5club.ru и войдите в аккаунт"
      : String(e && e.message || e);
    await chrome.storage.local.set({
      lastSyncError: msg, lastSyncErrorAt: new Date().toISOString(), syncProgress: null,
    });
    console.error(`[${reason}] синк упал: ${msg}`);
    // уведомление — только об ошибке (правило проекта)
    try {
      await chrome.notifications.create({
        type: "basic", iconUrl: "icons/128.png", title: "Аналитика X5: ошибка синхронизации",
        message: msg,
      });
    } catch (_) { /* notifications может быть недоступен */ }
  }
}

// ручной синк для popup: частичный провал не бросается, а возвращается
// с флагом partial (что-то уже загружено — пользователь должен это видеть)
async function syncSafe({ months, openDashboard }) {
  const onProgress = (p) => chrome.storage.local.set({ syncProgress: p }).catch(() => {});
  try {
    const res = await sync({ months, log: () => {}, onProgress });
    await chrome.storage.local.set({
      lastSyncError: null, lastSyncOk: new Date().toISOString(),
      lastSyncResult: res, syncProgress: null,
    });
    if (openDashboard)
      chrome.tabs.create({ url: chrome.runtime.getURL("src/dashboard/dashboard.html") });
    return res;
  } catch (e) {
    // месяц упал полностью: то, что успело загрузиться, осталось в базе
    const error = String(e && e.message || e);
    let total = 0, saved = 0;
    try {
      const { loadAll } = await import("./logic/sync.js");
      saved = (await loadAll()).length;
      total = saved;
    } catch (_) { /* база может быть пуста */ }
    const res = { partial: true, new: 0, upd: 0, total: saved, error, from: "", to: "" };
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
        // Частичный провал (упали не все месяцы) — не бросаем: возвращаем результат с partial.
        const res = await syncSafe({ months: msg.months || 12, openDashboard: !!msg.openDashboard });
        if (res.thrown) return sendResponse({ ok: false, error: res.thrown });
        return sendResponse({ ok: true, res });
      }
      if (msg.type === "meta") {
        return sendResponse({
          ok: true,
          lastSync: await getMeta("lastSync"),
          lastResult: await getMeta("lastSyncResult"),
          error: (await chrome.storage.local.get("lastSyncError")).lastSyncError,
        });
      }
      sendResponse({ ok: false, error: "unknown message" });
    } catch (e) {
      sendResponse({ ok: false, error: String(e && e.message || e) });
    }
  })();
  return true; // async response
});
