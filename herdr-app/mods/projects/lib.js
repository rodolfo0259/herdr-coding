// Pure helpers for the projects sidebar. No herdr imports: `node --test` runs them as they are.
import { ENV } from "./config.js"; // valores da máquina (tools/herdr/.env), gravados pelo install

// Os blocos entre `shared:begin` e `shared:end` existem copiados em outros mods: o runtime do
// Herdr recusa import fora da pasta do mod ("resolves outside the application directory"),
// então a única forma de duas mods compartilharem código é ter o mesmo texto nos dois lados.
// A igualdade é byte a byte e é checada por tests/herdr-libs.test.mjs — mudar um lado sem o
// outro faz o teste falhar.

/* shared:begin git-space */
/** Branches a main checkout is usually on: not worth repeating next to its name. */
export const DEFAULT_BRANCHES = new Set(["main", "master", "homolog", "develop"]);

/** How urgent an agent status is: the sidebar shows the most urgent one in a checkout. */
export const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };

/** Last segment of a path, trailing slashes dropped. */
export const baseName = (path) => String(path ?? "").replace(/\/+$/, "").split("/").pop();

/** Is `cwd` inside `dir` (or `dir` itself)? Empty on either side is never inside. */
export const inside = (cwd, dir) => Boolean(cwd && dir) && (cwd === dir || cwd.startsWith(`${dir.replace(/\/+$/, "")}/`));

/** The checkout `cwd` is in: the deepest one, since a worktree may sit inside its repo. */
export function ownerOf(cwd, paths) {
  let best = null;
  for (const p of paths ?? []) if (inside(cwd, p) && (!best || p.length > best.length)) best = p;
  return best;
}

/** A project's local space: the one named after its repo, else one rooted at it. */
export function spaceOf(spaces, repo) {
  const local = spaces.filter((s) => !s.machine);
  return local.find((s) => s.named && s.name === baseName(repo)) ?? local.find((s) => s.folder === repo) ?? null;
}
/* shared:end */

/* shared:begin account-launch */
/** `argv` na conta escolhida no rodapé (mod accounts, shared("accounts.selected")): o prefixo `launch`
 *  dela vai na frente. Sem escolha, na conta principal ou em outra máquina, o argv não muda. */
export function withAccount(argv, selected, machine) {
  const launch = machine ? null : selected?.[argv?.[0]]?.launch;
  return Array.isArray(launch) ? [...launch, ...argv] : argv;
}
/* shared:end */

/**
 * `git worktree list --porcelain` → [{ path, head, branch, detached, bare, prunable, locked, main }].
 * The first entry is the main checkout.
 */
