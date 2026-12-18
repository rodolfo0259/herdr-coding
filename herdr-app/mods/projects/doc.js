// O doc no ink, num pane. Compartilhado por main.js (aba Docs, planos do Claude) e link.js
// (Ctrl-clique num .md de um terminal): um lugar só decide onde o pane entra (docPlacement).
import { panes, terminals, focused, run, exec } from "herdr";
import { docPlacement } from "./lib.js";

// O argv do pane.split NÃO passa pela shell interativa (a PATH dela não tem o ~/.cargo/bin do
// ink; a do tab.new tem, medido no app), então o binário vai resolvido aqui: ~/.cargo/bin/ink,
// senão o ink da PATH.
let inkBin; // só o achado fica em cache: um ink instalado depois vale sem reiniciar o Herdr
export const resolveInk = () =>
  inkBin ? Promise.resolve(inkBin)
    : exec("sh", ["-c", "[ -x \"$HOME/.cargo/bin/ink\" ] && echo \"$HOME/.cargo/bin/ink\" || command -v ink"])
        .then((r) => (inkBin = r.code === 0 && r.stdout.trim() ? r.stdout.trim().split("\n")[0] : null))
        .catch(() => null);

/**
 * Abre `file` no ink num pane, no lugar do doc anterior (ver docPlacement). `--watch` re-renderiza
 * quando o arquivo muda: o agente reescreve a spec ou o plano enquanto você lê. `focus` é o pane
 * de onde veio o pedido (o do clique, num Ctrl-clique); o padrão é o pane em foco.
 * false: sem pane ou sem ink, e quem chamou decide o fallback.
 */
export async function openDocPane(file, focus = focused()) {
  const ink = focus?.pane ? await resolveInk() : null;
  if (!ink) return false;
  const at = docPlacement({ panes: panes(), terminals: terminals(), focus, ink });
  run("pane.split", { ...at.split, argv: [ink, "--watch", file] });
  for (const pane of at.close) run("pane.close", { pane });
  for (const terminal of at.kill) run("terminal.kill", { terminal });
  return true;
}
