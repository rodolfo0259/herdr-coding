// `herdr-account claude`: uma pasta CLAUDE_CONFIG_DIR por conta do Claude. O que estes testes seguram:
// a conta nova nunca recebe credencial nem identidade da principal, um login cancelado não deixa
// resto, e remover a pasta de uma conta não segue os links até a pasta principal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const script = resolve(dirname(fileURLToPath(import.meta.url)), "../bin/herdr-account");
const MAIN = { emailAddress: "ana@exemplo", fullName: "Ana", accountUuid: "u-1", organizationUuid: "o-1", organizationName: "Casa" };
const OTHER = { emailAddress: "bia@exemplo", fullName: "Bia", accountUuid: "u-2", organizationUuid: "o-2", organizationName: "Loja" };

// Faz o papel do `claude auth login`: grava a identidade e o login na pasta da conta, como o real.
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require("fs");
if (process.argv.slice(2).join(" ") !== "auth login") process.exit(9);
if (process.env.FAKE_RC !== "0") process.exit(Number(process.env.FAKE_RC));
const dir = process.env.CLAUDE_CONFIG_DIR;
if (process.env.FAKE_DURING) { // outro "Adicionar conta" que termina enquanto este login está aberto
  const { FAKE_DURING, CLAUDE_CONFIG_DIR, ...env } = process.env;
  require("child_process").spawnSync(FAKE_DURING, ["claude", "add"], { env });
}
const file = dir + "/.claude.json";
const state = JSON.parse(fs.readFileSync(file, "utf8"));
fs.writeFileSync(file, JSON.stringify({ ...state, oauthAccount: JSON.parse(process.env.FAKE_ACCOUNT) }));
fs.writeFileSync(dir + "/.credentials.json", JSON.stringify({ login: process.env.FAKE_LOGIN || "1", mcpOAuth: {}, ...JSON.parse(process.env.FAKE_CREDENTIALS || "{}") }));
if (process.env.FAKE_LIST) {
  const { CLAUDE_CONFIG_DIR, ...env } = process.env;
  fs.writeFileSync(env.FAKE_LIST, require("child_process").spawnSync(env.FAKE_SCRIPT, ["claude", "list"], { env }).stdout);
}
if (process.env.FAKE_TOGETHER) { // termina junto com o outro login: espera os dois chegarem aqui
  fs.writeFileSync(process.env.FAKE_TOGETHER + "/" + process.pid, "");
  while (fs.readdirSync(process.env.FAKE_TOGETHER).length < 2);
}
if (process.env.FAKE_HANG) { fs.writeFileSync(process.env.FAKE_HANG, ""); setInterval(() => {}, 1000); }
`;

function machine({ account = MAIN } = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "herdr-acct-")));
  const claude = join(home, ".claude");
  const accounts = join(home, "accounts");
  for (const d of ["projects", "skills", "plugins"]) mkdirSync(join(claude, d), { recursive: true });
  writeFileSync(join(claude, "skills", "minha.md"), "x");
  writeFileSync(join(claude, "settings.json"), "{}");
  writeFileSync(join(claude, "CLAUDE.md"), "# regras");
  writeFileSync(join(claude, ".credentials.json"), '{"segredo":"da-principal"}');
  writeFileSync(join(home, ".claude.json"), JSON.stringify({
    ...(account ? { oauthAccount: account } : {}),
    userID: "id-da-principal", hasCompletedOnboarding: true, theme: "dark",
    mcpServers: { demo: { command: "true" } },
    projects: { "/repo": { hasTrustDialogAccepted: true, lastCost: 9, history: ["x"] } },
  }));
  const bin = join(home, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "claude"), FAKE_CLAUDE);
  chmodSync(join(bin, "claude"), 0o755);
  const env = { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}`, HERDR_ACCOUNTS_DIR: accounts };
  delete env.CLAUDE_CONFIG_DIR;
  const run = (args, over = {}) => spawnSync(script, args, { encoding: "utf8", input: "\n", env: { ...env, ...over } });
  const add = (who, rc = 0, over = {}) => run(["claude", "add"], { FAKE_ACCOUNT: JSON.stringify(who), FAKE_RC: String(rc), ...over });
  const list = () => {
    const r = run(["claude", "list"]);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const dirs = () => (existsSync(join(accounts, "claude")) ? readdirSync(join(accounts, "claude")) : []);
  return { home, claude, env, run, add, list, dirs, done: () => rmSync(home, { recursive: true, force: true }) };
}

