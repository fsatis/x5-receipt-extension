// Service worker: будильник суточного синка + сообщения от popup/options/dashboard.
import { sync, check, X5AuthError } from "./logic/sync.js";
import { getMeta } from "./logic/store.js";

const ALARM = "x5-daily-sync";
const LAST_ERROR_KEY = "lastSyncError";

async function runSync(reason) {
  try {
    const res = await sync({ months: 12, log: () => {} });
    await chrome.storage.local.set({
      [LAST_ERROR_KEY]: null,
      lastSyncOk: new Date().toISOString(),
      lastSyncResult: res,
    });
    console.log(`[${reason}] синк ok: +${res.new} новых, всего ${res.total}`);
  } catch (e) {
    const msg = e instanceof X5AuthError
      ? "нет доступа к X5: откройте x5club.ru и войдите в аккаунт"
      : String(e && e.message || e);
    await chrome.storage.local.set({ [LAST_ERROR_KEY]: msg, lastSyncErrorAt: new Date().toISOString() });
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
        const res = await sync({ months: msg.months || 12, log: () => {} });
        return sendResponse({ ok: true, res });
      }
      if (msg.type === "meta") {
        return sendResponse({
          ok: true,
          lastSync: await getMeta("lastSync"),
          error: (await chrome.storage.local.get(LAST_ERROR_KEY))[LAST_ERROR_KEY],
        });
      }
      sendResponse({ ok: false, error: "unknown message" });
    } catch (e) {
      sendResponse({ ok: false, error: String(e && e.message || e) });
    }
  })();
  return true; // async response
});
