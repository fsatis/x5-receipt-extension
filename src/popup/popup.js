import { loadAll } from "../logic/sync.js";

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

function showProgress(p) {
  // p: {done, total, month} | null
  const bar = $("bar"), fill = bar.querySelector("i");
  if (!p) { bar.style.display = "none"; $("hint").textContent = ""; return; }
  bar.style.display = "block";
  fill.style.width = `${Math.round((p.done / Math.max(1, p.total)) * 100)}%`;
  $("hint").textContent = `месяц ${p.month}: ${p.done} из ${p.total} · после обновления дашборд откроется в новой вкладке`;
}

async function refresh() {
  const { lastSync, error, lastResult } = await chrome.runtime.sendMessage({ type: "meta" });
  $("last").textContent = fmt(lastSync);
  if (lastResult && lastResult.partial)
    setStatus(`частично: всего ${lastResult.total}; ${error || "ошибка"}`, true);
  else if (error) setStatus(error, true);
  else setStatus("готово");
  try {
    const recs = await loadAll();
    $("count").textContent = String(recs.length);
  } catch { $("count").textContent = "0"; }
}

$("sync").addEventListener("click", async () => {
  $("sync").disabled = true;
  setStatus("обновляю…");
  showProgress({ done: 0, total: 12, month: "…" });
  const r = await chrome.runtime.sendMessage({ type: "sync", months: 12, openDashboard: true });
  showProgress(null);
  $("sync").disabled = false;
  if (r.ok && !r.res.partial)
    setStatus(`+${r.res.new} новых, всего ${r.res.total} — дашборд открыт в новой вкладке`);
  else if (r.ok) // частичный успех: что-то загрузили, но часть месяцев упала
    setStatus(`частично: +${r.res.new} новых, всего ${r.res.total}. ${r.res.error}`, true);
  else
    setStatus(r.error, true);
  await refresh();
});

$("dash").addEventListener("click", () =>
  chrome.tabs.create({ url: chrome.runtime.getURL("src/dashboard/dashboard.html") }));

// прогресс пишет service worker во время синка
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes.syncProgress) return;
  showProgress(changes.syncProgress.newValue);
});

// версия берётся из manifest.json, чтобы бейдж в попапе всегда совпадал с реальной
$("ver").textContent = `v${chrome.runtime.getManifest().version}`;

refresh();
