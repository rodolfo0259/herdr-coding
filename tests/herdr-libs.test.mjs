// Herdr mods são isoladas: o runtime recusa import fora da pasta do mod ("resolves outside the
// application directory"), então os helpers que dois mods precisam existem copiados. O que não
// pode é a cópia divergir — aqui ela divergia: `inside`/`ownerOf` de terminals-list tinham perdido
// o guard de caminho vazio. Este teste iguala os blocos marcados e cobre o comportamento deles.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdirSync, mkdtempSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mods = resolve(dirname(fileURLToPath(import.meta.url)), "../herdr-app/mods");
const projects = await import(join(mods, "projects/lib.js"));
const terminals = await import(join(mods, "terminals-list/lib.js"));

const LIBS = ["projects/lib.js", "terminals-list/lib.js", "new-menu-dev/lib.js"];
const VAULT = "/home/u/vault"; // vault de teste: no repo o padrão é vazio (sem vault)

/** O texto exato entre `shared:begin <nome>` e `shared:end`, por arquivo. */
function sharedBlocks(file) {
  const text = readFileSync(join(mods, file), "utf8");
  const out = new Map();
  for (const m of text.matchAll(/\/\* shared:begin ([\w-]+) \*\/([\s\S]*?)\/\* shared:end \*\//g)) {
    out.set(m[1], m[2].trim());
  }
  return out;
}

test("blocos compartilhados são cópia exata entre os mods", () => {
  const byName = new Map();
  for (const file of LIBS) {
    for (const [name, body] of sharedBlocks(file)) {
      const seen = byName.get(name);
      if (seen) assert.equal(body, seen.body, `${name} divergiu entre ${seen.file} e ${file}`);
      else byName.set(name, { body, file });
    }
  }
  assert.deepEqual([...byName.keys()].sort(), ["account-launch", "git-space"]);
});

test("um bloco compartilhado não pode existir em um mod só", () => {
  const counts = new Map();
  for (const file of LIBS) for (const name of sharedBlocks(file).keys()) counts.set(name, (counts.get(name) ?? 0) + 1);
  for (const [name, n] of counts) assert.ok(n >= 2, `${name} está em 1 só arquivo: não é compartilhado, é sobra`);
});

const REPOS = ["/home/u/ws/agents", "/home/u/projects/app"];

test("inside / ownerOf: vazio nunca é dono, mais profundo vence", () => {
  for (const lib of [projects, terminals]) {
    assert.equal(lib.inside("/a/b", "/a"), true);
    assert.equal(lib.inside("/a", "/a"), true);
    assert.equal(lib.inside("/ab", "/a"), false);
    assert.equal(lib.inside("", "/a"), false, "cwd vazio não é dentro de nada");
    assert.equal(lib.inside("/a", ""), false, "dir vazio não engole tudo");
    assert.equal(lib.inside(null, "/a"), false);
    assert.equal(lib.ownerOf("/a/b/c", ["/a", "/a/b"]), "/a/b", "worktree dentro do repo");
    assert.equal(lib.ownerOf("/x", ["/a"]), null);
    assert.equal(lib.ownerOf(undefined, REPOS), null, "cwd indefinido não casa por acidente");
    assert.equal(lib.ownerOf("/a", undefined), null, "sem lista de checkouts não explode");
    assert.equal(lib.baseName("/a/b/"), "b");
    assert.equal(lib.baseName(""), "");
  }
});

test("spaceOf: um space por projeto, nome = basename do repo", () => {
  const spaces = [
    { id: "s1", name: "agents", named: true, folder: "/elsewhere", machine: "" },
    { id: "s2", name: "app", named: false, folder: REPOS[1], machine: "" },
    { id: "s3", name: "remoto", named: true, folder: REPOS[0], machine: "m2" },
  ];
  for (const lib of [projects, terminals]) {
    assert.equal(lib.spaceOf(spaces, REPOS[0]).id, "s1", "por nome vence");
    assert.equal(lib.spaceOf(spaces, REPOS[1]).id, "s2", "senão por pasta");
    assert.equal(lib.spaceOf(spaces, "/home/u/ws/otrozo"), null, "space de outra máquina não conta");
  }
});

test("withAccount: a conta escolhida vai na frente do argv, e só do agent dela", () => {
  const launch = ["env", "CLAUDE_CONFIG_DIR=/home/u/contas/b"];
  const selected = { claude: { id: "b", home: "/home/u/contas/b", launch } };
  for (const lib of [projects, terminals]) {
    assert.deepEqual(lib.withAccount(["claude"], undefined, ""), ["claude"], "sem seleção: a conta principal");
    assert.deepEqual(lib.withAccount(["claude"], { claude: { id: "main", home: "", launch: [] } }, ""), ["claude"]);
    assert.deepEqual(lib.withAccount(["claude"], selected, ""), [...launch, "claude"]);
    assert.deepEqual(lib.withAccount(["claude"], selected, undefined), [...launch, "claude"]);
    assert.deepEqual(lib.withAccount(["claude"], selected, "servidor"), ["claude"], "caminho local não existe em outra máquina");
    assert.deepEqual(lib.withAccount(["pi"], selected, ""), ["pi"], "outro agent não muda");
    assert.equal(lib.withAccount(undefined, selected, ""), undefined, "shell sem argv continua sem argv");
    assert.deepEqual(lib.withAccount(["claude"], { claude: { launch: "env X=1" } }, ""), ["claude"], "seleção estragada é ignorada");
    assert.deepEqual(selected.claude.launch, launch, "não altera a seleção");
  }
});

test("RANK é a mesma urgência nos dois mods", () => {
  assert.deepEqual(terminals.RANK, projects.RANK);
  assert.deepEqual(terminals.DEFAULT_BRANCHES, projects.DEFAULT_BRANCHES);
  assert.equal(projects.topStatus(["idle", "working", "blocked"]), "blocked");
  assert.equal(projects.topStatus([]), null);
});

test("planTitle e ago", () => {
  assert.equal(projects.planTitle("---\ntitle: x\n---\n\n## seções\n# Spec task 3019 - Boletim  "), "Spec task 3019 - Boletim");
  assert.equal(projects.planTitle("sem h1"), null);
  assert.equal(projects.ago(Date.now() - 30_000), "agora");
  assert.equal(projects.ago(0, 5 * 60_000), "5 min");
  assert.equal(projects.ago(0, 3 * 3600_000), "3 h");
  assert.equal(projects.ago(0, 50 * 3600_000), "2 d");
});

test("git: worktrees, bare/prunable e sandbox de sub-agente fora da lista", () => {
  const porcelain = [
    "worktree /repo", "HEAD aaa", "branch refs/heads/main", "",
    "worktree /repo/.claude/worktrees/agent-x", "HEAD bbb", "branch refs/heads/agent-x", "",
    "worktree /wt", "HEAD ccc", "detached", "",
    "worktree /bare", "HEAD ddd", "bare", "",
    "worktree /old", "HEAD eee", "prunable atrás de mim",
  ].join("\n");
  const list = projects.parseWorktrees(porcelain);
  assert.deepEqual(list.map((w) => w.path), ["/repo", "/repo/.claude/worktrees/agent-x", "/wt", "/bare", "/old"]);
  assert.equal(list[0].main, true);
  assert.equal(list[1].main, false);
  assert.equal(list[0].branch, "main");
  assert.equal(list[2].detached, true);
  assert.deepEqual(projects.visibleWorktrees(list).map((w) => w.path), ["/repo", "/wt"], "bare e prunable saem");
  assert.equal(projects.countChanges(" M a\n?? b\n"), 2);
  assert.deepEqual(projects.parseAheadBehind("3\t1"), { ahead: 3, behind: 1 });
  assert.deepEqual(projects.parseAheadBehind("lixo"), { ahead: 0, behind: 0 });
  assert.equal(projects.mainCheckout("/repo/.git"), "/repo");
  assert.equal(projects.mainCheckout("/repo/.git/"), "/repo");
  assert.equal(projects.mainCheckout("/repo"), null);
});

test("planos: lista, evento do hook, nada de caminho fora do padrão", () => {
  const out = `1700000000.5\t/a/x.md\n1700000002\t/a/y.md\nsem tab\n1700000003\t/a/z.txt\n`;
  assert.deepEqual(projects.parsePlanList(out).map((p) => p.file), ["/a/y.md", "/a/x.md"]);
  assert.deepEqual(projects.parsePlanEvent('{"terminal":"t39","file":"/a/p.md","at":1,"cwd":"/a"}'), { terminal: "t39", file: "/a/p.md", at: 1, cwd: "/a" });
  assert.equal(projects.parsePlanEvent("não é json"), null);
  assert.equal(projects.parsePlanEvent('{"terminal":"a;b","file":"/a.md","at":1}'), null, "terminal com ; não vira caminho");
  assert.equal(projects.parsePlanEvent('{"terminal":"t","file":"relativa.md","at":1}'), null);
  assert.equal(projects.parsePlanEvent('{"terminal":"t","file":"/a.md","at":"1"}'), null);
});

test("terminals: clean, kidStatus, duration, placeOf", () => {
  assert.equal(terminals.clean("⣾ agents · Spec task 1"), "agents · Spec task 1", "só o prefixo sai");
  assert.equal(terminals.clean("[ ! ] codex"), "codex");
  assert.equal(terminals.clean(null), "");
  const listed = new Map([["a1", "working"]]);
  assert.equal(terminals.kidStatus({ address: "a1", status: "idle" }, listed), "working");
  assert.equal(terminals.kidStatus({ address: "zz", status: "error" }, listed), "blocked");
  assert.equal(terminals.kidStatus({ address: "zz", status: "done" }, listed), "idle");
  assert.equal(terminals.duration(0), "<1m");
  assert.equal(terminals.duration(-5), "<1m");
  assert.equal(terminals.duration(5 * 60_000), "5m");
  assert.equal(terminals.duration(3 * 3600_000), "3h");
  assert.equal(terminals.duration(50 * 3600_000), "2d");
  assert.equal(terminals.placeOf("/repo/wt", "feat/x", "/home/u", ["/repo/wt"]), "wt · feat/x");
  assert.equal(terminals.placeOf("/repo", "main", "/home/u", ["/repo"]), "repo", "branch padrão não aparece");
  assert.equal(terminals.placeOf("", "main", "/home/u", []), "");
  assert.equal(terminals.placeOf("/home/u", null, "/home/u", []), "~");
});

test("agentTargets: repos salvos primeiro, depois spaces abertos sem repo", () => {
  const spaces = [
    { id: "s1", name: "agents", named: true, folder: REPOS[0], machine: "" },
    { id: "s2", name: "solto", named: false, folder: "/tmp/solto", machine: "" },
    { id: "s3", name: "sem pasta", named: false, folder: "", machine: "" },
  ];
  const targets = terminals.agentTargets([REPOS[0]], spaces);
  assert.deepEqual(targets.map((t) => t.name), ["agents", "solto"]);
  assert.equal(targets[0].open, true);
  assert.equal(targets[1].space, "s2");
});

test("shellPane: só shell parado no checkout certo", () => {
  const space = { tabs: [{ id: "t1" }, { id: "t2" }] };
  const panes = [
    { tab: "t1", terminal: true, program: { shell: true }, cwd: "/repo/wt" },
    { tab: "t2", terminal: true, program: { shell: false }, cwd: "/repo/wt" },
  ];
  assert.equal(projects.shellPane(panes, space, "/repo/wt", ["/repo"]).tab, "t1");
  assert.equal(projects.shellPane(panes, space, "/outro", ["/repo"]), null);
});

test("pool roda com teto de concorrência e não morre num item errado", async () => {
  const items = Array.from({ length: 9 }, (_, i) => i);
  let live = 0;
  let max = 0;
  const done = [];
  await projects.pool(items, 3, async (i) => {
    live++;
    max = Math.max(max, live);
    await new Promise((r) => setTimeout(r, 1));
    done.push(i);
    live--;
    if (i === 4) throw new Error("boom");
  });
  assert.ok(max <= 3, `concorrência estourou: ${max}`);
  assert.equal(done.length, 9);
});

test("colorOf é estável e dentro da paleta", () => {
  const palette = ["a", "b", "c"];
  assert.equal(projects.colorOf("/x", palette), projects.colorOf("/x", palette));
  assert.ok(palette.includes(projects.colorOf("/qualquer/coisa", palette)));
});

// Política de worktree da vault (wiki/concepts/rule-worktree-policy.md +
// herdr-spaces-tabs-naming.md): uma pasta ao lado do repo, `<repo>-<KEY>`, tab pelo número do
// ticket, base `master` no javabot e `homolog` na plataforma TS.
test("worktree: pasta irmã nomeada pelo ticket, tab pelo número", () => {
  assert.equal(projects.ticketOf("fix/PROJ-3509-secret-cleanup-on-close"), "PROJ-3509");
  assert.equal(projects.ticketOf("feat-major/PROJ-2927-knowledge-foundation"), "PROJ-2927");
  assert.equal(projects.ticketOf("2810"), null, "número solto não é ticket");
  assert.equal(projects.ticketOf("main"), null);
  assert.equal(projects.ticketOf(""), null);
  assert.equal(projects.ticketOf(null), null);

  assert.equal(projects.worktreeName("api", "feat/PROJ-2606"), "api-PROJ-2606");
  assert.equal(projects.worktreeName("api.v2", "chore/PROJ-3289-unify-ecc"), "api.v2-PROJ-3289");
  assert.equal(projects.worktreeName("chatbot", "2810"), "chatbot-2810", "sem ticket: o nome da branch");
  assert.equal(projects.worktreeName("api", "feat/Um Nome Solto"), "api-feat-um-nome-solto", "a branch inteira: feat/x e fix/x não colidem");

  assert.equal(projects.tabName("fix/PROJ-3019-handoff-reason"), "3019");
  assert.equal(projects.tabName("feat/PROJ-2927-knowledge-foundation"), "2927");
  assert.equal(projects.tabName("release/2.4.1"), "2-4-1", "sem ticket: slug da parte depois do prefixo");
  assert.equal(projects.tabName("feat/um-nome-bem-grande-aqui"), "um-nome-bem", "três palavras no máximo");
  assert.equal(projects.tabName("!!!"), "worktree");
});

test("worktree: base da branch segue a branch de homologação configurada", () => {
  assert.equal(projects.baseRef({ defaultBranch: "main", staging: "homolog" }), "origin/homolog", "com homologação no remoto");
  assert.equal(projects.baseRef({ defaultBranch: "master", staging: "homolog" }), "origin/master", "default master manda");
  assert.equal(projects.baseRef({ defaultBranch: "main", staging: "" }), "origin/main", "sem homologação: default do repo");
  assert.equal(projects.baseRef({ defaultBranch: "", staging: "" }), "HEAD", "repo sem origin/HEAD");
});

test("worktree: o que o CI recusa vem da configuração, não do código", () => {
  assert.equal(projects.branchProblem("feat/PROJ-1-2", []), "", "sem prefixo recusado, nada recusa");
  assert.equal(projects.branchProblem("feature/PROJ-1", []), "", "feature/ só é recusado se configurado");
  assert.match(projects.branchProblem("", []), /branch name/);
  assert.match(projects.branchProblem("feature/PROJ-1", ["feature/"]), /CI rejects feature\//, "CI enforce-branch rejeita feature/");
  assert.equal(projects.branchProblem("Feature/PROJ-1", ["feature/"]), projects.branchProblem("feature/PROJ-1", ["feature/"]), "caixa não escapa");
  assert.equal(projects.branchProblem("feat/PROJ-1", ["feature/"]), "", "prefixo diferente passa");
});

test("ticket: com HERDR_TICKET_PREFIX só essa chave conta", () => {
  assert.equal(projects.ticketOf("fix/PROJ-3509-x", "PROJ"), "PROJ-3509");
  assert.equal(projects.ticketOf("fix/OTHER-3509-x", "PROJ"), null, "outra chave não é ticket deste repo");
  assert.equal(projects.ticketOf("fix/OTHER-3509-x", ""), "OTHER-3509", "sem prefixo, qualquer CHAVE-123 vale");
});

test("worktree: o `git worktree add` da regra (pasta irmã, --no-track, base)", () => {
  const main = "/home/u/projects/work/api";
  const params = { main, root: "/home/u/projects/work", base: "origin/homolog", branch: "feat/PROJ-1385-login" };
  const novo = projects.worktreeAdd(params);
  assert.equal(novo.path, "/home/u/projects/work/api-PROJ-1385");
  assert.deepEqual(novo.args, ["worktree", "add", "--no-track", "-b", "feat/PROJ-1385-login",
    "/home/u/projects/work/api-PROJ-1385", "origin/homolog"]);

  const existente = projects.worktreeAdd({ ...params, exists: true });
  assert.deepEqual(existente.args, ["worktree", "add", novo.path, "feat/PROJ-1385-login"], "branch que já existe é checkado");
  assert.equal(projects.worktreeAdd({ main, root: "/home/u/projects/work", base: "", branch: "feat/PROJ-1" }).args.at(-1), "HEAD", "sem origin/HEAD: sai do HEAD");
  assert.equal(projects.worktreeAdd({ main: "/r/api.v2", root: "/r", base: "origin/main", branch: " chore/PROJ-9-x " }).path, "/r/api.v2-PROJ-9");
});

test("worktree remove: sem --force, git recusa worktree suja e a branch fica", () => {
  const root = mkdtempSync(join(tmpdir(), "wt-rm-"));
  const g = (args) => spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: root, encoding: "utf8" });
  const ok = (args) => { const r = g(args); assert.equal(r.status, 0, `${args[0]}: ${r.stderr}`); return r.stdout.trim(); };
  ok(["init", "-q", "-b", "main", "repo"]);
  ok(["-C", "repo", "commit", "-q", "--allow-empty", "-m", "init"]);
  const path = join(root, "repo-PROJ-7");
  ok(["-C", "repo", "worktree", "add", "-q", "--no-track", "-b", "feat/PROJ-7-x", path]);
  writeFileSync(join(path, "wip.txt"), "não commitado");
  assert.notEqual(g(["-C", "repo", ...projects.worktreeRemove(path)]).status, 0, "arquivo não rastreado: git recusa");
  assert.ok(existsSync(join(path, "wip.txt")), "nada apagado");
  rmSync(join(path, "wip.txt"));
  ok(["-C", "repo", ...projects.worktreeRemove(path)]);
  assert.ok(!existsSync(path), "worktree limpa: pasta apagada");
  assert.ok(ok(["-C", "repo", "branch", "--list", "feat/PROJ-7-x"]).includes("feat/PROJ-7-x"), "a branch fica");
  rmSync(root, { recursive: true, force: true });
});

