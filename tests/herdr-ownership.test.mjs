// mods.lock.json declara a origem de cada mod. É o que separa dívida nossa de código de
// terceiro, e sem marcação qualquer auditoria (ou lint, ou a regra de
// 800 linhas) cobra de nós o que vem do upstream.
// O README contava isso em prosa; aqui a lista é conferida contra o disco.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const herdr = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lock = JSON.parse(readFileSync(join(herdr, "mods.lock.json"), "utf8"));
const modsDir = join(herdr, "herdr-app/mods");
const onDisk = readdirSync(modsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const declared = Object.keys(lock.mods).sort();

test("todo mod no disco tem origem declarada, e toda origem declara um mod no disco", () => {
  assert.deepEqual(declared, onDisk, "mods.lock.json não bate com herdr-app/mods/");
});

test("origem é um dos três valores conhecidos", () => {
  for (const [name, entry] of Object.entries(lock.mods)) {
    assert.ok(["ours", "upstream", "clone"].includes(entry.origin), `${name}: ${entry.origin}`);
    if (entry.origin !== "ours") assert.ok(entry.source, `${name} de terceiro sem source`);
  }
});

test("clone de mod nativo bate com o cloned_from do mod.json", () => {
  for (const [name, entry] of Object.entries(lock.mods)) {
    if (entry.origin !== "clone") continue;
    const mod = JSON.parse(readFileSync(join(modsDir, name, "mod.json"), "utf8"));
    assert.ok(mod.cloned_from, `${name}: lock diz clone, mod.json não tem cloned_from`);
    assert.equal(entry.source, `native ${mod.cloned_from.name}@${mod.cloned_from.version}`, name);
  }
});

test("mod de terceiro não é cobrado como nosso (o inverso também)", () => {
  const ours = Object.entries(lock.mods).filter(([, e]) => e.origin === "ours").map(([n]) => n);
  const third = declared.filter((n) => !ours.includes(n));
  assert.ok(ours.length >= 4 && third.length >= 3, `distribuição estranha: ours=${ours.length} terceiro=${third.length}`);
  // github-diff vem do upstream: nunca "ours"
  for (const name of ["github-diff"]) {
    assert.notEqual(lock.mods[name].origin, "ours", `${name} não é código nosso`);
  }
});

test("todo mod é alcançável: tecla, layout, outro mod, ou aberto à mão declarado no lock", () => {
  const keys = readFileSync(join(herdr, "herdr-app/keys.json"), "utf8");
  const layouts = readdirSync(join(herdr, "herdr-app/layouts"))
    .filter((f) => f.endsWith(".json"))
    .map((f) => readFileSync(join(herdr, "herdr-app/layouts", f), "utf8"))
    .join("\n");
  const opened = (name) => declared.some((other) => other !== name
    && readFileSync(join(modsDir, other, "main.js"), "utf8").includes(`openOverlay({ mod: "${name}"`));
  for (const name of declared) {
    const referenced = opened(name) || keys.includes(name) || layouts.includes(`"${name}"`) || layouts.includes(`${name}`);
    const manual = lock.mods[name].openedBy;
    assert.ok(referenced || manual, `${name}: nem em layout/tecla, nem marked openedBy — órfão`);
    if (!referenced) assert.ok(["cli", "palette"].includes(manual), `${name}: openedBy desconhecido ${manual}`);
  }
});
