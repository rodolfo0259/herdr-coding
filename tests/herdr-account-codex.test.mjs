// `herdr-account codex`: uma pasta CODEX_HOME por conta. O que estes testes seguram: o login de uma conta
// não toca no da principal, as conversas são as mesmas nas duas, e refazer o login não duplica.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const script = resolve(dirname(fileURLToPath(import.meta.url)), "../bin/herdr-account");
const jwt = (claims) => ["x", Buffer.from(JSON.stringify(claims)).toString("base64url"), "x"].join(".");
const auth = ({ email, name, sub, account, plan = "plus" }, refresh = "1") => ({
  auth_mode: "chatgpt", OPENAI_API_KEY: null,
  tokens: {
    id_token: jwt({ email, name, sub, "https://api.openai.com/auth": { chatgpt_plan_type: plan } }),
    access_token: "a", refresh_token: refresh, account_id: account,
  },
});
const ANA = { email: "ana@exemplo", name: "Ana", sub: "u-1", account: "c-1" };
const BIA = { email: "bia@exemplo", name: "Bia", sub: "u-2", account: "c-2" };

const FAKE_CODEX = `#!/usr/bin/env node
const fs = require("fs");
const dir = process.env.CODEX_HOME;
fs.writeFileSync(process.env.HOME + "/visto", JSON.stringify({ argv: process.argv.slice(2), sqlite: process.env.CODEX_SQLITE_HOME }));
if (process.env.FAKE_RC !== "0") process.exit(Number(process.env.FAKE_RC));
fs.writeFileSync(dir + "/auth.json", process.env.FAKE_AUTH, { mode: 0o600 });
`;

function machine(main = auth(ANA)) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "herdr-codex-")));
  const codex = join(home, ".codex");
  const accounts = join(home, "contas");
  mkdirSync(join(codex, "skills"), { recursive: true });
  writeFileSync(join(codex, "config.toml"), 'model = "m"\n');
  writeFileSync(join(codex, "AGENTS.md"), "# regras");
  if (main) writeFileSync(join(codex, "auth.json"), typeof main === "string" ? main : JSON.stringify(main));
  mkdirSync(join(home, "bin"));
  writeFileSync(join(home, "bin", "codex"), FAKE_CODEX);
  chmodSync(join(home, "bin", "codex"), 0o755);
  const env = { ...process.env, HOME: home, PATH: `${join(home, "bin")}:${process.env.PATH}`, HERDR_ACCOUNTS_DIR: accounts };
  const run = (args, over = {}) => spawnSync(script, ["codex", ...args], { encoding: "utf8", input: "\n", env: { ...env, ...over } });
  const add = (login, rc = 0) => run(["add"], { FAKE_AUTH: JSON.stringify(login), FAKE_RC: String(rc) });
  const list = () => {
    const r = run(["list"]);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const dirs = () => (existsSync(join(accounts, "codex")) ? readdirSync(join(accounts, "codex")) : []);
  return { home, codex, add, list, dirs, done: () => rmSync(home, { recursive: true, force: true }) };
}

test("list: a principal com o e-mail do login, sem variável de ambiente", () => {
  const m = machine();
  try {
    assert.deepEqual(m.list(), [{ id: "main", email: "ana@exemplo", name: "Ana", home: "", launch: [] }]);
  } finally { m.done(); }
});

test("list: sem login, com chave de API e com arquivo ilegível", () => {
  for (const [main, email, name] of [
    [null, "", ""],
    [{ auth_mode: "apikey", OPENAI_API_KEY: "FAKE" }, "", "Chave de API"],
    ["{ nao json", "", "auth.json ilegível"],
    [{ tokens: { id_token: "nao-e-jwt" } }, "", ""],
  ]) {
    const m = machine(main);
    try {
      assert.deepEqual(m.list().map((a) => [a.email, a.name]), [[email, name]]);
    } finally { m.done(); }
  }
});

test("add: login próprio, configuração e conversas da principal", () => {
  const m = machine();
  try {
    const before = readFileSync(join(m.codex, "auth.json"), "utf8");
    const r = m.add(auth(BIA));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [, acct] = m.list();
    assert.deepEqual([acct.email, acct.name], ["bia@exemplo", "Bia"]);
    assert.deepEqual(acct.launch, ["env", `CODEX_HOME=${acct.home}`, `CODEX_SQLITE_HOME=${m.codex}`]);
    assert.deepEqual(JSON.parse(readFileSync(join(m.home, "visto"), "utf8")), { argv: ["login"], sqlite: m.codex });
    // `sessions` e `history.jsonl` ainda não existiam na principal: nascem lá, para a conta não ter as dela.
    for (const name of ["config.toml", "AGENTS.md", "skills", "sessions", "archived_sessions", "history.jsonl"]) {
      assert.equal(realpathSync(join(acct.home, name)), join(m.codex, name), name);
    }
    assert.ok(!lstatSync(join(acct.home, "auth.json")).isSymbolicLink());
    assert.equal(readFileSync(join(m.codex, "auth.json"), "utf8"), before, "mexeu no login da principal");
    assert.ok(!r.stdout.includes("access_token"));
  } finally { m.done(); }
});

test("add cancelado não deixa resto", () => {
  const m = machine();
  try {
    assert.equal(m.add(auth(BIA), 1).status, 1);
    assert.deepEqual(m.dirs(), []);
    assert.ok(existsSync(join(m.codex, "config.toml")), "apagou o que o link apontava");
  } finally { m.done(); }
});

test("add da mesma conta renova a adicional e não toca na principal", () => {
  const m = machine();
  try {
    m.add(auth(BIA, "velho"));
    const [, before] = m.list();
    assert.equal(m.add(auth(BIA, "novo")).status, 0);
    assert.deepEqual(m.list()[1], before);
    assert.equal(m.dirs().length, 1);
    assert.equal(JSON.parse(readFileSync(join(before.home, "auth.json"), "utf8")).tokens.refresh_token, "novo");
    const main = readFileSync(join(m.codex, "auth.json"), "utf8");
    assert.equal(m.add(auth(ANA, "novo")).status, 0);
    assert.equal(readFileSync(join(m.codex, "auth.json"), "utf8"), main);
    assert.equal(m.list().length, 2);
  } finally { m.done(); }
});

test("mesmo e-mail em dois workspaces: o plano diz qual é qual", () => {
  const m = machine();
  try {
    m.add(auth({ ...ANA, account: "c-9", plan: "team" }));
    assert.deepEqual(m.list().map((a) => a.name), ["Ana · plus", "Ana · team"]);
  } finally { m.done(); }
});
