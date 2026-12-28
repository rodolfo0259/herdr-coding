// O mod `accounts` guarda a conta escolhida para as próximas sessões. O que não pode: uma lista
// estragada virar argv, a escolha apontar para uma conta que não existe mais, ou e-mail e nome
// irem junto da escolha, que os outros mods leem.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AGENTS, parseAccounts, currentOf, selectionOf, labelOf } from "../herdr-app/mods/accounts/lib.js";
import { load } from "./fake-herdr.mjs";

const MAIN = { id: "main", email: "ana@exemplo", name: "Ana", home: "", launch: [] };
const OTHER = { id: "b", email: "bia@exemplo", name: "Bia", home: "/contas/b", launch: ["env", "CLAUDE_CONFIG_DIR=/contas/b"] };

test("AGENTS: uma aba por conta, e cada uma diz que comandos abre, como listar e como adicionar", () => {
  assert.deepEqual(AGENTS.map((a) => [a.id, a.runs]), [["claude", ["claude"]], ["codex", ["codex"]], ["opencode", ["opencode", "pi"]]]);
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

/** O mod carregado, com `lists` no lugar do que o script de cada agent imprime. */
async function app(selected) {
  const m = await load("accounts");
  m.lists = { claude: [MAIN], codex: [MAIN], "opencode-go": [MAIN] };
  m.state.exec = async (_cmd, [agent]) => (m.lists[agent]
    ? { code: 0, stdout: JSON.stringify(m.lists[agent]), stderr: "" } : { code: 1, stdout: "", stderr: "quebrou" });
  m.state.shared = { "accounts.selected": selected };
  m.view = new m.Mod();
  m.refresh = async () => { m.view.init({}, m.cx); await m.settled(); };
  m.selected = () => m.state.shared["accounts.selected"];
  return m;
}

test("a conta escolhida saiu da lista: volta para a principal e avisa", async () => {
  const m = await app({ claude: selectionOf(OTHER) });
  try {
    m.lists.claude = [MAIN, OTHER];
    await m.refresh();
    assert.equal(m.selected().claude.id, "b", "a escolha fica enquanto a conta existe");
    assert.deepEqual(m.state.notices, []);

    m.lists.claude = [MAIN];
    await m.refresh();
    assert.deepEqual(m.selected().claude, selectionOf(MAIN));
    assert.equal(m.state.notices.length, 1, "trocou de conta em silêncio");
    const { body } = m.state.notices[0];
    assert.ok(body.includes(OTHER.email) && body.includes(MAIN.email), body);

    await m.refresh();
    assert.equal(m.state.notices.length, 1, "avisa uma vez só");
  } finally { m.done(); }
});

test("escolher no OpenCode Go vale para o OpenCode e o Pi, e não mexe nos outros", async () => {
  const m = await app({ claude: selectionOf(OTHER) });
  try {
    m.lists.claude = m.lists["opencode-go"] = [MAIN, OTHER];
    await m.refresh();
    m.state.props = { overlay: "o" };
    m.view.render();
    m.state.elements["tab-opencode"].on_click[0](null, m.cx);
    m.view.render();
    m.state.elements["account-b"].on_click[0]();
    assert.deepEqual(m.selected(), { claude: selectionOf(OTHER), opencode: selectionOf(OTHER), pi: selectionOf(OTHER) });

    m.lists["opencode-go"] = [MAIN]; // apagada: as duas escolhas voltam juntas, com um aviso
    m.state.props = {};
    await m.refresh();
    assert.deepEqual([m.selected().opencode.id, m.selected().pi.id, m.selected().claude.id], ["main", "main", "b"]);
    assert.equal(m.state.notices.length, 1);
  } finally { m.done(); }
});

test("o seletor abre com altura para a aba que tem mais contas", async () => {
  const m = await app({});
  try {
    const height = async () => { m.view.open(m.cx); await m.settled(); return m.state.overlays.at(-1).height; };
    const one = await height();
    m.lists["opencode-go"] = [MAIN, OTHER];
    assert.equal(await height() - one, 46);
  } finally { m.done(); }
});

test("a lista de um agent falhou: as dos outros continuam", async () => {
  const m = await app({});
  try {
    m.lists.claude = null;
    await m.refresh();
    assert.deepEqual(Object.keys(m.state.shared["accounts.known"]), ["codex", "opencode"]);
    assert.ok(m.view.error.includes("quebrou"));
  } finally { m.done(); }
});
