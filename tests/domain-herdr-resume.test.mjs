// Domínio do restore de agents depois de um reboot: quem reabre a sessão é o herdr-core, com o
// comando que o próprio programa reportou por OSC 7577 (`hc --skill`, seção do keep). O pi reporta
// sozinho; o claude não, e voltava como shell. `claude/herdr-resume-label.sh` reporta por ele.
// O bug que isto segura: o restore antigo (label + unit do systemd) esperava o core por 65s a partir
// do login, e o core só sobe quando a pessoa abre o herdr-app.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const hook = join(repo, "claude/herdr-resume-label.sh");
const TOKEN = "dummy-token-replace-me";
const SESSION = "00000000-0000-4000-8000-000000000001";
const START = "\u001b]7577;";
const END = "\u001b\\";

// O shell de fora faz o papel do claude: dono do pty (`script` cria um) e do pid reportado. O hook
// roda como no claude: JSON no stdin, stdout capturado (`$(...)`), sem terminal nas próprias fds.
function runHook({ token = TOKEN, input = JSON.stringify({ session_id: SESSION }), pty = true, account = "" } = {}) {
  const claude = `export CLAUDE_PID=$$; out=$(printf %s "$HOOK_INPUT" | sh "$HOOK"); echo "pid=$$ rc=$? stdout=[$out]"`;
  const env = { ...process.env, HOOK: hook, HOOK_INPUT: input, OSC7577_TOKEN: token, FAKE_CLAUDE: claude };
  if (!token) delete env.OSC7577_TOKEN;
  delete env.CLAUDE_CONFIG_DIR; // a de quem roda o teste não conta
  if (account) env.CLAUDE_CONFIG_DIR = account;
  const r = pty
    ? spawnSync("script", ["-qec", 'exec bash -c "$FAKE_CLAUDE"', "/dev/null"], { encoding: "utf8", env })
    : spawnSync("bash", ["-c", claude], { encoding: "utf8", env });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

function parseReport(out) {
  const from = out.indexOf(START);
  assert.notEqual(from, -1, `nenhum OSC 7577 no terminal: ${JSON.stringify(out)}`);
  const report = out.slice(from + START.length, out.indexOf(END, from));
  const [body, mac] = report.split(":mac=");
  return { body, mac, keys: Object.fromEntries(body.split(":").map((p) => [p.slice(0, p.indexOf("=")), p.slice(p.indexOf("=") + 1)])) };
}

test("claude em terminal do herdr reporta o comando que reabre a própria sessão", () => {
  const out = runHook();
  const { keys } = parseReport(out);
  const argv = keys.argv.split(",").map((e) => Buffer.from(e, "base64").toString("utf8"));
  assert.deepEqual(argv, ["claude", "--resume", SESSION]);
  assert.ok(out.includes(`pid=${keys.pid} rc=0 stdout=[]`), `pid não é o do claude, ou o hook falou no stdout: ${out}`);
  assert.ok(Math.abs(Date.now() / 1000 - Number(keys.time)) < 60, "time fora da janela de 60s: o core ignora");
});

test("sessão de outra conta reabre na conta em que nasceu", () => {
  const { keys } = parseReport(runHook({ account: "/contas/b c" }));
  const argv = keys.argv.split(",").map((e) => Buffer.from(e, "base64").toString("utf8"));
  assert.deepEqual(argv, ["env", "CLAUDE_CONFIG_DIR=/contas/b c", "claude", "--resume", SESSION]);
});

test("o mac autentica o corpo com o token, e o token não vai para o terminal", () => {
  const out = runHook();
  const { body, mac } = parseReport(out);
  assert.equal(mac, createHash("sha256").update(`${body}:${TOKEN}`).digest("hex"));
  assert.ok(!out.includes(TOKEN));
});

test("sem token, sem session_id ou sem terminal (claude -p com pipe): não reporta nada", () => {
  for (const [why, opts] of [["sem token", { token: "" }], ["sem session_id", { input: "{}" }], ["sem pty", { pty: false }]]) {
    const out = runHook(opts);
    assert.ok(!out.includes("7577"), `${why}: ${JSON.stringify(out)}`);
    assert.ok(out.includes("rc=0 stdout=[]"), `${why}: ${JSON.stringify(out)}`);
  }
});
