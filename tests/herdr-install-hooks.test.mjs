// Os dois hooks do Claude só funcionam registrados em ~/.claude/settings.json. O de plano o
// install sempre registrou; o de resume era só copiado, e quem não tivesse o SessionStart à mão
// (qualquer máquina nova) perdia o `claude --resume` depois de um reboot sem nada avisar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const herdr = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Uma máquina vazia com o app "instalado": um herdr-app de mentira que aceita qualquer mod. */
function machine(settings) {
  const root = mkdtempSync(join(tmpdir(), "herdr-hooks-"));
  const at = (name) => join(root, name);
  for (const d of ["app", "claude", "path"]) mkdirSync(at(d));
  writeFileSync(at("path/herdr-app"), "#!/bin/sh\nexit 0\n");
  chmodSync(at("path/herdr-app"), 0o755);
  const file = at("claude/settings.json");
  if (settings) writeFileSync(file, JSON.stringify(settings));
  const env = {
    ...process.env, PATH: `${at("path")}:${process.env.PATH}`, HERDR_APP_HOME: at("app"), HERDR_HOME: at("core"),
    HERDR_CORE_HOME: at("hcore"), CLAUDE_HOME: at("claude"), HERDR_BIN: at("bin"), XDG_CONFIG_HOME: at("xdg"),
    HERDR_ENV_FILE: at("sem-env"), HERDR_CHAT_SUBAGENT: at("sem-herdr-chat"),
  };
  const install = () => {
    const r = spawnSync("bash", [join(herdr, "install.sh")], { encoding: "utf8", env });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  };
  /** Comandos registrados num evento que chamam o script. */
  const calls = (event, script) => (JSON.parse(readFileSync(file, "utf8")).hooks?.[event] ?? [])
    .flatMap((entry) => entry.hooks.map((h) => ({ matcher: entry.matcher, command: h.command })))
    .filter((h) => h.command.includes(script));
  return { file, install, calls, at, done: () => rmSync(root, { recursive: true, force: true }) };
}

test("install registra os hooks de plano e de resume, uma vez cada, mesmo rodando duas vezes", () => {
  const m = machine({});
  try {
    m.install();
    m.install();
    const plan = m.calls("PreToolUse", "herdr-plan-open.sh");
    const resume = m.calls("SessionStart", "herdr-resume-label.sh");
    assert.deepEqual(plan, [{ matcher: "ExitPlanMode", command: m.at("claude/scripts/herdr-plan-open.sh") }]);
    assert.deepEqual(resume, [{ matcher: undefined, command: m.at("claude/hooks/herdr-resume-label.sh") }]);
    for (const h of [...plan, ...resume]) assert.ok(existsSync(h.command), `${h.command} registrado e não copiado`);
  } finally { m.done(); }
});

test("hook já registrado com outra grafia do caminho não ganha segunda entrada", () => {
  const mine = 'bash "$HOME/.claude/hooks/herdr-resume-label.sh"';
  const m = machine({ hooks: { SessionStart: [{ matcher: "startup", hooks: [{ type: "command", command: mine }] }] } });
  try {
    m.install();
    assert.deepEqual(m.calls("SessionStart", "herdr-resume-label.sh"), [{ matcher: "startup", command: mine }]);
  } finally { m.done(); }
});

test("sem settings.json do Claude o install termina e não cria um", () => {
  const m = machine(null);
  try {
    m.install();
    assert.equal(existsSync(m.file), false);
  } finally { m.done(); }
});
