# Referência

Como cada peça funciona e por que é assim. Para instalar e usar, o [README](../README.md) basta.

## Layout `dev`

Parte de [dias-oblivion/herdr-devflow](https://github.com/dias-oblivion/herdr-devflow) e
[dias-oblivion/herdr-github-diff](https://github.com/dias-oblivion/herdr-github-diff). O que muda
aqui em relação a eles (reaplicar ao atualizar a partir do upstream):

- **Um space por projeto** (nome = basename do repo; `spaceOf` em `projects/lib.js` e
  `terminals-list/lib.js`), então `tab.next/prev` não saem do projeto. O upstream põe tudo num
  space único `Terminais`.
- `layouts/dev.json`: `files` é o `herdr-nvim` e `changes` é o `gitview` (ver "Mods do hub" no
  README); o upstream aponta para um mod privado.
- UI dos mods em inglês (upstream em PT).
- `keys.json`, seção `layout:dev`: `ctrl-alt-t` e `ctrl-alt-a`. O upstream usa `ctrl-shift-t/a`,
  que tomava o `tab.new` global. Dentro do `dev`, `layout:dev` vence `global`: `ctrl-shift-d`
  alterna terminal/diff em vez de abrir o `github-diff`.

### Spaces (`mods/projects`)

- Clicar num **repo** foca um shell dele no space do projeto (aba nova se não houver). Clicar numa
  **worktree** mostra o `github-diff` dela no painel principal: a worktree é o diff, não um lugar
  para digitar. Shell de uma worktree: botão direito, "Shell here".
- Botão direito numa worktree, **Delete worktree…**: pede confirmação e roda `git worktree remove`
  **sem** `--force`. O git recusa se houver arquivo não commitado ou não rastreado, e a branch
  fica. Abas de shell abertas nessa pasta não são fechadas.
- `ctrl-shift-pagedown/pageup` segue a ordem da lista (worktrees sob o repo). O `space.next`
  nativo segue a ordem de criação.

### Docs e o `ink`

- A aba lista só a vault (`HERDR_VAULT_DIR`, pastas em `HERDR_VAULT_DOC_DIRS`), as 150 notas mais
  recentes. O filtro acha `spec 3019` em notas `<tipo>-<ticket>-<resumo>.md`.
- Clicar numa nota abre o `ink --watch` num pane **à direita do pane em foco**, um por vez: o
  doc novo toma o lugar do anterior. Sem pane em foco, ou sem `ink` no disco, abre numa aba.
  No ink: `j/k` rola, `/` busca, `t` índice, `n/N` headings, `q` fecha.
- Por que `ink` e não o leitor nativo: um `TextView` com o documento inteiro é interrompido acima
  de ~60KB, e uma spec passa de 100KB. No ink a mesma nota pinta a primeira tela em menos de 1s.
- O `pane.split` não passa pela shell interativa (a PATH dele não tem `~/.cargo/bin`), então o
  mod resolve o binário uma vez com `sh -lc "command -v ink"`.
- **Ctrl/Cmd-clique num `.md`** de qualquer terminal abre no mesmo painel (`projects/link.js`,
  `link_handlers` no `mod.json` e na raiz do `layouts/dev.json`). O caminho é procurado na cwd do
  terminal e depois na vault, sem `:linha` nem `#L`, e aceita pontuação colada no fim (`….md.`).
  Arquivo que não existe devolve o clique ao opener padrão.
- **Planos do plan mode** abrem no ink pelo hook `claude/herdr-plan-open.sh` (`ExitPlanMode`).
  Diagrama mermaid aparece como texto.
- O botão **Docs** da barra e `ctrl-shift-m` levam ao ink o último doc aberto; sem nenhum nesta
  sessão, o mais recente da lista.

### Shells (`mods/terminals-list`)

- Botões Claude e Pi abrem um dropdown com os repos salvos e os spaces abertos; escolher um abre
  o agent em aba nova daquele space. `>_` abre um shell no space mostrado.
- Botão direito numa shell, **Rename…** (`pane.rename`). O nome do pane vence o da aba, o título
  do agent e o programa (`rowLabel` em `lib.js`).
- Paleta (`ctrl-shift-p`): "New shell in this space", "New Claude in this space", "Rename shell".
- Sub-agent sem pane (worker): hover na linha dá `✕`, dois cliques, `terminal.kill`. É o único
  jeito de fechá-lo: no peek nativo o `✕` só fecha o overlay.

## Worktree de task

`ctrl-alt-w`, botão direito num repo ("New worktree…") ou a paleta ("New worktree (task)"). A
caixa mostra pasta e base antes do Enter.

- Uma task, uma worktree **ao lado do repo**, fora de qualquer outro working tree: pasta
  `<repo>-<TICKET>` em `HERDR_WORKSPACE_DIR`.
- Base: `origin/master` quando o default do repo é `master`; `origin/<HERDR_STAGING_BRANCH>` se
  existir no remoto; senão o default do repo.
- Sem upstream (`--no-track`), para um `git push` sem argumento não cair na base.
- Abre como **aba no space do projeto**, com o número do ticket como nome (senão o slug da branch).
- Prefixos em `HERDR_REJECTED_BRANCH_PREFIXES` são recusados antes de criar a worktree.
- A base é o ref **local**: rode `git fetch` antes se ela andou. O mod não faz fetch para não
  matar um fetch no meio e deixar `.git/shallow.lock`.

O diálogo nativo `worktree` (menus "+" e do space) **não** segue isso: escreve em
`~/.herdr/worktrees` e abre um space por checkout. Mod nativo é read-only (o Herdr restaura o
dele no start seguinte), por isso a política mora no `projects`.

## Barra de limites (`status-usage`)

O `dev` termina num bloco `status-usage` com `props { providers: ["claude", "opencode"] }`: máquina,
branch, agents e, à direita, a cota que **resta** em cada provedor. Sem `providers`, mostra
Claude, GO e Codex.

- `Claude 5h 94% · wk 19%`: endpoint de uso do Claude Code, na conta escolhida no rodapé.
- `GO 5h 99% · wk 89% · mo 66%`: OpenCode Go, `GET https://opencode.ai/inference/go/v1/usage`
  com a chave da conta escolhida. Não depende de login no Console.
- Erro vira `—` com o motivo no tooltip; clique para tentar de novo.

## Contas dos agents (`accounts`)

O rodapé da barra lateral escolhe a conta em que os **próximos** agents abrem: uma aba por agent
(Claude, Codex, OpenCode Go) e "Adicionar conta". Sessão aberta continua na conta em que nasceu.
O Pi usa a conta do OpenCode Go, que é o provider dele.

- **Onde vale:** botões Claude e Pi, `ctrl-alt-a`, "Open Claude here", menu "+" e barra de
  limites. Shell, workers do `hc` e spaces de outra máquina usam a conta principal.
- **Onde fica:** a principal do Claude e do Codex é a pasta de sempre; o resto, em
  `~/.local/share/herdr-devflow/accounts/<agent>/<id>/`. Para remover, escolha outra e apague a pasta.
- **Claude e Codex:** o login oficial roda numa aba. Só o login é separado; configuração, skills
  e conversas são links para a principal. No Claude, os servidores MCP são copiados ao adicionar.
- **OpenCode Go:** a conta é uma chave de API com apelido, num arquivo 0600. Repetir o apelido
  troca a chave.
- **Outro agent:** um item em `AGENTS` (`mods/accounts/lib.js`) e uma classe em `bin/herdr-account`.

### Configurar o OpenCode Go (uma vez)

1. "Adicionar conta": a primeira é a principal (`main`).
2. Aponte os dois agents para a chave dela:

```jsonc
// ~/.config/opencode/opencode.json
"providers": { "opencode-go": { "settings": { "apiKey": "{file:~/.local/share/herdr-devflow/accounts/opencode-go/main/key}" } } }
// ~/.pi/agent/models.json
{ "providers": { "opencode-go": { "apiKey": "!cat \"$HOME/.local/share/herdr-devflow/accounts/opencode-go/main/key\"" } } }
```

3. Tire o login que cada um guardava: `opencode auth logout opencode-go`,
   `opencode auth logout opencode` (o Console) e, no Pi, `/logout`. Pi já aberto precisa de `/reload`.

### Problemas conhecidos

- **Login salvo no próprio agent vence a escolha** (`/connect` ou Console no OpenCode, `/login`
  no Pi), e a barra de limites pode mostrar a cota de outra conta. Refaça o passo 3.
- **OpenCode:** conversa reaberta usa a conta escolhida agora, não a de quando foi criada.
- **Reboot:** Claude e Pi voltam na conta deles; Codex e OpenCode não reabrem sozinhos.
- **macOS:** a cota de uma conta adicional do Claude aparece como `—`.

## herdr-core (`hc`)

- **`herdr-core/config.toml`, `notes = false`.** Com `notes` ligado, a nota de um child
  (`<hc>t7v kid exited…</hc>`) é *digitada* no terminal. A nota pendente de um child morto cai no
  primeiro agent que abrir ali e vira turno dele: o agent acordava sozinho. Coleta de workers não
  depende disso (`hc wait`).
- **`claude/herdr-resume-label.sh`** (`SessionStart`). Depois de um reboot quem reabre o agent é
  o `herdr-core`, com o comando que o programa reportou por OSC 7577. O pi reporta sozinho; o
  claude não, então o hook reporta `claude --resume <id>` em nome dele (com a pasta da conta, se
  não for a principal). Sair do claude à mão apaga o registro. Conferir: `resume.words` em
  `~/.local/state/herdr-core/default/terminals.json`.
- **Secrets dos workers.** O `hc run` nasce de uma unidade systemd e não passa pelo `.bashrc`.
  Os templates de chat (pi, claude, codex) passam por `bin/herdr-chat-env`, que carrega os
  `export` de `~/.config/herdr-devflow/chat-env.sh` antes de subir o agent. Crie o arquivo (ou um
  link para o seu arquivo de exports); `HERDR_CHAT_ENV_FILE` aponta outro. Os templates só são
  instalados onde o `herdr-chat` existe.

## Mods de terceiros

`mods.lock.json` diz a origem de cada mod.

- `github-diff`: fork do `snappy-diff` de Duarte Cardoso (MIT) via
  `github.com/dias-oblivion/herdr-github-diff` (MIT), com patches locais. Licença original em
  `herdr-app/mods/github-diff/LICENSE.upstream`.
- `status-usage`, `new-menu-dev` e `tabs-dev` são clones de mods nativos. O Herdr não atualiza
  clone: para pegar uma correção, re-clone e refaça as edições. A licença dos nativos não é
  publicada; se for problema para você, remova o clone e use o nativo.

## Gotchas

- **herdr-nvim com glibc < 2.43**: o binário pronto não roda (toast "herdr-nvim is not installed
  here"). Build local, com cargo:
  `git clone --branch <tag> https://github.com/ChmaraX/herdr-nvim && cd herdr-nvim && bash herdr-app/install.sh --install-nvim`
  (o `--install-nvim` baixa o Neovim oficial, que precisa ser ≥ 0.10). Upgrade = rodar o
  instalador de novo.
- **Fonte e leitura longa**: o `ink` não escolhe fonte, quem desenha é o terminal do Herdr.
  `herdr-app/settings.json` traz JetBrains Mono 15px e `terminal_line_height` 1.2 (a fonte vem
  com o Herdr) e vale para **todos** os terminais. `ink/config.toml`: `width = 90`,
  `spacing = "relaxed"`.
- **`~/.claude/settings.json` reescrito** por outra ferramenta pode perder os hooks. Rodar
  `./install.sh` registra de novo.
- **`export` precisa de `jq`**: sem ele os mods nativos entrariam no repo. O script aborta.
- **`herdr-app check`** (rodado em cada mod pelo install) executa o mod de verdade e spawna
  processos. Não renderiza: um `throw` num método de card passa. É gate de import, não de tela.
- **Mods não importam uns dos outros** (o runtime recusa). O que dois mods compartilham é
  copiado, nos blocos `shared:begin`/`shared:end` de `projects/lib.js` e
  `terminals-list/lib.js`; `tests/herdr-libs.test.mjs` confere byte a byte.
- **Layouts são copiados sem `--delete`**: um layout antigo em `~/.config/herdr-app` continua lá.
- **Não versionado** (estado de runtime): `shared.json`, `data/`, `view.json`, `window.json`,
  `layouts/.state/`, `.env` e o `config.js` instalado de cada mod.

## Testes

`npm test` (`node --test`, sem dependência). O que eles seguram:

| Arquivo | Regra |
|---|---|
| `herdr-portable` | Nenhum caminho de máquina, nome de pessoa ou de empresa nos arquivos versionados |
| `herdr-ownership`, `herdr-refs` | Todo mod tem origem em `mods.lock.json`, é alcançável, e toda tecla ou layout aponta para um mod que existe |
| `herdr-mods` | `herdr-app check` carrega cada mod |
| `herdr-libs` | Lógica dos mods e os blocos `shared` iguais byte a byte |
| `herdr-env` | O `.env` vira `config.js`; `.env` inválido para o install |
| `herdr-install-check`, `herdr-install-hooks` | `check` acusa o que difere; o install registra os hooks do Claude uma vez |
| `accounts`, `account-consumers`, `herdr-account*` | Contas dos agents |
| `domain-herdr-resume`, `herdr-reading`, `theme-cycle` | Resume do claude, conforto de leitura, ciclo de temas |