test("worktree: os args rodam em git de verdade e deixam a branch sem upstream", () => {
  const root = mkdtempSync(join(tmpdir(), "wt-add-"));
  const g = (args) => spawnSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: root, encoding: "utf8" });
  const ok = (args) => { const r = g(args); assert.equal(r.status, 0, `${args[0]}: ${r.stderr}`); return r.stdout.trim(); };
  ok(["init", "-q", "-b", "main", "repo"]);
  ok(["init", "-q", "--bare", "bare.git"]);
  writeFileSync(join(root, "repo", "a.txt"), "1\n");
  ok(["-C", "repo", "add", "a.txt"]);
  ok(["-C", "repo", "commit", "-qm", "seed"]);
  ok(["-C", "repo", "remote", "add", "origin", "../bare.git"]);
  ok(["-C", "repo", "push", "-q", "origin", "HEAD:refs/heads/homolog"]);

  const params = { main: join(root, "repo"), root, base: "origin/homolog", branch: "feat/PROJ-42-do-thing" };
  const { path, args } = projects.worktreeAdd(params);
  ok(["-C", "repo", ...args]);
  assert.ok(existsSync(join(path, "a.txt")), "checkout criado na pasta irmã");
  assert.equal(path, join(root, "repo-PROJ-42"));
  assert.notEqual(g(["-C", path, "rev-parse", "--abbrev-ref", "@{upstream}"]).status, 0, "--no-track: sem upstream (vault, regra 1)");
  assert.equal(ok(["-C", path, "rev-parse", "--abbrev-ref", "HEAD"]), "feat/PROJ-42-do-thing");
  rmSync(root, { recursive: true, force: true });
});

