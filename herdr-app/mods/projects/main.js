// projects: the sidebar's fixed list of repos ("Spaces"), each with its git worktrees under it, and the
// plans Claude wrote ("Docs"). Each repo gets its own Herdr space, named after it, so tab.next/prev
// never leave the project. Clicking a repo (the space) focuses a shell there, in that space (a new tab
// if none); clicking a task worktree shows its diff instead — the worktree is the diff, not a place to
// type. The shell of a worktree is one right-click away, and ctrl-shift-d still toggles the main panel
// (layout `dev`: work-main → diff, where github-diff follows shared("diff.target")).
// The Docs view lists the vault's task and triage notes (spec-3019-..., plan-..., triagem-...), newest
// first; clicking one opens it in `ink`, the Rust markdown reader, in a pane split right of the
// focused one (one at a time: the new doc takes the previous pane's place, so the panel keeps its
// size instead of halving on every click — docPlacement in lib.js, doc.js). A Ctrl-click on a .md
// path in any terminal does the same (link.js). ctrl-shift-m and the Docs button reopen the last one.
// It also hands plans over: the ExitPlanMode hook (herdr-plan-open.sh) drops
// ~/.local/state/herdr-devflow/plans/<terminal>.json, and the plan opens beside that terminal in `ink`.
// Plan-mode plans aren't listed in Docs.
// Opened with props { menu } it is a checkout's right-click menu (a popup).

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";
import {
  spaces, panes, agents, focused, exec, run, shared, setShared, theme, layout, window, home,
  readTextFile, watchFolder, pickFolder, openOverlay, closeOverlay, notify, props, nextCommand, checking,
} from "herdr";
import { readdir } from "fs/promises";
import {
  DEFAULT_BRANCHES, parseWorktrees, visibleWorktrees, countChanges, parseAheadBehind, mainCheckout,
  baseName, ownerOf, topStatus, parsePlanList, parsePlanEvent, colorOf, planTitle, ago, pool, spaceOf, shellPane,
  inkArgs, tabName, baseRef, branchProblem, worktreeAdd, worktreeRemove, firstOutsideRepo, withAccount,
} from "./lib.js";
import { ENV } from "./config.js"; // vault, branch de homologação, prefixos: tools/herdr/.env
import { openDocPane } from "./doc.js";

const REFRESH = 15000; // git status of every listed checkout, while the window is in front
const AT_ONCE = 6; // checkouts read together (two git runs each)
const MAX_PLANS = 150; // the vault has ~100 task notes; the filter only searches what's listed
const STALE_EVENT = 120000; // a plan event older than this when Herdr starts is history, not news
const RAIL_CELL = 32;
// Avatar colors, as the shipped spaces mod draws them.
const MARK = ["#22a99a", "#e3814f", "#5b8def", "#8b7cf6", "#3fae6a", "#d9649a"];
const ICON = (name) => `mods/workspace-chrome/${name}.svg`;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;
const repoList = () => (Array.isArray(shared("projects.repos")) ? shared("projects.repos") : []).filter((r) => typeof r?.path === "string");

// ---- actions shared by the list and its menu (another copy of this mod, so no instance state)

function showDiff(target) {
  setShared("diff.target", { ...target, at: Date.now() });
  if (find(layout(), "work-main")) run("layout.select", { stack: "work-main", child: "diff" });
  else openOverlay({ mod: "github-diff", kind: "dialog", modal: true, width: 0.96, height: 0.92, props: { repo: target.repo } });
}

const showTerm = () => { if (find(layout(), "work-main")) run("layout.select", { stack: "work-main", child: "term" }); };

// ---- O painel do doc (doc.js): o ink num pane, um por vez — o doc novo toma o lugar do anterior.
// Sem pane em foco ou sem ink, cai no tab do space do vault, que roda pela shell interativa (o
// comportamento de antes).
// Sem HERDR_VAULT_DIR a lista fica vazia: a aba Docs e o plano não têm pasta para mostrar.
const docDirs = () => ENV.vaultDocDirs.map((dir) => `${ENV.vaultDir}/${dir}`);

function openDocTab(file) {
  const space = spaceOf(spaces(), ENV.vaultDir);
  run("tab.new", space ? { ...inkArgs(file), space: space.id } : inkArgs(file));
}

async function openDoc(file) {
  setShared("docs.ink", { file, at: Date.now() });
  if (!(await openDocPane(file))) openDocTab(file);
}

// A new tab in `folder`, inside the space of `repo` (created, named after the repo, if missing).
// Same as terminals-list. `name` titles the tab (a task worktree gets its ticket number). An agent opens
// in the account picked in the sidebar's footer (mod accounts).
function openIn(repo, folder, argv, name) {
  const space = spaceOf(spaces(), repo);
  const args = { ...(name ? { name } : {}), ...(argv ? { folder, argv: withAccount(argv, shared("accounts.selected"), "") } : { folder }) };
  if (space) run("tab.new", { ...args, space: space.id });
  else run("space.new", { ...args, name: baseName(repo), machine: "" });
  showTerm();
}