test("list: só a conta principal, sem variável de ambiente nem pasta própria", () => {
  const m = machine();
  try {
    assert.deepEqual(m.list(), [{ id: "main", email: "ana@exemplo", name: "Ana", home: "", launch: [] }]);
  } finally { m.done(); }
});

test("list: principal sem login continua na lista, com e-mail vazio", () => {
  const m = machine({ account: null });
  try {
    assert.deepEqual(m.list(), [{ id: "main", email: "", name: "", home: "", launch: [] }]);
  } finally { m.done(); }
});

test("add: conta com pasta, login e estado próprios, e o resto ligado à principal", () => {
  const m = machine();
  try {
    const r = m.add(OTHER);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [, acct] = m.list();
    assert.equal(acct.email, "bia@exemplo");
    assert.equal(acct.name, "Bia");
    assert.deepEqual(acct.launch, ["env", `CLAUDE_CONFIG_DIR=${acct.home}`]);
    assert.ok(!acct.home.includes("bia"), "e-mail não vai para o nome da pasta");
    assert.equal(statSync(acct.home).mode & 0o777, 0o700);
    for (const name of ["projects", "skills", "plugins", "settings.json", "CLAUDE.md"]) {
      assert.ok(lstatSync(join(acct.home, name)).isSymbolicLink(), `${name} não é link`);
      assert.equal(realpathSync(join(acct.home, name)), join(m.claude, name));
    }
    assert.ok(!lstatSync(join(acct.home, ".credentials.json")).isSymbolicLink(), "login compartilhado com a principal");
    assert.ok(!readFileSync(join(acct.home, ".credentials.json"), "utf8").includes("da-principal"), "credencial copiada");
    assert.equal(statSync(join(acct.home, ".claude.json")).mode & 0o777, 0o600);
    const state = JSON.parse(readFileSync(join(acct.home, ".claude.json"), "utf8"));
    assert.deepEqual(state.mcpServers, { demo: { command: "true" } });
    assert.deepEqual(state.projects, { "/repo": { hasTrustDialogAccepted: true } }, "só a confiança vem junto");
    assert.equal(state.hasCompletedOnboarding, true);
    assert.equal(state.userID, undefined, "identidade da principal copiada");
  } finally { m.done(); }
});

test("add cancelado: rc diferente de 0, sem resto, principal intacta", () => {
  const m = machine();
  try {
    assert.notEqual(m.add(OTHER, 1).status, 0);
    assert.deepEqual(m.dirs(), []);
    assert.equal(m.list().length, 1);
    assert.equal(readFileSync(join(m.claude, "skills", "minha.md"), "utf8"), "x", "seguiu o link e apagou a principal");
  } finally { m.done(); }
});

test("add da mesma conta não duplica (nem a principal, nem uma adicional)", () => {
  const m = machine();
  try {
    assert.equal(m.add(MAIN).status, 0);
    assert.equal(m.list().length, 1);
    m.add(OTHER);
    assert.equal(m.add(OTHER).status, 0);
    assert.equal(m.list().length, 2);
    assert.equal(m.dirs().length, 1);
    assert.equal(readFileSync(join(m.claude, "skills", "minha.md"), "utf8"), "x");
  } finally { m.done(); }
});

