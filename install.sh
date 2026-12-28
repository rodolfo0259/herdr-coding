#!/usr/bin/env bash
# install.sh — Herdr app config (mods, layouts, keys) + herdr-devflow extras.
#
#   install.sh           repo → machine (default). Idempotent; backs up keys/settings it replaces.
#   install.sh export    machine → repo: snapshot the live config after changing it in Herdr.
#   install.sh check     read-only: what `install` would change (rc 1 if anything differs).
#
# Mods are COPIED, never symlinked: Herdr does not reload a linked mod.
# Only user mods/layouts are tracked; Herdr's built-ins (listed in installed.json) are skipped.
# HERDR_APP_HOME / HERDR_HOME / CLAUDE_HOME / HERDR_BIN override the target homes.
# Valores da máquina (vault, workspace, prefixo de ticket, branch de homologação) vêm do
# .env deste repo (modelo: .env.example); HERDR_ENV_FILE troca o arquivo. Sem .env = padrões.
set -euo pipefail

repo=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
envfile=${HERDR_ENV_FILE:-$repo/.env}
app=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
core=${HERDR_HOME:-$HOME/.config/herdr}
hcore=${HERDR_CORE_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-core}   # config do `hc` (herdr-core)
claude=${CLAUDE_HOME:-$HOME/.claude}
ink_cfg=${XDG_CONFIG_HOME:-$HOME/.config}/ink/config.toml   # leitor de markdown do painel Docs
bin=${HERDR_BIN:-$HOME/.local/bin}
subagent=${HERDR_CHAT_SUBAGENT:-$HOME/.local/share/herdr-chat/current/bin/herdr-chat-subagent}  # alvo dos templates de chat
# Never tracked and never copied over a machine's copy (rsync and diff take the same spelling):
# what Herdr writes into each mod folder itself (jsconfig, the .d.ts, node_modules) and what a
# mod's own installer writes with absolute paths and build ids (runtime.json). config.js is the
# .env of this machine, rendered by lib/herdr_env.py; the repo keeps the neutral default.
skip=(--exclude=jsconfig.json --exclude=gpui-kit.d.ts --exclude=herdr.d.ts --exclude=node_modules
  --exclude=runtime.json --exclude=config.js)

die() { echo "herdr: $*" >&2; exit 1; }
need() { command -v "$1" >/dev/null 2>&1 || die "$1 not on PATH"; }
is_builtin() { jq -e --arg k "$1" 'has($k)' "$app/installed.json" >/dev/null 2>&1; }
# config.js de um mod: o .env desta máquina, validado (rc 2 com a linha errada). Sai no stdout.
render_config() { python3 -I "$repo/lib/herdr_env.py" "$envfile"; }

