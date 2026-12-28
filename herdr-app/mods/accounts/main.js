// accounts: the account new agent sessions start in, at the bottom of the sidebar (layout `dev`). A
// click opens the picker, this same mod as a popup (props().overlay): a tab per agent (its icon), that
// agent's accounts, and "Adicionar conta", which runs the agent's own sign-in in a new tab.
// Picking one only changes the next sessions: shared("accounts.selected") is read by whoever starts an
// agent (terminals-list, projects, new-menu-dev) and by the quota (status-usage). Open ones stay in
// their account. Credentials never come through here: bin/herdr-account only prints who the accounts are.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import {
  exec, home, spaces, run, theme, shared, setShared, openOverlay, closeOverlay, props, layout, checking, notify,
} from "herdr";
import { AGENTS, parseAccounts, currentOf, selectionOf, labelOf } from "./lib.js";

const REFRESH_MS = 60 * 1000; // a /login or /logout made in a terminal shows up by then
const ROW = 46;
const ICON = (name) => `mods/workspace-chrome/${name}.svg`;
const command = ([name, ...args]) => [`${home()}/.local/bin/${name}`, ...args];

const known = () => shared("accounts.known") ?? {};
const selected = () => shared("accounts.selected") ?? {};
const current = (agent) => currentOf(known()[agent.id], selected()[agent.id]);
const pick = (agent, account) => setShared("accounts.selected", {
  ...selected(), ...Object.fromEntries(agent.runs.map((command) => [command, selectionOf(account)])),
});
const accountLabel = (agent) => { const a = current(agent); return a ? labelOf(a) : "…"; };

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

const agentIcon = (agent, size, color) => (agent.tint
  ? svg(agent.icon).size(size).flex_none().text_color(color)
  : image(agent.icon).w(size).h(size).flex_none());

// Reads an agent's accounts again. Setting a shared value redraws every mod, so only when it changed.
async function reload(agent) {
  const [cmd, ...args] = command(agent.list);
  const r = await exec(cmd, args);
  const accounts = r.code === 0 ? parseAccounts(r.stdout) : null;
  if (!accounts) throw new Error(`${agent.name}: ${r.stderr?.trim() || `rc ${r.code}`}`);
  const was = selected()[agent.id];
  const email = known()[agent.id]?.find((a) => a.id === was?.id)?.email;
  if (JSON.stringify(accounts) !== JSON.stringify(known()[agent.id])) setShared("accounts.known", { ...known(), [agent.id]: accounts });
  if (!was || accounts.some((a) => a.id === was.id)) return;
  pick(agent, accounts[0]); // signed out or removed: say so, or the next sessions change account unnoticed
  notify({
    title: `Conta do ${agent.name} mudou`, level: "warning",
    body: `${email || "A conta escolhida"} saiu da lista. As próximas sessões abrem em ${accounts[0].email || "uma conta sem login"}.`,
  });
}

// The sign-in is local, so its tab never goes to a space of another machine.
function addAccount(agent) {
  const args = { folder: home(), argv: command(agent.add), name: `Conta ${agent.name}` };
  const active = spaces().find((s) => s.active);
  if (active && !active.machine) run("tab.new", args);
  else run("space.new", { ...args, machine: "" });
  if (find(layout(), "work-main")) run("layout.select", { stack: "work-main", child: "term" });
}

export default class Accounts extends View {
  init(_props, cx) {
    this.error = null;
    this.tab = AGENTS[0].id;
    if (props()?.overlay || checking()) return;
    this.refresh(cx);
    cx.timer.every(REFRESH_MS, (cx) => this.refresh(cx));
  }

  refresh(cx, then) {
    cx.spawn(async (cx) => {
      const failed = [];
      for (const agent of AGENTS) await reload(agent).catch((e) => failed.push(String(e?.message ?? e)));
      this.error = failed.length ? failed.join("\n") : null;
      then?.();
      cx.notify();
    });
  }

  // Reads the accounts first: the popup's height is set when it opens, and one may have just signed in.
  open(cx) {
    this.refresh(cx, () => {
      if (this.error) notify({ title: "Contas indisponíveis", body: this.error });
      if (!AGENTS.some((a) => known()[a.id])) return;
      const most = Math.max(...AGENTS.map((a) => known()[a.id]?.length ?? 0));
      openOverlay({ mod: "accounts", kind: "popup", width: 268, height: 40 + Math.min(6, most) * ROW + 47 });
    });
  }

  picker(t) {
    const agent = AGENTS.find((a) => a.id === this.tab) ?? AGENTS[0];
    const on = current(agent)?.id;
    const close = () => closeOverlay(props().overlay);
    const tab = (a) => h_flex().id(`tab-${a.id}`).size(28).rounded(7).items_center().justify_center().cursor_pointer().tooltip(a.name)
      .when(a.id === agent.id, (el) => el.bg(t.selected)).hover((el) => el.bg(t.hover))
      .on_click((_e, cx) => { this.tab = a.id; cx.notify(); })
      .child(agentIcon(a, 16, t.foreground));
    const row = (a) => h_flex().id(`account-${a.id}`).h(ROW).flex_none().px(8).gap(9).rounded(7).items_center().cursor_pointer()
      .hover((el) => el.bg(t.hover)).on_click(() => { pick(agent, a); close(); })
      .child(v_flex().flex_1().min_w(0)
        .child(div().truncate().text_color(t.foreground).child(labelOf(a)))
        .when(Boolean(a.email && a.name), (el) => el.child(div().truncate().text_size(11.5).text_color(t.dim).child(a.name))))
      .when(a.id === on, (el) => el.child(svg(ICON("check")).size(14).flex_none().text_color(t.foreground)));
    return v_flex().size_full().bg(t.popover).text_size(12.8)
      .child(h_flex().h(40).flex_none().px(6).gap(4).items_center().border_b(1).border_color(t.border).children(AGENTS.map(tab)))
      .child(v_flex().id("account-list").flex_1().min_h(0).px(5).overflow_y_scrollbar().children((known()[agent.id] ?? []).map(row)))
      .child(div().flex_none().p(5).border_t(1).border_color(t.border)
        .child(h_flex().id("account-add").h(34).px(8).gap(9).rounded(7).items_center().cursor_pointer().text_color(t.muted)
          .hover((el) => el.bg(t.hover).text_color(t.foreground)).on_click(() => { addAccount(agent); close(); })
          .child(svg(ICON("plus")).size(14).flex_none())
          .child("Adicionar conta")));
  }

  render() {
    const t = theme();
    if (props()?.overlay) return this.picker(t);
    const collapsed = narrow();
    // Closed, it says who the first agent runs as; the tooltip says it for each one.
    const agent = AGENTS[0];
    const account = current(agent);
    const label = account ? labelOf(account) : this.error ? "Contas indisponíveis" : "…";
    return v_flex().size_full().bg(t.chrome).border_t(1).border_color(t.border).px(8).pt(5).text_size(13)
      .when(collapsed, (el) => el.px(0).items_center())
      .child(h_flex().id("account").h(30).px(8).gap(9).items_center().rounded(8).cursor_pointer()
        .text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(this.error ?? [...AGENTS.map((a) => `${a.name}: ${accountLabel(a)}`), "Vale para as próximas sessões"].join("\n"))
        .when(collapsed, (el) => el.w(32).px(0).justify_center())
        .on_click((_e, cx) => this.open(cx))
        .child(agentIcon(agent, 14, t.foreground))
        .when(!collapsed, (el) => el.child(div().flex_1().min_w(0).truncate().child(label))
          .child(svg(ICON("chevron-down")).size(12).flex_none().text_color(t.dim))));
  }
}
