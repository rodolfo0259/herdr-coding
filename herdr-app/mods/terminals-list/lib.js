// Pure helpers for terminals-list. No herdr imports: `node --test` runs them as they are.
// Os blocos `shared:begin`/`shared:end` abaixo são cópia byte a byte dos de
// mods/projects/lib.js: o runtime do Herdr não deixa um mod importar fora da própria
// pasta, então a cópia é obrigatória e tests/herdr-libs.test.mjs é quem garante que
// as duas não divergem. (Aqui `inside`/`ownerOf` eram uma variante sem o guard de
// vazio; passaram a ser a versão do projects, que é a segura.)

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
 * Drops what an agent puts before its title: a status glyph or spinner and the separator after it,
 * and Codex's "[ ! ] " mark; keeps a leading bracket or quote (same rule as the agents mod).
 */
export const clean = (s) => String(s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

/**
 * What a row says: the name someone gave the pane (pane.rename), else the tab's name, else the
 * agent's own title when it says something, else the program.
 */
export function rowLabel(p, tab, agent) {
  if (p.name) return p.name;
  if (tab?.named) return tab.name;
  const live = clean(p.title);
  const path = /^[~/]/.test((p.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && !path && !live.includes("@") && live !== p.program?.name && live.toLowerCase() !== p.program?.key;
  if (agent && telling) return live;
  return p.program?.name ?? "Shell";
}

/** A sub-agent without a pane: its raw word, error counting as blocked, never done. */
export function kidStatus(k, listed) {
  const s = listed.get(k.address) ?? k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
}

/** "<1m", "5m", "3h", "2d". */
export function duration(ms) {
  const m = Math.floor(Math.max(0, ms) / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/**
 * Where a terminal is, said short: the checkout it's in (else its folder, "~" at home) and the
 * branch when it isn't a default one: "api-3228 · feat/PROJ-3228-x".
 */
export function placeOf(cwd, branch, home, checkouts = []) {
  if (!cwd) return "";
  const owner = ownerOf(cwd, checkouts);
  const where = owner ? baseName(owner) : cwd === home ? "~" : baseName(cwd);
  return branch && !DEFAULT_BRANCHES.has(branch) ? `${where} · ${branch}` : where;
}

/** Where an agent can be opened: the saved repos, then open local spaces that aren't one of them. */
export function agentTargets(repos, spaces) {
  const mine = new Map(repos.map((r) => [r, spaceOf(spaces, r)]));
  const taken = new Set([...mine.values()].filter(Boolean).map((s) => s.id));
  return [
    ...repos.map((r) => ({ name: baseName(r), folder: r, repo: r, open: Boolean(mine.get(r)) })),
    ...spaces.filter((s) => !s.machine && s.folder && !taken.has(s.id)).map((s) => ({ name: s.name, folder: s.folder, space: s.id, open: true })),
  ];
}