export_live() {
  [[ -f "$app/installed.json" ]] || die "no $app/installed.json; is Herdr app installed?"
  # O config.js do repo é o padrão neutro (não a máquina): guarda antes do rm e devolve depois.
  saved=$(mktemp -d)
  for c in "$repo"/herdr-app/mods/*/config.js; do
    if [[ -f "$c" ]]; then cp "$c" "$saved/$(basename "$(dirname "$c")").js"; fi
  done
  rm -rf "$repo/herdr-app/mods" "$repo/herdr-app/layouts"
  mkdir -p "$repo/herdr-app/mods" "$repo/herdr-app/layouts"
  for d in "$app"/mods/*/; do
    m=$(basename "$d")
    is_builtin "$m" || rsync -a "${skip[@]}" "$d" "$repo/herdr-app/mods/$m/"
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
  [[ -f "$hcore/config.toml" ]] && cp "$hcore/config.toml" "$repo/herdr-core/"
  [[ -f "$ink_cfg" ]] && cp "$ink_cfg" "$repo/ink/"
  [[ -f "$bin/herdr-chat-env" ]] && cp "$bin/herdr-chat-env" "$repo/bin/"
  [[ -f "$bin/herdr-account" ]] && cp "$bin/herdr-account" "$repo/bin/"
  [[ -f "$claude/hooks/herdr-resume-label.sh" ]] && cp "$claude/hooks/herdr-resume-label.sh" "$repo/claude/"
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
    rsync -a --delete "${skip[@]}" "$d" "$dest/"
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

# Hooks do Claude: o de ExitPlanMode abre o plano ao lado do terminal; o de SessionStart diz ao
# herdr-core qual conversa reabrir depois de um reboot (o core reabre, o hook só informa a sessão).
# Os dois scripts são copiados sempre e registrados uma vez em settings.json, com um backup só.
install_claude_hooks() {
  local plan=$claude/scripts/herdr-plan-open.sh resume=$claude/hooks/herdr-resume-label.sh
  install -D -m 755 "$repo/claude/herdr-plan-open.sh" "$plan"
  install -D -m 755 "$repo/claude/herdr-resume-label.sh" "$resume"
  [[ -f "$claude/settings.json" ]] || { echo "  no $claude/settings.json; claude hooks copied, not registered"; return 0; }
  python3 -I - "$claude/settings.json" "PreToolUse:ExitPlanMode:$plan" "SessionStart::$resume" <<'PY'
import json, os, shutil, sys, time
real = os.path.realpath(sys.argv[1])
settings = json.load(open(real))
added = []
for spec in sys.argv[2:]:
    event, matcher, command = spec.split(":", 2)
    entries = settings.setdefault("hooks", {}).setdefault(event, [])
    name = os.path.basename(command)
    # Outra grafia do mesmo script ("$HOME/...", `bash ...`) conta como registrado.
    if any(name in h.get("command", "") for e in entries for h in e.get("hooks", [])):
        continue
    hook = {"hooks": [{"type": "command", "command": command, "timeout": 10}]}
    entries.append({"matcher": matcher, **hook} if matcher else hook)
    added.append(name)
if not added:
    print("  claude hooks already registered"); sys.exit(0)
shutil.copy2(real, f"{real}.bak-herdr-{int(time.time())}")
tmp = real + ".herdr.tmp"
with open(tmp, "w") as f:
    f.write(json.dumps(settings, indent=2, ensure_ascii=False) + "\n")
shutil.copymode(real, tmp)
os.replace(tmp, real)
print(f"  claude hooks registered: {', '.join(added)} (settings.json backed up)")
PY
}

# Lista e adiciona contas dos agents; o mod accounts chama pelo caminho ~/.local/bin.
install_accounts() {
  install -D -m 755 "$repo/bin/herdr-account" "$bin/herdr-account"
  echo "  agent accounts"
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
    diff -rq "${skip[@]}" "$d" "$app/mods/$(basename "$d")" >/dev/null 2>&1 || differs "mod $(basename "$d")"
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
  cmp -s "$repo/bin/herdr-chat-env" "$bin/herdr-chat-env" || differs bin/herdr-chat-env
  cmp -s "$repo/bin/herdr-account" "$bin/herdr-account" || differs bin/herdr-account
  if [[ -x "$subagent" ]]; then
    for p in pi claude codex; do
      render_chat_template "$p" | cmp -s - "$hcore/templates/$p-chat.md" || differs "template $p-chat"
    done
  fi
  cmp -s "$repo/claude/herdr-plan-open.sh" "$claude/scripts/herdr-plan-open.sh" || differs claude/herdr-plan-open.sh
  cmp -s "$repo/claude/herdr-resume-label.sh" "$claude/hooks/herdr-resume-label.sh" || differs claude/herdr-resume-label.sh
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
    install_accounts; install_mods; install_claude_hooks; install_chat_templates
    echo "done. Switch with: herdr-app do layout.switch --name dev"
    [[ -d "$app/mods/gitview" && -d "$app/mods/herdr-nvim" ]] \
      || echo "falta herdr-gitview ou herdr-nvim: o layout dev e as teclas usam os dois (README, 'Mods do hub')"
    chat_env=${HERDR_CHAT_ENV_FILE:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-devflow/chat-env.sh}
    [[ -f "$chat_env" ]] || echo "sem $chat_env: workers do hc run sobem sem as suas variáveis (docs/reference.md, 'herdr-core')" ;;
  *) die "usage: $0 [install|export|check|render-template <provider>]" ;;
esac