test("worktree: a pasta irmã fica fora de qualquer outro repo", async () => {
  const root = mkdtempSync(join(tmpdir(), "wt-policy-"));
  mkdirSync(join(root, "monorepo/nested"), { recursive: true });
  const isRepo = (dir) => spawnSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd: dir }).status === 0;
  for (const d of ["monorepo", "monorepo/nested"]) {
    const r = spawnSync("git", ["init", "-q", d], { cwd: root });
    assert.equal(r.status, 0, r.stderr.toString());
  }
  assert.equal(await projects.firstOutsideRepo(`${root}/monorepo/nested`, isRepo), root, "repo dentro de repo: sobe");
  assert.equal(await projects.firstOutsideRepo(`${root}/monorepo`, isRepo), root);
  assert.equal(await projects.firstOutsideRepo("/a/b", () => false), "/a");
  rmSync(root, { recursive: true, force: true });
});

test("ink: nome do tab e args do programa a partir do caminho da nota", () => {
  const V = "/home/u/vault/wiki/tasks";
  assert.equal(projects.inkName(`${V}/spec-3509-secret-cleanup-on-close.md`), "spec-3509");
  assert.equal(projects.inkName(`${V}/triagem-3392-whatsapp-agent-reply-truncated.md`), "triagem-3392", "não é task/: vale o número");
  assert.equal(projects.inkName(`${V}/plan-2820-signal-reading-versions-nexo.md`), "plan-2820");
  assert.equal(projects.inkName(`${V}/task-pr-review-pitfalls-survey.md`), "pr-review", "sem número: duas palavras");
  assert.equal(projects.inkName(""), "ink");

  assert.deepEqual(projects.inkArgs(`${V}/spec-3509-secret-cleanup-on-close.md`), {
    name: "spec-3509", folder: `${V}`, argv: ["ink", `${V}/spec-3509-secret-cleanup-on-close.md`],
  });
});

