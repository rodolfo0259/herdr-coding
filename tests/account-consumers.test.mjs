// Quem lê a conta escolhida: o menu "+" (abre o agent nela) e a barra de limites (mostra a cota dela).
import { test } from "node:test";
import assert from "node:assert/strict";
import { load } from "./fake-herdr.mjs";

const go = { id: "t", home: "/contas/t", launch: ["/h/.local/bin/herdr-account", "opencode-go", "run", "t"] };
const codex = { id: "c", home: "/contas/c", launch: ["env", "CODEX_HOME=/contas/c"] };
const AGENTS = [["codex", ["codex", "--no-daemon"]], ["opencode", ["opencode"]], ["pi", ["pi"]], ["claude", ["claude"]]]
  .map(([key, run]) => ({ key, name: key, icon: "", installed: true, run }));

async function menu(space) {
  const m = await load("new-menu-dev");
  m.state.shared = { "accounts.selected": { codex, opencode: go, pi: go } };
  m.state.agents = AGENTS;
  m.state.spaces = [{ id: "s", active: true, ...space }];
  const view = new m.Mod();
  view.init({}, m.cx);
  await m.settled();
  view.render();
  return m;
}

test('menu "+": cada agent abre na conta escolhida, pelo clique e pelo número', async () => {
  const m = await menu({});
  try {
    for (const { key } of AGENTS) m.state.elements[key].on_click[0]();
    m.state.elements["new-menu"].on_key_down[0]({ key: "3", modifiers: {} });
    assert.deepEqual(m.state.ran.map(([action, args]) => [action, args.space, args.argv]), [
      ["tab.new", "s", [...codex.launch, "codex", "--no-daemon"]],
      ["tab.new", "s", [...go.launch, "opencode"]],
      ["tab.new", "s", [...go.launch, "pi"]],
      ["tab.new", "s", ["claude"]],
      ["tab.new", "s", [...go.launch, "pi"]],
    ]);
  } finally { m.done(); }
});

test('menu "+": space de outra máquina abre na conta de lá', async () => {
  const m = await menu({ machine: "m2" });
  try {
    m.state.elements.opencode.on_click[0]();
    assert.deepEqual(m.state.ran[0][1].argv, ["opencode"]);
  } finally { m.done(); }
});

/** A barra com um banco do OpenCode que tem (ou não) uma chave ativa; `asked` é [url, Authorization]. */
async function bar(selected, { saved = "" } = {}) {
  const m = await load("status-usage");
  m.state.exec = async (cmd) => (cmd === "python3" && saved ? { code: 0, stdout: `${saved}\n`, stderr: "" } : { code: 1, stdout: "", stderr: "" });
  m.state.files = {
    "/h/.local/share/herdr-devflow/accounts/opencode-go/main/key": "FAKE-main", "/contas/t/key": "FAKE-t\n",
    "/h/.codex/auth.json": '{"tokens":{"access_token":"cx-main"}}', "/contas/c/auth.json": '{"tokens":{"access_token":"cx-c"}}',
  };
  m.state.shared = { "accounts.selected": selected };
  const asked = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, { headers }) => { asked.push([new URL(url).host, headers.Authorization]); return { ok: true, json: async () => ({}) }; };
  const view = new m.Mod();
  view.init({}, m.cx);
  await m.settled();
  return { ...m, view, asked, done: () => { globalThis.fetch = real; m.done(); } };
}
const GO = "opencode.ai";
const CODEX = "chatgpt.com";

test("cota: sem escolha, a conta principal de cada um", async () => {
  const m = await bar({});
  try {
    assert.deepEqual(m.asked.sort(), [[CODEX, "Bearer cx-main"], [GO, "Bearer FAKE-main"]]);
  } finally { m.done(); }
});

test("cota: trocar a conta busca só a cota dela", async () => {
  const m = await bar({});
  try {
    m.asked.length = 0;
    m.state.shared = { "accounts.selected": { codex, opencode: go, pi: go } };
    m.view.render(m.cx);
    m.view.render(m.cx); // redesenhar não pergunta de novo
    await m.settled();
    assert.deepEqual(m.asked.sort(), [[CODEX, "Bearer cx-c"], [GO, "Bearer FAKE-t"]]);
  } finally { m.done(); }
});

test("cota: a chave salva no OpenCode vence a escolha, como no próprio OpenCode", async () => {
  const m = await bar({ opencode: go, pi: go }, { saved: "FAKE-salva" });
  try {
    assert.ok(m.asked.some(([host, auth]) => host === GO && auth === "Bearer FAKE-salva"), JSON.stringify(m.asked));
  } finally { m.done(); }
});
