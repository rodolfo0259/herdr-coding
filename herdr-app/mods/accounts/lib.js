// Pure helpers for accounts. No herdr imports: `node --test` runs them as they are.

/** The agents with accounts to pick from, one tab each. Another agent is one more entry here plus a
 *  script with the same contract: `list` prints a JSON array of { id, email, name, home, launch }, the
 *  main account first; `add` signs in to a new one, in a terminal. `id` is the command that starts the
 *  agent (withAccount looks the account up by it) and `launch` is what goes in front of that command.
 *  Scripts live in ~/.local/bin (tools/herdr/install.sh). */
export const AGENTS = [
  { id: "claude", name: "Claude", icon: "icons/claude.svg", tint: false,
    list: ["herdr-claude-account", "list"], add: ["herdr-claude-account", "add"] },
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

/** How an account shows: its e-mail; without one, what is wrong with it (`name`), or that nobody signed in. */
export const labelOf = ({ email, name }) => email || name || "Sem login";

/** What the other mods read: enough to start a session, no e-mail or name. */
export const selectionOf = ({ id, home, launch }) => ({ id, home, launch });
