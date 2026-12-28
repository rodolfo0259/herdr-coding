// Este repo é público. Nada de empresa, projeto ou caminho de máquina pode ficar no código
// ou na documentação: esses valores moram no .env (gitignored, fora do pacote). A identidade de
// quem publica (autor do repo) não é fuga de config: .git/ e a autoria do LICENSE estão fora.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const herdr = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Estado da máquina que o próprio app/instalador escreve, e o projeto do vídeo (gitignored):
// não é código do repo. `assets` é mídia binária (vídeo e capa): byte aleatório casa com padrão de texto.
const SKIP = new Set(["node_modules", ".git", ".env", "herdr-video", "assets", "runtime.json", "gpui-kit.d.ts", "jsconfig.json", "herdr.d.ts"]);
// Os próprios testes carregam fixtures com valores falsos de máquina (ex.: /home/u).
const SKIP_FILES = new Set(["tests/herdr-portable.test.mjs", "tests/herdr-env.test.mjs", "tests/herdr-install-check.test.mjs", "tests/herdr-libs.test.mjs"]);
const MARKERS = [
  [/\/home\/[a-z0-9_]/i, "caminho de home"],
  [/\/Users\/[a-z0-9_]/i, "caminho de home (macOS)"],
  [/kodes|droz|dzdev/i, "nome de empresa, projeto ou ticket"],
  [/void\/obsidian/i, "vault pessoal"],
  [/[\w.+-]+@(?!gmail\.com$)[\w-]+\.[a-z]{2,}/i, "e-mail"],
];

function filesUnder(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  }).filter((p) => !SKIP_FILES.has(relative(herdr, p).replaceAll("\\", "/")));
}

test("o repo não tem referência de empresa, pessoa ou máquina", () => {
  const hits = [];
  for (const path of filesUnder(herdr)) {
    const text = readFileSync(path, "utf8");
    for (const [pattern, what] of MARKERS) {
      const found = text.match(pattern);
      if (found) hits.push(`${relative(herdr, path)}: ${what} (${found[0]})`);
    }
  }
  assert.deepEqual(hits, []);
});
