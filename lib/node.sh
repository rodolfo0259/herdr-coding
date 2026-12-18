# tools/herdr/lib/node.sh — maior versão estável de node sob nvm, comparando número.
#
# Uma implementação para os dois consumidores: tools/herdr/install.sh (que a copia para
# $HERDR_MERMAID_HOME/node.sh) e bin/herdr-mermaid, que a sourceia. Antes cada um tinha a
# sua, e as duas escolhiam a última linha do glob — ordem lexicográfica no nome do
# diretório, em que v9 bate v27 e v27 bate v100.
#
# Pre-release (v27.0.0-alpha.1) é ignorada. Sem nvm, cai no node do PATH; sem nada, vazio
# e rc 0 — quem chama decide o que fazer. HERDR_NODE força um executável.
#
# POSIX sh e sem `set --` dentro da função: quem sourceia continua dependendo dos próprios
# argumentos ("$@"). Variáveis com prefixo _fn_ porque POSIX sh não tem `local` garantido.
find_node() {
  if [ -n "${HERDR_NODE:-}" ]; then printf '%s\n' "$HERDR_NODE"; return; fi
  _fn_best=""
  _fn_bestkey=-1
  for _fn_dir in "$HOME"/.nvm/versions/node/v[0-9]*; do
    [ -x "$_fn_dir/bin/node" ] || continue
    _fn_v="${_fn_dir##*/}"
    case "$_fn_v" in *-*) continue ;; esac # pré-release/build metadata não é escolha estável
    _fn_v="${_fn_v#v}"
    _fn_major="${_fn_v%%.*}"
    _fn_rest="${_fn_v#*.}"
    _fn_minor="${_fn_rest%%.*}"
    _fn_patch="${_fn_rest#*.}"
    _fn_key=$(( ${_fn_major:-0} * 1000000 + ${_fn_minor:-0} * 1000 + ${_fn_patch:-0} ))
    if [ "$_fn_key" -gt "$_fn_bestkey" ]; then
      _fn_bestkey="$_fn_key"
      _fn_best="$_fn_dir/bin/node"
    fi
  done
  if [ -n "$_fn_best" ]; then printf '%s\n' "$_fn_best"; return; fi
  command -v node || true
}
