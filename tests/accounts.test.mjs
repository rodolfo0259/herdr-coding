// O mod `accounts` guarda a conta escolhida para as próximas sessões. O que não pode: uma lista
// estragada virar argv, a escolha apontar para uma conta que não existe mais, ou e-mail e nome
// irem junto da escolha, que os outros mods leem.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mod = resolve(dirname(fileURLToPath(import.meta.url)), "../herdr-app/mods/accounts");
const { AGENTS, parseAccounts, currentOf, selectionOf } = await import(join(mod, "lib.js"));

const MAIN = { id: "main", email: "ana@exemplo", name: "Ana", home: "", launch: [] };
const OTHER = { id: "b", email: "bia@exemplo", name: "Bia", home: "/contas/b", launch: ["env", "CLAUDE_CONFIG_DIR=/contas/b"] };

test("AGENTS: hoje só o Claude, e cada agent diz como listar e adicionar", () => {
  assert.deepEqual(AGENTS.map((a) => a.id), ["claude"]);
  for (const a of AGENTS) {
    assert.ok(a.name && a.icon, a.id);
    for (const cmd of [a.list, a.add]) assert.ok(Array.isArray(cmd) && cmd.length && cmd.every((x) => typeof x === "string"), a.id);
  }
});

test("parseAccounts: lê a lista e recusa o que não é uma", () => {
  assert.deepEqual(parseAccounts(JSON.stringify([MAIN, OTHER])), [MAIN, OTHER]);
  for (const bad of ["", "não é json", "{}", "null", "[]"]) assert.equal(parseAccounts(bad), null, bad);
  const odd = [MAIN, null, { ...OTHER, launch: "env X=1" }, { ...OTHER, launch: [1] }, { ...OTHER, id: "" }];
  assert.deepEqual(parseAccounts(JSON.stringify(odd)), [MAIN], "item estragado sai, os bons ficam");
});

test("currentOf: a escolhida; se ela sumiu ou não há escolha, a principal", () => {
  const all = [MAIN, OTHER];
  assert.equal(currentOf(all, selectionOf(OTHER)).id, "b");
  assert.equal(currentOf(all, undefined).id, "main");
  assert.equal(currentOf([MAIN], selectionOf(OTHER)).id, "main");
  assert.equal(currentOf([], undefined), null);
  assert.equal(currentOf(undefined, undefined), null);
});

test("selectionOf: só o que abre a sessão, sem e-mail nem nome", () => {
  assert.deepEqual(selectionOf(OTHER), { id: "b", home: OTHER.home, launch: OTHER.launch });
});