test("refazer o login de uma conta adicional troca a credencial dela, na mesma pasta", () => {
  const m = machine();
  try {
    m.add(OTHER);
    const before = m.list()[1];
    const file = join(before.home, ".credentials.json");
    writeFileSync(file, JSON.stringify({ login: "vencido", mcpOAuth: { demo: "login do servidor" } }));
    const r = m.add(OTHER, 0, { FAKE_LOGIN: "novo" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(m.list()[1], before, "o id mudou: a escolha e as sessões abertas perderiam a conta");
    assert.equal(m.dirs().length, 1);
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { login: "novo", mcpOAuth: { demo: "login do servidor" } },
      "o login dos servidores MCP da conta se perdeu");
    assert.equal(m.add(MAIN, 0, { FAKE_LOGIN: "novo" }).status, 0);
    assert.equal(readFileSync(join(m.claude, ".credentials.json"), "utf8"), '{"segredo":"da-principal"}', "mexeu no login da principal");
  } finally { m.done(); }
});

test("fechar a aba no meio do login não deixa resto", async () => {
  for (const signal of ["SIGHUP", "SIGTERM"]) {
    const m = machine();
    const ready = join(m.home, "esperando");
    const child = spawn(script, ["claude", "add"], {
      stdio: "ignore", env: { ...m.env, FAKE_ACCOUNT: JSON.stringify(OTHER), FAKE_RC: "0", FAKE_HANG: ready },
    });
    const exited = once(child, "exit");
    try {
      for (let i = 0; i < 200 && !existsSync(ready); i++) await new Promise((r) => setTimeout(r, 25));
      assert.ok(existsSync(ready), "o login falso não começou");
      assert.equal(m.dirs().length, 1);
      child.kill(signal);
      const [code] = await exited;
      assert.equal(code, 1, signal);
      assert.deepEqual(m.dirs(), [], signal);
    } finally { child.kill("SIGKILL"); m.done(); }
  }
});

test("mesmo e-mail em duas organizações: o nome diz qual é qual", () => {
  const m = machine();
  try {
    m.add({ ...MAIN, organizationUuid: "o-9", organizationName: "Trabalho" });
    assert.deepEqual(m.list().map((a) => [a.email, a.name]), [["ana@exemplo", "Ana · Casa"], ["ana@exemplo", "Ana · Trabalho"]]);
  } finally { m.done(); }
});

test("renovar junta os logins de MCP por servidor; o do Claude é só o novo", () => {
  const m = machine();
  try {
    m.add(OTHER);
    const file = join(m.list()[1].home, ".credentials.json");
    writeFileSync(file, JSON.stringify({ claudeAiOauth: { t: "velho", sobra: 1 }, mcpOAuth: { a: "velho", b: "fica" } }));
    m.add(OTHER, 0, { FAKE_CREDENTIALS: JSON.stringify({ claudeAiOauth: { t: "novo" }, mcpOAuth: { a: "novo" } }) });
    const { claudeAiOauth, mcpOAuth } = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(claudeAiOauth, { t: "novo" });
    assert.deepEqual(mcpOAuth, { a: "novo", b: "fica" });
  } finally { m.done(); }
});

test("dois logins da mesma conta que terminam juntos deixam uma conta", async () => {
  for (let round = 0; round < 6; round++) {
    const m = machine();
    const together = join(m.home, "juntos");
    mkdirSync(together);
    try {
      const env = { ...m.env, FAKE_ACCOUNT: JSON.stringify(OTHER), FAKE_RC: "0", FAKE_TOGETHER: together };
      const exits = [1, 2].map(() => once(spawn(script, ["claude", "add"], { stdio: "ignore", env }), "exit"));
      assert.deepEqual((await Promise.all(exits)).map(([code]) => code), [0, 0]);
      assert.equal(m.list().length, 2, `rodada ${round}`);
      assert.equal(m.dirs().length, 1, `rodada ${round}`);
    } finally { m.done(); }
  }
});

test("login em andamento não aparece na lista", () => {
  const m = machine();
  const seen = join(m.home, "lista");
  try {
    m.add(OTHER, 0, { FAKE_LIST: seen, FAKE_SCRIPT: script });
    assert.equal(JSON.parse(readFileSync(seen, "utf8")).length, 1);
    assert.equal(m.list().length, 2);
  } finally { m.done(); }
});

test("principal ilegível: a lista diz, e adicionar para antes do login", () => {
  const m = machine();
  try {
    writeFileSync(join(m.home, ".claude.json"), "{ nao json");
    assert.deepEqual(m.list(), [{ id: "main", email: "", name: ".claude.json ilegível", home: "", launch: [] }]);
    const r = m.add(MAIN);
    assert.equal(r.status, 1);
    assert.ok(r.stdout.includes(".claude.json"), r.stdout);
    assert.deepEqual(m.dirs(), [], "duplicou a principal");
  } finally { m.done(); }
});

test("dois logins da mesma conta ao mesmo tempo não duplicam", () => {
  const m = machine();
  try {
    assert.equal(m.add(OTHER, 0, { FAKE_DURING: script }).status, 0);
    assert.equal(m.list().length, 2);
    assert.equal(m.dirs().length, 1);
  } finally { m.done(); }
});

test("estado ilegível não tira a conta da lista: a escolha não passa para outra sozinha", () => {
  const m = machine();
  try {
    m.add(OTHER);
    const { id, home, launch } = m.list()[1];
    writeFileSync(join(home, ".claude.json"), "{ nao json");
    assert.deepEqual(m.list()[1], { id, email: "", name: ".claude.json ilegível", home, launch });
  } finally { m.done(); }
});

test("uso errado: rc 2", () => {
  const m = machine();
  try {
    assert.equal(m.run([]).status, 2);
    assert.equal(m.run(["remove"]).status, 2);
  } finally { m.done(); }
});