// O bug: o split foca o pane novo, então no clique seguinte o foco é o ink antigo; dividir esse
// pane à direita e matar o antigo comia metade da largura a cada doc. O doc novo tem de nascer
// NO LUGAR do antigo (dividir para baixo e fechar o velho: o irmão herda o retângulo inteiro).
test("ink: doc novo ocupa o lugar do antigo em vez de encolher o painel", () => {
  const V = "/home/u/vault";
  const INK = "/home/u/.cargo/bin/ink";
  // O app embrulha o argv num launcher (bash -ic …) e o doc abre com --watch: o arquivo é o último.
  const doc = (address, file) => ({ address, argv: ["bash", "-ic", "exec", INK, "--watch", file] });
  const ctx = (over) => ({ ink: INK, ...over });
  const A = `${V}/wiki/tasks/spec-1-a.md`;

  // primeiro doc: nada para substituir, abre à direita do pane em foco
  assert.deepEqual(
    projects.docPlacement(ctx({ panes: [{ pane: "p1", terminal: "t1", tab: "tab1" }], terminals: [{ address: "t1", argv: ["bash"] }], focus: { pane: "p1", tab: "tab1" } })),
    { split: { pane: "p1", direction: "right" }, close: [], kill: [] },
  );

  // o caso do bug: o foco está no ink antigo → divide ELE para baixo e fecha ele
  const open = ctx({
    panes: [{ pane: "p1", terminal: "t1", tab: "tab1" }, { pane: "p2", terminal: "t2", tab: "tab1" }],
    terminals: [{ address: "t1", argv: ["bash"] }, doc("t2", A)],
  });
  assert.deepEqual(projects.docPlacement({ ...open, focus: { pane: "p2", tab: "tab1" } }),
    { split: { pane: "p2", direction: "down" }, close: ["p2"], kill: [] });

  // foco em outro pane da mesma aba: o painel do doc continua onde está
  assert.deepEqual(projects.docPlacement({ ...open, focus: { pane: "p1", tab: "tab1" } }),
    { split: { pane: "p2", direction: "down" }, close: ["p2"], kill: [] });

  // doc antigo em OUTRA aba: o novo abre na aba em foco e o velho some de lá
  assert.deepEqual(projects.docPlacement({ ...open, panes: [{ pane: "p1", terminal: "t1", tab: "tab1" }, { pane: "p2", terminal: "t2", tab: "tab9" }], focus: { pane: "p1", tab: "tab1" } }),
    { split: { pane: "p1", direction: "right" }, close: ["p2"], kill: [] });

  // doc de fora da vault (Ctrl-clique num .md de um repo, plano do Claude) também é painel de doc:
  // o ink só roda com arquivo num pane que nós abrimos, então a pasta não distingue nada.
  // Doc sem pane é encerrado pelo terminal.
  const outside = projects.docPlacement(ctx({
    panes: [{ pane: "p1", terminal: "t1", tab: "tab1" }, { pane: "p3", terminal: "t3", tab: "tab1" }],
    terminals: [{ address: "t1", argv: ["bash"] }, doc("t3", "/home/u/projects/x/README.md"), doc("t4", A)],
    focus: { pane: "p1", tab: "tab1" },
  }));
  assert.deepEqual(outside, { split: { pane: "p3", direction: "down" }, close: ["p3"], kill: ["t4"] });

  // ink sem arquivo (modo navegador) não é painel de doc
  const browser = projects.docPlacement(ctx({
    panes: [{ pane: "p1", terminal: "t1", tab: "tab1" }, { pane: "p5", terminal: "t5", tab: "tab1" }],
    terminals: [{ address: "t1", argv: ["bash"] }, { address: "t5", argv: ["bash", "-ic", "exec", INK] }],
    focus: { pane: "p1", tab: "tab1" },
  }));
  assert.deepEqual(browser, { split: { pane: "p1", direction: "right" }, close: [], kill: [] });
});

