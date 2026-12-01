# Ручная установка UI-модернизации v1.7.0

Репозиторий: `fsatis/x5-receipt-extension`. Файлы в архиве повторяют структуру
репозитория — просто скопируйте их поверх вашей локальной копии.

## Состав архива (10 файлов)

| Файл | Что меняет |
|---|---|
| `manifest.json` | версия 1.6.7 → **1.7.0** |
| `src/popup/popup.html` | новый дизайн попапа (все JS-хуки сохранены) |
| `src/options/options.html` | новый дизайн настроек, кнопка стирания — в красной danger-зоне |
| `src/dashboard/dashboard.html` | страница-загрузчик дашборда (спиннер в фирменном стиле) |
| `src/dashboard/template.html` | новый дизайн-дашборд: дизайн-токены light/dark, скелетон, error-state, toast, sticky-навигация |
| `src/dashboard/main.js` | сгенерирован из template.html (не редактировать руками) |
| `src/dashboard/template.extension.html` | сгенерирован из template.html (не редактировать руками) |
| `tests/prepare.js` | конвейер сборки без изменений логики (комментарии уточнены) |
| `.github/workflows/release.yml` | **новый**: автосоздание релиза при изменении manifest.json на main |
| `.github/release-body.md` | **новый**: текст заметок к релизу v1.7.0 |

`src/dashboard/loader.js` в архив НЕ включён и заменять его не нужно — там живёт
реальная реализация чтения IndexedDB.

## Шаги

1. **Распакуйте архив** и скопируйте файлы поверх локальной копии репозитория
   (пути совпадают; каталог `.github` может не существовать — создастся сам).

2. **(Необязательная проверка сборки)** В корне репозитория выполните:
   ```
   node tests/prepare.js
   ```
   Команда должна отработать без ошибок; `main.js` и `template.extension.html`
   перегенерируются в то же самое содержимое (конвейер идемпотентен).

3. **Коммит и пуш в main:**
   ```
   git add manifest.json src/popup/popup.html src/options/options.html src/dashboard/dashboard.html src/dashboard/template.html src/dashboard/main.js src/dashboard/template.extension.html tests/prepare.js .github
   git commit -m "UI-модернизация: popup, options, dashboard; дизайн-токены light/dark; v1.7.0"
   git push origin main
   ```
   Если предпочитаете PR: создайте ветку `ui-modernization`, запушьте в неё,
   откройте PR на `main` и смёржите его — результат тот же.

4. **Релиз — два варианта:**
   - **Автоматически (рекомендуется):** после пуша в `main` workflow
     `.github/workflows/release.yml` увидит изменение `manifest.json`, возьмёт
     оттуда версию `1.7.0` и создаст релиз `v1.7.0` с заметками из
     `.github/release-body.md`. Проверьте вкладки **Actions** и **Releases**
     через минуту-две. Если релиз с таким тегом уже есть — workflow просто
     пропустит шаг (идемпотентно).
     Если Actions выключены для репозитория: включите в Settings → Actions →
     General → «Allow all actions and reusable workflows» либо используйте вариант ниже.
   - **Вручную:** Releases → **Draft a new release** → тег `v1.7.0` на последнем
     коммите `main` (Target: main) → заголовок `v1.7.0` → в описание вставьте
     содержимое `.github/release-body.md` → **Publish release**. GitHub сам
     приложит исходный zip.

5. **Проверка расширения:** `chrome://extensions` → перезагрузите распакованное
   расширение → откройте попап, настройки и дашборд. Тема следует системной
   (светлая/тёмная), акцент — красный X5. Версия в бейджах попапа и настроек —
   1.7.0. Дашборд при пустой базе покажет состояние «Данные не загружены»,
   при загрузке — скелетон, затем карточки и графики.

6. **После релиза** ветку `test-write-access` в репозитории можно удалить
   (она была технической, для проверки записи).
