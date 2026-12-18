// Smoke dos mods no runtime real: `herdr-app check <pasta>` carrega o mod no QuickJS do
// Herdr e falha se um import não resolve ou se o init estoura.
//
// O que ele NÃO é: cobertura de render. Medido: um `throw new Error()` no topo de
// `heatmapCard` de um mod passou no check (sem snapshot carregado, o caminho de render não
// é alcançado na carga). Serve como gate de import/inicialização — não como prova de que a
// tela funciona. Para mexer em método de View, abrir o mod no app continua sendo o teste.
// Roda só com o app instalado; sem ele, nada a provar (a máquina não é uma dev box do Herdr).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const modsDir = resolve(dirname(fileURLToPath(import.meta.url)), "../herdr-app/mods");
const have = spawnSync("sh", ["-c", "command -v herdr-app"], { encoding: "utf8" }).status === 0;

const MODS = have ? readdirSync(modsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : [];

test("herdr-app check carrega cada mod", { skip: have ? false : "herdr-app não instalado nesta máquina" }, () => {
  assert.ok(MODS.length >= 6, `poucos mods encontrados: ${MODS.length}`);
  for (const mod of MODS) {
    const r = spawnSync("herdr-app", ["check", join(modsDir, mod)], { encoding: "utf8", timeout: 120000 });
    assert.equal(r.status, 0, `mod ${mod} não carregou:\n${(r.stdout ?? "") + (r.stderr ?? "")}`.trim());
  }
});

test("o gate não é decorativo: import quebrado faz o check falhar", { skip: have ? false : "herdr-app não instalado nesta máquina" }, () => {
  // Sem este caso, "todos os mods passam" poderia ser só um check que não olha nada: o check
  // é assíncrono e passou a ser a única prova de runtime dos mods no repo.
  const dir = mkdtempSync(join(tmpdir(), "herdr-gate-"));
  const copy = join(dir, "projects");
  cpSync(join(modsDir, "projects"), copy, { recursive: true });
  writeFileSync(join(copy, "main.js"), 'import { naoExiste } from "./arquivo-que-nao-existe.js";\n' + readFileSync(join(copy, "main.js"), "utf8"));
  try {
    const r = spawnSync("herdr-app", ["check", copy], { encoding: "utf8", timeout: 120000 });
    assert.notEqual(r.status, 0, "check aceitou mod com import inexistente — gate não vale nada");
    assert.match(`${r.stdout}${r.stderr}`, /cannot resolve module/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
