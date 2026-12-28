// terminals-list ("Shells"): every terminal open in Herdr (shells and agents), wherever its space is,
// with the folder and branch it's in now. The Claude and Pi buttons drop down the spaces (saved repos
// and open spaces) and open that agent in a new tab of the chosen one; >_ opens a shell in the shown
// space. Clicking one shows it in the middle of the window (layout `dev`: work-main → term). Agents keep
// what the shipped `agents` list gives them: status, pins, sub-agents in a tree.
// Opened with props { sortMenu: true } it is the sort menu, with props { agentMenu } the space picker,
// with props { shellMenu } a row's right-click menu (Rename…); all popups.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, openOverlay,
  closeOverlay, props, window, layout, home, nextCommand, checking,
} from "herdr";
import { baseName, ownerOf, rowLabel, RANK, kidStatus, duration, placeOf, spaceOf, agentTargets, withAccount } from "./lib.js";
import { ENV } from "./config.js"; // HERDR_WORKSPACE_DIR: tools/herdr/.env

const CONFIRM_MS = 3000; // a close asks again for this long
const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
const SORTS = [
  { id: "priority", label: "Priority", icon: "clock" },
  { id: "project", label: "By space", icon: "layers" },
  { id: "opened", label: "Opening order", icon: "terminal" },
];
const sortOf = () => SORTS.find((s) => s.id === shared("terminals.sort")) ?? SORTS[0];

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

function showTerminalArea() {
  if (find(layout(), "work-main")) run("layout.select", { stack: "work-main", child: "term" });
}

// The account picked in the sidebar's footer (mod accounts) goes in front of the agent's argv.
const forAccount = (argv, machine = "") => withAccount(argv, shared("accounts.selected"), machine);

const AGENTS = {
  claude: { name: "Claude", argv: ["claude"], icon: "icons/claude.svg", tint: false },
  pi: { name: "Pi", argv: ["pi"], icon: "icons/pi.svg", tint: true },
};

// A new tab in `folder`, inside the space of `repo` (created, named after the repo, if missing).
// Same as projects.
function openIn(repo, folder, argv) {
  const space = spaceOf(spaces(), repo);
  const args = argv ? { folder, argv: forAccount(argv) } : { folder };
  if (space) run("tab.new", { ...args, space: space.id });
  else run("space.new", { ...args, name: baseName(repo), machine: "" });
  showTerminalArea();
}

// A new tab in the shown space (its own folder), so it stays with that project's tabs.
function openHere(fallback, argv) {
  const active = spaces().find((s) => s.active);
  const args = argv ? { argv: forAccount(argv, active?.machine) } : {};
  if (active) run("tab.new", args);
  else run("space.new", { ...args, folder: fallback, machine: "" });
  showTerminalArea();
}

const savedRepos = () => (Array.isArray(shared("projects.repos")) ? shared("projects.repos") : [])
  .map((r) => r?.path).filter((p) => typeof p === "string");

