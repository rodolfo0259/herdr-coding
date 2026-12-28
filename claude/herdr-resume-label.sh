#!/bin/sh
# Versão em tools/herdr/claude/herdr-resume-label.sh (instalar: tools/herdr/install.sh).
# Diz ao herdr-core como reabrir esta conversa quando o terminal voltar de um reboot ou queda
# (OSC 7577, https://www.superlogical.com/rex/docs/build/program-resume). O pi reporta sozinho; o
# claude não, então este hook de SessionStart reporta em nome dele, com o pid dele: o core
# descarta o comando quando esse pid sai. O stdout do hook é do claude, daí escrever no pty.
[ -n "${OSC7577_TOKEN:-}" ] || exit 0
session_id=$(jq -r '.session_id // empty') || exit 0
[ -n "$session_id" ] || exit 0
pid=${CLAUDE_PID:-$PPID}
tty=$(readlink "/proc/$pid/fd/1") || exit 0
case $tty in /dev/pts/*) ;; *) exit 0 ;; esac   # claude -p com pipe não é conversa a reabrir

b64() { printf %s "$1" | base64 -w0; }
argv="$(b64 claude),$(b64 --resume),$(b64 "$session_id")"
# O protocolo não leva variável de ambiente: a conta da sessão (mod accounts) vai no argv.
[ -z "${CLAUDE_CONFIG_DIR:-}" ] || argv="$(b64 env),$(b64 "CLAUDE_CONFIG_DIR=$CLAUDE_CONFIG_DIR"),$argv"
body="pid=$pid:time=$(date +%s):argv=$argv"
# printf é builtin: o token não aparece na lista de processos
mac=$(printf '%s:%s' "$body" "$OSC7577_TOKEN" | sha256sum | cut -c1-64)
printf '\033]7577;%s:mac=%s\033\\' "$body" "$mac" >"$tty"
exit 0
