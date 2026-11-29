const $ = (id) => document.getElementById(id);

function fmt(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function setStatus(text, isErr = false) {
  $("status").textContent = text;
  $("status").classList.toggle("err", isErr);
  // зелёный «готово» — позитивный сигнал; остальное нейтральное/красное
  $("status").classList.toggle("ok", !isErr && text === "готово");
}

function setAuth(state, error) {
  // баннер «нет входа» — главное честное место про авторизацию в попапе.
  // «unknown» баннер не показывает: пусть статус скажет «нет данных — нажмите Обновить»
  const on = state === "fail";
  $("auth").classList.toggle("on", on);
  if (on && error) $("authMsg").textContent = error;
  setMode(on ? "auth" : "sync"); // кнопка: «Авторизоваться» при fail, иначе «Обновить»
}

// --- режим главной кнопки: «Обновить» (синк) или «Авторизоваться» (открыть x5club.ru) ---
let mode = "sync"; // "sync" | "auth"
function setMode(m) {
  mode = m;
  $("sync").textContent = m === "auth" ? "Авторизоваться" : "Обновить";
}

async function probeAuth() {
  // быстрый запрос первой страницы истории: при мёртвой сессии X5 ответит
  // 202+redirect на /auth — check() бросит X5AuthError, и это честный «fail»
  try {
    await chrome.runtime.sendMessage({ type: "check" });
    return "ok";
  } catch (e) {
    return "fail";
  }
}

function markHint(show) {
  // подсказка под кнопками — только для не-auth ошибок и «ещё не синкнулись»:
  // отсутствие входа показывает баннер сверху, а проверенная пустая история
  // (синк был, чеков 0, ошибок нет) подсказки не заслуживает
  document.body.classList.toggle("show-hint", !!show);
}

function showProgress(p) {
  // p: {done, total, month, at} | null; «at» — защита от протухания:
  // воркер могли убить посреди синка, и бар «1 из 13» больше не значит «идёт синк»
  const bar = $("bar"), fill = bar.querySelector("i");
  if (!p) { bar.style.display = "none"; $("hint").textContent = ""; return; }
  bar.style.display = "block";
  fill.style.width = `${Math.round((p.done / Math.max(1, p.total)) * 100)}%`;
  $("hint").textContent = `месяц ${p.month}: ${p.done} из ${p.total}`;
}

function stale(p) {
  // прогресс старше 10 минут — синк уже не идёт (MV3 убил воркер)
  return !!p && typeof p.at === "number" && Date.now() - p.at > 10 * 60 * 1000;
}

async function refresh() {
  try {
    const meta = await chrome.runtime.sendMessage({ type: "meta" });
    $("last").textContent = fmt(meta.lastSync);
    setAuth(meta.authState, meta.authError);
    // бар и статус — одна истина: если синк уже завершён (lastSyncOk свежее прогресса
    // или прогресса нет), бар обязан быть скрыт, даже если onChanged его ещё рисовал
    chrome.storage.local.get("syncProgress").then(({ syncProgress: p }) => {
      showProgress(stale(p) ? null : p);
    });
    const err = meta.error;                                    // упавший целиком синк
    const partial = !!(meta.lastResult && meta.lastResult.partial);
    // частичный провал: sync() не бросает, ошибка живёт в lastResult.error,
    // а lastSyncError при этом сбрасывается в null — раньше текст терялся,
    // и попап показывал «готово»
    const resErr = partial ? (meta.lastResult && meta.lastResult.error) : null;
    if (meta.authState === "fail") setStatus("нет входа в X5 Клуб", true);
    else if (err) setStatus(err, true);
    else if (partial) setStatus(`частично: всего ${meta.lastResult.total}; ${resErr || "часть месяцев не загрузилась"}`, true);
    else if (!meta.count && !meta.lastSync) setStatus("нет данных — нажмите «Обновить»");
    else setStatus("готово");
    $("count").textContent = String(meta.count ?? "—");
    markHint((!!err && meta.authState !== "fail") || (!meta.count && !meta.lastSync && !err));
  } catch (e) {
    setStatus(`фон недоступен: ${String(e && e.message || e)}`, true);
    $("count").textContent = "—";
    markHint(true);
  }
}

$("sync").addEventListener("click", async () => {
  // «Авторизоваться»: открыть x5club.ru в новой вкладке — вход решает всё,
  // синк после входа запустит сам пользователь кнопкой «Обновить»
  if (mode === "auth") {
    chrome.tabs.create({ url: "https://x5club.ru/lk" });
    setStatus("войдите на открывшейся странице и вернитесь сюда", false);
    markHint(false);
    return;
  }
  $("sync").disabled = true;
  setStatus("обновляю…");
  markHint(false); // на время прогона серая подсказка не нужна — есть статус и прогресс
  // глубина истории — общая с настройками (и с автообновлением)
  const months = Math.max(1, Math.min(60,
    Number((await chrome.storage.local.get("months")).months) || 12));
  showProgress({ done: 0, total: months, month: "…" });
  const r = await chrome.runtime.sendMessage({ type: "sync", months, openDashboard: true });
  showProgress(null);
  $("sync").disabled = false;
  if (r.ok && !r.res.partial)
    setStatus(`+${r.res.new} новых, всего ${r.res.total} — дашборд открыт в новой вкладке`);
  else if (r.ok && r.res.total > 0) // частичный успех: что-то загрузили, но часть месяцев упала
    setStatus(`частично: +${r.res.new} новых, всего ${r.res.total}. ${r.res.error}`, true);
  else // полный провал: ничего не загрузилось — показываем ошибку как есть
    setStatus(r.ok ? r.res.error : r.error, true);
  await refresh();
});

$("dash").addEventListener("click", () =>
  chrome.tabs.create({ url: chrome.runtime.getURL("src/dashboard/dashboard.html") }));

$("opts").addEventListener("click", () => chrome.runtime.openOptionsPage());

// прогресс и статус входа пишет service worker во время синка
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.syncProgress) {
    const p = changes.syncProgress.newValue;
    showProgress(stale(p) ? null : p);
  }
  if (changes.authState) {
    // баннер «нет входа» появляется мгновенно, как только sync() упрётся в мёртвую сессию
    setAuth(changes.authState.newValue, changes.authError?.newValue ?? null);
    if (changes.authState.newValue === "fail") setStatus("нет входа в X5 Клуб", true);
  }
});

// на открытии попапа — показать прогресс, если фоновый синк идёт прямо сейчас
// (раньше бар появлялся только по событию, а протухший висел вечно)
chrome.storage.local.get("syncProgress").then(({ syncProgress: p }) => {
  if (!stale(p)) showProgress(p);
});

// версия берётся из manifest.json, чтобы бейдж в попапе всегда совпадал с реальной
$("ver").textContent = `v${chrome.runtime.getManifest().version}`;

refresh();

// быстрый probe на открытии попапа, когда статус не «ok»:
// один запрос вместо догадок — застарелый «fail» (юзер уже вошёл на x5club.ru)
// превращается в «ok» и кнопка сама возвращается к «Обновить»; и наоборот
(async () => {
  try {
    const meta = await chrome.runtime.sendMessage({ type: "meta" });
    if (meta.authState === "ok") return;      // доступ подтверждён — не дёргаем X5
    $("status").textContent = "проверяю доступ…";
    await probeAuth(); // check() в background сам пишет authState:"ok"/"fail" → onChanged обновит UI
    await refresh();
  } catch { /* фон недоступен — refresh() уже показал ошибку */ }
})();