// A checkout's shell: the one already open in its project's space, else a new tab there.
function openShell(repo, folder, checkouts) {
  const shell = shellPane(panes(), spaceOf(spaces(), repo), folder, checkouts);
  if (!shell) return openIn(repo, folder);
  run("pane.focus", { pane: shell.pane });
  showTerm();
}

function openPullRequest(path) {
  exec("gh", ["pr", "view", "--web"], { cwd: path })
    .then((r) => { if (r.code !== 0) notify({ title: "No open PR for this branch", body: r.stderr.trim().split("\n")[0], level: "warning" }); })
    .catch((e) => notify({ title: "Could not run gh", body: String(e?.message ?? e), level: "error" }));
}

async function mainOf(dir) {
  try {
    const r = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: dir });
    return r.code === 0 ? mainCheckout(r.stdout) : null;
  } catch {
    return null;
  }
}

const git = (args, cwd) => exec("git", ["--no-optional-locks", ...args], { cwd, timeout: 15000 });

const inRepo = async (dir) => dir.length > 1 && (await git(["rev-parse", "--is-inside-work-tree"], dir)).code === 0;

// Worktree policy (vault: wiki/concepts/rule-worktree-policy.md). One task, one worktree, in a
// folder beside the repo — never inside another working tree, which is what overloads the editor
// and the disk — named after the repo plus the ticket key, cut from the repo's base branch and
// with no upstream (rule 1's `branch --unset-upstream`, done by --no-track in the same call).

/** The folder a task worktree goes in: beside the repo, outside any enclosing repository. */
const outsideRoot = (main) => firstOutsideRepo(main, inRepo);

/** `origin/master` when the repo's default is master, else the staging branch (HERDR_STAGING_BRANCH) if the remote has it, else the default. */
async function repoBase(main) {
  const def = (await git(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], main)).stdout.trim().replace(/^origin\//, "");
  const staging = ENV.stagingBranch
    && (await git(["rev-parse", "--verify", "--quiet", `origin/${ENV.stagingBranch}`], main)).code === 0
    ? ENV.stagingBranch : "";
  return baseRef({ defaultBranch: def, staging });
}

export default class Projects extends View {
  init(_props, cx) {
    if (props()?.menu) return;
    if (props()?.deleteWorktree) return this.initDelete(cx);
    if (props()?.newWorktree) return this.initWorktree(cx);
    this.stateDir = `${home()}/.local/state/herdr-devflow/plans`;
    this.git = {}; // repo -> { worktrees, error }
    this.status = {}; // checkout -> { changes, ahead, behind }
    this.queued = new Set();
    this.running = false;
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.watching = new Set(); // git common dirs being watched
    this.plans = []; // [{ file, mtime, title }]
    this.titles = {}; // file -> { mtime, title }
    this.events = {}; // terminal -> latest plan event from the hook
    this.notified = new Set();
    this.seen = this.stored("seen", {});
    this.folded = new Set(this.stored("folded", []));
    this.filter = InputState.new({ placeholder: "Filter docs" });
    this.filter.on("change", (_e, cx) => cx.notify());
    this.scroll = ScrollHandle.new();
    if (checking()) return;
    cx.spawn((cx) => this.seed(cx));
    cx.timer.every(REFRESH, (cx) => { if (window().active) this.refresh(repoList().map((r) => r.path), cx); });
    for (const dir of docDirs()) this.watchLoop(dir, (cx) => this.loadPlans(cx), cx);
    cx.spawn(async (cx) => {
      await exec("mkdir", ["-p", this.stateDir]).catch(() => null);
      await this.readEvents(true);
      this.watchLoop(this.stateDir, async (cx) => { await this.readEvents(false); this.deliver(); }, cx);
    });
    cx.spawn(async (cx) => {
      for (;;) {
        this.command(await nextCommand());
        cx.notify();
      }
    });
  }

