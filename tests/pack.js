// Упаковка релиза: x5-spend-analytics-v<версия>.zip — содержимое папки в корне архива
// (после распаковки выбранная папка сразу содержит manifest.json).
// Запуск: node tests/pack.js   (версия берётся из manifest.json)
import { execSync } from "child_process";
import { readFileSync, readdirSync, statSync, mkdirSync, copyFileSync, rmSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const version = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8")).version;
const out = join(root, `x5-spend-analytics-v${version}.zip`);

const SKIP_DIRS = new Set(["node_modules", "tests", ".git", ".release", ".github", "scripts"]);
const SKIP_FILES = new Set([".gitignore", ".gitattributes", "package-lock.json", "Thumbs.db", ".DS_Store",
  "README.md", "README-RELEASE.md", "package.json"]);
// мусор сборки не должен попадать в релизный zip: прошлая сборка утащила в архив
// старый zip и заметки (RELEASE_NOTES_*.md) из корня репо — в расширении им не место.
// В zip идут только файлы расширения: manifest.json, icons/, src/, vendor/.
// Документация, CI и npm-скрипты живут в репозитории (см. README-RELEASE).
function isJunk(rel) {
  // template.html — dev-шаблон-источник с inline-скриптом (его синхронизирует
  // prepare --sync); в рантайме грузится template.extension.html, поэтому в zip
  // он не нужен: лишний inline <script> в архиве — лишний повод для ревью CWS.
  return rel.endsWith(".zip") || rel.endsWith(".crx") || rel.endsWith(".pem")
    || rel.startsWith("RELEASE_NOTES_")
    || rel === "src/dashboard/template.html";
}

function walk(dir, base = "") {
  const files = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const rel = base ? `${base}/${name}` : name;
    if (SKIP_DIRS.has(name) || SKIP_FILES.has(name) || isJunk(rel)) continue;
    if (statSync(p).isDirectory()) files.push(...walk(p, rel));
    else files.push(rel);
  }
  return files;
}

// очистка через fs.rmSync: shell-команды rm нет в cmd.exe на Windows
rmSync(out, { force: true });
const staging = join(root, ".release");
rmSync(staging, { recursive: true, force: true });
mkdirSync(staging, { recursive: true });
for (const rel of walk(root)) {
  const dst = join(staging, rel);
  mkdirSync(dirname(dst), { recursive: true });
  copyFileSync(join(root, rel), dst);
}
// zip: на Windows — PowerShell Compress-Archive (внешнего zip.exe может не быть),
// на Linux/macOS (например, в CI) — утилита zip
if (process.platform === "win32") {
  const psStaging = staging.replace(/'/g, "''");
  const psOut = out.replace(/'/g, "''");
  execSync(
    `powershell -NoProfile -Command "Compress-Archive -Path '${psStaging}\\*' -DestinationPath '${psOut}' -Force"`,
    { stdio: "inherit" },
  );
} else {
  execSync(`cd "${staging}" && zip -r -q "${out}" .`, { stdio: "inherit" });
}
rmSync(staging, { recursive: true, force: true });
console.log("релиз:", out);
