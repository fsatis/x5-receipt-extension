// Service worker: плановый синк (каждые 6 часов) + сообщения от popup/options/dashboard.
import { sync, check, X5AuthError } from "./logic/sync.js";
import { getMeta, countAll } from "./logic/store.js";
import { LOGIC_VERSION } from "./logic/normalize.js";

// имя будильника историческое («daily»); фактический период — 6 часов (см. onInstalled ниже)
const ALARM = "x5-daily-sync";

// воркер только что (пере)запустился — значит активного синка нет: любой висящий
// syncProgress — протухший хвост убитого MV3-воркера. Убираем, чтобы попап не рисовал
// бар «2 из 13» рядом со статусом «нет входа»
chrome.storage.local.remove("syncProgress").catch(() => {});

// глубина истории: её хранит страница «Настройки» (chrome.storage.local.months).
// Одно значение используют popup, автообновление и «Синхронизировать сейчас» без явного months.
async function getMonths() {
  try {
    const { months } = await chrome.storage.local.get("months");
    const n = Number(months);
    if (Number.isFinite(n) && n >= 1 && n <= 60) return Math.round(n);
  } catch { /* storage недоступен — берём дефолт */ }
  return 12;
}

// Режим «вся история» (галочка в настройках): sync() сам находит начало данных
// по дате регистрации аккаунта, месячная глубина в этом режиме не используется
async function getHistoryMode() {
  try {
    const { allHistory } = await chrome.storage.local.get("allHistory");
    return !!allHistory;
  } catch { return false; }
}

function notifyError(msg) {
  // уведомление — только об ошибке (правило проекта). Фиксированный id: новое
  // уведомление заменяет предыдущее, а не копится в трее.
  try {
    chrome.notifications.create("x5-sync-error", {
      type: "basic", iconUrl: "icons/128.png",
      title: "Аналитика X5: ошибка обновления данных", message: msg,
    });
  } catch (_) { /* notifications может быть недоступен */ }
}

function openDashboard() {
  chrome.tabs.create({ url: chrome.runtime.getURL("src/dashboard/dashboard.html") });
}

// Статус входа — единое место истины для попапа: "ok" | "fail" | "unknown".
// Пишем его только по событиям, которые о нём реально говорят:
// auth-ошибка → "fail", синк без auth-ошибок → "ok"; сетевые сбои статус не меняют.
async function setAuthState(state, error = null) {
  try {
    await chrome.storage.local.set({ authState: state, authError: error });
  } catch { /* воркер умирает — статус успеет записаться в следующий раз */ }
}

async function runSync(reason, { openDashboard = false } = {}) {
  // прогресс по месяцам — в storage, popup рисует полосу; «at» — отметка времени,
  // чтобы попап мог игнорировать протухший прогресс убитого воркера
  const months = await getMonths();
  const allHistory = await getHistoryMode();
  const onProgress = (p) =>
    chrome.storage.local.set({ syncProgress: { ...p, at: Date.now() } }).catch(() => {});
  try {
    const res = await sync({
      months, allHistory, log: () => {}, onProgress,
      // мгновенный фидбек о мёртвой сессии: sync() сообщает о первой auth-ошибке
      // сразу, не дожидаясь конца прогона — баннер в попапе появляется сразу
      onAuthError: (msg) => setAuthState("fail", msg).catch(() => {}),
    });
    await chrome.storage.local.set({
      lastSyncError: null,
      lastSyncOk: new Date().toISOString(),
      lastSyncResult: res,
      syncProgress: null,
    });
    // sync() не бросает auth-ошибки (месяцы собирают их в partial), поэтому
    // смотрим на res.authError — он не null, только если X5 отказывал в доступе
    await setAuthState(res.authError ? "fail" : "ok", res.authError);
    console.log(`[${reason}] синк ok: +${res.new} новых, всего ${res.total}`);
    if (openDashboard) openDashboard();
  } catch (e) {
    const authFail = e instanceof X5AuthError;
    const msg = authFail
      ? "Нет доступа к X5: войдите на x5club.ru и повторите обновление"
      : String(e && e.message || e);
    await chrome.storage.local.set({
      lastSyncError: msg, lastSyncErrorAt: new Date().toISOString(), syncProgress: null,
    });
    if (authFail) await setAuthState("fail", msg);
    console.error(`[${reason}] синк упал: ${msg}`);
    notifyError(msg);
  }
}

