import { loadAll } from "../logic/sync.js";

const $ = (id) => document.getElementById(id);

function fmt(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

async function refresh() {
  const { lastSync, error } = await chrome.runtime.sendMessage({ type: "meta" });
  $("last").textContent = fmt(lastSync);
  if (error) { $("status").textContent = error; $("status").classList.add("err"); }
  else { $("status").textContent = "готово"; $("status").classList.remove("err"); }
  try {
    const recs = await loadAll();
    $("count").textContent = recs.length ? `${recs.length}` : "0";
  } catch { $("count").textContent = "0"; }
}

$("sync").addEventListener("click", async () => {
  $("status").textContent = "обновляю…";
  const r = await chrome.runtime.sendMessage({ type: "sync", months: 12 });
  if (r.ok) $("status").textContent = `+${r.res.new} новых, всего ${r.res.total}`;
  else { $("status").textContent = r.error; $("status").classList.add("err"); }
  refresh();
});

$("dash").addEventListener("click", () => chrome.tabs.create({ url: "src/dashboard/dashboard.html" }));

refresh();
