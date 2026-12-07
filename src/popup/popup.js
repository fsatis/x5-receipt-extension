import { logicMismatch } from "../logic/normalize.js";

const $ = (id) => document.getElementById(id);

function fmt(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function fmtPeriod(fromIso, toIso) {
  // «29.11.2025 – 29.11.2026» короче месяца словами: юзер сразу видит охват базы
  const ru = (iso) => {
    const [y, m, d] = (iso || "").split("-");
    return d && m && y ? `${d}.${m}.${y}` : iso;
  };
  return `${ru(fromIso)} – ${ru(toIso)}`;
}

function setStatus(text, isErr = false) {
  $("status").textContent = text;
  $("status").classList.toggle("err", isErr);
  // зелёный статус — только у успешного результата; остальное нейтральное/красное
  $("status").classList.toggle("ok", !isErr && text.startsWith("Готово"));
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
  // 202+redirect на /auth — check() бросит X5AuthError, и это честный «fail».
  // Раньше сюда возвращался "ok" при любом ответе sendMessage (отказ — только
  // reject), т.е. статус не отражал реальность: смотрим ещё и на флаг ok
  try {
    const r = await chrome.runtime.sendMessage({ type: "check" });
    return r && r.ok ? "ok" : "fail";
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
  // «месяц 2025-12» — машиноформат; юзеру понятнее «декабрь 2025» + номер шага
  const [yy, mm] = (p.month || "").split("-");
  const mName = { "01": "январь", "02": "февраль", "03": "март", "04": "апрель",
    "05": "май", "06": "июнь", "07": "июль", "08": "август", "09": "сентябрь",
    "10": "октябрь", "11": "ноябрь", "12": "декабрь" }[mm] || p.month;
  // стартовый шаг (month="…") — это ещё не «месяц 0 из 12», а подготовка запросов
  $("hint").textContent = mName && mName !== "…"
    ? `Месяц ${p.done} из ${p.total} · ${mName} ${yy || ""}`.trim()
    : "Подготовка…";
}

function stale(p) {
  // прогресс старше 10 минут — синк уже не идёт (MV3 убил воркер)
  return !!p && typeof p.at === "number" && Date.now() - p.at > 10 * 60 * 1000;
}

async function refresh(skipStatus = false) {
  try {
    const meta = await chrome.runtime.sendMessage({ type: "meta" });
    $("last").textContent = fmt(meta.lastSync);
    setAuth(meta.authState, meta.authError);
    // метка логики в базе устарела (расширение обновилось) — подсказка «Обновить»;
    // после успешного синка meta.logicVersion совпадёт с текущей и она скроется
    $("logichint").hidden = !logicMismatch(meta.logicVersion, meta.currentLogic);
    // бар и статус — одна истина: если синк уже завершён (lastSyncOk свежее прогресса
    // или прогресса нет), бар обязан быть скрыт, даже если onChanged его ещё рисовал
    chrome.storage.local.get("syncProgress").then(({ syncProgress: p }) => {
      const active = !!p && !stale(p); // null = синка нет: активным он быть не может
      showProgress(active ? p : null);
      // активный синк — главная правда экрана: статус «обновляю…», кнопка неактивна.
      // Раньше при открытии попапа посреди install-синка статус врал «готово»
      $("sync").disabled = active;
      if (active) {
        setStatus("Обновление…");
        markHint(false);
      }
    });
    const err = meta.error;                                    // упавший целиком синк
    const partial = !!(meta.lastResult && meta.lastResult.partial);
    $("count").textContent = String(meta.count ?? "—");
    if (skipStatus) {
      // сразу после действия: статус уже показывает его результат, не затираем.
      // Подсказку всё же корректируем: после успешного действия она не нужна
      if (!err && !partial) markHint(false);
      return;
    }
    // частичный провал: sync() не бросает, ошибка живёт в lastResult.error,
    // а lastSyncError при этом сбрасывается в null — раньше текст терялся,
    // и попап показывал «готово»
    const resErr = partial ? (meta.lastResult && meta.lastResult.error) : null;
    if (meta.authState === "fail") setStatus("Не выполнен вход в X5 Клуб", true);
    else if (err) setStatus(err, true);
    else if (partial) setStatus(`Частично: загружено ${meta.lastResult.total} чеков. ${resErr || "Часть месяцев не загрузилась"}`, true);
    else if (!meta.count && !meta.lastSync) setStatus("Нет данных — нажмите «Обновить»");
    else if (meta.lastResult && meta.lastResult.from) {
      // спокойное состояние для авторизованного: период загрузки отвечает
      // на вопрос «какие данные сейчас в базе»
      setStatus(`Готово · данные за ${fmtPeriod(meta.lastResult.from, meta.lastResult.to)}`);
    }
    else setStatus("Готово");
    markHint((!!err && meta.authState !== "fail") || (!meta.count && !meta.lastSync && !err));
    // skipStatus: статус оставлен результатом действия, но если синк-прогресс активен,
    // его правда важнее (установлен выше в .then, который выполняется позже)
  } catch (e) {
    setStatus(`Не удалось связаться с расширением: ${String(e && e.message || e)}`, true);
    $("count").textContent = "—";
    markHint(true);
  }
}

$("sync").addEventListener("click", async () => {
  // «Авторизоваться»: открыть x5club.ru в новой вкладке — вход решает всё,
  // синк после входа запустит сам пользователь кнопкой «Обновить»
  if (mode === "auth") {
    chrome.tabs.create({ url: "https://x5club.ru/lk" });
    setStatus("Войдите на открывшейся странице и вернитесь в попап", false);
    markHint(false);
    return;
  }
  $("sync").disabled = true;
  setStatus("Обновление…");
  markHint(false); // на время прогона серая подсказка не нужна — есть статус и прогресс
  try {
    // глубина истории — общая с настройками (и с автообновлением)
    const months = Math.max(1, Math.min(60,
      Number((await chrome.storage.local.get("months")).months) || 12));
    showProgress({ done: 0, total: months, month: "…" });
    const r = await chrome.runtime.sendMessage({ type: "sync", months, openDashboard: true });
    if (r.ok && !r.res.partial)
      // результат действия — не «Готово»: пользователь должен видеть, что произошло.
      // Статус перепишет refresh(), но только при следующем открытии попапа
      setStatus(`Данные обновлены: всего ${r.res.total} чеков. Дашборд открыт в новой вкладке.`);
    else if (r.ok && r.res.total > 0) // частичный успех: что-то загрузили, но часть месяцев упала
      setStatus(`Частично: +${r.res.new} новых, всего ${r.res.total} чеков. ${r.res.error}`, true);
    else if (r.ok) // всё «успешно», но чеков ноль: раньше уходило в setStatus(null, true) — пустой статус в ошибочном стиле
      setStatus(r.res.error || `Чеков не найдено за период ${r.res.from} — ${r.res.to}: X5 ничего не вернул, проверьте глубину истории`, true);
    else // полный провал: показываем ошибку как есть
      setStatus(r.error, true);
    await refresh(true); // счётчик и время обновить, статус-результат действия не трогать
  } catch (e) {
    // фон недоступен (перезагрузка расширения и т.п.): без этого статус
    // навсегда остался бы на «Обновление…» с заблокированной кнопкой
    setStatus(`Не удалось запустить обновление: ${String(e && e.message || e)}`, true);
    showProgress(null);
    markHint(true);
  } finally {
    $("sync").disabled = false;
  }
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
    // синк завершился (прогресс вычищен) — перерисовать всё: статус «готово · данные за…»,
    // счётчик, активность кнопки. Без этого «обновляю…» залипало до закрытия попапа
    if (p === null || stale(p)) refresh();
  }
  if (changes.authState) {
    // баннер «нет входа» появляется мгновенно, как только sync() упрётся в мёртвую сессию
    setAuth(changes.authState.newValue, changes.authError?.newValue ?? null);
    if (changes.authState.newValue === "fail") setStatus("Не выполнен вход в X5 Клуб", true);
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
    $("status").textContent = "Проверка доступа…";
    await probeAuth(); // check() в background сам пишет authState:"ok"/"fail" → onChanged обновит UI
    await refresh();
  } catch { /* фон недоступен — refresh() уже показал ошибку */ }
})();
