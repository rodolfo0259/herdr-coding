// Pure helpers for accounts. No herdr imports: `node --test` runs them as they are.

const script = (agent) => ({ list: ["herdr-account", agent, "list"], add: ["herdr-account", agent, "add"] });

/** The agents with accounts to pick from, one tab each. Another agent is one more entry here plus the
 *  same contract in bin/herdr-account (installed in ~/.local/bin): `list` prints a JSON array of
 *  { id, email, name, home, launch }, the main account first; `add` adds one, in a terminal. `runs` are
 *  the commands that start in the picked account (withAccount looks it up by them) and `launch` is what
 *  goes in front of them. Pi has no tab: its provider is OpenCode Go, so it shares that account. */
export const AGENTS = [
  { id: "claude", name: "Claude", icon: "icons/claude.svg", tint: false, runs: ["claude"], ...script("claude") },
  { id: "codex", name: "Codex", icon: "icons/codex.svg", tint: false, runs: ["codex"], ...script("codex") },
  { id: "opencode", name: "OpenCode Go (e Pi)", icon: "icons/opencode.svg", tint: true, runs: ["opencode", "pi"], ...script("opencode-go") },
];

const isAccount = (a) => Boolean(a) && typeof a.id === "string" && a.id !== ""
  && Array.isArray(a.launch) && a.launch.every((x) => typeof x === "string");

/** What `list` printed, without the entries that aren't an account; null when it isn't a list of them. */
export function parseAccounts(stdout) {
  let list;
  try { list = JSON.parse(stdout); } catch { return null; }
  const good = Array.isArray(list) ? list.filter(isAccount) : [];
  return good.length ? good : null;
}

/** The picked account; the main one (first) when nothing is picked or the picked one is gone. */
export const currentOf = (accounts, selected) => accounts?.find((a) => a.id === selected?.id) ?? accounts?.[0] ?? null;

/** How an account shows: its e-mail (the nickname, for a key); without one, what is wrong with it (`name`), or that nobody signed in. */
export const labelOf = ({ email, name }) => email || name || "Sem login";

/** What the other mods read: enough to start a session, no e-mail or name. */
export const selectionOf = ({ id, home, launch }) => ({ id, home, launch });
