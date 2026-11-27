import { wipe } from "../logic/store.js";

const $ = (id) => document.getElementById(id);
const out = $("out");

// версия — из manifest.json, как бейдж в попапе
$("ver").textContent = `v${chrome.runtime.getManifest().version}`;

// сохранённая глубина истории: её же используют попап и автообновление
chrome.storage.local.get("months").then(({ months }) => {
  if (months) $("months").value = months;
});
$("months").addEventListener("change", () => {
  const n = Math.max(1, Math.min(60, Number($("months").value) || 12));
  $("months").value = n;
  chrome.storage.local.set({ months: n });
  out.classList.remove("err");
  out.textContent = `глубина истории сохранена: ${n} мес. — используется и в попапе, и в автообновлении`;
});

$("check").addEventListener("click", async () => {
  out.classList.remove("err");
  out.textContent = "проверяю…";
  const r = await chrome.runtime.sendMessage({ type: "check" });
  out.textContent = r.ok ? r.text : r.error;
  if (!r.ok) out.classList.add("err");
});

$("sync").addEventListener("click", async () => {
  out.classList.remove("err");
  const months = Math.max(1, Math.min(60, Number($("months").value) || 12));
  out.textContent = `синхронизация за ${months} мес.…`;
  const r = await chrome.runtime.sendMessage({ type: "sync", months });
  if (r.ok) {
    const s = r.res;
    out.textContent = s.partial
      ? `частично: новых ${s.new}, всего в базе ${s.total}; ${s.error || "ошибка"}`
      : `готово: новых ${s.new}, обновлено ${s.upd}, всего в базе ${s.total}; ` +
        `период ${s.from}..${s.to}`;
    if (s.partial) out.classList.add("err");
  } else { out.textContent = r.error; out.classList.add("err"); }
});

$("wipe").addEventListener("click", async () => {
  if (!confirm("Удалить все локально сохранённые чеки?")) return;
  await wipe();
  out.textContent = "локальные данные стёрты";
});