export function parseWorktrees(porcelain) {
  const out = [];
  let cur = null;
  for (const line of String(porcelain ?? "").split("\n")) {
    if (line.startsWith("worktree ")) {
      if (cur) out.push(cur);
      cur = { path: line.slice(9), head: null, branch: null, detached: false, bare: false, prunable: false, locked: false };
    } else if (!cur) {
      continue;
    } else if (line.startsWith("HEAD ")) {
      cur = { ...cur, head: line.slice(5) };
    } else if (line.startsWith("branch ")) {
      cur = { ...cur, branch: line.slice(7).replace(/^refs\/heads\//, "") };
    } else if (line === "detached") {
      cur = { ...cur, detached: true };
    } else if (line === "bare") {
      cur = { ...cur, bare: true };
    } else if (line.startsWith("prunable")) {
      cur = { ...cur, prunable: true };
    } else if (line.startsWith("locked")) {
      cur = { ...cur, locked: true };
    }
  }
  if (cur) out.push(cur);
  return out.map((w, i) => ({ ...w, main: i === 0 }));
}

/** Worktrees a sub-agent made for itself (Claude Code's isolation): noise in the list. */
export const isAgentWorktree = (path) => /\/\.claude\/worktrees\/agent-[^/]+\/?$/.test(path);

/** The checkouts worth listing: no bare repo, nothing git would prune, no sub-agent sandboxes. */
export const visibleWorktrees = (list) => list.filter((w) => !w.bare && !w.prunable && !isAgentWorktree(w.path));

/** Changed files in `git status --porcelain` output. */
export const countChanges = (status) => String(status ?? "").split("\n").filter((l) => l.trim()).length;

/* ---- worktree policy: vault `wiki/concepts/rule-worktree-policy.md` + `herdr-spaces-tabs-naming.md`
   (uma task, uma worktree irmã do repo, `<repo>-<KEY>`, tab pelo número do ticket) */

/** Lowercase kebab-case de um texto (`feat/Um Nome` → `feat-um-nome`). */
export const kebab = (text) => String(text ?? "").normalize("NFC").toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");

/** A chave do ticket na branch (`fix/PROJ-3509-cleanup` → `PROJ-3509`), ou null. Com HERDR_TICKET_PREFIX, só essa chave. */
export const ticketOf = (branch, prefix = ENV.ticketPrefix) => {
  const key = prefix ? new RegExp(`\\b(${prefix}-\\d+)\\b`) : /\b([A-Z][A-Z0-9]+-\d+)\b/;
  return String(branch ?? "").match(key)?.[1] ?? null;
};

/** Pasta da worktree, ao lado do repo: `<repo>-<KEY>`, sem ticket: a branch inteira em kebab. */
export const worktreeName = (repo, branch) => `${repo}-${ticketOf(branch) ?? kebab(branch)}`;

/** Nome da tab: o número do ticket (`PROJ-3019` → `3019`), senão o slug da branch, 3 palavras. */
export function tabName(branch) {
  const ticket = ticketOf(branch);
  if (ticket) return ticket.split("-")[1];
  return kebab(String(branch ?? "").split("/").pop()).split("-").slice(0, 3).join("-") || "worktree";
}

/**
 * De onde a branch nasce: `master` quando o default do repo é master; senão a branch de
 * homologação (`staging`, já checada no remoto pelo chamador) ; senão o default do repo.
 */
export const baseRef = ({ defaultBranch, staging }) =>
  defaultBranch === "master" ? "origin/master"
    : staging ? `origin/${staging}`
    : defaultBranch ? `origin/${defaultBranch}` : "HEAD";

/** Motivo para não criar a worktree, ou "". `prefixes`: os que o CI do repo recusa (HERDR_REJECTED_BRANCH_PREFIXES). */
export const branchProblem = (branch, prefixes = ENV.rejectedBranchPrefixes) => {
  const name = String(branch ?? "").trim();
  if (!name) return "Type a branch name.";
  const refused = prefixes.find((p) => name.toLowerCase().startsWith(p.toLowerCase()));
  return refused ? `CI rejects ${refused} — use another prefix` : "";
};

/**
 * O `git worktree add` da regra: pasta ao lado do repo, nome `<repo>-<KEY>`, sem upstream
 * (`--no-track` faz o `branch --unset-upstream` da vault na mesma chamada, para um push sem
 * argumento não cair na base). Branch que já existe é checkado, não recriado.
 */
export function worktreeAdd({ main, root, base, branch, exists }) {
  const path = `${root}/${worktreeName(baseName(main), String(branch ?? "").trim())}`;
  const args = exists
    ? ["worktree", "add", path, String(branch).trim()]
    : ["worktree", "add", "--no-track", "-b", String(branch).trim(), path, base || "HEAD"];
  return { path, args };
}

/** `git worktree remove` sem --force: git recusa worktree com mudança não commitada ou travada. A branch fica. */
export const worktreeRemove = (path) => ["worktree", "remove", String(path)];

/** Pasta acima de `dir`, sem cortar a raiz. */
export const parentOf = (dir) => String(dir ?? "").replace(/\/+$/, "").replace(/\/[^/]*$/, "") || "/";

/**
 * A pasta onde a worktree nasce: o diretório acima do repo que não está dentro de outro
 * working tree. `app/api` → `~/projects`, não `app/` (a vault não quer
 * worktree aninhada num repo: ela pesa no editor e no disco).
 */
export async function firstOutsideRepo(dir, isRepo) {
  let up = parentOf(dir);
  while (up.length > 1 && await isRepo(up)) up = parentOf(up);
  return up;
}

/** `git rev-list --left-right --count HEAD...@{upstream}` → { ahead, behind }. */
export function parseAheadBehind(out) {
  const [ahead, behind] = String(out ?? "").trim().split(/\s+/).map(Number);
  return { ahead: Number.isFinite(ahead) ? ahead : 0, behind: Number.isFinite(behind) ? behind : 0 };
}

/** The main checkout a `git rev-parse --git-common-dir` answer names, or null (a bare or odd repo). */
export function mainCheckout(commonDir) {
  const dir = String(commonDir ?? "").trim().replace(/\/+$/, "");
  return dir.endsWith("/.git") ? dir.slice(0, -5) : null;
}

/** The most urgent status among several (null when none). */
export const topStatus = (statuses) => statuses.reduce((m, s) => ((RANK[s] ?? 0) > (RANK[m] ?? 0) ? s : m), null);

/** `find -printf '%T@\t%p\n'` → [{ file, mtime }] newest first, mtime in ms. */
export function parsePlanList(out) {
  return String(out ?? "").split("\n")
    .map((line) => {
      const tab = line.indexOf("\t");
      if (tab < 0) return null;
      const mtime = Math.round(Number(line.slice(0, tab)) * 1000);
      const file = line.slice(tab + 1);
      return Number.isFinite(mtime) && file.endsWith(".md") ? { file, mtime } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.mtime - a.mtime);
}

/** A hook event file's content, validated: { terminal, file, at, cwd } or null. */
export function parsePlanEvent(text) {
  let e;
  try { e = JSON.parse(text); } catch { return null; }
  if (!e || typeof e !== "object") return null;
  if (typeof e.terminal !== "string" || !/^[\w./-]+$/.test(e.terminal)) return null;
  if (typeof e.file !== "string" || !e.file.startsWith("/") || !e.file.endsWith(".md")) return null;
  if (typeof e.at !== "number" || !Number.isFinite(e.at)) return null;
  return { terminal: e.terminal, file: e.file, at: e.at, cwd: typeof e.cwd === "string" ? e.cwd : "" };
}

/** The plan's first H1, else null. */
export function planTitle(text) {
  const m = String(text ?? "").match(/^#[ \t]+(.+?)[ \t#]*$/m);
  return m ? m[1].trim() : null;
}

/** "agora", "5 min", "3 h", "2 d": how long since `then` (ms), at `now`. */
export function ago(then, now = Date.now()) {
  const m = Math.floor(Math.max(0, now - then) / 60000);
  if (m < 1) return "agora";
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h` : `${Math.floor(h / 24)} d`;
}

/** Runs `fn` over `items`, at most `n` at once; resolves when all have settled. */
export async function pool(items, n, fn) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      try { await fn(item); } catch { /* one failure doesn't stop the rest */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}

/** A stable avatar color for a repo, from its path. */
export function colorOf(path, palette) {
  let h = 0;
  for (let i = 0; i < path.length; i++) h = Math.imul(h ^ path.charCodeAt(i), 0x01000193);
  return palette[(h >>> 0) % palette.length];
}

/** A shell (not an agent or a running program) in `space` whose cwd belongs to checkout `folder`. */
export function shellPane(panes, space, folder, checkouts) {
  const tabs = new Set((space?.tabs ?? []).map((t) => t.id));
  const paths = checkouts.includes(folder) ? checkouts : [...checkouts, folder];
  return panes.find((p) => tabs.has(p.tab) && p.terminal && p.program?.shell && ownerOf(p.cwd, paths) === folder) ?? null;
}

/* ---- Docs: a nota do vault se lê no ink (leitor de markdown em Rust, no terminal), não no
   TextView do painel: com 60KB+ o Herdr interrompe o paint (medido: 4/4 com banner em 117KB). */

/** Pasta de um arquivo (com \ em Windows). */
export const dirOf = (file) => String(file ?? "").replace(/\\/g, "/").replace(/\/[^/]*$/, "") || "/";

const DOC_TYPE = /^(spec|plan|task|triagem|boletim|refinamento|wiki)-/;

/** Nome do tab do ink: `<tipo>-<número>` da nota; sem número, as duas primeiras palavras. */
export function inkName(file) {
  const base = baseName(file).replace(/\.md$/i, "").toLowerCase();
  const key = base.match(/[a-z0-9]+-\d+/);
  if (key) return key[0];
  return base.replace(DOC_TYPE, "").split("-").filter(Boolean).slice(0, 2).join("-") || "ink";
}

/** O tab que roda o ink para esta nota: nome curto, pasta ao lado do arquivo, argv pronto. */
export const inkArgs = (file) => ({ name: inkName(file), folder: dirOf(file), argv: ["ink", file] });

/**
 * Onde procurar o .md de um Ctrl-clique. O Herdr entrega `path` resolvido, ou null quando não acha
 * o arquivo contra a cwd do terminal: aí só resta o `raw`, o que o agente imprimiu. Um agente
 * trabalhando num repo imprime caminhos relativos à VAULT (`wiki/tasks/spec-3367-….md`, medido no
 * clique real), então o relativo vale na cwd e depois na vault. Sufixos `:linha` e `#L5` saem.
 */
export function docCandidates(link, cwd, home, vault = ENV.vaultDir) {
  if (link?.kind !== "file") return [];
  if (link.path) return [link.path];
  // Primeiro a pontuação da frase (`….md.`, `….md).`, `….md**`), depois :linha e #L: nessa ordem.
  const raw = String(link.raw ?? "").replace(/[.,;:!?)\]}'"*`]+$/, "").replace(/(?::\d+){1,2}$/, "").replace(/#L\d+(?:-L?\d+)?$/, "");
  if (!/\.md$/i.test(raw)) return [];
  if (raw.startsWith("/")) return [raw];
  if (raw.startsWith("~/")) return [`${home}/${raw.slice(2)}`];
  const rel = raw.replace(/^\.\//, "");
  return [...(cwd ? [`${cwd}/${rel}`] : []), ...(vault ? [`${vault}/${rel}`] : [])];
}

/** Terminal que roda o ink sobre um arquivo (`ink --watch <arquivo>`). Só um pane que nós abrimos
 *  tem o ink no argv (numa shell o argv é a shell), então a pasta do arquivo não distingue nada:
 *  nota da vault, README clicado num terminal e plano do Claude contam igual. O app embrulha o
 *  argv num launcher (bash -ic …): o binário é achado por lastIndexOf, e sem nada depois dele
 *  (ink no modo navegador) não é doc. */
const isDocTerminal = (t, ink) => {
  const argv = t.argv ?? [];
  const at = argv.lastIndexOf(ink);
  return at >= 0 && at < argv.length - 1;
};

/** Onde o ink do doc novo entra. O split foca o pane novo, então o clique seguinte parte do ink
 *  antigo: dividi-lo à direita e matá-lo comia metade da largura a cada doc. Com um doc aberto
 *  na aba em foco o novo nasce NO LUGAR dele (divide para baixo e fecha o velho: o irmão herda o
 *  retângulo inteiro, qualquer que seja o vizinho); sem doc, à direita do pane em foco. Docs em
 *  outras abas só fecham. `kill`: doc que não tem pane. */
export function docPlacement({ panes, terminals, focus, ink }) {
  const docs = terminals.filter((t) => isDocTerminal(t, ink)).map((t) => t.address);
  const docPanes = panes.filter((p) => docs.includes(p.terminal));
  const slot = docPanes.find((p) => p.tab === focus.tab);
  return {
    split: slot ? { pane: slot.pane, direction: "down" } : { pane: focus.pane, direction: "right" },
    close: docPanes.map((p) => p.pane),
    kill: docs.filter((a) => !docPanes.some((p) => p.terminal === a)),
  };
}

