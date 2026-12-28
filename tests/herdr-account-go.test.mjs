// `herdr-account opencode-go`: um arquivo de chave por conta, para o OpenCode e o Pi. O que estes testes
// seguram: a chave não aparece em argumento, saída ou variável; a sessão abre na conta pedida ou não abre;
// e a lista avisa quando uma chave salva no próprio agent venceria a da conta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const script = resolve(dirname(fileURLToPath(import.meta.url)), "../bin/herdr-account");
const mode = (path) => (statSync(path).mode & 0o777).toString(8);

const FAKE_AGENT = `#!/usr/bin/env node
require("fs").writeFileSync(process.env.HOME + "/visto", JSON.stringify({
  argv: process.argv.slice(2), config: process.env.OPENCODE_CONFIG_CONTENT ?? null, env: JSON.stringify(process.env),
}));
`;

/** Máquina de mentira; `status` é o que o endpoint de uso responde para qualquer chave. */
async function machine({ status = 200 } = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "herdr-go-")));
  const accounts = join(home, "contas");
  mkdirSync(join(home, "bin"));
  for (const name of ["opencode", "pi"]) {
    writeFileSync(join(home, "bin", name), FAKE_AGENT);
    chmodSync(join(home, "bin", name), 0o755);
  }
  const asked = [];
  const server = createServer((req, res) => { asked.push(req.headers.authorization); res.writeHead(status).end("{}"); });
  await once(server.listen(0, "127.0.0.1"), "listening");
  const env = {
    ...process.env, HOME: home, PATH: `${join(home, "bin")}:${process.env.PATH}`, HERDR_ACCOUNTS_DIR: accounts,
    HERDR_GO_USAGE_URL: `http://127.0.0.1:${server.address().port}/`,
  };
  for (const name of ["XDG_DATA_HOME", "PI_CODING_AGENT_DIR", "OPENCODE_CONFIG_CONTENT"]) delete env[name];
  // Assíncrono: o servidor de mentira roda neste processo.
  const run = async (args, input = "") => {
    const child = spawn(script, ["opencode-go", ...args], { env });
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
    const [code] = await once(child, "close");
    return { status: code, stdout, stderr };
  };
  const add = (label, key) => run(["add"], `${label}\n${key}\n\n`);
  const list = async () => {
    const r = await run(["list"]);
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const root = join(accounts, "opencode-go");
  const dirs = () => (existsSync(root) ? readdirSync(root) : []);
  const key = (id) => readFileSync(join(root, id, "key"), "utf8");
  const seen = () => JSON.parse(readFileSync(join(home, "visto"), "utf8"));
  const done = () => { server.close(); rmSync(home, { recursive: true, force: true }); };
  return { home, root, env, asked, run, add, list, dirs, key, seen, done };
}

test("list: sem conta nenhuma, a principal sem login", async () => {
  const m = await machine();
  try {
    assert.deepEqual(await m.list(), [{ id: "main", email: "", name: "", home: "", launch: [] }]);
  } finally { m.done(); }
});

test("add: a primeira é a principal; a chave é conferida, fica em 0600 e não aparece na saída", async () => {
  const m = await machine();
  try {
    const first = await m.add("pessoal", "FAKE-p");
    const second = await m.add("trabalho", "FAKE-t");
    for (const r of [first, second]) {
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.ok(!(r.stdout + r.stderr).includes("FAKE-"), "imprimiu a chave");
    }
    assert.deepEqual(m.asked, ["Bearer FAKE-p", "Bearer FAKE-t"]);
    const [main, other] = await m.list();
    assert.deepEqual(main, { id: "main", email: "pessoal", name: "", home: "", launch: [] });
    assert.equal(other.email, "trabalho");
    assert.equal(other.home, join(m.root, other.id));
    assert.deepEqual(other.launch, [script, "opencode-go", "run", other.id]);
    assert.equal(m.key("main"), "FAKE-p");
    assert.equal(m.key(other.id), "FAKE-t");
    for (const id of ["main", other.id]) {
      assert.equal(mode(join(m.root, id)), "700");
      assert.equal(mode(join(m.root, id, "key")), "600");
    }
  } finally { m.done(); }
});

test("add: o mesmo apelido troca a chave; a mesma chave não entra duas vezes", async () => {
  const m = await machine();
  try {
    await m.add("pessoal", "FAKE-p");
    await m.add("trabalho", "FAKE-velha");
    const before = await m.list();
    assert.equal((await m.add("Trabalho", "FAKE-nova")).status, 0);
    assert.deepEqual(await m.list(), before);
    assert.equal(m.key(before[1].id), "FAKE-nova");
    assert.equal(mode(join(before[1].home, "key")), "600");
    const again = await m.add("outra", "FAKE-p");
    assert.equal(again.status, 1);
    assert.ok(again.stdout.includes("pessoal"), again.stdout);
    // Apelido de uma conta com a chave de outra: trocar perderia a chave da primeira e juntaria as duas.
    const crossed = await m.add("pessoal", "FAKE-nova");
    assert.equal(crossed.status, 1);
    assert.ok(crossed.stdout.includes("trabalho"), crossed.stdout);
    assert.equal(m.key("main"), "FAKE-p");
    assert.equal(m.dirs().length, 2);
  } finally { m.done(); }
});

