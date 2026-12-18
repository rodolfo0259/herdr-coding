// Ctrl/Cmd-clique num caminho .md de um terminal (mod.json: link_handlers) abre o arquivo no ink,
// no painel dos docs: o plano ou a spec que um agente acabou de imprimir, sem ir à aba Docs.
// "pass" devolve o clique ao opener padrão (arquivo remoto, que não existe, ou sem ink/pane).
import { exec, setShared, home } from "herdr";
import { openDocPane } from "./doc.js";
import { docCandidates } from "./lib.js";

// O primeiro candidato que existe, ou null. Um exec só: um processo por candidato seria lento.
const FIRST_FILE = 'for f in "$@"; do [ -f "$f" ] && { printf %s "$f"; exit 0; }; done; exit 1';
const firstFile = (candidates) => (candidates.length
  ? exec("sh", ["-c", FIRST_FILE, "sh", ...candidates]).then((r) => (r.code === 0 ? r.stdout : null), () => null)
  : Promise.resolve(null));

export async function handleLink({ link, source }) {
  // Remoto: os candidatos seriam testados na máquina errada. O Herdr entrega path nulo para ele.
  if (source.machine) return "pass";
  // O ink aborta com "cannot read" se o arquivo não existe, e o Herdr também entrega caminhos que
  // ele só reconheceu pelo formato (ou que só existem na vault: ver docCandidates).
  const file = await firstFile(docCandidates(link, source.cwd, home()));
  if (!file) return "pass";
  setShared("docs.ink", { file, at: Date.now() });
  return (await openDocPane(file, { pane: source.pane, tab: source.tab })) ? "handled" : "pass";
}