// Medido no clique real: um agente em api.v2 imprimiu `wiki/tasks/spec-3367-….md`, caminho
// relativo à VAULT, e o Herdr entregou { raw, path: null } (não resolve contra a cwd do terminal).
// O handler devolvia "pass" por não ter arquivo; agora resolve o relativo na cwd e na vault.
test("link .md: caminho que o Herdr não resolveu vira candidatos (cwd, depois vault)", () => {
  const H = "/home/u";
  const link = (raw, path = null, kind = "file") => ({ kind, raw, path });
  const CWD = "/home/u/projects/work/api.v2";

  assert.deepEqual(projects.docCandidates(link("x.md", "/a/x.md"), CWD, H, VAULT), ["/a/x.md"], "já resolvido pelo Herdr: vale");
  assert.deepEqual(projects.docCandidates(link("wiki/tasks/spec-1-a.md"), CWD, H, VAULT),
    [`${CWD}/wiki/tasks/spec-1-a.md`, `${VAULT}/wiki/tasks/spec-1-a.md`]);
  assert.deepEqual(projects.docCandidates(link("./wiki/x.md"), null, H, VAULT), [`${VAULT}/wiki/x.md`], "sem cwd: só a vault; ./ sai");
  assert.deepEqual(projects.docCandidates(link("wiki/x.md:42"), "/c", H, VAULT), ["/c/wiki/x.md", `${VAULT}/wiki/x.md`], "sufixo :linha sai");
  assert.deepEqual(projects.docCandidates(link("wiki/x.md#L5-L9"), "/c", H, VAULT), ["/c/wiki/x.md", `${VAULT}/wiki/x.md`], "âncora #L sai");
  assert.deepEqual(projects.docCandidates(link("~/notas/x.md"), CWD, H, VAULT), [`${H}/notas/x.md`]);
  assert.deepEqual(projects.docCandidates(link("/abs/x.md"), CWD, H, VAULT), ["/abs/x.md"]);
  assert.deepEqual(projects.docCandidates(link("wiki/x.png"), CWD, H, VAULT), [], "só .md");
  assert.deepEqual(projects.docCandidates(link("https://x/y.md", null, "url"), CWD, H, VAULT), [], "URL não é arquivo");
  assert.deepEqual(projects.docCandidates(link(undefined), CWD, H, VAULT), []);
});