test("add recusa: chave que o Go não aceita, apelido vazio, chave vazia ou com espaço", async () => {
  const bad = await machine({ status: 401 });
  const ok = await machine();
  try {
    assert.equal((await bad.add("pessoal", "FAKE-p")).status, 1);
    assert.deepEqual(bad.dirs(), []);
    for (const [label, key] of [["", "FAKE-p"], ["pessoal", ""], ["pessoal", "FAKE p"]]) {
      assert.equal((await ok.add(label, key)).status, 1, JSON.stringify([label, key]));
    }
    assert.deepEqual(ok.dirs(), []);
    assert.deepEqual(ok.asked, [], "mandou uma chave inválida para fora");
  } finally { bad.done(); ok.done(); }
});

test("add: endpoint fora do ar não impede, mas a mensagem diz que não conferiu", async () => {
  const m = await machine({ status: 503 });
  try {
    const r = await m.add("pessoal", "FAKE-p");
    assert.equal(r.status, 0, r.stdout);
    assert.ok(r.stdout.includes("Não deu para conferir"), r.stdout);
  } finally { m.done(); }
});

test("run: OpenCode com servidor próprio e o caminho da chave; Pi com a extensão da conta", async () => {
  const m = await machine();
  try {
    await m.add("pessoal", "FAKE-p");
    await m.add("trabalho", "FAKE-t");
    const { id, home } = (await m.list())[1];
    assert.equal((await m.run(["run", id, "opencode", "--continue"])).status, 0);
    let seen = m.seen();
    assert.deepEqual(seen.argv, ["--standalone", "--continue"]);
    assert.deepEqual(JSON.parse(seen.config), { providers: { "opencode-go": { settings: { apiKey: `{file:${home}/key}` } } } });
    assert.ok(!seen.env.includes("FAKE-"), "a chave foi para o ambiente");

    assert.equal((await m.run(["run", id, "pi", "--session", "s"])).status, 0);
    seen = m.seen();
    assert.deepEqual(seen.argv, ["-e", join(home, "pi.js"), "--session", "s"]);
    assert.equal(seen.config, null);
    assert.ok(!seen.env.includes("FAKE-"));

    // A extensão, como o Pi a carrega: declara um comando que lê o arquivo da conta.
    const { default: extension } = await import(join(home, "pi.js"));
    const calls = [];
    extension({ registerProvider: (...args) => calls.push(args) });
    assert.equal(calls[0][0], "opencode-go");
    assert.ok(calls[0][1].apiKey.startsWith("!"));
    assert.equal(spawnSync("sh", ["-c", calls[0][1].apiKey.slice(1)], { encoding: "utf8" }).stdout, "FAKE-t");
  } finally { m.done(); }
});

test("run: conta apagada ou id que não é conta não abre em outra", async () => {
  const m = await machine();
  try {
    await m.add("pessoal", "FAKE-p");
    await m.add("trabalho", "FAKE-t");
    const { id, home } = (await m.list())[1];
    rmSync(home, { recursive: true });
    for (const bad of [id, "..", "../opencode-go/main", ""]) {
      const r = await m.run(["run", bad, "opencode"], "\n");
      assert.equal(r.status, 1, bad);
      assert.ok(!existsSync(join(m.home, "visto")), `abriu com ${JSON.stringify(bad)}`);
    }
  } finally { m.done(); }
});

test("list: sem conta no Herdr, diz de onde vem a chave em vez de 'Sem login'", async () => {
  const m = await machine();
  try {
    mkdirSync(join(m.home, ".pi/agent"), { recursive: true });
    writeFileSync(join(m.home, ".pi/agent/auth.json"), '{"opencode-go":{}}');
    assert.deepEqual((await m.list()).map((a) => [a.email, a.name]), [["", "Vale a chave salva no Pi"]]);
  } finally { m.done(); }
});

test("list: avisa quando a chave salva no OpenCode ou no Pi venceria a da conta", async () => {
  const m = await machine();
  const sql = (code) => {
    const db = join(m.home, ".local/share/opencode/opencode.db");
    mkdirSync(dirname(db), { recursive: true });
    const r = spawnSync("python3", ["-I", "-c", `import sqlite3,sys; q=sqlite3.connect(sys.argv[1]); q.executescript(sys.argv[2])`, db, code], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  };
  try {
    await m.add("pessoal", "FAKE-p");
    sql("create table credential(integration_id text); insert into credential values('anthropic');");
    assert.equal((await m.list())[0].name, "", "login de outro provider não conta");
    // O Console entrega o Go da conta dele: com ele conectado, nem uma chave inválida é recusada.
    sql("insert into credential values('opencode');");
    assert.equal((await m.list())[0].name, "Vale o login do Console");
    sql("delete from credential; insert into credential values('opencode-go');");
    assert.equal((await m.list())[0].name, "Vale a chave salva no OpenCode");
    mkdirSync(join(m.home, ".pi/agent"), { recursive: true });
    writeFileSync(join(m.home, ".pi/agent/auth.json"), '{"opencode-go":{"type":"api_key","key":"FAKE-solta"}}');
    const r = await m.run(["list"]);
    assert.equal(JSON.parse(r.stdout)[0].name, "Vale a chave salva no OpenCode e a chave salva no Pi");
    assert.ok(!r.stdout.includes("FAKE-solta"));
  } finally { m.done(); }
});
