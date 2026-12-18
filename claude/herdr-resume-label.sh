#!/bin/sh
# Versão em tools/herdr/claude/herdr-resume-label.sh (instalar: tools/herdr/install.sh).
# Label the herdr-core terminal with claude's resume command, so
# ~/.local/bin/herdr-resume-agents can restart the conversation after a
# herdr-core restart (reboot, crash, server stop). Unmanaged by herdr.
[ -n "${HC_TERMINAL_ID:-}" ] || exit 0
session_id=$(jq -r '.session_id // empty') || exit 0
[ -n "$session_id" ] || exit 0
hc label "$HC_TERMINAL_ID" "herdr.resume=claude --resume $session_id" >/dev/null 2>&1 || true
exit 0
