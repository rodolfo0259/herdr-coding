// keys.json e layouts só podem citar mods versionados em herdr-app/mods/ ou declarados em
// mods.lock.json → externalRefs (nativos do app, ou do hub do Herdr — o README explica instalar).
// Foi assim que bindings de gitview/herdr-nvim ficaram "mortas" para quem clonava: o config
// versionado apontava para mods que nunca entraram no repo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lock = JSON.parse(readFileSync(join(root, "mods.lock.json"), "utf8"));
const versioned = new Set(readdirSync(join(root, "herdr-app/mods"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name));
const external = new Set(Object.keys(lock.externalRefs ?? {}));
const known = new Set([...versioned, ...external]);

// mods de um pacote do hub instalam vários (gitview, gitview-diff, gitview-tab, ...): aceita o
// prefixo declarado, não nome por nome.
function isKnown(mod) {
  if (known.has(mod)) return true;
  return [...external].some((e) => mod === e || mod.startsWith(`${e}-`) || mod.startsWith("gitview"));
}

const modRefs = (node, out) => {
  if (Array.isArray(node)) return node.forEach((n) => modRefs(n, out));
  if (node && typeof node === "object") {
    if (typeof node.mod === "string") out.push(node.mod);
    Object.values(node).forEach((v) => modRefs(v, out));
  }
};

test("keys.json e layouts não citam mod desconhecido", () => {
  const hits = [];
  const keys = JSON.parse(readFileSync(join(root, "herdr-app/keys.json"), "utf8"));
  for (const cmd of Object.values(keys.global ?? {})) {
    const m = /^mod\.open:(.+)$/.exec(cmd);
    if (m && !isKnown(m[1])) hits.push(`keys.json: ${cmd}`);
  }
  for (const f of readdirSync(join(root, "herdr-app/layouts"))) {
    const mods = [];
    modRefs(JSON.parse(readFileSync(join(root, "herdr-app/layouts", f), "utf8")), mods);
    for (const mod of mods) if (!isKnown(mod)) hits.push(`layouts/${f}: ${mod}`);
  }
  assert.deepEqual(hits, [], `referências mortas:\n${hits.join("\n")}`);
});

