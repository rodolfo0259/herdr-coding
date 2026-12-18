// `install.sh check`: o repo é a fonte, a máquina recebe cópias (mods nunca são
// linkados), e o que falhou em silêncio foi isto: o install não rodou depois de commits que
// ligaram o ink ao Docs, e 6 mods + keys.json ficaram velhos na máquina sem nada avisar. O check
// diz o que o install mudaria, sem escrever nada, e ignora o que é da máquina.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const herdr = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Uma máquina em dia: o que o install copia, no lugar onde o install copia.
function machine() {
  const root = mkdtempSync(join(tmpdir(), "herdr-check-"));
  const app = join(root, "app");
  const core = join(root, "core");
  const hcore = join(root, "hcore");
  const bin = join(root, "bin");
  const sysd = join(root, "systemd-user");
  const sub = join(root, "herdr-chat-subagent");
  const xdg = join(root, "xdg");
  mkdirSync(join(xdg, "ink"), { recursive: true });
  for (const d of [core, hcore, bin, sysd]) mkdirSync(d, { recursive: true });
  cpSync(join(herdr, "herdr-app"), app, { recursive: true });
  cpSync(join(herdr, "herdr/config.toml"), join(core, "config.toml"));
  cpSync(join(herdr, "herdr-core/config.toml"), join(hcore, "config.toml"));
  cpSync(join(herdr, "ink/config.toml"), join(xdg, "ink/config.toml"));
  cpSync(join(herdr, "bin/herdr-resume-agents"), join(bin, "herdr-resume-agents"));
  cpSync(join(herdr, "bin/herdr-chat-env"), join(bin, "herdr-chat-env"));
  for (const u of ["herdr-resume.path", "herdr-resume.service"]) cpSync(join(herdr, "systemd", u), join(sysd, u));
  // HERDR_ENV_FILE aponta para um .env que não existe: a máquina de teste usa os padrões neutros,
  // que são o que o repo versiona. O .env real desta máquina não entra no teste.
  const env = {
    ...process.env, HERDR_APP_HOME: app, HERDR_HOME: core, HERDR_CORE_HOME: hcore,
    HERDR_BIN: bin, HERDR_SYSTEMD_HOME: sysd, XDG_CONFIG_HOME: xdg, HERDR_ENV_FILE: join(root, "sem-env"),
    HERDR_CHAT_SUBAGENT: sub,
  };
  // O subagent do herdr-chat: um stub executável — a existência dele é o que liga a checagem
  // dos templates de chat (máquina sem herdr-chat instalado não tem templates para cobrar).
  writeFileSync(sub, "#!/bin/sh\n");
  chmodSync(sub, 0o755);
  const spawn = (args, over = {}) => spawnSync("bash", [join(herdr, "install.sh"), ...args], { encoding: "utf8", env: { ...env, ...over } });
  mkdirSync(join(hcore, "templates"), { recursive: true });
  for (const p of ["pi", "claude", "codex"]) {
    const r = spawn(["render-template", p]);
    assert.equal(r.status, 0, r.stderr);
    writeFileSync(join(hcore, "templates", `${p}-chat.md`), r.stdout);
  }
  const check = (envFile) => spawn(["check"], envFile ? { HERDR_ENV_FILE: envFile } : {});
  return { root, app, core, hcore, bin, sysd, xdg, sub, check, spawn, done: () => rmSync(root, { recursive: true, force: true }) };
}

test("check: máquina igual ao repo → rc 0", () => {
  const m = machine();
  try {
    const r = m.check();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /in sync/);
  } finally { m.done(); }
});

