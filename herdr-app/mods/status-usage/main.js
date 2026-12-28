import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, exec, home, readTextFile, props, shared } from "herdr";

// The usage endpoints are rate limited; five minutes is fresh enough for a status bar.
const REFRESH_MS = 5 * 60 * 1000;

// tint: drawn in the text color (as the app's program table says for each icon).
const PROVIDERS = {
  claude: { name: "Claude", icon: "icons/claude.svg", tint: false },
  opencode: { name: "GO", icon: "icons/opencode.svg", tint: true },
  codex: { name: "Codex", icon: "icons/codex.svg", tint: false },
};

// Folder of the account picked in the sidebar's footer (mod accounts) for that agent; "" is the main one.
const accountHome = (agent) => shared("accounts.selected")?.[agent]?.home || "";

// Normalized usage: { windows: [{ label, used, resetsAt (ms) }] } or { error }.
async function claudeUsage() {
  const account = accountHome("claude");
  let raw = null;
  // macOS keeps Claude Code's OAuth credentials in the keychain; Linux in a file. The keychain entry
  // of an added account has no documented name: there it reads as not logged in.
  const r = account ? null : await exec("security", ["find-generic-password", "-s", "Claude Code-credentials", "-w"]).catch(() => null);
  if (r && r.code === 0) raw = r.stdout.trim();
  else raw = await readTextFile(`${account || `${home()}/.claude`}/.credentials.json`);
  const token = raw && JSON.parse(raw)?.claudeAiOauth?.accessToken;
  if (!token) return { error: "not logged in" };
  const res = await fetch("https://api.anthropic.com/api/oauth/usage", {
    headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20" },
  });
  if (!res.ok) return { error: `HTTP ${res.status}` };
  const d = await res.json();
  const win = (label, w) => w && { label, used: w.utilization, resetsAt: Date.parse(w.resets_at) };
  return { windows: [win("5h", d.five_hour), win("wk", d.seven_day)].filter(Boolean) };
}

// OpenCode Go meters are available directly from the inference API with the Go key (no Console sign-in
// needed, unlike `opencode api GET /api/experimental/usage/limits`, which returns null without one).
// A key saved in opencode's db wins over the picked account there, so it does here too.
async function opencodeUsage() {
  const account = accountHome("opencode") || `${home()}/.local/share/herdr-devflow/accounts/opencode-go/main`;
  const r = await exec("python3", ["-c", `import sqlite3,json;print(json.loads(list(sqlite3.connect('file:${home()}/.local/share/opencode/opencode.db?mode=ro',uri=True).execute("select value from credential where integration_id='opencode-go' and active=1"))[0][0])['key'])`]).catch(() => null);
  const key = (r && r.code === 0 ? r.stdout : await readTextFile(`${account}/key`) ?? "").trim();
  if (!key) return { error: "sem conta do OpenCode Go" };
  const res = await fetch("https://opencode.ai/inference/go/v1/usage", {
    headers: { Authorization: `Bearer ${key}`, "User-Agent": "herdr-status-usage/1.0" },
  });
  if (!res.ok) return { error: `HTTP ${res.status}` };
  const d = (await res.json()).usage ?? {};
  const win = (label, m) => m && { label, used: m.percent, resetsAt: Date.parse(m.resetsAt) };
  const windows = [win("5h", d.rolling), win("wk", d.weekly), win("mo", d.monthly)].filter(Boolean);
  return windows.length ? { windows } : { error: "resposta sem medidores" };
}

async function codexUsage() {
  const raw = await readTextFile(`${accountHome("codex") || `${home()}/.codex`}/auth.json`);
  const tokens = raw && JSON.parse(raw)?.tokens;
  if (!tokens?.access_token) return { error: "not logged in" };
  const res = await fetch("https://chatgpt.com/backend-api/wham/usage", {
    headers: { Authorization: `Bearer ${tokens.access_token}`, "ChatGPT-Account-Id": tokens.account_id ?? "" },
  });
  if (!res.ok) return { error: `HTTP ${res.status}` };
  const d = await res.json();
  const win = (label, w) => w && { label, used: w.used_percent, resetsAt: w.reset_at * 1000 };
  const rl = d.rate_limit ?? {};
  return { windows: [win("5h", rl.primary_window), win("wk", rl.secondary_window)].filter(Boolean) };
}

function untilText(ms) {
  const mins = Math.max(0, Math.round((ms - Date.now()) / 60000));
  if (mins >= 1440) return `${Math.floor(mins / 1440)}d${Math.floor((mins % 1440) / 60)}h`;
  if (mins >= 60) return `${Math.floor(mins / 60)}h${mins % 60}m`;
  return `${mins}m`;
}

