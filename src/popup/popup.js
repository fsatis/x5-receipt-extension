const $ = (id) => document.getElementById(id);

function fmt(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function setStatus(text, isErr = false) {
  $("status").textContent = text;
  $("status").classList.toggle("err", isErr);
}

function markHint(show) {
  // подсказка про вход на x5club.ru показывается, только когда есть ошибка,
  // частичный провал или база пуста — в спокойном состоянии она только шумит
  document.body.classList.toggle("show-hint", !!show);
}

function showProgress(p) {
  // p: {done, total, month} | null
  const bar = $("bar"), fill = bar.querySelector("i");
  if (!p) { bar.style.display = "none"; $("hint").textContent = ""; return; }
  bar.style.display = "block";
  fill.style.width = `${Math.round((p.done / Math.max(1, p.total)) * 100)}%`;
  $("hint").textContent = `месяц ${p.month}: ${p.done} из ${p.total} · после обновления дашборд откроется в новой вкладке`;
}

async function refresh() {
  try {
    const meta = await chrome.runtime.sendMessage({ type: "meta" });
    $("last").textContent = fmt(meta.lastSync);
    const err = meta.error;
    const partial = !!(meta.lastResult && meta.lastResult.partial);
    if (partial && err && meta.lastResult.total > 0)
      setStatus(`частично: всего ${meta.lastResult.total}; ${err}`, true);
    else if (err) setStatus(err, true);
    else setStatus("готово");
    // счётчик приходит из meta (count() по базе) — раньше ради одной цифры
    // грузились все чеки со всеми позициями
    $("count").textContent = String(meta.count ?? "—");
    markHint(!!err || partial || !meta.count);
  } catch (e) {
    setStatus(`фон недоступен: ${String(e && e.message || e)}`, true);
    $("count").textContent = "—";
    markHint(true);
  }
}

$("sync").addEventListener("click", async () => {
  $("sync").disabled = true;
  setStatus("обновляю…");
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

// прогресс пишет service worker во время синка
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.syncProgress) return;
  showProgress(changes.syncProgress.newValue);
});

// версия берётся из manifest.json, чтобы бейдж в попапе всегда совпадал с реальной
$("ver").textContent = `v${chrome.runtime.getManifest().version}`;

refresh();
