// Leitura longa (planos, specs, docs) no ink dentro do Herdr. O ink é um TUI: não escolhe fonte,
// quem desenha é o terminal do Herdr (settings.json). Então a leitura confortável vive em dois
// arquivos versionados aqui — o config do ink e o look do Herdr — e o install.sh tem de levar
// os dois à máquina; sem isso a configuração só existe na cabeça de quem a editou.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const herdr = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const inkConfig = readFileSync(join(herdr, "ink/config.toml"), "utf8");
const settings = JSON.parse(readFileSync(join(herdr, "herdr-app/settings.json"), "utf8"));
const install = readFileSync(join(herdr, "install.sh"), "utf8");
const coreCfg = readFileSync(join(herdr, "herdr-core/config.toml"), "utf8");

// Chaves de topo ativas (sem comentário): o ink ignora o resto, então o teste lê só o que vale.
const active = Object.fromEntries(
  inkConfig.split("\n").filter((l) => /^[a-z_]+\s*=/.test(l)).map((l) => {
    const [k, ...v] = l.split("=");
    return [k.trim(), v.join("=").trim().replace(/^"|"$/g, "")];
  }),
);

test("ink: linha de ~90 colunas e parágrafos com respiro", () => {
  assert.equal(active.width, "90", "width: o ink cobre 120 colunas por padrão, longo demais para ler");
  assert.equal(active.spacing, "relaxed");
});

test("ink: o config do repo é aceito pelo ink (doctor sem warnings)", (t) => {
  if (spawnSync("ink", ["--version"]).error) return t.skip("ink fora do PATH");
  const xdg = mkdtempSync(join(tmpdir(), "ink-cfg-"));
  try {
    mkdirSync(join(xdg, "ink"));
    writeFileSync(join(xdg, "ink/config.toml"), inkConfig);
    const r = spawnSync("ink", ["doctor"], { env: { ...process.env, XDG_CONFIG_HOME: xdg }, encoding: "utf8" });
    assert.match(r.stdout, /exists\s*=\s*yes/, r.stdout);
    assert.match(r.stdout, /warnings\s*=\s*none/, r.stdout);
  } finally {
    rmSync(xdg, { recursive: true, force: true });
  }
});

test("herdr: fonte de leitura que já vem com o app, no tamanho e na altura de linha confortáveis", () => {
  // JetBrains Mono embarca no Herdr: nenhuma fonte para instalar numa máquina nova.
  assert.equal(settings.font, "JetBrains Mono");
  assert.ok(settings.font_size >= 15, "font_size abaixo do Terminals (15)");
  assert.ok(settings.terminal_line_height > 1 && settings.terminal_line_height <= 2, "faixa do Herdr: 0.8..2");
});

test("install.sh leva o config do ink para a máquina e o export traz de volta", () => {
  assert.match(install, /^ink_cfg=.*\/ink\/config\.toml/m, "ink_cfg não aponta para ~/.config/ink/config.toml");
  assert.match(install, /put "\$repo\/ink\/config\.toml" "\$ink_cfg"/, "install não aplica ink/config.toml");
  assert.match(install, /cp "\$ink_cfg" "\$repo\/ink\/"/, "export não traz o config do ink");
});

test("hc: notes desligadas — o hc não digita nota de child no terminal de quem abre um agent", () => {
  // Nota pendente de um child morto era colada no primeiro agent que abrisse naquele
  // terminal (o terminal é o slot, não a sessão): turno disparado sem a pessoa pedir.
  const active = Object.fromEntries(coreCfg.split("\n").filter((l) => /^[a-z_]+\s*=/.test(l))
    .map((l) => l.split("=").map((x) => x.trim())));
  assert.equal(active.notes, "false", "notes = false ausente do config do herdr-core");
});

test("install.sh leva o config do herdr-core e o resume à máquina; o export traz de volta", () => {
  assert.match(install, /hcore=.*\/herdr-core/, "hcore não aponta para ~/.config/herdr-core");
  assert.match(install, /put "\$repo\/herdr-core\/config\.toml" "\$hcore\/config\.toml"/, "install não aplica herdr-core/config.toml");
  assert.ok(install.includes('cp "$hcore/config.toml" "$repo/herdr-core/'), "export não traz o config do herdr-core");
  assert.match(install, /install -D -m 755 "\$repo\/bin\/herdr-resume-agents"/, "install não aplica o herdr-resume-agents");
  assert.match(install, /install -D -m 644 "\$repo\/systemd\/\$u" "\$sysd\/\$u"/, "install não aplica as units do resume");
  assert.ok(install.includes('install -D -m 755 "$repo/claude/herdr-resume-label.sh" "$claude/hooks/herdr-resume-label.sh"'), "install não aplica o hook de label do claude");
});