test("check: mod, layout, keys, settings, config do herdr e do ink velhos → rc 1 e cada um nomeado", () => {
  const m = machine();
  try {
    writeFileSync(join(m.app, "mods/projects/main.js"), "// velho\n");
    writeFileSync(join(m.app, "layouts/dev.json"), "{}\n");
    writeFileSync(join(m.app, "keys.json"), "{}\n");
    writeFileSync(join(m.app, "settings.json"), "{}\n");
    writeFileSync(join(m.core, "config.toml"), "# velho\n");
    writeFileSync(join(m.hcore, "config.toml"), "# velho\n");
    writeFileSync(join(m.bin, "herdr-resume-agents"), "#!/usr/bin/env bash\n");
    writeFileSync(join(m.bin, "herdr-chat-env"), "#!/usr/bin/env bash\n");
    writeFileSync(join(m.hcore, "templates/pi-chat.md"), "---\ncommand: '/no/env/pi'\n---\n");
    writeFileSync(join(m.sysd, "herdr-resume.path"), "[Unit]\n");
    writeFileSync(join(m.xdg, "ink/config.toml"), "width = 120\n");
    const r = m.check();
    assert.equal(r.status, 1, r.stdout + r.stderr);
    for (const what of ["mod projects", "layout dev", "keys.json", "settings.json", "herdr/config.toml",
      "herdr-core/config.toml", "ink/config.toml", "bin/herdr-resume-agents", "bin/herdr-chat-env",
      "template pi-chat", "systemd/herdr-resume.path"]) {
      assert.match(r.stdout, new RegExp(`differs: ${what.replace(".", "\\.")}\\b`), `não nomeou ${what}:\n${r.stdout}`);
    }
  } finally { m.done(); }
});

test("check: máquina sem herdr-chat instalado não cobra templates de chat", () => {
  const m = machine();
  try {
    const r = m.spawn(["check"], { HERDR_CHAT_SUBAGENT: join(m.root, "sem-herdr-chat") });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  } finally { m.done(); }
});

test("check: o template renderizado aponta o subagent para dentro do herdr-chat-env", () => {
  const m = machine();
  try {
    const t = readFileSync(join(m.hcore, "templates/pi-chat.md"), "utf8");
    assert.match(t, new RegExp(`command: '${m.bin.replace(/[/]/g, "\\/")}\\/herdr-chat-env'`));
  } finally { m.done(); }
});

test("check: mod que falta na máquina também é drift", () => {
  const m = machine();
  try {
    rmSync(join(m.app, "mods/terminals-list"), { recursive: true });
    const r = m.check();
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /differs: mod terminals-list/);
  } finally { m.done(); }
});

test("check: .env desta máquina diferente do config.js instalado → rc 1 nomeando o config", () => {
  const m = machine();
  try {
    const envFile = join(m.root, "herdr.env");
    writeFileSync(envFile, "HERDR_TICKET_PREFIX=PROJ\n");
    const r = m.check(envFile);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /differs: config projects \(\.env\)/);
    assert.match(r.stdout, /differs: config terminals-list \(\.env\)/);
  } finally { m.done(); }
});

test("check: .env inválido para antes de olhar a máquina, com a linha que errou", () => {
  const m = machine();
  try {
    const envFile = join(m.root, "herdr.env");
    writeFileSync(envFile, "HERDR_TICKET_PREFIX=proj-minusculo\n");
    const r = m.check(envFile);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, /HERDR_TICKET_PREFIX/);
  } finally { m.done(); }
});

test("check: o que é da máquina não conta (runtime.json, .d.ts do app, mod nativo)", () => {
  const m = machine();
  try {
    writeFileSync(join(m.app, "mods/projects/runtime.json"), '{"node":"/x/node"}\n');
    writeFileSync(join(m.app, "mods/projects/gpui-kit.d.ts"), "// gerado pelo app\n");
    mkdirSync(join(m.app, "mods/nativo-do-herdr"), { recursive: true });
    writeFileSync(join(m.app, "mods/nativo-do-herdr/main.js"), "// nativo\n");
    const r = m.check();
    assert.equal(r.status, 0, r.stdout);
  } finally { m.done(); }
});
