import { wipe } from "../logic/store.js";

const $ = (id) => document.getElementById(id);
const out = $("out");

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
    out.textContent = `готово: новых ${s.new}, обновлено ${s.upd}, всего в базе ${s.total}; ` +
      `период ${s.from}..${s.to}`;
  } else { out.textContent = r.error; out.classList.add("err"); }
});

$("wipe").addEventListener("click", async () => {
  if (!confirm("Удалить все локально сохранённые чеки?")) return;
  await wipe();
  out.textContent = "локальные данные стёрты";
});