// ручной синк для popup: частичный провал не бросается, а возвращается
// с флагом partial (что-то уже загружено — пользователь должен это видеть)
async function syncSafe({ months, allHistory = false, openDashboard: openDash = false }) {
  const onProgress = (p) =>
    chrome.storage.local.set({ syncProgress: { ...p, at: Date.now() } }).catch(() => {});
  try {
    const res = await sync({
      months, allHistory, log: () => {}, onProgress,
      // как в runSync: статус входа пишется мгновенно по первой auth-ошибке
      onAuthError: (msg) => setAuthState("fail", msg).catch(() => {}),
    });
    await chrome.storage.local.set({
      lastSyncError: null, lastSyncOk: new Date().toISOString(),
      lastSyncResult: res, syncProgress: null,
    });
    await setAuthState(res.authError ? "fail" : "ok", res.authError);
    // ВАЖНО: параметр openDashboard затенял глобальную функцию openDashboard() —
    // вызов openDashboard() падал «is not a function» ПОСЛЕ успешного синка,
    // и popup показывал ошибку вместо результата
    if (openDash) openDashboard();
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
    if (e instanceof X5AuthError) await setAuthState("fail", error);
    return res;
  }
}

chrome.runtime.onInstalled.addListener(async (details) => {
  // синк каждые 6 часов + разовый сразу после УСТАНОВКИ (при обновлении расширения
  // данные в базе целы — лишний запрос X5 не нужен)
  chrome.alarms.create(ALARM, { periodInMinutes: 6 * 60, delayInMinutes: 1 });
  if (details.reason === "install") runSync("install");
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM) runSync("alarm");
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === "check") {
        // живая проверка доступа: заодно она и есть источник правды о входе
        try {
          const text = await check();
          await setAuthState("ok", null);
          return sendResponse({ ok: true, text });
        } catch (e) {
          if (e instanceof X5AuthError)
            await setAuthState("fail", String(e && e.message || e));
          return sendResponse({ ok: false, error: String(e && e.message || e) });
        }
      }
      if (msg.type === "sync") {
        // ручной запуск: прогресс и авто-открытие дашборда при успехе.
        // Частичный провал (упали не все месяцы) не бросается — возвращается
        // результат с partial и текстом ошибки, popup показывает его сам.
        const months = Number(msg.months) || (await getMonths());
        const res = await syncSafe({
          months, allHistory: await getHistoryMode(), openDashboard: !!msg.openDashboard,
        });
        return sendResponse({ ok: true, res });
      }
      if (msg.type === "meta") {
        const st = await chrome.storage.local.get(["lastSyncError", "authState", "authError", "lastSyncResult"]);
        return sendResponse({
          ok: true,
          lastSync: await getMeta("lastSync"),
          // lastSyncResult живёт в chrome.storage.local (пишут runSync/syncSafe),
          // а не в IndexedDB-meta — раньше meta.lastResult всегда был undefined
          lastResult: st.lastSyncResult || null,
          error: st.lastSyncError,
          authState: st.authState || "unknown",   // статус входа для баннера попапа
          authError: st.authError || null,
          count: await countAll(), // счётчик чеков без выгрузки всей базы
          // метка логики: stored из базы + текущая — попап сравнивает их
          // чистой функцией logicMismatch и предлагает «Обновить» при расхождении
          logicVersion: await getMeta("logicVersion"),
          currentLogic: LOGIC_VERSION,
        });
      }
      sendResponse({ ok: false, error: "unknown message" });
    } catch (e) {
      sendResponse({ ok: false, error: String(e && e.message || e) });
    }
  })();
  return true; // async response
});