// Relatado no uso: quando o Claude fecha a frase com `….md.` o Ctrl-clique não abre, com `….md,`
// abre. Na vírgula o Herdr tira a pontuação; o ponto pode fazer parte do nome, então ele fica no
// raw, e a regra `\.md$` do mod.json não casava (o handler nem era chamado). Regra e função têm de
// aceitar o mesmo: este teste amarra as duas.
test("link .md: pontuação colada no fim da frase não impede o clique (regra e candidatos)", () => {
  const rule = JSON.parse(readFileSync(join(mods, "projects/mod.json"), "utf8")).link_handlers[0];
  const re = new RegExp(rule.pattern.replace(/^\(\?i\)/, ""), "i"); // sem sintaxe só-Rust: o JS lê igual
  const H = "/home/u";
  const want = ["/c/wiki/x.md", `${VAULT}/wiki/x.md`];
  for (const raw of ["wiki/x.md.", "wiki/x.md,", "wiki/x.md).", "wiki/x.md:", "wiki/x.md;", "wiki/x.md!", "wiki/x.md?",
    "wiki/x.md**", "wiki/x.md`", "wiki/x.md'", 'wiki/x.md"', "wiki/x.md:42.", "wiki/x.md]"]) {
    assert.match(raw, re, `a regra do mod.json não casa ${raw}`);
    assert.deepEqual(projects.docCandidates({ kind: "file", raw, path: null }, "/c", H, VAULT), want, raw);
  }
  for (const raw of ["wiki/x.mdx", "wiki/x.md.bak", "wiki/x.markdown"]) assert.doesNotMatch(raw, re, `casou ${raw}`);
});