  stored(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(key) ?? "null");
      return v && typeof v === "object" ? v : fallback;
    } catch {
      return fallback;
    }
  }

  // ---- repos and their checkouts

  // First run: the repos the current spaces and terminals are in.
  async seed(cx) {
    if (!Array.isArray(shared("projects.repos"))) {
      const places = [...new Set([...spaces().map((s) => s.folder), ...panes().map((p) => p.cwd)].filter(Boolean))];
      const found = [];
      for (const dir of places) {
        const main = await mainOf(dir);
        if (main && !found.includes(main)) found.push(main);
      }
      setShared("projects.repos", found.map((path) => ({ path })));
    }
    this.refresh(repoList().map((r) => r.path), cx);
  }

  // Reads repos one at a time, each once however often it was asked for meanwhile.
  refresh(repos, cx) {
    repos.forEach((r) => this.queued.add(r));
    if (this.running || !this.queued.size) return;
    this.running = true;
    cx.spawn(async (cx) => {
      try {
        while (this.queued.size) {
          const batch = [...this.queued];
          this.queued.clear();
          for (const repo of batch) await this.readRepo(repo, cx);
        }
      } finally {
        this.running = false;
        cx.notify();
      }
    });
  }

  async readRepo(repo, cx) {
    try {
      const [list, common] = await Promise.all([
        git(["worktree", "list", "--porcelain"], repo),
        git(["rev-parse", "--path-format=absolute", "--git-common-dir"], repo),
      ]);
      if (list.code !== 0) {
        this.git = { ...this.git, [repo]: { worktrees: [], error: list.stderr.trim() || "not a git repository" } };
        return;
      }
      const worktrees = visibleWorktrees(parseWorktrees(list.stdout));
      this.git = { ...this.git, [repo]: { worktrees, error: null } };
      this.publishCheckouts();
      if (common.code === 0) this.watchRepo(common.stdout.trim(), repo, cx);
      cx.notify();
      await pool(worktrees, AT_ONCE, (w) => this.readStatus(w.path));
    } catch (e) {
      this.git = { ...this.git, [repo]: { worktrees: this.git[repo]?.worktrees ?? [], error: String(e?.message ?? e) } };
    }
  }

  // Other mods (terminals-list) say which checkout a terminal is in from this list.
  publishCheckouts() {
    const paths = repoList().flatMap((r) => (this.git[r.path]?.worktrees ?? []).map((w) => w.path));
    const now = Array.isArray(shared("projects.checkouts")) ? shared("projects.checkouts") : [];
    if (paths.length !== now.length || paths.some((p, i) => p !== now[i])) setShared("projects.checkouts", paths);
  }

  async readStatus(path) {
    const [st, counts] = await Promise.all([
      git(["status", "--porcelain"], path),
      git(["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], path),
    ]);
    const ab = counts.code === 0 ? parseAheadBehind(counts.stdout) : { ahead: 0, behind: 0 };
    this.status = { ...this.status, [path]: { changes: st.code === 0 ? countChanges(st.stdout) : null, ...ab } };
  }

  // A commit, checkout or new worktree changes the repo's own .git folder. Our reads take no locks,
  // so they never wake this watch themselves.
  watchRepo(common, repo, cx) {
    if (this.watching.has(common)) return;
    this.watching.add(common);
    this.watchLoop(common, (cx) => {
      if (!repoList().some((r) => r.path === repo)) return false;
      this.refresh([repo], cx);
      return true;
    }, cx, () => this.watching.delete(common));
  }

  // Calls `onChange` each time something under `dir` changes; a false return stops watching.
  watchLoop(dir, onChange, cx, onEnd) {
    cx.spawn(async (cx) => {
      await onChange(cx);
      try {
        for (;;) {
          const paths = await watchFolder(dir);
          if (!paths.length) break; // cancelled
          if ((await onChange(cx)) === false) break;
          cx.notify();
        }
      } catch { /* over the watch limit: REFRESH still runs */ }
      onEnd?.();
    });
  }

  // A command or an agent's turn that just ended may have committed or edited: look again there.
  trackAgents(ps, cx) {
    const busy = {};
    const ended = [];
    for (const p of ps) {
      if (!p.terminal) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane] && p.cwd) ended.push(p.cwd);
    }
    this.busy = busy;
    if (!ended.length) return;
    const repos = repoList().map((r) => r.path).filter((repo) => {
      const paths = (this.git[repo]?.worktrees ?? []).map((w) => w.path);
      return ended.some((cwd) => ownerOf(cwd, paths));
    });
    if (repos.length) this.refresh(repos, cx);
  }

  async addRepo(cx) {
    const dir = await pickFolder({ prompt: "Add" });
    if (!dir) return;
    const main = await mainOf(dir);
    if (!main) {
      notify({ title: "Not a git repository", body: dir, level: "warning" });
      return;
    }
    if (!repoList().some((r) => r.path === main)) setShared("projects.repos", [...repoList(), { path: main }]);
    this.refresh([main], cx);
  }

  // ---- plans

  async loadPlans(cx) {
    let list = [];
    try {
      // A missing folder makes find exit 1 but still print the others.
      const dirs = docDirs();
      const r = dirs.length ? await exec("find", [...dirs, "-maxdepth", "1", "-name", "*.md", "-printf", "%T@\t%p\n"]) : { stdout: "" };
      list = parsePlanList(r.stdout).slice(0, MAX_PLANS);
    } catch { /* find itself failed: no docs listed */ }
    for (const p of list) {
      if (this.titles[p.file]?.mtime === p.mtime) continue;
      const text = await readTextFile(p.file).catch(() => null);
      this.titles = { ...this.titles, [p.file]: { mtime: p.mtime, title: planTitle(text) ?? baseName(p.file).replace(/\.md$/, "") } };
    }
    this.plans = list.map((p) => ({ ...p, title: this.titles[p.file]?.title ?? baseName(p.file) }));
    cx.notify();
  }

  // The hook's files, one per terminal. On start, what's already there counts as seen.
  async readEvents(starting) {
    const names = await readdir(this.stateDir).catch(() => []);
    const events = {};
    for (const name of names.filter((n) => n.endsWith(".json"))) {
      const e = parsePlanEvent(await readTextFile(`${this.stateDir}/${name}`).catch(() => null));
      if (e) events[e.terminal] = e;
    }
    this.events = events;
    if (starting) {
      const old = Object.values(events).filter((e) => e.at < Date.now() - STALE_EVENT && (this.seen[e.terminal] ?? 0) < e.at);
      if (old.length) this.markSeen(old);
    }
  }

  markSeen(list) {
    const seen = { ...this.seen };
    for (const e of list) seen[e.terminal] = e.at;
    // Keep the newest 100: terminals come and go.
    this.seen = Object.fromEntries(Object.entries(seen).sort((a, b) => b[1] - a[1]).slice(0, 100));
    localStorage.setItem("seen", JSON.stringify(this.seen));
  }

  unseen() {
    return Object.values(this.events).filter((e) => (this.seen[e.terminal] ?? 0) < e.at);
  }

  // A new plan opens beside its terminal when that terminal is in front; otherwise a toast
  // takes you there, and it opens once you are (see render).
  deliver() {
    const here = focused()?.terminal;
    for (const e of this.unseen()) {
      if (e.terminal === here) {
        this.openPlan(e);
        continue;
      }
      const key = `${e.terminal}:${e.at}`;
      if (this.notified.has(key)) continue;
      this.notified.add(key);
      const title = this.titles[e.file]?.title ?? baseName(e.file);
      notify({ title: "Plan ready for review", body: `${title} · terminal ${e.terminal}`, level: "info", action: { name: "pane.focus", args: { terminal: e.terminal } } });
    }
  }

  async openPlan(e) {
    this.markSeen([e]); // first: deliver() runs every render and must not open it twice
    await openDoc(e.file); // ink beside the terminal in front (a tab if there is no pane); sets docs.ink
  }

  command(c) {
    const root = layout();
    const main = find(root, "work-main");
    if (c === "toggle-main" && main) {
      if (main.active === "diff") {
        run("layout.select", { stack: "work-main", child: "term" });
        const pane = focused()?.pane;
        if (pane) run("pane.focus", { pane });
      } else {
        // From a terminal: the diff of the checkout it's in (else the last one shown).
        const cwd = focused()?.cwd;
        if (cwd) showDiff({ repo: ownerOf(cwd, this.checkouts()) ?? cwd });
        else run("layout.select", { stack: "work-main", child: "diff" });
      }
    } else if (c === "doc-ink") {
      // ctrl-shift-m e o botão Docs da barra (tabs-dev): o último doc aberto (nota da vault, plano ou
      // .md clicado) vai para o ink; sem nenhum nesta sessão, o mais recente da lista Docs.
      const file = shared("docs.ink")?.file ?? this.plans?.[0]?.file;
      if (typeof file === "string" && file) openDoc(file);
    } else if (c === "projects" || c === "plans") {
      setShared("projects.view", c);
    } else if (c === "worktree") {
      // The palette / ctrl-alt-w: a worktree of the repo the focused terminal is in.
      const cwd = focused()?.cwd || repoList()[0]?.path;
      openOverlay({ mod: "projects", kind: "dialog", width: 440, height: 250, props: { newWorktree: { folder: cwd } } });
    } else if (c === "spaceNext" || c === "spacePrev") {
      // ctrl-shift-pgdn/pgup: cycle the spaces in the sidebar's order (spaceSequence),
      // not the model's — space.next follows creation order and lands elsewhere.
      const seq = this.spaceSequence();
      if (seq.length) {
        const at = seq.findIndex((s) => s.active);
        const step = c === "spaceNext" ? 1 : -1;
        run("space.select", { id: seq[(((at === -1 ? 0 : at) + step) % seq.length + seq.length) % seq.length].id });
      }
    }
  }

  // Spaces in the order the "Spaces" list draws them: repos as projects.repos lists them,
  // each worktree under its repo (kids as projectRows sorts them; a folded repo stops at
  // its main row), then any space the list doesn't claim, in model order. A space belongs
  // to a checkout row through spaceOf (named after it, else rooted at its folder).
  spaceSequence() {
    const sp = spaces();
    const out = [];
    const seen = new Set();
    const push = (s) => { if (s && !seen.has(s.id)) { seen.add(s.id); out.push(s); } };
    for (const r of repoList()) {
      const wts = this.git?.[r.path]?.worktrees ?? [];
      if (!wts.length) { push(spaceOf(sp, r.path)); continue; }
      const main = wts.find((w) => w.main) ?? { path: r.path, main: true };
      const kids = wts.filter((w) => !w.main).sort((a, b) => baseName(a.path).localeCompare(baseName(b.path)));
      for (const w of this.folded?.has(r.path) ? [main] : [main, ...kids]) push(spaceOf(sp, w.path));
    }
    for (const s of sp) push(s);
    return out;
  }

  // ---- drawing

  // What publishCheckouts wrote: also right in the menu popup, a copy of this mod with no git state.
  checkouts() {
    const list = shared("projects.checkouts");
    return Array.isArray(list) ? list : [];
  }

  menu(t) {
    const m = props().menu;
    const repo = m.repo ?? m.path;
    const close = () => closeOverlay(props().overlay);
    const item = (id, label, icon, action) => h_flex().id(id).h(30).px(8).gap(9).rounded(7).items_center()
      .text_color(t.foreground).cursor_pointer().hover((el) => el.bg(t.hover))
      .on_click((_e, cx) => { action(cx); close(); })
      .child(svg(icon).size(14).flex_none().text_color(t.muted))
      .child(div().flex_1().truncate().child(label));
    return v_flex().w_full().p(5).bg(t.popover).text_size(12.8)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(baseName(m.path)))
      .child(item("m-diff", "View diff", ICON("git-compare"), () => showDiff({ repo: m.path })))
      .child(item("m-commits", "View commits", ICON("git-branch"), () => showDiff({ repo: m.path, view: "commits" })))
      .child(item("m-wt", "New worktree…", ICON("git-branch"), () => openOverlay({
        mod: "projects", kind: "dialog", width: 440, height: 250, props: { newWorktree: { folder: m.path } },
      })))
      .child(item("m-term", "Shell here", ICON("terminal"), () => openShell(repo, m.path, this.checkouts())))
      .child(item("m-claude", "Open Claude here", ICON("square-pen"), () => openIn(repo, m.path, ["claude"])))
      .child(item("m-pi", "Open Pi here", ICON("square-pen"), () => openIn(repo, m.path, ["pi"])))
      .child(item("m-pr", "Open PR on GitHub", ICON("git-branch"), () => openPullRequest(m.path)))
      .child(item("m-copy", "Copy path", ICON("file-text"), (cx) => cx.write_to_clipboard(m.path)))
      .when(m.kind === "worktree", (el) => el.child(item("m-delete", "Delete worktree…", ICON("x"), () => openOverlay({
        mod: "projects", kind: "dialog", width: 440, height: 230, props: { deleteWorktree: { path: m.path, repo } },
      }))))
      .when(m.kind === "repo", (el) => el.child(item("m-remove", "Remove from list", ICON("x"), () => {
        setShared("projects.repos", repoList().filter((r) => r.path !== m.path));
      })));
  }

  openMenu(path, kind, repo) {
    openOverlay({ mod: "projects", kind: "popup", width: 220, height: 310, props: { menu: { path, kind, repo } } });
  }

  // ---- New worktree: the vault's sibling layout (rule-worktree-policy.md). The shipped `worktree`
  // dialog writes to `<worktrees.directory>/<repo>/<branch>` (~/.herdr/worktrees), which the vault
  // dropped on 2026-11-26, and opens a space per checkout instead of a tab in the project's space.

  initWorktree(cx) {
    const folder = props().newWorktree.folder;
    this.wt = { folder, main: "", root: "", base: "", branch: "", error: "", busy: false };
    this.inputFocused = false;
    this.input = InputState.new({ placeholder: "feat/PROJ-123-descricao-curta" });
    this.input.on("change", (_e, cx) => { this.wt = { ...this.wt, branch: this.input.value() }; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.createWorktree(cx));
    this.input.on("focus", (_e, cx) => { this.inputFocused = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.inputFocused = false; cx.notify(); });
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(80, () => this.input.focus());
    cx.spawn(async (cx) => {
      const main = folder ? await mainOf(folder) : null;
      if (!main) return (this.wt = { ...this.wt, error: `${folder || "This folder"} is not in a git repository.` }, cx.notify());
      const [root, base] = await Promise.all([outsideRoot(main), repoBase(main)]);
      this.wt = { ...this.wt, main, root, base };
      cx.notify();
    });
  }

  async createWorktree(cx) {
    const w = this.wt;
    const branch = w.branch.trim();
    const problem = branchProblem(branch) || (w.main && w.root ? "" : "Still reading the repository — press Enter again.");
    if (problem) return (this.wt = { ...w, error: problem }, cx.notify());
    this.wt = { ...w, busy: true, error: "" };
    cx.notify();
    const exists = (await git(["show-ref", "--verify", "--quiet", `refs/heads/${branch}`], w.main)).code === 0;
    const { path, args } = worktreeAdd({ main: w.main, root: w.root, base: w.base, branch, exists });
    const r = await git(args, w.main);
    if (r.code !== 0) {
      this.wt = { ...this.wt, busy: false, error: (r.stderr || r.stdout || "git worktree add failed.").trim().split("\n").pop() };
      return cx.notify();
    }
    closeOverlay(props().overlay);
    openIn(w.main, path, null, tabName(branch));
    notify({ title: `Worktree ${branch}`, body: path });
  }

  worktreeForm(t) {
    const w = this.wt;
    const branch = w.branch.trim();
    const folder = w.root && branch ? worktreeAdd({ main: w.main, root: w.root, base: w.base, branch }).path : "…";
    return v_flex().id("new-worktree").track_focus(this.handle).on_key_down((e, cx) => this.worktreeKey(e, cx))
      .size_full().p(16).gap(8).bg(t.popover).text_size(12.8)
      .child(div().font_semibold().text_color(t.foreground).child(`New worktree${w.main ? ` of ${baseName(w.main)}` : ""}`))
      .child(div().text_color(t.muted).child(`A checkout beside the repo, on its own tab in the ${w.main ? baseName(w.main) : "project"} space.`))
      .child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border(1)
        .border_color(this.inputFocused ? t.accent : t.input).bg(t.background).text_color(t.foreground))
      .child(div().text_color(t.dim).text_size(11.5).child(`folder ${folder}`))
      .child(div().text_color(t.dim).text_size(11.5).child(`from ${w.base || "…"}, no upstream`))
      .when(Boolean(w.error), (el) => el.child(div().text_color(t.blocked).child(w.error)))
      .child(div().flex_1())
      .child(h_flex().justify_end().gap(6).text_size(11).text_color(t.dim)
        .when(w.busy, (el) => el.child(div().frames(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"], 90)))
        .child(w.busy ? "working…" : "↵ create · esc cancel"));
  }

  worktreeKey(e, cx) {
    if (e.key !== "escape") return; // Enter chega pelo submit do Input
    closeOverlay(props().overlay);
    cx.stop_propagation();
  }

  // ---- Delete worktree: a confirm dialog, as the shipped `confirm` mod does (Enter deletes, Esc
  // cancels). `git worktree remove` without --force removes the folder only when it is clean.

  initDelete(cx) {
    this.del = { busy: false, error: "" };
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  deleteForm(t) {
    const d = props().deleteWorktree;
    const button = (id, label, bg, fg, on) => h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1().border_color(bg)
      .bg(bg).text_color(fg).cursor_pointer().hover((s) => s.opacity(0.88)).on_click(on).child(label);
    return v_flex().id("delete-worktree").track_focus(this.handle).on_key_down((e, cx) => this.deleteKey(e, cx))
      .size_full().p(16).gap(8).bg(t.popover).text_size(12.8)
      .child(div().font_semibold().text_color(t.foreground).child("Delete worktree?"))
      .child(div().text_color(t.muted).child(baseName(d.path)))
      .child(div().text_color(t.dim).text_size(11.5).child(d.path))
      .child(div().text_color(t.dim).text_size(11.5).child("Its branch stays. Uncommitted or untracked files stop the delete."))
      .when(Boolean(this.del.error), (el) => el.child(div().text_color(t.blocked).child(this.del.error)))
      .child(div().flex_1())
      .child(h_flex().justify_end().gap(8)
        .child(button("del-cancel", "Cancel", t.raised, t.foreground, () => closeOverlay(props().overlay)))
        .child(button("del-yes", this.del.busy ? "Deleting…" : "Delete", t.solid, t.solid_foreground, (_e, cx) => this.deleteWorktree(cx))));
  }

  deleteKey(e, cx) {
    if (e.key === "enter") this.deleteWorktree(cx);
    else if (e.key === "escape") closeOverlay(props().overlay);
    else return;
    cx.stop_propagation();
  }

  async deleteWorktree(cx) {
    if (this.del.busy) return;
    const d = props().deleteWorktree;
    this.del = { busy: true, error: "" };
    cx.notify();
    const r = await git(worktreeRemove(d.path), d.repo).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
    if (r.code !== 0) {
      this.del = { busy: false, error: (r.stderr || r.stdout || "git worktree remove failed.").trim().split("\n").pop() };
      return cx.notify();
    }
    closeOverlay(props().overlay);
    notify({ title: "Worktree deleted", body: d.path });
  }

  // Branch, changes and ahead/behind, after the name: only what's unusual.
  tail(path, branch, isMain, t) {
    const s = this.status[path];
    const shownBranch = isMain && DEFAULT_BRANCHES.has(branch) ? "" : (branch ?? "");
    return h_flex().flex_auto().min_w(0).gap(5).justify_end().items_center().text_size(11.5).text_color(t.dim)
      .when(Boolean(shownBranch) && isMain, (el) => el.child(div().min_w(0).truncate().child(shownBranch)))
      .when(Boolean(s?.changes), (el) => el.child(div().flex_none().text_color(t.ansi3).tooltip(`${s.changes} uncommitted file(s)`).child(`●${s.changes}`)))
      .when(s?.ahead > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`↑${s.ahead}`)))
      .when(s?.behind > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`↓${s.behind}`)));
  }

  agentMark(status, t) {
    if (status === "working") return svg(ICON("spinner")).size(11).flex_none().text_color(t.working).spin(900);
    if (status === "blocked") return div().flex_none().px(4).h(15).rounded(4).bg(t.blocked + "26").text_size(10).font_bold().text_color(t.blocked).flex().items_center().child("!");
    if (status === "done") return div().size(6).flex_none().rounded(3).bg(t.done);
    return null;
  }

  checkoutRow({ id, path, label, branch, isMain, repo, folds, folded, status, active }, t) {
    const color = colorOf(repo, MARK);
    const mark = this.agentMark(status, t);
    return h_flex().id(id).h(isMain ? 30 : 28).flex_none().px(8).gap(9).rounded(8).items_center().cursor_pointer()
      .when(active, (el) => el.bg(t.selected))
      .when(!active, (el) => el.hover((s) => s.bg(t.hover)))
      .tooltip(branch ? `${path}\n${branch}` : path)
      .on_click(() => (isMain ? openShell(repo, path, this.checkouts()) : showDiff({ repo: path })))
      .on_mouse_down("right", () => this.openMenu(path, isMain ? "repo" : "worktree", repo))
      .when(isMain, (el) => el.child(h_flex().size(18).flex_none().rounded(5).bg(color).items_center().justify_center()
        .text_size(10.5).font_bold().text_color("#ffffff").child([...label][0]?.toUpperCase() ?? "?")))
      .when(!isMain, (el) => el.pl(22).child(svg(ICON("branch")).size(13).flex_none().text_color(t.dim)))
      .child(div().flex_initial().min_w(40).truncate().text_color(t.foreground).child(label))
      .when(!isMain && Boolean(branch) && branch !== label, (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(branch)))
      .child(this.tail(path, branch, isMain, t))
      .when(Boolean(mark), (el) => el.child(mark))
      .when(folds, (el) => el.child(div().id(`${id}-fold`).flex_none().px(2).rounded(4).text_color(t.dim)
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          this.folded = new Set(folded ? [...this.folded].filter((p) => p !== repo) : [...this.folded, repo]);
          localStorage.setItem("folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .child(svg(ICON(folded ? "chevron-right" : "chevron-down")).size(11))));
  }

  projectRows(t, collapsed) {
    const target = shared("diff.target")?.repo;
    const showingDiff = find(layout(), "work-main")?.active === "diff";
    const cwd = focused()?.cwd;
    const byPane = new Map(agents().map((a) => [a.pane, a.status]));
    const repos = repoList();
    const all = this.checkouts();
    const statuses = {};
    for (const p of panes()) {
      const s = byPane.get(p.pane);
      const owner = s && p.cwd ? ownerOf(p.cwd, all.length ? all : repos.map((r) => r.path)) : null;
      if (owner) statuses[owner] = [...(statuses[owner] ?? []), s];
    }
    if (!repos.length) {
      return [div().px(collapsed ? 0 : 8).py(6).text_size(12).text_color(t.dim)
        .child(collapsed ? "" : "No spaces yet. Use + to add a repository.")];
    }
    return repos.flatMap((r, ri) => {
      const info = this.git[r.path];
      const wts = info?.worktrees ?? [];
      const main = wts.find((w) => w.main) ?? { path: r.path, branch: null, main: true };
      const kids = wts.filter((w) => !w.main).sort((a, b) => baseName(a.path).localeCompare(baseName(b.path)));
      const folded = this.folded.has(r.path);
      // The checkout on screen: the diff's, else the focused terminal's.
      const active = (path) => (showingDiff ? target === path : Boolean(cwd) && ownerOf(cwd, all.length ? all : [path]) === path);
      if (collapsed) {
        const top = topStatus([main, ...kids].flatMap((w) => statuses[w.path] ?? []));
        return [h_flex().id(`rail-${ri}`).w(RAIL_CELL).h(28).flex_none().relative().rounded(6).justify_center().items_center()
          .when(active(r.path), (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
          .tooltip(baseName(r.path)).on_click(() => openShell(r.path, r.path, all))
          .child(h_flex().size(18).rounded(5).bg(colorOf(r.path, MARK)).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff")
            .child([...baseName(r.path)][0]?.toUpperCase() ?? "?"))
          .when(Boolean(top) && top !== "idle", (el) => el.child(div().absolute().right(2).top(2).size(6).rounded(3).bg(t[top] ?? t.dim)))];
      }
      const head = this.checkoutRow({
        id: `repo-${ri}`, path: main.path, label: baseName(r.path), branch: main.branch, isMain: true, repo: r.path,
        folds: kids.length > 0, folded, status: topStatus([...(statuses[main.path] ?? []), ...(folded ? kids.flatMap((k) => statuses[k.path] ?? []) : [])]),
        active: active(main.path),
      }, t);
      const error = info?.error ? [div().pl(35).pr(8).h(22).flex_none().truncate().text_size(11).text_color(t.blocked).child(info.error)] : [];
      const rows = folded ? [] : kids.map((w, wi) => this.checkoutRow({
        id: `wt-${ri}-${wi}`, path: w.path, label: baseName(w.path), branch: w.branch ?? (w.detached ? "(detached)" : null),
        isMain: false, repo: r.path, folds: false, folded: false, status: topStatus(statuses[w.path] ?? []), active: active(w.path),
      }, t));
      return [head, ...error, ...rows];
    });
  }

  planRows(t, cx) {
    const open = shared("docs.ink")?.file;
    const live = new Set(panes().map((p) => p.terminal).filter(Boolean));
    const waiting = new Map(Object.values(this.events).filter((e) => live.has(e.terminal)).map((e) => [e.file, e.terminal]));
    const q = this.filter.value().trim().toLowerCase();
    // Every word, in the title or the file name: "spec 3019" finds spec-3019-....
    const words = q.split(/\s+/).filter(Boolean);
    const list = this.plans.filter((p) => { const s = `${p.title} ${baseName(p.file)}`.toLowerCase(); return words.every((w) => s.includes(w)); });
    if (!list.length) return [div().px(8).py(6).text_size(12).text_color(t.dim).child(q ? "No doc with that name." : "No docs saved yet.")];
    return list.map((p, i) => {
      const terminal = waiting.get(p.file) ?? null;
      return h_flex().id(`plan-${i}`).h(30).flex_none().px(8).gap(8).rounded(8).items_center().cursor_pointer()
        .when(open === p.file, (el) => el.bg(t.selected))
        .when(open !== p.file, (el) => el.hover((s) => s.bg(t.hover)))
        .tooltip(p.file)
        .on_click(() => openDoc(p.file).then(() => cx.notify()))
        .child(svg(ICON("file-text")).size(13).flex_none().text_color(t.dim))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(p.title))
        .when(Boolean(terminal), (el) => el.child(div().size(6).flex_none().rounded(3).bg(t.accent).tooltip(`Linked to terminal ${terminal}`)))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(ago(p.mtime)));
    });
  }

  head(t, view, collapsed) {
    const tab = (id, label) => div().id(`view-${id}`).px(7).h(22).flex().items_center().rounded(6).cursor_pointer()
      .text_color(view === id ? t.foreground : t.dim).when(view === id, (el) => el.bg(t.raised))
      .hover((s) => s.text_color(t.foreground))
      .on_click(() => setShared("projects.view", id)).child(label);
    const plus = div().id("project-add").size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(view === "plans" ? "Open the docs folder" : "Add a repository")
      .on_click((_e, cx) => {
        if (view !== "plans") cx.spawn((cx) => this.addRepo(cx));
        else if (docDirs()[0]) exec("xdg-open", [docDirs()[0]]).catch(() => {});
      })
      .child(svg(ICON(view === "plans" ? "folder" : "plus")).size(14));
    return h_flex().h(34).flex_none().pl(collapsed ? 0 : 10).pr(collapsed ? 0 : 8).gap(2).items_center().text_size(11.5).text_color(t.dim)
      .when(collapsed, (el) => el.justify_center().child(plus))
      .when(!collapsed, (el) => el.child(tab("projects", "Spaces")).child(tab("plans", "Docs")).child(div().flex_1()).child(plus));
  }

  render(cx) {
    const t = theme();
    if (props()?.menu) return this.menu(t);
    if (props()?.newWorktree) return this.worktreeForm(t);
    if (props()?.deleteWorktree) return this.deleteForm(t);
    const ps = panes();
    this.trackAgents(ps, cx);
    // A plan waiting for the terminal now in front: show it beside it.
    const here = focused()?.terminal;
    const mine = here ? this.unseen().find((e) => e.terminal === here) : null;
    if (mine) this.openPlan(mine);
    const collapsed = narrow();
    const view = !collapsed && shared("projects.view") === "plans" ? "plans" : "projects";
    const rows = view === "plans" ? this.planRows(t, cx) : this.projectRows(t, collapsed);
    return v_flex().size_full().min_h(0).bg(t.chrome).text_size(13)
      .child(this.head(t, view, collapsed))
      .when(view === "plans", (el) => el.child(div().px(10).pb(6).flex_none()
        .child(Input.new(this.filter).h(28).px(8).rounded(7).text_size(12).bg(t.surface).border_1().border_color(t.border))))
      .child(v_flex().id("project-list").flex_1().min_h(0).px(collapsed ? 0 : 8).pb(10)
        .when(collapsed, (el) => el.items_center())
        .overflow_y_scrollbar().track_scroll(this.scroll).children(rows));
  }
}
