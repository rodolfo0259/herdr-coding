#!/usr/bin/env bash
# tools/herdr/install.sh — Herdr app config (mods, layouts, keys) + herdr-devflow extras.
#
#   install.sh           repo → machine (default). Idempotent; backs up keys/settings it replaces.
#   install.sh export    machine → repo: snapshot the live config after changing it in Herdr.
#   install.sh check     read-only: what `install` would change (rc 1 if anything differs).
#
# Mods are COPIED, never symlinked: Herdr does not reload a linked mod.
# Only user mods/layouts are tracked; Herdr's built-ins (listed in installed.json) are skipped.
# HERDR_APP_HOME / HERDR_HOME / CLAUDE_HOME / HERDR_NODE override the target homes and node.
# Valores da máquina (vault, workspace, prefixo de ticket, branch de homologação) vêm do
# tools/herdr/.env (modelo: .env.example); HERDR_ENV_FILE troca o arquivo. Sem .env = padrões.
set -euo pipefail

repo=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
envfile=${HERDR_ENV_FILE:-$repo/.env}
app=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
core=${HERDR_HOME:-$HOME/.config/herdr}
hcore=${HERDR_CORE_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-core}   # config do `hc` (herdr-core)
claude=${CLAUDE_HOME:-$HOME/.claude}
ink_cfg=${XDG_CONFIG_HOME:-$HOME/.config}/ink/config.toml   # leitor de markdown do painel Docs
share=$HOME/.local/share/herdr-devflow/mermaid
bin=${HERDR_BIN:-$HOME/.local/bin}
sysd=${HERDR_SYSTEMD_HOME:-$HOME/.config/systemd/user}   # units que disparam o resume
subagent=${HERDR_CHAT_SUBAGENT:-$HOME/.local/share/herdr-chat/current/bin/herdr-chat-subagent}  # alvo dos templates de chat
# Files Herdr writes into each mod folder itself.
herdr_owned=(--exclude jsconfig.json --exclude gpui-kit.d.ts --exclude herdr.d.ts --exclude node_modules)
# Written by a mod's own installer with absolute paths and build ids: machine state, never tracked,
# and never copied over the copy a machine already has. config.js is the .env of this machine
# (rendered by lib/herdr_env.py); the repo keeps the neutral default in its place.
generated=(--exclude runtime.json --exclude config.js)
# The same exclusions as herdr_owned + generated, in `diff -x` spelling, for `check`.
diff_skip=(-x jsconfig.json -x gpui-kit.d.ts -x herdr.d.ts -x node_modules -x runtime.json -x config.js)