function icon(p, size, color) {
  if (!p?.icon) return null;
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

export default class TerminalsList extends View {
  init(_props, cx) {
    if (props()?.sortMenu || props()?.agentMenu || props()?.shellMenu) return;
    this.workspace = ENV.workspaceDir || `${home()}/projects`; // HERDR_WORKSPACE_DIR, senão ~/projects
    this.folded = new Set();
    this.hovered = null;
    this.closing = null; // { pane, until }: the × asked once
    if (checking()) return;
    cx.timer.every(30000, (cx) => cx.notify()); // durations
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "new") openHere(this.workspace);
        else if (c === "claude") openHere(this.workspace, AGENTS.claude.argv);
        else if (c === "pi") openHere(this.workspace, AGENTS.pi.argv);
        cx.notify();
      }
    });
  }

  sortMenu(t) {
    const on = sortOf().id;
    return v_flex().w_full().p(5).bg(t.popover).text_size(12.8)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child("Sort shells"))
      .children(SORTS.map((s) => h_flex().id(`sort-${s.id}`).h(31).px(8).gap(9).rounded(7).items_center()
        .text_color(t.foreground).hover((el) => el.bg(t.hover))
        .on_click(() => { setShared("terminals.sort", s.id); closeOverlay(props().overlay); })
        .child(svg(ICON(s.icon)).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().child(s.label))
        .when(s.id === on, (el) => el.child(svg(ICON("check")).size(14).flex_none().text_color(t.foreground)))));
  }

  // The space picker of an agent button: saved repos and open spaces, a dot on the open ones.
  agentMenu(t) {
    const agent = AGENTS[props().agentMenu] ?? AGENTS.claude;
    const list = agentTargets(savedRepos(), spaces());
    const pick = (x) => {
      if (x.space) {
        run("tab.new", { space: x.space, folder: x.folder, argv: forAccount(agent.argv) });
        showTerminalArea();
      } else openIn(x.repo, x.folder, agent.argv);
      closeOverlay(props().overlay);
    };
    return v_flex().id("agent-menu").w_full().h_full().p(5).bg(t.popover).text_size(12.8).overflow_y_scrollbar()
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).child(`New ${agent.name} in…`))
      .when(!list.length, (el) => el.child(div().px(8).py(6).text_color(t.dim).child("No spaces yet.")))
      .children(list.map((x, i) => h_flex().id(`agent-${i}`).h(30).px(8).gap(9).rounded(7).items_center()
        .text_color(t.foreground).cursor_pointer().hover((el) => el.bg(t.hover)).tooltip(x.folder)
        .on_click(() => pick(x))
        .child(svg(ICON("layers")).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(x.name))
        .when(x.open, (el) => el.child(div().size(6).flex_none().rounded(3).bg(t.accent).tooltip("Open space")))));
  }

  // A row's right-click menu. pane.rename with no name asks the person (the app's own prompt); an
  // empty name puts the pane back to unnamed, which is what Reset name does.
  shellMenu(t) {
    const m = props().shellMenu;
    const item = (id, label, icon, action) => h_flex().id(id).h(30).px(8).gap(9).rounded(7).items_center()
      .text_color(t.foreground).cursor_pointer().hover((el) => el.bg(t.hover))
      .on_click(() => { action(); closeOverlay(props().overlay); })
      .child(svg(ICON(icon)).size(14).flex_none().text_color(t.muted))
      .child(div().flex_1().truncate().child(label));
    return v_flex().id("shell-menu").w_full().p(5).bg(t.popover).text_size(12.8)
      .child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(m.label))
      .child(item("shell-rename", "Rename…", "square-pen", () => run("pane.rename", { pane: m.pane })))
      .when(m.named, (el) => el.child(item("shell-unname", "Reset name", "x", () => run("pane.rename", { pane: m.pane, name: "" }))));
  }

  // The popup opens at the pointer; its height is the header plus a 30px row per item.
  openMenu(r, label) {
    const named = Boolean(r.p.name);
    openOverlay({ mod: "terminals-list", kind: "popup", width: 200, height: 40 + 30 * (named ? 2 : 1), props: { shellMenu: { pane: r.p.pane, label, named } } });
  }

  // Live sub-agents of `addr`, depth first, with the tree lines in front of each.
  tree(all, addr, lead = []) {
    const kids = all.filter((k) => k.parent === addr && k.state === "live");
    return kids.flatMap((k, i) => {
      const last = i === kids.length - 1;
      return [{ t: k, lines: [...lead, last ? "└" : "├"] }, ...this.tree(all, k.address, [...lead, last ? "" : "│"])];
    });
  }

  status(t, status, compact = false) {
    if (status === "working") return svg(ICON("spinner")).size(12).mx(1).flex_none().text_color(t.working).spin(900);
    if (status === "blocked" && compact) return div().size(14).flex_none().rounded(4).bg(t.blocked + "26").text_size(10.5).font_bold().text_color(t.blocked).flex().items_center().justify_center().child("!");
    if (status === "blocked") return div().flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
    if (status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(t.idle ?? t.dim);
    if (status === "done") return div().size(7).mx(3).flex_none().rounded(4).bg(t.done);
    return null;
  }

  // Two clicks, like closing a shell: the first asks, the second (within CONFIRM_MS) ends the worker.
  kidAsk(addr) {
    const asked = this.kidAsked?.[addr] ?? 0;
    if (Date.now() - asked < CONFIRM_MS) {
      this.kidAsked = { ...this.kidAsked, [addr]: 0 };
      return true;
    }
    this.kidAsked = { ...this.kidAsked, [addr]: Date.now() };
    return false;
  }

  subRow(t, s, listed, shown, now) {
    const k = s.t;
    const on = k.address === shown;
    const pic = icon(k.program, 14, t.foreground);
    // A sub-agent without a pane (a worker) ends from its row here: the peek's ✕ only closes the
    // overlay, `keep` only gives it a tab, and nothing else ends it short of the parent or `hc kill`.
    const leaf = !panes().some((p) => p.terminal === k.address);
    const asking = now - (this.kidAsked?.[k.address] ?? -CONFIRM_MS) < CONFIRM_MS;
    return h_flex().id(`sub-${k.address}`).pl(39).pr(8).rounded(8).h(26).flex_none().items_center().text_size(12.5).cursor_pointer()
      .when(on, (el) => el.bg(t.raised)).hover((el) => el.bg(t.hover))
      .on_hover((over, cx) => {
        if (over) this.hovered = `kid-${k.address}`;
        else if (this.hovered === `kid-${k.address}`) this.hovered = null;
        cx.notify();
      })
      .on_click(() => (listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : run("terminal.peek", { terminal: k.address })))
      .children(s.lines.map((l) => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), (el) => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", (el) => el.border_b(1.5).rounded_bl(6))))
      .when(Boolean(pic), (el) => el.child(div().mr(8).child(pic)))
      .child(div().flex_1().truncate().text_color(on ? t.foreground : t.muted).child(k.name || k.template || k.program?.name || k.address))
      .when(leaf && (asking || this.hovered === `kid-${k.address}`), (el) => el.child(
        div().id(`kid-close-${k.address}`).flex_none().px(asking ? 5 : 2).h(18).flex().items_center().rounded(4).text_size(10.5)
          .text_color(asking ? t.blocked : t.dim)
          .when(asking, (e) => e.bg((t.blocked ?? t.muted) + "26"))
          .hover((s) => s.bg(t.hover).text_color(t.foreground))
          .tooltip(asking ? "Click again to end it" : "End this sub-agent")
          .on_click((_e, cx) => {
            cx.stop_propagation();
            if (!this.kidAsk(k.address)) return cx.notify();
            run("terminal.kill", { terminal: k.address });
          })
          .child(asking ? "end?" : svg(ICON("x")).size(12))))
      .child(this.status(t, kidStatus(k, listed)) ?? div());
  }

  closeButton(t, r) {
    const asking = this.closing?.pane === r.p.pane && Date.now() < this.closing.until;
    const risky = r.agent && r.status !== "idle" && r.status !== "done";
    return div().id(`close-${r.p.pane}`).flex_none().px(asking ? 5 : 2).h(18).flex().items_center().rounded(4).text_size(10.5)
      .text_color(asking ? t.blocked : t.dim).when(asking, (el) => el.bg(t.blocked + "26"))
      .cursor_pointer().hover((s) => s.bg(t.hover).text_color(asking ? t.blocked : t.foreground))
      .tooltip(asking ? "Click again to close" : "Close this shell")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        if (risky && !asking) {
          this.closing = { pane: r.p.pane, until: Date.now() + CONFIRM_MS };
        } else {
          this.closing = null;
          this.hovered = null;
          run("pane.close", { pane: r.p.pane });
        }
        cx.notify();
      })
      .child(asking ? "close?" : svg(ICON("x")).size(12));
  }

  pinButton(t, r) {
    return div().id(`pin-${r.p.pane}`).flex_none().p(2).rounded(4).text_color(t.dim).cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(r.pinned ? "Unpin" : "Pin to top")
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("terminal.pin", { terminal: r.address, pinned: !r.pinned });
        this.hovered = null;
        cx.notify();
      })
      .child(svg(ICON(r.pinned ? "pin-off" : "pin")).size(13));
  }

  row(t, r, i, ctx) {
    const { tabs, here, termShown, subs, now } = ctx;
    const on = here === r.p.pane && termShown;
    const name = rowLabel(r.p, tabs.get(r.p.tab), r.agent);
    const place = placeOf(r.p.cwd, r.p.branch, ctx.home, ctx.checkouts);
    const pic = icon(r.p.program, 16, t.foreground) ?? svg(ICON("terminal")).size(15).flex_none().text_color(t.dim);
    const hovered = this.hovered === r.p.pane;
    const quiet = r.agent ? r.status === "idle" && !on : !r.running;
    const go = () => { run("pane.focus", { pane: r.p.pane }); showTerminalArea(); };
    const menu = () => this.openMenu(r, name);
    if (ctx.collapsed) {
      return h_flex().id(`term-${r.p.pane}`).h(26).px(8).flex_none().items_center().gap(4).rounded(6)
        .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click(go).on_mouse_down("right", menu)
        .child(div().flex_1().min_w(0).text_right().text_color(t.muted).child(String(i + 1)))
        .child(h_flex().w(14).flex_none().items_center().justify_center().child(this.status(t, r.status, true) ?? div()));
    }
    const folded = this.folded.has(r.p.pane);
    return h_flex().id(`term-${r.p.pane}`).px(8).h(30).flex_none().rounded(8).items_center().gap(8).cursor_pointer()
      .when(on, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
      .tooltip([r.p.cwd, r.p.branch].filter(Boolean).join("\n") || name)
      .on_hover((over, cx) => {
        if (over) this.hovered = r.p.pane;
        else if (this.hovered === r.p.pane) this.hovered = null;
        cx.notify();
      })
      .on_click(go)
      .on_mouse_down("right", menu)
      .child(div().id(`fold-${r.p.pane}`).flex_none()
        .when(subs.length > 0, (el) => el.on_click((_e, cx) => {
          cx.stop_propagation();
          this.folded = new Set(folded ? [...this.folded].filter((p) => p !== r.p.pane) : [...this.folded, r.p.pane]);
          cx.notify();
        }))
        .child(pic))
      .child(h_flex().flex_1().min_w(0).gap(6).items_center()
        .child(div().min_w(0).max_w(150).truncate().text_color(quiet ? t.muted : t.foreground).child(name))
        .when(Boolean(place), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(place))))
      .when(subs.length > 0 && folded, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(`+${subs.length}`)))
      .when(hovered && r.agent, (el) => el.child(this.pinButton(t, r)))
      .when(hovered, (el) => el.child(this.closeButton(t, r)))
      .when(!hovered && r.agent && Boolean(r.since), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim).child(duration(now - r.since))))
      .child(this.status(t, r.status, ctx.byPriority && !r.pinned) ?? div());
  }

  // Every terminal pane, merged with what agents() knows about it.
  rows(all) {
    const byPane = new Map(agents().map((a) => [a.pane, a]));
    const ps = panes().filter((p) => p.terminal);
    return ps.map((p, order) => {
      const a = byPane.get(p.pane);
      return {
        p, order, agent: Boolean(a), address: a?.address ?? p.terminal, status: a?.status ?? null,
        pinned: Boolean(a?.pinned), seq: a?.seq ?? 0, since: 0,
        running: !(p.program?.shell || p.program?.agent),
        kids: a ? this.tree(all, a.address) : [],
      };
    });
  }

  header(t, sort) {
    const button = (id, child, tip, action) => div().id(id).size(24).flex_none().flex().items_center().justify_center().rounded(6)
      .text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(tip).on_click(action).child(child);
    return h_flex().px(16).pr(8).h(41).pt(12).pb(5).flex_none().items_center().gap(2)
      .child(div().flex_1().text_size(11.5).font_medium().text_color(t.dim).child("Shells"))
      .child(button("term-sort", svg(ICON(sort.icon)).size(14), `Sort: ${sort.label}`,
        () => openOverlay({ mod: "terminals-list", kind: "popup", width: 210, height: 150, props: { sortMenu: true } })))
      .children(Object.entries(AGENTS).map(([key, a]) => {
        const pic = a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14);
        // Popup height: header, rows of 30, padding; long lists scroll past 420.
        const height = Math.min(420, 44 + 30 * Math.max(1, agentTargets(savedRepos(), spaces()).length));
        return button(`term-${key}`, pic, `New ${a.name} in a space…`,
          () => openOverlay({ mod: "terminals-list", kind: "popup", width: 240, height, props: { agentMenu: key } }));
      }))
      .child(button("term-new", svg(ICON("terminal")).size(15), "New shell in this space (ctrl-alt-t)", () => openHere(this.workspace)));
  }

  // When each pane's status last changed, so a row can say for how long (done and idle count as one).
  track(rows, now) {
    const prev = this.lastStatus ?? {};
    const changed = { ...(this.changedAt ?? {}) };
    const last = {};
    for (const r of rows) {
      const s = r.status === "done" ? "idle" : r.status;
      last[r.p.pane] = s;
      if (prev[r.p.pane] !== s) changed[r.p.pane] = now;
    }
    this.lastStatus = last;
    this.changedAt = changed;
  }

  render() {
    const t = theme();
    if (props()?.sortMenu) return this.sortMenu(t);
    if (props()?.agentMenu) return this.agentMenu(t);
    if (props()?.shellMenu) return this.shellMenu(t);
    const collapsed = narrow();
    const sort = sortOf();
    const byPriority = sort.id === "priority";
    const now = Date.now();
    const all = terminals();
    const listed = new Map(agents().map((a) => [a.address, a.status]));
    let list = this.rows(all);
    this.track(list, now);
    list = list.map((r) => ({ ...r, since: r.agent ? this.changedAt[r.p.pane] ?? 0 : 0 }));
    // A kept sub-agent (one with its own pane) shows in its parent's tree, not twice.
    const nested = new Set(collapsed ? [] : list.flatMap((r) => r.kids.map((k) => k.t.address)));
    list = list.filter((r) => r.pinned || !nested.has(r.address));
    const checkouts = Array.isArray(shared("projects.checkouts")) ? shared("projects.checkouts") : [];
    const projectOf = (r) => {
      const owner = r.p.cwd ? ownerOf(r.p.cwd, checkouts) : null;
      return owner ? baseName(owner) : "Other";
    };
    const urgency = (r) => Math.max(RANK[r.status] ?? 0, ...r.kids.map((k) => RANK[kidStatus(k.t, listed)] ?? 0));
    if (byPriority) list = [...list].sort((x, y) => urgency(y) - urgency(x) || (y.since - x.since) || (y.seq - x.seq) || (x.order - y.order));
    if (sort.id === "project") list = [...list].sort((x, y) => projectOf(x).localeCompare(projectOf(y)) || (x.order - y.order));
    list = [...list.filter((r) => r.pinned), ...list.filter((r) => !r.pinned)];
    setAgentOrder(list.filter((r) => r.agent).map((r) => r.address));

    const tabs = new Map(spaces().flatMap((s) => s.tabs).map((tab) => [tab.id, tab]));
    const ctx = {
      tabs, here: focused()?.pane, termShown: (find(layout(), "work-main")?.active ?? "term") === "term",
      now, collapsed, byPriority, home: home(), checkouts,
    };
    const draw = (r, i) => {
      const subs = collapsed ? [] : r.kids;
      const head = this.row(t, r, i, { ...ctx, subs });
      if (this.folded.has(r.p.pane)) return [head];
      return [head, ...subs.map((s) => this.subRow(t, s, listed, focused()?.agent, now))];
    };
    const groupHeader = (label) => div().px(8).pt(8).h(26).flex_none().text_size(11).font_medium().text_color(t.dim).truncate().child(label);
    let rows;
    if (collapsed || sort.id !== "project") {
      rows = list.flatMap(draw);
    } else {
      let lastGroup = null;
      rows = list.flatMap((r, i) => {
        const g = r.pinned ? "Pinned" : projectOf(r);
        const head = g !== lastGroup ? [groupHeader(g)] : [];
        lastGroup = g;
        return [...head, ...draw(r, i)];
      });
    }

    return v_flex().size_full().min_h(0).bg(t.chrome).border_t(1).border_color(t.border).text_size(13)
      .when(!collapsed, (el) => el.child(this.header(t, sort)))
      .when(list.length === 0 && !collapsed, (el) => el.child(div().px(16).text_size(12).text_color(t.dim)
        .child("No shells open. Use >_ to open one in this space.")))
      .child(v_flex().id("term-list").flex_1().min_h(0).px(collapsed ? 0 : 8).pb(8).overflow_y_scrollbar().children(rows))
      .when(collapsed, (el) => el.child(h_flex().h(28).items_center().justify_center()
        .child(div().id("collapse").text_size(13).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click(toggleSidebar).child("»"))));
  }
}
