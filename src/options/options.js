import { wipe } from "../logic/store.js";

const $ = (id) => document.getElementById(id);
const out = $("out");

// версия — из manifest.json, как бейдж в попапе
$("ver").textContent = `v${chrome.runtime.getManifest().version}`;

// сохранённая глубина истории и режим «вся история»: их же используют попап
// и автообновление (background читает те же ключи storage)
chrome.storage.local.get(["months", "allHistory"]).then(({ months, allHistory }) => {
  if (months) $("months").value = months;
  $("allHistory").checked = !!allHistory;
  $("months").disabled = !!allHistory;
});
function depthNote() {
  if ($("allHistory").checked) {
    out.classList.remove("err");
    out.textContent = "Режим: вся история — синк идёт от реального начала покупок до сегодня.";
    return;
  }
  const n = Math.max(1, Math.min(60, Number($("months").value) || 12));
  out.classList.remove("err");
  out.textContent = `Глубина истории сохранена: ${n} мес. — применяется к ручному и автообновлению.`;
}
$("allHistory").addEventListener("change", () => {
  const on = $("allHistory").checked;
  $("months").disabled = on;
  chrome.storage.local.set({ allHistory: on });
  depthNote();
});
$("months").addEventListener("change", () => {
  const n = Math.max(1, Math.min(60, Number($("months").value) || 12));
  $("months").value = n;
  chrome.storage.local.set({ months: n });
  depthNote();
});

$("wipe").addEventListener("click", async () => {
  if (!confirm("Удалить все локально сохранённые чеки?")) return;
  await wipe();
  // сбрасываем и статус входа: после стирания попап честно скажет
  // «нет данных — нажмите Обновить», а не будет показывать старый баннер
  await chrome.storage.local.set({
    authState: "unknown", authError: null,
    lastSyncError: null, lastSyncResult: null, syncProgress: null,
  });
  out.textContent = "Локальные данные удалены.";
});
