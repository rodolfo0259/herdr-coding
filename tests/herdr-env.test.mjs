// lib/herdr_env.py: o .env da máquina vira o config.js de cada mod. Três promessas:
// sem .env, o repo versiona exatamente o que o renderizador produz (nenhum valor de máquina no
// código); o formato documentado no .env.example é aceito; o que não é válido para com a linha certa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const herdr = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const renderer = join(herdr, "lib/herdr_env.py");
const NEUTRAL = {
  workspaceDir: "", vaultDir: "", vaultDocDirs: [], ticketPrefix: "", stagingBranch: "", rejectedBranchPrefixes: [],
};

/** Roda o renderizador com o .env dado (null = arquivo ausente) e um HOME falso. */
function render(envText, home = "/home/u") {
  const dir = mkdtempSync(join(tmpdir(), "herdr-env-"));
  const file = join(dir, ".env");
  if (envText !== null) writeFileSync(file, envText);
  try {
    return spawnSync("python3", ["-I", renderer, envText === null ? join(dir, "ausente.env") : file],
      { encoding: "utf8", env: { ...process.env, HOME: home } });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Os valores do config.js, lidos como o mod os lê: o módulo importado de verdade. */
async function values(result) {
  const dir = mkdtempSync(join(tmpdir(), "herdr-env-mod-"));
  const file = join(dir, "config.js");
  writeFileSync(file, result.stdout);
  try {
    return (await import(pathToFileURL(file).href)).ENV;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("sem .env, cada mod versiona exatamente o padrão neutro que o renderizador produz", async () => {
  const neutral = render(null);
  assert.equal(neutral.status, 0, neutral.stderr);
  assert.deepEqual(await values(neutral), NEUTRAL, "padrão com valor de máquina dentro do repo");
  for (const mod of ["projects", "terminals-list"]) {
    assert.equal(readFileSync(join(herdr, "herdr-app/mods", mod, "config.js"), "utf8"), neutral.stdout, `${mod}/config.js fora do padrão`);
  }
});

test("formato do .env.example: aspas, export, comentário de linha inteira, listas separadas por vírgula", async () => {
  const r = render([
    "# comentário de linha inteira", "",
    'export HERDR_WORKSPACE_DIR="~/work"', "HERDR_VAULT_DIR='~/notes'",
    "HERDR_VAULT_DOC_DIRS=wiki/tasks, wiki/triagem,", "HERDR_TICKET_PREFIX=PROJ",
    "HERDR_STAGING_BRANCH=release/homolog", "HERDR_REJECTED_BRANCH_PREFIXES=feature/,wip/",
  ].join("\n"), "/home/u");
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(await values(r), {
    workspaceDir: "/home/u/work",
    vaultDir: "/home/u/notes",
    vaultDocDirs: ["wiki/tasks", "wiki/triagem"],
    ticketPrefix: "PROJ",
    stagingBranch: "release/homolog",
    rejectedBranchPrefixes: ["feature/", "wip/"],
  });
});

test("caminho: $HOME expande, relativo sai do HOME, absoluto fica como está", async () => {
  const home = "/home/u";
  assert.equal((await values(render("HERDR_WORKSPACE_DIR=$HOME/x\n", home))).workspaceDir, "/home/u/x");
  assert.equal((await values(render("HERDR_WORKSPACE_DIR=projects/work\n", home))).workspaceDir, "/home/u/projects/work");
  assert.equal((await values(render("HERDR_WORKSPACE_DIR=/srv/work\n", home))).workspaceDir, "/srv/work");
});

test("vault: sem HERDR_VAULT_DIR as pastas de Docs ficam vazias, mesmo com HERDR_VAULT_DOC_DIRS", async () => {
  assert.deepEqual((await values(render("HERDR_VAULT_DOC_DIRS=wiki/tasks\n"))).vaultDocDirs, []);
});

test("vault com HERDR_VAULT_DIR e sem pastas: o padrão é wiki/tasks", async () => {
  const env = await values(render("HERDR_VAULT_DIR=/abs/vault\n"));
  assert.equal(env.vaultDir, "/abs/vault");
  assert.deepEqual(env.vaultDocDirs, ["wiki/tasks"]);
});

test("valor com aspas e barra invertida não quebra o módulo JS gerado", async () => {
  const env = await values(render('HERDR_WORKSPACE_DIR=/a"b\\c\n'));
  assert.equal(env.workspaceDir, '/a"b\\c');
});

test("o que não é válido para com rc 2 e a linha ou a chave que errou", () => {
  const cases = [
    ["HERDR_TICKET_PREFIX=proj\n", /HERDR_TICKET_PREFIX/],
    ["HERDR_TICKET_PREFIX=PROJ\nlixo\n", /linha 2/],
    ["VAULT=/x\n", /linha 1/],
    ["HERDR_VAULT_DIR=/v\nHERDR_VAULT_DOC_DIRS=../fora\n", /relativo à vault/],
    ["HERDR_VAULT_DIR=/v\nHERDR_VAULT_DOC_DIRS=/abs\n", /relativo à vault/],
    ["HERDR_STAGING_BRANCH=a b\n", /HERDR_STAGING_BRANCH/],
  ];
  for (const [text, want] of cases) {
    const r = render(text);
    assert.equal(r.status, 2, `${JSON.stringify(text)} deveria falhar:\n${r.stdout}`);
    assert.match(r.stderr, want, JSON.stringify(text));
  }
});