// "Rename" no clique direito de uma shell chama pane.rename, que grava p.name. A linha tem de
// mostrar esse nome, senão o rename acontece e a lista não muda (o label antigo só olhava a aba,
// o título do agente e o programa).
test("shells: nome dado ao pane vence; sem ele vale a aba, o título do agente e o programa", () => {
  const shell = { title: "user@host: ~/projects", name: null, program: { name: "Bash", key: "bash", shell: true } };
  const agent = { title: "✳ Revisando o PR 123", name: null, program: { name: "Claude", key: "claude", agent: true } };

  assert.equal(terminals.rowLabel(shell, undefined, false), "Bash", "título de shell (user@host) não diz nada");
  assert.equal(terminals.rowLabel({ ...shell, title: "~/projects/x" }, undefined, false), "Bash", "caminho também não");
  assert.equal(terminals.rowLabel(agent, undefined, true), "Revisando o PR 123", "agente: o título limpo");
  assert.equal(terminals.rowLabel(agent, undefined, false), "Claude", "sem ser agente não usa o título");
  assert.equal(terminals.rowLabel(shell, { named: true, name: "api" }, false), "api", "aba com nome");
  assert.equal(terminals.rowLabel(shell, { named: false, name: "1" }, false), "Bash", "aba só com número não conta");

  assert.equal(terminals.rowLabel({ ...shell, name: "deploy" }, { named: true, name: "api" }, false), "deploy", "o pane vence a aba");
  assert.equal(terminals.rowLabel({ ...agent, name: "revisor" }, undefined, true), "revisor", "o pane vence o título do agente");
  assert.equal(terminals.rowLabel({ ...shell, name: "" }, undefined, false), "Bash", "nome vazio = sem nome");
  assert.equal(terminals.rowLabel({ title: "", name: null, program: null }, undefined, false), "Shell");
});