die() { echo "herdr: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "$1 not on PATH"; }
is_builtin() { jq -e --arg k "$1" 'has($k)' "$app/installed.json" >/dev/null 2>&1; }
# config.js de um mod: o .env desta máquina, validado (rc 2 com a linha errada). Sai no stdout.
render_config() { python3 -I "$repo/lib/herdr_env.py" "$envfile"; }

# Node: maior versão estável do nvm, else PATH, else nada. Uma implementação só
# (tools/herdr/lib/node.sh), também usada por bin/herdr-mermaid.
. "$repo/lib/node.sh"

export_live() {
  [[ -f "$app/installed.json" ]] || die "no $app/installed.json; is Herdr app installed?"
  # O config.js do repo é o padrão neutro (não a máquina): guarda antes do rm e devolve depois.
  saved=$(mktemp -d)
  for c in "$repo"/herdr-app/mods/*/config.js; do
    if [[ -f "$c" ]]; then cp "$c" "$saved/$(basename "$(dirname "$c")").js"; fi
  done
  rm -rf "$repo/herdr-app/mods" "$repo/herdr-app/layouts"
  mkdir -p "$repo/herdr-app/mods" "$repo/herdr-app/layouts" "$repo/herdr-app/themes" "$repo/herdr" "$repo/herdr-core" "$repo/bin" "$repo/claude" "$repo/systemd"
  for d in "$app"/mods/*/; do
    m=$(basename "$d")
    is_builtin "$m" || rsync -a "${herdr_owned[@]}" "${generated[@]}" "$d" "$repo/herdr-app/mods/$m/"
  done
  for c in "$saved"/*.js; do
    if [[ -f "$c" ]]; then
      m=$(basename "$c" .js)
      mkdir -p "$repo/herdr-app/mods/$m"
      cp "$c" "$repo/herdr-app/mods/$m/config.js"
    fi
  done
  rm -rf "$saved"
  for f in "$app"/layouts/*.json; do
    l=$(basename "$f" .json)
    is_builtin "layout:$l" || cp "$f" "$repo/herdr-app/layouts/"
  done
  rsync -a --delete "$app/themes/" "$repo/herdr-app/themes/"
  cp "$app/keys.json" "$app/settings.json" "$repo/herdr-app/"
  cp "$core/config.toml" "$repo/herdr/"
  [[ -f "$hcore/config.toml" ]] && { mkdir -p "$repo/herdr-core"; cp "$hcore/config.toml" "$repo/herdr-core/"; }
  mkdir -p "$repo/ink"
  [[ -f "$ink_cfg" ]] && cp "$ink_cfg" "$repo/ink/"
  cp "$bin/herdr-mermaid" "$share/render.mjs" "$repo/bin/"
  [[ -f "$bin/herdr-resume-agents" ]] && cp "$bin/herdr-resume-agents" "$repo/bin/"
  [[ -f "$bin/herdr-chat-env" ]] && cp "$bin/herdr-chat-env" "$repo/bin/"
  [[ -f "$claude/hooks/herdr-resume-label.sh" ]] && cp "$claude/hooks/herdr-resume-label.sh" "$repo/claude/"
  for u in herdr-resume.path herdr-resume.service; do
    [[ -f "$HOME/.config/systemd/user/$u" ]] && cp "$HOME/.config/systemd/user/$u" "$repo/systemd/"
  done
  cp "$claude/scripts/herdr-plan-open.sh" "$repo/claude/"
  echo "exported to $repo — review with: git -C $repo diff --stat"
}

# Replace $2 with $1, keeping a timestamped backup when the content differs.
put() {
  mkdir -p "$(dirname "$2")"
  if [[ -f "$2" ]] && ! cmp -s "$1" "$2"; then
    cp "$2" "$2.bak-$(date +%Y%m%d%H%M%S)"
    echo "  replaced ${2#$HOME/} (backup kept)"
  fi
  cp "$1" "$2"
}

install_mods() {
  for d in "$repo"/herdr-app/mods/*/; do
    m=$(basename "$d"); dest=$app/mods/$m
    [[ -L "$dest" ]] && die "$dest is a symlink; remove it (Herdr never reloads a linked mod)"
    mkdir -p "$dest"
    rsync -a --delete "${herdr_owned[@]}" "${generated[@]}" "$d" "$dest/"
    if [[ -f "$d/config.js" ]]; then cfg=$(render_config); printf '%s\n' "$cfg" > "$dest/config.js"; fi
    herdr-app check "$dest" >/dev/null 2>&1 || { herdr-app check "$dest"; die "mod $m fails to load"; }
    echo "  mod $m"
  done
  mkdir -p "$app/layouts" "$app/themes"
  cp "$repo"/herdr-app/layouts/*.json "$app/layouts/"
  cp "$repo"/herdr-app/themes/* "$app/themes/"
  put "$repo/herdr-app/keys.json" "$app/keys.json"
  put "$repo/herdr-app/settings.json" "$app/settings.json"
  put "$repo/herdr/config.toml" "$core/config.toml"
  put "$repo/herdr-core/config.toml" "$hcore/config.toml"
  put "$repo/ink/config.toml" "$ink_cfg"
}

# Mermaid renderer: mermaid-cli + a system browser (browser list: bin/herdr-mermaid). No mod uses it since plan-viewer left.
install_mermaid() {
  local node npm
  node=$(find_node)
  [[ -n "$node" ]] || { echo "  node not found; skipping mermaid"; return 0; }
  npm="$(dirname "$node")/npm"; [[ -x "$npm" ]] || npm=$(command -v npm)
  mkdir -p "$share" "$bin"
  if [[ ! -d "$share/node_modules/@mermaid-js/mermaid-cli" ]]; then
    (cd "$share" && { [[ -f package.json ]] || "$npm" init -y >/dev/null; } \
      && PUPPETEER_SKIP_DOWNLOAD=1 PATH="$(dirname "$node"):$PATH" "$npm" i --no-audit --no-fund @mermaid-js/mermaid-cli >/dev/null)
  fi
  cp "$repo/bin/render.mjs" "$share/render.mjs"
  cp "$repo/lib/node.sh" "$share/node.sh"
  install -m 755 "$repo/bin/herdr-mermaid" "$bin/herdr-mermaid"
  echo "  mermaid renderer (node $node)"
  "$bin/herdr-mermaid" --which >/dev/null 2>&1 \
    || echo "  no firefox/chrome found: set HERDR_MERMAID_CHROME or diagrams will not render"
}

# ExitPlanMode hook: opens Claude's plan beside its terminal. Registers once in settings.json.
install_hook() {
  local cmd=$claude/scripts/herdr-plan-open.sh
  [[ -f "$claude/settings.json" ]] || { echo "  no $claude/settings.json; skipping plan hook"; return 0; }
  install -D -m 755 "$repo/claude/herdr-plan-open.sh" "$cmd"
  python3 -I - "$claude/settings.json" "$cmd" <<'PY'
import json, os, shutil, sys, time
path, command = sys.argv[1], sys.argv[2]
real = os.path.realpath(path)
settings = json.load(open(real))
entries = settings.setdefault("hooks", {}).setdefault("PreToolUse", [])
if any(h.get("command") == command for e in entries for h in e.get("hooks", [])):
    print("  plan hook already registered"); sys.exit(0)
shutil.copy2(real, f"{real}.bak-herdr-{int(time.time())}")
entries.append({"matcher": "ExitPlanMode", "hooks": [{"type": "command", "command": command, "timeout": 10}]})
tmp = real + ".herdr.tmp"
with open(tmp, "w") as f:
    f.write(json.dumps(settings, indent=2, ensure_ascii=False) + "\n")
shutil.copymode(real, tmp)
os.replace(tmp, real)
print("  plan hook registered (settings.json backed up)")
PY
}

# Restore dos agents depois de o core voltar: script em ~/.local/bin + as units que o disparam.
# Enable/daemon-reload fica com a pessoa — mexer no systemd da sessão não é trabalho de install.
install_resume() {
  install -D -m 755 "$repo/bin/herdr-resume-agents" "$bin/herdr-resume-agents"
  install -D -m 755 "$repo/claude/herdr-resume-label.sh" "$claude/hooks/herdr-resume-label.sh"
  for u in herdr-resume.path herdr-resume.service; do
    install -D -m 644 "$repo/systemd/$u" "$sysd/$u"
  done
  echo "  herdr-resume-agents + units (ativa com: systemctl --user daemon-reload && systemctl --user enable --now herdr-resume.path)"
}

# Chat templates do hc run (pi/claude/codex): mesmo texto que o herdr-chat instala, mas o
# command passa por bin/herdr-chat-env — o core é unidade transiente sem os secrets do
# dotfiles e o terminal do worker não lê .bashrc; sem o wrapper o MCP do worker não sobe.
# Renderizado (não versionado pronto): os caminhos absolutos são os desta máquina.
render_chat_template() {
  local p=$1 name
  case $p in
    pi) name=Pi ;;
    claude) name="Claude Code" ;;
    codex) name=Codex ;;
    *) die "unknown chat provider: $p" ;;
  esac
  cat <<EOF
---
description: $name as a sub-agent the person can open as a chat in Herdr (its row in the agents list). Give it the task in hc run.
command: '$bin/herdr-chat-env' '$subagent' --provider $p
installed-by: herdr-chat
---
You are a sub-agent: another agent started you with hc run and gave you the task below. Stay within it. The person may also write to you here.
EOF
}

install_chat_templates() {
  install -D -m 755 "$repo/bin/herdr-chat-env" "$bin/herdr-chat-env"
  [[ -x "$subagent" ]] || { echo "  herdr-chat subagent not found; skipping chat templates"; return 0; }
  mkdir -p "$hcore/templates"
  for p in pi claude codex; do
    # put lê $1 duas vezes (cmp do backup + cp): renderizar em arquivo, nunca em fd de processo.
    tmp=$(mktemp); render_chat_template "$p" >"$tmp"
    put "$tmp" "$hcore/templates/$p-chat.md"; rm -f "$tmp"
  done
  echo "  chat templates (workers herdam os secrets via herdr-chat-env)"
}

# Read-only twin of install_mods: only what `install` would write, nothing from the machine's own
# files (built-in mods, runtime.json, the app's .d.ts). A forgotten install left 6 mods and keys.json
# stale with no sign of it; this is the sign.
check_drift() {
  local n=0 d f c cfg
  differs() { echo "  differs: $1"; n=$((n + 1)); }
  for d in "$repo"/herdr-app/mods/*/; do
    diff -rq "${diff_skip[@]}" "$d" "$app/mods/$(basename "$d")" >/dev/null 2>&1 || differs "mod $(basename "$d")"
  done
  cfg=$(render_config)
  for c in "$repo"/herdr-app/mods/*/config.js; do
    if [[ -f "$c" ]]; then
      printf '%s\n' "$cfg" | cmp -s - "$app/mods/$(basename "$(dirname "$c")")/config.js" || differs "config $(basename "$(dirname "$c")") (.env)"
    fi
  done
  for f in "$repo"/herdr-app/layouts/*.json; do
    cmp -s "$f" "$app/layouts/$(basename "$f")" || differs "layout $(basename "$f" .json)"
  done
  for f in "$repo"/herdr-app/themes/*; do
    cmp -s "$f" "$app/themes/$(basename "$f")" || differs "theme $(basename "$f")"
  done
  cmp -s "$repo/herdr-app/keys.json" "$app/keys.json" || differs keys.json
  cmp -s "$repo/herdr-app/settings.json" "$app/settings.json" || differs settings.json
  cmp -s "$repo/herdr/config.toml" "$core/config.toml" || differs herdr/config.toml
  cmp -s "$repo/herdr-core/config.toml" "$hcore/config.toml" || differs herdr-core/config.toml
  cmp -s "$repo/bin/herdr-resume-agents" "$bin/herdr-resume-agents" || differs bin/herdr-resume-agents
  cmp -s "$repo/bin/herdr-chat-env" "$bin/herdr-chat-env" || differs bin/herdr-chat-env
  if [[ -x "$subagent" ]]; then
    for p in pi claude codex; do
      render_chat_template "$p" | cmp -s - "$hcore/templates/$p-chat.md" || differs "template $p-chat"
    done
  fi
  cmp -s "$repo/claude/herdr-resume-label.sh" "$claude/hooks/herdr-resume-label.sh" || differs claude/herdr-resume-label.sh
  for u in herdr-resume.path herdr-resume.service; do
    cmp -s "$repo/systemd/$u" "$sysd/$u" || differs "systemd/$u"
  done
  cmp -s "$repo/ink/config.toml" "$ink_cfg" || differs ink/config.toml
  if ((n)); then echo "herdr: $n item(s) differ from the repo; run: $repo/install.sh"; return 1; fi
  echo "herdr: machine in sync with the repo"
}

case "${1:-install}" in
  check) check_drift ;;
  render-template) render_chat_template "${2:?provider}" ;;
  export)
    need rsync; need jq   # without jq is_builtin says "not built-in" and exports Herdr's own mods
    export_live ;;
  install)
    for c in herdr-app rsync jq python3; do need "$c"; done
    [[ -d "$app" ]] || die "no $app; open the Herdr app once, then run again"
    render_config >/dev/null   # .env inválido para antes de copiar qualquer coisa
  install_mods; install_mermaid; install_hook; install_resume; install_chat_templates
    echo "done. Switch with: herdr-app do layout.switch --name dev"
    [[ -d "$app/mods/gitview" ]] || echo "falta herdr-gitview/herdr-nvim do hub: o layout dev e as teclas usam os dois — README 'Gotchas' traz o install"
    [[ -d "$app/mods/herdr-nvim" ]] || echo "  github.com/ChmaraX/herdr-gitview | github.com/ChmaraX/herdr-nvim (MIT)" ;;
  *) die "usage: $0 [install|export|check|render-template <provider>]" ;;
esac
