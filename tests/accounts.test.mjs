// O mod `accounts` guarda a conta escolhida para as próximas sessões. O que não pode: uma lista
// estragada virar argv, a escolha apontar para uma conta que não existe mais, ou e-mail e nome
// irem junto da escolha, que os outros mods leem.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mod = resolve(dirname(fileURLToPath(import.meta.url)), "../herdr-app/mods/accounts");
const { AGENTS, parseAccounts, currentOf, selectionOf, labelOf } = await import(join(mod, "lib.js"));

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

test("labelOf: o e-mail; sem ele, o problema da conta; sem os dois, sem login", () => {
  assert.equal(labelOf(OTHER), OTHER.email);
  assert.equal(labelOf({ ...MAIN, email: "", name: ".claude.json ilegível" }), ".claude.json ilegível");
  assert.equal(labelOf({ ...MAIN, email: "", name: "" }), "Sem login");
});

test("selectionOf: só o que abre a sessão, sem e-mail nem nome", () => {
  assert.deepEqual(selectionOf(OTHER), { id: "b", home: OTHER.home, launch: OTHER.launch });
});

// main.js só roda dentro do app; aqui os módulos dele são de mentira, o bastante para o refresh.
const FAKE = {
  "gpui-kit": "export class View {}\nconst none = () => null;\nexport { none as div, none as image, none as svg };",
  "gpui-base": "const none = () => null;\nexport { none as v_flex, none as h_flex };",
  herdr: `export const state = { shared: {}, notices: [], list: [] };
export const exec = async () => ({ code: 0, stdout: JSON.stringify(state.list), stderr: "" });
export const shared = (key) => state.shared[key];
export const setShared = (key, value) => { state.shared = { ...state.shared, [key]: value }; };
export const notify = (notice) => { state.notices.push(notice); };
export const home = () => "/h";
export const props = () => ({});
export const checking = () => false;
const none = () => null;
export { none as spaces, none as run, none as theme, none as openOverlay, none as closeOverlay, none as layout };`,
};

test("a conta escolhida saiu da lista: volta para a principal e avisa", async () => {
  const root = mkdtempSync(join(tmpdir(), "herdr-accounts-"));
  try {
    writeFileSync(join(root, "package.json"), '{ "type": "module" }');
    cpSync(mod, join(root, "accounts"), { recursive: true });
    for (const [name, source] of Object.entries(FAKE)) {
      mkdirSync(join(root, "node_modules", name), { recursive: true });
      writeFileSync(join(root, "node_modules", name, "package.json"), '{ "type": "module", "main": "index.js" }');
      writeFileSync(join(root, "node_modules", name, "index.js"), source);
    }
    const { state } = await import(join(root, "node_modules/herdr/index.js"));
    const { default: Accounts } = await import(join(root, "accounts/main.js"));
    let done;
    const cx = { spawn: (fn) => { done = fn(cx); }, timer: { every() {} }, notify() {} };
    const refresh = async (list) => { state.list = list; new Accounts().init({}, cx); await done; };

    state.shared = { "accounts.selected": { claude: selectionOf(OTHER) } };
    await refresh([MAIN, OTHER]);
    assert.equal(state.shared["accounts.selected"].claude.id, "b", "a escolha fica enquanto a conta existe");
    assert.deepEqual(state.notices, []);

    await refresh([MAIN]);
    assert.deepEqual(state.shared["accounts.selected"].claude, selectionOf(MAIN));
    assert.equal(state.notices.length, 1, "trocou de conta em silêncio");
    assert.ok(state.notices[0].body.includes(OTHER.email) && state.notices[0].body.includes(MAIN.email), state.notices[0].body);

    await refresh([MAIN]);
    assert.equal(state.notices.length, 1, "avisa uma vez só");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
