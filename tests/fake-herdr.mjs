// O main.js de um mod só roda dentro do app. Aqui os módulos do app são de mentira, o bastante para
// carregá-lo no node e ver o que ele pede: `state.ran` (run), `state.shared`, `state.notices`...
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mods = resolve(dirname(fileURLToPath(import.meta.url)), "../herdr-app/mods");

// Um elemento guarda o que recebeu por id: `el("terminal").on_click[0]()` é o clique.
const FAKE = {
  "gpui-kit": `import { element } from "herdr";
export class View {}
export { element as div, element as image, element as svg };`,
  "gpui-base": 'import { element } from "herdr";\nexport { element as v_flex, element as h_flex };',
  herdr: `export const state = { shared: {}, notices: [], ran: [], overlays: [], files: {}, asked: [], elements: {}, spaces: [], agents: [], exec: async () => ({ code: 1, stdout: "", stderr: "" }) };
export const element = () => {
  const calls = {};
  const el = new Proxy({}, { get: (_t, name) => {
    if (name === "calls") return calls;
    if (typeof name === "symbol" || name === "then") return undefined;
    return (...args) => {
      calls[name] = args;
      if (name === "id") state.elements[args[0]] = calls;
      if (name === "when" && args[0]) args[1](el);
      return el;
    };
  } });
  return el;
};
export const exec = (...args) => state.exec(...args);
export const readTextFile = async (path) => state.files[path] ?? null;
export const shared = (key) => state.shared[key];
export const setShared = (key, value) => { state.shared = { ...state.shared, [key]: value }; };
export const notify = (notice) => { state.notices.push(notice); };
export const run = (...args) => { state.ran.push(args); };
export const openOverlay = (spec) => { state.overlays.push(spec); };
export const knownAgents = async () => state.agents;
export const spaces = () => state.spaces;
export const home = () => "/h";
export const theme = () => ({});
export const props = () => state.props ?? {};
export const checking = () => false;
const list = () => [];
const none = () => null;
export { list as agents, list as keys, list as panes };
export { none as closeOverlay, none as layout, none as window };`,
};

export async function load(mod) {
  const root = mkdtempSync(join(tmpdir(), "herdr-mod-"));
  writeFileSync(join(root, "package.json"), '{ "type": "module" }');
  cpSync(join(mods, mod), join(root, mod), { recursive: true });
  for (const [name, source] of Object.entries(FAKE)) {
    mkdirSync(join(root, "node_modules", name), { recursive: true });
    writeFileSync(join(root, "node_modules", name, "package.json"), '{ "type": "module", "main": "index.js" }');
    writeFileSync(join(root, "node_modules", name, "index.js"), source);
  }
  const { state } = await import(join(root, "node_modules/herdr/index.js"));
  const { default: Mod } = await import(join(root, mod, "main.js"));
  const pending = [];
  const cx = {
    spawn: (fn) => { pending.push(fn(cx)); }, timer: { every() {} }, notify() {}, focus_handle: () => ({ focus() {} }),
  };
  const settled = async () => { while (pending.length) await pending.shift(); };
  return { state, Mod, cx, settled, done: () => rmSync(root, { recursive: true, force: true }) };
}