export default class WorkspaceStatus extends View {
  init(_props, cx) {
    this.usage = {};
    this.accounts = {}; // provider → account folder its quota was asked for
    // A layout can pick which quotas the bar shows: props { providers: ["claude", "opencode"] }.
    const picked = props()?.providers;
    this.providers = Array.isArray(picked) ? picked.filter((k) => PROVIDERS[k]) : Object.keys(PROVIDERS);
    this.refresh(cx);
    cx.timer.every(REFRESH_MS, (cx) => this.refresh(cx));
  }

  refresh(cx, wanted = this.providers) {
    const load = (key, fn) => {
      const account = this.accounts[key] = accountHome(key);
      cx.spawn(async (cx) => {
        const usage = await fn().catch((e) => ({ error: String(e?.message ?? e) }));
        if (account !== this.accounts[key]) return; // the account changed meanwhile
        this.usage[key] = usage;
        cx.notify();
      });
    };
    const fns = { claude: claudeUsage, opencode: opencodeUsage, codex: codexUsage };
    for (const key of wanted) load(key, fns[key]);
  }

  // The palette key as actually bound, not a hardcoded one; without a
  // binding the hint stays useful ("commands") instead of lying.
  hint(t) {
    const mac = window()?.platform === "macos";
    const mod = { cmd: mac ? "⌘" : "Ctrl+", ctrl: mac ? "⌃" : "Ctrl+", shift: mac ? "⇧" : "Shift+", alt: mac ? "⌥" : "Alt+", option: mac ? "⌥" : "Alt+" };
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const parts = b && b.keys.endsWith("--") ? [...b.keys.slice(0, -2).split("-"), "-"] : b?.keys.split("-");
    const key = parts && parts.map((p) => mod[p.toLowerCase()] ?? p.toUpperCase()).join("");
    return key ? `${key}  commands` : "commands";
  }

  // One provider: "Claude 5h 96% · wk 35%", each number the share left.
  quota(t, key) {
    const { name, icon, tint } = PROVIDERS[key];
    const u = this.usage[key];
    const color = (left) => left <= 10 ? t.blocked : left <= 30 ? t.ansi3 : t.muted;
    let body, tip;
    if (!u) {
      body = [div().text_color(t.dim).child("…")];
      tip = `${name}: loading`;
    } else if (u.error) {
      body = [div().text_color(t.dim).child("—")];
      tip = `${name}: ${u.error} (click to retry)`;
    } else {
      body = u.windows.flatMap((w, i) => {
        const left = Math.max(0, Math.round(100 - w.used));
        return [
          ...(i > 0 ? [div().text_color(t.dim).child("·")] : []),
          div().text_color(t.dim).child(w.label),
          div().text_color(color(left)).child(`${left}%`),
        ];
      });
      tip = `${name} remaining · ` + u.windows.map((w) => `${w.label} resets in ${untilText(w.resetsAt)}`).join(" · ") + " (click to refresh)";
    }
    return h_flex().id(`quota-${key}`).gap(4).items_center().tooltip(tip)
      .on_click((_e, cx) => this.refresh(cx))
      .child(tint ? svg(icon).size(13).text_color(t.foreground) : image(icon).size(13))
      .child(div().text_color(t.foreground).child(name))
      .children(body);
  }

  render(cx) {
    const changed = this.providers.filter((key) => accountHome(key) !== this.accounts[key]);
    if (changed.length) { // another account picked: its quota, not the last one's
      this.usage = { ...this.usage, ...Object.fromEntries(changed.map((key) => [key, undefined])) };
      this.refresh(cx, changed);
    }
    const t = theme();
    const space = spaces().find(s => s.active);
    const list = agents();
    const needs = list.filter(a => a.status === "blocked").length;
    const label = (icon, text) => h_flex().gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    return h_flex().size_full().px(14).gap(16).items_center().text_size(11.8).text_color(t.muted).bg(t.chrome).border_t(1).border_color(t.border)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), el => el.child(label("branch", space.branch)))
      .child(h_flex().gap(6).items_center().child(div().size(6).rounded(3).bg(t.dim)).child(`${list.length} agents`)
        .when(needs > 0, el => el.child(div().text_color(t.blocked).child(`· ${needs} needs you`))))
      .child(div().flex_1())
      .children(this.providers.map((key) => this.quota(t, key)))
      .child(div().id("palette").text_color(t.dim).on_click(() => run("app.palette")).child(this.hint(t)));
  }
}
